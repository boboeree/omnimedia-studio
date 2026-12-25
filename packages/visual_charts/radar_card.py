"""5-Axis & 6-Axis Polygon Radar Capability & Originality Score Visualization Card.

Supports AIHOT 5-dimensional intelligence scores (sig / nov / cred / reson / act)
and Editorial 6-dimensional capability matrices (HKR + Originality + Evidence + Virality),
rendered with 2x anti-aliased polygon geometry and CJK pixel-width text wrapping.
"""

from __future__ import annotations

import math
from typing import Any

from PIL import Image, ImageDraw

from packages.core.database import utc_now
from packages.visual_charts.bar_chart import (
    _build_chart_path,
    get_chart_palette,
    load_cjk_font,
    measure_text_width,
    resolve_chart_dimensions,
    save_chart_png,
    wrap_cjk_text,
)

AXIS_LABEL_ALIASES: dict[str, str] = {
    "sig": "重要性 Sig",
    "significance": "重要性 Sig",
    "nov": "新颖度 Nov",
    "novelty": "新颖度 Nov",
    "cred": "可信度 Cred",
    "credibility": "可信度 Cred",
    "reson": "传播共鸣 Reson",
    "resonance": "情绪共鸣 R",
    "act": "可执行性 Act",
    "actionability": "可执行性 Act",
    "happy": "阅读爽感 H",
    "knowledge": "知识密度 K",
    "originality": "原创差异度",
    "evidence": "一手实证度",
    "virality": "多端传播力",
}


def _default_six_dimensions() -> list[dict[str, Any]]:
    return [
        {"key": "happy", "label": "阅读爽感 H", "value": 84.0},
        {"key": "knowledge", "label": "知识密度 K", "value": 88.0},
        {"key": "resonance", "label": "情绪共鸣 R", "value": 82.0},
        {"key": "originality", "label": "原创差异度", "value": 91.0},
        {"key": "evidence", "label": "一手实证度", "value": 86.0},
        {"key": "virality", "label": "多端传播力", "value": 85.0},
    ]


def _normalize_dimensions(
    dims: list[dict[str, Any]] | dict[str, Any] | None,
    max_value: float = 100.0,
) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    cap = max(1.0, float(max_value))

    if isinstance(dims, dict) and dims:
        for k, v in dims.items():
            if k in ("total", "tier", "metrics", "suggestions", "cliche_hits"):
                continue
            try:
                val = float(v)
            except (TypeError, ValueError):
                continue
            # Auto-scale 0..10 scores (e.g. raw 1-10 rubric) up to 0..100 if max_value == 100 and all <= 10
            out.append({
                "key": str(k),
                "label": AXIS_LABEL_ALIASES.get(str(k).strip().lower(), str(k).strip()),
                "value": max(0.0, min(cap, val)),
            })
    elif isinstance(dims, list) and dims:
        for idx, item in enumerate(dims):
            if not isinstance(item, dict):
                continue
            raw_key = str(item.get("key") or item.get("id") or f"dim_{idx + 1}")
            raw_lbl = str(item.get("label") or item.get("name") or AXIS_LABEL_ALIASES.get(raw_key.lower(), raw_key))
            try:
                val = float(item.get("value", item.get("score", 0.0)))
            except (TypeError, ValueError):
                val = 0.0
            out.append({
                "key": raw_key,
                "label": raw_lbl.strip(),
                "value": max(0.0, min(cap, val)),
            })

    if out and cap == 100.0 and all(0.0 < d["value"] <= 10.0 for d in out):
        for d in out:
            d["value"] = round(d["value"] * 10.0, 1)

    if len(out) < 3:
        return _default_six_dimensions()
    return out[:8]


def _compute_tier(avg_pct: float) -> str:
    if avg_pct >= 85.0:
        return "S级 · 刊首精选"
    if avg_pct >= 76.0:
        return "A级 · 优质交付"
    if avg_pct >= 65.0:
        return "B级 · 达标可发"
    return "C级 · 建议打磨"


def generate_radar_chart(
    title: str = "内容资产多维竞争力与原创度雷达",
    dimensions: list[dict[str, Any]] | dict[str, Any] | None = None,
    *,
    subtitle: str = "",
    benchmark_dimensions: list[dict[str, Any]] | dict[str, Any] | None = None,
    series_label: str = "当前作品得分",
    benchmark_label: str = "精选基准线 (68)",
    max_value: float = 100.0,
    overall_score: float | None = None,
    tier_badge: str = "",
    aspect: str = "4:5",
    width: int | None = None,
    height: int | None = None,
    footnote: str = "评估模型：HKR 传播力 × 五维情报质量 × 原创度审计",
    theme_id: str = "vermilion_editorial",
    brand: str = "声浪工坊 · CAPABILITY RADAR",
    filename: str = "",
) -> dict[str, Any]:
    """Render a 5-axis or 6-axis anti-aliased polygon radar visualization card PNG."""
    W, H, aspect_label = resolve_chart_dimensions(aspect=aspect, width=width, height=height)
    pal = get_chart_palette(theme_id)
    cap = max(1.0, float(max_value))
    axes = _normalize_dimensions(dimensions, max_value=cap)
    n_axes = len(axes)

    # Align benchmark values per axis
    bench_vals: list[float] = []
    if benchmark_dimensions:
        b_norm = _normalize_dimensions(benchmark_dimensions, max_value=cap)
        b_map = {d["key"].lower(): d["value"] for d in b_norm}
        b_lbl_map = {d["label"]: d["value"] for d in b_norm}
        for idx, ax in enumerate(axes):
            bv = b_map.get(ax["key"].lower(), b_lbl_map.get(ax["label"], b_norm[idx % len(b_norm)]["value"]))
            bench_vals.append(max(0.0, min(cap, float(bv))))
    else:
        bench_vals = [round(cap * 0.68, 1) for _ in axes]

    avg_val = sum(d["value"] for d in axes) / max(1, n_axes)
    final_score = round(float(overall_score) if overall_score is not None else avg_val, 1)
    avg_pct = (final_score / cap) * 100.0
    resolved_tier = tier_badge.strip() or _compute_tier(avg_pct)

    clean_title = (title or "内容资产多维能力雷达").strip()
    clean_sub = (
        subtitle.strip()
        if subtitle
        else f"{n_axes} 维量化交叉审计 · 综合指数 {final_score:.1f}/{int(cap)}"
    )

    base = Image.new("RGBA", (W, H), (*pal["canvas"], 255))
    draw = ImageDraw.Draw(base)

    pad = 28 if W >= 1100 else 32
    cx0, cy0, cx1, cy1 = pad, pad, W - pad, H - pad
    draw.rounded_rectangle(
        [(cx0, cy0), (cx1, cy1)],
        radius=22,
        fill=(*pal["surface"], 255),
        outline=(*pal["border"], 255),
        width=2,
    )
    draw.rounded_rectangle(
        [(cx0 + 36, cy0), (cx0 + 196, cy0 + 6)],
        radius=3,
        fill=(*pal["primary"], 255),
    )

    is_wide = W > H
    f_badge = load_cjk_font(18 if is_wide else 20)
    f_title = load_cjk_font(34 if is_wide else 40)
    f_sub = load_cjk_font(20 if is_wide else 22)
    f_axis = load_cjk_font(20 if is_wide else 23)
    f_score_big = load_cjk_font(46 if is_wide else 56)
    f_small = load_cjk_font(17 if is_wide else 19)

    ix0, ix1 = cx0 + 40, cx1 - 40
    inner_w = ix1 - ix0

    y = cy0 + 28
    draw.text((ix0, y), brand, font=f_badge, fill=(*pal["primary"], 255))

    # Tier badge top-right
    tw = int(measure_text_width(draw, resolved_tier, f_small)) + 28
    draw.rounded_rectangle(
        [(ix1 - tw, y - 3), (ix1, y + 29)],
        radius=15,
        fill=(*pal["primary_soft"], 255),
        outline=(*pal["primary"], 255),
        width=1,
    )
    draw.text((ix1 - tw + 14, y + 2), resolved_tier, font=f_small, fill=(*pal["primary"], 255))

    y += 34
    for ln in wrap_cjk_text(draw, clean_title, f_title, inner_w, max_lines=2):
        draw.text((ix0, y), ln, font=f_title, fill=(*pal["ink"], 255))
        y += 44 if is_wide else 52

    for ln in wrap_cjk_text(draw, clean_sub, f_sub, inner_w, max_lines=1):
        draw.text((ix0, y + 2), ln, font=f_sub, fill=(*pal["muted"], 255))
        y += 30

    y += 12
    draw.line([(ix0, y), (ix1, y)], fill=(*pal["border"], 255), width=2)

    body_top = y + 18
    body_bottom = cy1 - 66

    # Layout geometry: on wide 16:9 put radar on left 60% & KPI breakdown cards on right 40%;
    # on tall 4:5 / 3:4 put large radar centered and 2x3 KPI grid underneath.
    if is_wide:
        radar_cx = ix0 + int(inner_w * 0.33)
        radar_cy = int((body_top + body_bottom) / 2) + 6
        radius = int(min(inner_w * 0.24, (body_bottom - body_top) * 0.37))
    else:
        kpi_grid_h = 260 if H >= 1300 else 210
        radar_zone_bottom = body_bottom - kpi_grid_h - 16
        radar_cx = int((ix0 + ix1) / 2)
        radar_cy = int((body_top + radar_zone_bottom) / 2) + 8
        radius = int(min(inner_w * 0.32, (radar_zone_bottom - body_top) * 0.38))

    radius = max(105, radius)

    # 2x supersampled transparent overlay for razor-sharp diagonal polygon lines
    scale = 2
    ov = Image.new("RGBA", (W * scale, H * scale), (0, 0, 0, 0))
    odraw = ImageDraw.Draw(ov)

    angles = [-math.pi / 2 + (2 * math.pi * i / n_axes) for i in range(n_axes)]

    def _pt(idx: int, frac: float, mult: int = 1) -> tuple[float, float]:
        r = radius * frac * mult
        return (
            radar_cx * mult + r * math.cos(angles[idx]),
            radar_cy * mult + r * math.sin(angles[idx]),
        )

    # Concentric web polygons (20%, 40%, 60%, 80%, 100%)
    for step in (0.2, 0.4, 0.6, 0.8, 1.0):
        ring_pts = [_pt(i, step, scale) for i in range(n_axes)]
        ring_col = (*pal["border"], 255) if step == 1.0 else (*pal["grid"], 230)
        odraw.polygon(ring_pts, outline=ring_col, width=3 if step == 1.0 else 2)

    # Radial spokes
    for i in range(n_axes):
        odraw.line(
            [(radar_cx * scale, radar_cy * scale), _pt(i, 1.0, scale)],
            fill=(*pal["grid"], 235),
            width=2,
        )

    # Benchmark polygon (subtle slate fill + outline)
    bench_pts = [_pt(i, max(0.08, bench_vals[i] / cap), scale) for i in range(n_axes)]
    odraw.polygon(bench_pts, fill=(*pal["secondary"], 32), outline=(*pal["secondary"], 165), width=3)

    # Primary score polygon (vermilion translucent fill + bold outline + vertices)
    val_pts = [_pt(i, max(0.08, axes[i]["value"] / cap), scale) for i in range(n_axes)]
    odraw.polygon(val_pts, fill=(*pal["primary"], 64), outline=(*pal["primary"], 255), width=6)

    for vx, vy in val_pts:
        r_dot = 11
        odraw.ellipse([(vx - r_dot, vy - r_dot), (vx + r_dot, vy + r_dot)], fill=(*pal["surface"], 255), outline=(*pal["primary"], 255), width=5)

    resample_lanczos = getattr(Image, "Resampling", Image).LANCZOS
    ov_down = ov.resize((W, H), resample_lanczos)
    base = Image.alpha_composite(base, ov_down)
    draw = ImageDraw.Draw(base)

    # Perimeter axis labels
    for i, ax in enumerate(axes):
        ang = angles[i]
        lx = radar_cx + (radius + 36) * math.cos(ang)
        ly = radar_cy + (radius + 36) * math.sin(ang)
        lbl_text = f"{ax['label']} {ax['value']:.0f}"
        lw = measure_text_width(draw, lbl_text, f_axis)

        cos_a = math.cos(ang)
        sin_a = math.sin(ang)
        if abs(cos_a) < 0.22:
            tx = lx - lw / 2
        elif cos_a > 0:
            tx = lx + 4
        else:
            tx = lx - lw - 4

        ty = ly - 14 if abs(sin_a) < 0.3 else (ly - 24 if sin_a < 0 else ly + 2)
        tx = max(ix0, min(ix1 - lw, tx))
        draw.text((tx, ty), lbl_text, font=f_axis, fill=(*pal["ink"], 255))

    # Side or bottom KPI summary panel
    if is_wide:
        px0 = ix0 + int(inner_w * 0.64)
        px1 = ix1
        py = body_top + 6
        _draw_radar_kpi_sidebar(
            draw=draw,
            axes=axes,
            cap=cap,
            final_score=final_score,
            series_label=series_label,
            benchmark_label=benchmark_label,
            box=(px0, py, px1, body_bottom - 8),
            pal=pal,
            f_score_big=f_score_big,
            f_axis=f_axis,
            f_small=f_small,
        )
    else:
        gy0 = body_bottom - (250 if H >= 1300 else 200)
        _draw_radar_kpi_grid(
            draw=draw,
            axes=axes,
            cap=cap,
            final_score=final_score,
            series_label=series_label,
            benchmark_label=benchmark_label,
            box=(ix0, gy0, ix1, body_bottom - 8),
            pal=pal,
            f_axis=f_axis,
            f_small=f_small,
        )

    # Footer
    fy = cy1 - 46
    draw.line([(ix0, fy - 10), (ix1, fy - 10)], fill=(*pal["border"], 255), width=1)
    foot = wrap_cjk_text(draw, footnote, f_small, inner_w - 170, max_lines=1)
    if foot:
        draw.text((ix0, fy), foot[0], font=f_small, fill=(*pal["muted"], 255))
    stamp = "OMNIMEDIA VISUALS"
    sw = measure_text_width(draw, stamp, f_small)
    draw.text((ix1 - sw, fy), stamp, font=f_small, fill=(*pal["muted"], 255))

    out_img = base.convert("RGB")
    out_path = _build_chart_path("radar", clean_title, filename=filename)
    created = utc_now()
    res = save_chart_png(
        out_img,
        out_path,
        meta={
            "chart_type": "radar_card",
            "title": clean_title,
            "subtitle": clean_sub,
            "aspect_ratio": aspect_label,
            "theme": pal["id"],
            "created_at": created,
        },
    )
    res["overall_score"] = final_score
    res["tier"] = resolved_tier
    res["dimensions"] = axes
    return res


def _draw_radar_kpi_sidebar(
    *,
    draw: ImageDraw.ImageDraw,
    axes: list[dict[str, Any]],
    cap: float,
    final_score: float,
    series_label: str,
    benchmark_label: str,
    box: tuple[int, int, int, int],
    pal: dict[str, Any],
    f_score_big: Any,
    f_axis: Any,
    f_small: Any,
) -> None:
    x0, y0, x1, y1 = box
    w = x1 - x0
    draw.rounded_rectangle([(x0, y0), (x1, y0 + 108)], radius=14, fill=(*pal["panel"], 255), outline=(*pal["border"], 255), width=1)
    draw.text((x0 + 20, y0 + 14), "综合实力指数", font=f_small, fill=(*pal["muted"], 255))
    score_str = f"{final_score:.1f}"
    draw.text((x0 + 20, y0 + 38), score_str, font=f_score_big, fill=(*pal["primary"], 255))
    sw = measure_text_width(draw, score_str, f_score_big)
    draw.text((x0 + 28 + sw, y0 + 62), f"/ {int(cap)}", font=f_axis, fill=(*pal["muted"], 255))

    # Legend row
    ly = y0 + 122
    draw.rounded_rectangle([(x0, ly + 4), (x0 + 14, ly + 18)], radius=3, fill=(*pal["primary"], 255))
    draw.text((x0 + 22, ly), series_label, font=f_small, fill=(*pal["ink"], 255))
    lw1 = int(measure_text_width(draw, series_label, f_small))
    bx = x0 + 44 + lw1
    draw.rounded_rectangle([(bx, ly + 4), (bx + 14, ly + 18)], radius=3, fill=(*pal["secondary"], 255))
    draw.text((bx + 22, ly), benchmark_label, font=f_small, fill=(*pal["muted"], 255))

    # Per-axis mini bars
    cy = ly + 36
    avail_h = max(100, y1 - cy)
    row_h = avail_h / max(1, len(axes))
    for ax in axes:
        if cy + 28 > y1:
            break
        draw.text((x0, int(cy)), ax["label"], font=f_small, fill=(*pal["ink"], 255))
        v_txt = f"{ax['value']:.0f}"
        vw = measure_text_width(draw, v_txt, f_small)
        draw.text((x1 - vw, int(cy)), v_txt, font=f_small, fill=(*pal["primary"], 255))
        bar_y = int(cy + 24)
        draw.rounded_rectangle([(x0, bar_y), (x1, bar_y + 8)], radius=4, fill=(*pal["panel"], 255))
        fill_w = max(8, int(w * min(1.0, ax["value"] / cap)))
        draw.rounded_rectangle([(x0, bar_y), (x0 + fill_w, bar_y + 8)], radius=4, fill=(*pal["primary"], 255))
        cy += row_h


def _draw_radar_kpi_grid(
    *,
    draw: ImageDraw.ImageDraw,
    axes: list[dict[str, Any]],
    cap: float,
    final_score: float,
    series_label: str,
    benchmark_label: str,
    box: tuple[int, int, int, int],
    pal: dict[str, Any],
    f_axis: Any,
    f_small: Any,
) -> None:
    x0, y0, x1, y1 = box
    # Legend strip at top of grid
    draw.rounded_rectangle([(x0, y0 + 4), (x0 + 14, y0 + 18)], radius=3, fill=(*pal["primary"], 255))
    draw.text((x0 + 22, y0), f"{series_label}（均分 {final_score:.1f}）", font=f_small, fill=(*pal["ink"], 255))
    bw = measure_text_width(draw, benchmark_label, f_small)
    draw.rounded_rectangle([(x1 - bw - 22, y0 + 4), (x1 - bw - 8, y0 + 18)], radius=3, fill=(*pal["secondary"], 255))
    draw.text((x1 - bw, y0), benchmark_label, font=f_small, fill=(*pal["muted"], 255))

    grid_top = y0 + 34
    cols = 3 if len(axes) >= 5 else 2
    rows_cnt = math.ceil(len(axes) / cols)
    gap = 14
    cell_w = int(((x1 - x0) - gap * (cols - 1)) / cols)
    cell_h = int(((y1 - grid_top) - gap * max(0, rows_cnt - 1)) / max(1, rows_cnt))

    for idx, ax in enumerate(axes):
        r = idx // cols
        c = idx % cols
        cx = x0 + c * (cell_w + gap)
        cy = grid_top + r * (cell_h + gap)
        draw.rounded_rectangle(
            [(cx, cy), (cx + cell_w, cy + cell_h)],
            radius=12,
            fill=(*pal["panel"], 255),
            outline=(*pal["border"], 255),
            width=1,
        )
        lbl = wrap_cjk_text(draw, ax["label"], f_small, cell_w - 28, max_lines=1)
        draw.text((cx + 14, cy + 12), lbl[0] if lbl else ax["label"], font=f_small, fill=(*pal["muted"], 255))
        score_txt = f"{ax['value']:.0f} / {int(cap)}"
        draw.text((cx + 14, cy + 40), score_txt, font=f_axis, fill=(*pal["ink"], 255))
        bar_y = cy + cell_h - 18
        bar_w = cell_w - 28
        draw.rounded_rectangle([(cx + 14, bar_y), (cx + 14 + bar_w, bar_y + 7)], radius=3, fill=(*pal["surface"], 255))
        fw = max(6, int(bar_w * min(1.0, ax["value"] / cap)))
        draw.rounded_rectangle([(cx + 14, bar_y), (cx + 14 + fw, bar_y + 7)], radius=3, fill=(*pal["primary"], 255))
