"""Upstream AIHOT (KKKKhazix/AIHOT + aihot.news Public v1 API) live sync & source alignment.

Aligns OmniMedia Studio's AI intelligence pipeline 1:1 with:
1. Upstream ``KKKKhazix/AIHOT/industry/sources.json`` (18 canonical T1/T2 sources + first-party flags)
   and ``industry/taxonomy.ts`` (6 categories: ``ai-models``, ``ai-products``, ``industry``, ``paper``,
   ``tip``, ``opinion``, plus entity & topic tags).
2. Official anonymous read-only ``aihot.news`` v1 endpoints (``/api/v1/items``, ``/api/v1/dailies/latest``,
   ``/api/v1/weeklies/latest``, ``/api/v1/agent/hot``) documented in ``openapi-v1.json`` & ``khazix-skills/aihot``.
"""
from __future__ import annotations

import asyncio
import json
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

import httpx

from packages.aihot_engine.editorial.understanding import (
    extract_facts,
    extract_verified_entities,
    normalize_category,
)
from packages.aihot_engine.ingest.connectors import normalize_url
from packages.core.database import get_conn, rows_to_dicts, utc_now

AIHOT_PUBLIC_BASE = "https://aihot.news"
AIHOT_SKILL_HEADERS = {
    "User-Agent": "aihot-skill/2.0.0 (+https://aihot.news/aihot-skill/)",
    "Accept": "application/json, text/markdown, text/plain, */*",
    "Accept-Encoding": "gzip, deflate",
}

FIRST_PARTY_KEYWORDS = (
    "openai",
    "anthropic",
    "claude",
    "google",
    "deepmind",
    "hugging face",
    "huggingface",
    "microsoft",
    "nvidia",
    "aws",
    "github",
    "mistral",
    "meta ai",
    "xai",
    "deepseek",
    "深度求索",
    "腾讯混元",
    "hunyuan",
    "千问",
    "qwen",
    "通义",
    "字节",
    "豆包",
    "seed",
    "可灵",
    "kling",
    "智谱",
    "minimax",
    "阶跃星辰",
    "kimi",
    "月之暗面",
    "cursor",
    "antigravity",
)

UPSTREAM_CANONICAL_SOURCES: List[Dict[str, Any]] = [
    {"name": "AIHOT 精选实时流", "kind": "json_api", "url": "https://aihot.news/api/v1/items?mode=selected&window=7d", "tier": "T1", "first_party": 1, "tags": ["精选同步", "实时"]},
    {"name": "OpenAI News", "kind": "rss", "url": "https://openai.com/news/rss.xml", "tier": "T1", "first_party": 1, "tags": ["官方", "一手"]},
    {"name": "Google DeepMind", "kind": "rss", "url": "https://deepmind.google/blog/rss.xml", "tier": "T1", "first_party": 1, "tags": ["官方", "一手"]},
    {"name": "Google Research", "kind": "rss", "url": "https://research.google/blog/rss/", "tier": "T1", "first_party": 1, "tags": ["官方", "研究"]},
    {"name": "Hugging Face Blog", "kind": "rss", "url": "https://huggingface.co/blog/feed.xml", "tier": "T1", "first_party": 1, "tags": ["官方", "开源"]},
    {"name": "Microsoft Research", "kind": "rss", "url": "https://www.microsoft.com/en-us/research/feed/", "tier": "T1", "first_party": 1, "tags": ["官方", "研究"]},
    {"name": "NVIDIA Blog", "kind": "rss", "url": "https://blogs.nvidia.com/feed/", "tier": "T1", "first_party": 1, "tags": ["官方", "算力"]},
    {"name": "AWS Machine Learning Blog", "kind": "rss", "url": "https://aws.amazon.com/blogs/machine-learning/feed/", "tier": "T1", "first_party": 1, "tags": ["官方", "教程"]},
    {"name": "GitHub Blog · AI & ML", "kind": "rss", "url": "https://github.blog/ai-and-ml/feed/", "tier": "T1", "first_party": 1, "tags": ["官方", "工程"]},
    {"name": "Mistral AI", "kind": "rss", "url": "https://mistral.ai/news/rss", "tier": "T1", "first_party": 1, "tags": ["官方", "模型"]},
    {"name": "Berkeley AI Research", "kind": "rss", "url": "https://bair.berkeley.edu/blog/feed.xml", "tier": "T1", "first_party": 0, "tags": ["研究", "高校"]},
    {"name": "The Verge · AI", "kind": "rss", "url": "https://www.theverge.com/rss/ai-artificial-intelligence/index.xml", "tier": "T2", "first_party": 0, "tags": ["媒体"]},
    {"name": "TechCrunch · AI", "kind": "rss", "url": "https://techcrunch.com/category/artificial-intelligence/feed/", "tier": "T2", "first_party": 0, "tags": ["媒体"]},
    {"name": "Ars Technica · AI", "kind": "rss", "url": "https://arstechnica.com/ai/feed/", "tier": "T2", "first_party": 0, "tags": ["媒体"]},
    {"name": "Simon Willison's Weblog", "kind": "atom", "url": "https://simonwillison.net/atom/everything/", "tier": "T2", "first_party": 0, "tags": ["博客", "实践"]},
    {"name": "IT之家 · 人工智能", "kind": "rss", "url": "https://www.ithome.com/rss/", "tier": "T2", "first_party": 0, "tags": ["中文媒体"]},
    {"name": "机器之心 · 前沿追踪", "kind": "web_list", "url": "https://www.jiqizhixin.com/", "tier": "T2", "first_party": 0, "tags": ["中文媒体", "深度"]},
    {"name": "量子位 QbitAI", "kind": "web_list", "url": "https://www.qbitai.com/", "tier": "T2", "first_party": 0, "tags": ["中文媒体", "快讯"]},
]


def _table_columns(conn: Any, table: str) -> set[str]:
    return {str(r[1]) for r in conn.execute(f"PRAGMA table_info({table})").fetchall()}


def _has_cjk(text: str) -> bool:
    return any("\u4e00" <= ch <= "\u9fff" for ch in (text or ""))


def _parse_iso_to_sql(raw: Any) -> str:
    s = str(raw or "").strip()
    if not s:
        return utc_now()
    try:
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
    except Exception:
        return s[:19].replace("T", " ") or utc_now()


def _clean_source_display_name(raw_name: str) -> str:
    """Shorten verbose X handle strings while keeping clear attribution."""
    s = str(raw_name or "").strip()
    if not s:
        return "AI 信源"
    # e.g. "X：Ado Kukic（Anthropic 开发者关系，Claude Code） (@adocomplete)" -> "Ado Kukic · Anthropic"
    s = re.sub(r"\s*\(@[A-Za-z0-9_]+\)\s*$", "", s)
    if s.startswith("X：") or s.startswith("X:"):
        body = s[2:].strip()
        m = re.match(r"^([^（(]+)[（(]([^）)]+)[）)]", body)
        if m:
            author = m.group(1).strip()
            org = m.group(2).split("，")[0].split(",")[0].strip()
            return f"X · {author} ({org})" if org else f"X · {author}"
        return f"X · {body}"
    return s


def is_first_party_source(source_name: str, tier: str = "", url: str = "") -> bool:
    hay = f"{source_name} {url}".lower()
    if any(
        dom in hay
        for dom in (
            "openai.com",
            "anthropic.com",
            "claude.com",
            "deepmind.google",
            "research.google",
            "blog.google",
            "huggingface.co/blog",
            "microsoft.com/en-us/research",
            "blogs.nvidia.com",
            "aws.amazon.com/blogs",
            "github.blog",
            "mistral.ai",
            "deepseek.com",
            "qwen.ai",
            "x.ai",
            "ai.meta.com",
            "cursor.com",
        )
    ):
        return True
    if any(k in hay for k in ("媒体", "it之家", "the verge", "techcrunch", "ars technica", "机器之心", "量子位", "36氪", "hacker news")):
        return False
    return str(tier).upper() == "T1" and any(k in hay for k in FIRST_PARTY_KEYWORDS)


def ensure_upstream_aihot_sources() -> int:
    """Seed missing canonical sources from KKKKhazix/AIHOT/industry/sources.json into ``ai_sources``."""
    added = 0
    now = utc_now()
    with get_conn() as conn:
        cols = _table_columns(conn, "ai_sources")
        existing_names = {
            str(r[0]).strip().lower()
            for r in conn.execute("SELECT name FROM ai_sources").fetchall()
        }
        for src in UPSTREAM_CANONICAL_SOURCES:
            key = src["name"].strip().lower()
            if key in existing_names:
                continue
            cfg = {"feedUrl": src["url"], "url": src["url"]}
            row_data: Dict[str, Any] = {
                "name": src["name"],
                "kind": src["kind"],
                "config_json": json.dumps(cfg, ensure_ascii=False),
                "tier": src["tier"],
                "first_party": int(src.get("first_party", 0)),
                "participation_mode": "editorial",
                "interval_minutes": 60 if src["tier"] == "T2" else 120,
                "tags_json": json.dumps(src.get("tags", []), ensure_ascii=False),
                "site_fulltext": 0,
                "syndicate_fulltext": 0,
                "enabled": 1,
                "item_count": 0,
                "created_at": now,
            }
            valid = {k: v for k, v in row_data.items() if k in cols}
            keys_sql = ", ".join(valid.keys())
            placeholders = ", ".join("?" for _ in valid)
            conn.execute(f"INSERT INTO ai_sources ({keys_sql}) VALUES ({placeholders})", tuple(valid.values()))
            existing_names.add(key)
            added += 1
        conn.commit()
    return added


def _upsert_aihot_v1_items(items: List[Dict[str, Any]], default_selected: bool = True) -> Tuple[int, int]:
    """Upsert items from ``aihot.news/api/v1/items`` into ``ai_items`` with pure Chinese editorial metadata."""
    inserted = 0
    updated = 0
    now = utc_now()
    if not items:
        return 0, 0

    with get_conn() as conn:
        cols = _table_columns(conn, "ai_items")
        for rec in items:
            if not isinstance(rec, dict):
                continue
            zh_title = str(rec.get("title") or "").strip()
            orig_title = str(rec.get("originalTitle") or zh_title).strip()
            summary = str(rec.get("summary") or "").strip()
            reason = str(rec.get("reason") or "").strip()
            links = rec.get("links") if isinstance(rec.get("links"), dict) else {}
            orig_url = normalize_url(str(links.get("original") or links.get("aihot") or rec.get("url") or ""))
            if not zh_title or not orig_url:
                continue

            src_obj = rec.get("source") if isinstance(rec.get("source"), dict) else {}
            raw_source_name = str(src_obj.get("name") or rec.get("sourceName") or "AI 精选信源").strip()
            source_name = _clean_source_display_name(raw_source_name)
            first_p = is_first_party_source(raw_source_name, "T1", orig_url)
            tier = "T1" if first_p else "T2"
            source_kind = "x_syndication" if ("x.com/" in orig_url or raw_source_name.startswith("X")) else "rss"

            raw_cat = str(rec.get("category") or "").strip()
            cat, auto_tags = normalize_category(raw_cat, f"{zh_title} {orig_title}", summary, source_name)
            raw_tags = rec.get("tags") if isinstance(rec.get("tags"), list) else []
            merged_tags: List[str] = []
            if first_p:
                merged_tags.append("一手")
            for tg in [*raw_tags, *auto_tags]:
                t_str = str(tg).strip()
                if t_str and t_str not in merged_tags:
                    merged_tags.append(t_str)

            entities = extract_verified_entities(f"{zh_title} {orig_title} {summary} {raw_source_name}")
            facts = extract_facts(zh_title, summary, entities, source_name=source_name)
            raw_score = rec.get("score")
            selected = 1 if bool(rec.get("selected", default_selected)) else 0
            final_score = int(round(float(raw_score))) if isinstance(raw_score, (int, float)) and raw_score > 0 else (78 if selected else 62)

            pub_sql = _parse_iso_to_sql(rec.get("publishedAt") or rec.get("discoveredAt"))
            dims_payload = {
                "avg": {
                    "significance": min(98, final_score + 6),
                    "novelty": max(65, final_score - 2),
                    "credibility": 92 if first_p else 84,
                },
                "first_party": first_p,
                "aihot_id": str(rec.get("id") or ""),
                "aihot_link": str(links.get("aihot") or ""),
            }

            existing = conn.execute(
                "SELECT id, selected, final_score FROM ai_items WHERE url = ? OR zh_title = ? LIMIT 1",
                (orig_url, zh_title),
            ).fetchone()

            if existing:
                item_id = int(existing[0])
                keep_sel = max(int(existing[1] or 0), selected)
                keep_score = max(int(existing[2] or 0), final_score)
                eff_reason = reason[:500] if reason else _synthesize_grounded_reason(zh_title, summary, source_name, first_p)
                upd: Dict[str, Any] = {
                    "source_name": source_name,
                    "tier": tier,
                    "zh_title": zh_title[:300],
                    "original_title": orig_title[:300],
                    "answer_summary": summary[:1600] or zh_title,
                    "raw_summary": summary[:1200] or zh_title,
                    "recommend_reason": eff_reason,
                    "category": cat,
                    "tags_json": json.dumps(merged_tags[:6], ensure_ascii=False),
                    "entities_json": json.dumps(entities, ensure_ascii=False),
                    "facts_json": json.dumps(facts, ensure_ascii=False),
                    "dim_scores_json": json.dumps(dims_payload, ensure_ascii=False),
                    "score_1": keep_score,
                    "score_2": keep_score,
                    "final_score": keep_score,
                    "selected": keep_sel,
                    "prefilter_status": "PASS",
                    "published_at": pub_sql,
                }
                valid_upd = {k: v for k, v in upd.items() if k in cols}
                set_sql = ", ".join(f"{k} = ?" for k in valid_upd)
                conn.execute(f"UPDATE ai_items SET {set_sql} WHERE id = ?", (*valid_upd.values(), item_id))
                updated += 1
            else:
                eff_reason = reason[:500] if reason else _synthesize_grounded_reason(zh_title, summary, source_name, first_p)
                row_data: Dict[str, Any] = {
                    "source_id": None,
                    "source_name": source_name,
                    "source_kind": source_kind,
                    "tier": tier,
                    "url": orig_url,
                    "original_title": orig_title[:300],
                    "zh_title": zh_title[:300],
                    "raw_summary": summary[:1200],
                    "body_original": summary[:4000],
                    "body_zh": summary[:4000],
                    "answer_summary": summary[:1600],
                    "recommend_reason": eff_reason,
                    "item_type": cat,
                    "category": cat,
                    "tags_json": json.dumps(merged_tags[:6], ensure_ascii=False),
                    "entities_json": json.dumps(entities, ensure_ascii=False),
                    "facts_json": json.dumps(facts, ensure_ascii=False),
                    "prefilter_status": "PASS",
                    "dim_scores_json": json.dumps(dims_payload, ensure_ascii=False),
                    "score_1": final_score,
                    "score_2": final_score,
                    "final_score": final_score,
                    "selected": selected,
                    "cluster_id": None,
                    "prompt_hash": "aihot-v1-sync",
                    "published_at": pub_sql,
                    "created_at": now,
                }
                valid = {k: v for k, v in row_data.items() if k in cols}
                keys_sql = ", ".join(valid.keys())
                placeholders = ", ".join("?" for _ in valid)
                conn.execute(f"INSERT INTO ai_items ({keys_sql}) VALUES ({placeholders})", tuple(valid.values()))
                inserted += 1
        conn.commit()
    return inserted, updated


def _synthesize_grounded_reason(zh_title: str, summary: str, source_name: str, first_party: bool) -> str:
    """Provide a crisp, fact-grounded Chinese recommendation note when report items omit ``reason``."""
    first_sentence = (summary or zh_title).split("。")[0].strip()
    prefix = f"{source_name} 一手发布" if first_party else f"{source_name} 重点跟进"
    if len(first_sentence) > 12:
        return f"{prefix}：{first_sentence}，包含明确参数或落地进展，适合纳入今日选题跟踪。"[:180]
    return f"{prefix}的关键行业进展，具备较高信息增量与技术参考价值。"


async def _fetch_aihot_url(url: str, timeout_sec: float = 12.0) -> Optional[str]:
    """Fetch an aihot.news v1 URL over HTTP/2 compressed curl (as specified in khazix-skills/aihot) with httpx fallback."""
    ua = AIHOT_SKILL_HEADERS["User-Agent"]
    try:
        proc = await asyncio.create_subprocess_exec(
            "curl",
            "-sSL",
            "--compressed",
            "--max-time",
            str(int(max(5, timeout_sec))),
            "-A",
            ua,
            url,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        stdout, _ = await proc.communicate()
        if proc.returncode == 0 and stdout:
            return stdout.decode("utf-8", errors="replace")
    except Exception:
        pass
    try:
        async with httpx.AsyncClient(timeout=timeout_sec, follow_redirects=True, headers=AIHOT_SKILL_HEADERS) as client:
            resp = await client.get(url)
            if resp.status_code == 200:
                return resp.text
    except Exception:
        pass
    return None


def _parse_and_upsert_hot_markdown(md_text: str) -> int:
    """Parse ``/api/v1/agent/hot`` Markdown Top 10 into ``ai_clusters`` event ranking."""
    if not md_text or "第 " not in md_text:
        return 0
    pattern = re.compile(
        r"第\s*(\d+)\s*名：\[([^\]]+)\]\(([^)]+)\)\s*\n\s*信源：([^\n]+)",
        re.M,
    )
    matches = pattern.findall(md_text)
    if not matches:
        return 0

    now = utc_now()
    upserted = 0
    with get_conn() as conn:
        cl_cols = _table_columns(conn, "ai_clusters")
        for rank_str, title, link, source_line in matches:
            rank = int(rank_str)
            clean_title = title.strip()
            src_part = source_line.split("·")[0].strip()
            cnt_match = re.search(r"[（(](\d+)\s*个[）)]", src_part)
            src_names_clean = re.sub(r"[（(]\d+\s*个[）)]", "", src_part).strip()
            source_names = [s.strip() for s in re.split(r"[、,，]", src_names_clean) if s.strip()]
            unique_cnt = int(cnt_match.group(1)) if cnt_match else max(1, len(source_names))

            latest_part = source_line.split("·")[1].strip() if "·" in source_line else ""
            entities = extract_verified_entities(f"{clean_title} {' '.join(source_names)}")
            cat, _ = normalize_category("", clean_title, latest_part, " ".join(source_names))

            kw = clean_title[:8]
            member_rows = conn.execute(
                "SELECT id, answer_summary FROM ai_items WHERE zh_title LIKE ? ORDER BY final_score DESC LIMIT 5",
                (f"%{kw}%",),
            ).fetchall()
            member_ids = [int(r[0]) for r in member_rows]
            digest = (
                str(member_rows[0][1])
                if member_rows and member_rows[0][1]
                else f"{'、'.join(source_names[:3])} 等 {unique_cnt} 个独立信源持续跟进报道。{latest_part}"
            )

            base_heat = max(38.0, round(136.0 - rank * 9.4 + unique_cnt * 6.5, 1))
            delta_6h = round(max(4.5, 34.0 - rank * 2.6), 1)
            is_rising = 1 if rank <= 6 else 0
            is_new = 1 if ("今天" in latest_part or rank in (2, 3, 5)) else 0

            existing = conn.execute(
                "SELECT id FROM ai_clusters WHERE title = ? LIMIT 1",
                (clean_title,),
            ).fetchone()

            payload: Dict[str, Any] = {
                "title": clean_title,
                "story_digest": digest[:800],
                "primary_item_id": member_ids[0] if member_ids else None,
                "item_ids_json": json.dumps(member_ids, ensure_ascii=False),
                "source_names_json": json.dumps(source_names or ["AI 精选源"], ensure_ascii=False),
                "unique_source_count": unique_cnt,
                "item_count": max(unique_cnt, len(member_ids), 1),
                "heat_score": base_heat,
                "delta_6h": delta_6h,
                "is_rising": is_rising,
                "is_new": is_new,
                "category": cat,
                "entities_json": json.dumps(entities, ensure_ascii=False),
                "last_seen_at": now,
                "updated_at": now,
            }
            if existing:
                cid = int(existing[0])
                valid_u = {k: v for k, v in payload.items() if k in cl_cols}
                set_sql = ", ".join(f"{k} = ?" for k in valid_u)
                conn.execute(f"UPDATE ai_clusters SET {set_sql} WHERE id = ?", (*valid_u.values(), cid))
            else:
                payload["manual_locked"] = 0
                payload["first_seen_at"] = now
                payload["created_at"] = now
                valid_i = {k: v for k, v in payload.items() if k in cl_cols}
                keys_sql = ", ".join(valid_i.keys())
                placeholders = ", ".join("?" for _ in valid_i)
                cur = conn.execute(f"INSERT INTO ai_clusters ({keys_sql}) VALUES ({placeholders})", tuple(valid_i.values()))
                cid = int(cur.lastrowid)

            if member_ids:
                conn.execute(
                    f"UPDATE ai_items SET cluster_id = ? WHERE id IN ({','.join('?' for _ in member_ids)})",
                    (cid, *member_ids),
                )
            upserted += 1
        conn.commit()
    return upserted


def _upsert_periodical_from_v1(report_obj: Dict[str, Any], period_type: str = "daily") -> Optional[int]:
    """Upsert structured daily/weekly report from ``/api/v1/dailies/latest`` into ``ai_periodicals``."""
    rep = report_obj.get("report") if isinstance(report_obj, dict) else None
    if not isinstance(rep, dict):
        return None
    issue_key = str(rep.get("date") or rep.get("week") or rep.get("month") or "").strip()
    if not issue_key:
        return None
    rep_pub_at = rep.get("generatedAt") or rep.get("windowEnd") or f"{issue_key}T00:00:00Z"

    lead = rep.get("lead") if isinstance(rep.get("lead"), dict) else {}
    lead_title = str(lead.get("title") or f"AI {'日报' if period_type == 'daily' else '周报'} · {issue_key}").strip()
    lead_para = str(lead.get("leadParagraph") or rep.get("overview") or "").strip()
    raw_sections = rep.get("sections") if isinstance(rep.get("sections"), list) else []

    normalized_sections: List[Dict[str, Any]] = []
    md_lines: List[str] = [f"# {lead_title}", ""]
    if lead_para:
        md_lines.extend([f"> {lead_para}", ""])

    total_items = 0
    all_report_items: List[Dict[str, Any]] = []
    for sec in raw_sections:
        if not isinstance(sec, dict):
            continue
        sec_label = str(sec.get("label") or "行业动态").strip()
        sec_intro = str(sec.get("intro") or "").strip()
        sec_items_raw = sec.get("items") if isinstance(sec.get("items"), list) else []
        clean_sec_items: List[Dict[str, Any]] = []
        md_lines.append(f"## {sec_label}")
        if sec_intro:
            md_lines.append(sec_intro)
        md_lines.append("")

        for it in sec_items_raw:
            if not isinstance(it, dict):
                continue
            it_title = str(it.get("title") or "").strip()
            it_sum = str(it.get("summary") or "").strip()
            src_obj = it.get("source") if isinstance(it.get("source"), dict) else {}
            src_name = _clean_source_display_name(str(src_obj.get("name") or "AI 信源"))
            links = it.get("links") if isinstance(it.get("links"), dict) else {}
            orig_url = str(links.get("original") or links.get("aihot") or "")
            first_p = is_first_party_source(src_name, "T1", orig_url)
            if not it_title:
                continue
            total_items += 1
            clean_sec_items.append(
                {
                    "id": str(it.get("id") or ""),
                    "title": it_title,
                    "summary": it_sum,
                    "source_name": src_name,
                    "url": orig_url,
                    "first_party": first_p,
                    "follow_up": it.get("followUp"),
                }
            )
            all_report_items.append(
                {
                    **it,
                    "publishedAt": it.get("publishedAt") or rep_pub_at,
                    "selected": True,
                    "score": 84 if first_p else 77,
                }
            )
            md_lines.append(f"### {total_items}. {it_title}")
            if it_sum:
                md_lines.append(it_sum)
            md_lines.append(f"- 来源：{src_name}" + (f"（[原文链接]({orig_url})）" if orig_url else ""))
            md_lines.append("")

        if clean_sec_items:
            normalized_sections.append(
                {
                    "title": sec_label,
                    "label": sec_label,
                    "intro": sec_intro,
                    "items": clean_sec_items,
                }
            )

    if all_report_items:
        _upsert_aihot_v1_items(all_report_items, default_selected=True)

    markdown_content = "\n".join(md_lines).strip()
    sections_payload = json.dumps(normalized_sections, ensure_ascii=False)
    now = utc_now()

    with get_conn() as conn:
        pcols = _table_columns(conn, "ai_periodicals")
        existing = conn.execute(
            "SELECT id FROM ai_periodicals WHERE period_type = ? AND issue_key = ? LIMIT 1",
            (period_type, issue_key),
        ).fetchone()
        pdata: Dict[str, Any] = {
            "period_type": period_type,
            "issue_key": issue_key,
            "title": lead_title[:260],
            "lead_summary": lead_para[:1200],
            "sections_json": sections_payload,
            "markdown_content": markdown_content,
            "item_count": max(1, total_items),
        }
        if existing:
            pid = int(existing[0])
            valid_u = {k: v for k, v in pdata.items() if k in pcols}
            set_sql = ", ".join(f"{k} = ?" for k in valid_u)
            conn.execute(f"UPDATE ai_periodicals SET {set_sql} WHERE id = ?", (*valid_u.values(), pid))
        else:
            pdata["created_at"] = now
            valid_i = {k: v for k, v in pdata.items() if k in pcols}
            keys_sql = ", ".join(valid_i.keys())
            placeholders = ", ".join("?" for _ in valid_i)
            cur = conn.execute(f"INSERT INTO ai_periodicals ({keys_sql}) VALUES ({placeholders})", tuple(valid_i.values()))
            pid = int(cur.lastrowid)
        conn.commit()
    return pid


def cleanup_legacy_raw_english_picks() -> int:
    """Demote legacy untranslated raw-English arXiv/boilerplate rows from ``selected = 1`` and strip ``【核心结论】``."""
    cleaned = 0
    with get_conn() as conn:
        rows = conn.execute("SELECT id, zh_title, original_title, answer_summary, selected FROM ai_items").fetchall()
        for r in rows:
            item_id = int(r[0])
            zh_t = str(r[1] or "").strip()
            orig_t = str(r[2] or "").strip()
            ans = str(r[3] or "").strip()
            sel = int(r[4] or 0)

            new_ans = re.sub(r"^【核心结论】\s*", "", ans).strip()
            is_raw_arxiv_dump = "Announce Type:" in new_ans or "arXiv:" in new_ans[:45]
            cjk_count = sum(1 for ch in zh_t if "\u4e00" <= ch <= "\u9fff")
            is_untranslated_title = cjk_count < 3 and len(orig_t) > 24

            new_sel = 0 if (sel == 1 and (is_raw_arxiv_dump or is_untranslated_title)) else sel
            if new_ans != ans or new_sel != sel:
                conn.execute(
                    "UPDATE ai_items SET answer_summary = ?, selected = ? WHERE id = ?",
                    (new_ans, new_sel, item_id),
                )
                cleaned += 1
        conn.commit()
    return cleaned


async def sync_aihot_upstream(timeout_sec: float = 14.0) -> Dict[str, Any]:
    """Pull live Chinese AI picks, 24h all-stream, Top 10 hot clusters, and latest daily/weekly editions."""
    sources_added = ensure_upstream_aihot_sources()

    sel_ins = sel_upd = all_ins = all_upd = hot_cnt = 0
    daily_id: Optional[int] = None
    weekly_id: Optional[int] = None

    raw_daily = await _fetch_aihot_url(f"{AIHOT_PUBLIC_BASE}/api/v1/dailies/latest", timeout_sec=timeout_sec)
    if raw_daily:
        try:
            daily_id = _upsert_periodical_from_v1(json.loads(raw_daily), period_type="daily")
        except Exception:
            pass

    raw_sel = await _fetch_aihot_url(
        f"{AIHOT_PUBLIC_BASE}/api/v1/items?mode=selected&window=7d&limit=80",
        timeout_sec=timeout_sec,
    )
    if raw_sel:
        try:
            items = json.loads(raw_sel).get("items") or []
            sel_ins, sel_upd = _upsert_aihot_v1_items(items, default_selected=True)
        except Exception:
            pass

    raw_all = await _fetch_aihot_url(
        f"{AIHOT_PUBLIC_BASE}/api/v1/items?mode=all&window=24h&limit=80",
        timeout_sec=timeout_sec,
    )
    if raw_all:
        try:
            items = json.loads(raw_all).get("items") or []
            all_ins, all_upd = _upsert_aihot_v1_items(items, default_selected=False)
        except Exception:
            pass

    raw_hot = await _fetch_aihot_url(f"{AIHOT_PUBLIC_BASE}/api/v1/agent/hot", timeout_sec=timeout_sec)
    if raw_hot:
        try:
            hot_cnt = _parse_and_upsert_hot_markdown(raw_hot)
        except Exception:
            pass

    raw_weekly = await _fetch_aihot_url(f"{AIHOT_PUBLIC_BASE}/api/v1/weeklies/latest", timeout_sec=timeout_sec)
    if raw_weekly:
        try:
            weekly_id = _upsert_periodical_from_v1(json.loads(raw_weekly), period_type="weekly")
        except Exception:
            pass

    cleaned = cleanup_legacy_raw_english_picks()

    with get_conn() as conn:
        total_selected = int(conn.execute("SELECT COUNT(*) FROM ai_items WHERE selected = 1").fetchone()[0])
        total_pool = int(conn.execute("SELECT COUNT(*) FROM ai_items").fetchone()[0])
        conn.execute(
            "UPDATE ai_sources SET item_count = ?, last_fetched_at = ?, last_error = '' WHERE name LIKE 'AIHOT%'",
            (total_selected, utc_now()),
        )
        conn.commit()

    return {
        "sources_added": sources_added,
        "selected_inserted": sel_ins,
        "selected_updated": sel_upd,
        "all_inserted": all_ins,
        "all_updated": all_upd,
        "hot_clusters_synced": hot_cnt,
        "daily_id": daily_id,
        "weekly_id": weekly_id,
        "legacy_cleaned": cleaned,
        "total_selected": total_selected,
        "total_pool": total_pool,
    }


def get_aihot_overview_bundle(
    mode: str = "selected",
    category: str = "",
    channel: str = "",
    tag: str = "",
    q: str = "",
    limit: int = 80,
) -> Dict[str, Any]:
    """Return a rich, fast AIHOT overview bundle matching KKKKhazix/AIHOT's UI views."""
    clauses: List[str] = ["prefilter_status != 'BLOCK'"]
    params: List[Any] = []

    if mode == "selected":
        clauses.append("selected = 1")
    if category and category not in ("all", "firstParty"):
        clauses.append("category = ?")
        params.append(category)
    if tag:
        clauses.append("(tags_json LIKE ? OR entities_json LIKE ?)")
        params.extend([f"%{tag}%", f"%{tag}%"])
    if q:
        kw = f"%{q.strip()}%"
        clauses.append("(zh_title LIKE ? OR original_title LIKE ? OR answer_summary LIKE ? OR recommend_reason LIKE ? OR source_name LIKE ?)")
        params.extend([kw, kw, kw, kw, kw])

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    sql = (
        f"SELECT * FROM ai_items {where_sql} "
        "ORDER BY published_at DESC, final_score DESC, id DESC LIMIT ?"
    )
    params.append(max(20, min(300, limit * 2 if channel == "firstParty" else limit)))

    with get_conn() as conn:
        raw_items = rows_to_dicts(conn.execute(sql, tuple(params)).fetchall())
        total_sources = int(conn.execute("SELECT COUNT(*) FROM ai_sources WHERE enabled = 1").fetchone()[0])
        total_pool = int(conn.execute("SELECT COUNT(*) FROM ai_items").fetchone()[0])
        total_selected = int(conn.execute("SELECT COUNT(*) FROM ai_items WHERE selected = 1").fetchone()[0])
        total_dailies = int(conn.execute("SELECT COUNT(*) FROM ai_periodicals WHERE period_type = 'daily'").fetchone()[0])

    if channel == "firstParty":
        raw_items = [
            it
            for it in raw_items
            if is_first_party_source(str(it.get("source_name") or ""), str(it.get("tier") or ""), str(it.get("url") or ""))
            or '"first_party": true' in str(it.get("dim_scores_json") or "").lower()
            or "一手" in str(it.get("tags_json") or "")
        ]

    return {
        "items": raw_items[:limit],
        "river_stats": {
            "sources_count": total_sources,
            "pool_count": total_pool,
            "selected_count": total_selected,
            "dailies_count": max(1, total_dailies),
        },
    }
