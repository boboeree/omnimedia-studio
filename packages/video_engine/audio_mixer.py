"""Procedural pure-Python stereo BGM generator (4 styles), transition whoosh SFX, and FFmpeg ducking mixer."""

from __future__ import annotations

import array
import logging
import math
import shutil
import subprocess
import wave
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)

BGM_STYLES: dict[str, dict[str, Any]] = {
    "tech_pulse": {
        "label": "科技脉冲 · 电子低音律动",
        "bpm": 108,
        "chords": [(220.0, 261.63, 329.63), (174.61, 220.0, 261.63), (196.0, 246.94, 293.66), (164.81, 196.0, 246.94)],
        "pulse_amp": 0.22,
        "pad_amp": 0.34,
    },
    "deep_narrative": {
        "label": "深度叙事 · 温暖大提琴氛围",
        "bpm": 72,
        "chords": [(146.83, 220.0, 261.63), (130.81, 196.0, 246.94), (116.54, 174.61, 220.0), (130.81, 196.0, 261.63)],
        "pulse_amp": 0.08,
        "pad_amp": 0.42,
    },
    "warm_piano": {
        "label": "人文钢琴 · 舒缓分解和弦",
        "bpm": 84,
        "chords": [(261.63, 329.63, 392.0), (220.0, 261.63, 329.63), (174.61, 220.0, 261.63), (196.0, 246.94, 293.66)],
        "pulse_amp": 0.28,
        "pad_amp": 0.26,
    },
    "news_beat": {
        "label": "播报节奏 · 利落信息流节拍",
        "bpm": 118,
        "chords": [(246.94, 293.66, 369.99), (196.0, 246.94, 293.66), (220.0, 277.18, 329.63), (185.0, 220.0, 277.18)],
        "pulse_amp": 0.26,
        "pad_amp": 0.28,
    },
}


def list_bgm_styles() -> list[dict[str, str]]:
    return [{"id": k, "label": v["label"]} for k, v in BGM_STYLES.items()]


def generate_bgm_wav(
    out_path: str | Path,
    duration_sec: float = 20.0,
    style: str = "tech_pulse",
    sample_rate: int = 24000,
) -> str:
    """Synthesize a stereo 16-bit PCM ambient BGM loop in pure Python (zero numpy dependency)."""
    target = Path(out_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    cfg = BGM_STYLES.get(style, BGM_STYLES["tech_pulse"])
    dur = max(2.0, min(600.0, float(duration_sec)))
    total_samples = int(sample_rate * dur)
    chords = cfg["chords"]
    beat_sec = 60.0 / float(cfg["bpm"])
    chord_sec = beat_sec * 4.0
    pad_amp = float(cfg["pad_amp"])
    pulse_amp = float(cfg["pulse_amp"])

    buf = array.array("h")
    prev_l = 0.0
    prev_r = 0.0
    lp_alpha = 0.12 if style in ("deep_narrative", "warm_piano") else 0.22

    for i in range(total_samples):
        t = i / sample_rate
        chord_idx = int(t / chord_sec) % len(chords)
        c_pos = (t % chord_sec) / chord_sec
        root, third, fifth = chords[chord_idx]

        # Smooth chord crossfade envelope
        chord_env = math.sin(math.pi * min(1.0, max(0.0, c_pos))) ** 0.35
        # Global fade-in/out
        fade = min(1.0, t / 0.8) * min(1.0, (dur - t) / 1.4)

        # Warm stereo detuned pad
        left = pad_amp * chord_env * (
            0.50 * math.sin(2.0 * math.pi * root * t)
            + 0.28 * math.sin(2.0 * math.pi * third * 1.002 * t)
            + 0.22 * math.sin(2.0 * math.pi * fifth * 0.998 * t)
        )
        right = pad_amp * chord_env * (
            0.50 * math.sin(2.0 * math.pi * root * 0.999 * t)
            + 0.28 * math.sin(2.0 * math.pi * third * 0.998 * t)
            + 0.22 * math.sin(2.0 * math.pi * fifth * 1.002 * t)
        )

        # Style-specific rhythmic accent / arpeggio
        beat_phase = (t % beat_sec) / beat_sec
        if style == "warm_piano":
            note_idx = int(t / (beat_sec * 0.5)) % 3
            note_freq = (root, third, fifth)[note_idx] * 2.0
            arp_phase = (t % (beat_sec * 0.5)) / (beat_sec * 0.5)
            plucked = pulse_amp * math.exp(-5.0 * arp_phase) * math.sin(2.0 * math.pi * note_freq * t)
            left += plucked * 0.9
            right += plucked * 1.05
        else:
            kick = pulse_amp * math.exp(-9.0 * beat_phase) * math.sin(2.0 * math.pi * (root * 0.5) * t)
            left += kick
            right += kick

        # Gentle one-pole low-pass filter to keep BGM silky under Chinese voiceover.
        prev_l += lp_alpha * (left - prev_l)
        prev_r += lp_alpha * (right - prev_r)

        sl = int(max(-32767, min(32767, prev_l * fade * 9800)))
        sr = int(max(-32767, min(32767, prev_r * fade * 9800)))
        buf.append(sl)
        buf.append(sr)

    with wave.open(str(target), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(buf.tobytes())
    return str(target)


def generate_whoosh_sfx(
    out_path: str | Path,
    duration_sec: float = 0.36,
    sample_rate: int = 24000,
) -> str:
    """Synthesize a crisp subtle stereo scene-transition whoosh + soft chime SFX."""
    target = Path(out_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    total = int(sample_rate * max(0.2, min(1.2, duration_sec)))
    buf = array.array("h")
    # Deterministic pseudo-noise LCG for repeatable subtle air sweep.
    state = 1337
    lp = 0.0
    for i in range(total):
        p = i / max(1, total - 1)
        t = i / sample_rate
        state = (1103515245 * state + 12345) & 0x7FFFFFFF
        noise = ((state / 0x3FFFFFFF) - 1.0)
        alpha = 0.05 + 0.30 * math.sin(math.pi * p)
        lp += alpha * (noise - lp)
        env = math.sin(math.pi * p) ** 1.6
        chime = 0.16 * math.exp(-7.0 * p) * math.sin(2.0 * math.pi * 660.0 * t)
        val = (lp * 0.55 + chime) * env
        pan_l = 1.0 - 0.35 * p
        pan_r = 0.65 + 0.35 * p
        buf.append(int(max(-32767, min(32767, val * pan_l * 7200))))
        buf.append(int(max(-32767, min(32767, val * pan_r * 7200))))

    with wave.open(str(target), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(buf.tobytes())
    return str(target)


def mix_voice_bgm_sfx(
    voice_path: str | Path,
    bgm_path: str | Path,
    out_audio_path: str | Path,
    duration_sec: float,
    transition_times: list[float] | None = None,
    sfx_path: str | Path | None = None,
    bgm_volume: float = 0.22,
    ducking: bool = True,
) -> str:
    """Mix voiceover with ducked procedural BGM and optional transition whoosh SFX using FFmpeg."""
    ffmpeg = shutil.which("ffmpeg")
    target = Path(out_audio_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    if not ffmpeg:
        shutil.copyfile(voice_path, target)
        return str(target)

    dur = max(1.0, float(duration_sec))
    trans = [round(t, 3) for t in (transition_times or []) if 0.2 < t < dur - 0.2][:10]
    use_sfx = bool(sfx_path and Path(sfx_path).exists() and trans)

    def _build_cmd(with_sidechain: bool) -> list[str]:
        cmd = [ffmpeg, "-y", "-i", str(voice_path), "-i", str(bgm_path)]
        if use_sfx:
            cmd.extend(["-i", str(sfx_path)])
        parts = [
            f"[0:a]aresample=44100,aformat=channel_layouts=stereo,apad=whole_dur={dur:.3f},asplit=2[vo][vo_sc]"
            if with_sidechain
            else f"[0:a]aresample=44100,aformat=channel_layouts=stereo,apad=whole_dur={dur:.3f}[vo]",
            f"[1:a]aresample=44100,aformat=channel_layouts=stereo,volume={bgm_volume:.3f},atrim=0:{dur:.3f},afade=t=out:st={max(0.0, dur - 1.2):.3f}:d=1.2[bgm_raw]",
        ]
        if with_sidechain:
            parts.append(
                "[bgm_raw][vo_sc]sidechaincompress=threshold=0.04:ratio=6:attack=20:release=350[bgm_mix]"
            )
        else:
            parts.append("[bgm_raw]anull[bgm_mix]")

        mix_inputs = "[vo][bgm_mix]"
        mix_count = 2
        if use_sfx:
            # Delay copies of whoosh SFX at each scene boundary.
            splits = "".join(f"[sfx_in{i}]" for i in range(len(trans)))
            parts.append(f"[2:a]aresample=44100,aformat=channel_layouts=stereo,volume=0.42,asplit={len(trans)}{splits}")
            delayed_refs = []
            for i, ts in enumerate(trans):
                ms = int(round(ts * 1000))
                parts.append(f"[sfx_in{i}]adelay={ms}|{ms}[sfxd{i}]")
                delayed_refs.append(f"[sfxd{i}]")
            if len(delayed_refs) == 1:
                parts.append(f"{delayed_refs[0]}anull[sfx_all]")
            else:
                parts.append(f"{''.join(delayed_refs)}amix=inputs={len(delayed_refs)}:normalize=0[sfx_all]")
            mix_inputs += "[sfx_all]"
            mix_count = 3

        parts.append(f"{mix_inputs}amix=inputs={mix_count}:duration=first:dropout_transition=0:normalize=0[aout]")
        cmd.extend(
            [
                "-filter_complex",
                ";".join(parts),
                "-map",
                "[aout]",
                "-t",
                f"{dur:.3f}",
                "-c:a",
                "aac",
                "-b:a",
                "160k",
                "-ar",
                "44100",
                str(target),
            ]
        )
        return cmd

    if ducking:
        res = subprocess.run(_build_cmd(with_sidechain=True), capture_output=True, text=True, timeout=60, check=False)
        if res.returncode == 0 and target.exists() and target.stat().st_size > 512:
            return str(target)
        logger.debug("sidechaincompress fallback to gentle amix: %s", res.stderr[-250:])

    res2 = subprocess.run(_build_cmd(with_sidechain=False), capture_output=True, text=True, timeout=60, check=False)
    if res2.returncode == 0 and target.exists() and target.stat().st_size > 512:
        return str(target)

    logger.warning("Audio mix fallback to voiceover only: %s", res2.stderr[-300:])
    shutil.copyfile(voice_path, target)
    return str(target)
