"""Generates RSS 2.0 feeds (``selected.xml``, ``daily.xml``) and ``llms.txt``."""
from __future__ import annotations

import html
from datetime import datetime, timezone
from email.utils import format_datetime
from typing import Any, Dict, List

from packages.aihot_engine.periodicals.compiler import list_periodicals
from packages.core.database import get_conn, rows_to_dicts


def _rfc822(raw_ts: str | None) -> str:
    if not raw_ts:
        return format_datetime(datetime.now(timezone.utc))
    s = str(raw_ts).strip().replace("Z", "+00:00")
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d"):
        try:
            dt = datetime.strptime(s[:19], fmt).replace(tzinfo=timezone.utc)
            return format_datetime(dt)
        except Exception:
            continue
    return format_datetime(datetime.now(timezone.utc))


def _xml_escape(text: Any) -> str:
    return html.escape(str(text or ""), quote=True)


def _build_rss(
    title: str,
    link: str,
    description: str,
    entries: List[Dict[str, Any]],
) -> str:
    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<rss version="2.0">',
        "  <channel>",
        f"    <title>{_xml_escape(title)}</title>",
        f"    <link>{_xml_escape(link)}</link>",
        f"    <description>{_xml_escape(description)}</description>",
        "    <language>zh-CN</language>",
        f"    <lastBuildDate>{format_datetime(datetime.now(timezone.utc))}</lastBuildDate>",
    ]
    for e in entries:
        lines.extend(
            [
                "    <item>",
                f"      <title>{_xml_escape(e['title'])}</title>",
                f"      <link>{_xml_escape(e['link'])}</link>",
                f"      <guid isPermaLink=\"true\">{_xml_escape(e['link'])}</guid>",
                f"      <pubDate>{_rfc822(e.get('pub_date'))}</pubDate>",
                f"      <category>{_xml_escape(e.get('category', 'ai'))}</category>",
                f"      <description>{_xml_escape(e['description'])}</description>",
                "    </item>",
            ]
        )
    lines.extend(["  </channel>", "</rss>"])
    return "\n".join(lines)


def generate_selected_rss(
    base_url: str = "http://localhost:8000",
    limit: int = 40,
) -> str:
    """Build RSS 2.0 XML for selected high-signal AI items (``selected.xml``)."""
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM ai_items WHERE selected = 1 ORDER BY published_at DESC, final_score DESC LIMIT ?",
            (int(limit),),
        ).fetchall()
        if not rows:
            rows = conn.execute(
                "SELECT * FROM ai_items WHERE prefilter_status != 'BLOCK' ORDER BY final_score DESC, id DESC LIMIT ?",
                (int(limit),),
            ).fetchall()
    items = rows_to_dicts(rows)
    entries = []
    for it in items:
        title = str(it.get("zh_title") or it.get("original_title") or "AI Update")
        summary = str(it.get("answer_summary") or it.get("raw_summary") or "")
        tip = str(it.get("recommend_reason") or "")
        src = str(it.get("source_name") or "")
        score = int(it.get("final_score") or 0)
        desc = f"[{src} · {score}分] {summary}"
        if tip:
            desc += f" | 创作切入：{tip}"
        entries.append(
            {
                "title": title,
                "link": str(it.get("url") or base_url),
                "pub_date": str(it.get("published_at") or it.get("created_at") or ""),
                "category": str(it.get("category") or "industry"),
                "description": desc,
            }
        )
    return _build_rss(
        title="OmniMedia Studio · 精选 AI 情报流",
        link=base_url.rstrip("/") + "/",
        description="高信噪比 AI 模型发布、开源项目、论文与工程实践精选。",
        entries=entries,
    )


def generate_daily_rss(
    base_url: str = "http://localhost:8000",
    limit: int = 20,
) -> str:
    """Build RSS 2.0 XML for compiled daily periodicals (``daily.xml``)."""
    periodicals = list_periodicals(period_type="daily", limit=limit)
    entries = [
        {
            "title": str(p.get("title") or "AI 情报日报"),
            "link": f"{base_url.rstrip('/')}/api/aihot/periodicals/{p.get('id', '')}",
            "pub_date": str(p.get("created_at") or ""),
            "category": "daily-digest",
            "description": str(p.get("lead_summary") or "") + "\n\n" + str(p.get("markdown_content") or "")[:1200],
        }
        for p in periodicals
    ]
    return _build_rss(
        title="OmniMedia Studio · AI 情报日报",
        link=base_url.rstrip("/") + "/",
        description="每日自动编译的结构化 AI 情报简报。",
        entries=entries,
    )


def generate_llms_txt(
    base_url: str = "http://localhost:8000",
    limit: int = 25,
) -> str:
    """Build an agent-friendly ``llms.txt`` summary of feeds and latest selected signals."""
    root = base_url.rstrip("/")
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM ai_items WHERE selected = 1 ORDER BY published_at DESC, final_score DESC LIMIT ?",
            (int(limit),),
        ).fetchall()
        if not rows:
            rows = conn.execute(
                "SELECT * FROM ai_items WHERE prefilter_status != 'BLOCK' ORDER BY final_score DESC, id DESC LIMIT ?",
                (int(limit),),
            ).fetchall()
        clusters = rows_to_dicts(
            conn.execute("SELECT * FROM ai_clusters ORDER BY heat_score DESC LIMIT 10").fetchall()
        )
    items = rows_to_dicts(rows)

    lines = [
        "# OmniMedia Studio — AI Intelligence Feed",
        "",
        "> High-signal Chinese & English AI intelligence curated via prefilter, dual independent 5-dim scoring, anti-hallucination entity checks, and 48h decay event clustering.",
        "",
        "## Feeds & Endpoints",
        f"- [Selected AI Signals RSS]({root}/api/aihot/feeds/selected.xml): Curated high-score AI news items.",
        f"- [Daily Digest RSS]({root}/api/aihot/feeds/daily.xml): Compiled daily AI intelligence briefings.",
        f"- [Model Leaderboard]({root}/api/aihot/leaderboard): Unified model capability and official API pricing table.",
        "",
        "## Hot Event Clusters",
    ]
    for cl in clusters:
        sc = cl.get("unique_source_count", cl.get("source_count", 1))
        lines.append(
            f"- **{cl.get('title', 'Event')}** (heat {cl.get('heat_score', 0)}, {sc} sources): {cl.get('story_digest', '')}"
        )
    lines.extend(["", "## Latest Selected Items"])
    for it in items:
        title = str(it.get("zh_title") or it.get("original_title") or "")
        url = str(it.get("url") or "")
        summary = str(it.get("answer_summary") or it.get("raw_summary") or "").replace("\n", " ")[:240]
        score = int(it.get("final_score") or 0)
        lines.append(f"- [{title}]({url}) — {score} pts · {it.get('source_name', '')}: {summary}")
    return "\n".join(lines).strip() + "\n"
