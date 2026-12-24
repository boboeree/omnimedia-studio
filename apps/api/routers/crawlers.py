"""Omni-platform 16-source trend radar & arbitrary URL/WeChat fulltext scraper router."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException

from apps.api.schemas import CrawlerRefreshRequest, ScrapeUrlRequest
from packages.core.database import get_conn
from packages.omni_crawlers import facade as crawlers

router = APIRouter(prefix="/api/crawlers", tags=["crawlers"])


@router.get("/platforms")
async def get_platforms() -> dict[str, Any]:
    platforms = []
    for p in crawlers.list_platforms():
        item = dict(p)
        item["key"] = item.get("platform") or item.get("key")
        item["name"] = item.get("platform_label") or item.get("name") or item["key"]
        platforms.append(item)
    return {"platforms": platforms, "items": platforms, "count": len(platforms)}


@router.get("/trends")
async def get_trends(platform: str = "", q: str = "", limit: int = 120) -> dict[str, Any]:
    trends = crawlers.list_trends(platform=platform or None, query=q or None, limit=limit)
    return {"trends": trends, "items": trends, "count": len(trends)}


@router.post("/refresh")
async def refresh_trends(body: CrawlerRefreshRequest | None = None) -> dict[str, Any]:
    req = body or CrawlerRefreshRequest()
    stats = await crawlers.crawl_all_platforms(
        platforms=req.platforms,
        per_platform_limit=req.per_platform_limit,
        timeout_sec=req.timeout_sec,
    )
    return {"ok": True, **stats}


@router.get("/scraped")
async def get_scraped(limit: int = 40) -> dict[str, Any]:
    articles = crawlers.list_scraped_articles(limit=limit)
    return {"articles": articles, "scraped": articles, "items": articles, "count": len(articles)}


@router.post("/scrape")
async def scrape_url(body: ScrapeUrlRequest) -> dict[str, Any]:
    url = body.url.strip()
    if not url.startswith(("http://", "https://")):
        raise HTTPException(status_code=400, detail="请输入有效的 http/https 链接")
    try:
        art = await crawlers.scrape_article(url=url, timeout_sec=body.timeout_sec)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"抓取正文失败：{exc}") from exc
    return {"ok": True, "article": art, **art}


@router.delete("/scraped/{scraped_id}")
async def delete_scraped(scraped_id: int) -> dict[str, Any]:
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM scraped_articles WHERE id = ?", (int(scraped_id),))
        conn.commit()
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail=f"未找到抓取文章 #{scraped_id}")
    return {"ok": True, "deleted": int(scraped_id)}
