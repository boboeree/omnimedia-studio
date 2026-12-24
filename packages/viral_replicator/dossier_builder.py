"""Topic dossier builder — aggregates ai_items, omni_trends, scraped_articles, and
viral_disassemblies into a structured topic_dossiers record with hv-analysis (vertical + horizontal).
"""

from __future__ import annotations

import json
import re
from typing import Any

from packages.core.database import get_conn, row_to_dict, rows_to_dicts, utc_now
from packages.core.llm_router import call_llm


def _expand_keywords(topic: str, extra_keywords: list[str] | None = None) -> list[str]:
    terms: list[str] = []
    if topic.strip():
        terms.append(topic.strip())
    for tok in re.split(r"[\s,，、/｜|]+", topic or ""):
        t = tok.strip()
        if len(t) >= 2 and t not in terms:
            terms.append(t)
    for kw in extra_keywords or []:
        k = str(kw).strip()
        if k and k not in terms:
            terms.append(k)
    return terms[:8] or [topic.strip() or "AI"]


def _query_matching(conn: Any, table: str, cols: list[str], keywords: list[str], limit: int = 8) -> list[dict[str, Any]]:
    if not keywords:
        rows = conn.execute(f"SELECT * FROM {table} ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
        return rows_to_dicts(rows)
    clauses: list[str] = []
    params: list[Any] = []
    for kw in keywords[:5]:
        like = f"%{kw}%"
        col_or = " OR ".join(f"{c} LIKE ?" for c in cols)
        clauses.append(f"({col_or})")
        params.extend([like] * len(cols))
    where_sql = " OR ".join(clauses)
    rows = conn.execute(
        f"SELECT * FROM {table} WHERE {where_sql} ORDER BY id DESC LIMIT ?",
        (*params, limit),
    ).fetchall()
    return rows_to_dicts(rows)


def _build_hv_structure(
    topic: str,
    ai_items: list[dict[str, Any]],
    trends: list[dict[str, Any]],
    articles: list[dict[str, Any]],
    disassemblies: list[dict[str, Any]],
) -> dict[str, Any]:
    """Construct hv-analysis vertical timeline + horizontal benchmark contrast."""
    vertical_timeline: list[dict[str, str]] = []
    for item in sorted(ai_items, key=lambda x: str(x.get("published_at") or x.get("created_at") or ""))[:5]:
        ts = str(item.get("published_at") or item.get("created_at") or "")[:10] or "近期"
        vertical_timeline.append({
            "stage": ts,
            "milestone": str(item.get("zh_title") or item.get("original_title") or "")[:60],
            "impact": str(item.get("answer_summary") or item.get("raw_summary") or "关键节点更新")[:110],
            "source": str(item.get("source_name") or "AI情报库"),
        })
    if len(vertical_timeline) < 3:
        defaults = [
            {"stage": "萌芽期", "milestone": f"{topic} 早期概念与单点工具验证", "impact": "核心痛点浮出水面，少数先驱团队开始用脚本与半自动方案试跑。", "source": "行业演进归档"},
            {"stage": "拐点期", "milestone": "成本下降与开源生态爆发", "impact": "关键门槛被打穿，中小团队与独立创作者也能复刻过去重资产流程。", "source": "趋势雷达汇总"},
            {"stage": "当下窗口", "milestone": f"围绕「{topic}」进入闭环拼装阶段", "impact": "竞争焦点从“有没有工具”转向“谁的工作流更稳、单位成本更低、分发更快”。", "source": "热点交叉验证"},
        ]
        vertical_timeline.extend(defaults[: max(0, 3 - len(vertical_timeline))])

    # Horizontal contrast across platforms/sources
    horizontal_benchmarks: list[dict[str, str]] = []
    seen_labels: set[str] = set()
    for t in trends[:4]:
        plat = str(t.get("platform") or "全网热榜")
        if plat in seen_labels:
            continue
        seen_labels.add(plat)
        horizontal_benchmarks.append({
            "subject": f"{plat} 热榜视角",
            "focus": str(t.get("title") or "")[:55],
            "advantage": f"实时热度 {t.get('hot_label') or t.get('hot_score') or '升温中'}，大众讨论度高",
            "gap": "多停留在情绪表层，缺乏可复用的结构化数据与执行链路",
        })
    for a in articles[:2]:
        src = str(a.get("source_name") or "深度文章")
        horizontal_benchmarks.append({
            "subject": src,
            "focus": str(a.get("title") or "")[:55],
            "advantage": f"长文拆解约 {a.get('word_count') or 0} 字，论据链完整",
            "gap": "缺少多端分发适配与直观对比视图",
        })
    for d in disassemblies[:2]:
        horizontal_benchmarks.append({
            "subject": f"爆款拆解 ({d.get('target_type')})",
            "focus": str(d.get("title") or "")[:55],
            "advantage": str(d.get("hook_formula") or "验证过的高完播/高打开骨架")[:70],
            "gap": "必须换用最新事实证据与第一人称角度，避免同质化搬运",
        })
    if len(horizontal_benchmarks) < 3:
        horizontal_benchmarks.extend([
            {
                "subject": "传统人工重流程",
                "focus": "依赖多人分工逐项搜集与手工排版",
                "advantage": "把控细腻，适合重度定制专题",
                "gap": "交付周期长（天级），边际成本难压缩",
            },
            {
                "subject": "纯模板自动化生成",
                "focus": "盲目套用通用 Prompt 批量产出",
                "advantage": "起量快，几乎零准备时间",
                "gap": "同质化与 AI 味明显，缺乏独家证据与转化力",
            },
            {
                "subject": "人机协同证据驱动流",
                "focus": f"以「{topic}」真实档案库支撑骨架重组",
                "advantage": "兼顾速度、信息密度与差异化判断",
                "gap": "需要持续沉淀自己的素材库与体验记录",
            },
        ][: max(0, 3 - len(horizontal_benchmarks))])

    intersection = (
        f"纵轴看，「{topic}」正从概念演示迈向低成本闭环；横轴看，市场同时存在“慢而贵的人工重作”和“快而空的纯模板灌水”。"
        "真正有机会跑出高复利的位置，是用经过验证的结构骨架装载一手事实与可执行清单。"
    )
    return {
        "one_line_definition": f"围绕「{topic}」汇总多源情报、热榜信号与爆款结构后的纵横研究档案。",
        "vertical_timeline": vertical_timeline[:6],
        "horizontal_benchmarks": horizontal_benchmarks[:6],
        "intersection_insight": intersection,
    }


def build_topic_dossier(
    topic: str,
    keywords: list[str] | None = None,
    ai_item_ids: list[int] | None = None,
    core_angle: str = "",
    use_llm: bool = True,
) -> dict[str, Any]:
    """Aggregate matching evidence across tables into a persisted topic_dossiers record."""
    clean_topic = (topic or "").strip() or "AI 效率与内容工作流"
    kw_list = _expand_keywords(clean_topic, keywords)

    with get_conn() as conn:
        ai_items = _query_matching(
            conn,
            "ai_items",
            ["zh_title", "original_title", "answer_summary", "raw_summary", "tags_json", "entities_json"],
            kw_list,
            limit=8,
        )
        if ai_item_ids:
            placeholders = ",".join("?" for _ in ai_item_ids)
            extra = rows_to_dicts(
                conn.execute(f"SELECT * FROM ai_items WHERE id IN ({placeholders})", [int(x) for x in ai_item_ids]).fetchall()
            )
            seen = {int(r["id"]) for r in ai_items}
            for e in extra:
                if int(e["id"]) not in seen:
                    ai_items.insert(0, e)

        trends = _query_matching(conn, "omni_trends", ["title", "summary", "category", "platform"], kw_list, limit=10)
        scraped = _query_matching(conn, "scraped_articles", ["title", "plain_text", "markdown_content", "source_name"], kw_list, limit=6)
        disasms = _query_matching(conn, "viral_disassemblies", ["title", "hook_formula", "notes"], kw_list, limit=5)

    evidence_items: list[dict[str, Any]] = []
    for item in ai_items[:6]:
        evidence_items.append({
            "kind": "ai_item",
            "id": item.get("id"),
            "title": str(item.get("zh_title") or item.get("original_title") or ""),
            "source": str(item.get("source_name") or ""),
            "url": str(item.get("url") or ""),
            "score": item.get("final_score", 0),
            "fact": str(item.get("answer_summary") or item.get("raw_summary") or "")[:220],
        })
    for tr in trends[:6]:
        evidence_items.append({
            "kind": "omni_trend",
            "id": tr.get("id"),
            "title": str(tr.get("title") or ""),
            "source": str(tr.get("platform") or ""),
            "url": str(tr.get("url") or ""),
            "score": tr.get("hot_score", 0),
            "fact": str(tr.get("summary") or f"热度：{tr.get('hot_label') or tr.get('hot_score')}")[:200],
        })
    for art in scraped[:4]:
        evidence_items.append({
            "kind": "scraped_article",
            "id": art.get("id"),
            "title": str(art.get("title") or ""),
            "source": str(art.get("source_name") or ""),
            "url": str(art.get("url") or ""),
            "fact": str(art.get("plain_text") or art.get("markdown_content") or "")[:220],
        })

    hv_json = _build_hv_structure(clean_topic, ai_items, trends, scraped, disasms)
    summary = (
        f"围绕「{clean_topic}」聚合了 {len(ai_items)} 条 AI 精选情报、{len(trends)} 条全网热榜、"
        f"{len(scraped)} 篇全文样本与 {len(disasms)} 份爆款结构拆解。"
        f"{hv_json['intersection_insight']}"
    )
    final_angle = core_angle.strip() or f"跳出表面热闹，用纵横对比框架拆解「{clean_topic}」的真实落地杠杆与避坑边界。"

    if use_llm and evidence_items:
        ev_brief = "\n".join(f"- [{e['kind']}] {e['title']}：{e['fact'][:100]}" for e in evidence_items[:10])
        prompt = (
            f"基于以下关于「{clean_topic}」的多源证据，生成 hv-analysis 纵横研究摘要，返回 JSON：\n"
            "字段：summary, core_angle, intersection_insight, vertical_timeline([{stage,milestone,impact,source}]), "
            "horizontal_benchmarks([{subject,focus,advantage,gap}])\n\n"
            f"证据素材：\n{ev_brief}"
        )
        llm_res = call_llm(
            prompt=prompt,
            system_prompt="你是严谨的产业研究分析师，严禁编造素材之外的数据，仅输出合法 JSON。",
            json_mode=True,
            max_tokens=1400,
        )
        if isinstance(llm_res, dict):
            summary = str(llm_res.get("summary") or summary)
            final_angle = str(llm_res.get("core_angle") or final_angle)
            if llm_res.get("intersection_insight"):
                hv_json["intersection_insight"] = str(llm_res["intersection_insight"])
            if isinstance(llm_res.get("vertical_timeline"), list) and llm_res["vertical_timeline"]:
                hv_json["vertical_timeline"] = llm_res["vertical_timeline"][:6]
            if isinstance(llm_res.get("horizontal_benchmarks"), list) and llm_res["horizontal_benchmarks"]:
                hv_json["horizontal_benchmarks"] = llm_res["horizontal_benchmarks"][:6]

    trend_refs = [{"id": t["id"], "platform": t["platform"], "title": t["title"], "url": t.get("url", "")} for t in trends]
    article_refs = [{"id": a["id"], "source_name": a.get("source_name", ""), "title": a["title"], "url": a.get("url", "")} for a in scraped]
    disasm_refs = [{"id": d["id"], "target_type": d["target_type"], "title": d["title"], "hook_formula": d.get("hook_formula", "")} for d in disasms]
    matched_ai_ids = [int(i["id"]) for i in ai_items if i.get("id") is not None]

    now = utc_now()
    with get_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO topic_dossiers (
                topic, keywords_json, summary, core_angle, hv_json,
                evidence_items_json, trend_refs_json, article_refs_json,
                disassembly_refs_json, ai_item_ids_json, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                clean_topic,
                json.dumps(kw_list, ensure_ascii=False),
                summary,
                final_angle,
                json.dumps(hv_json, ensure_ascii=False),
                json.dumps(evidence_items, ensure_ascii=False),
                json.dumps(trend_refs, ensure_ascii=False),
                json.dumps(article_refs, ensure_ascii=False),
                json.dumps(disasm_refs, ensure_ascii=False),
                json.dumps(matched_ai_ids, ensure_ascii=False),
                "ready",
                now,
                now,
            ),
        )
        dossier_id = int(cur.lastrowid)

    return {
        "id": dossier_id,
        "topic": clean_topic,
        "keywords": kw_list,
        "summary": summary,
        "core_angle": final_angle,
        "hv": hv_json,
        "evidence_items": evidence_items,
        "trend_refs": trend_refs,
        "article_refs": article_refs,
        "disassembly_refs": disasm_refs,
        "ai_item_ids": matched_ai_ids,
        "status": "ready",
        "created_at": now,
        "updated_at": now,
    }


def list_dossiers(limit: int = 30) -> list[dict[str, Any]]:
    with get_conn() as conn:
        rows = conn.execute("SELECT * FROM topic_dossiers ORDER BY id DESC LIMIT ?", (int(limit),)).fetchall()
    return rows_to_dicts(rows)


def get_dossier(dossier_id: int) -> dict[str, Any] | None:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM topic_dossiers WHERE id = ?", (int(dossier_id),)).fetchone()
    return row_to_dict(row) if row else None
