"""Multi-platform native rewriter: converts a core article into tailored drafts for
zhihu, xiaohongshu, toutiao, and weibo.
"""

from __future__ import annotations

import re
from typing import Any

from packages.core.llm_router import call_llm


PLATFORMS = ("zhihu", "xiaohongshu", "toutiao", "weibo")


def _extract_points(markdown_content: str) -> tuple[list[str], list[str]]:
    headings = [
        re.sub(r"^#{2,3}\s+", "", ln).strip()
        for ln in (markdown_content or "").split("\n")
        if re.match(r"^#{2,3}\s+", ln.strip())
    ]
    plain_paras = [
        re.sub(r"[*_~`>#]+", "", p).strip()
        for p in re.split(r"\n\s*\n", markdown_content or "")
        if len(p.strip()) >= 28 and not p.strip().startswith("#") and not p.strip().startswith("|")
    ]
    return headings, plain_paras


def _heuristic_rewrite(title: str, markdown_content: str, platform: str) -> dict[str, Any]:
    headings, paras = _extract_points(markdown_content)
    clean_title = (title or "行业关键判断").strip()
    lead = paras[0][:140] if paras else clean_title
    mid_points = [p[:110] for p in paras[1:4]]
    h_list = headings[:4] if headings else ["现象拆解", "底层变量", "实操建议"]

    if platform == "zhihu":
        zh_title = f"如何评价「{clean_title}」？背后真正改变格局的是什么？"
        sections = [f"**先说结论：** {lead}\n"]
        for i, h in enumerate(h_list, start=1):
            detail = mid_points[i - 1] if i - 1 < len(mid_points) else "这里的关键不在于追概念，而在于验证单位成本与真实留存。"
            sections.append(f"### {i}. {h}\n\n{detail}\n")
        sections.append(
            "---\n\n**如果你正在推进相关落地，建议先做三件事：**\n"
            "1. 选一个可衡量的单点场景跑通闭环；\n"
            "2. 把核心成本、耗时与命中率写成对比表；\n"
            "3. 复盘哪些环节真正靠工具放大，哪些必须保留人的判断。\n\n"
            "以上，欢迎评论区补充你的实战样本。"
        )
        return {
            "platform": "zhihu",
            "label": "知乎深度问答",
            "title": zh_title,
            "content": "\n".join(sections),
            "tags": ["深度观察", "行业分析", "AI实战", "方法论"],
        }

    if platform == "xiaohongshu":
        # Strictly <= 20 chars for XHS title compliance
        short_title = re.sub(r"[，。！？：；“”\"'（）()【】\[\]]", "", clean_title)[:18]
        if len(short_title) < 6:
            short_title = f"干货拆解｜{short_title}"[:20]
        bullets = "\n".join(f"▪ {h}" for h in h_list[:4])
        content = (
            f"熬夜拆完这篇干货，先把结论放前面👇\n\n"
            f"{lead[:110]}\n\n"
            f"【本期 4 张卡重点】\n{bullets}\n\n"
            f"实操踩坑提醒：\n"
            f"1️⃣ 先跑小闭环，别一上来铺大摊子\n"
            f"2️⃣ 留存数据和单位成本比热闹更重要\n"
            f"3️⃣ 把结构化模板沉淀下来，下次直接复用\n\n"
            f"觉得有用可以先码住⭐，评论区扣「模板」交流你的做法～\n\n"
            f"#干货分享 #认知升级 #效率工具 #行业拆解 #AI应用"
        )
        return {
            "platform": "xiaohongshu",
            "label": "小红书图文笔记",
            "title": short_title,
            "content": content,
            "tags": ["干货分享", "认知升级", "效率工具", "行业拆解", "AI应用"],
        }

    if platform == "toutiao":
        tt_title = f"{clean_title}：很多人忽略了这 3 个关键变化"[:30]
        body_lines = [
            f"最近不少人都在讨论「{clean_title}」，但真正看懂门道的其实不多。",
            "",
            lead,
            "",
        ]
        for idx, h in enumerate(h_list[:3], start=1):
            detail = mid_points[idx - 1] if idx - 1 < len(mid_points) else "谁先把流程做稳、把成本打下来，谁就先拿到第一波红利。"
            body_lines.append(f"第 {idx} 点：{h}。{detail}")
            body_lines.append("")
        body_lines.append("说到底，热点会过去，但能沉淀下来的工作流和数据闭环不会。你怎么看这次变化？欢迎在评论区聊聊。")
        return {
            "platform": "toutiao",
            "label": "今日头条资讯体",
            "title": tt_title,
            "content": "\n".join(body_lines),
            "tags": ["科技观察", "热点解读", "商业趋势"],
        }

    # weibo
    wb_points = " / ".join(h_list[:3])
    wb_content = (
        f"#{clean_title[:16]}# 刚把这件事从头到尾拆了一遍，结论很反直觉：\n\n"
        f"{lead[:95]}\n\n"
        f"核心就三点：{wb_points}。\n"
        f"与其焦虑概念，不如今天就把最小验证闭环跑起来。完整长文和 3:4 卡片已整理好，你怎么看？"
    )
    return {
        "platform": "weibo",
        "label": "微博短观点",
        "title": clean_title[:24],
        "content": wb_content,
        "tags": [clean_title[:10], "行业观察", "AI实战"],
    }


def rewrite_for_platforms(
    title: str,
    markdown_content: str,
    platforms: list[str] | None = None,
    use_llm: bool = True,
) -> dict[str, dict[str, Any]]:
    """Rewrite a core Markdown article into tailored native drafts for target platforms."""
    chosen = [p.strip().lower() for p in (platforms or list(PLATFORMS)) if p.strip().lower() in PLATFORMS]
    if not chosen:
        chosen = list(PLATFORMS)

    results: dict[str, dict[str, Any]] = {}
    llm_map: dict[str, Any] | None = None

    if use_llm and markdown_content.strip():
        prompt = (
            f"请把下面这篇文章改写为 {', '.join(chosen)} 等平台的原生风格草稿。\n"
            "严格返回 JSON 对象，key 为平台英文名，value 包含 title, content, tags(数组)。\n"
            "要求：\n"
            "- zhihu: 客观理性问答体，先说结论再分点论证\n"
            "- xiaohongshu: title 严格 <= 20 字，口语化短句 + 分点清单 + 5 个 #标签\n"
            "- toutiao: title <= 30 字，直白新闻解读 + 结尾互动问题\n"
            "- weibo: 180 字内锋利短观点 + 话题 #...#\n\n"
            f"原标题：{title}\n正文摘要：\n{markdown_content[:3200]}"
        )
        res = call_llm(
            prompt=prompt,
            system_prompt="你是资深新媒体主编，擅长一鱼多吃改写，严格输出合法 JSON。",
            json_mode=True,
            max_tokens=2000,
        )
        if isinstance(res, dict):
            llm_map = res

    labels = {
        "zhihu": "知乎深度问答",
        "xiaohongshu": "小红书图文笔记",
        "toutiao": "今日头条资讯体",
        "weibo": "微博短观点",
    }
    for plat in chosen:
        base = _heuristic_rewrite(title, markdown_content, plat)
        if llm_map and isinstance(llm_map.get(plat), dict):
            entry = llm_map[plat]
            cand_title = str(entry.get("title") or "").strip()
            cand_content = str(entry.get("content") or "").strip()
            if cand_content:
                if plat == "xiaohongshu" and len(cand_title) > 20:
                    cand_title = cand_title[:20]
                results[plat] = {
                    "platform": plat,
                    "label": labels[plat],
                    "title": cand_title or base["title"],
                    "content": cand_content,
                    "tags": list(entry.get("tags") or base["tags"]),
                    "mode": "llm",
                }
                continue
        base["mode"] = "heuristic"
        results[plat] = base
    return results
