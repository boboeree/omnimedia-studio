"""Transparent RGBA PNG subtitle overlay renderer with 4 broadcast styles."""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont

from packages.core.config import resolve_cjk_font
from .providers.visual_providers import wrap_cjk_pixels

logger = logging.getLogger(__name__)

SUBTITLE_STYLES: dict[str, dict[str, Any]] = {
    "douyin_pop": {
        "label": "爆款高对比 · 抖音黄黑描边",
        "text_color": (255, 224, 71, 255),
        "stroke_color": (16, 16, 18, 255),
        "stroke_width": 3,
        "bg_fill": (15, 17, 22, 192),
        "bg_border": (227, 77, 28, 210),
        "sub_color": (240, 242, 246, 235),
        "radius": 14,
        "font_scale": 1.04,
        "prefer_serif": False,
    },
    "doc_glass": {
        "label": "纪录片毛玻璃 · 极简圆角底",
        "text_color": (250, 248, 245, 255),
        "stroke_color": (0, 0, 0, 120),
        "stroke_width": 1,
        "bg_fill": (20, 24, 30, 178),
        "bg_border": (255, 255, 255, 58),
        "sub_color": (204, 211, 222, 230),
        "radius": 18,
        "font_scale": 0.96,
        "prefer_serif": False,
    },
    "cinema_clean": {
        "label": "电影院线 · 纯白轻阴影",
        "text_color": (255, 255, 255, 255),
        "stroke_color": (0, 0, 0, 215),
        "stroke_width": 2,
        "bg_fill": (0, 0, 0, 0),
        "bg_border": None,
        "sub_color": (224, 224, 224, 235),
        "radius": 0,
        "font_scale": 0.95,
        "prefer_serif": True,
    },
    "finance_dual": {
        "label": "财经双语 · 朱红竖线底栏",
        "text_color": (252, 250, 246, 255),
        "stroke_color": (12, 14, 18, 180),
        "stroke_width": 1,
        "bg_fill": (18, 22, 29, 215),
        "bg_border": (70, 79, 96, 180),
        "sub_color": (235, 198, 124, 245),
        "accent_bar": (227, 77, 28, 255),
        "radius": 10,
        "font_scale": 0.94,
        "prefer_serif": False,
    },
}


def list_subtitle_styles() -> list[dict[str, str]]:
    return [{"id": k, "label": v["label"]} for k, v in SUBTITLE_STYLES.items()]


def _load_cjk_font(size: int, prefer_serif: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    try:
        fp = resolve_cjk_font(prefer_serif=prefer_serif)
        if fp and Path(fp).exists():
            return ImageFont.truetype(fp, size=size)
    except Exception as exc:
        logger.debug("subtitle font load fallback: %s", exc)
    for fallback in (
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    ):
        if Path(fallback).exists():
            return ImageFont.truetype(fallback, size=size)
    return ImageFont.load_default()


def render_subtitle_overlay(
    text: str,
    out_path: str | Path,
    width: int = 720,
    height: int = 1280,
    style: str = "douyin_pop",
    sub_text: str = "",
) -> str:
    """Render a full-frame transparent RGBA PNG containing the styled bottom subtitle box."""
    target = Path(out_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    cfg = SUBTITLE_STYLES.get(style, SUBTITLE_STYLES["douyin_pop"])

    img = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    clean = (text or "").strip()
    if not clean:
        img.save(str(target), format="PNG")
        return str(target)

    draw = ImageDraw.Draw(img, "RGBA")
    is_landscape = width > height
    is_tall = height >= int(width * 1.6)
    base_font_px = int((30 if is_landscape else 34) * (min(width, height) / 720.0) * float(cfg["font_scale"]))
    font_main = _load_cjk_font(max(20, base_font_px), prefer_serif=bool(cfg.get("prefer_serif")))
    font_sub = _load_cjk_font(max(14, int(base_font_px * 0.58)), prefer_serif=False)

    max_text_w = int(width * (0.82 if is_landscape else 0.86))
    lines = wrap_cjk_pixels(draw, clean, font_main, max_text_w, max_lines=2)
    if not lines:
        lines = [clean[:16]]

    sub_lines: list[str] = []
    if sub_text and style in ("finance_dual", "doc_glass", "cinema_clean"):
        sub_lines = wrap_cjk_pixels(draw, sub_text.strip(), font_sub, max_text_w, max_lines=1)

    line_heights = []
    line_widths = []
    for ln in lines:
        bb = draw.textbbox((0, 0), ln, font=font_main, stroke_width=int(cfg["stroke_width"]))
        line_widths.append(bb[2] - bb[0])
        line_heights.append(max(base_font_px, bb[3] - bb[1]))

    sub_h = 0
    sub_w = 0
    if sub_lines:
        bb = draw.textbbox((0, 0), sub_lines[0], font=font_sub)
        sub_w = bb[2] - bb[0]
        sub_h = (bb[3] - bb[1]) + 8

    line_gap = max(6, int(base_font_px * 0.22))
    content_w = max(max(line_widths, default=0), sub_w)
    content_h = sum(line_heights) + line_gap * max(0, len(lines) - 1) + sub_h

    pad_x = 24
    pad_y = 14
    extra_left = 10 if cfg.get("accent_bar") else 0
    box_w = min(width - 40, content_w + pad_x * 2 + extra_left)
    box_h = content_h + pad_y * 2

    # Safe bottom margin per platform aspect: avoid Douyin UI buttons / Bilibili chapter bar.
    safe_bottom = int(height * (0.115 if is_landscape else (0.125 if is_tall else 0.085)))
    box_x1 = (width - box_w) // 2
    box_y2 = height - safe_bottom
    box_y1 = box_y2 - box_h
    box_x2 = box_x1 + box_w

    bg_fill = cfg["bg_fill"]
    if bg_fill[3] > 0:
        draw.rounded_rectangle(
            [box_x1, box_y1, box_x2, box_y2],
            radius=int(cfg["radius"]),
            fill=bg_fill,
            outline=cfg["bg_border"],
            width=2 if cfg.get("bg_border") else 0,
        )
    if cfg.get("accent_bar"):
        draw.rounded_rectangle(
            [box_x1 + 8, box_y1 + 10, box_x1 + 13, box_y2 - 10],
            radius=2,
            fill=cfg["accent_bar"],
        )

    cur_y = box_y1 + pad_y
    for ln, lw, lh in zip(lines, line_widths, line_heights):
        tx = (width - lw + extra_left // 2) // 2
        if cfg["bg_fill"][3] == 0:
            draw.text((tx + 2, cur_y + 2), ln, font=font_main, fill=(0, 0, 0, 185))
        draw.text(
            (tx, cur_y),
            ln,
            font=font_main,
            fill=cfg["text_color"],
            stroke_width=int(cfg["stroke_width"]),
            stroke_fill=cfg["stroke_color"],
        )
        cur_y += lh + line_gap

    if sub_lines:
        sx = (width - sub_w + extra_left // 2) // 2
        draw.text((sx, cur_y + 2), sub_lines[0], font=font_sub, fill=cfg["sub_color"])

    img.save(str(target), format="PNG", optimize=True)
    return str(target)
