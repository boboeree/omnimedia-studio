"""5-Track OmniCutProject JSON Timeline Schema, Clip Normalizer, and Real PCM Audio Waveform Peak Extractor."""

from __future__ import annotations

import array
import hashlib
import math
import shutil
import subprocess
import uuid
import wave
from pathlib import Path
from typing import Any

from packages.core.config import STORAGE_DIR
from packages.core.media_probe import media_url_for

from .keyframes import PROPERTY_DEFAULTS, normalize_keyframe_list
from .presets_and_luts import COLOR_GRADE_PRESETS, TRANSITION_CATALOG

CANVAS_PRESETS_720P: dict[str, tuple[int, int]] = {
    "9:16": (720, 1280),
    "16:9": (1280, 720),
    "3:4": (810, 1080),
    "4:3": (1080, 810),
    "1:1": (1080, 1080),
}

CANVAS_PRESETS_1080P: dict[str, tuple[int, int]] = {
    "9:16": (1080, 1920),
    "16:9": (1920, 1080),
    "3:4": (1080, 1440),
    "4:3": (1440, 1080),
    "1:1": (1080, 1080),
}

TRACK_DEFINITIONS: list[dict[str, Any]] = [
    {
        "id": "V1",
        "kind": "main_video",
        "type": "video",
        "name": "V1 主视频轨",
        "role_group": "visual",
        "z_index": 10,
    },
    {
        "id": "V2",
        "kind": "pip_overlay",
        "type": "pip",
        "name": "V2 画中画/图表轨",
        "role_group": "visual",
        "z_index": 20,
    },
    {
        "id": "FX",
        "kind": "motion_graphics",
        "type": "fx",
        "name": "FX AE动效铭牌轨",
        "role_group": "overlay",
        "z_index": 30,
    },
    {
        "id": "T1",
        "kind": "subtitles",
        "type": "subtitle",
        "name": "T1 智能字幕轨",
        "role_group": "subtitle",
        "z_index": 40,
    },
    {
        "id": "A1",
        "kind": "voiceover",
        "type": "audio",
        "name": "A1 人声配音轨",
        "role_group": "audio",
        "z_index": 1,
    },
    {
        "id": "A2",
        "kind": "bgm_sfx",
        "type": "audio",
        "name": "A2 声波BGM与音效轨",
        "role_group": "audio",
        "z_index": 2,
    },
]

TRACK_ORDER: tuple[str, ...] = ("V1", "V2", "FX", "T1", "A1", "A2")
_WAVEFORM_CACHE: dict[tuple[str, int], list[float]] = {}


def new_clip_id(prefix: str = "clip") -> str:
    """Generate a compact readable clip ID."""
    return f"{prefix}_{uuid.uuid4().hex[:8]}"


def resolve_local_media_path(raw_path_or_url: str | Path | None) -> str:
    """Resolve a `/media/...`, `/storage/...`, or local filesystem path to an absolute file path if it exists."""
    if not raw_path_or_url:
        return ""
    raw = str(raw_path_or_url).strip()
    if not raw or raw.startswith(("http://", "https://", "data:")):
        return ""
    if raw.startswith("/media/"):
        cand = STORAGE_DIR / raw[len("/media/") :]
        return str(cand.resolve()) if cand.exists() else str(cand)
    if raw.startswith("/storage/"):
        cand = STORAGE_DIR / raw[len("/storage/") :]
        return str(cand.resolve()) if cand.exists() else str(cand)
    cand = Path(raw)
    if cand.exists():
        return str(cand.resolve())
    rel_cand = STORAGE_DIR / raw.lstrip("/")
    if rel_cand.exists():
        return str(rel_cand.resolve())
    return raw


def resolve_media_urls(raw_path_or_url: str | Path | None) -> tuple[str, str, str]:
    """Return `(abs_path, media_url, storage_url)` for any file under `STORAGE_DIR`."""
    if not raw_path_or_url:
        return ("", "", "")
    raw = str(raw_path_or_url).strip()
    if raw.startswith(("http://", "https://")):
        return ("", raw, raw)
    abs_p = resolve_local_media_path(raw)
    m_url = media_url_for(abs_p) if abs_p else ""
    if not m_url and raw.startswith("/media/"):
        m_url = raw
    elif not m_url and raw.startswith("/storage/"):
        m_url = "/media/" + raw[len("/storage/") :]
    s_url = ("/storage/" + m_url[len("/media/") :]) if m_url.startswith("/media/") else ""
    return (abs_p, m_url, s_url)


def synthetic_waveform_peaks(
    seed_key: str,
    num_bars: int = 56,
    is_voice: bool = True,
) -> list[float]:
    """Generate realistic speech-cadence or music-beat normalized waveform peaks in [0.08, 0.96]."""
    count = max(12, min(256, int(num_bars or 56)))
    digest = hashlib.sha256((seed_key or "omnicut_audio").encode("utf-8")).digest()
    peaks: list[float] = []
    for i in range(count):
        b = digest[i % len(digest)] / 255.0
        phase = i / max(1, count - 1)
        if is_voice:
            # Syllable bursts separated by natural breathing dips
            syllable = abs(math.sin(phase * math.pi * 7.5 + b * 2.1)) ** 0.65
            breath = 0.22 if (i % 11 in (0, 10)) else 1.0
            val = (0.20 + 0.72 * syllable * (0.55 + 0.45 * b)) * breath
        else:
            # Smooth musical beat pulse with fade-in/out
            beat = 0.42 + 0.36 * abs(math.sin(phase * math.pi * 12.0)) + 0.18 * b
            env = min(1.0, phase * 8.0) * min(1.0, (1.0 - phase) * 6.0 + 0.18)
            val = beat * env
        peaks.append(round(max(0.08, min(0.98, val)), 3))
    return peaks


def extract_waveform_peaks(
    audio_path: str | Path | None,
    num_bars: int = 56,
    is_voice: bool = True,
    seed_hint: str = "",
) -> list[float]:
    """Extract real PCM amplitude peak bars `[0..1]` from WAV/MP3/M4A/MP4 audio with instant caching."""
    bars = max(12, min(240, int(num_bars or 56)))
    resolved = resolve_local_media_path(audio_path)
    if not resolved or not Path(resolved).is_file():
        return synthetic_waveform_peaks(seed_hint or str(audio_path or "audio"), num_bars=bars, is_voice=is_voice)

    cache_key = (resolved, bars)
    if cache_key in _WAVEFORM_CACHE:
        return list(_WAVEFORM_CACHE[cache_key])

    samples: array.array[int] = array.array("h")
    path_obj = Path(resolved)

    # Fast path 1: Pure Python `wave` reader for .wav files
    if path_obj.suffix.lower() == ".wav":
        try:
            with wave.open(str(path_obj), "rb") as wf:
                if wf.getsampwidth() == 2:
                    n_frames = wf.getnframes()
                    n_ch = max(1, wf.getnchannels())
                    raw_bytes = wf.readframes(min(n_frames, 24000 * 180))
                    all_s = array.array("h")
                    all_s.frombytes(raw_bytes[: len(raw_bytes) - (len(raw_bytes) % 2)])
                    step = max(1, n_ch * max(1, len(all_s) // (bars * 120)))
                    samples = array.array("h", all_s[::step])
        except (OSError, wave.Error, EOFError):
            samples = array.array("h")

    # Fast path 2: Downsampled mono 1600Hz PCM pipe via FFmpeg (<30ms for MP3/M4A/MP4)
    if len(samples) < bars:
        ffmpeg = shutil.which("ffmpeg")
        if ffmpeg:
            try:
                proc = subprocess.run(
                    [
                        ffmpeg,
                        "-v",
                        "error",
                        "-t",
                        "180",
                        "-i",
                        str(path_obj),
                        "-vn",
                        "-ac",
                        "1",
                        "-ar",
                        "1600",
                        "-f",
                        "s16le",
                        "pipe:1",
                    ],
                    capture_output=True,
                    timeout=8,
                    check=False,
                )
                if proc.returncode == 0 and len(proc.stdout) >= bars * 2:
                    usable = proc.stdout[: len(proc.stdout) - (len(proc.stdout) % 2)]
                    samples = array.array("h")
                    samples.frombytes(usable)
            except (OSError, subprocess.SubprocessError):
                samples = array.array("h")

    if len(samples) < bars:
        fallback = synthetic_waveform_peaks(resolved, num_bars=bars, is_voice=is_voice)
        _WAVEFORM_CACHE[cache_key] = fallback
        return list(fallback)

    chunk = max(1, len(samples) // bars)
    raw_peaks: list[float] = []
    for i in range(bars):
        seg = samples[i * chunk : (i + 1) * chunk]
        if not seg:
            raw_peaks.append(0.08)
            continue
        # Blend RMS and peak so speech dynamics look crisp like JianYing / Premiere waveforms
        sq_sum = 0.0
        max_abs = 0
        for s in seg:
            a = abs(int(s))
            if a > max_abs:
                max_abs = a
            sq_sum += float(a * a)
        rms = math.sqrt(sq_sum / len(seg))
        val = (0.55 * (max_abs / 32768.0)) + (0.45 * min(1.0, (rms / 16384.0)))
        raw_peaks.append(val)

    ceiling = max(max(raw_peaks, default=0.01), 0.02)
    normalized = [round(max(0.06, min(1.0, (p / ceiling) ** 0.85)), 3) for p in raw_peaks]
    _WAVEFORM_CACHE[cache_key] = normalized
    return list(normalized)


def build_canvas_spec(
    aspect_ratio: str = "9:16",
    resolution: str = "720p",
    fps: float = 30.0,
    bg_color: str = "#15181E",
    width: int = 0,
    height: int = 0,
) -> dict[str, Any]:
    """Build normalized `canvas` metadata for an OmniCutProject."""
    ratio = str(aspect_ratio or "9:16").strip()
    table = CANVAS_PRESETS_1080P if str(resolution).lower() == "1080p" else CANVAS_PRESETS_720P
    if ratio not in table:
        ratio = "16:9" if (int(width or 0) > int(height or 0) and int(width or 0) > 0) else "9:16"
    pw, ph = table[ratio]
    w = int(width) if int(width or 0) > 0 else pw
    h = int(height) if int(height or 0) > 0 else ph
    # Enforce even pixel dimensions for H.264 yuv420p compatibility
    w = max(160, w - (w % 2))
    h = max(160, h - (h % 2))
    return {
        "width": w,
        "height": h,
        "aspect_ratio": ratio,
        "fps": round(max(12.0, min(60.0, float(fps or 30.0))), 2),
        "bg_color": str(bg_color or "#15181E"),
    }


def _build_keyframes_map(flat_keyframes: list[dict[str, Any]]) -> dict[str, list[dict[str, Any]]]:
    by_prop: dict[str, list[dict[str, Any]]] = {}
    for kf in flat_keyframes:
        prop = str(kf.get("property") or "scale").strip() or "scale"
        by_prop.setdefault(prop, []).append(kf)
    return by_prop


def normalize_clip(raw_clip: dict[str, Any], track_id: str, index: int = 0) -> dict[str, Any]:
    """Normalize a clip dictionary for any of the 5 track roles (`V1`, `V2`, `FX`, `T1`, `A1`/`A2`)."""
    c = dict(raw_clip) if isinstance(raw_clip, dict) else {}
    tid = str(track_id or c.get("track_id") or "V1").upper()
    cid = str(c.get("id") or new_clip_id(f"c_{tid.lower()}_{index:02d}"))

    start_sec = round(max(0.0, float(c.get("start_sec", c.get("start", 0.0)) or 0.0)), 3)
    raw_dur = c.get("duration_sec", c.get("duration"))
    if raw_dur is None and c.get("end_sec") is not None:
        raw_dur = max(0.2, float(c["end_sec"]) - start_sec)
    duration_sec = round(max(0.15, float(raw_dur if raw_dur is not None else 3.0)), 3)
    speed = round(max(0.25, min(4.0, float(c.get("speed") or 1.0))), 3)
    in_sec = round(max(0.0, float(c.get("in_sec", 0.0) or 0.0)), 3)
    out_raw = c.get("out_sec")
    out_sec = round(
        max(in_sec + 0.1, float(out_raw)) if out_raw is not None and float(out_raw) > in_sec else round(in_sec + duration_sec * speed, 3),
        3,
    )

    raw_media = (
        c.get("media_path")
        or c.get("file_path")
        or c.get("clip_path")
        or c.get("audio_path")
        or c.get("card_path")
        or c.get("media_url")
        or c.get("src")
        or ""
    )
    abs_path, m_url, s_url = resolve_media_urls(raw_media)
    raw_thumb = c.get("thumbnail_path") or c.get("card_path") or c.get("thumbnail_url") or ""
    thumb_abs, thumb_url, _ = resolve_media_urls(raw_thumb)
    if not thumb_url and abs_path.lower().endswith((".png", ".jpg", ".jpeg", ".webp")):
        thumb_url = m_url
        thumb_abs = abs_path

    # Normalize keyframes (accept flat list OR dict-by-property)
    raw_kfs = c.get("keyframes") if c.get("keyframes") is not None else c.get("keyframes_map")
    flat_kfs: list[dict[str, Any]] = []
    if isinstance(raw_kfs, dict):
        for prop_name, prop_list in raw_kfs.items():
            flat_kfs.extend(normalize_keyframe_list(prop_list, prop=str(prop_name)))
    elif isinstance(raw_kfs, list):
        # Group by property to deduplicate per property cleanly
        props_seen = {str(item.get("property") or "scale") for item in raw_kfs if isinstance(item, dict)}
        if not props_seen:
            props_seen = {"scale"}
        for p_name in sorted(props_seen):
            flat_kfs.extend(normalize_keyframe_list(raw_kfs, prop=p_name))

    # Base transform & filter params
    raw_tf = c.get("transform") if isinstance(c.get("transform"), dict) else {}
    default_scale = 0.38 if tid == "V2" else 1.0
    default_x = 0.26 if tid == "V2" else 0.0
    default_y = -0.24 if tid == "V2" else 0.0
    transform = {
        "x": round(float(raw_tf.get("x", c.get("x", default_x))), 4),
        "y": round(float(raw_tf.get("y", c.get("y", default_y))), 4),
        "scale": round(max(0.05, min(5.0, float(raw_tf.get("scale", c.get("scale", default_scale))))), 4),
        "rotation": round(float(raw_tf.get("rotation", c.get("rotation", 0.0))), 3),
        "opacity": round(max(0.0, min(1.0, float(raw_tf.get("opacity", c.get("opacity", 1.0))))), 4),
        "border_radius": int(raw_tf.get("border_radius", c.get("border_radius", 14 if tid == "V2" else 0)) or 0),
    }

    raw_fp = c.get("filter_params") if isinstance(c.get("filter_params"), dict) else {}
    filter_params = {
        "brightness": round(float(raw_fp.get("brightness", PROPERTY_DEFAULTS["brightness"])), 4),
        "contrast": round(float(raw_fp.get("contrast", PROPERTY_DEFAULTS["contrast"])), 4),
        "saturation": round(float(raw_fp.get("saturation", PROPERTY_DEFAULTS["saturation"])), 4),
    }

    transition_in = str(c.get("transition_in") or "none").strip().lower()
    if transition_in not in TRANSITION_CATALOG:
        transition_in = "fade"
    trans_default = float(TRANSITION_CATALOG[transition_in]["default_sec"])
    transition_sec = (
        0.0
        if transition_in == "none"
        else round(max(0.15, min(duration_sec * 0.45, float(c.get("transition_sec") or trans_default))), 3)
    )

    # Infer clip_type cleanly
    clip_type = str(c.get("clip_type") or "").strip().lower()
    if not clip_type:
        if tid == "V1":
            clip_type = "image" if abs_path.lower().endswith((".png", ".jpg", ".jpeg", ".webp")) else "video"
        elif tid == "V2":
            clip_type = "chart" if "chart" in abs_path.lower() or abs_path.lower().endswith(".png") else "pip"
        elif tid == "FX":
            clip_type = str(c.get("fx_type") or "lower_third")
        elif tid == "T1":
            clip_type = "subtitle"
        elif tid == "A1":
            clip_type = "voiceover"
        else:
            clip_type = "bgm"

    base: dict[str, Any] = {
        "id": cid,
        "track_id": tid,
        "clip_type": clip_type,
        "title": str(c.get("title") or c.get("text") or c.get("headline") or f"{tid} 片段 {index + 1}").strip(),
        "start_sec": start_sec,
        "duration_sec": duration_sec,
        "end_sec": round(start_sec + duration_sec, 3),
        "in_sec": in_sec,
        "out_sec": out_sec,
        "speed": speed,
        "media_path": abs_path,
        "media_url": m_url,
        "storage_url": s_url,
        "src": m_url or s_url,
        "thumbnail_path": thumb_abs,
        "thumbnail_url": thumb_url,
        "transition_in": transition_in,
        "transition_sec": transition_sec,
        "transform": transform,
        "filter_params": filter_params,
        "keyframes": flat_kfs,
        "keyframes_map": _build_keyframes_map(flat_kfs),
        "has_keyframes": len(flat_kfs) > 0,
    }

    # Track-specific rich properties
    if tid == "V2":
        base.update(
            {
                "x": transform["x"],
                "y": transform["y"],
                "scale": transform["scale"],
                "rotation": transform["rotation"],
                "opacity": transform["opacity"],
                "border_radius": transform["border_radius"],
            }
        )
    elif tid == "FX":
        sub_val = str(c.get("sub_text") or c.get("subtitle") or "").strip()
        fx_kind = str(c.get("fx_type") or c.get("kind") or clip_type or "lower_third")
        base.update(
            {
                "fx_type": fx_kind,
                "kind": fx_kind,
                "headline": str(c.get("headline") or c.get("title") or "声浪工坊 · 核心实证").strip(),
                "sub_text": sub_val,
                "subtitle": sub_val,
                "accent_color": str(c.get("accent_color") or "#E34D1C"),
                "bg_color": str(c.get("bg_color") or "#15181E"),
                "y_pct": round(max(0.02, min(0.92, float(c.get("y_pct", 0.72)))), 3),
                "entrance_anim": str(c.get("entrance_anim") or c.get("entrance") or "slide_left"),
                "exit_anim": str(c.get("exit_anim") or "fade_out"),
            }
        )
    elif tid == "T1":
        text_val = str(c.get("text") or c.get("title") or "").strip()
        base.update(
            {
                "text": text_val,
                "title": text_val[:28] or base["title"],
                "font_size": int(c.get("font_size") or 46),
                "text_color": str(c.get("text_color") or "#FFFFFF"),
                "highlight_color": str(c.get("highlight_color") or "#E34D1C"),
                "highlighted_keywords": list(c.get("highlighted_keywords") or []),
                "stroke_color": str(c.get("stroke_color") or "#15181E"),
                "stroke_width": int(c.get("stroke_width") if c.get("stroke_width") is not None else 4),
                "bg_pill": bool(c.get("bg_pill", True)),
                "bg_color": str(c.get("bg_color") or "rgba(21,24,30,0.72)"),
                "y_pct": round(max(0.10, min(0.94, float(c.get("y_pct", 0.76)))), 3),
                "entrance_anim": str(c.get("entrance_anim") or "pop_bounce"),
            }
        )
    elif tid in ("A1", "A2"):
        is_vo = tid == "A1" or clip_type == "voiceover"
        default_gain = 1.0 if is_vo else (0.42 if clip_type == "sfx" else 0.18)
        peaks = c.get("waveform_peaks")
        if not isinstance(peaks, list) or len(peaks) < 8:
            peaks = extract_waveform_peaks(
                abs_path,
                num_bars=64 if duration_sec >= 8.0 else 36,
                is_voice=is_vo,
                seed_hint=f"{cid}:{base['title']}",
            )
        base.update(
            {
                "gain": round(max(0.0, min(2.5, float(c.get("gain", c.get("volume", default_gain))))), 3),
                "auto_duck": bool(c.get("auto_duck", not is_vo and clip_type == "bgm")),
                "fade_in_sec": round(max(0.0, float(c.get("fade_in_sec", 0.0 if is_vo else 0.5))), 3),
                "fade_out_sec": round(max(0.0, float(c.get("fade_out_sec", 0.0 if is_vo else 1.0))), 3),
                "waveform_peaks": peaks,
            }
        )

    # Preserve extra custom metadata (e.g. narration, speaker, badge, chapter_index)
    for extra_key in ("narration", "speaker", "badge", "chapter_title", "chapter_index", "bgm_style"):
        if extra_key in c and extra_key not in base:
            base[extra_key] = c[extra_key]

    return base


def normalize_timeline(
    raw_timeline: dict[str, Any] | None,
    *,
    project_id: int | str = 0,
    title: str = "",
    aspect_ratio: str = "9:16",
) -> dict[str, Any]:
    """Validate and normalize an `OmniCutProject` timeline JSON object."""
    tl = dict(raw_timeline) if isinstance(raw_timeline, dict) else {}
    raw_canvas = tl.get("canvas") if isinstance(tl.get("canvas"), dict) else {}
    eff_ratio = str(raw_canvas.get("aspect_ratio") or tl.get("aspect_ratio") or aspect_ratio or "9:16").strip()
    canvas = build_canvas_spec(
        aspect_ratio=eff_ratio,
        fps=float(raw_canvas.get("fps") or 30.0),
        bg_color=str(raw_canvas.get("bg_color") or "#15181E"),
        width=int(raw_canvas.get("width") or 0),
        height=int(raw_canvas.get("height") or 0),
    )

    color_preset = str(tl.get("color_grade_preset") or "clean_broadcast").strip().lower()
    if color_preset not in COLOR_GRADE_PRESETS:
        color_preset = "clean_broadcast"

    # Extract clips per track whether `tracks` was passed as list of track objects or dict by track_id
    clips_by_track: dict[str, list[dict[str, Any]]] = {tid: [] for tid in TRACK_ORDER}
    raw_tracks = tl.get("tracks")
    if isinstance(raw_tracks, dict):
        for k, v in raw_tracks.items():
            uk = str(k).upper()
            if uk == "A1+A2" and isinstance(v, list):
                for item in v:
                    sub_t = "A1" if str(item.get("clip_type", "")) == "voiceover" else "A2"
                    clips_by_track[sub_t].append(item)
            elif uk in clips_by_track:
                if isinstance(v, list):
                    clips_by_track[uk].extend(v)
                elif isinstance(v, dict) and isinstance(v.get("clips"), list):
                    clips_by_track[uk].extend(v["clips"])
    elif isinstance(raw_tracks, list):
        for tr_obj in raw_tracks:
            if not isinstance(tr_obj, dict):
                continue
            tid = str(tr_obj.get("id") or tr_obj.get("track_id") or "").upper()
            raw_list = tr_obj.get("clips") if isinstance(tr_obj.get("clips"), list) else []
            if tid == "A1+A2":
                for item in raw_list:
                    if not isinstance(item, dict):
                        continue
                    sub_t = str(item.get("track_id") or "").upper()
                    if sub_t not in ("A1", "A2"):
                        sub_t = "A1" if str(item.get("clip_type", "")) == "voiceover" else "A2"
                    clips_by_track[sub_t].append(item)
            elif tid in clips_by_track:
                clips_by_track[tid].extend(raw_list)
    elif isinstance(tl.get("track_map"), dict):
        for k, v in tl["track_map"].items():
            uk = str(k).upper()
            if uk in clips_by_track and isinstance(v, list):
                clips_by_track[uk].extend(v)

    normalized_tracks: list[dict[str, Any]] = []
    track_map: dict[str, list[dict[str, Any]]] = {}
    max_end_sec = 0.0

    # Preserve muted/locked flags if passed on track objects
    track_flags: dict[str, dict[str, bool]] = {}
    if isinstance(raw_tracks, list):
        for tr_obj in raw_tracks:
            if isinstance(tr_obj, dict) and tr_obj.get("id"):
                track_flags[str(tr_obj["id"]).upper()] = {
                    "muted": bool(tr_obj.get("muted", False)),
                    "locked": bool(tr_obj.get("locked", False)),
                }

    for t_def in TRACK_DEFINITIONS:
        tid = t_def["id"]
        norm_clips = [
            normalize_clip(raw_c, tid, idx)
            for idx, raw_c in enumerate(clips_by_track.get(tid, []))
            if isinstance(raw_c, dict)
        ]
        norm_clips.sort(key=lambda item: (item["start_sec"], item["id"]))
        for c_item in norm_clips:
            if tid in ("V1", "V2", "FX", "T1", "A1"):
                max_end_sec = max(max_end_sec, float(c_item["end_sec"]))
        # Only let BGM extend duration if there are no V1/A1 clips at all
        if max_end_sec <= 0.0:
            for c_item in norm_clips:
                max_end_sec = max(max_end_sec, float(c_item["end_sec"]))

        flags = track_flags.get(tid, {})
        track_entry = {
            **t_def,
            "track_id": tid,
            "muted": flags.get("muted", False),
            "locked": flags.get("locked", False),
            "clip_count": len(norm_clips),
            "clips": norm_clips,
        }
        normalized_tracks.append(track_entry)
        track_map[tid] = norm_clips

    declared_dur = float(tl.get("duration_sec") or 0.0)
    final_duration = round(max_end_sec if max_end_sec > 0.0 else max(3.0, declared_dur), 3)

    # Trim BGM clips that overshoot final_duration when V1/A1 define a tighter master duration
    if max_end_sec > 0.0 and track_map.get("A2"):
        for bgm_clip in track_map["A2"]:
            if bgm_clip["start_sec"] < final_duration and bgm_clip["end_sec"] > final_duration + 0.25:
                bgm_clip["duration_sec"] = round(max(0.2, final_duration - bgm_clip["start_sec"]), 3)
                bgm_clip["end_sec"] = round(bgm_clip["start_sec"] + bgm_clip["duration_sec"], 3)

    total_clips = sum(len(v) for v in track_map.values())
    total_kfs = sum(len(c["keyframes"]) for v in track_map.values() for c in v)

    return {
        "schema_version": "omnicut.v1",
        "id": project_id or tl.get("id") or 0,
        "title": str(title or tl.get("title") or "OmniCut 5轨时间轴精剪工程").strip(),
        "aspect_ratio": canvas["aspect_ratio"],
        "canvas": canvas,
        "duration_sec": final_duration,
        "color_grade_preset": color_preset,
        "color_grade_info": COLOR_GRADE_PRESETS[color_preset],
        "tracks": normalized_tracks,
        "track_map": track_map,
        "stats": {
            "tracks_count": len(normalized_tracks),
            "logical_5_track_architecture": ["V1", "V2", "FX", "T1", "A1+A2"],
            "total_clips": total_clips,
            "total_keyframes": total_kfs,
            "v1_clips": len(track_map["V1"]),
            "v2_clips": len(track_map["V2"]),
            "fx_clips": len(track_map["FX"]),
            "t1_subtitles": len(track_map["T1"]),
            "a1_voiceovers": len(track_map["A1"]),
            "a2_bgm_sfx": len(track_map["A2"]),
        },
        "markers": list(tl.get("markers") or []),
    }
