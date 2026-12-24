"""Pillow editorial visual generator for covers, storyboard frames, and transparent CJK subtitle overlays."""
from __future__ import annotations

import uuid
from pathlib import Path
from typing import Any, Dict, List, Tuple

from PIL import Image, ImageDraw, ImageFont

from backend.config import COVERS_DIR, resolve_cjk_font

THEMES: Dict[str, Dict[str, Tuple[int, int, int]]] = {
    "vermilion": {
        "bg": (22, 25, 32),
        "bg_alt": (32, 36, 46),
        "accent": (227, 77, 28),
        "gold": (245, 190, 96),
        "text": (250, 248, 245),
        "muted": (182, 188, 198),
        "card": (34, 39, 49),
    },
    "emerald": {
        "bg": (16, 29, 27),
        "bg_alt": (22, 43, 39),
        "accent": (31, 150, 104),
        "gold": (235, 204, 120),
        "text": (246, 250, 248),
        "muted": (172, 196, 188),
        "card": (25, 46, 42),
    },
    "paper": {
        "bg": (250, 247, 241),
        "bg_alt": (240, 234, 224),
        "accent": (217, 68, 24),
        "gold": (168, 114, 32),
        "text": (27, 32, 40),
        "muted": (96, 104, 116),
        "card": (255, 255, 255),
    },
    "slate": {
        "bg": (21, 24, 30),
        "bg_alt": (35, 40, 50),
        "accent": (218, 122, 38),
        "gold": (240, 205, 128),
        "text": (247, 247, 245),
        "muted": (176, 182, 192),
        "card": (30, 35, 44),
    },
}

RATIO_SIZES: Dict[str, Tuple[int, int]] = {
    "2.35:1": (900, 383),   # WeChat MP cover
    "9:16": (720, 1280),    # Douyin vertical
    "3:4": (720, 960),      # WeChat Channels
    "16:9": (1280, 720),    # Bilibili landscape
}


def _load_font(size: int, prefer_serif: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    font_path = resolve_cjk_font(prefer_serif=prefer_serif)
    if font_path:
        try:
            return ImageFont.truetype(font_path, size=size)
        except Exception:
            pass
    return ImageFont.load_default()


def _wrap_text(draw: ImageDraw.ImageDraw, text: str, font: Any, max_width: int, max_lines: int = 3) -> List[str]:
    lines: List[str] = []
    cur = ""
    for ch in text.strip():
        if ch == "\n":
            if cur:
                lines.append(cur)
                cur = ""
            continue
        test = cur + ch
        bbox = draw.textbbox((0, 0), test, font=font)
        if bbox[2] - bbox[0] <= max_width:
            cur = test
        else:
            if cur:
                lines.append(cur)
            cur = ch
            if len(lines) >= max_lines - 1:
                break
    if cur and len(lines) < max_lines:
        lines.append(cur)
    # Append ellipsis if truncated
    joined = "".join(lines)
    raw_clean = text.replace("\n", "").strip()
    if len(joined) < len(raw_clean) and lines:
        lines[-1] = lines[-1][:-1] + "…"
    return lines


def generate_cover(
    title: str,
    subtitle: str = "反同质化原创深度 · 声浪工坊",
    badge: str = "深度拆解",
    ratio: str = "9:16",
    theme: str = "vermilion",
    out_path: Path | None = None,
) -> Path:
    """Generate crisp editorial cover PNG with exact platform ratio dimensions."""
    w, h = RATIO_SIZES.get(ratio, (720, 1280))
    pal = THEMES.get(theme, THEMES["vermilion"])
    img = Image.new("RGB", (w, h), pal["bg"])
    draw = ImageDraw.Draw(img)

    # Layered diagonal editorial bands for texture/depth
    draw.polygon([(int(w * 0.58), 0), (w, 0), (w, h), (int(w * 0.34), h)], fill=pal["bg_alt"])
    draw.rectangle([(0, 0), (w, max(6, int(h * 0.012)))], fill=pal["accent"])

    # Subtle geometric corner rule marks (editorial broadcast style)
    m = max(24, int(min(w, h) * 0.065))
    if ratio == "2.35:1":
        # Compact wide WeChat banner layout (900x383)
        draw.ellipse([(w - 260, -90), (w + 110, 280)], outline=pal["accent"], width=4)
        draw.ellipse([(w - 210, -40), (w + 60, 230)], outline=pal["gold"], width=2)
        f_badge = _load_font(20)
        f_title = _load_font(44, prefer_serif=True)
        f_sub = _load_font(21)

        bw = draw.textbbox((0, 0), badge, font=f_badge)[2] + 32
        draw.rounded_rectangle([(m, m), (m + bw, m + 36)], radius=6, fill=pal["accent"])
        draw.text((m + 16, m + 5), badge, font=f_badge, fill=(255, 255, 255))

        lines = _wrap_text(draw, title, f_title, int(w * 0.72), max_lines=2)
        y = m + 64
        for ln in lines:
            draw.text((m, y), ln, font=f_title, fill=pal["text"])
            y += 60
        draw.line([(m, h - 78), (m + 90, h - 78)], fill=pal["gold"], width=4)
        sub_ln = _wrap_text(draw, subtitle, f_sub, int(w * 0.78), max_lines=1)
        draw.text((m, h - 58), sub_ln[0] if sub_ln else subtitle[:32], font=f_sub, fill=pal["muted"])
    elif ratio == "16:9":
        # Bilibili landscape thumbnail (1280x720)
        draw.rectangle([(w - 280, 72), (w - 64, h - 72)], outline=pal["gold"], width=3)
        draw.rectangle([(w - 260, 92), (w - 84, h - 92)], fill=pal["card"])
        f_big_num = _load_font(120)
        draw.text((w - 220, 220), "01", font=f_big_num, fill=pal["accent"])
        f_note = _load_font(24)
        draw.text((w - 230, 390), "一手信源\n算账拆解", font=f_note, fill=pal["text"], spacing=12)

        f_badge = _load_font(28)
        f_title = _load_font(68, prefer_serif=True)
        f_sub = _load_font(30)
        bw = draw.textbbox((0, 0), badge, font=f_badge)[2] + 44
        draw.rounded_rectangle([(m, m + 20), (m + bw, m + 72)], radius=8, fill=pal["accent"])
        draw.text((m + 22, m + 28), badge, font=f_badge, fill=(255, 255, 255))

        lines = _wrap_text(draw, title, f_title, w - 420, max_lines=3)
        y = m + 125
        for ln in lines:
            draw.text((m, y), ln, font=f_title, fill=pal["text"])
            y += 96
        draw.line([(m, h - 130), (m + 180, h - 130)], fill=pal["gold"], width=6)
        draw.text((m, h - 102), subtitle[:36], font=f_sub, fill=pal["muted"])
    else:
        # Vertical 9:16 (Douyin) or 3:4 (WeChat Channels) keeping UI safe zones
        draw.ellipse([(w - 220, int(h * 0.12)), (w + 180, int(h * 0.12) + 400)], outline=pal["accent"], width=5)
        draw.line([(m, int(h * 0.72)), (w - m, int(h * 0.72))], fill=pal["gold"], width=3)

        f_badge = _load_font(28)
        f_title = _load_font(56 if ratio == "9:16" else 52, prefer_serif=True)
        f_sub = _load_font(28)
        f_meta = _load_font(22)

        top_y = int(h * 0.14)
        bw = draw.textbbox((0, 0), badge, font=f_badge)[2] + 42
        draw.rounded_rectangle([(m, top_y), (m + bw, top_y + 50)], radius=8, fill=pal["accent"])
        draw.text((m + 21, top_y + 8), badge, font=f_badge, fill=(255, 255, 255))

        lines = _wrap_text(draw, title, f_title, w - m * 2, max_lines=4)
        y = top_y + 92
        for ln in lines:
            draw.text((m, y), ln, font=f_title, fill=pal["text"])
            y += 82

        draw.text((m, int(h * 0.75)), subtitle[:30], font=f_sub, fill=pal["muted"])
        draw.text((m, int(h * 0.80)), "OMNIMEDIA STUDIO · 原创策展", font=f_meta, fill=pal["gold"])

    if out_path is None:
        safe_ratio = ratio.replace(":", "x").replace(".", "p")
        out_path = COVERS_DIR / f"cover_{safe_ratio}_{uuid.uuid4().hex[:8]}.png"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(str(out_path), format="PNG")
    return out_path


def generate_scene_card(
    scene: Dict[str, Any],
    total_scenes: int,
    width: int,
    height: int,
    theme: str = "vermilion",
    out_path: Path | None = None,
) -> Path:
    """Render a crisp, high-information editorial storyboard frame."""
    pal = THEMES.get(theme, THEMES["vermilion"])
    img = Image.new("RGB", (width, height), pal["bg"])
    draw = ImageDraw.Draw(img)

    is_wide = width > height
    m = 56 if is_wide else 48
    scene_no = int(scene.get("scene_no", 1))

    # Subtle architectural background blocks
    draw.polygon([(int(width * 0.65), 0), (width, 0), (width, height), (int(width * 0.42), height)], fill=pal["bg_alt"])

    # Chapter progress bar at top
    bar_y = 34 if is_wide else 78
    bar_w = width - m * 2
    draw.rounded_rectangle([(m, bar_y), (m + bar_w, bar_y + 8)], radius=4, fill=(55, 62, 74))
    prog_w = max(24, int(bar_w * (scene_no / max(1, total_scenes))))
    draw.rounded_rectangle([(m, bar_y), (m + prog_w, bar_y + 8)], radius=4, fill=pal["accent"])

    # Chapter label
    f_chap = _load_font(24 if is_wide else 26)
    chap_text = f"{scene.get('chapter', f'0{scene_no}')}  ·  {scene_no} / {total_scenes}"
    draw.text((m, bar_y + 24), chap_text, font=f_chap, fill=pal["gold"])

    # Main visual headline
    f_head = _load_font(54 if is_wide else 52, prefer_serif=True)
    head_y = bar_y + (88 if is_wide else 130)
    head_lines = _wrap_text(draw, str(scene.get("visual_title", "")), f_head, width - m * 2, max_lines=2)
    for ln in head_lines:
        draw.text((m, head_y), ln, font=f_head, fill=pal["text"])
        head_y += 74

    # Structured bullet cards
    bullets = scene.get("visual_bullets") or []
    if isinstance(bullets, str):
        bullets = [bullets]
    f_bul = _load_font(28 if is_wide else 30)
    card_y = head_y + 38
    card_h = 96 if is_wide else 128
    for idx, b in enumerate(bullets[:3]):
        draw.rounded_rectangle(
            [(m, card_y), (width - m, card_y + card_h)],
            radius=14,
            fill=pal["card"],
            outline=(70, 78, 92),
            width=2,
        )
        draw.rectangle([(m, card_y + 18), (m + 8, card_y + card_h - 18)], fill=pal["accent"] if idx == 0 else pal["gold"])
        b_lines = _wrap_text(draw, str(b), f_bul, width - m * 2 - 58, max_lines=2)
        ty = card_y + (22 if len(b_lines) == 1 else 16)
        for bl in b_lines:
            draw.text((m + 32, ty), bl, font=f_bul, fill=pal["text"])
            ty += 42
        card_y += card_h + 24

    if out_path is None:
        out_path = COVERS_DIR / f"scene_{scene_no}_{uuid.uuid4().hex[:6]}.png"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(str(out_path), format="PNG")
    return out_path


def generate_subtitle_overlay(
    text: str,
    width: int,
    height: int,
    out_path: Path | None = None,
) -> Path:
    """Create a transparent RGBA PNG subtitle bar eliminating libass/drawtext escaping issues."""
    img = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    is_wide = width > height
    font_size = 30 if is_wide else 31
    f_sub = _load_font(font_size)
    max_text_w = width - (160 if is_wide else 96)
    lines = _wrap_text(draw, text.strip(), f_sub, max_text_w, max_lines=2)
    if not lines:
        lines = [""]

    line_h = font_size + 14
    box_h = line_h * len(lines) + 28
    # Respect platform bottom UI safe zones
    bottom_margin = int(height * (0.07 if is_wide else 0.14))
    y1 = height - bottom_margin - box_h
    y2 = y1 + box_h

    max_ln_w = max((draw.textbbox((0, 0), ln, font=f_sub)[2] for ln in lines), default=200)
    box_w = min(width - 48, max_ln_w + 56)
    x1 = (width - box_w) // 2
    x2 = x1 + box_w

    draw.rounded_rectangle([(x1, y1), (x2, y2)], radius=14, fill=(14, 17, 23, 218), outline=(227, 77, 28, 190), width=2)
    ty = y1 + 14
    for ln in lines:
        tw = draw.textbbox((0, 0), ln, font=f_sub)[2]
        tx = (width - tw) // 2
        draw.text((tx, ty), ln, font=f_sub, fill=(255, 248, 232, 255))
        ty += line_h

    if out_path is None:
        out_path = COVERS_DIR / f"sub_{uuid.uuid4().hex[:8]}.png"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(str(out_path), format="PNG")
    return out_path
