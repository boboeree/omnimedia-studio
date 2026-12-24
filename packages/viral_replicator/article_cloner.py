"""「借骨换肉」 Article Cloner — clones a benchmark article's structural skeleton with fresh
dossier evidence + hv-analysis angle, saving a new articles draft row.
"""

from __future__ import annotations

import json
import re
from typing import Any

from packages.core.database import get_conn, row_to_dict, utc_now
from packages.core.llm_router import call_llm
from packages.editorial_studio.hkr_evaluator import evaluate_article_hkr
from packages.editorial_studio.wechat_renderer import render_wechat_article
from packages.viral_replicator.originality_auditor import audit_originality


def _compose_heuristic_clone(
    topic: str,
    skeleton: dict[str, Any],
    dossier: dict[str, Any],
) -> tuple[str, str, str]:
    arc = list(skeleton.get("h2_arc") or ["核心冲突与当下信号", "纵轴演进复盘", "横轴路线对比", "落地行动清单"])
    if len(arc) < 3:
        arc = [*arc, "纵横对照观察", "可复用执行清单"][:4]
    hook_type = str(skeleton.get("opening_hook_type") or "硬数据对比冲击")
    cta_type = str(skeleton.get("cta_type") or "评论区互动提问")

    hv = dossier.get("hv") or {}
    vertical = hv.get("vertical_timeline") or []
    horizontal = hv.get("horizontal_benchmarks") or []
    evidence = dossier.get("evidence_items") or []
    angle = str(dossier.get("core_angle") or f"从单位成本、落地速度与证据密度三个刻度重新审视「{topic}」")

    title = f"拆完 {len(evidence) or 6} 份一线样本，我重新理解了「{topic}」"
    subtitle = f"骨架参考：{skeleton.get('headline_formula') or '纵横拆解型'} · 观点原创重构"

    ev_lines: list[str] = []
    for e in evidence[:5]:
        ev_title = str(e.get("title") or "").strip()
        ev_fact = str(e.get("fact") or "").strip()
        ev_url = str(e.get("url") or "").strip()
        if ev_url.startswith("http"):
            ev_lines.append(f"- [{ev_title}]({ev_url})：{ev_fact}")
        else:
            ev_lines.append(f"- **{ev_title}**：{ev_fact}")
    if not ev_lines:
        ev_lines = [
            f"- **效率阈值突破**：围绕「{topic}」，过去需要整天人工汇总的素材与排期，现在已经被压缩进小时级协同流。",
            "- **质量分化加剧**：纯模板套壳内容的停留时长持续走低，而带有真实数据对比和来源核验的稿件留存高出 2–3 倍。",
            "- **分发杠杆外溢**：一次结构化研究拆解，可同时衍生公众号长文、3:4 卡片笔记与多尺寸短视频脚本。",
        ]

    vt_rows = vertical[:4] or [
        {"stage": "早期", "milestone": "单点工具尝试", "impact": "局部提效，但环节之间严重割裂。"},
        {"stage": "中期", "milestone": "开源生态拼装", "impact": "能力可获取性大幅提高，但同质化内容激增。"},
        {"stage": "当下", "milestone": "闭环工作流竞争", "impact": "胜负手回到独家证据密度、审核把关与多端复用率。"},
    ]
    hz_rows = horizontal[:4] or [
        {"subject": "传统人工重作", "advantage": "表达细腻", "gap": "周期慢、边际成本高"},
        {"subject": "无脑模板批产", "advantage": "起量极快", "gap": "AI味重、缺乏独家事实"},
        {"subject": "证据驱动协同流", "advantage": "速度与质感兼得", "gap": "需要持续沉淀自有档案库"},
    ]
    table_lines = [
        "| 路线类型 | 核心优势 | 明显短板 |",
        "| :--- | :--- | :--- |",
        *[
            f"| {r.get('subject', '-')} | {r.get('advantage', '-')} | {r.get('gap', '-')} |"
            for r in hz_rows
        ],
    ]

    v_text = "\n\n".join(
        f"**{v.get('stage', '阶段')}｜{v.get('milestone', '')}**\n\n{v.get('impact', '')}"
        for v in vt_rows
    )

    sec_titles = [
        f"为什么「{topic}」现在必须换一种算法",
        "纵轴复盘：从零散尝试到闭环拐点",
        "横轴对照：三条主流路线的真实账本",
        "立刻能抄走的 3 步落地清单",
    ]
    # Keep arc count aligned to benchmark skeleton
    mapped_titles = [sec_titles[i] if i < len(sec_titles) else f"{arc[i]}（新视角）" for i in range(min(5, len(arc)))]
    while len(mapped_titles) < 4:
        mapped_titles.append(sec_titles[len(mapped_titles)])

    body_sections = [
        f"先抛一个有点扎心的问题：同样在追「{topic}」，为什么有人越做越轻松，有人每天忙到凌晨却依然拿不到复利？\n\n"
        f"这次我们没有拍脑袋下判断，而是把最新情报、热榜信号和结构拆解放在同一张工作台里做了一次交叉核验。{angle}",
        f"## {mapped_titles[0]}\n\n"
        f"如果用「{hook_type}」的视角把噪音剥掉，你会发现大家争论的往往是表层工具，真正决定回报率的是底层结构。\n\n"
        f"> 核心判断：{hv.get('intersection_insight') or '谁先把证据沉淀、骨架复用与合规审核串成流水线，谁就拥有最低的试错成本。'}\n\n"
        "下面是本次研究档案里直接支撑这一判断的关键样本：\n\n"
        + "\n".join(ev_lines),
        f"## {mapped_titles[1]}\n\n"
        "把时间轴拉长，「这一轮变化」其实早有伏笔，并不是昨天突然冒出来的奇迹：\n\n"
        f"{v_text}",
        f"## {mapped_titles[2]}\n\n"
        "光看时间线还不够，横过来和今天市场上的三种常见做法摆在一起，差距会更刺眼：\n\n"
        + "\n".join(table_lines)
        + "\n\n看清这张账本后，下一步选择就非常干脆了。",
        f"## {mapped_titles[3]}\n\n"
        "与其收藏十篇泛泛而谈的方法论，不如今天就把这 3 件事跑起来：\n\n"
        f"1. **建一个专属主题档案库**：把「{topic}」相关的新闻、数据、反例和热榜情绪统一归档，禁止零证据开写。\n"
        "2. **借骨不借皮**：只复用验证过的标题公式、开篇钩子和 H2 推进节奏，案例、数据和结论全部换成最新实证。\n"
        "3. **一鱼多吃闭环分发**：长文定稿后同步做 HKR 质检、外链文末角标排版、`3:4` 图文切片与多尺寸视频脚本。\n\n"
        "---\n\n"
        f"如果这篇文章帮你省掉了一次盲目踩坑，欢迎点亮「在看」或收藏备用。{cta_type}：你在推进「{topic}」时，最耗时间的环节是找选题、写正文，还是多端适配？评论区聊聊，我们一起拆解。",
    ]

    return title, subtitle, "\n\n".join(body_sections)


def clone_article_from_disassembly(
    disassembly_id: int,
    dossier_id: int = 0,
    topic: str = "",
    theme_id: str = "vermilion_editorial",
    link_footnotes_enabled: bool = True,
    use_llm: bool = True,
) -> dict[str, Any]:
    """Clone an article disassembly's skeleton with fresh dossier facts and save to articles."""
    with get_conn() as conn:
        d_row = conn.execute("SELECT * FROM viral_disassemblies WHERE id = ?", (int(disassembly_id),)).fetchone()
        if not d_row:
            raise ValueError(f"viral_disassemblies #{disassembly_id} not found")
        disasm = row_to_dict(d_row)

        dossier: dict[str, Any] = {}
        if dossier_id:
            dos_row = conn.execute("SELECT * FROM topic_dossiers WHERE id = ?", (int(dossier_id),)).fetchone()
            if dos_row:
                dossier = row_to_dict(dos_row)

    skeleton = disasm.get("skeleton") or {}
    final_topic = (topic or str(dossier.get("topic") or "") or str(disasm.get("title") or "AI 内容工作流")).strip()
    title, subtitle, markdown_content = _compose_heuristic_clone(final_topic, skeleton, dossier)

    if use_llm:
        ev_text = "\n".join(
            f"- {e.get('title', '')}: {str(e.get('fact', ''))[:120]} ({e.get('url', '')})"
            for e in (dossier.get("evidence_items") or [])[:8]
        )
        prompt = (
            "你正在执行「借骨换肉」深度专栏改写：保留参考文章的标题公式、开篇钩子类型、H2 推进骨架与段落节奏，"
            "但彻底换用新主题与研究档案库里的事实证据，融入 hv-analysis 纵横交汇视角。\n"
            "要求：正文 >= 1500 字，包含 Markdown 表格、引用块、分步清单，杜绝 AI 套话与编造数据。\n"
            f"新主题：{final_topic}\n"
            f"参考骨架：{json.dumps(skeleton, ensure_ascii=False)}\n"
            f"纵横研究角度：{dossier.get('core_angle', '')}\n"
            f"可用证据：\n{ev_text or '结合客观行业常识进行稳健推理，不编造虚假第一人称实测'}\n\n"
            "返回 JSON：{title, subtitle, markdown_content}"
        )
        llm_res = call_llm(
            prompt=prompt,
            system_prompt="你是资深科技与商业专栏主笔，严格输出合法 JSON。",
            json_mode=True,
            max_tokens=2600,
        )
        if isinstance(llm_res, dict) and len(str(llm_res.get("markdown_content") or "")) >= 400:
            title = str(llm_res.get("title") or title)
            subtitle = str(llm_res.get("subtitle") or subtitle)
            markdown_content = str(llm_res["markdown_content"])

    rendered = render_wechat_article(
        markdown_content=markdown_content,
        title=title,
        subtitle=subtitle,
        theme_id=theme_id,
        link_footnotes_enabled=link_footnotes_enabled,
    )
    hkr = evaluate_article_hkr(markdown_content, title=title)
    orig = audit_originality(candidate_text=markdown_content, source_text=str(disasm.get("notes") or disasm.get("title") or ""))
    word_count = len(re.findall(r"[\u4e00-\u9fffA-Za-z0-9]", markdown_content))

    now = utc_now()
    with get_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO articles (
                title, subtitle, topic, dossier_id, disassembly_id,
                markdown_content, wechat_html, theme, link_footnotes_enabled,
                hkr_score_json, originality_json, word_count, status,
                created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                title,
                subtitle,
                final_topic,
                int(dossier_id or 0),
                int(disassembly_id),
                markdown_content,
                rendered["html"],
                theme_id,
                1 if link_footnotes_enabled else 0,
                json.dumps(hkr, ensure_ascii=False),
                json.dumps(orig, ensure_ascii=False),
                word_count,
                "draft",
                now,
                now,
            ),
        )
        article_id = int(cur.lastrowid)

    return {
        "id": article_id,
        "title": title,
        "subtitle": subtitle,
        "topic": final_topic,
        "dossier_id": int(dossier_id or 0),
        "disassembly_id": int(disassembly_id),
        "markdown_content": markdown_content,
        "wechat_html": rendered["html"],
        "theme": theme_id,
        "link_footnotes_enabled": link_footnotes_enabled,
        "footnotes": rendered["footnotes"],
        "hkr_score": hkr,
        "originality": orig,
        "word_count": word_count,
        "status": "draft",
        "created_at": now,
    }
