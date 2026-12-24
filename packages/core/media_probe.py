"""Media probing, FFmpeg keyframe extraction, perceptual dHash, and /media URL mapping."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path
from typing import Any

from PIL import Image

from .config import STORAGE_DIR


def probe_media(file_path: str | Path) -> dict[str, Any]:
    """Probe a video/audio/image file using ffprobe (with Pillow fallback for images)."""
    path = Path(file_path)
    info: dict[str, Any] = {
        "path": str(path),
        "exists": path.is_file(),
        "size_bytes": path.stat().st_size if path.is_file() else 0,
        "duration_sec": 0.0,
        "width": 0,
        "height": 0,
        "fps": 0.0,
        "video_codec": "",
        "audio_codec": "",
        "has_video": False,
        "has_audio": False,
        "format_name": "",
    }
    if not path.is_file():
        return info

    try:
        raw = subprocess.check_output(
            [
                "ffprobe",
                "-v",
                "quiet",
                "-print_format",
                "json",
                "-show_format",
                "-show_streams",
                str(path),
            ],
            text=True,
            timeout=15,
            stderr=subprocess.DEVNULL,
        )
        data = json.loads(raw)
        fmt = data.get("format", {}) or {}
        info["format_name"] = str(fmt.get("format_name", ""))
        if fmt.get("duration") is not None:
            try:
                info["duration_sec"] = round(float(fmt["duration"]), 3)
            except (TypeError, ValueError):
                pass

        for stream in data.get("streams", []) or []:
            codec_type = stream.get("codec_type")
            if codec_type == "video" and not info["has_video"]:
                info["has_video"] = True
                info["video_codec"] = str(stream.get("codec_name", ""))
                info["width"] = int(stream.get("width") or 0)
                info["height"] = int(stream.get("height") or 0)
                rate = str(stream.get("r_frame_rate", "0/1"))
                if "/" in rate:
                    num, den = rate.split("/", 1)
                    try:
                        den_f = float(den)
                        if den_f > 0:
                            info["fps"] = round(float(num) / den_f, 3)
                    except ValueError:
                        pass
                if not info["duration_sec"] and stream.get("duration"):
                    try:
                        info["duration_sec"] = round(float(stream["duration"]), 3)
                    except (TypeError, ValueError):
                        pass
            elif codec_type == "audio" and not info["has_audio"]:
                info["has_audio"] = True
                info["audio_codec"] = str(stream.get("codec_name", ""))
                if not info["duration_sec"] and stream.get("duration"):
                    try:
                        info["duration_sec"] = round(float(stream["duration"]), 3)
                    except (TypeError, ValueError):
                        pass
        return info
    except (OSError, subprocess.SubprocessError, json.JSONDecodeError):
        pass

    # Fallback for static images if ffprobe is unavailable or fails
    try:
        with Image.open(path) as img:
            info["width"], info["height"] = img.size
            info["has_video"] = True
            info["format_name"] = (img.format or "").lower()
    except OSError:
        pass
    return info


def extract_frame(video_path: str | Path, out_path: str | Path, timestamp_sec: float = 0.5) -> str:
    """Extract a single frame at timestamp_sec from a video into out_path."""
    src = Path(video_path)
    dst = Path(out_path)
    dst.parent.mkdir(parents=True, exist_ok=True)
    if not src.is_file():
        return ""

    ts = max(0.0, float(timestamp_sec))
    meta = probe_media(src)
    duration = float(meta.get("duration_sec") or 0.0)
    if duration > 0 and ts >= duration:
        ts = max(0.0, duration * 0.25)

    attempts = [ts, 0.0] if ts > 0 else [0.0]
    for seek in attempts:
        cmd = [
            "ffmpeg",
            "-y",
            "-ss",
            f"{seek:.3f}",
            "-i",
            str(src),
            "-frames:v",
            "1",
            "-q:v",
            "3",
            str(dst),
        ]
        try:
            subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=20)
            if dst.is_file() and dst.stat().st_size > 0:
                return str(dst)
        except (OSError, subprocess.SubprocessError):
            continue
    return ""


def compute_dhash(image_path: str | Path, hash_size: int = 8) -> str:
    """Compute a pure Pillow 9x8 grayscale difference hash as a 16-hex-char string."""
    path = Path(image_path)
    if not path.is_file():
        return ""
    try:
        resample = getattr(Image, "Resampling", Image).LANCZOS
        with Image.open(path) as img:
            gray = img.convert("L").resize((hash_size + 1, hash_size), resample)
            pixels = list(gray.getdata())
    except OSError:
        return ""

    width = hash_size + 1
    bits = 0
    for row in range(hash_size):
        row_offset = row * width
        for col in range(hash_size):
            bits = (bits << 1) | (1 if pixels[row_offset + col] > pixels[row_offset + col + 1] else 0)
    hex_len = (hash_size * hash_size) // 4
    return f"{bits:0{hex_len}x}"


def hamming_distance(h1: str, h2: str) -> int:
    """Compute Hamming distance between two hexadecimal perceptual hashes."""
    if not h1 or not h2:
        return -1
    try:
        return (int(h1, 16) ^ int(h2, 16)).bit_count()
    except ValueError:
        return -1


def media_url_for(file_path: str | Path) -> str:
    """Map an absolute or relative path under STORAGE_DIR to a /media/... URL."""
    if not file_path:
        return ""
    raw = str(file_path)
    if raw.startswith(("http://", "https://", "/media/")):
        return raw
    try:
        resolved = Path(raw).resolve()
        storage_root = STORAGE_DIR.resolve()
        rel = resolved.relative_to(storage_root)
        return f"/media/{rel.as_posix()}"
    except (ValueError, OSError):
        return ""
