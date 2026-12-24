"""Registry executing all 16 platform crawlers concurrently with SQLite upsert."""
from __future__ import annotations

import asyncio
import json
from typing import Any, Dict, List, Optional

import httpx

from packages.core.database import get_conn, rows_to_dicts, utc_now
from packages.omni_crawlers.base import BasePlatformCrawler
from packages.omni_crawlers.platforms import (
    BaiduCrawler,
    BilibiliCrawler,
    DouyinCrawler,
    GitHubTrendingCrawler,
    HackerNewsCrawler,
    HuggingFacePapersCrawler,
    ITHomeCrawler,
    JuejinCrawler,
    Kr36Crawler,
    SspaiCrawler,
    ToutiaoCrawler,
    V2exCrawler,
    WechatArticleCrawler,
    WeiboCrawler,
    XiaohongshuCrawler,
    ZhihuCrawler,
)

CRAWLERS: Dict[str, BasePlatformCrawler] = {
    c.platform: c
    for c in (
        DouyinCrawler(),
        BilibiliCrawler(),
        WeiboCrawler(),
        ZhihuCrawler(),
        ToutiaoCrawler(),
        BaiduCrawler(),
        WechatArticleCrawler(),
        XiaohongshuCrawler(),
        Kr36Crawler(),
        SspaiCrawler(),
        ITHomeCrawler(),
        JuejinCrawler(),
        V2exCrawler(),
        GitHubTrendingCrawler(),
        HackerNewsCrawler(),
        HuggingFacePapersCrawler(),
    )
}


def _table_columns(conn: Any, table: str) -> set[str]:
    return {str(r[1]) for r in conn.execute(f"PRAGMA table_info({table})").fetchall()}


def upsert_trends(platform: str, items: List[Dict[str, Any]]) -> int:
    """Upsert normalized trend rows into ``omni_trends`` matching exact v2 schema."""
    if not items:
        return 0
    now = utc_now()
    saved = 0
    with get_conn() as conn:
        cols = _table_columns(conn, "omni_trends")
        for idx, it in enumerate(items, start=1):
            title = str(it.get("title") or "").strip()
            url = str(it.get("url") or "").strip()
            if not title:
                continue
            extra_obj = it.get("extra") if isinstance(it.get("extra"), dict) else {}
            extra_obj.setdefault("platform_label", str(it.get("platform_label") or platform))
            extra_json = json.dumps(extra_obj, ensure_ascii=False)
            payload: Dict[str, Any] = {
                "platform": platform,
                "rank": int(extra_obj.get("rank") or idx),
                "title": title[:220],
                "url": url,
                "hot_score": float(it.get("normalized_score") or it.get("hot_score") or 70),
                "hot_label": str(it.get("hot_value") or it.get("hot_label") or ""),
                "category": str(it.get("category") or "综合热点"),
                "summary": str(it.get("summary") or "")[:360],
                "author": str(extra_obj.get("owner") or extra_obj.get("author") or extra_obj.get("account") or ""),
                "cover_url": str(extra_obj.get("cover") or ""),
                "extra_json": extra_json,
                "fetched_at": now,
                "created_at": now,
            }
            valid = {k: v for k, v in payload.items() if k in cols}
            existing = conn.execute(
                "SELECT id FROM omni_trends WHERE platform = ? AND title = ? LIMIT 1",
                (platform, title[:220]),
            ).fetchone()
            if existing:
                update_fields = {k: v for k, v in valid.items() if k not in ("platform", "title", "created_at")}
                if update_fields:
                    set_sql = ", ".join(f"{k} = ?" for k in update_fields)
                    conn.execute(f"UPDATE omni_trends SET {set_sql} WHERE id = ?", (*update_fields.values(), existing[0]))
            else:
                conn.execute(
                    f"INSERT INTO omni_trends ({', '.join(valid.keys())}) VALUES ({', '.join('?' for _ in valid)})",
                    tuple(valid.values()),
                )
            saved += 1
        conn.commit()
    return saved


def list_registered_platforms() -> List[Dict[str, Any]]:
    return [c.meta() for c in CRAWLERS.values()]


async def crawl_single(
    platform: str,
    limit: int = 15,
    timeout_sec: float = 10.0,
) -> Dict[str, Any]:
    crawler = CRAWLERS.get(platform)
    if crawler is None:
        return {"platform": platform, "status": "error", "count": 0, "error": f"Unknown platform: {platform}"}
    try:
        async with httpx.AsyncClient(timeout=timeout_sec, follow_redirects=True) as client:
            items = await asyncio.wait_for(crawler.fetch(client, limit=limit), timeout=timeout_sec + 2.0)
        saved = upsert_trends(platform, items)
        return {
            "platform": platform,
            "platform_label": crawler.platform_label,
            "status": "ok" if items else "empty",
            "count": len(items),
            "saved": saved,
            "error": "",
        }
    except Exception as exc:
        return {
            "platform": platform,
            "platform_label": crawler.platform_label,
            "status": "error",
            "count": 0,
            "saved": 0,
            "error": str(exc)[:260],
        }


async def crawl_all(
    platforms: Optional[List[str]] = None,
    per_platform_limit: int = 15,
    timeout_sec: float = 10.0,
) -> Dict[str, Any]:
    """Run all (or selected) 16 platform crawlers concurrently with per-platform timeouts."""
    targets = [p for p in (platforms or list(CRAWLERS.keys())) if p in CRAWLERS]
    results = await asyncio.gather(
        *(crawl_single(p, limit=per_platform_limit, timeout_sec=timeout_sec) for p in targets)
    )
    ok = sum(1 for r in results if r["status"] == "ok")
    total_saved = sum(int(r.get("saved") or 0) for r in results)
    return {
        "platforms_total": len(targets),
        "platforms_ok": ok,
        "platforms_error": sum(1 for r in results if r["status"] == "error"),
        "total_saved": total_saved,
        "results": list(results),
        "timestamp": utc_now(),
    }


def query_trends(
    platform: Optional[str] = None,
    query: Optional[str] = None,
    limit: int = 80,
) -> List[Dict[str, Any]]:
    clauses: List[str] = []
    params: List[Any] = []
    if platform and platform != "all":
        clauses.append("platform = ?")
        params.append(platform)
    if query:
        like = f"%{query.strip()}%"
        clauses.append("(title LIKE ? OR summary LIKE ?)")
        params.extend([like, like])
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    sql = f"SELECT * FROM omni_trends {where} ORDER BY hot_score DESC, rank ASC, id DESC LIMIT ?"
    params.append(int(limit))
    with get_conn() as conn:
        rows = conn.execute(sql, tuple(params)).fetchall()
    return rows_to_dicts(rows)
