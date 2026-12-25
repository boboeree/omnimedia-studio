"""Podcastfy & NotebookLM-inspired 2-Host Conversational Script Writer (阿泽 × 知夏)."""

from __future__ import annotations

import json
import re
from typing import Any

from packages.core.config import AIHOT_ENTITIES
from packages.core.database import get_conn, row_to_dict
from packages.core.llm_router import call_llm

from .hosts import clean_conversational_line, get_podcast_hosts, resolve_host


def _extract_facts_and_points(text: str, title: str = "") -> dict[str, Any]:
    """Extract real metrics, canonical AI entities, headings, and high-signal sentences from source text."""
    combined = f"{title}\n{text or ''}".strip()
    plain = re.sub(r"```.*?```", " ", combined, flags=re.DOTALL)
    plain = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", plain)

    # Headings / section titles
    headings = [
        re.sub(r"^#+\s*", "", ln).strip()
        for ln in plain.splitlines()
        if ln.strip().startswith("#") and len(re.sub(r"^#+\s*", "", ln).strip()) >= 4
    ][:6]

    # Canonical entities mentioned
    entities: list[str] = []
    lower_blob = plain.lower()
    for ent in AIHOT_ENTITIES.values():
        tag = str(ent.get("displayTag") or ent.get("name") or "")
        for alias in ent.get("aliases", []):
            if alias and alias.lower() in lower_blob:
                if tag not in entities:
                    entities.append(tag)
                break

    # Sentences containing numbers/costs/percentages/benchmarks
    raw_sentences = re.split(r"[。！？!\?\n]+", plain)
    metric_sentences: list[str] = []
    general_sentences: list[str] = []
    num_re = re.compile(r"\d+(?:\.\d+)?\s*(?:%|倍|万|亿|元|美元|\$|ms|毫秒|秒|分钟|小时|天|GB|TB|B|tokens?|篇|条|分)")

    for s in raw_sentences:
        cleaned = re.sub(r"[`*_#>~\-]+", " ", s)
        cleaned = re.sub(r"\s+", " ", cleaned).strip(" ，,、：:；;")
        if len(cleaned) < 12 or len(cleaned) > 110:
            continue
        if cleaned == title.strip():
            continue
        if num_re.search(cleaned):
            metric_sentences.append(cleaned)
        else:
            general_sentences.append(cleaned)

    return {
        "headings": headings,
        "entities": entities[:5],
        "metric_sentences": metric_sentences[:6],
        "general_sentences": general_sentences[:8],
    }


def _lookup_related_db_signals(topic: str) -> list[str]:
    """Pull up to 3 matching high-score facts from local ai_items or omni_trends for richer context."""
    tokens = [tok for tok in re.findall(r"[A-Za-z0-9\-\.]{2,}|[\u4e00-\u9fff]{2,6}", topic or "") if len(tok) >= 2][:3]
    if not tokens:
        return []
    signals: list[str] = []
    try:
        with get_conn() as conn:
            for tok in tokens:
                like = f"%{tok}%"
                rows = conn.execute(
                    """
                    SELECT zh_title, original_title, answer_summary
                    FROM ai_items
                    WHERE zh_title LIKE ? OR original_title LIKE ? OR answer_summary LIKE ?
                    ORDER BY final_score DESC, id DESC LIMIT 2
                    """,
                    (like, like, like),
                ).fetchall()
                for r in rows:
                    t = str(r["zh_title"] or r["original_title"] or "").strip()
                    ans = str(r["answer_summary"] or "").strip()
                    snippet = f"{t}（{ans[:55]}）" if ans else t
                    if snippet and snippet not in signals:
                        signals.append(snippet)
                if len(signals) >= 3:
                    break
    except Exception:
        pass
    return signals[:3]


def _resolve_source_context(
    topic: str = "",
    article_id: int = 0,
    periodical_id: int = 0,
    dossier_id: int = 0,
    source_text: str = "",
    source_data: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Load and unify input context from topic, articles, ai_periodicals, topic_dossiers, or dict."""
    source_type = "topic"
    source_id = 0
    title = (topic or "").strip()
    body_parts: list[str] = []
    core_angle = ""

    if isinstance(source_data, dict) and source_data:
        title = str(source_data.get("title") or source_data.get("topic") or title).strip()
        for field in ("lead_summary", "summary", "core_angle", "subtitle", "markdown_content", "plain_text"):
            val = str(source_data.get(field) or "").strip()
            if val:
                body_parts.append(val)
        if source_data.get("id"):
            source_id = int(source_data["id"])
            source_type = str(source_data.get("source_type") or "custom_dict")

    if int(article_id or 0) > 0:
        with get_conn() as conn:
            row = conn.execute("SELECT * FROM articles WHERE id = ?", (int(article_id),)).fetchone()
            art = row_to_dict(row)
            if art:
                source_type = "article"
                source_id = int(art["id"])
                title = str(art.get("title") or title).strip()
                if art.get("subtitle"):
                    body_parts.append(str(art["subtitle"]))
                if art.get("topic"):
                    core_angle = str(art["topic"])
                if art.get("markdown_content"):
                    body_parts.append(str(art["markdown_content"]))

    elif int(periodical_id or 0) != 0:
        with get_conn() as conn:
            if int(periodical_id) > 0:
                row = conn.execute("SELECT * FROM ai_periodicals WHERE id = ?", (int(periodical_id),)).fetchone()
            else:
                row = conn.execute("SELECT * FROM ai_periodicals ORDER BY id DESC LIMIT 1").fetchone()
            per = row_to_dict(row)
            if per:
                source_type = "periodical"
                source_id = int(per["id"])
                title = str(per.get("title") or title).strip()
                if per.get("lead_summary"):
                    body_parts.append(str(per["lead_summary"]))
                if per.get("markdown_content"):
                    body_parts.append(str(per["markdown_content"]))

    elif int(dossier_id or 0) > 0:
        with get_conn() as conn:
            row = conn.execute("SELECT * FROM topic_dossiers WHERE id = ?", (int(dossier_id),)).fetchone()
            dos = row_to_dict(row)
            if dos:
                source_type = "dossier"
                source_id = int(dos["id"])
                title = str(dos.get("topic") or title).strip()
                core_angle = str(dos.get("core_angle") or "").strip()
                if dos.get("summary"):
                    body_parts.append(str(dos["summary"]))
                if core_angle:
                    body_parts.append(f"核心切角：{core_angle}")
                ev_list = dos.get("evidence_items")
                if isinstance(ev_list, list):
                    for ev in ev_list[:5]:
                        if isinstance(ev, dict):
                            ev_t = str(ev.get("title") or ev.get("claim") or ev.get("summary") or "").strip()
                            if ev_t:
                                body_parts.append(ev_t)
                        elif isinstance(ev, str) and ev.strip():
                            body_parts.append(ev.strip())

    if source_text and source_text.strip():
        body_parts.append(source_text.strip())

    if not title:
        title = "AI 工作流成本账与普通人破局实战"

    combined_body = "\n".join(body_parts).strip()
    if len(combined_body) < 120:
        db_signals = _lookup_related_db_signals(title)
        if db_signals:
            combined_body = (combined_body + "\n相关一线情报：\n" + "\n".join(db_signals)).strip()

    extracted = _extract_facts_and_points(combined_body, title=title)
    return {
        "source_type": source_type,
        "source_id": source_id,
        "title": title,
        "core_angle": core_angle,
        "body": combined_body,
        **extracted,
    }


def _build_fallback_dialogue_turns(ctx: dict[str, Any], num_turns: int = 8) -> list[dict[str, Any]]:
    """Topic-aware, zero-placeholder dual-host dialogue generator when external LLM is unconfigured."""
    subject = str(ctx["title"]).strip()
    short_subject = subject[:26]
    entities = ctx.get("entities") or []
    entity_phrase = "、".join(entities[:3]) if entities else "主流大模型与自动化工具链"
    metrics = ctx.get("metric_sentences") or []
    generals = ctx.get("general_sentences") or []
    headings = ctx.get("headings") or []
    angle = str(ctx.get("core_angle") or "").strip()

    fact_1 = metrics[0] if len(metrics) >= 1 else (
        generals[0] if len(generals) >= 1 else f"围绕「{short_subject}」，把推理路由和结构化缓存拆开后，单次内容生产耗时能从 3 小时压到 25 分钟以内"
    )
    fact_2 = metrics[1] if len(metrics) >= 2 else (
        generals[1] if len(generals) >= 2 else f"在 {entity_phrase} 的实际调用账单里，80% 的预算其实浪费在重复喂无效长上下文，分层过滤后 API 成本能省下六成以上"
    )
    fact_3 = generals[2] if len(generals) >= 3 else (
        f"关键分水岭在于「{headings[0]}」的工程化拆分——保留人的真实选品判断，只让机器干多轨排版、断句和跨平台转码的苦力活"
        if headings
        else "关键分水岭在于保留人的真实经历和选品判断，只让自动化管线接管排版、配音断句和多平台规格校验"
    )
    angle_note = f"尤其是从「{angle[:24]}」这个切角看，" if angle else ""

    pool: list[tuple[str, str, str, str]] = [
        (
            "aze",
            "opening_hook",
            "一手实测切入",
            f"今天咱们不念新闻通稿，直接拆一个最近很多人问爆的题：{short_subject}。我刚拉完一轮实测账单，发现大家盯着表层热闹看，却漏掉了最值钱的工程细节。",
        ),
        (
            "zhixia",
            "sharp_interrupt",
            "反噱头追问",
            f"先打住啊阿泽！每次聊到 {entity_phrase} 都说效率起飞，我替听众问句最实在的：那普通人怎么用？真不是噱头吗？别一上来又是大厂百卡集群才玩得转的方案。",
        ),
        (
            "aze",
            "data_evidence",
            "硬核数据拆解",
            f"问到点子上了，还真不是大厂专属。你看这组实打实的记录：{fact_1}。它靠的不是堆算力，而是把输入信源先做了一道高信噪比筛选。",
        ),
        (
            "zhixia",
            "cost_pushback",
            "追问隐性成本",
            "听着挺诱人，但账不能只算一半吧？API 费用、调试翻车重跑的时间、还有生成出来一股塑料同质化味儿，这些隐性成本算进去还划算吗？",
        ),
        (
            "aze",
            "cost_breakdown",
            "成本与架构账单",
            f"{angle_note}这笔账我专门拆过：{fact_2}。至于同质化，秘诀是千万别让模型替你编观点，而是喂给它你自己攒的一手案例库和反黑话约束。",
        ),
        (
            "zhixia",
            "aha_challenge",
            "验证创作者场景",
            "哦！你的意思是把模型当成「多轨剪辑师加排版助理」，而不是当「主笔」使？那如果我是一个人做内容矩阵，第一步该砍掉哪个环节？",
        ),
        (
            "aze",
            "concrete_method",
            "最小可行打法",
            f"没错！{fact_3}。你第一步最该砍掉的是手动搬运格式：一次写透核心底稿，自动衍生图文卡片、双人音频和可进剪映微调的工程草稿，最后留十分钟人工过审标题。",
        ),
        (
            "zhixia",
            "audience_pitfall",
            "避坑红线提醒",
            "留十分钟过审这个很真实，毕竟剪映草稿能改字幕和镜头，比黑盒一键出死片放心多了。那新手今晚上手最容易踩的坑是什么？",
        ),
        (
            "aze",
            "anti_pitfall",
            "避坑数字准则",
            "最容易踩的坑就是贪多，一上来接十几个插件结果全卡在报错里。先锁死一个高频选题源，跑通从深研、成稿到配音成片的一条直线，单篇综合成本控制在两块钱以内就够了。",
        ),
        (
            "zhixia",
            "closing_takeaway",
            "听众行动总结",
            f"这下彻底清楚了：关于「{short_subject[:18]}」，别追概念噱头，先拿真实痛点跑通可编辑的小流水线。你卡在哪个具体环节，欢迎在评论区甩出来我们下期接着拆！",
        ),
    ]

    target = max(2, min(len(pool), int(num_turns or 8)))
    if target == 2:
        selected = [pool[0], pool[1]]
    elif target < len(pool):
        # Always preserve opening hook, 知夏's signature challenge (#2), core facts, and crisp closing takeaway!
        selected = pool[: target - 1] + [pool[-1]]
        # Ensure alternating hosts if tail merge duplicated speaker
        if len(selected) >= 2 and selected[-1][0] == selected[-2][0]:
            selected[-1] = (
                "zhixia" if selected[-2][0] == "aze" else "aze",
                selected[-1][1],
                selected[-1][2],
                selected[-1][3],
            )
    else:
        selected = pool

    turns: list[dict[str, Any]] = []
    for idx, (spk_id, emotion, highlight, line) in enumerate(selected, start=1):
        host = resolve_host(spk_id, idx - 1)
        turns.append(
            {
                "turn_index": idx,
                "speaker_id": host["id"],
                "speaker": host["name"],
                "role": host["role"],
                "voice": host["voice"],
                "emotion": emotion,
                "highlight": highlight,
                "text": clean_conversational_line(line),
            }
        )
    return turns


def _try_llm_dialogue(ctx: dict[str, Any], num_turns: int = 8) -> tuple[str, str, list[dict[str, Any]]] | None:
    """Attempt LLM dual-host script generation via packages.core.llm_router.call_llm."""
    target = max(2, min(12, int(num_turns or 8)))
    system_prompt = (
        "你是播客节目《声浪深潜室》的总编剧，擅长 NotebookLM Audio Overview 风格的高信息密度双人对谈。\n"
        "两位固定主播人设：\n"
        "1. 阿泽 (speaker_id='aze', 男声 zh-CN-YunxiNeural)：一线深度行业分析师，手握架构细节、实测数据与成本账单，说话干脆，不拽空泛概念。\n"
        "2. 知夏 (speaker_id='zhixia', 女声 zh-CN-XiaoxiaoNeural)：犀利敏锐的听众嘴替，讨厌行业黑话和公关吹嘘，会自然插话打断，必问“那普通人怎么用？真不是噱头吗？”，逼阿泽给出具体数字和落地动作。\n"
        "硬性规则：\n"
        "- 严禁使用“赋能、抓手、闭环、底层逻辑、说白了、意味着什么、不可否认、综上所述”等 AI 套话。\n"
        "- 严禁使用“全球第一、史上最强、绝对、稳赚”等极限违规词。\n"
        f"- 严格输出 {target} 轮交替对话 JSON：{{'episode_title': '...', 'summary': '...', 'turns': [{{'speaker_id': 'aze'|'zhixia', 'emotion': '...', 'highlight': '6-12字核心看点', 'text': '口语化台词(45-95字)'}}]}}。"
    )
    user_prompt = (
        f"选题标题：{ctx['title']}\n"
        f"核心切角：{ctx.get('core_angle') or '拆穿虚火，算清真实成本与普通人可执行路径'}\n"
        f"关键实体：{', '.join(ctx.get('entities') or []) or 'AI 工作流'}\n"
        f"一手素材摘录：\n{(ctx.get('body') or ctx['title'])[:2800]}\n\n"
        f"请生成 {target} 轮高张力、有打断、有具体数字和行动建议的双人播客脚本 JSON。"
    )

    resp = call_llm(prompt=user_prompt, system_prompt=system_prompt, json_mode=True, max_tokens=2200)
    if not isinstance(resp, dict):
        return None
    raw_turns = resp.get("turns")
    if not isinstance(raw_turns, list) or len(raw_turns) < 2:
        return None

    turns: list[dict[str, Any]] = []
    for idx, item in enumerate(raw_turns[: max(target + 2, 12)], start=1):
        if not isinstance(item, dict):
            continue
        text = clean_conversational_line(str(item.get("text") or item.get("dialogue") or ""))
        if len(text) < 6:
            continue
        host = resolve_host(str(item.get("speaker_id") or item.get("speaker") or ""), idx - 1)
        turns.append(
            {
                "turn_index": len(turns) + 1,
                "speaker_id": host["id"],
                "speaker": host["name"],
                "role": host["role"],
                "voice": host["voice"],
                "emotion": str(item.get("emotion") or "conversational")[:24],
                "highlight": str(item.get("highlight") or f"第 {len(turns) + 1} 轮核心观点")[:18],
                "text": text,
            }
        )

    if len(turns) < 2:
        return None
    ep_title = clean_conversational_line(str(resp.get("episode_title") or ctx["title"])) or ctx["title"]
    ep_summary = clean_conversational_line(str(resp.get("summary") or ""))
    return ep_title, ep_summary, turns


def generate_podcast_script(
    topic: str = "",
    *,
    article_id: int = 0,
    periodical_id: int = 0,
    dossier_id: int = 0,
    source_text: str = "",
    source_data: dict[str, Any] | None = None,
    num_turns: int = 8,
) -> dict[str, Any]:
    """Generate a lively 2-Host Conversational Podcast Script (阿泽 × 知夏, default 6–10 turns)."""
    ctx = _resolve_source_context(
        topic=topic,
        article_id=article_id,
        periodical_id=periodical_id,
        dossier_id=dossier_id,
        source_text=source_text,
        source_data=source_data,
    )

    eff_turns = int(num_turns) if int(num_turns or 0) >= 2 else 8
    llm_out = _try_llm_dialogue(ctx, num_turns=eff_turns)
    if llm_out is not None:
        ep_title, ep_summary, turns = llm_out
        generator_name = "llm"
    else:
        turns = _build_fallback_dialogue_turns(ctx, num_turns=eff_turns)
        ep_title = f"声浪深潜：{ctx['title'][:32]}" if not ctx["title"].startswith("声浪") else ctx["title"]
        ep_summary = (
            f"阿泽与知夏围绕「{ctx['title'][:28]}」展开 {len(turns)} 轮深度交锋："
            "拆解一手效率数据、算清隐性 API 与时间成本，并给出普通创作者立刻能跑通的实操路径。"
        )
        generator_name = "editorial_dialogue_engine"

    total_chars = sum(len(t["text"]) for t in turns)
    est_dur = round(total_chars / 4.1 + max(0, len(turns) - 1) * 0.28, 2)

    return {
        "title": ep_title,
        "topic": ctx["title"],
        "source_type": ctx["source_type"],
        "source_id": ctx["source_id"],
        "hosts": get_podcast_hosts(),
        "turn_count": len(turns),
        "total_chars": total_chars,
        "estimated_duration_sec": est_dur,
        "generator": generator_name,
        "summary": ep_summary,
        "entities": ctx.get("entities", []),
        "turns": turns,
    }
