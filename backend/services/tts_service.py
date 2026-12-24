"""Neural TTS voiceover synthesizer (edge-tts) with espeak-ng/WAV fallback & exact SRT alignment."""
from __future__ import annotations

import asyncio
import math
import struct
import subprocess
import wave
from pathlib import Path
from typing import Any, Dict, List

from backend.services.video_extractor import probe_media


def _fmt_srt_time(seconds: float) -> str:
    ms = int(round(max(0.0, seconds) * 1000))
    hrs, ms = divmod(ms, 3_600_000)
    mins, ms = divmod(ms, 60_000)
    secs, ms = divmod(ms, 1000)
    return f"{hrs:02d}:{mins:02d}:{secs:02d},{ms:03d}"


def _write_fallback_tone_wav(wav_path: Path, duration_sec: float) -> None:
    sr = 22050
    n_samples = int(sr * max(1.0, duration_sec))
    with wave.open(str(wav_path), "w") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        frames = bytearray()
        for i in range(n_samples):
            t = i / sr
            env = min(1.0, t * 8.0) * min(1.0, (duration_sec - t) * 8.0)
            val = int(2800 * env * (math.sin(2 * math.pi * 240 * t) + 0.4 * math.sin(2 * math.pi * 360 * t)))
            frames.extend(struct.pack("<h", max(-32767, min(32767, val))))
        wf.writeframes(bytes(frames))


async def _synth_edge_tts(text: str, voice_id: str, speech_rate: str, out_mp3: Path) -> bool:
    try:
        import edge_tts

        comm = edge_tts.Communicate(text=text, voice=voice_id, rate=speech_rate)
        await asyncio.wait_for(comm.save(str(out_mp3)), timeout=20.0)
        return out_mp3.exists() and out_mp3.stat().st_size > 512
    except Exception:
        return False


def _synth_espeak_fallback(text: str, out_mp3: Path) -> str:
    tmp_wav = out_mp3.with_suffix(".fallback.wav")
    try:
        res = subprocess.run(
            ["espeak-ng", "-v", "cmn", "-s", "165", "-w", str(tmp_wav), text],
            capture_output=True,
            timeout=15,
        )
        if res.returncode != 0 or not tmp_wav.exists() or tmp_wav.stat().st_size < 100:
            est_dur = max(2.8, min(14.0, len(text) / 4.6))
            _write_fallback_tone_wav(tmp_wav, est_dur)
            engine = "synth_wave_fallback"
        else:
            engine = "espeak_ng_cmn"
    except Exception:
        est_dur = max(2.8, min(14.0, len(text) / 4.6))
        _write_fallback_tone_wav(tmp_wav, est_dur)
        engine = "synth_wave_fallback"

    subprocess.run(
        ["ffmpeg", "-y", "-i", str(tmp_wav), "-ar", "44100", "-ac", "2", "-c:a", "libmp3lame", "-b:a", "128k", str(out_mp3)],
        capture_output=True,
        timeout=20,
    )
    try:
        tmp_wav.unlink()
    except OSError:
        pass
    return engine


async def synthesize_scenes_audio(
    scenes: List[Dict[str, Any]],
    voice_id: str,
    speech_rate: str,
    work_dir: Path,
) -> Dict[str, Any]:
    """Synthesize each scene separately, measure real duration via ffprobe, emit voiceover.mp3 + aligned.srt."""
    work_dir.mkdir(parents=True, exist_ok=True)
    segment_paths: List[Path] = []
    segment_durations: List[float] = []
    engines_used: List[str] = []
    srt_blocks: List[str] = []
    cursor = 0.0

    for idx, sc in enumerate(scenes, 1):
        narration = str(sc.get("narration") or sc.get("visual_title") or "关注声浪工坊。").strip()
        seg_mp3 = work_dir / f"seg_{idx:02d}.mp3"

        ok = await _synth_edge_tts(narration, voice_id, speech_rate, seg_mp3)
        if ok:
            # Re-encode to uniform stereo 44.1kHz MP3 for clean concat
            norm_mp3 = work_dir / f"seg_{idx:02d}_norm.mp3"
            subprocess.run(
                ["ffmpeg", "-y", "-i", str(seg_mp3), "-ar", "44100", "-ac", "2", "-c:a", "libmp3lame", "-b:a", "128k", str(norm_mp3)],
                capture_output=True,
                timeout=20,
            )
            if norm_mp3.exists() and norm_mp3.stat().st_size > 256:
                seg_mp3.unlink(missing_ok=True)
                norm_mp3.rename(seg_mp3)
            engines_used.append("edge_tts")
        else:
            eng = _synth_espeak_fallback(narration, seg_mp3)
            engines_used.append(eng)

        info = probe_media(seg_mp3)
        dur = max(1.8, float(info.get("duration") or sc.get("duration_hint") or 4.0))
        segment_paths.append(seg_mp3)
        segment_durations.append(round(dur, 2))

        start_s = cursor
        end_s = cursor + dur
        sub_text = str(sc.get("subtitle_highlight") or narration[:30]).strip()
        srt_blocks.append(f"{idx}\n{_fmt_srt_time(start_s)} --> {_fmt_srt_time(end_s)}\n{sub_text}\n")
        cursor = end_s

    # Concat segments into a single voiceover.mp3
    list_file = work_dir / "audio_concat.txt"
    list_file.write_text("\n".join(f"file '{p.resolve()}'" for p in segment_paths), encoding="utf-8")
    voiceover_mp3 = work_dir / "voiceover.mp3"
    subprocess.run(
        ["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(list_file), "-c:a", "libmp3lame", "-b:a", "128k", str(voiceover_mp3)],
        capture_output=True,
        timeout=30,
    )

    srt_path = work_dir / "subtitles.srt"
    srt_path.write_text("\n".join(srt_blocks), encoding="utf-8")

    return {
        "voiceover_path": str(voiceover_mp3),
        "srt_path": str(srt_path),
        "segment_paths": [str(p) for p in segment_paths],
        "segment_durations": segment_durations,
        "total_duration": round(cursor, 2),
        "engines_used": sorted(set(engines_used)),
    }
