"""Crisp editorial cover generator for 2.35:1, 9:16, 3:4, 16:9, and xhs_3x4 using pixel-width _wrap_text."""

from __future__ import annotations

import logging
import re
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont

from packages.core.config import COVERS_DIR, resolve_cjk_font

logger = logging.getLogger(__name__)

COVER_DIMENSIONS: dict[str, tuple[int, int]] = {
    "2.35:1": (900, 383),
    "wechat_cover": (900, 383),
    "9:16": (720, 1280),
    "3:4": (720, 960),
    "16:9": (1280, 720),
    "xhs_3x4": (1080, 1440),
}

COVER_THEMES: dict[str, dict[str, Any]] = {
    "vermilion": {
        "bg_top": (25, 24, 23),
        "bg_bot": (44, 32, 27),
        "accent": (227, 77, 28),
        "ink": (250, 248, 245),
        "muted": (212, 204, 195),
        "panel": (227, 77, 28),
        "line": (82, 66, 58),
    },
    "paper": {
        "bg_top": (250, 248, 245),
        "bg_bot": (239, 233, 224),
        "accent": (227, 77, 28),
        "ink": (27, 32, 40),
        "muted": (96, 102, 114),
        "panel": (227, 77, 28),
        "line": (218, 210, 197),
    },
    "emerald": {
        "bg_top": (18, 34, 29),
        "bg_bot": (25, 54, 45),
        "accent": (29, 133, 89),
        "ink": (246, 250, 247),
        "muted": (186, 211, 200),
        "panel": (29, 133, 89),
        "line": (56, 98, 82),
    },
    "cinema": {
        "bg_top": (21, 24, 30),
        "bg_bot": (34, 40, 50),
        "accent": (227, 77, 28),
        "ink": (250, 248, 245),
        "muted": (184, 192, 206),
        "panel": (227, 77, 28),
        "line": (66, 74, 88),
    },
}


def _load_font(size: int, prefer_serif: bool = True) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    try:
        fp = resolve_cjk_font(prefer_serif=prefer_serif)
        if fp and Path(fp).exists():
            return ImageFont.truetype(fp, size=size)
    except Exception as exc:
        logger.debug("Cover font fallback: %s", exc)
    for cand in (
        "/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
    ):
        if Path(cand).exists():
            return ImageFont.truetype(cand, size=size)
    return ImageFont.load_default()


def _measure_px(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.ImageFont) -> float:
    bbox = draw.textbbox((0, 0), text, font=font)
    return float(bbox[2] - bbox[0])


def _wrap_text(
    draw: ImageDraw.ImageDraw,
    text: str,
    font: ImageFont.ImageFont,
    max_width: int,
    max_lines: int = 3,
) -> list[str]:
    """Strict pixel-width wrapper so NO title or subtitle ever cuts off mid-word or overflows canvas."""
    cleaned = re.sub(r"\s+", " ", (text or "").strip())
    if not cleaned:
        return []
    tokens = re.findall(r"[A-Za-z0-9._%+\-]+|\s+|.", cleaned)
    lines: list[str] = []
    cur = ""
    truncated = False

    for idx, tok in enumerate(tokens):
        if not cur and tok.isspace():
            continue
        candidate = cur + tok
        if _measure_px(draw, candidate, font) <= max_width or not cur:
            cur = candidate
        else:
            lines.append(cur.rstrip())
            if len(lines) >= max_lines:
                truncated = True
                cur = ""
                break
            cur = tok.lstrip()
    if cur.strip() and len(lines) < max_lines:
        lines.append(cur.strip())
    elif cur.strip():
        truncated = True

    if truncated and lines:
        last = lines[-1].rstrip("，。；、：,. ")
        while last and _measure_px(draw, last + "…", font) > max_width:
            last = last[:-1]
        lines[-1] = (last + "…") if last else "…"
    return lines


def _fit_bg(path: str, width: int, height: int) -> Image.Image | None:
    p = Path(path)
    if not p.exists():
        return None
    try:
        src = Image.open(p).convert("RGB")
        sr = src.width / max(1, src.height)
        dr = width / max(1, height)
        if sr > dr:
            nh, nw = height, int(height * sr)
        else:
            nw, nh = width, int(width / sr)
        resized = src.resize((max(width, nw), max(height, nh)), Image.Resampling.LANCZOS)
        left = (resized.width - width) // 2
        top = (resized.height - height) // 2
        return resized.crop((left, top, left + width, top + height))
    except Exception:
        return None


def _draw_gradient(img: Image.Image, c1: tuple[int, int, int], c2: tuple[int, int, int]) -> None:
    w, h = img.size
    draw = ImageDraw.Draw(img)
    for y in range(h):
        r = y / max(1, h - 1)
        col = (
            int(c1[0] + (c2[0] - c1[0]) * r),
            int(c1[1] + (c2[1] - c1[1]) * r),
            int(c1[2] + (c2[2] - c1[2]) * r),
        )
        draw.line([(0, y), (w, y)], fill=col)


def generate_cover(
    title: str,
    out_path: str | Path,
    subtitle: str = "",
    badge: str = "深度拆解",
    aspect: str = "9:16",
    theme: str = "vermilion",
    background_image: str = "",
) -> str:
    """Render an editorial cover PNG for 2.35:1, 9:16, 3:4, 16:9, or xhs_3x4."""
    target = Path(out_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    width, height = COVER_DIMENSIONS.get(aspect, COVER_DIMENSIONS["9:16"])
    pal = COVER_THEMES.get(theme, COVER_THEMES["vermilion"])

    img = Image.new("RGB", (width, height), pal["bg_top"])
    bg = _fit_bg(background_image, width, height) if background_image else None
    if bg is not None:
        img.paste(bg, (0, 0))
        scrim = Image.new("RGBA", (width, height), (18, 20, 26, 178))
        img = Image.alpha_composite(img.convert("RGBA"), scrim).convert("RGB")
    else:
        _draw_gradient(img, pal["bg_top"], pal["bg_bot"])

    draw = ImageDraw.Draw(img, "RGBA")
    # Crisp architectural broadcast top bar and side rule.
    bar_thick = max(6, int(min(width, height) * 0.012))
    draw.rectangle([0, 0, width, bar_thick], fill=pal["accent"])

    # Geometric focal block on right side for wide covers (editorial magazine aesthetic).
    is_wide = width > height * 1.4
    is_ultra_wide = width > height * 2.0
    pad_x = int(width * (0.06 if is_wide else 0.085))
    pad_y = int(height * (0.11 if is_ultra_wide else 0.09))

    if is_wide:
        accent_w = int(width * (0.16 if is_ultra_wide else 0.22))
        draw.rectangle([width - accent_w, bar_thick, width, height], fill=(*pal["accent"], 40))
        draw.line([(width - accent_w, pad_y), (width - accent_w, height - pad_y)], fill=pal["accent"], width=3)
        text_max_w = width - pad_x * 2 - accent_w - 20
    else:
        draw.rectangle([pad_x, height - int(height * 0.14), width - pad_x, height - int(height * 0.136)], fill=pal["line"])
        text_max_w = width - pad_x * 2

    # Badge pill
    badge_px = max(16, int(min(width, height) * (0.052 if is_ultra_wide else 0.036)))
    font_badge = _load_font(badge_px, prefer_serif=False)
    badge_txt = (badge or "深度洞察").strip()[:12]
    bw = int(_measure_px(draw, badge_txt, font_badge)) + int(badge_px * 1.4)
    bh = int(badge_px * 1.75)
    draw.rounded_rectangle([pad_x, pad_y, pad_x + bw, pad_y + bh], radius=6, fill=pal["panel"])
    draw.text((pad_x + int(badge_px * 0.7), pad_y + int(badge_px * 0.30)), badge_txt, font=font_badge, fill=(255, 255, 255))

    # Dynamic title sizing so it stays prominent without ever clipping.
    title_clean = (title or "OmniMedia Studio 深度观察").strip()
    max_lines = 2 if is_ultra_wide else (3 if not is_wide else 2)
    initial_size = int(min(width, height) * (0.145 if is_ultra_wide else (0.115 if width >= 1000 else 0.105)))
    chosen_font = _load_font(max(26, initial_size), prefer_serif=True)
    title_lines = _wrap_text(draw, title_clean, chosen_font, text_max_w, max_lines=max_lines)
    size_px = max(26, initial_size)
    while size_px > 24 and (len(title_lines) > max_lines or any(_measure_px(draw, ln, chosen_font) > text_max_w for ln in title_lines)):
        size_px -= 4
        chosen_font = _load_font(size_px, prefer_serif=True)
        title_lines = _wrap_text(draw, title_clean, chosen_font, text_max_w, max_lines=max_lines)

    # Also auto-shrink gently when full text didn't fit cleanly.
    if title_lines and title_lines[-1].endswith("…") and size_px > 30:
        smaller = max(26, int(size_px * 0.80))
        sf = _load_font(smaller, prefer_serif=True)
        slines = _wrap_text(draw, title_clean, sf, text_max_w, max_lines=max_lines)
        if slines and not slines[-1].endswith("…"):
            chosen_font = sf
            size_px = smaller
            title_lines = slines

    title_y = pad_y + bh + int(height * (0.09 if is_ultra_wide else 0.08))
    if not is_wide:
        title_y = max(title_y, int(height * 0.28))
    for ln in title_lines:
        draw.text((pad_x, title_y), ln, font=chosen_font, fill=pal["ink"])
        title_y += int(size_px * 1.32)

    # Subtitle wrapped strictly by pixels
    if subtitle:
        sub_px = max(18, int(size_px * (0.48 if is_ultra_wide else 0.44)))
        font_sub = _load_font(sub_px, prefer_serif=False)
        sub_lines = _wrap_text(draw, subtitle.strip(), font_sub, text_max_w, max_lines=2 if not is_ultra_wide else 1)
        sub_y = title_y + int(height * 0.03)
        for sl in sub_lines:
            if sub_y + sub_px > height - int(height * 0.14):
                break
            draw.text((pad_x, sub_y), sl, font=font_sub, fill=pal["muted"])
            sub_y += int(sub_px * 1.45)

    # Footer brand mark
    foot_px = max(14, int(min(width, height) * (0.04 if is_ultra_wide else 0.026)))
    font_foot = _load_font(foot_px, prefer_serif=False)
    foot_y = height - int(height * (0.11 if is_ultra_wide else 0.085))
    draw.text((pad_x, foot_y), "声浪工坊 · OMNIMEDIA STUDIO", font=font_foot, fill=pal["muted"])

    # Right column minimalist issue mark for wide covers
    if is_wide:
        right_cx = width - int(width * (0.08 if is_ultra_wide else 0.11))
        ratio_lbl = aspect.upper()
        rf = _load_font(max(18, int(min(width, height) * 0.048)), prefer_serif=False)
        rw = _measure_px(draw, ratio_lbl, rf)
        draw.text((right_cx - rw / 2, height // 2 - 14), ratio_lbl, font=rf, fill=pal["accent"])

    img.save(str(target), format="PNG", optimize=True)
    return str(target)


def generate_cover_suite(
    title: str,
    prefix: str,
    subtitle: str = "",
    badge: str = "热点拆解",
    theme: str = "vermilion",
) -> dict[str, str]:
    """Generate a full 5-ratio cover suite into COVERS_DIR."""
    COVERS_DIR.mkdir(parents=True, exist_ok=True)
    safe_prefix = re.sub(r"[^a-zA-Z0-9_\-]+", "_", prefix).strip("_") or "cover"
    mapping = {
        "2.35:1": COVERS_DIR / f"{safe_prefix}_900x383.png",
        "9:16": COVERS_DIR / f"{safe_prefix}_9x16.png",
        "3:4": COVERS_DIR / f"{safe_prefix}_3x4.png",
        "16:9": COVERS_DIR / f"{safe_prefix}_16x9.png",
        "xhs_3x4": COVERS_DIR / f"{safe_prefix}_xhs_3x4.png",
    }
    outputs: dict[str, str] = {}
    for asp, path in mapping.items():
        outputs[asp] = generate_cover(
            title=title,
            out_path=path,
            subtitle=subtitle,
            badge=badge,
            aspect=asp,
            theme=theme,
        )
    return outputs
