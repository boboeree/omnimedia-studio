"""High-DPI Editorial Comparison Bar Chart Generator (Horizontal & Vertical).

Renders publication-grade single-series or dual-series comparison bar charts
(e.g., Traditional vs AI Workflow Cost/Speed, Model Benchmark Scores, Platform Metrics)
using Pillow + resolve_cjk_font() with strict pixel-width CJK wrapping.
"""

from __future__ import annotations

import hashlib
import math
import re
import time
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont, PngImagePlugin

from packages.core.config import STORAGE_DIR, resolve_cjk_font
from packages.core.database import utc_now
from packages.core.media_probe import media_url_for

CHARTS_DIR = STORAGE_DIR / "charts"

CHART_PALETTES: dict[str, dict[str, Any]] = {
    "vermilion_editorial": {
        "id": "vermilion_editorial",
        "name": "朱砂刊首",
        "canvas": (250, 248, 245),       # #FAF8F5 warm paper
        "surface": (255, 255, 255),      # #FFFFFF crisp card
        "panel": (246, 242, 236),        # #F6F2EC soft track
        "border": (229, 223, 213),       # #E5DFD5 hairline
        "grid": (237, 232, 224),         # subtle gridline
        "ink": (27, 32, 40),             # #1B2028 deep charcoal
        "muted": (102, 108, 117),        # #666C75 secondary ink
        "primary": (227, 77, 28),        # #E34D1C broadcast vermilion
        "primary_soft": (253, 238, 232), # soft vermilion tint
        "secondary": (62, 74, 92),       # slate baseline bar
        "emerald": (29, 133, 89),        # #1D8559 positive delta
        "emerald_soft": (234, 246, 240),
        "amber": (196, 122, 28),
    },
    "emerald_biz": {
        "id": "emerald_biz",
        "name": "翡翠商参",
        "canvas": (244, 249, 246),
        "surface": (255, 255, 255),
        "panel": (237, 245, 240),
        "border": (212, 227, 220),
        "grid": (226, 237, 231),
        "ink": (24, 36, 31),
        "muted": (84, 103, 95),
        "primary": (29, 133, 89),
        "primary_soft": (233, 246, 239),
        "secondary": (74, 91, 84),
        "emerald": (227, 77, 28),
        "emerald_soft": (253, 238, 232),
        "amber": (184, 115, 26),
    },
    "cinema_dark": {
        "id": "cinema_dark",
        "name": "暗房播控",
        "canvas": (21, 24, 30),          # #15181E cinema monitor
        "surface": (29, 34, 43),
        "panel": (40, 46, 58),
        "border": (54, 62, 77),
        "grid": (44, 51, 64),
        "ink": (244, 246, 249),
        "muted": (152, 162, 179),
        "primary": (227, 77, 28),
        "primary_soft": (64, 35, 28),
        "secondary": (104, 118, 138),
        "emerald": (42, 176, 118),
        "emerald_soft": (27, 62, 49),
        "amber": (230, 158, 54),
    },
    "swiss_minimal": {
        "id": "swiss_minimal",
        "name": "瑞士极简",
        "canvas": (245, 246, 248),
        "surface": (255, 255, 255),
        "panel": (238, 240, 244),
        "border": (218, 222, 229),
        "grid": (230, 233, 238),
        "ink": (17, 19, 23),
        "muted": (96, 103, 115),
        "primary": (27, 32, 40),
        "primary_soft": (236, 239, 243),
        "secondary": (145, 154, 168),
        "emerald": (227, 77, 28),
        "emerald_soft": (253, 238, 232),
        "amber": (180, 112, 24),
    },
}

ASPECT_DIMENSIONS: dict[str, tuple[int, int]] = {
    "16:9": (1200, 675),
    "4:5": (1080, 1350),
    "3:4": (1080, 1440),
    "1:1": (1080, 1080),
}


def get_chart_palette(theme_id: str = "vermilion_editorial") -> dict[str, Any]:
    """Return a clean Editorial Broadcast Studio chart color palette."""
    if theme_id in CHART_PALETTES:
        return CHART_PALETTES[theme_id]
    if "dark" in (theme_id or "").lower():
        return CHART_PALETTES["cinema_dark"]
    if "emerald" in (theme_id or "").lower():
        return CHART_PALETTES["emerald_biz"]
    if "swiss" in (theme_id or "").lower():
        return CHART_PALETTES["swiss_minimal"]
    return CHART_PALETTES["vermilion_editorial"]


def resolve_chart_dimensions(
    aspect: str = "16:9",
    width: int | None = None,
    height: int | None = None,
) -> tuple[int, int, str]:
    """Resolve pixel canvas dimensions and canonical aspect label."""
    if width and height and int(width) >= 320 and int(height) >= 320:
        return int(width), int(height), aspect or f"{width}:{height}"
    norm = (aspect or "16:9").strip()
    w, h = ASPECT_DIMENSIONS.get(norm, (1200, 675))
    return w, h, norm if norm in ASPECT_DIMENSIONS else "16:9"


def load_cjk_font(size: int, prefer_serif: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    """Load CJK font at exact pixel size via resolve_cjk_font()."""
    font_path = resolve_cjk_font(prefer_serif=prefer_serif)
    try:
        return ImageFont.truetype(font_path, size=max(10, int(size)))
    except Exception:
        return ImageFont.load_default()


def measure_text_width(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.ImageFont) -> float:
    """Measure exact rendered pixel width of mixed CJK/ASCII text."""
    if not text:
        return 0.0
    bbox = draw.textbbox((0, 0), text, font=font)
    return float(bbox[2] - bbox[0])


def wrap_cjk_text(
    draw: ImageDraw.ImageDraw,
    text: str,
    font: ImageFont.ImageFont,
    max_width: int,
    max_lines: int | None = None,
) -> list[str]:
    """Wrap mixed CJK & English/numeric tokens strictly by pixel width without mid-word breaks."""
    if not text or max_width <= 20:
        return []

    # Tokenize into ASCII words/numbers or CJK char + trailing kinsoku punctuation (never start a line with ，。！？)
    token_re = re.compile(r"[A-Za-z0-9_./%+-]+[，。！？；：、）》」』】]*|\s+|.[，。！？；：、）》」』】]*")
    lines: list[str] = []

    for raw_para in str(text).replace("\r\n", "\n").split("\n"):
        stripped = raw_para.strip()
        if not stripped:
            continue
        tokens = token_re.findall(stripped)
        cur = ""
        for tok in tokens:
            if tok.isspace():
                if cur and not cur.endswith(" ") and cur[-1].isascii():
                    candidate = cur + " "
                    if measure_text_width(draw, candidate, font) <= max_width:
                        cur = candidate
                continue

            candidate = cur + tok
            if measure_text_width(draw, candidate, font) <= max_width:
                cur = candidate
                continue

            # If cur already has content, flush cur first and try tok on next line
            if cur.strip():
                lines.append(cur.rstrip())
                cur = ""
                if max_lines and len(lines) >= max_lines:
                    return _ellipsize_last_line(draw, lines[:max_lines], font, max_width)

            # If a single long ASCII token itself exceeds max_width, break it character by character
            if measure_text_width(draw, tok, font) <= max_width:
                cur = tok
            else:
                for ch in tok:
                    if measure_text_width(draw, cur + ch, font) <= max_width:
                        cur += ch
                    else:
                        if cur:
                            lines.append(cur)
                        cur = ch
                        if max_lines and len(lines) >= max_lines:
                            return _ellipsize_last_line(draw, lines[:max_lines], font, max_width)

        if cur.strip():
            lines.append(cur.rstrip())
            if max_lines and len(lines) >= max_lines:
                return lines[:max_lines]

    return lines


def _ellipsize_last_line(
    draw: ImageDraw.ImageDraw,
    lines: list[str],
    font: ImageFont.ImageFont,
    max_width: int,
) -> list[str]:
    if not lines:
        return []
    last = lines[-1].rstrip(" ….")
    while last and measure_text_width(draw, last + "…", font) > max_width:
        last = last[:-1]
    lines[-1] = (last + "…") if last else "…"
    return lines


def save_chart_png(
    img: Image.Image,
    out_path: Path,
    meta: dict[str, str],
) -> dict[str, Any]:
    """Save PNG with embedded PngInfo metadata so list_generated_charts needs no extra sidecar files."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    png_info = PngImagePlugin.PngInfo()
    for k, v in meta.items():
        if v is not None:
            png_info.add_text(str(k), str(v), zip=False)
    img.save(out_path, format="PNG", pnginfo=png_info, optimize=True)

    width, height = img.size
    url = media_url_for(out_path)
    title = meta.get("title", out_path.stem)
    return {
        "chart_type": meta.get("chart_type", "chart"),
        "title": title,
        "subtitle": meta.get("subtitle", ""),
        "path": str(out_path),
        "url": url,
        "filename": out_path.name,
        "width": width,
        "height": height,
        "aspect_ratio": meta.get("aspect_ratio", f"{width}:{height}"),
        "size_bytes": out_path.stat().st_size if out_path.is_file() else 0,
        "theme": meta.get("theme", "vermilion_editorial"),
        "markdown_embed": f"![{title}]({url})",
        "created_at": meta.get("created_at") or utc_now(),
    }


def _build_chart_path(prefix: str, title: str, filename: str = "") -> Path:
    CHARTS_DIR.mkdir(parents=True, exist_ok=True)
    if filename:
        clean_name = re.sub(r"[^a-zA-Z0-9_.-]", "_", Path(filename).name)
        if not clean_name.lower().endswith(".png"):
            clean_name += ".png"
        return CHARTS_DIR / clean_name
    digest = hashlib.md5(f"{prefix}-{title}-{time.time_ns()}".encode("utf-8")).hexdigest()[:10]
    return CHARTS_DIR / f"{prefix}_{digest}.png"


def _format_num(val: float, unit: str = "") -> str:
    if abs(val - round(val)) < 1e-6:
        s = f"{int(round(val)):,}"
    elif abs(val) >= 100:
        s = f"{val:,.1f}"
    else:
        s = f"{val:.2f}".rstrip("0").rstrip(".")
    return f"{s}{unit}"


def _default_comparison_items() -> list[dict[str, Any]]:
    return [
        {"label": "深研取证耗时 (分钟)", "value_a": 150, "value_b": 18, "delta": "-88%"},
        {"label": "长文+排版耗时 (分钟)", "value_a": 120, "value_b": 15, "delta": "-87%"},
        {"label": "视频混剪配音 (分钟)", "value_a": 180, "value_b": 22, "delta": "-88%"},
        {"label": "五端合规适配 (分钟)", "value_a": 65, "value_b": 6, "delta": "-91%"},
        {"label": "可核验信源引用数 (条)", "value_a": 3, "value_b": 11, "delta": "+3.7x"},
    ]


def _normalize_bar_items(items: list[dict[str, Any]] | None) -> tuple[list[dict[str, Any]], bool]:
    """Normalize input rows and return (normalized_rows, is_dual_series)."""
    raw = items if (isinstance(items, list) and len(items) > 0) else _default_comparison_items()
    normalized: list[dict[str, Any]] = []
    has_dual = False

    for idx, entry in enumerate(raw[:8], start=1):
        if not isinstance(entry, dict):
            continue
        label = str(
            entry.get("label")
            or entry.get("name")
            or entry.get("metric")
            or entry.get("subject")
            or f"指标 {idx:02d}"
        ).strip()

        va_raw = entry.get("value_a", entry.get("before", entry.get("baseline", entry.get("traditional"))))
        vb_raw = entry.get("value_b", entry.get("after", entry.get("current", entry.get("ai"))))
        v_single = entry.get("value", entry.get("score", entry.get("count")))

        try:
            if va_raw is not None and vb_raw is not None:
                va = float(va_raw)
                vb = float(vb_raw)
                has_dual = True
            elif v_single is not None:
                va = 0.0
                vb = float(v_single)
            else:
                va = 0.0
                vb = float(va_raw if va_raw is not None else (vb_raw if vb_raw is not None else 50.0))
        except (TypeError, ValueError):
            va, vb = 0.0, 50.0

        delta = str(entry.get("delta") or entry.get("tag") or "").strip()
        if not delta and va_raw is not None and vb_raw is not None and va > 0:
            pct = ((vb - va) / va) * 100.0
            sign = "+" if pct > 0 else ""
            delta = f"{sign}{pct:.0f}%"

        normalized.append({
            "label": label,
            "value_a": max(0.0, va),
            "value_b": max(0.0, vb),
            "delta": delta,
            "unit": str(entry.get("unit") or ""),
        })

    if not normalized:
        return _default_comparison_items(), True
    return normalized, has_dual


def generate_comparison_chart(
    title: str = "传统内容生产 vs AI 证据流效能对比",
    items: list[dict[str, Any]] | None = None,
    *,
    subtitle: str = "",
    orientation: str = "horizontal",
    aspect: str = "16:9",
    width: int | None = None,
    height: int | None = None,
    unit: str = "",
    series_a_label: str = "传统人工流",
    series_b_label: str = "AI 证据协同流",
    footnote: str = "数据来源：OmniMedia Studio 声浪工坊实测基准",
    theme_id: str = "vermilion_editorial",
    brand: str = "声浪工坊 · DATA BENCHMARK",
    filename: str = "",
) -> dict[str, Any]:
    """Render a crisp editorial horizontal or vertical comparison bar chart PNG."""
    W, H, aspect_label = resolve_chart_dimensions(aspect=aspect, width=width, height=height)
    pal = get_chart_palette(theme_id)
    rows, is_dual = _normalize_bar_items(items)

    clean_title = (title or "核心指标对比基准").strip()
    clean_sub = (
        subtitle.strip()
        if subtitle
        else ("双组实测对照 · 直观量化效率杠杆与质量增益" if is_dual else "关键维度量化评估分布")
    )

    img = Image.new("RGB", (W, H), pal["canvas"])
    draw = ImageDraw.Draw(img)

    pad_outer = 28 if W >= 1100 else 32
    card_x0, card_y0 = pad_outer, pad_outer
    card_x1, card_y1 = W - pad_outer, H - pad_outer
    draw.rounded_rectangle(
        [(card_x0, card_y0), (card_x1, card_y1)],
        radius=20,
        fill=pal["surface"],
        outline=pal["border"],
        width=2,
    )
    # Top editorial accent bar
    draw.rounded_rectangle(
        [(card_x0 + 36, card_y0), (card_x0 + 188, card_y0 + 6)],
        radius=3,
        fill=pal["primary"],
    )

    is_tall = H > W
    f_badge = load_cjk_font(18 if not is_tall else 20)
    f_title = load_cjk_font(34 if not is_tall else 40)
    f_sub = load_cjk_font(20 if not is_tall else 22)
    f_label = load_cjk_font(20 if not is_tall else 23)
    f_val = load_cjk_font(19 if not is_tall else 21)
    f_small = load_cjk_font(17 if not is_tall else 19)

    inner_x0 = card_x0 + 40
    inner_x1 = card_x1 - 40
    inner_w = inner_x1 - inner_x0

    # Masthead badge + legend
    y = card_y0 + 28
    draw.text((inner_x0, y), brand, font=f_badge, fill=pal["primary"])

    if is_dual:
        leg_b_w = int(measure_text_width(draw, series_b_label, f_small))
        leg_a_w = int(measure_text_width(draw, series_a_label, f_small))
        bx = inner_x1 - leg_b_w
        draw.text((bx, y + 1), series_b_label, font=f_small, fill=pal["ink"])
        draw.rounded_rectangle([(bx - 22, y + 5), (bx - 8, y + 19)], radius=4, fill=pal["primary"])
        ax = bx - 44 - leg_a_w
        draw.text((ax, y + 1), series_a_label, font=f_small, fill=pal["muted"])
        draw.rounded_rectangle([(ax - 22, y + 5), (ax - 8, y + 19)], radius=4, fill=pal["secondary"])

    y += 32
    title_lines = wrap_cjk_text(draw, clean_title, f_title, inner_w, max_lines=2)
    for ln in title_lines:
        draw.text((inner_x0, y), ln, font=f_title, fill=pal["ink"])
        y += 44 if not is_tall else 52

    sub_lines = wrap_cjk_text(draw, clean_sub, f_sub, inner_w, max_lines=1)
    for ln in sub_lines:
        draw.text((inner_x0, y + 2), ln, font=f_sub, fill=pal["muted"])
        y += 30

    y += 12
    draw.line([(inner_x0, y), (inner_x1, y)], fill=pal["border"], width=2)
    plot_top = y + 22
    plot_bottom = card_y1 - 66

    max_val = max(
        max((max(r["value_a"], r["value_b"]) if is_dual else r["value_b"]) for r in rows),
        1.0,
    )
    nice_max = _nice_ceiling(max_val)

    mode = (orientation or "horizontal").strip().lower()
    if mode == "vertical":
        _draw_vertical_bars(
            draw=draw,
            rows=rows,
            is_dual=is_dual,
            nice_max=nice_max,
            unit=unit,
            box=(inner_x0, plot_top, inner_x1, plot_bottom),
            pal=pal,
            f_label=f_label,
            f_val=f_val,
            f_small=f_small,
        )
    else:
        _draw_horizontal_bars(
            draw=draw,
            rows=rows,
            is_dual=is_dual,
            nice_max=nice_max,
            unit=unit,
            box=(inner_x0, plot_top, inner_x1, plot_bottom),
            pal=pal,
            f_label=f_label,
            f_val=f_val,
            f_small=f_small,
        )

    # Footer
    fy = card_y1 - 46
    draw.line([(inner_x0, fy - 10), (inner_x1, fy - 10)], fill=pal["border"], width=1)
    foot_lines = wrap_cjk_text(draw, footnote, f_small, inner_w - 160, max_lines=1)
    if foot_lines:
        draw.text((inner_x0, fy), foot_lines[0], font=f_small, fill=pal["muted"])
    stamp = "OMNIMEDIA VISUALS"
    sw = measure_text_width(draw, stamp, f_small)
    draw.text((inner_x1 - sw, fy), stamp, font=f_small, fill=pal["muted"])

    out_path = _build_chart_path("bar", clean_title, filename=filename)
    created = utc_now()
    res = save_chart_png(
        img,
        out_path,
        meta={
            "chart_type": "comparison_bar",
            "title": clean_title,
            "subtitle": clean_sub,
            "orientation": mode,
            "aspect_ratio": aspect_label,
            "theme": pal["id"],
            "created_at": created,
        },
    )
    res["orientation"] = mode
    res["is_dual_series"] = is_dual
    res["item_count"] = len(rows)
    return res


def _nice_ceiling(val: float) -> float:
    if val <= 0:
        return 100.0
    exp = math.floor(math.log10(val))
    base = 10 ** exp
    scaled = val / base
    for step in (1.0, 1.2, 1.5, 2.0, 2.5, 3.0, 4.0, 5.0, 6.0, 8.0, 10.0):
        if scaled <= step:
            return step * base
    return 10.0 * base


def _draw_horizontal_bars(
    *,
    draw: ImageDraw.ImageDraw,
    rows: list[dict[str, Any]],
    is_dual: bool,
    nice_max: float,
    unit: str,
    box: tuple[int, int, int, int],
    pal: dict[str, Any],
    f_label: ImageFont.ImageFont,
    f_val: ImageFont.ImageFont,
    f_small: ImageFont.ImageFont,
) -> None:
    x0, y0, x1, y1 = box
    total_w = x1 - x0
    total_h = max(120, y1 - y0 - 26)

    label_col_w = min(int(total_w * 0.30), 310)
    delta_col_w = 108 if any(r.get("delta") for r in rows) else 24
    bar_x0 = x0 + label_col_w + 16
    bar_x1 = x1 - delta_col_w - 76
    bar_max_w = max(140, bar_x1 - bar_x0)

    # Vertical grid ticks (0%, 25%, 50%, 75%, 100%)
    for tick_idx in range(5):
        frac = tick_idx / 4.0
        gx = int(bar_x0 + bar_max_w * frac)
        draw.line([(gx, y0), (gx, y0 + total_h)], fill=pal["grid"], width=1)
        t_lbl = _format_num(nice_max * frac, unit)
        tw = measure_text_width(draw, t_lbl, f_small)
        draw.text((gx - tw / 2, y0 + total_h + 6), t_lbl, font=f_small, fill=pal["muted"])

    n = len(rows)
    slot_h = total_h / max(1, n)

    for idx, row in enumerate(rows):
        sy = y0 + idx * slot_h
        cy = sy + slot_h / 2.0
        row_unit = row.get("unit") or unit

        # Left wrapped label (up to 2 lines, right-aligned toward bar axis)
        lbl_lines = wrap_cjk_text(draw, row["label"], f_label, label_col_w - 8, max_lines=2)
        line_h = 25
        ly = int(cy - (len(lbl_lines) * line_h) / 2)
        for ln in lbl_lines:
            lw = measure_text_width(draw, ln, f_label)
            draw.text((bar_x0 - 18 - lw, ly), ln, font=f_label, fill=pal["ink"])
            ly += line_h

        if is_dual:
            bar_h = max(12, min(22, int(slot_h * 0.25)))
            gap = max(4, int(bar_h * 0.28))
            top_a = int(cy - bar_h - gap / 2)
            top_b = int(cy + gap / 2)

            # Background tracks
            draw.rounded_rectangle([(bar_x0, top_a), (bar_x0 + bar_max_w, top_a + bar_h)], radius=6, fill=pal["panel"])
            draw.rounded_rectangle([(bar_x0, top_b), (bar_x0 + bar_max_w, top_b + bar_h)], radius=6, fill=pal["panel"])

            wa = max(8, int(bar_max_w * min(1.0, row["value_a"] / nice_max))) if row["value_a"] > 0 else 4
            wb = max(8, int(bar_max_w * min(1.0, row["value_b"] / nice_max))) if row["value_b"] > 0 else 4

            draw.rounded_rectangle([(bar_x0, top_a), (bar_x0 + wa, top_a + bar_h)], radius=6, fill=pal["secondary"])
            draw.rounded_rectangle([(bar_x0, top_b), (bar_x0 + wb, top_b + bar_h)], radius=6, fill=pal["primary"])

            txt_a = _format_num(row["value_a"], row_unit)
            txt_b = _format_num(row["value_b"], row_unit)
            draw.text((bar_x0 + wa + 10, top_a - 2), txt_a, font=f_small, fill=pal["muted"])
            draw.text((bar_x0 + wb + 10, top_b - 3), txt_b, font=f_val, fill=pal["primary"])
        else:
            bar_h = max(18, min(34, int(slot_h * 0.44)))
            top_b = int(cy - bar_h / 2)
            draw.rounded_rectangle([(bar_x0, top_b), (bar_x0 + bar_max_w, top_b + bar_h)], radius=8, fill=pal["panel"])
            wb = max(10, int(bar_max_w * min(1.0, row["value_b"] / nice_max))) if row["value_b"] > 0 else 4
            fill_col = pal["primary"] if idx == 0 else (pal["emerald"] if idx == 1 else pal["secondary"])
            if idx < 2:
                fill_col = pal["primary"]
            draw.rounded_rectangle([(bar_x0, top_b), (bar_x0 + wb, top_b + bar_h)], radius=8, fill=fill_col)
            txt_b = _format_num(row["value_b"], row_unit)
            draw.text((bar_x0 + wb + 12, int(cy - 11)), txt_b, font=f_val, fill=pal["ink"])

        # Right-side delta pill
        delta = row.get("delta", "")
        if delta:
            pill_w = max(76, int(measure_text_width(draw, delta, f_small)) + 24)
            pill_h = 30
            px0 = x1 - pill_w
            py0 = int(cy - pill_h / 2)
            is_good = delta.startswith("-") or "x" in delta.lower() or delta.startswith("+")
            p_bg = pal["emerald_soft"] if is_good else pal["primary_soft"]
            p_fg = pal["emerald"] if is_good else pal["primary"]
            draw.rounded_rectangle([(px0, py0), (px0 + pill_w, py0 + pill_h)], radius=15, fill=p_bg)
            dw = measure_text_width(draw, delta, f_small)
            draw.text((px0 + (pill_w - dw) / 2, py0 + 5), delta, font=f_small, fill=p_fg)


def _draw_vertical_bars(
    *,
    draw: ImageDraw.ImageDraw,
    rows: list[dict[str, Any]],
    is_dual: bool,
    nice_max: float,
    unit: str,
    box: tuple[int, int, int, int],
    pal: dict[str, Any],
    f_label: ImageFont.ImageFont,
    f_val: ImageFont.ImageFont,
    f_small: ImageFont.ImageFont,
) -> None:
    x0, y0, x1, y1 = box
    axis_left = x0 + 78
    axis_right = x1 - 16
    axis_top = y0 + 24
    axis_bottom = y1 - 68
    chart_w = max(160, axis_right - axis_left)
    chart_h = max(140, axis_bottom - axis_top)

    # Horizontal grid lines
    for tick_idx in range(5):
        frac = tick_idx / 4.0
        gy = int(axis_bottom - chart_h * frac)
        draw.line([(axis_left, gy), (axis_right, gy)], fill=pal["grid"], width=1 if tick_idx > 0 else 2)
        t_lbl = _format_num(nice_max * frac, unit)
        tw = measure_text_width(draw, t_lbl, f_small)
        draw.text((axis_left - 12 - tw, gy - 10), t_lbl, font=f_small, fill=pal["muted"])

    n = len(rows)
    group_w = chart_w / max(1, n)

    for idx, row in enumerate(rows):
        gx_center = axis_left + (idx + 0.5) * group_w
        row_unit = row.get("unit") or unit

        if is_dual:
            bw = max(16, min(38, int(group_w * 0.28)))
            gap = 6
            ha = max(6, int(chart_h * min(1.0, row["value_a"] / nice_max)))
            hb = max(6, int(chart_h * min(1.0, row["value_b"] / nice_max)))
            ax0 = int(gx_center - bw - gap / 2)
            bx0 = int(gx_center + gap / 2)
            draw.rounded_rectangle([(ax0, axis_bottom - ha), (ax0 + bw, axis_bottom)], radius=6, fill=pal["secondary"])
            draw.rounded_rectangle([(bx0, axis_bottom - hb), (bx0 + bw, axis_bottom)], radius=6, fill=pal["primary"])

            vb_txt = _format_num(row["value_b"], row_unit)
            vw = measure_text_width(draw, vb_txt, f_small)
            draw.text((bx0 + (bw - vw) / 2, axis_bottom - hb - 24), vb_txt, font=f_small, fill=pal["primary"])
        else:
            bw = max(24, min(58, int(group_w * 0.48)))
            hb = max(6, int(chart_h * min(1.0, row["value_b"] / nice_max)))
            bx0 = int(gx_center - bw / 2)
            draw.rounded_rectangle([(bx0, axis_bottom - hb), (bx0 + bw, axis_bottom)], radius=8, fill=pal["primary"])
            vb_txt = _format_num(row["value_b"], row_unit)
            vw = measure_text_width(draw, vb_txt, f_val)
            draw.text((gx_center - vw / 2, axis_bottom - hb - 28), vb_txt, font=f_val, fill=pal["ink"])

        lbl_lines = wrap_cjk_text(draw, row["label"], f_small, max(60, int(group_w - 12)), max_lines=2)
        ly = axis_bottom + 12
        for ln in lbl_lines:
            lw = measure_text_width(draw, ln, f_small)
            draw.text((gx_center - lw / 2, ly), ln, font=f_small, fill=pal["ink"])
            ly += 22
