"""AIHOT Stage-4 editorial understanding with anti-hallucination entity checks.

Produces:
- Normalized 6-category taxonomy (``ai-models``, ``ai-products``, ``paper``,
  ``industry``, ``tip``, ``opinion``)
- Anti-hallucination verified entity tags (ONLY entities actually found in text)
- Structured ``who / did_what / to_what`` facts record
- Chinese title (``zh_title``)
- Answer-first summary (``answer_summary``)
- Creator angle recommendation (``recommend_reason``)
"""
from __future__ import annotations

import json
import re
from typing import Any, Dict, List, Tuple

from packages.aihot_engine.editorial.translation import has_cjk, translate_to_zh
from packages.aihot_engine.prompts_registry import get_prompt_hash, render_prompt
from packages.core.config import AIHOT_CATEGORIES, AIHOT_ENTITIES
from packages.core.llm_router import call_llm

VALID_CATEGORY_KEYS = {
    (c["key"] if isinstance(c, dict) else str(c))
    for c in (AIHOT_CATEGORIES or [])
} or {"ai-models", "ai-products", "paper", "industry", "tip", "opinion"}


def _iter_entities() -> List[Tuple[str, List[str]]]:
    """Normalize ``AIHOT_ENTITIES`` regardless of dict or list shape."""
    out: List[Tuple[str, List[str]]] = []
    if isinstance(AIHOT_ENTITIES, dict):
        for key, meta in AIHOT_ENTITIES.items():
            if isinstance(meta, dict):
                name = str(meta.get("name") or key)
                aliases = [str(a) for a in (meta.get("aliases") or [name])]
            else:
                name = str(key)
                aliases = [name]
            out.append((name, aliases))
    elif isinstance(AIHOT_ENTITIES, list):
        for meta in AIHOT_ENTITIES:
            if isinstance(meta, dict):
                name = str(meta.get("name") or meta.get("key") or "")
                aliases = [str(a) for a in (meta.get("aliases") or [name])]
                if name:
                    out.append((name, aliases))
    return out


def extract_verified_entities(text: str, candidates: List[str] | None = None) -> List[str]:
    """Anti-hallucination check: only keep entities literally grounded in ``text``."""
    haystack = f" {(text or '').lower()} "
    verified: List[str] = []

    def _alias_in_text(alias: str) -> bool:
        a = alias.lower().strip()
        if not a:
            return False
        if any("\u4e00" <= ch <= "\u9fff" for ch in a):
            return a in haystack
        if len(a) <= 3:
            return re.search(rf"(?<![a-z0-9]){re.escape(a)}(?![a-z0-9])", haystack) is not None
        return a in haystack

    catalog = _iter_entities()
    for name, aliases in catalog:
        if any(_alias_in_text(a) for a in [name, *aliases]):
            if name not in verified:
                verified.append(name)

    # Filter any LLM-proposed candidate entities against literal source text
    if candidates:
        for cand in candidates:
            c = str(cand).strip()
            if not c or c in verified:
                continue
            if _alias_in_text(c):
                verified.append(c)

    return verified[:6]


def normalize_category(raw_cat: str, title: str, summary: str, source_name: str = "") -> Tuple[str, List[str]]:
    """Map raw category or content signals into the 6 canonical AIHOT categories."""
    rc = str(raw_cat or "").strip().lower()
    aliases = {
        "model": "ai-models",
        "models": "ai-models",
        "ai_models": "ai-models",
        "product": "ai-products",
        "products": "ai-products",
        "tool": "ai-products",
        "tools": "ai-products",
        "ai_products": "ai-products",
        "research": "paper",
        "papers": "paper",
        "news": "industry",
        "business": "industry",
        "guide": "tip",
        "tutorial": "tip",
        "tips": "tip",
        "analysis": "opinion",
        "essay": "opinion",
    }
    if rc in VALID_CATEGORY_KEYS:
        cat = rc
    elif rc in aliases and aliases[rc] in VALID_CATEGORY_KEYS:
        cat = aliases[rc]
    else:
        combined = f"{title} {summary} {source_name}".lower()
        if "arxiv" in source_name.lower() or any(k in combined for k in ("paper", "arxiv", "benchmark study", "technical report", "dataset", "论文")):
            cat = "paper"
        elif any(k in combined for k in ("introducing ", "new model", "open weights", "open-weight", "gpt-", "claude ", "gemini ", "gemma", "deepseek", "qwen", "llama", "weights", "模型发布", "发布新模型")):
            cat = "ai-models"
        elif any(k in combined for k in ("how to", "tutorial", "guide", "cookbook", "workflow", "tips", "best practice", "教程", "实战", "技巧", "指南")):
            cat = "tip"
        elif any(k in combined for k in ("funding", "raised", "acquir", "valuation", "regulation", "lawsuit", "partnership", "chip", "gpu", "融资", "收购", "监管", "估值")):
            cat = "industry"
        elif any(k in combined for k in ("why ", "opinion", "essay", "thoughts", "debate", "future of", "观点", "观察", "思考", "评论")):
            cat = "opinion"
        else:
            cat = "ai-products"

    tag_map = {
        "ai-models": "模型发布",
        "ai-products": "AI产品",
        "paper": "前沿论文",
        "industry": "产业动态",
        "tip": "实战技巧",
        "opinion": "深度观点",
    }
    tags = [tag_map.get(cat, "AI情报")]
    low = f"{title} {summary}".lower()
    extra_rules = [
        ("开源", ("open-source", "open source", "open-weight", "github", "开源")),
        ("Agent", ("agent", "agentic", "mcp", "智能体")),
        ("编程", ("coding", "codex", "claude code", "cursor", "copilot", "编程")),
        ("多模态", ("multimodal", "video", "image", "audio", "voice", "多模态")),
        ("推理", ("reasoning", "think", "cot", "推理")),
        ("降本", ("pricing", "cheap", "free", "distill", "quantiz", "降价", "免费")),
    ]
    for label, kws in extra_rules:
        if any(k in low for k in kws) and label not in tags:
            tags.append(label)
        if len(tags) >= 4:
            break
    return cat, tags


def extract_facts(title: str, summary: str, entities: List[str], source_name: str = "") -> Dict[str, Any]:
    """Extract grounded ``{who, did_what, to_what, metrics}`` triple."""
    who = entities[0] if entities else (source_name or "AI 团队")
    text = f"{title} {summary}".strip()
    low = text.lower()

    verb_map = [
        (("open-source", "open sourced", "open-weight", "open weight", "开源"), "开源发布"),
        (("introduc", "launch", "release", "unveil", "announc", "发布", "推出"), "正式发布"),
        (("acquir", "bought", "收购"), "宣布收购"),
        (("rais", "funding", "融资"), "完成融资"),
        (("bench", "outperform", "sota", "刷新"), "刷新评测基准"),
        (("paper", "propos", "论文", "提出"), "发表研究并提出"),
        (("guide", "tutorial", "how to", "教程", "分享"), "分享实操方法"),
        (("cut price", "pricing", "降价"), "调整价格策略"),
    ]
    did_what = "披露重要进展"
    for kws, verb in verb_map:
        if any(k in low for k in kws):
            did_what = verb
            break

    # Extract concise metric tokens actually present in source text
    metrics = re.findall(r"(?:\$?\d+(?:\.\d+)?(?:%|x|B|M|K|ms|s| tokens?))", text)
    seen_m: List[str] = []
    for m in metrics:
        if m not in seen_m:
            seen_m.append(m)
        if len(seen_m) >= 4:
            break

    to_what = title[:120]
    return {
        "who": who[:80],
        "did_what": did_what[:80],
        "to_what": to_what,
        "metrics": seen_m,
    }


def _build_creator_angle(category: str, entities: List[str], score: int) -> str:
    subject = entities[0] if entities else "该事件"
    angle_map = {
        "ai-models": f"适合做「{subject} vs 主流模型」实测横评与成本账单拆解，突出普通开发者能否立刻迁入。",
        "ai-products": f"适合录制 60s 场景演示短视频，用「痛点对比 + 前后提效」切入 {subject} 的真实价值。",
        "paper": f"适合把 {subject} 论文里的核心公式翻译成白话结论，提炼 3 条工程团队可落地的启发。",
        "industry": f"适合采用 HV 纵横分析：纵向拉齐事件演进，横向对比竞品护城河与创作者机会窗口。",
        "tip": f"适合改写成图文清单卡（小红书/公众号 3:4 套图），让读者收藏后能直接照抄复现。",
        "opinion": f"适合提炼反共识金句作为开头钩子，引导评论区站队讨论以拉高互动完成率。",
    }
    base = angle_map.get(category, f"围绕 {subject} 输出结构化快评与可复现结论。")
    if score >= 76:
        return f"高优爆款潜质（{score}分）· {base}"
    return base


def _parse_json_obj(raw: Any) -> Dict[str, Any]:
    if isinstance(raw, dict):
        return raw
    if not isinstance(raw, str):
        return {}
    s = raw.strip()
    if s.startswith("```"):
        s = re.sub(r"^```(?:json)?\s*|\s*```$", "", s, flags=re.I)
    m = re.search(r"\{[\s\S]*\}", s)
    if not m:
        return {}
    try:
        obj = json.loads(m.group(0))
        return obj if isinstance(obj, dict) else {}
    except Exception:
        return {}


def understand_item(
    item: Dict[str, Any],
    final_score: int = 0,
    use_llm: bool = True,
) -> Dict[str, Any]:
    """Run Stage-4 understanding with entity grounding and Chinese editorial synthesis."""
    title = str(item.get("original_title") or item.get("title") or "").strip()
    summary = str(item.get("raw_summary") or item.get("summary") or "").strip()
    body = str(item.get("body_original") or "").strip()
    source_name = str(item.get("source_name") or "").strip()
    evidence_text = f"{title}\n{summary}\n{body[:2500]}\n{source_name}"

    prompt_name = "understand"
    p_meta = render_prompt(prompt_name, {})
    if p_meta.get("source") == "fallback":
        alt = render_prompt("content-understanding", {})
        if alt.get("source") == "file":
            prompt_name = "content-understanding"
    prompt_hash = get_prompt_hash(prompt_name)
    llm_data: Dict[str, Any] = {}
    method = "heuristic"

    if use_llm:
        try:
            rendered = render_prompt(
                prompt_name,
                {
                    "title": title,
                    "summary": summary[:1200],
                    "body": body[:2000],
                    "source_name": source_name,
                },
            )
            sys_msg = (
                "Return strict JSON only with keys: "
                "zh_title, answer_summary, recommend_reason, category, tags, entities, "
                "facts ({who, did_what, to_what, metrics}). "
                "CRITICAL: entities MUST appear verbatim in the provided source text."
            )
            prompt = f"{rendered['rendered']}\n\n---\nSource: {source_name}\nTitle: {title}\nSummary: {summary[:1200]}\nBody excerpt: {body[:1600]}"
            raw = call_llm(prompt, system_prompt=sys_msg, json_mode=True, max_tokens=700)
            llm_data = _parse_json_obj(raw)
            if llm_data:
                method = "llm"
                prompt_hash = rendered["short_hash"]
        except Exception:
            llm_data = {}

    proposed_entities = llm_data.get("entities") if isinstance(llm_data.get("entities"), list) else None
    entities = extract_verified_entities(evidence_text, candidates=proposed_entities)

    cat, default_tags = normalize_category(str(llm_data.get("category") or ""), title, summary, source_name)
    raw_tags = llm_data.get("tags")
    if isinstance(raw_tags, list) and raw_tags:
        tags = [str(t).strip()[:18] for t in raw_tags if str(t).strip()][:4]
    else:
        tags = default_tags

    # Facts triple (grounded)
    raw_facts = llm_data.get("facts") if isinstance(llm_data.get("facts"), dict) else {}
    default_facts = extract_facts(title, summary, entities, source_name)
    facts = {
        "who": str(raw_facts.get("who") or default_facts["who"])[:80],
        "did_what": str(raw_facts.get("did_what") or default_facts["did_what"])[:120],
        "to_what": str(raw_facts.get("to_what") or default_facts["to_what"])[:160],
        "metrics": (
            [str(m) for m in raw_facts.get("metrics")[:4]]
            if isinstance(raw_facts.get("metrics"), list) and raw_facts.get("metrics")
            else default_facts["metrics"]
        ),
    }

    # Chinese title
    zh_title = str(llm_data.get("zh_title") or "").strip()
    if not zh_title:
        if has_cjk(title):
            zh_title = title
        else:
            zh_title = translate_to_zh(title, use_llm=use_llm, max_tokens=120) or title

    # Answer-first summary
    answer_summary = str(llm_data.get("answer_summary") or "").strip()
    if not answer_summary:
        who = facts["who"]
        did = facts["did_what"]
        brief = summary[:220] if summary else title
        if has_cjk(brief):
            answer_summary = f"【核心结论】{who}{did}。{brief}"
        else:
            translated_brief = translate_to_zh(brief, use_llm=use_llm, max_tokens=220)
            answer_summary = f"【核心结论】{who}{did}：{translated_brief}" if translated_brief else f"【核心结论】{who}{did} — {brief}"

    recommend_reason = str(llm_data.get("recommend_reason") or "").strip() or _build_creator_angle(
        cat, entities, final_score
    )

    return {
        "zh_title": zh_title[:200],
        "answer_summary": answer_summary[:480],
        "recommend_reason": recommend_reason[:260],
        "category": cat,
        "tags": tags,
        "entities": entities,
        "facts": facts,
        "method": method,
        "prompt_hash": prompt_hash,
    }
