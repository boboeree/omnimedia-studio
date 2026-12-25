"""Kdenlive / Shotcut C++ MLT (`melt` + `frei0r-plugins`) Multi-Track XML Compiler & Renderer Component.

Also provides shared High-DPI Pillow + Noto Sans CJK RGBA overlay renderers (`FX` lower-thirds/chapter bars/badges
and `T1` keyword-highlighted safe-zone subtitles) reused across `mlt_melt`, `ffmpeg_filtergraph`, and `moviepy`.
"""

from __future__ import annotations

import os
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any, Callable
from xml.sax.saxutils import escape as xml_escape

from PIL import Image, ImageDraw, ImageFont

from packages.core.config import resolve_cjk_font
from packages.core.media_probe import probe_media
from packages.video_engine.providers.visual_providers import generate_scene_card

from .keyframes import evaluate_clip_state_at
from .presets_and_luts import COLOR_GRADE_PRESETS
from .schema import build_canvas_spec, resolve_local_media_path
from .storage import OMNICUT_STORAGE_DIR

_MLT_CAPS_CACHE: dict[str, Any] | None = None


def detect_mlt_capabilities() -> dict[str, Any]:
    """Detect installed `melt` C++ engine version and `frei0r` plugin count (cached)."""
    global _MLT_CAPS_CACHE
    if _MLT_CAPS_CACHE is not None:
        return dict(_MLT_CAPS_CACHE)

    melt_bin = shutil.which("melt") or ""
    version_str = ""
    frei0r_count = 0
    env = {**os.environ, "QT_QPA_PLATFORM": "offscreen"}

    if melt_bin:
        try:
            proc = subprocess.run(
                [melt_bin, "-version"],
                env=env,
                capture_output=True,
                text=True,
                timeout=6,
                check=False,
            )
            combined = f"{proc.stdout}\n{proc.stderr}"
            m = re.search(r"melt\s+([\d\.]+)", combined, re.IGNORECASE)
            version_str = m.group(1) if m else "7.x"
        except (OSError, subprocess.SubprocessError):
            version_str = ""

        try:
            f_proc = subprocess.run(
                [melt_bin, "-query", "filters"],
                env=env,
                capture_output=True,
                text=True,
                timeout=6,
                check=False,
            )
            frei0r_count = sum(
                1 for ln in (f_proc.stdout or "").splitlines() if "frei0r." in ln
            )
        except (OSError, subprocess.SubprocessError):
            frei0r_count = 0

    _MLT_CAPS_CACHE = {
        "available": bool(melt_bin),
        "binary": melt_bin,
        "version": version_str,
        "frei0r_plugins_count": frei0r_count,
    }
    return dict(_MLT_CAPS_CACHE)


def _hex_to_rgba(hex_str: str, alpha: int = 255) -> tuple[int, int, int, int]:
    s = (hex_str or "#15181E").strip().lstrip("#")
    if len(s) == 3:
        s = "".join(ch * 2 for ch in s)
    if len(s) >= 6:
        try:
            return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16), alpha)
        except ValueError:
            pass
    return (21, 24, 30, alpha)


def _load_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    font_path = resolve_cjk_font(prefer_serif=False)
    try:
        return ImageFont.truetype(font_path, max(12, int(size)))
    except OSError:
        return ImageFont.load_default()


def ensure_visual_clip_media(
    clip: dict[str, Any],
    width: int,
    height: int,
    work_dir: Path,
    project_title: str = "",
) -> str:
    """Return an existing local file path for a V1/V2 visual clip, generating a crisp fallback card if missing."""
    mp = resolve_local_media_path(clip.get("media_path") or clip.get("src") or clip.get("thumbnail_path"))
    if mp and Path(mp).is_file() and Path(mp).stat().st_size > 0:
        return mp

    work_dir.mkdir(parents=True, exist_ok=True)
    fallback_png = work_dir / f"fallback_{clip.get('id', 'clip')}.png"
    if not fallback_png.is_file():
        generate_scene_card(
            title=str(clip.get("title") or "OmniCut 视觉分镜"),
            body=str(clip.get("narration") or project_title or clip.get("title") or "OmniCut Studio"),
            out_path=fallback_png,
            width=width,
            height=height,
            scene_index=1,
            total_scenes=1,
            badge=str(clip.get("badge") or clip.get("track_id") or "OMNICUT"),
        )
    return str(fallback_png.resolve())


def render_fx_overlay_png(
    fx_clip: dict[str, Any],
    canvas_w: int,
    canvas_h: int,
    out_path: Path,
) -> str:
    """Render an AE-style broadcast lower-third, chapter progress bar, callout badge, or CTA sticker as full-frame RGBA PNG."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    img = Image.new("RGBA", (canvas_w, canvas_h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    fx_type = str(fx_clip.get("fx_type") or fx_clip.get("clip_type") or "lower_third")
    headline = str(fx_clip.get("headline") or fx_clip.get("title") or "声浪工坊 · 核心实证").strip()
    sub_text = str(fx_clip.get("sub_text") or "").strip()
    accent = _hex_to_rgba(str(fx_clip.get("accent_color") or "#E34D1C"), 248)
    bg = _hex_to_rgba(str(fx_clip.get("bg_color") or "#15181E"), 226)
    y_pct = max(0.03, min(0.88, float(fx_clip.get("y_pct") or 0.72)))

    is_portrait = canvas_h > canvas_w
    scale_k = (canvas_w / 720.0) if is_portrait else (canvas_w / 1280.0)

    if fx_type == "chapter_bar":
        bar_h = max(44, int(54 * scale_k))
        margin_x = max(24, int(36 * scale_k))
        y0 = max(16, int(canvas_h * min(0.12, y_pct)))
        draw.rounded_rectangle(
            [margin_x, y0, canvas_w - margin_x, y0 + bar_h],
            radius=12,
            fill=bg,
            outline=(255, 255, 255, 42),
            width=1,
        )
        pill_w = min(int((canvas_w - 2 * margin_x) * 0.48), max(180, int(360 * scale_k)))
        draw.rounded_rectangle(
            [margin_x + 6, y0 + 6, margin_x + pill_w, y0 + bar_h - 6],
            radius=9,
            fill=accent,
        )
        f_main = _load_font(int(22 * scale_k))
        f_sub = _load_font(int(18 * scale_k))
        draw.text((margin_x + 18, y0 + int(11 * scale_k)), headline[:24], font=f_main, fill=(255, 255, 255, 255))
        if sub_text and not is_portrait:
            draw.text(
                (margin_x + pill_w + 18, y0 + int(14 * scale_k)),
                sub_text[:34],
                font=f_sub,
                fill=(226, 232, 240, 235),
            )
    else:
        f_head = _load_font(int((28 if is_portrait else 26) * scale_k))
        f_sub = _load_font(int((19 if is_portrait else 18) * scale_k))
        hb = draw.textbbox((0, 0), headline[:26], font=f_head)
        sb = draw.textbbox((0, 0), sub_text[:36], font=f_sub) if sub_text else (0, 0, 0, 0)
        text_w = max(hb[2] - hb[0], sb[2] - sb[0])
        box_w = min(canvas_w - 64, max(int(240 * scale_k), text_w + int(58 * scale_k)))
        box_h = int((86 if sub_text else 56) * scale_k)

        if fx_type in ("callout_badge", "sticker") and is_portrait:
            x0 = max(24, (canvas_w - box_w) // 2)
        else:
            x0 = max(28, int(44 * scale_k))
        y0 = max(24, min(canvas_h - box_h - 24, int(canvas_h * y_pct)))

        draw.rounded_rectangle(
            [x0, y0, x0 + box_w, y0 + box_h],
            radius=14,
            fill=bg,
            outline=(255, 255, 255, 48),
            width=2,
        )
        # Signature left vermilion/amber broadcast accent bar
        stripe_w = max(8, int(10 * scale_k))
        draw.rounded_rectangle(
            [x0, y0, x0 + stripe_w, y0 + box_h],
            radius=6,
            fill=accent,
        )
        draw.text(
            (x0 + stripe_w + int(16 * scale_k), y0 + int(11 * scale_k)),
            headline[:26],
            font=f_head,
            fill=(255, 255, 255, 255),
        )
        if sub_text:
            draw.text(
                (x0 + stripe_w + int(16 * scale_k), y0 + int(49 * scale_k)),
                sub_text[:36],
                font=f_sub,
                fill=(218, 225, 235, 235),
            )

    img.save(out_path, format="PNG")
    return str(out_path.resolve())


def render_t1_subtitle_png(
    sub_clip: dict[str, Any],
    canvas_w: int,
    canvas_h: int,
    out_path: Path,
) -> str:
    """Render a safe-zone CJK caption pill with thick dark stroke and vermilion/amber keyword highlighting."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    img = Image.new("RGBA", (canvas_w, canvas_h), (0, 0, 0, 0))
    text = str(sub_clip.get("text") or "").strip()
    if not text:
        img.save(out_path, format="PNG")
        return str(out_path.resolve())

    draw = ImageDraw.Draw(img)
    is_portrait = canvas_h > canvas_w
    scale_k = (canvas_w / 720.0) if is_portrait else (canvas_w / 1280.0)
    raw_fs = int(sub_clip.get("font_size") or (44 if is_portrait else 36))
    font_px = max(20, min(76, int(raw_fs * scale_k * (0.92 if len(text) > 13 else 1.0))))
    font = _load_font(font_px)

    # Safe-zone max width (leave Douyin right interaction rail clear on 9:16)
    safe_right_pad = int(canvas_w * 0.13) if is_portrait else int(canvas_w * 0.08)
    safe_left_pad = int(canvas_w * 0.06) if is_portrait else int(canvas_w * 0.08)
    max_text_w = max(200, canvas_w - safe_left_pad - safe_right_pad)

    # Wrap into at most 2 balanced lines if needed
    lines: list[str] = []
    cur_line = ""
    for ch in text:
        cand = cur_line + ch
        bb = draw.textbbox((0, 0), cand, font=font)
        if (bb[2] - bb[0]) > max_text_w and cur_line:
            lines.append(cur_line)
            cur_line = ch
        else:
            cur_line = cand
    if cur_line:
        lines.append(cur_line)
    lines = lines[:2]

    line_metrics = [draw.textbbox((0, 0), ln, font=font) for ln in lines]
    max_ln_w = max((m[2] - m[0]) for m in line_metrics)
    line_h = max(font_px + 8, max((m[3] - m[1]) for m in line_metrics) + 8)
    total_h = line_h * len(lines)

    avail_center_x = safe_left_pad + max_text_w // 2
    y_pct = max(0.15, min(0.90, float(sub_clip.get("y_pct") or (0.76 if is_portrait else 0.86))))
    y_top = int(canvas_h * y_pct) - total_h // 2

    if bool(sub_clip.get("bg_pill", True)):
        pad_x = int(22 * scale_k)
        pad_y = int(12 * scale_k)
        draw.rounded_rectangle(
            [
                avail_center_x - max_ln_w // 2 - pad_x,
                y_top - pad_y,
                avail_center_x + max_ln_w // 2 + pad_x,
                y_top + total_h + pad_y,
            ],
            radius=16,
            fill=(21, 24, 30, 178),
            outline=(255, 255, 255, 36),
            width=1,
        )

    base_rgba = _hex_to_rgba(str(sub_clip.get("text_color") or "#FFFFFF"), 255)
    hi_rgba = _hex_to_rgba(str(sub_clip.get("highlight_color") or "#E34D1C"), 255)
    stroke_rgba = _hex_to_rgba(str(sub_clip.get("stroke_color") or "#15181E"), 255)
    stroke_w = max(2, int((sub_clip.get("stroke_width") or 4) * scale_k * 0.8))
    keywords = [str(k) for k in (sub_clip.get("highlighted_keywords") or []) if str(k)]

    for l_idx, ln in enumerate(lines):
        ln_bb = line_metrics[l_idx]
        ln_w = ln_bb[2] - ln_bb[0]
        x_cursor = avail_center_x - ln_w // 2
        y_line = y_top + l_idx * line_h

        # Mark character indices belonging to highlighted keywords
        hi_mask = [False] * len(ln)
        for kw in keywords:
            start_pos = 0
            while kw:
                idx_found = ln.find(kw, start_pos)
                if idx_found < 0:
                    break
                for k_i in range(idx_found, min(len(ln), idx_found + len(kw))):
                    hi_mask[k_i] = True
                start_pos = idx_found + len(kw)

        # Group contiguous spans with identical highlight state so kerning stays natural
        spans: list[tuple[str, bool]] = []
        for ch_i, ch_val in enumerate(ln):
            flag = hi_mask[ch_i]
            if spans and spans[-1][1] == flag:
                spans[-1] = (spans[-1][0] + ch_val, flag)
            else:
                spans.append((ch_val, flag))

        cur_x = x_cursor
        for seg_txt, is_hi in spans:
            draw.text(
                (cur_x, y_line),
                seg_txt,
                font=font,
                fill=hi_rgba if is_hi else base_rgba,
                stroke_width=stroke_w,
                stroke_fill=stroke_rgba,
            )
            seg_bb = draw.textbbox((0, 0), seg_txt, font=font)
            cur_x += max(1, seg_bb[2] - seg_bb[0])

    img.save(out_path, format="PNG")
    return str(out_path.resolve())


def _sec_to_frames(sec: float, fps: float) -> int:
    return max(0, int(round(float(sec) * float(fps))))


def _build_mlt_qtblend_rect_anim(
    clip: dict[str, Any],
    clip_frames: int,
    fps: float,
    canvas_w: int,
    canvas_h: int,
    is_pip: bool = False,
) -> tuple[str, str]:
    """Sample clip's AE Cubic-Bezier/Spring keyframes into MLT `qtblend` `rect` & `rotation` strings."""
    total_f = max(1, clip_frames)
    # Sample at up to 9 evenly spaced control frames so cubic-bezier / spring bounce renders smoothly in C++ MLT
    step_count = min(8, max(1, total_f // 4)) if clip.get("keyframes") else 1
    sample_frames = sorted({int(round(i * (total_f - 1) / max(1, step_count))) for i in range(step_count + 1)})

    rect_parts: list[str] = []
    rot_parts: list[str] = []

    for f_no in sample_frames:
        t_rel = f_no / max(1.0, fps)
        st = evaluate_clip_state_at(clip, t_rel)
        scale = max(0.08, float(st["scale"]))
        raw_x = float(st["x"])
        raw_y = float(st["y"])
        opacity = max(0.0, min(1.0, float(st["opacity"])))
        rot = float(st["rotation"])

        w_px = int(round(canvas_w * scale))
        h_px = int(round(canvas_h * scale))
        # Normalized offset [-1..1] vs pixel offset
        dx = int(round(raw_x * (canvas_w * 0.5))) if abs(raw_x) <= 2.0 else int(round(raw_x))
        dy = int(round(raw_y * (canvas_h * 0.5))) if abs(raw_y) <= 2.0 else int(round(raw_y))

        cx = (canvas_w - w_px) // 2 + dx
        cy = (canvas_h - h_px) // 2 + dy
        rect_parts.append(f"{f_no}={cx} {cy} {w_px} {h_px} {opacity:.3f}")
        rot_parts.append(f"{f_no}={rot:.2f}")

    return (";".join(rect_parts), ";".join(rot_parts))


def _build_playlist_entries_xml(
    entries: list[dict[str, Any]],
    fps: float,
) -> list[str]:
    """Convert non-overlapping timed entries (`start_sec`, `duration_sec`, `producer_id`, `in_f`, `out_f`, `filters_xml`) into MLT `<playlist>` children."""
    lines: list[str] = []
    cursor_f = 0
    for item in sorted(entries, key=lambda e: float(e["start_sec"])):
        st_f = _sec_to_frames(float(item["start_sec"]), fps)
        dur_f = max(1, _sec_to_frames(float(item["duration_sec"]), fps))
        if st_f < cursor_f:
            # Trim slight overlap on same playlist
            overlap = cursor_f - st_f
            if overlap >= dur_f:
                continue
            st_f = cursor_f
            dur_f -= overlap
        if st_f > cursor_f:
            lines.append(f'    <blank length="{st_f - cursor_f}"/>')

        in_f = int(item.get("in_f", 0))
        out_f = in_f + dur_f - 1
        filters_xml: list[str] = item.get("filters_xml") or []
        if filters_xml:
            lines.append(f'    <entry producer="{item["producer_id"]}" in="{in_f}" out="{out_f}">')
            lines.extend(filters_xml)
            lines.append("    </entry>")
        else:
            lines.append(f'    <entry producer="{item["producer_id"]}" in="{in_f}" out="{out_f}"/>')
        cursor_f = st_f + dur_f
    return lines


def compile_omnicut_to_mlt_xml(
    project: dict[str, Any],
    out_mlt_path: str | Path,
    *,
    resolution: str = "720p",
    work_dir: Path | None = None,
) -> dict[str, Any]:
    """Compile a 5-track `OmniCutProject` into a genuine Kdenlive/Shotcut `<mlt>` multi-track XML file."""
    tl = project["timeline"]
    ratio = str(tl.get("aspect_ratio") or project.get("aspect_ratio") or "9:16")
    fps = float((tl.get("canvas") or {}).get("fps") or 30.0)
    fps_int = max(15, int(round(fps)))
    canvas = build_canvas_spec(aspect_ratio=ratio, resolution=resolution, fps=fps_int)
    cw, ch = int(canvas["width"]), int(canvas["height"])
    total_dur = max(1.0, float(tl.get("duration_sec") or 5.0))
    total_frames = max(2, _sec_to_frames(total_dur, fps_int))

    out_p = Path(out_mlt_path)
    out_p.parent.mkdir(parents=True, exist_ok=True)
    asset_dir = work_dir or (OMNICUT_STORAGE_DIR / "mlt_overlays" / f"p_{project.get('id', 0)}")
    asset_dir.mkdir(parents=True, exist_ok=True)

    aspect_parts = ratio.split(":") if ":" in ratio else ["9", "16"]
    da_num = int(aspect_parts[0]) if aspect_parts[0].isdigit() else cw
    da_den = int(aspect_parts[1]) if len(aspect_parts) > 1 and aspect_parts[1].isdigit() else ch

    color_preset_id = str(tl.get("color_grade_preset") or "clean_broadcast")
    cg_cfg = COLOR_GRADE_PRESETS.get(color_preset_id, COLOR_GRADE_PRESETS["clean_broadcast"])
    mlt_cg = cg_cfg.get("mlt_filters") or {}
    sat_target = float(mlt_cg.get("saturation", 1.0))

    producers_xml: list[str] = [
        f'  <producer id="prod_bg" in="0" out="{total_frames - 1}">',
        '    <property name="mlt_service">color</property>',
        f'    <property name="resource">{xml_escape(str(canvas["bg_color"]))}ff</property>',
        "  </producer>",
    ]

    track_map = tl["track_map"]

    # 1. V1 Main Visual Track
    v1_entries: list[dict[str, Any]] = []
    for idx, cl in enumerate(track_map.get("V1") or []):
        media_file = ensure_visual_clip_media(cl, cw, ch, asset_dir, project_title=project.get("title", ""))
        pid_str = f"prod_v1_{idx:03d}"
        dur_f = max(1, _sec_to_frames(float(cl["duration_sec"]), fps_int))
        in_f = _sec_to_frames(float(cl.get("in_sec") or 0.0), fps_int)
        is_still = media_file.lower().endswith((".png", ".jpg", ".jpeg", ".webp"))
        max_out = max(in_f + dur_f + 30, total_frames)
        producers_xml.extend(
            [
                f'  <producer id="{pid_str}" in="0" out="{max_out}">',
                f'    <property name="resource">{xml_escape(media_file)}</property>',
                *(
                    ['    <property name="ttl">1</property>', f'    <property name="length">{max_out + 1}</property>']
                    if is_still
                    else []
                ),
                "  </producer>",
            ]
        )

        rect_str, rot_str = _build_mlt_qtblend_rect_anim(cl, dur_f, fps_int, cw, ch, is_pip=False)
        flts: list[str] = [
            f'      <filter id="flt_v1_tf_{idx:03d}">',
            '        <property name="mlt_service">qtblend</property>',
            f'        <property name="rect">{rect_str}</property>',
            f'        <property name="rotation">{rot_str}</property>',
            '        <property name="compositing">0</property>',
            '        <property name="distort">0</property>',
            "      </filter>",
        ]
        # Attach frei0r saturation filter when color grade adjusts saturation
        if abs(sat_target - 1.0) > 0.01:
            # In frei0r.saturat0r, 0.125 represents neutral 1.0x saturation (range 0..1 -> 0..8x)
            frei0r_sat = round(max(0.0, min(1.0, 0.125 * sat_target)), 4)
            flts.extend(
                [
                    f'      <filter id="flt_v1_sat_{idx:03d}">',
                    '        <property name="mlt_service">frei0r.saturat0r</property>',
                    f'        <property name="Saturation">{frei0r_sat}</property>',
                    "      </filter>",
                ]
            )

        v1_entries.append(
            {
                "producer_id": pid_str,
                "start_sec": cl["start_sec"],
                "duration_sec": cl["duration_sec"],
                "in_f": 0 if is_still else in_f,
                "filters_xml": flts,
            }
        )

    # 2. V2 Picture-in-Picture Track
    v2_entries: list[dict[str, Any]] = []
    for idx, cl in enumerate(track_map.get("V2") or []):
        media_file = ensure_visual_clip_media(cl, cw, ch, asset_dir, project_title=project.get("title", ""))
        pid_str = f"prod_v2_{idx:03d}"
        dur_f = max(1, _sec_to_frames(float(cl["duration_sec"]), fps_int))
        is_still = media_file.lower().endswith((".png", ".jpg", ".jpeg", ".webp"))
        max_out = max(dur_f + 30, total_frames)
        producers_xml.extend(
            [
                f'  <producer id="{pid_str}" in="0" out="{max_out}">',
                f'    <property name="resource">{xml_escape(media_file)}</property>',
                *(
                    ['    <property name="ttl">1</property>', f'    <property name="length">{max_out + 1}</property>']
                    if is_still
                    else []
                ),
                "  </producer>",
            ]
        )
        rect_str, rot_str = _build_mlt_qtblend_rect_anim(cl, dur_f, fps_int, cw, ch, is_pip=True)
        flts = [
            f'      <filter id="flt_v2_tf_{idx:03d}">',
            '        <property name="mlt_service">qtblend</property>',
            f'        <property name="rect">{rect_str}</property>',
            f'        <property name="rotation">{rot_str}</property>',
            '        <property name="compositing">0</property>',
            '        <property name="distort">0</property>',
            "      </filter>",
        ]
        v2_entries.append(
            {
                "producer_id": pid_str,
                "start_sec": cl["start_sec"],
                "duration_sec": cl["duration_sec"],
                "in_f": 0,
                "filters_xml": flts,
            }
        )

    # 3. FX AE Motion Graphics Track (Pillow RGBA PNGs + MLT qtblend keyframe animation)
    fx_entries: list[dict[str, Any]] = []
    for idx, cl in enumerate(track_map.get("FX") or []):
        png_p = render_fx_overlay_png(cl, cw, ch, asset_dir / f"fx_{idx:03d}.png")
        pid_str = f"prod_fx_{idx:03d}"
        dur_f = max(1, _sec_to_frames(float(cl["duration_sec"]), fps_int))
        producers_xml.extend(
            [
                f'  <producer id="{pid_str}" in="0" out="{dur_f + 10}">',
                f'    <property name="resource">{xml_escape(png_p)}</property>',
                f'    <property name="length">{dur_f + 11}</property>',
                "  </producer>",
            ]
        )
        flts = []
        if cl.get("keyframes"):
            rect_str, rot_str = _build_mlt_qtblend_rect_anim(cl, dur_f, fps_int, cw, ch)
            flts = [
                f'      <filter id="flt_fx_tf_{idx:03d}">',
                '        <property name="mlt_service">qtblend</property>',
                f'        <property name="rect">{rect_str}</property>',
                f'        <property name="rotation">{rot_str}</property>',
                "      </filter>",
            ]
        fx_entries.append(
            {
                "producer_id": pid_str,
                "start_sec": cl["start_sec"],
                "duration_sec": cl["duration_sec"],
                "in_f": 0,
                "filters_xml": flts,
            }
        )

    # 4. T1 Safe-Zone CJK Subtitles Track
    t1_entries: list[dict[str, Any]] = []
    for idx, cl in enumerate(track_map.get("T1") or []):
        if not str(cl.get("text") or "").strip():
            continue
        png_p = render_t1_subtitle_png(cl, cw, ch, asset_dir / f"sub_{idx:03d}.png")
        pid_str = f"prod_t1_{idx:03d}"
        dur_f = max(1, _sec_to_frames(float(cl["duration_sec"]), fps_int))
        producers_xml.extend(
            [
                f'  <producer id="{pid_str}" in="0" out="{dur_f + 10}">',
                f'    <property name="resource">{xml_escape(png_p)}</property>',
                f'    <property name="length">{dur_f + 11}</property>',
                "  </producer>",
            ]
        )
        t1_entries.append(
            {
                "producer_id": pid_str,
                "start_sec": cl["start_sec"],
                "duration_sec": cl["duration_sec"],
                "in_f": 0,
                "filters_xml": [],
            }
        )

    # 5. A1 Voiceover & A2 BGM/SFX Audio Tracks
    has_voiceover = len(track_map.get("A1") or []) > 0
    a1_entries: list[dict[str, Any]] = []
    for idx, cl in enumerate(track_map.get("A1") or []):
        ap = resolve_local_media_path(cl.get("media_path") or cl.get("src"))
        if not ap or not Path(ap).is_file():
            continue
        pid_str = f"prod_a1_{idx:03d}"
        dur_f = max(1, _sec_to_frames(float(cl["duration_sec"]), fps_int))
        in_f = _sec_to_frames(float(cl.get("in_sec") or 0.0), fps_int)
        producers_xml.extend(
            [
                f'  <producer id="{pid_str}" in="0" out="{in_f + dur_f + 30}">',
                f'    <property name="resource">{xml_escape(ap)}</property>',
                "  </producer>",
            ]
        )
        gain = float(cl.get("gain") if cl.get("gain") is not None else 1.0)
        flts = []
        if abs(gain - 1.0) > 0.02:
            flts = [
                f'      <filter id="flt_a1_vol_{idx:03d}">',
                '        <property name="mlt_service">volume</property>',
                f'        <property name="gain">{gain:.3f}</property>',
                "      </filter>",
            ]
        a1_entries.append(
            {
                "producer_id": pid_str,
                "start_sec": cl["start_sec"],
                "duration_sec": cl["duration_sec"],
                "in_f": in_f,
                "filters_xml": flts,
            }
        )

    a2_entries: list[dict[str, Any]] = []
    for idx, cl in enumerate(track_map.get("A2") or []):
        ap = resolve_local_media_path(cl.get("media_path") or cl.get("src"))
        if not ap or not Path(ap).is_file():
            continue
        pid_str = f"prod_a2_{idx:03d}"
        dur_f = max(1, _sec_to_frames(float(cl["duration_sec"]), fps_int))
        in_f = _sec_to_frames(float(cl.get("in_sec") or 0.0), fps_int)
        producers_xml.extend(
            [
                f'  <producer id="{pid_str}" in="0" out="{in_f + dur_f + 60}">',
                f'    <property name="resource">{xml_escape(ap)}</property>',
                "  </producer>",
            ]
        )
        gain = float(cl.get("gain") if cl.get("gain") is not None else 0.18)
        if bool(cl.get("auto_duck", True)) and has_voiceover:
            gain = min(gain, 0.18)
        flts = [
            f'      <filter id="flt_a2_vol_{idx:03d}">',
            '        <property name="mlt_service">volume</property>',
            f'        <property name="gain">{gain:.3f}</property>',
            "      </filter>",
        ]
        a2_entries.append(
            {
                "producer_id": pid_str,
                "start_sec": cl["start_sec"],
                "duration_sec": cl["duration_sec"],
                "in_f": in_f,
                "filters_xml": flts,
            }
        )

    # Assemble active playlists & tractor multitrack indices
    playlists_xml: list[str] = [
        '  <playlist id="track_bg">',
        f'    <entry producer="prod_bg" in="0" out="{total_frames - 1}"/>',
        "  </playlist>",
    ]
    multitrack_lines: list[str] = ['      <track producer="track_bg"/>']
    transitions_xml: list[str] = []
    next_track_idx = 1

    for pl_id, pl_entries, is_audio in (
        ("track_v1", v1_entries, False),
        ("track_v2", v2_entries, False),
        ("track_fx", fx_entries, False),
        ("track_t1", t1_entries, False),
        ("track_a1", a1_entries, True),
        ("track_a2", a2_entries, True),
    ):
        if not pl_entries:
            continue
        playlists_xml.append(f'  <playlist id="{pl_id}">')
        playlists_xml.extend(_build_playlist_entries_xml(pl_entries, fps_int))
        playlists_xml.append("  </playlist>")

        if is_audio:
            multitrack_lines.append(f'      <track producer="{pl_id}" hide="video"/>')
            transitions_xml.extend(
                [
                    f'    <transition id="tr_mix_{pl_id}">',
                    '      <property name="mlt_service">mix</property>',
                    '      <property name="a_track">0</property>',
                    f'      <property name="b_track">{next_track_idx}</property>',
                    '      <property name="always_active">1</property>',
                    '      <property name="sum">1</property>',
                    "    </transition>",
                ]
            )
        else:
            multitrack_lines.append(f'      <track producer="{pl_id}"/>')
            transitions_xml.extend(
                [
                    f'    <transition id="tr_comp_{pl_id}">',
                    '      <property name="mlt_service">qtblend</property>',
                    '      <property name="a_track">0</property>',
                    f'      <property name="b_track">{next_track_idx}</property>',
                    '      <property name="compositing">0</property>',
                    '      <property name="distort">0</property>',
                    "    </transition>",
                ]
            )
        next_track_idx += 1

    caps = detect_mlt_capabilities()
    mlt_ver = caps.get("version") or "7.22.0"
    xml_doc = "\n".join(
        [
            '<?xml version="1.0" encoding="utf-8"?>',
            f'<mlt LC_NUMERIC="C" version="{xml_escape(mlt_ver)}" title="{xml_escape(project.get("title", "OmniCut Project"))}" producer="main_tractor">',
            f'  <profile description="OmniCut {cw}x{ch} {fps_int}fps" width="{cw}" height="{ch}" progressive="1" sample_aspect_num="1" sample_aspect_den="1" display_aspect_num="{da_num}" display_aspect_den="{da_den}" frame_rate_num="{fps_int}" frame_rate_den="1" colorspace="709"/>',
            *producers_xml,
            *playlists_xml,
            f'  <tractor id="main_tractor" title="{xml_escape(project.get("title", "OmniCut"))}" in="0" out="{total_frames - 1}">',
            "    <multitrack>",
            *multitrack_lines,
            "    </multitrack>",
            *transitions_xml,
            "  </tractor>",
            "</mlt>",
            "",
        ]
    )

    out_p.write_text(xml_doc, encoding="utf-8")
    return {
        "mlt_path": str(out_p.resolve()),
        "width": cw,
        "height": ch,
        "fps": fps_int,
        "total_frames": total_frames,
        "duration_sec": total_dur,
        "active_tracks": next_track_idx,
        "mlt_version": mlt_ver,
    }


def render_with_mlt_melt(
    project: dict[str, Any],
    out_mp4_path: str | Path,
    *,
    resolution: str = "720p",
    work_dir: Path | None = None,
    progress_cb: Callable[[float, str], None] | None = None,
) -> dict[str, Any]:
    """Compile `OmniCutProject` into `<mlt>` XML and render H.264/AAC MP4 via Kdenlive/Shotcut's C++ `melt` engine."""
    caps = detect_mlt_capabilities()
    if not caps["available"]:
        raise RuntimeError("MLT `melt` binary is not installed on PATH")

    target_mp4 = Path(out_mp4_path)
    target_mp4.parent.mkdir(parents=True, exist_ok=True)
    w_dir = work_dir or (target_mp4.parent / f"_mlt_work_{project.get('id', 0)}")
    w_dir.mkdir(parents=True, exist_ok=True)
    mlt_xml_path = w_dir / f"omnicut_p{project.get('id', 0)}.mlt"

    if progress_cb:
        progress_cb(22.0, "MLT C++ 组件：编译 5 轨 <mlt> 多轨工程树与 frei0r/qtblend 关键帧滤镜...")

    compiled = compile_omnicut_to_mlt_xml(
        project=project,
        out_mlt_path=mlt_xml_path,
        resolution=resolution,
        work_dir=w_dir / "overlays",
    )

    if progress_cb:
        progress_cb(48.0, f"MLT C++ 组件 (melt {caps['version']})：执行多轨合成与 H.264/AAC 编码...")

    cmd = [
        caps["binary"],
        str(mlt_xml_path),
        "-consumer",
        f"avformat:{target_mp4}",
        "vcodec=libx264",
        "acodec=aac",
        "ab=160k",
        "ar=44100",
        "ac=2",
        "pix_fmt=yuv420p",
        "preset=veryfast",
        "crf=22",
        "movflags=+faststart",
        "real_time=-2",
    ]
    env = {**os.environ, "QT_QPA_PLATFORM": "offscreen"}
    proc = subprocess.run(cmd, env=env, capture_output=True, text=True, timeout=240, check=False)
    if proc.returncode != 0 or not target_mp4.is_file() or target_mp4.stat().st_size < 1024:
        raise RuntimeError(f"melt render failed (rc={proc.returncode}): {(proc.stderr or '')[-400:]}")

    probed = probe_media(target_mp4)
    if progress_cb:
        progress_cb(94.0, "MLT C++ 母版渲染完成，已通过 ffprobe 媒体流核验")

    return {
        "backend_engine": "mlt_melt",
        "engine_label": f"MLT / melt {caps['version']} + frei0r ({caps['frei0r_plugins_count']} plugins)",
        "mlt_project_path": compiled["mlt_path"],
        "output_path": str(target_mp4.resolve()),
        "probe": probed,
    }
