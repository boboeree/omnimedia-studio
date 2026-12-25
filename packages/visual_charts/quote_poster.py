"""Magazine-Grade 1080×1440 (3:4) Golden-Quote Share Poster Generator.

Extracts the strongest `>` blockquote (or punchiest insight sentence) from an article's
Markdown and renders a publication-grade 3:4 share poster using serif CJK typography.
"""

from __future__ import annotations

import datetime
import re
from typing import Any

from PIL import Image, ImageDraw

from packages.core.config import DEFAULT_PERSONA
from packages.core.database import get_setting, utc_now
from packages.visual_charts.bar_chart import (
    _build_chart_path,
    get_chart_palette,
    load_cjk_font,
    measure_text_width,
    save_chart_png,
    wrap_cjk_text,
)

POSTER_W = 1080
POSTER_H = 1440

_METADATA_QUOTE_PREFIXES = (
    "补充素材锚点",
    "注：",
    "参考来源",
    "免责声明",
    "数据说明",
)


def _clean_markdown_inline(text: str) -> str:
    s = re.sub(r"!\[[^\]]*\]\([^)]+\)", "", text or "")
    s = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", s)
    s = re.sub(r"[*_~`#]+", "", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def extract_best_quote(markdown_content: str, fallback_title: str = "") -> str:
    """Extract and score the highest-impact `>` blockquote or editorial thesis from Markdown."""
    raw = (markdown_content or "").replace("\r\n", "\n")

    # Gather contiguous `>` blockquote blocks
    quote_blocks: list[str] = []
    cur_block: list[str] = []
    for line in raw.split("\n"):
        stripped = line.strip()
        if stripped.startswith(">"):
            content = re.sub(r"^>+\s*", "", stripped).strip()
            if content:
                cur_block.append(content)
        else:
            if cur_block:
                quote_blocks.append(" ".join(cur_block))
                cur_block = []
    if cur_block:
        quote_blocks.append(" ".join(cur_block))

    scored: list[tuple[float, str]] = []
    for qb in quote_blocks:
        cleaned = _clean_markdown_inline(qb)
        if len(cleaned) < 12:
            continue
        score = 50.0
        if any(cleaned.startswith(pfx) for pfx in _METADATA_QUOTE_PREFIXES):
            score -= 35.0
        if 22 <= len(cleaned) <= 115:
            score += 24.0
        elif len(cleaned) <= 165:
            score += 10.0
        else:
            score -= 10.0
        if re.search(r"\d", cleaned):
            score += 8.0
        if any(tok in cleaned for tok in ("不是", "而是", "真正", "差距", "成本", "杠杆", "复利", "证据", "闭环")):
            score += 14.0
        scored.append((score, cleaned))

    if scored:
        scored.sort(key=lambda pair: pair[0], reverse=True)
        best = scored[0][1]
        return best[:140]

    # Fallback: scan body paragraphs for the sharpest thesis sentence
    no_code = re.sub(r"```[\s\S]*?```", "", raw)
    candidates: list[tuple[float, str]] = []
    for line in no_code.split("\n"):
        st = line.strip()
        if not st or st.startswith(("#", "|", "-", "*", "---")):
            continue
        for sent in re.split(r"(?<=[。！？!?])\s*", _clean_markdown_inline(st)):
            s = sent.strip()
            if 20 <= len(s) <= 118:
                sc = 30.0
                if any(k in s for k in ("不是", "而是", "真正", "80%", "差距", "核心", "壁垒", "真相")):
                    sc += 18.0
                if re.search(r"\d", s):
                    sc += 8.0
                candidates.append((sc, s))

    if candidates:
        candidates.sort(key=lambda pair: pair[0], reverse=True)
        return candidates[0][1]

    if fallback_title.strip():
        return f"围绕「{fallback_title.strip()}」，真正拉开复利差距的从不是工具数量，而是可核验的一手证据与稳定交付的闭环。"
    return "真正留住读者的从来不是套壳模板，而是有出处的事实、算得清的账本和带体温的判断。"


def generate_quote_poster(
    quote: str = "",
    *,
    markdown_content: str = "",
    article_title: str = "",
    author: str = "",
    role_or_source: str = "深度专栏 · 核心洞察",
    takeaway: str = "",
    theme_id: str = "vermilion_editorial",
    brand: str = "声浪工坊 · GOLDEN QUOTE",
    filename: str = "",
) -> dict[str, Any]:
    """Render a magazine-grade 1080×1440 (3:4) Golden-Quote share poster PNG."""
    pal = get_chart_palette(theme_id)
    resolved_quote = _clean_markdown_inline(quote) if quote.strip() else extract_best_quote(markdown_content, article_title)
    resolved_author = (
        author.strip()
        or get_setting("persona_name", str(DEFAULT_PERSONA.get("name", "声浪观察员")))
        or "声浪观察员"
    )
    resolved_title = _clean_markdown_inline(article_title) or "证据驱动与多端创作方法论"
    resolved_takeaway = (
        _clean_markdown_inline(takeaway)
        if takeaway.strip()
        else f"摘自《{resolved_title[:32]}》"
    )

    img = Image.new("RGB", (POSTER_W, POSTER_H), pal["canvas"])
    draw = ImageDraw.Draw(img)

    # Outer editorial frame + inner crisp sheet
    outer_m = 40
    draw.rounded_rectangle(
        [(outer_m, outer_m), (POSTER_W - outer_m, POSTER_H - outer_m)],
        radius=24,
        fill=pal["surface"],
        outline=pal["border"],
        width=2,
    )
    # Subtle inner magazine hairline border
    inner_m = 66
    draw.rounded_rectangle(
        [(inner_m, inner_m), (POSTER_W - inner_m, POSTER_H - inner_m)],
        radius=14,
        outline=pal["grid"],
        width=1,
    )

    # Top vermilion editorial bookmark ribbon
    draw.rectangle([(108, outer_m), (186, outer_m + 14)], fill=pal["primary"])

    f_masthead = load_cjk_font(21, prefer_serif=False)
    f_date = load_cjk_font(19, prefer_serif=False)
    f_mark = load_cjk_font(156, prefer_serif=True)
    f_author = load_cjk_font(28, prefer_serif=False)
    f_role = load_cjk_font(21, prefer_serif=False)
    f_source = load_cjk_font(22, prefer_serif=False)
    f_footer = load_cjk_font(18, prefer_serif=False)

    # Adaptive quote serif size so both short punchy quotes and 130-char insights look balanced
    q_len = len(resolved_quote)
    if q_len <= 42:
        q_font_size, q_line_h = 54, 84
    elif q_len <= 78:
        q_font_size, q_line_h = 46, 74
    else:
        q_font_size, q_line_h = 40, 64
    f_quote = load_cjk_font(q_font_size, prefer_serif=True)

    pad_x = 112
    content_w = POSTER_W - pad_x * 2

    # Masthead header
    y = 112
    draw.text((pad_x, y), brand, font=f_masthead, fill=pal["primary"])
    today_str = datetime.date.today().isoformat()
    dw = measure_text_width(draw, today_str, f_date)
    draw.text((POSTER_W - pad_x - dw, y + 2), today_str, font=f_date, fill=pal["muted"])

    y += 42
    draw.line([(pad_x, y), (POSTER_W - pad_x, y)], fill=pal["border"], width=2)
    draw.line([(pad_x, y), (pad_x + 120, y)], fill=pal["primary"], width=4)

    # Oversized decorative opening quote mark
    draw.text((pad_x - 10, y + 36), "“", font=f_mark, fill=pal["primary_soft"] if pal["id"] != "cinema_dark" else pal["primary"])
    draw.text((pad_x - 4, y + 52), "“", font=load_cjk_font(96, prefer_serif=True), fill=pal["primary"])

    # Main Golden Quote body
    q_lines = wrap_cjk_text(draw, resolved_quote, f_quote, content_w - 20, max_lines=9)
    block_h = len(q_lines) * q_line_h
    zone_top = y + 168
    zone_bottom = 980
    qy = max(zone_top, zone_top + (zone_bottom - zone_top - block_h) // 3)

    # Left vertical accent bar alongside the quote
    draw.rounded_rectangle(
        [(pad_x, qy + 8), (pad_x + 7, qy + block_h - 14)],
        radius=3,
        fill=pal["primary"],
    )

    cur_y = qy
    for ln in q_lines:
        draw.text((pad_x + 32, cur_y), ln, font=f_quote, fill=pal["ink"])
        cur_y += q_line_h

    # Author attribution block
    attr_y = max(cur_y + 48, 1005)
    draw.line([(pad_x, attr_y), (pad_x + 72, attr_y)], fill=pal["primary"], width=3)
    draw.text((pad_x, attr_y + 20), f"— {resolved_author}", font=f_author, fill=pal["ink"])
    role_lines = wrap_cjk_text(draw, role_or_source, f_role, content_w, max_lines=1)
    if role_lines:
        draw.text((pad_x + 34, attr_y + 62), role_lines[0], font=f_role, fill=pal["muted"])

    # Bottom source / article context card
    box_y0 = 1148
    box_y1 = 1272
    draw.rounded_rectangle(
        [(pad_x, box_y0), (POSTER_W - pad_x, box_y1)],
        radius=16,
        fill=pal["panel"],
        outline=pal["border"],
        width=1,
    )
    draw.text((pad_x + 26, box_y0 + 20), "SELECTED FROM · 原文出处", font=f_footer, fill=pal["primary"])
    src_lines = wrap_cjk_text(draw, resolved_takeaway, f_source, content_w - 52, max_lines=2)
    sy = box_y0 + 52
    for ln in src_lines:
        draw.text((pad_x + 26, sy), ln, font=f_source, fill=pal["ink"])
        sy += 32

    # Editorial footer
    fy = 1318
    draw.line([(pad_x, fy - 14), (POSTER_W - pad_x, fy - 14)], fill=pal["border"], width=1)
    draw.text((pad_x, fy), "OmniMedia Studio · 声浪工坊深度金句卡", font=f_footer, fill=pal["muted"])
    ratio_tag = "3:4 EDITORIAL POSTER"
    rw = measure_text_width(draw, ratio_tag, f_footer)
    draw.text((POSTER_W - pad_x - rw, fy), ratio_tag, font=f_footer, fill=pal["muted"])

    out_path = _build_chart_path("quote", resolved_title, filename=filename)
    created = utc_now()
    res = save_chart_png(
        img,
        out_path,
        meta={
            "chart_type": "quote_poster",
            "title": f"金句海报 · {resolved_title[:28]}",
            "subtitle": resolved_quote[:80],
            "aspect_ratio": "3:4",
            "theme": pal["id"],
            "created_at": created,
        },
    )
    res["quote"] = resolved_quote
    res["author"] = resolved_author
    res["article_title"] = resolved_title
    return res
