"""「一鱼多吃」 — Slice an article or AI digest into 4–8 crisp 1080×1440 (3:4) PNG cards.

Uses Pillow + resolve_cjk_font() with strict pixel-width CJK line wrapping so no character
ever overflows or truncates awkwardly.
"""

from __future__ import annotations

import hashlib
import re
import textwrap
import time
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont

from packages.core.config import CARDS_DIR, resolve_cjk_font
from packages.core.media_probe import media_url_for
from packages.editorial_studio.wechat_themes import get_theme

CARD_W = 1080
CARD_H = 1440
PAD_X = 76


def _load_font(size: int, prefer_serif: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    font_path = resolve_cjk_font(prefer_serif=prefer_serif)
    try:
        return ImageFont.truetype(font_path, size=size)
    except Exception:
        return ImageFont.load_default()


def _text_width(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.ImageFont) -> float:
    bbox = draw.textbbox((0, 0), text, font=font)
    return float(bbox[2] - bbox[0])


def _wrap_cjk_px(
    draw: ImageDraw.ImageDraw,
    text: str,
    font: ImageFont.ImageFont,
    max_width: int,
    max_lines: int | None = None,
) -> list[str]:
    """Strictly wrap mixed CJK/English text by rendered pixel width."""
    if not text:
        return []
    out: list[str] = []
    for raw_line in text.split("\n"):
        s = raw_line.strip()
        if not s:
            if out and out[-1] != "":
                out.append("")
            continue
        cur = ""
        for ch in s:
            candidate = cur + ch
            if _text_width(draw, candidate, font) <= max_width:
                cur = candidate
            else:
                if cur:
                    out.append(cur)
                cur = ch
                if max_lines and len(out) >= max_lines:
                    last = out[-1]
                    while last and _text_width(draw, last + "…", font) > max_width:
                        last = last[:-1]
                    out[-1] = last + "…"
                    return out
        if cur:
            out.append(cur)
        if max_lines and len(out) >= max_lines:
            return out[:max_lines]
    return out


def _strip_md(text: str) -> str:
    s = re.sub(r"```[\s\S]*?```", "", text or "")
    s = re.sub(r"!\[[^\]]*\]\([^)]+\)", "", s)
    s = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", s)
    s = re.sub(r"[*_~`]+", "", s)
    s = re.sub(r"^>\s?", "", s, flags=re.MULTILINE)
    return s.strip()


def _extract_slides(title: str, markdown_content: str, max_cards: int = 6) -> list[dict[str, Any]]:
    """Split markdown into Cover + H2/content slides + CTA summary slide (4–8 cards total)."""
    target_total = max(4, min(8, int(max_cards)))
    body_limit = target_total - 2  # reserve cover + closing

    raw = (markdown_content or "").replace("\r\n", "\n").strip()
    inferred_title = title.strip()
    if not inferred_title:
        m = re.match(r"^#\s+(.+)$", raw, re.MULTILINE)
        inferred_title = m.group(1).strip() if m else "核心洞察速览"

    # Extract lead excerpt
    lead = ""
    raw_no_h1 = re.sub(r"^#\s+.+\n?", "", raw, count=1).strip()
    first_chunk = raw_no_h1.split("\n## ")[0]
    first_paras = [p.strip() for p in re.split(r"\n\s*\n", _strip_md(first_chunk)) if len(p.strip()) >= 12]
    if first_paras:
        lead = first_paras[0][:110]

    # Split by H2 sections
    sections = re.split(r"(?m)^##\s+", raw_no_h1)
    body_slides: list[dict[str, Any]] = []
    for sec in sections[1:]:
        lines = sec.strip().split("\n")
        heading = _strip_md(lines[0]).strip()
        rest = "\n".join(lines[1:])
        bullets: list[str] = []
        paras: list[str] = []
        for ln in rest.split("\n"):
            st = ln.strip()
            if not st or st.startswith("|") or st.startswith("---"):
                continue
            if re.match(r"^([-*+]|\d+\.)\s+", st):
                bullets.append(_strip_md(re.sub(r"^([-*+]|\d+\.)\s+", "", st)))
            elif st.startswith("### "):
                bullets.append("◆ " + _strip_md(st[4:]))
            elif not st.startswith("```"):
                cleaned = _strip_md(st)
                if len(cleaned) >= 12:
                    paras.append(cleaned)
        points = bullets[:4] if len(bullets) >= 2 else (paras[:3] + bullets[:1])[:3]
        if not points:
            fallback = _strip_md(rest)[:160]
            if fallback:
                points = [fallback]
        if heading and points:
            body_slides.append({
                "kind": "content",
                "heading": heading[:36],
                "points": [p[:115] for p in points[:4]],
                "highlight": paras[0][:90] if (bullets and paras) else "",
            })

    # If the markdown has few H2s, chunk paragraphs into clean cards so we always return >=4 cards.
    if len(body_slides) < 2:
        all_paras = [
            _strip_md(p)
            for p in re.split(r"\n\s*\n", raw_no_h1)
            if len(_strip_md(p)) >= 20 and not p.strip().startswith("#")
        ]
        while len(body_slides) < 2 and all_paras:
            chunk = all_paras[:2]
            all_paras = all_paras[2:]
            body_slides.append({
                "kind": "content",
                "heading": f"核心观察 0{len(body_slides) + 1}",
                "points": [c[:115] for c in chunk],
                "highlight": "",
            })

    # Still fewer than 2? Add synthesized takeaway cards.
    while len(body_slides) < 2:
        idx = len(body_slides) + 1
        body_slides.append({
            "kind": "content",
            "heading": f"关键拆解 0{idx}",
            "points": [textwrap.shorten(lead or inferred_title, width=90, placeholder="…")],
            "highlight": "建议结合业务场景完成小步验证与复盘记录。",
        })

    body_slides = body_slides[:body_limit]

    cover = {
        "kind": "cover",
        "heading": inferred_title,
        "lead": lead or "把复杂信息拆成能直接带走的判断与行动清单。",
    }
    takeaways = [s["heading"] for s in body_slides[:4]]
    closing = {
        "kind": "closing",
        "heading": "核心要点速查",
        "points": takeaways,
        "cta": "收藏这套卡片 · 评论区聊聊你最认同哪一条",
    }
    return [cover, *body_slides, closing]


def _hex_to_rgb(hx: str, default: tuple[int, int, int] = (27, 32, 40)) -> tuple[int, int, int]:
    s = (hx or "").lstrip("#")
    if len(s) == 6:
        try:
            return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16))
        except ValueError:
            return default
    return default


def _draw_footer(
    draw: ImageDraw.ImageDraw,
    idx: int,
    total: int,
    brand: str,
    theme: dict[str, Any],
    font_sm: ImageFont.ImageFont,
) -> None:
    border = _hex_to_rgb(theme["border"])
    muted = _hex_to_rgb(theme["card_muted"])
    accent = _hex_to_rgb(theme["card_accent"])
    y = CARD_H - 96
    draw.line([(PAD_X, y - 18), (CARD_W - PAD_X, y - 18)], fill=border, width=2)
    draw.text((PAD_X, y), brand, font=font_sm, fill=muted)
    counter = f"{idx:02d} / {total:02d}"
    cw = _text_width(draw, counter, font_sm)
    draw.text((CARD_W - PAD_X - cw, y), counter, font=font_sm, fill=accent)


def _render_card_png(
    slide: dict[str, Any],
    idx: int,
    total: int,
    brand: str,
    theme: dict[str, Any],
    out_path: Path,
) -> None:
    bg = _hex_to_rgb(theme["card_bg"], (250, 248, 245))
    ink = _hex_to_rgb(theme["card_ink"], (27, 32, 40))
    accent = _hex_to_rgb(theme["card_accent"], (227, 77, 28))
    muted = _hex_to_rgb(theme["card_muted"], (102, 108, 117))
    border = _hex_to_rgb(theme["border"], (229, 223, 213))
    panel = (255, 255, 255) if not theme.get("dark_mode") else (28, 34, 44)

    img = Image.new("RGB", (CARD_W, CARD_H), bg)
    draw = ImageDraw.Draw(img)

    # Subtle editorial frame rule at top
    draw.rectangle([(0, 0), (CARD_W, 14)], fill=accent)

    prefer_serif = theme["id"] == "warm_essay"
    f_badge = _load_font(26, False)
    f_cover_title = _load_font(68, prefer_serif)
    f_h2 = _load_font(50, prefer_serif)
    f_body = _load_font(34, False)
    f_quote = _load_font(30, prefer_serif)
    f_sm = _load_font(26, False)
    f_big_num = _load_font(120, False)

    kind = slide["kind"]
    content_w = CARD_W - PAD_X * 2

    if kind == "cover":
        # Top pill badge
        badge_txt = f"{theme['name']} · 精选笔记"
        bw = int(_text_width(draw, badge_txt, f_badge)) + 44
        draw.rounded_rectangle([(PAD_X, 92), (PAD_X + bw, 146)], radius=8, fill=accent)
        draw.text((PAD_X + 22, 104), badge_txt, font=f_badge, fill=(255, 255, 255))

        # Big issue number decoration
        draw.text((PAD_X, 220), "01", font=f_big_num, fill=(*accent[:3],))
        draw.line([(PAD_X, 372), (PAD_X + 140, 372)], fill=ink, width=5)

        # Wrapped title
        y = 420
        title_lines = _wrap_cjk_px(draw, slide["heading"], f_cover_title, content_w, max_lines=5)
        for line in title_lines:
            draw.text((PAD_X, y), line, font=f_cover_title, fill=ink)
            y += 96

        # Lead card panel
        y = max(y + 44, 860)
        lead_lines = _wrap_cjk_px(draw, slide["lead"], f_body, content_w - 64, max_lines=4)
        panel_h = max(170, len(lead_lines) * 56 + 68)
        draw.rounded_rectangle(
            [(PAD_X, y), (CARD_W - PAD_X, min(y + panel_h, 1240))],
            radius=16,
            fill=panel,
            outline=border,
            width=2,
        )
        draw.rectangle([(PAD_X, y + 26), (PAD_X + 10, min(y + panel_h - 26, 1214))], fill=accent)
        ly = y + 36
        for line in lead_lines:
            if ly + 48 > 1220:
                break
            draw.text((PAD_X + 36, ly), line, font=f_body, fill=muted)
            ly += 54

        # Swipe indicator
        draw.text((PAD_X, 1272), "向右滑动查看完整拆解  →", font=f_badge, fill=accent)

    elif kind == "closing":
        badge_txt = "SUMMARY · 带走清单"
        bw = int(_text_width(draw, badge_txt, f_badge)) + 44
        draw.rounded_rectangle([(PAD_X, 92), (PAD_X + bw, 146)], radius=8, fill=ink)
        draw.text((PAD_X + 22, 104), badge_txt, font=f_badge, fill=(255, 255, 255))

        draw.text((PAD_X, 198), slide["heading"], font=f_h2, fill=ink)
        draw.line([(PAD_X, 286), (CARD_W - PAD_X, 286)], fill=border, width=2)

        y = 330
        for p_idx, point in enumerate(slide.get("points", [])[:5], start=1):
            p_lines = _wrap_cjk_px(draw, point, f_body, content_w - 110, max_lines=2)
            box_h = len(p_lines) * 52 + 52
            draw.rounded_rectangle(
                [(PAD_X, y), (CARD_W - PAD_X, y + box_h)],
                radius=14,
                fill=panel,
                outline=border,
                width=2,
            )
            num_label = f"{p_idx:02d}"
            draw.rounded_rectangle([(PAD_X + 22, y + 24), (PAD_X + 82, y + 70)], radius=8, fill=accent)
            draw.text((PAD_X + 34, y + 32), num_label, font=f_badge, fill=(255, 255, 255))
            ty = y + 26
            for line in p_lines:
                draw.text((PAD_X + 102, ty), line, font=f_body, fill=ink)
                ty += 52
            y += box_h + 24

        # CTA banner
        cta_y = max(y + 24, 1110)
        cta_h = 152
        draw.rounded_rectangle([(PAD_X, cta_y), (CARD_W - PAD_X, cta_y + cta_h)], radius=18, fill=accent)
        cta_lines = _wrap_cjk_px(draw, slide.get("cta", "欢迎收藏并转发"), f_body, content_w - 64, max_lines=2)
        cy = cta_y + (cta_h - len(cta_lines) * 48) // 2
        for line in cta_lines:
            lw = _text_width(draw, line, f_body)
            draw.text(((CARD_W - lw) / 2, cy), line, font=f_body, fill=(255, 255, 255))
            cy += 48

    else:
        # Standard content card
        tag = f"POINT {idx - 1:02d}"
        draw.text((PAD_X, 88), tag, font=f_badge, fill=accent)
        draw.line([(PAD_X + 150, 105), (CARD_W - PAD_X, 105)], fill=border, width=2)

        y = 148
        h_lines = _wrap_cjk_px(draw, slide["heading"], f_h2, content_w, max_lines=3)
        for line in h_lines:
            draw.text((PAD_X, y), line, font=f_h2, fill=ink)
            y += 72

        y += 28
        for p_idx, point in enumerate(slide.get("points", [])[:4], start=1):
            p_lines = _wrap_cjk_px(draw, point, f_body, content_w - 72, max_lines=4)
            box_h = len(p_lines) * 52 + 44
            if y + box_h > 1130:
                break
            draw.rounded_rectangle(
                [(PAD_X, y), (CARD_W - PAD_X, y + box_h)],
                radius=14,
                fill=panel,
                outline=border,
                width=2,
            )
            # Accent bullet dot
            draw.ellipse([(PAD_X + 26, y + 34), (PAD_X + 42, y + 50)], fill=accent)
            py = y + 22
            for line in p_lines:
                draw.text((PAD_X + 60, py), line, font=f_body, fill=ink)
                py += 52
            y += box_h + 22

        hl = slide.get("highlight", "").strip()
        if hl and y < 1100:
            q_lines = _wrap_cjk_px(draw, hl, f_quote, content_w - 64, max_lines=3)
            qh = len(q_lines) * 46 + 44
            qy = max(y + 12, 1270 - qh - 32)
            if qy + qh <= 1290:
                draw.rectangle([(PAD_X, qy), (PAD_X + 8, qy + qh)], fill=accent)
                cy = qy + 20
                for line in q_lines:
                    draw.text((PAD_X + 28, cy), line, font=f_quote, fill=muted)
                    cy += 46

    _draw_footer(draw, idx, total, brand, theme, f_sm)
    img.save(out_path, format="PNG", optimize=True)


def slice_social_cards(
    markdown_content: str,
    title: str = "",
    theme_id: str = "vermilion_editorial",
    max_cards: int = 6,
    brand: str = "声浪工坊 · OmniMedia",
    prefix: str = "",
) -> dict[str, Any]:
    """Slice an article or digest into 4–8 crisp 1080×1440 (3:4) PNG cards saved to CARDS_DIR."""
    CARDS_DIR.mkdir(parents=True, exist_ok=True)
    theme = get_theme(theme_id)
    slides = _extract_slides(title=title, markdown_content=markdown_content, max_cards=max_cards)

    slug = prefix or hashlib.md5(f"{title}-{time.time_ns()}".encode("utf-8")).hexdigest()[:10]
    slug = re.sub(r"[^a-zA-Z0-9_-]", "", slug)[:24] or "deck"

    cards: list[dict[str, Any]] = []
    total = len(slides)
    for idx, slide in enumerate(slides, start=1):
        filename = f"{slug}_{idx:02d}.png"
        out_path = CARDS_DIR / filename
        _render_card_png(slide, idx=idx, total=total, brand=brand, theme=theme, out_path=out_path)
        cards.append({
            "index": idx,
            "kind": slide["kind"],
            "heading": slide["heading"],
            "path": str(out_path),
            "url": media_url_for(out_path),
            "width": CARD_W,
            "height": CARD_H,
            "aspect": "3:4",
        })

    return {
        "theme_id": theme["id"],
        "theme_name": theme["name"],
        "count": len(cards),
        "width": CARD_W,
        "height": CARD_H,
        "cards": cards,
        "paths": [c["path"] for c in cards],
        "urls": [c["url"] for c in cards],
    }
