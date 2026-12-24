"""Ken Burns motion clips, B-Roll scaling, blurred-bg multi-aspect transcoder, and Bilibili chapter bar overlay."""

from __future__ import annotations

import logging
import shutil
import subprocess
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont

from packages.core.config import resolve_cjk_font

logger = logging.getLogger(__name__)

ASPECT_PRESETS: dict[str, tuple[int, int]] = {
    "9:16": (720, 1280),
    "3:4": (720, 960),
    "16:9": (1280, 720),
    "2.35:1": (900, 383),
    "xhs_3x4": (1080, 1440),
}


def list_aspect_presets() -> list[dict[str, Any]]:
    return [
        {"id": "9:16", "width": 720, "height": 1280, "label": "抖音 / 快手竖屏 9:16"},
        {"id": "3:4", "width": 720, "height": 960, "label": "视频号 / 小红书 3:4"},
        {"id": "16:9", "width": 1280, "height": 720, "label": "B站 / 西瓜横屏 16:9"},
    ]


def resolve_dimensions(aspect: str) -> tuple[int, int]:
    key = (aspect or "9:16").strip().lower()
    if key in ASPECT_PRESETS:
        return ASPECT_PRESETS[key]
    if "16" in key:
        return (1280, 720)
    if "3:4" in key or "3x4" in key:
        return (720, 960)
    return (720, 1280)


def build_ken_burns_filter(
    width: int,
    height: int,
    duration_sec: float,
    fps: int = 25,
    effect_idx: int = 0,
) -> str:
    """Build gentle FFmpeg zoompan filter string alternating zoom-in / zoom-out / subtle pan."""
    frames = max(25, int(round(max(1.0, float(duration_sec)) * fps)))
    mode = effect_idx % 4
    # Upscale slightly before zoompan to minimize subpixel shimmer.
    up_w, up_h = width * 2, height * 2
    if mode == 0:
        z_expr = "min(zoom+0.0008,1.08)"
        x_expr = "iw/2-(iw/zoom/2)"
        y_expr = "ih/2-(ih/zoom/2)"
    elif mode == 1:
        z_expr = "if(lte(zoom,1.0),1.08,max(1.0,zoom-0.0008))"
        x_expr = "iw/2-(iw/zoom/2)"
        y_expr = "ih/2-(ih/zoom/2)"
    elif mode == 2:
        z_expr = "1.06"
        x_expr = f"(iw-iw/zoom)*on/{frames}"
        y_expr = "ih/2-(ih/zoom/2)"
    else:
        z_expr = "1.06"
        x_expr = "iw/2-(iw/zoom/2)"
        y_expr = f"(ih-ih/zoom)*(1-on/{frames})"
    return (
        f"scale={up_w}:{up_h}:force_original_aspect_ratio=increase,"
        f"crop={up_w}:{up_h},"
        f"zoompan=z='{z_expr}':x='{x_expr}':y='{y_expr}':d={frames}:s={width}x{height}:fps={fps},"
        f"setsar=1,format=yuv420p"
    )


def render_card_clip(
    image_path: str | Path,
    out_path: str | Path,
    duration_sec: float,
    width: int = 720,
    height: int = 1280,
    fps: int = 25,
    motion: bool = True,
    effect_idx: int = 0,
) -> bool:
    """Turn a still editorial card PNG into a smooth H.264 MP4 clip with optional Ken Burns motion."""
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        return False
    target = Path(out_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    dur = max(1.0, float(duration_sec))

    if motion:
        vf = build_ken_burns_filter(width, height, dur, fps=fps, effect_idx=effect_idx)
        cmd = [
            ffmpeg,
            "-y",
            "-loop",
            "1",
            "-i",
            str(image_path),
            "-vf",
            vf,
            "-t",
            f"{dur:.3f}",
            "-r",
            str(fps),
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "23",
            "-pix_fmt",
            "yuv420p",
            "-an",
            str(target),
        ]
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=90, check=False)
        if res.returncode == 0 and target.exists() and target.stat().st_size > 1024:
            return True
        logger.debug("Ken Burns fallback to static scale for %s: %s", image_path, res.stderr[-200:])

    vf_static = f"scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height},setsar=1,format=yuv420p"
    res2 = subprocess.run(
        [
            ffmpeg,
            "-y",
            "-loop",
            "1",
            "-i",
            str(image_path),
            "-vf",
            vf_static,
            "-t",
            f"{dur:.3f}",
            "-r",
            str(fps),
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "23",
            "-pix_fmt",
            "yuv420p",
            "-an",
            str(target),
        ],
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )
    return res2.returncode == 0 and target.exists() and target.stat().st_size > 1024


def render_broll_clip(
    video_path: str | Path,
    out_path: str | Path,
    duration_sec: float,
    width: int = 720,
    height: int = 1280,
    start_offset: float = 0.0,
    fps: int = 25,
    dim_alpha: float = 0.25,
) -> bool:
    """Loop/trim a B-Roll video clip with blurred background fit so any source aspect fits cleanly."""
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg or not Path(video_path).exists():
        return False
    target = Path(out_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    dur = max(1.0, float(duration_sec))
    filter_complex = (
        f"[0:v]split=2[bg][fg];"
        f"[bg]scale={width}:{height}:force_original_aspect_ratio=increase,"
        f"crop={width}:{height},boxblur=20:5[bgb];"
        f"[fg]scale={width}:{height}:force_original_aspect_ratio=decrease[fgb];"
        f"[bgb][fgb]overlay=(W-w)/2:(H-h)/2,eq=brightness=-{max(0.0, min(0.3, dim_alpha * 0.35)):.2f},"
        f"setsar=1,format=yuv420p[vout]"
    )
    cmd = [
        ffmpeg,
        "-y",
        "-stream_loop",
        "-1",
        "-ss",
        f"{max(0.0, float(start_offset)):.2f}",
        "-i",
        str(video_path),
        "-filter_complex",
        filter_complex,
        "-map",
        "[vout]",
        "-t",
        f"{dur:.3f}",
        "-r",
        str(fps),
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "23",
        "-pix_fmt",
        "yuv420p",
        "-an",
        str(target),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=90, check=False)
    return res.returncode == 0 and target.exists() and target.stat().st_size > 1024


def transcode_aspect_variant(
    src_video: str | Path,
    out_path: str | Path,
    target_aspect: str = "9:16",
    fps: int = 25,
) -> dict[str, Any]:
    """Transcode any MP4 into 9:16 (720x1280), 3:4 (720x960), or 16:9 (1280x720) using blurred-background fill."""
    src = Path(src_video)
    target = Path(out_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    width, height = resolve_dimensions(target_aspect)
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg or not src.exists():
        return {"ok": False, "error": f"Missing ffmpeg or source video: {src}", "path": str(target)}

    filter_complex = (
        f"[0:v]split=2[bg][fg];"
        f"[bg]scale={width}:{height}:force_original_aspect_ratio=increase,"
        f"crop={width}:{height},boxblur=24:6,eq=brightness=-0.08[bgb];"
        f"[fg]scale={width}:{height}:force_original_aspect_ratio=decrease[fgb];"
        f"[bgb][fgb]overlay=(W-w)/2:(H-h)/2,setsar=1,format=yuv420p[vout]"
    )
    cmd = [
        ffmpeg,
        "-y",
        "-i",
        str(src),
        "-filter_complex",
        filter_complex,
        "-map",
        "[vout]",
        "-map",
        "0:a?",
        "-r",
        str(fps),
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "23",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-movflags",
        "+faststart",
        str(target),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=180, check=False)
    ok = res.returncode == 0 and target.exists() and target.stat().st_size > 1024
    return {
        "ok": ok,
        "path": str(target),
        "aspect": target_aspect,
        "width": width,
        "height": height,
        "error": "" if ok else res.stderr[-300:],
    }


def render_chapter_bar_overlay(
    chapters: list[dict[str, Any]],
    out_path: str | Path,
    width: int = 1280,
    height: int = 720,
    active_idx: int = 0,
) -> str:
    """Render a transparent Bilibili 16:9 bottom chapter progress bar PNG overlay."""
    target = Path(out_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    img = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    if not chapters:
        img.save(str(target), format="PNG")
        return str(target)

    draw = ImageDraw.Draw(img, "RGBA")
    bar_h = 44
    bar_y = height - bar_h
    draw.rectangle([0, bar_y, width, height], fill=(15, 18, 24, 215))
    draw.line([(0, bar_y), (width, bar_y)], fill=(70, 77, 92, 180), width=1)

    try:
        fp = resolve_cjk_font(prefer_serif=False)
        font = ImageFont.truetype(fp, size=17) if fp and Path(fp).exists() else ImageFont.load_default()
    except Exception:
        font = ImageFont.load_default()

    total_dur = max(1.0, sum(max(1.0, float(c.get("duration_sec") or 1.0)) for c in chapters))
    cursor_x = 0
    for idx, ch in enumerate(chapters):
        seg_dur = max(1.0, float(ch.get("duration_sec") or 1.0))
        seg_w = int(round(width * seg_dur / total_dur)) if idx < len(chapters) - 1 else (width - cursor_x)
        is_active = idx == active_idx
        is_done = idx < active_idx
        if is_active:
            draw.rectangle([cursor_x, bar_y, cursor_x + seg_w, height], fill=(227, 77, 28, 225))
            draw.rectangle([cursor_x, bar_y, cursor_x + seg_w, bar_y + 3], fill=(255, 224, 160, 255))
        elif is_done:
            draw.rectangle([cursor_x, bar_y, cursor_x + seg_w, bar_y + 3], fill=(227, 77, 28, 190))

        if idx > 0:
            draw.line([(cursor_x, bar_y + 6), (cursor_x, height - 6)], fill=(255, 255, 255, 65), width=1)

        raw_title = str(ch.get("title") or f"章节{idx + 1}").strip()
        label = raw_title[:10] + ("…" if len(raw_title) > 10 else "")
        bb = draw.textbbox((0, 0), label, font=font)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        if seg_w >= tw + 16:
            tx = cursor_x + (seg_w - tw) // 2
            ty = bar_y + (bar_h - th) // 2 - 2
            draw.text((tx, ty), label, font=font, fill=(255, 255, 255, 245 if is_active else 190))
        cursor_x += seg_w

    img.save(str(target), format="PNG", optimize=True)
    return str(target)
