"""TTS providers: 8 Chinese edge-tts voices, OpenAI/SiliconFlow CosyVoice, and espeak-ng/tone offline fallback."""

from __future__ import annotations

import array
import asyncio
import logging
import math
import shutil
import subprocess
import wave
from pathlib import Path
from typing import Any

import httpx

from packages.core.config import VOICE_CATALOG
from packages.core.database import get_setting
from packages.core.media_probe import probe_media

logger = logging.getLogger(__name__)

# Canonical 8 Chinese edge-tts voices aligned with VOICE_CATALOG.
DEFAULT_VOICES: list[dict[str, str]] = [
    {"id": "zh-CN-YunxiNeural", "name": "云希 · 阳光男声", "style": "叙事/科技解说", "gender": "male"},
    {"id": "zh-CN-YunjianNeural", "name": "云健 · 沉稳纪录片", "style": "深度洞察/商业", "gender": "male"},
    {"id": "zh-CN-XiaoxiaoNeural", "name": "晓晓 · 温暖知性", "style": "科普/生活方式", "gender": "female"},
    {"id": "zh-CN-XiaoyiNeural", "name": "晓伊 · 清脆活力", "style": "短视频/快讯", "gender": "female"},
    {"id": "zh-CN-YunyangNeural", "name": "云扬 · 新闻播音", "style": "资讯/热点播报", "gender": "male"},
    {"id": "zh-CN-YunxiaNeural", "name": "云夏 · 少年清亮", "style": "创意/产品安利", "gender": "male"},
    {"id": "zh-CN-liaoning-XiaobeiNeural", "name": "晓北 · 东北幽默", "style": "吐槽/接地气", "gender": "female"},
    {"id": "zh-CN-shaanxi-XiaoniNeural", "name": "晓妮 · 陕西特色", "style": "故事/特色频道", "gender": "female"},
]

VALID_VOICE_IDS: set[str] = {v["id"] for v in DEFAULT_VOICES}


def get_voice_catalog() -> list[dict[str, Any]]:
    """Return the configured voice catalog merged with the canonical 8 voices."""
    if isinstance(VOICE_CATALOG, list) and VOICE_CATALOG:
        merged: list[dict[str, Any]] = []
        seen: set[str] = set()
        for item in VOICE_CATALOG:
            if isinstance(item, dict) and item.get("id"):
                vid = str(item["id"])
                seen.add(vid)
                merged.append(item)
        for dv in DEFAULT_VOICES:
            if dv["id"] not in seen:
                merged.append(dv)
        return merged
    return list(DEFAULT_VOICES)


def _normalize_voice(voice: str | None) -> str:
    candidate = (voice or "").strip()
    if not candidate:
        return DEFAULT_VOICES[0]["id"]
    if candidate in VALID_VOICE_IDS:
        return candidate
    for entry in get_voice_catalog():
        if entry.get("id") == candidate or entry.get("name") == candidate:
            return str(entry["id"])
    return DEFAULT_VOICES[0]["id"]


def _speed_to_edge_rate(speed: float) -> str:
    speed = max(0.6, min(1.6, float(speed or 1.0)))
    pct = int(round((speed - 1.0) * 100))
    return f"{pct:+d}%"


def _estimate_duration_sec(text: str, speed: float = 1.0) -> float:
    clean = "".join(ch for ch in (text or "") if not ch.isspace())
    chars = max(1, len(clean))
    # Typical Mandarin broadcast rate ~4.2 chars/sec at 1.0x
    base = chars / max(0.6, min(1.6, float(speed or 1.0))) / 4.2
    return round(max(1.8, min(90.0, base + 0.45)), 2)


def _synthesize_with_edge_tts(text: str, out_path: Path, voice: str, speed: float) -> bool:
    """Attempt synthesis with edge-tts library (CLI fallback if nested loop blocks)."""
    try:
        import edge_tts  # type: ignore

        rate = _speed_to_edge_rate(speed)

        async def _run() -> None:
            communicate = edge_tts.Communicate(text=text, voice=voice, rate=rate)
            await communicate.save(str(out_path))

        try:
            asyncio.get_running_loop()
            # Already inside an event loop; invoke edge-tts CLI via subprocess safely.
            cli = shutil.which("edge-tts")
            if not cli:
                return False
            res = subprocess.run(
                [cli, "--voice", voice, f"--rate={rate}", "--text", text, "--write-media", str(out_path)],
                capture_output=True,
                text=True,
                timeout=35,
                check=False,
            )
            return res.returncode == 0 and out_path.exists() and out_path.stat().st_size > 256
        except RuntimeError:
            asyncio.run(_run())
            return out_path.exists() and out_path.stat().st_size > 256
    except Exception as exc:
        logger.warning("edge-tts synthesis failed (%s): %s", voice, exc)
        return False


def _synthesize_with_openai_api(text: str, out_path: Path, voice: str, speed: float) -> bool:
    """Adapter for OpenAI / SiliconFlow CosyVoice compatible /audio/speech endpoints."""
    api_key = (
        get_setting("tts_api_key", "")
        or get_setting("siliconflow_api_key", "")
        or get_setting("openai_api_key", "")
    )
    if not api_key:
        return False

    base_url = (
        get_setting("tts_api_base_url", "")
        or get_setting("tts_base_url", "")
        or get_setting("llm_base_url", "")
        or "https://api.siliconflow.cn/v1"
    ).rstrip("/")
    model = get_setting("tts_model", "") or (
        "FunAudioLLM/CosyVoice2-0.5B" if "siliconflow" in base_url else "tts-1"
    )
    api_voice = get_setting("tts_api_voice", "") or (
        f"{model}:alex" if "CosyVoice" in model else "alloy"
    )
    if voice and ":" in voice:
        api_voice = voice

    endpoint = f"{base_url}/audio/speech"
    payload = {
        "model": model,
        "input": text,
        "voice": api_voice,
        "response_format": "mp3",
        "speed": max(0.5, min(2.0, float(speed or 1.0))),
    }
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    try:
        with httpx.Client(timeout=40.0) as client:
            resp = client.post(endpoint, json=payload, headers=headers)
            if resp.status_code == 200 and len(resp.content) > 512:
                out_path.write_bytes(resp.content)
                return True
            logger.warning("TTS API returned status %s: %s", resp.status_code, resp.text[:200])
    except Exception as exc:
        logger.warning("TTS API synthesis error: %s", exc)
    return False


def _generate_cadence_tone_wav(wav_path: Path, duration_sec: float, seed_text: str = "") -> None:
    """Pure-Python gentle speech-cadence harmonic bed WAV fallback (no numpy)."""
    sample_rate = 24000
    duration_sec = max(1.6, min(90.0, float(duration_sec)))
    total_samples = int(sample_rate * duration_sec)
    # Derive slight pitch variation from text length/hash so scenes sound distinct.
    base_freq = 196.0 + (sum(ord(c) for c in (seed_text or "A")) % 7) * 14.0
    samples = array.array("h")
    syllable_hz = 3.8  # Gentle Mandarin syllable pulse cadence.

    for i in range(total_samples):
        t = i / sample_rate
        fade_in = min(1.0, t / 0.08)
        fade_out = min(1.0, (duration_sec - t) / 0.14)
        env = fade_in * fade_out
        # Subtle breathing envelope to feel deliberate rather than a harsh beep.
        pulse = 0.55 + 0.45 * max(0.0, math.sin(2.0 * math.pi * syllable_hz * t))
        wave_val = (
            0.55 * math.sin(2.0 * math.pi * base_freq * t)
            + 0.25 * math.sin(2.0 * math.pi * (base_freq * 1.5) * t)
            + 0.12 * math.sin(2.0 * math.pi * (base_freq * 2.0) * t)
        )
        amp = int(max(-32767, min(32767, wave_val * pulse * env * 2200)))
        samples.append(amp)

    wav_path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(wav_path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(samples.tobytes())


def _convert_wav_to_mp3(wav_path: Path, mp3_path: Path) -> bool:
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        return False
    res = subprocess.run(
        [
            ffmpeg,
            "-y",
            "-i",
            str(wav_path),
            "-ar",
            "44100",
            "-ac",
            "2",
            "-c:a",
            "libmp3lame",
            "-b:a",
            "128k",
            str(mp3_path),
        ],
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    return res.returncode == 0 and mp3_path.exists() and mp3_path.stat().st_size > 256


def _synthesize_with_espeak_or_tone(text: str, out_path: Path, speed: float) -> tuple[bool, str]:
    """Offline fallback: try espeak-ng -v cmn first, then synthesized cadence WAV."""
    tmp_wav = out_path.with_suffix(".fallback.wav")
    espeak = shutil.which("espeak-ng")
    used_provider = "tone_fallback"

    if espeak and text.strip():
        wpm = int(max(110, min(260, round(165 * float(speed or 1.0)))))
        try:
            res = subprocess.run(
                [espeak, "-v", "cmn", "-s", str(wpm), "-w", str(tmp_wav), text],
                capture_output=True,
                text=True,
                timeout=25,
                check=False,
            )
            if res.returncode == 0 and tmp_wav.exists() and tmp_wav.stat().st_size > 512:
                used_provider = "espeak_ng"
        except Exception as exc:
            logger.warning("espeak-ng failed: %s", exc)

    if used_provider != "espeak_ng":
        est_dur = _estimate_duration_sec(text, speed)
        _generate_cadence_tone_wav(tmp_wav, est_dur, seed_text=text)

    if out_path.suffix.lower() == ".wav":
        shutil.move(str(tmp_wav), str(out_path))
        return True, used_provider

    converted = _convert_wav_to_mp3(tmp_wav, out_path)
    if tmp_wav.exists():
        tmp_wav.unlink(missing_ok=True)
    if converted:
        return True, used_provider
    # Last resort: write WAV bytes directly if ffmpeg mp3 encode is unavailable.
    _generate_cadence_tone_wav(out_path, _estimate_duration_sec(text, speed), seed_text=text)
    return out_path.exists(), "tone_wav_raw"


def _measure_duration(audio_path: Path, fallback_text: str, speed: float = 1.0) -> float:
    try:
        info = probe_media(str(audio_path))
        dur = float(info.get("duration_sec") or 0.0)
        if dur > 0.2:
            return round(dur, 3)
    except Exception as exc:
        logger.debug("probe_media failed for %s: %s", audio_path, exc)
    return _estimate_duration_sec(fallback_text, speed)


def synthesize_text_to_audio(
    text: str,
    out_path: str | Path,
    voice: str = "zh-CN-YunxiNeural",
    speed: float = 1.0,
    provider: str = "auto",
) -> dict[str, Any]:
    """Synthesize a single text chunk to MP3/WAV and measure its real duration."""
    target = Path(out_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    clean_text = (text or "").strip() or "欢迎观看本期内容。"
    norm_voice = _normalize_voice(voice)
    prov = (provider or "auto").strip().lower()

    used_provider = ""
    ok = False

    if prov in ("openai", "siliconflow", "cosyvoice"):
        ok = _synthesize_with_openai_api(clean_text, target, norm_voice, speed)
        if ok:
            used_provider = "openai_cosyvoice"
    elif prov == "edge_tts":
        ok = _synthesize_with_edge_tts(clean_text, target, norm_voice, speed)
        if ok:
            used_provider = "edge_tts"
    elif prov in ("espeak", "offline", "tone"):
        ok, used_provider = _synthesize_with_espeak_or_tone(clean_text, target, speed)
    else:
        # auto: OpenAI/CosyVoice if configured -> edge-tts -> espeak-ng -> tone WAV
        if get_setting("tts_api_key", "") or get_setting("siliconflow_api_key", ""):
            ok = _synthesize_with_openai_api(clean_text, target, norm_voice, speed)
            if ok:
                used_provider = "openai_cosyvoice"
        if not ok:
            ok = _synthesize_with_edge_tts(clean_text, target, norm_voice, speed)
            if ok:
                used_provider = "edge_tts"

    if not ok:
        ok, used_provider = _synthesize_with_espeak_or_tone(clean_text, target, speed)

    duration_sec = _measure_duration(target, clean_text, speed)
    return {
        "ok": ok,
        "path": str(target),
        "duration_sec": duration_sec,
        "provider": used_provider or "unknown",
        "voice": norm_voice,
        "text": clean_text,
    }


def _concat_audio_files(audio_paths: list[Path], out_mp3: Path) -> bool:
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg or not audio_paths:
        return False
    list_file = out_mp3.parent / "audio_concat.txt"
    lines = [f"file '{str(p.resolve()).replace(chr(39), chr(39) + chr(92) + chr(39) + chr(39))}'" for p in audio_paths]
    list_file.write_text("\n".join(lines), encoding="utf-8")
    res = subprocess.run(
        [
            ffmpeg,
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(list_file),
            "-ar",
            "44100",
            "-ac",
            "2",
            "-c:a",
            "libmp3lame",
            "-b:a",
            "160k",
            str(out_mp3),
        ],
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )
    if res.returncode == 0 and out_mp3.exists() and out_mp3.stat().st_size > 256:
        return True
    # Fallback: decode & re-encode via filter_complex concat in case formats differ.
    cmd = [ffmpeg, "-y"]
    for p in audio_paths:
        cmd.extend(["-i", str(p)])
    filter_inputs = "".join(f"[{i}:a]aresample=44100,aformat=channel_layouts=stereo[a{i}];" for i in range(len(audio_paths)))
    concat_refs = "".join(f"[a{i}]" for i in range(len(audio_paths)))
    filter_complex = f"{filter_inputs}{concat_refs}concat=n={len(audio_paths)}:v=0:a=1[aout]"
    cmd.extend(["-filter_complex", filter_complex, "-map", "[aout]", "-c:a", "libmp3lame", "-b:a", "160k", str(out_mp3)])
    res2 = subprocess.run(cmd, capture_output=True, text=True, timeout=60, check=False)
    return res2.returncode == 0 and out_mp3.exists() and out_mp3.stat().st_size > 256


def synthesize_scenes(
    scenes: list[dict[str, Any]],
    work_dir: str | Path,
    voice: str = "zh-CN-YunxiNeural",
    provider: str = "auto",
    speed: float = 1.0,
) -> dict[str, Any]:
    """Synthesize voiceover per scene, measure exact durations via probe_media, and build voiceover.mp3."""
    wdir = Path(work_dir)
    wdir.mkdir(parents=True, exist_ok=True)
    updated_scenes: list[dict[str, Any]] = []
    audio_files: list[Path] = []
    providers_used: set[str] = set()
    cursor = 0.0

    for idx, scene in enumerate(scenes):
        sc = dict(scene)
        narration = str(sc.get("narration") or sc.get("text") or sc.get("voiceover") or sc.get("title") or "").strip()
        if not narration:
            narration = f"第 {idx + 1} 幕要点。"
        scene_audio = wdir / f"scene_{idx:02d}_vo.mp3"
        synth = synthesize_text_to_audio(
            text=narration,
            out_path=scene_audio,
            voice=str(sc.get("voice") or voice),
            speed=float(sc.get("speed") or speed or 1.0),
            provider=provider,
        )
        # Respect explicit minimum duration while anchoring to real measured audio length.
        real_dur = float(synth["duration_sec"])
        hint_dur = float(sc.get("min_duration_sec") or 0.0)
        scene_dur = round(max(real_dur, hint_dur, 2.0), 3)

        sc["narration"] = narration
        sc["audio_path"] = str(scene_audio)
        sc["audio_duration_sec"] = real_dur
        sc["duration_sec"] = scene_dur
        sc["start_sec"] = round(cursor, 3)
        sc["end_sec"] = round(cursor + scene_dur, 3)
        sc["tts_provider"] = synth["provider"]
        sc["voice"] = synth["voice"]
        providers_used.add(synth["provider"])
        audio_files.append(scene_audio)
        updated_scenes.append(sc)
        cursor += scene_dur

    voiceover_mp3 = wdir / "voiceover.mp3"
    if not _concat_audio_files(audio_files, voiceover_mp3) and audio_files:
        shutil.copyfile(audio_files[0], voiceover_mp3)

    total_duration = _measure_duration(voiceover_mp3, "", speed) if voiceover_mp3.exists() else cursor
    return {
        "scenes": updated_scenes,
        "voiceover_path": str(voiceover_mp3),
        "total_duration_sec": round(max(cursor, total_duration), 3),
        "providers_used": sorted(providers_used),
    }
