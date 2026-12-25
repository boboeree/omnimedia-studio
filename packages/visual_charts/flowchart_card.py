"""3-to-5 Step Horizontal & Vertical SOP Process Flowchart Card Generator.

Renders clean editorial SOP diagrams with numbered step badges, directional connectors,
deliverable pills, and strict CJK pixel-width text wrapping (zero overflow or mid-word breaks).
"""

from __future__ import annotations

import re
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


def _default_sop_steps() -> list[dict[str, str]]:
    return [
        {
            "step_no": "01",
            "title": "多视角深研取证",
            "detail": "汇总热榜、AI 情报库与网页正文，三专家交叉追问过滤噪音。",
            "tag": "产出：纵横研究档案",
        },
        {
            "step_no": "02",
            "title": "骨架重组与去套话",
            "detail": "以一手数据与成本账本替换空洞形容词，执行四层活人感质检。",
            "tag": "产出：1500+ 字深度稿",
        },
        {
            "step_no": "03",
            "title": "视觉图表与卡片切片",
            "detail": "自动生成数据对比图、金句海报与 3:4 小红书多图卡片组。",
            "tag": "产出：高清信息图组",
        },
        {
            "step_no": "04",
            "title": "多轨成片与五端交付",
            "detail": "合成配音字幕视频或双人播客，一键导出剪映草稿与五端合规包。",
            "tag": "产出：MP4 + 剪映/五端 ZIP",
        },
    ]


def _normalize_sop_steps(steps: list[Any] | None) -> list[dict[str, str]]:
    raw = steps if (isinstance(steps, list) and len(steps) > 0) else _default_sop_steps()
    normalized: list[dict[str, str]] = []

    for idx, item in enumerate(raw[:5], start=1):
        num = f"{idx:02d}"
        if isinstance(item, str):
            cleaned = re.sub(r"^(?:步骤\s*\d+|Step\s*\d+|\d+[.、:：)])\s*", "", item.strip(), flags=re.IGNORECASE)
            if "：" in cleaned or ":" in cleaned:
                sep = "：" if "：" in cleaned else ":"
                head, body = cleaned.split(sep, 1)
            else:
                head, body = cleaned[:14], cleaned
            normalized.append({
                "step_no": num,
                "title": head.strip() or f"关键动作 {num}",
                "detail": body.strip() or head.strip(),
                "tag": f"节点 {num}",
            })
        elif isinstance(item, dict):
            title = str(
                item.get("title")
                or item.get("heading")
                or item.get("name")
                or item.get("action")
                or f"关键步骤 {num}"
            ).strip()
            detail = str(
                item.get("detail")
                or item.get("description")
                or item.get("body")
                or item.get("summary")
                or title
            ).strip()
            tag = str(
                item.get("tag")
                or item.get("deliverable")
                or item.get("metric")
                or item.get("duration")
                or f"STEP {num}"
            ).strip()
            normalized.append({
                "step_no": num,
                "title": title,
                "detail": detail,
                "tag": tag,
            })

    while len(normalized) < 3:
        fallback = _default_sop_steps()[len(normalized)]
        idx = len(normalized) + 1
        normalized.append({**fallback, "step_no": f"{idx:02d}"})

    return normalized[:5]


def generate_sop_flowchart(
    title: str = "证据驱动多端内容生产标准 SOP",
    steps: list[dict[str, Any]] | list[str] | None = None,
    *,
    subtitle: str = "",
    orientation: str = "auto",
    aspect: str = "16:9",
    width: int | None = None,
    height: int | None = None,
    footnote: str = "执行原则：每一步交付明确可核验产物，杜绝跳步灌水",
    theme_id: str = "vermilion_editorial",
    brand: str = "声浪工坊 · WORKFLOW SOP",
    filename: str = "",
) -> dict[str, Any]:
    """Render a 3-to-5 step horizontal or vertical SOP process diagram card PNG."""
    W, H, aspect_label = resolve_chart_dimensions(aspect=aspect, width=width, height=height)
    pal = get_chart_palette(theme_id)
    nodes = _normalize_sop_steps(steps)
    n_steps = len(nodes)

    mode = (orientation or "auto").strip().lower()
    if mode not in ("horizontal", "vertical"):
        mode = "horizontal" if W >= H else "vertical"

    clean_title = (title or "核心执行流程 SOP").strip()
    clean_sub = (
        subtitle.strip()
        if subtitle
        else f"共 {n_steps} 个标准化执行节点 · 从输入取证到终态合规交付"
    )

    img = Image.new("RGB", (W, H), pal["canvas"])
    draw = ImageDraw.Draw(img)

    pad = 28 if W >= 1100 else 32
    cx0, cy0, cx1, cy1 = pad, pad, W - pad, H - pad
    draw.rounded_rectangle(
        [(cx0, cy0), (cx1, cy1)],
        radius=20,
        fill=pal["surface"],
        outline=pal["border"],
        width=2,
    )
    draw.rounded_rectangle(
        [(cx0 + 36, cy0), (cx0 + 196, cy0 + 6)],
        radius=3,
        fill=pal["primary"],
    )

    is_tall = H > W
    f_badge = load_cjk_font(18 if not is_tall else 20)
    f_title = load_cjk_font(34 if not is_tall else 40)
    f_sub = load_cjk_font(20 if not is_tall else 22)
    f_small = load_cjk_font(17 if not is_tall else 19)

    ix0, ix1 = cx0 + 40, cx1 - 40
    inner_w = ix1 - ix0

    y = cy0 + 28
    draw.text((ix0, y), brand, font=f_badge, fill=pal["primary"])

    step_pill = f"{n_steps} STEPS PIPELINE"
    pw = int(measure_text_width(draw, step_pill, f_small)) + 26
    draw.rounded_rectangle([(ix1 - pw, y - 3), (ix1, y + 29)], radius=15, fill=pal["panel"], outline=pal["border"], width=1)
    draw.text((ix1 - pw + 13, y + 2), step_pill, font=f_small, fill=pal["muted"])

    y += 34
    for ln in wrap_cjk_text(draw, clean_title, f_title, inner_w, max_lines=2):
        draw.text((ix0, y), ln, font=f_title, fill=pal["ink"])
        y += 44 if not is_tall else 52

    for ln in wrap_cjk_text(draw, clean_sub, f_sub, inner_w, max_lines=1):
        draw.text((ix0, y + 2), ln, font=f_sub, fill=pal["muted"])
        y += 30

    y += 12
    draw.line([(ix0, y), (ix1, y)], fill=pal["border"], width=2)

    flow_top = y + 24
    flow_bottom = cy1 - 66

    if mode == "horizontal":
        _draw_horizontal_flowchart(
            draw=draw,
            nodes=nodes,
            box=(ix0, flow_top, ix1, flow_bottom),
            pal=pal,
        )
    else:
        _draw_vertical_flowchart(
            draw=draw,
            nodes=nodes,
            box=(ix0, flow_top, ix1, flow_bottom),
            pal=pal,
        )

    # Footer
    fy = cy1 - 46
    draw.line([(ix0, fy - 10), (ix1, fy - 10)], fill=pal["border"], width=1)
    foot = wrap_cjk_text(draw, footnote, f_small, inner_w - 170, max_lines=1)
    if foot:
        draw.text((ix0, fy), foot[0], font=f_small, fill=pal["muted"])
    stamp = "OMNIMEDIA VISUALS"
    sw = measure_text_width(draw, stamp, f_small)
    draw.text((ix1 - sw, fy), stamp, font=f_small, fill=pal["muted"])

    out_path = _build_chart_path("sop", clean_title, filename=filename)
    created = utc_now()
    res = save_chart_png(
        img,
        out_path,
        meta={
            "chart_type": "sop_flowchart",
            "title": clean_title,
            "subtitle": clean_sub,
            "orientation": mode,
            "aspect_ratio": aspect_label,
            "theme": pal["id"],
            "created_at": created,
        },
    )
    res["orientation"] = mode
    res["step_count"] = n_steps
    res["steps"] = nodes
    return res


def _draw_arrow_right(draw: ImageDraw.ImageDraw, x_start: int, x_end: int, y_mid: int, color: tuple[int, int, int]) -> None:
    draw.line([(x_start, y_mid), (x_end - 8, y_mid)], fill=color, width=3)
    draw.polygon(
        [(x_end, y_mid), (x_end - 11, y_mid - 7), (x_end - 11, y_mid + 7)],
        fill=color,
    )


def _draw_arrow_down(draw: ImageDraw.ImageDraw, x_mid: int, y_start: int, y_end: int, color: tuple[int, int, int]) -> None:
    draw.line([(x_mid, y_start), (x_mid, y_end - 8)], fill=color, width=3)
    draw.polygon(
        [(x_mid, y_end), (x_mid - 7, y_end - 11), (x_mid + 7, y_end - 11)],
        fill=color,
    )


def _draw_horizontal_flowchart(
    *,
    draw: ImageDraw.ImageDraw,
    nodes: list[dict[str, str]],
    box: tuple[int, int, int, int],
    pal: dict[str, Any],
) -> None:
    x0, y0, x1, y1 = box
    n = len(nodes)
    conn_gap = 28 if n <= 4 else 22
    card_w = int(((x1 - x0) - conn_gap * (n - 1)) / n)
    rail_y = y0 + 26
    card_top = y0 + 68
    card_bottom = y1 - 8
    card_h = max(180, card_bottom - card_top)

    f_num = load_cjk_font(20)
    f_h = load_cjk_font(23 if n <= 4 else 20)
    f_body = load_cjk_font(18 if n <= 4 else 16)
    f_tag = load_cjk_font(16 if n <= 4 else 15)

    # Top progress rail line behind numbered circles
    first_cx = x0 + card_w // 2
    last_cx = x0 + (n - 1) * (card_w + conn_gap) + card_w // 2
    draw.line([(first_cx, rail_y), (last_cx, rail_y)], fill=pal["border"], width=3)

    for idx, node in enumerate(nodes):
        nx0 = x0 + idx * (card_w + conn_gap)
        nx1 = nx0 + card_w
        ncx = (nx0 + nx1) // 2

        is_terminal = idx == n - 1
        accent = pal["emerald"] if is_terminal else pal["primary"]
        accent_soft = pal["emerald_soft"] if is_terminal else pal["primary_soft"]

        # Numbered circle on top rail
        r_circle = 22
        draw.ellipse(
            [(ncx - r_circle, rail_y - r_circle), (ncx + r_circle, rail_y + r_circle)],
            fill=accent,
            outline=pal["surface"],
            width=3,
        )
        nw = measure_text_width(draw, node["step_no"], f_num)
        draw.text((ncx - nw / 2, rail_y - 12), node["step_no"], font=f_num, fill=(255, 255, 255))

        # Vertical stem from rail circle into card
        draw.line([(ncx, rail_y + r_circle), (ncx, card_top)], fill=accent, width=2)

        # Node card container
        draw.rounded_rectangle(
            [(nx0, card_top), (nx1, card_bottom)],
            radius=16,
            fill=pal["panel"],
            outline=pal["border"],
            width=2,
        )
        draw.rounded_rectangle(
            [(nx0, card_top), (nx1, card_top + 7)],
            radius=4,
            fill=accent,
        )

        pad_in = 18 if n <= 4 else 14
        text_w = max(80, card_w - pad_in * 2)
        ty = card_top + 22

        # Title (strictly wrapped up to 2 lines)
        t_lines = wrap_cjk_text(draw, node["title"], f_h, text_w, max_lines=2)
        for ln in t_lines:
            draw.text((nx0 + pad_in, ty), ln, font=f_h, fill=pal["ink"])
            ty += 31 if n <= 4 else 27

        ty += 8
        draw.line([(nx0 + pad_in, ty), (nx1 - pad_in, ty)], fill=pal["border"], width=1)
        ty += 12

        # Body detail (strictly wrapped within remaining height above bottom tag pill)
        tag_zone_top = card_bottom - 52
        line_h = 26 if n <= 4 else 23
        max_body_lines = max(2, int((tag_zone_top - ty - 8) // line_h))
        b_lines = wrap_cjk_text(draw, node["detail"], f_body, text_w, max_lines=max_body_lines)
        for ln in b_lines:
            draw.text((nx0 + pad_in, ty), ln, font=f_body, fill=pal["muted"])
            ty += line_h

        # Deliverable / tag pill pinned cleanly at bottom of node card
        tag_lines = wrap_cjk_text(draw, node["tag"], f_tag, text_w - 20, max_lines=1)
        tag_txt = tag_lines[0] if tag_lines else node["step_no"]
        draw.rounded_rectangle(
            [(nx0 + pad_in, card_bottom - 44), (nx1 - pad_in, card_bottom - 14)],
            radius=10,
            fill=accent_soft,
        )
        tw = measure_text_width(draw, tag_txt, f_tag)
        draw.text((nx0 + (card_w - tw) / 2, card_bottom - 39), tag_txt, font=f_tag, fill=accent)

        # Connector arrow to next card
        if idx < n - 1:
            arrow_y = card_top + card_h // 2
            _draw_arrow_right(draw, nx1 + 3, nx1 + conn_gap - 3, arrow_y, pal["primary"])


def _draw_vertical_flowchart(
    *,
    draw: ImageDraw.ImageDraw,
    nodes: list[dict[str, str]],
    box: tuple[int, int, int, int],
    pal: dict[str, Any],
) -> None:
    x0, y0, x1, y1 = box
    n = len(nodes)
    conn_gap = 28 if n <= 4 else 22
    avail_h = max(320, y1 - y0)
    card_h = int((avail_h - conn_gap * (n - 1)) / n)

    spine_x = x0 + 38
    card_x0 = x0 + 94
    card_x1 = x1
    card_w = card_x1 - card_x0

    f_num = load_cjk_font(22)
    f_h = load_cjk_font(28 if card_h >= 175 else 24)
    f_body = load_cjk_font(21 if card_h >= 175 else 19)
    f_tag = load_cjk_font(18)

    for idx, node in enumerate(nodes):
        cy0 = y0 + idx * (card_h + conn_gap)
        cy1 = cy0 + card_h
        cmid = (cy0 + cy1) // 2

        is_terminal = idx == n - 1
        accent = pal["emerald"] if is_terminal else pal["primary"]
        accent_soft = pal["emerald_soft"] if is_terminal else pal["primary_soft"]

        # Numbered badge on left spine
        r_badge = 28
        draw.ellipse(
            [(spine_x - r_badge, cmid - r_badge), (spine_x + r_badge, cmid + r_badge)],
            fill=accent,
        )
        nw = measure_text_width(draw, node["step_no"], f_num)
        draw.text((spine_x - nw / 2, cmid - 13), node["step_no"], font=f_num, fill=(255, 255, 255))

        # Horizontal bridge from badge to card
        draw.line([(spine_x + r_badge, cmid), (card_x0, cmid)], fill=accent, width=3)

        # Connector arrow down to next step badge
        if idx < n - 1:
            next_mid = cy1 + conn_gap + card_h // 2
            _draw_arrow_down(draw, spine_x, cmid + r_badge + 4, next_mid - r_badge - 4, pal["primary"])

        # Step card
        draw.rounded_rectangle(
            [(card_x0, cy0), (card_x1, cy1)],
            radius=16,
            fill=pal["panel"],
            outline=pal["border"],
            width=2,
        )
        draw.rounded_rectangle(
            [(card_x0, cy0 + 18), (card_x0 + 7, cy1 - 18)],
            radius=3,
            fill=accent,
        )

        pad_x = 28
        ty = cy0 + 20

        # Deliverable pill top-right inside card
        tag_lines = wrap_cjk_text(draw, node["tag"], f_tag, min(280, int(card_w * 0.42)), max_lines=1)
        tag_txt = tag_lines[0] if tag_lines else f"STEP {node['step_no']}"
        pill_w = int(measure_text_width(draw, tag_txt, f_tag)) + 28
        draw.rounded_rectangle(
            [(card_x1 - pad_x - pill_w, ty - 2), (card_x1 - pad_x, ty + 32)],
            radius=15,
            fill=accent_soft,
        )
        draw.text((card_x1 - pad_x - pill_w + 14, ty + 3), tag_txt, font=f_tag, fill=accent)

        # Step title
        title_max_w = max(140, card_w - pad_x * 2 - pill_w - 16)
        t_lines = wrap_cjk_text(draw, node["title"], f_h, title_max_w, max_lines=1)
        if t_lines:
            draw.text((card_x0 + pad_x, ty), t_lines[0], font=f_h, fill=pal["ink"])

        ty += 44 if card_h >= 175 else 38
        line_h = 30 if card_h >= 175 else 26
        max_lines = max(1, int((cy1 - 16 - ty) // line_h))
        b_lines = wrap_cjk_text(draw, node["detail"], f_body, card_w - pad_x * 2, max_lines=max_lines)
        for ln in b_lines:
            draw.text((card_x0 + pad_x, ty), ln, font=f_body, fill=pal["muted"])
            ty += line_h
