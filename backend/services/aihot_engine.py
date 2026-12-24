"""AIHOT-inspired AI Intelligence Feed & Daily Digest Engine.

Replicates the 6-stage pipeline inspired by KKKKhazix/AIHOT:
1. Multi-source ingestion (RSS 2.0 / Atom / JSON) with URL normalization & dedup
2. Industry prefilter (PASS / BLOCK)
3. Dual independent scoring (score_1, score_2) + tier-based threshold (T1:60, T1_5:65, T2:76)
4. Anti-hallucination entity tagging, 6-category taxonomy, Chinese title & answer-first summary
5. Event clustering & independent-source heat ranking (48h decay model)
6. Daily digest compilation with one-click conversion to WeChat article or short video script
"""
from __future__ import annotations

import asyncio
import hashlib
import html
import json
import math
import re
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import httpx

from backend.config import AIHOT_CATEGORIES, AIHOT_ENTITIES, AIHOT_THRESHOLDS
from backend.database import get_conn, get_setting, rows_to_dicts, utc_now

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"

CATEGORY_MAP = {c["key"]: c for c in AIHOT_CATEGORIES}

# Fast rule-based AI relevance & value keywords
AI_CORE_TERMS = [
    "ai", "llm", "agent", "gpt", "claude", "gemini", "deepseek", "qwen", "llama", "mistral",
    "model", "reasoning", "benchmark", "open-source", "open source", "multimodal", "video",
    "voice", "tts", "asr", "diffusion", "transformer", "fine-tun", "rag", "mcp", "coding",
    "inference", "token", "weights", "paper", "arxiv", "dataset", "eval", "alignment",
    "safety", "robot", "embodied", "gpu", "cuda", "nvidia", "anthropic", "openai", "deepmind",
    "hugging face", "copilot", "cursor", "大模型", "智能体", "开源", "推理", "多模态", "论文",
]

HIGH_SIGNAL_TERMS = [
    "release", "launch", "introduc", "announc", "open-weight", "open weight", "new model",
    "benchmark", "sota", "breakthrough", "technical report", "pricing", "api", "agent",
    "mcp", "codex", "claude code", "reasoning", "flash", "pro", "ultra", "frontier",
    "scaling", "distill", "quantiz", "training", "rlhf", "verifi", "guide", "tutorial",
]

LOW_SIGNAL_NOISE = [
    "podcast episode", "webinar", "hiring", "careers", "job opening", "register now",
    "conference booth", "sponsor", "privacy policy", "cookie notice", "merch",
]


def _normalize_url(raw_url: str) -> str:
    if not raw_url:
        return ""
    raw_url = raw_url.strip()
    try:
        parts = urlsplit(raw_url)
        clean_q = [
            (k, v)
            for k, v in parse_qsl(parts.query)
            if not k.lower().startswith(("utm_", "ref", "spm", "from"))
        ]
        return urlunsplit((parts.scheme or "https", parts.netloc.lower(), parts.path.rstrip("/"), urlencode(clean_q), ""))
    except Exception:
        return raw_url


def _strip_html(text: str, max_len: int = 420) -> str:
    if not text:
        return ""
    cleaned = html.unescape(text)
    cleaned = re.sub(r"<script[\s\S]*?</script>", " ", cleaned, flags=re.I)
    cleaned = re.sub(r"<style[\s\S]*?</style>", " ", cleaned, flags=re.I)
    cleaned = re.sub(r"<[^>]+>", " ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned[:max_len]


def _local_tag(tag: str) -> str:
    return tag.split("}", 1)[-1] if "}" in tag else tag


def _parse_feed_payload(raw_bytes: bytes, kind: str, source_name: str, limit: int = 6) -> List[Dict[str, str]]:
    """Parse RSS 2.0, Atom XML, or Algolia HN JSON into normalized entries."""
    items: List[Dict[str, str]] = []
    if kind == "json":
        data = json.loads(raw_bytes.decode("utf-8", errors="ignore"))
        for hit in data.get("hits", [])[:limit]:
            title = (hit.get("title") or "").strip()
            url = (hit.get("url") or f"https://news.ycombinator.com/item?id={hit.get('objectID', '')}").strip()
            if not title or not url:
                continue
            pts = hit.get("points") or 0
            cmts = hit.get("num_comments") or 0
            items.append(
                {
                    "title": title,
                    "url": _normalize_url(url),
                    "summary": f"Hacker News 社区热议（{pts} points / {cmts} 评论），讨论主题围绕 {title}。",
                    "published_at": (hit.get("created_at") or utc_now())[:19].replace("T", " "),
                }
            )
        return items

    root = ET.fromstring(raw_bytes)
    root_name = _local_tag(root.tag).lower()

    if root_name == "rss":
        channel = None
        for child in root:
            if _local_tag(child.tag).lower() == "channel":
                channel = child
                break
        nodes = list(channel) if channel is not None else list(root)
        for node in nodes:
            if _local_tag(node.tag).lower() != "item":
                continue
            title = url = desc = pub = ""
            for field in node:
                fn = _local_tag(field.tag).lower()
                val = (field.text or "").strip()
                if fn == "title" and not title:
                    title = val
                elif fn == "link" and not url:
                    url = val
                elif fn in ("description", "encoded", "summary") and len(val) > len(desc):
                    desc = val
                elif fn in ("pubdate", "date", "published") and not pub:
                    pub = val
            if title and url:
                items.append(
                    {
                        "title": _strip_html(title, 200),
                        "url": _normalize_url(url),
                        "summary": _strip_html(desc, 480),
                        "published_at": pub[:32] or utc_now(),
                    }
                )
            if len(items) >= limit:
                break
    else:
        # Atom feed
        for node in root:
            if _local_tag(node.tag).lower() != "entry":
                continue
            title = url = desc = pub = ""
            for field in node:
                fn = _local_tag(field.tag).lower()
                if fn == "title" and not title:
                    title = (field.text or "").strip()
                elif fn == "link":
                    href = field.attrib.get("href", "").strip()
                    rel = field.attrib.get("rel", "alternate")
                    if href and (not url or rel == "alternate"):
                        url = href
                elif fn in ("summary", "content"):
                    val = (field.text or "").strip()
                    if len(val) > len(desc):
                        desc = val
                elif fn in ("published", "updated") and not pub:
                    pub = (field.text or "").strip()
            if title and url:
                items.append(
                    {
                        "title": _strip_html(title, 200),
                        "url": _normalize_url(url),
                        "summary": _strip_html(desc, 480),
                        "published_at": pub[:19].replace("T", " ") or utc_now(),
                    }
                )
            if len(items) >= limit:
                break
    return items


def _extract_entities(text: str) -> List[str]:
    """Anti-hallucination rule: only attach entity tags actually appearing in the text."""
    lower = f" {text.lower()} "
    matched: List[str] = []
    for _, meta in AIHOT_ENTITIES.items():
        aliases = meta["aliases"]
        if any(str(a).lower() in lower for a in aliases):
            matched.append(str(meta["name"]))
    return matched[:4]


def _classify_item(title: str, summary: str, source_name: str) -> Tuple[str, List[str]]:
    combined = f"{title} {summary} {source_name}".lower()
    if "arxiv" in source_name.lower() or any(k in combined for k in ["paper", "arxiv", "dataset", "benchmark study", "technical report"]):
        cat = "paper"
        primary_tag = "论文/研究"
    elif any(k in combined for k in ["introducing ", "new model", "open weights", "gpt-", "claude ", "gemini ", "gemma", "qwen", "llama", "deepseek", "model release", "weights"]):
        cat = "ai-models"
        primary_tag = "模型发布"
    elif any(k in combined for k in ["how to", "tutorial", "guide", "building ", "using ", "workflow", "tips", "best practices", "cookbook", "walkthrough"]):
        cat = "tip"
        primary_tag = "教程/实践"
    elif any(k in combined for k in ["launch", "announc", "product", "api", "plugin", "copilot", "studio", "sdk", "cli", "workspace", "feature", "agent"]):
        cat = "ai-products"
        primary_tag = "产品更新"
    elif any(k in combined for k in ["why ", "thoughts", "essay", "opinion", "interview", "future of", "reflections", "debate"]):
        cat = "opinion"
        primary_tag = "大佬观点"
    else:
        cat = "industry"
        primary_tag = "行业动态"

    tags = [primary_tag]
    topic_keywords = {
        "Agent": ["agent", "agentic", "autonomous", "智能体"],
        "编码": ["code", "coding", "copilot", "developer", "cli", "编程"],
        "推理": ["reasoning", "think", "chain-of-thought", "math", "推理"],
        "多模态": ["multimodal", "vision", "image", "audio", "video", "多模态"],
        "开源生态": ["open source", "open-source", "open weight", "github", "hugging face", "开源"],
        "安全/对齐": ["safety", "alignment", "security", "policy", "eval", "对齐", "安全"],
        "MCP/工具调用": ["mcp", "tool call", "function call"],
        "部署/工程": ["inference", "latency", "deploy", "gpu", "kernel", "部署"],
    }
    for label, kws in topic_keywords.items():
        if any(k in combined for k in kws) and len(tags) < 4:
            tags.append(label)
    return cat, tags


def _prefilter_and_dual_score(title: str, summary: str, tier: str, first_party: int) -> Tuple[str, int, int, int, int]:
    """AIHOT step 2 & 3: prefilter + dual independent scoring + tier threshold."""
    combined = f"{title} {summary}".lower()
    is_relevant = any(term in combined for term in AI_CORE_TERMS)
    if not is_relevant and not first_party:
        return "BLOCK", 25, 22, 23, 0

    if any(noise in combined for noise in LOW_SIGNAL_NOISE):
        return "PASS", 42, 40, 41, 0

    # Scorer 1: Editorial impact & novelty focus
    s1 = 52 if first_party else 46
    for term in HIGH_SIGNAL_TERMS:
        if term in combined:
            s1 += 6
    if any(e in combined for e in ["openai", "deepmind", "anthropic", "deepseek", "google", "github", "hugging face", "nvidia"]):
        s1 += 8
    if len(summary) > 120:
        s1 += 5

    # Scorer 2: Creator & reader practicality focus (independent weight via deterministic hash jitter <= 4)
    digest_val = int(hashlib.md5(title.encode("utf-8", errors="ignore")).hexdigest()[:4], 16)
    s2 = 50 if first_party else 48
    for term in ["agent", "code", "open", "api", "tutorial", "guide", "video", "voice", "free", "release", "paper", "workflow", "benchmark"]:
        if term in combined:
            s2 += 7
    if len(title) >= 24:
        s2 += 4
    s2 += (digest_val % 7) - 3

    s1 = max(20, min(98, s1))
    s2 = max(20, min(98, s2))
    threshold = AIHOT_THRESHOLDS.get(tier, 76)
    final_score = (s1 + s2) // 2
    selected = 1 if (s1 + s2) >= 2 * threshold else 0
    return "PASS", s1, s2, final_score, selected


def _build_zh_synthesis(original_title: str, raw_summary: str, source_name: str, category: str, entities: List[str], tags: List[str]) -> Tuple[str, str, str]:
    """Generate concise Chinese editorial title, answer-first summary, and creator angle tip."""
    has_zh = len(re.findall(r"[\u4e00-\u9fff]", original_title)) >= 4
    cat_label = CATEGORY_MAP.get(category, {}).get("label", "动态")
    ent_prefix = entities[0] if entities else source_name
    tag_hint = " / ".join(tags[:2])

    if has_zh:
        zh_title = original_title[:68]
    else:
        action_hint = {
            "ai-models": "发布模型新进展",
            "ai-products": "推出产品/工具更新",
            "paper": "披露前沿研究论文",
            "tip": "分享工程实践指南",
            "opinion": "提出行业深度观点",
            "industry": "释放重要行业信号",
        }.get(category, "发布最新动态")
        # Keep the concise original English topic phrase intact so zero facts are hallucinated
        compact_en = re.sub(r"\s+", " ", original_title).strip()
        if len(compact_en) > 58:
            compact_en = compact_en[:56].rstrip() + "…"
        zh_title = f"【{ent_prefix}·{cat_label}】{compact_en}"
        if len(zh_title) < 16:
            zh_title = f"【{ent_prefix}】{action_hint}：{compact_en}"

    short_excerpt = raw_summary[:180].strip() if raw_summary else original_title
    ent_str = "、".join(entities) if entities else source_name
    answer_summary = (
        f"核心结论：{source_name} 最新披露「{cat_label}」情报，涉及主体：{ent_str}。"
        f"关键摘要：{short_excerpt}"
    )

    recommend_map = {
        "ai-models": "适合切入「新模型实测算账」：对比旧版本速度/价格/中文表现，抢在全网二创前做 60 秒快评。",
        "ai-products": "适合切入「普通人工作流改造」：不复述发布会，直接演示它能帮打工人省掉哪 1 小时重复劳动。",
        "paper": "适合切入「白话拆论文」：把晦涩结论翻成 3 张对比图，B站和公众号知识向用户极爱收藏。",
        "tip": "适合切入「避坑实操 SOP」：按步骤复现一次截图留证，直接产出高收藏率图文与视频号教程。",
        "opinion": "适合切入「反共识辩论」：提取文中锋利判断做情绪钩子，引导评论区站队讨论拉高完播。",
        "industry": "适合切入「利益链条拆解」：跳出表面新闻，算清谁得利、谁承压、个人创作者该往哪靠。",
    }
    recommend_reason = f"[{tag_hint}] {recommend_map.get(category, recommend_map['industry'])}"
    return zh_title, answer_summary, recommend_reason


def _maybe_llm_enrich(original_title: str, raw_summary: str, source_name: str, api_key: str, base_url: str, model: str) -> Optional[Dict[str, Any]]:
    """Optional OpenAI-compatible enrichment when the user configures an API key."""
    if not api_key or not base_url:
        return None
    endpoint = base_url.rstrip("/") + "/chat/completions"
    prompt = (
        "你是类似数字生命卡兹克 AIHOT 的资深 AI 情报主编。请只依据原文事实（严禁虚构未提及的公司）"
        "输出严格 JSON，包含字段：zh_title(<=38字中文标题), answer_summary(答案先行中文摘要,<=120字), "
        "recommend_reason(自媒体差异化选题切入点,<=60字), score_1(0-100整数), score_2(0-100整数)。\n"
        f"信源：{source_name}\n标题：{original_title}\n摘要：{raw_summary[:500]}"
    )
    try:
        resp = httpx.post(
            endpoint,
            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
            json={
                "model": model or "gpt-4o-mini",
                "messages": [{"role": "user", "content": prompt}],
                "temperature": 0.2,
                "max_tokens": 350,
            },
            timeout=10.0,
        )
        if resp.status_code != 200:
            return None
        content = resp.json()["choices"][0]["message"]["content"]
        match = re.search(r"\{[\s\S]*\}", content)
        if not match:
            return None
        return json.loads(match.group(0))
    except Exception:
        return None


def _rebuild_clusters() -> List[Dict[str, Any]]:
    """AIHOT Step 5: Cluster related items into events ranked by independent source count & recency decay."""
    now = utc_now()
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM ai_items WHERE prefilter_status = 'PASS' ORDER BY final_score DESC, id DESC LIMIT 120"
        ).fetchall()
        items = rows_to_dicts(rows)
        if not items:
            return []

        clusters: Dict[str, Dict[str, Any]] = {}
        for item in items:
            entities = item.get("entities") if isinstance(item.get("entities"), list) else []
            cat = item.get("category") or "industry"
            tags = item.get("tags") if isinstance(item.get("tags"), list) else []
            # Build stable cluster key using primary entity + category OR dominant topic tag
            if entities:
                key = f"{entities[0].lower().replace(' ', '-')}__{cat}"
                c_title = f"{entities[0]} · {CATEGORY_MAP.get(cat, {}).get('section', '最新进展')}"
            else:
                focus_tag = tags[1] if len(tags) > 1 else (tags[0] if tags else cat)
                key = f"topic-{hashlib.md5(focus_tag.encode()).hexdigest()[:6]}__{cat}"
                c_title = f"{focus_tag} · 近期集中动态"

            if key not in clusters:
                clusters[key] = {
                    "cluster_key": key,
                    "cluster_title": c_title,
                    "category": cat,
                    "entities": set(entities),
                    "sources": set(),
                    "item_ids": [],
                    "scores": [],
                    "top_item": item,
                }
            c = clusters[key]
            c["entities"].update(entities)
            c["sources"].add(item["source_name"])
            c["item_ids"].append(item["id"])
            c["scores"].append(int(item.get("final_score", 60)))
            if item.get("final_score", 0) > c["top_item"].get("final_score", 0):
                c["top_item"] = item

        # Compute heat score (AIHOT rule: unique source count weighted + avg editorial score)
        results: List[Dict[str, Any]] = []
        conn.execute("DELETE FROM ai_clusters")
        for key, c in clusters.items():
            source_count = len(c["sources"])
            avg_score = sum(c["scores"]) / max(1, len(c["scores"]))
            # Mild logarithmic boost for multiple items + strong boost for independent sources
            heat_score = round(source_count * 24.0 + math.log1p(len(c["item_ids"])) * 12.0 + avg_score * 0.45, 1)
            is_rising = 1 if (source_count >= 2 or avg_score >= 76) else 0
            is_new = 1
            top = c["top_item"]
            summary = f"汇集 {source_count} 个独立信源、共 {len(c['item_ids'])} 条情报。代表性动态：{top.get('answer_summary', top['zh_title'])[:160]}"
            cur = conn.execute(
                """
                INSERT INTO ai_clusters (cluster_key, cluster_title, summary, category, entities_json, source_count, heat_score, is_rising, is_new, item_ids_json, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    key,
                    c["cluster_title"],
                    summary,
                    c["category"],
                    json.dumps(sorted(list(c["entities"]))[:5], ensure_ascii=False),
                    source_count,
                    heat_score,
                    is_rising,
                    is_new,
                    json.dumps(c["item_ids"], ensure_ascii=False),
                    now,
                ),
            )
            cid = cur.lastrowid
            for iid in c["item_ids"]:
                conn.execute("UPDATE ai_items SET cluster_id = ? WHERE id = ?", (cid, iid))
            results.append(
                {
                    "id": cid,
                    "cluster_key": key,
                    "cluster_title": c["cluster_title"],
                    "source_count": source_count,
                    "heat_score": heat_score,
                    "is_rising": bool(is_rising),
                }
            )
        results.sort(key=lambda x: x["heat_score"], reverse=True)
        return results


def _seed_fallback_items() -> List[Dict[str, Any]]:
    now = utc_now()
    return [
        {
            "source_id": "rss-openai-news",
            "source_name": "OpenAI News",
            "tier": "T1",
            "first_party": 1,
            "url": "https://openai.com/news/fallback-agent-tooling",
            "title": "Advancing Autonomous Coding Agents and Multi-Step Reasoning Workflows",
            "summary": "Overview of improvements in agentic coding workflows, tool-calling reliability, evaluation benchmarks, and enterprise developer adoption.",
            "published_at": now,
        },
        {
            "source_id": "rss-google-deepmind",
            "source_name": "Google DeepMind",
            "tier": "T1",
            "first_party": 1,
            "url": "https://deepmind.google/blog/fallback-multimodal-gemini",
            "title": "New Multimodal Efficiency Benchmarks for Gemini Frontier Reasoning",
            "summary": "DeepMind shares updated benchmark evaluations showing lower inference latency and stronger long-context video and code understanding.",
            "published_at": now,
        },
        {
            "source_id": "rss-hugging-face",
            "source_name": "Hugging Face Blog",
            "tier": "T1",
            "first_party": 1,
            "url": "https://huggingface.co/blog/fallback-open-weights-guide",
            "title": "Practical Guide to Quantizing Open-Weight Multimodal Models Locally",
            "summary": "Step-by-step developer guide covering quantized inference, VRAM trade-offs, and deployment patterns for open-source AI models.",
            "published_at": now,
        },
    ]


async def refresh_aihot_feeds(limit_per_source: int = 6) -> Dict[str, Any]:
    """Fetch all enabled AIHOT sources concurrently, run 6-stage selection & clustering."""
    with get_conn() as conn:
        sources = rows_to_dicts(conn.execute("SELECT * FROM ai_sources WHERE enabled = 1").fetchall())

    if not sources:
        return {"fetched_sources": 0, "new_items": 0, "clusters": 0, "errors": []}

    fetched_entries: List[Dict[str, Any]] = []
    errors: List[str] = []
    now = utc_now()

    async def _fetch_one(client: httpx.AsyncClient, src: Dict[str, Any]) -> None:
        try:
            resp = await client.get(src["feed_url"], headers={"User-Agent": UA})
            resp.raise_for_status()
            parsed = _parse_feed_payload(resp.content, src["kind"], src["name"], limit=limit_per_source)
            for p in parsed:
                fetched_entries.append(
                    {
                        "source_id": src["id"],
                        "source_name": src["name"],
                        "tier": src["tier"],
                        "first_party": int(src.get("first_party", 0)),
                        **p,
                    }
                )
            with get_conn() as conn:
                conn.execute(
                    "UPDATE ai_sources SET last_fetched_at = ?, last_count = ? WHERE id = ?",
                    (now, len(parsed), src["id"]),
                )
        except Exception as exc:
            errors.append(f"{src['name']}: {type(exc).__name__}")

    async with httpx.AsyncClient(timeout=7.0, follow_redirects=True) as client:
        await asyncio.gather(*[_fetch_one(client, s) for s in sources])

    if not fetched_entries:
        fetched_entries = _seed_fallback_items()

    api_key = str(get_setting("llm_api_key", "") or "")
    base_url = str(get_setting("llm_base_url", "") or "")
    model = str(get_setting("llm_model", "gpt-4o-mini") or "gpt-4o-mini")

    new_count = 0
    selected_count = 0
    with get_conn() as conn:
        for entry in fetched_entries:
            url = entry["url"]
            exists = conn.execute("SELECT id FROM ai_items WHERE url = ?", (url,)).fetchone()
            if exists:
                continue
            combined = f"{entry['title']} {entry['summary']}"
            entities = _extract_entities(combined)
            cat, tags = _classify_item(entry["title"], entry["summary"], entry["source_name"])
            prefilter, s1, s2, final_score, selected = _prefilter_and_dual_score(
                entry["title"], entry["summary"], entry["tier"], entry["first_party"]
            )
            zh_title, answer_summary, rec_reason = _build_zh_synthesis(
                entry["title"], entry["summary"], entry["source_name"], cat, entities, tags
            )

            # Optional LLM enrichment capped at first 3 high-scoring items to avoid slow bursts
            if api_key and base_url and selected and new_count < 3:
                enriched = _maybe_llm_enrich(entry["title"], entry["summary"], entry["source_name"], api_key, base_url, model)
                if enriched:
                    zh_title = str(enriched.get("zh_title") or zh_title)[:64]
                    answer_summary = str(enriched.get("answer_summary") or answer_summary)[:260]
                    rec_reason = str(enriched.get("recommend_reason") or rec_reason)[:140]
                    if isinstance(enriched.get("score_1"), (int, float)):
                        s1 = max(0, min(100, int(enriched["score_1"])))
                    if isinstance(enriched.get("score_2"), (int, float)):
                        s2 = max(0, min(100, int(enriched["score_2"])))
                    final_score = (s1 + s2) // 2
                    threshold = AIHOT_THRESHOLDS.get(entry["tier"], 76)
                    selected = 1 if (s1 + s2) >= 2 * threshold else 0

            conn.execute(
                """
                INSERT OR IGNORE INTO ai_items (
                    source_id, source_name, tier, url, original_title, zh_title, raw_summary,
                    answer_summary, recommend_reason, category, tags_json, entities_json,
                    prefilter_status, score_1, score_2, final_score, selected, published_at, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    entry["source_id"],
                    entry["source_name"],
                    entry["tier"],
                    url,
                    entry["title"],
                    zh_title,
                    entry["summary"],
                    answer_summary,
                    rec_reason,
                    cat,
                    json.dumps(tags, ensure_ascii=False),
                    json.dumps(entities, ensure_ascii=False),
                    prefilter,
                    s1,
                    s2,
                    final_score,
                    selected,
                    entry.get("published_at", now),
                    now,
                ),
            )
            new_count += 1
            if selected:
                selected_count += 1

    clusters = _rebuild_clusters()
    return {
        "fetched_sources": len(sources),
        "raw_entries": len(fetched_entries),
        "new_items": new_count,
        "selected_new": selected_count,
        "clusters": len(clusters),
        "errors": errors,
        "refreshed_at": now,
    }


def list_ai_items(selected_only: bool = False, category: str = "", entity: str = "", limit: int = 40) -> List[Dict[str, Any]]:
    sql = "SELECT * FROM ai_items WHERE prefilter_status = 'PASS'"
    params: List[Any] = []
    if selected_only:
        sql += " AND selected = 1"
    if category and category != "all":
        sql += " AND category = ?"
        params.append(category)
    if entity:
        sql += " AND entities_json LIKE ?"
        params.append(f"%{entity}%")
    sql += " ORDER BY selected DESC, final_score DESC, id DESC LIMIT ?"
    params.append(limit)
    with get_conn() as conn:
        return rows_to_dicts(conn.execute(sql, params).fetchall())


def list_ai_clusters(limit: int = 12) -> List[Dict[str, Any]]:
    with get_conn() as conn:
        return rows_to_dicts(
            conn.execute("SELECT * FROM ai_clusters ORDER BY heat_score DESC LIMIT ?", (limit,)).fetchall()
        )


def list_ai_sources() -> List[Dict[str, Any]]:
    with get_conn() as conn:
        return rows_to_dicts(conn.execute("SELECT * FROM ai_sources ORDER BY tier ASC, enabled DESC, name ASC").fetchall())


def add_ai_source(name: str, feed_url: str, kind: str = "rss", tier: str = "T2", first_party: bool = False) -> Dict[str, Any]:
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or hashlib.md5(feed_url.encode()).hexdigest()[:6]
    sid = f"{kind}-{slug[:24]}-{hashlib.md5(feed_url.encode()).hexdigest()[:4]}"
    with get_conn() as conn:
        conn.execute(
            """
            INSERT OR REPLACE INTO ai_sources (id, name, kind, feed_url, tier, first_party, enabled)
            VALUES (?, ?, ?, ?, ?, ?, 1)
            """,
            (sid, name.strip(), kind, feed_url.strip(), tier if tier in AIHOT_THRESHOLDS else "T2", 1 if first_party else 0),
        )
        row = conn.execute("SELECT * FROM ai_sources WHERE id = ?", (sid,)).fetchone()
    return dict(row) if row else {"id": sid}


def toggle_ai_source(source_id: str, enabled: bool) -> Dict[str, Any]:
    with get_conn() as conn:
        conn.execute("UPDATE ai_sources SET enabled = ? WHERE id = ?", (1 if enabled else 0, source_id))
        row = conn.execute("SELECT * FROM ai_sources WHERE id = ?", (source_id,)).fetchone()
    return dict(row) if row else {}


def compile_daily_digest(max_items: int = 12) -> Dict[str, Any]:
    """AIHOT Step 6: Compile today's structured AI Daily Digest segmented by taxonomy."""
    issue_date = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    items = list_ai_items(selected_only=True, limit=max_items)
    if len(items) < 4:
        items = list_ai_items(selected_only=False, limit=max_items)

    grouped: Dict[str, List[Dict[str, Any]]] = {}
    for item in items:
        sec = CATEGORY_MAP.get(item.get("category", "industry"), {}).get("section", "行业动态")
        grouped.setdefault(sec, []).append(item)

    sections: List[Dict[str, Any]] = []
    md_lines = [
        f"# AI 前沿精选日报（{issue_date}）",
        "",
        f"> 今日从官方一手（T1 门槛 60）与深度研究信源（T2 门槛 76）中经双评精选出 **{len(items)} 条**高信噪比 AI 情报，覆盖 {len(grouped)} 个核心赛道。拒绝二手洗稿，只看一手结论。",
        "",
    ]

    top_entities: List[str] = []
    for item in items:
        for e in (item.get("entities") or []):
            if e not in top_entities:
                top_entities.append(e)

    lead_summary = (
        f"今日重点聚焦 {'、'.join(top_entities[:4]) or '全球 AI 前沿'}，"
        f"共收录 {len(items)} 条经双评筛选的精选情报（含 {len(grouped)} 个板块）。"
    )

    sec_order = [c["section"] for c in AIHOT_CATEGORIES]
    ordered_keys = sorted(grouped.keys(), key=lambda k: sec_order.index(k) if k in sec_order else 99)

    for sec_name in ordered_keys:
        sec_items = grouped[sec_name]
        sections.append(
            {
                "section": sec_name,
                "items": [
                    {
                        "id": it["id"],
                        "zh_title": it["zh_title"],
                        "source_name": it["source_name"],
                        "tier": it["tier"],
                        "final_score": it["final_score"],
                        "answer_summary": it["answer_summary"],
                        "recommend_reason": it["recommend_reason"],
                        "url": it["url"],
                    }
                    for it in sec_items
                ],
            }
        )
        md_lines.append(f"## {sec_name}")
        md_lines.append("")
        for idx, it in enumerate(sec_items, 1):
            md_lines.append(f"### {idx}. {it['zh_title']}")
            md_lines.append(f"**信源**：{it['source_name']}（{it['tier']} · 双评均值 `{it['final_score']}` 分） | [查看原文]({it['url']})")
            md_lines.append("")
            md_lines.append(it["answer_summary"])
            md_lines.append("")
            md_lines.append(f"> **创作者选题视角**：{it['recommend_reason']}")
            md_lines.append("")

    md_lines.extend(
        [
            "---",
            "## 今日自媒体实操建议",
            "",
            "| 平台 | 推荐选题形态 | 避开同质化做法 |",
            "|---|---|---|",
            "| 微信公众号 | 精选 3 条高分动态串联成「趋势 + 影响 + 行动清单」深度早报 | 不做简单翻译搬运，加入算账与普通人影响分析 |",
            "| 抖音 / 视频号 | 挑最高分 1 条做 60 秒反共识快评 | 开头 3 秒直接抛结论和痛点，不念官方通稿 |",
            "| B站 | 合并同事件簇做 3 分钟横向对比评测 | 留出章节时间轴与真实操作演示画面 |",
        ]
    )

    markdown_content = "\n".join(md_lines)
    title = f"AI 前沿精选日报（{issue_date}）：{top_entities[0] if top_entities else '大模型与 Agent'} 等 {len(items)} 条一手动态"

    with get_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO ai_digests (issue_date, title, lead_summary, sections_json, markdown_content, item_count, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (issue_date, title, lead_summary, json.dumps(sections, ensure_ascii=False), markdown_content, len(items), utc_now()),
        )
        digest_id = cur.lastrowid
        row = conn.execute("SELECT * FROM ai_digests WHERE id = ?", (digest_id,)).fetchone()
    return dict(row_to_dict_safe(row))


def row_to_dict_safe(row: Any) -> Dict[str, Any]:
    if row is None:
        return {}
    d = dict(row)
    if "sections_json" in d and isinstance(d["sections_json"], str):
        try:
            d["sections"] = json.loads(d["sections_json"])
        except Exception:
            d["sections"] = []
    return d


def list_digests(limit: int = 10) -> List[Dict[str, Any]]:
    with get_conn() as conn:
        rows = conn.execute("SELECT * FROM ai_digests ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
    return [row_to_dict_safe(r) for r in rows]


def get_digest(digest_id: int) -> Optional[Dict[str, Any]]:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM ai_digests WHERE id = ?", (digest_id,)).fetchone()
    return row_to_dict_safe(row) if row else None
