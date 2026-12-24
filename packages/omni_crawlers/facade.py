"""High-level facade for ``packages.omni_crawlers`` consumed by FastAPI routers."""
from __future__ import annotations

from typing import Any, Dict, List, Optional

from packages.omni_crawlers.extractors.bilibili_extractor import extract_bilibili_video
from packages.omni_crawlers.extractors.dewatermark_pro import dewatermark_media_asset
from packages.omni_crawlers.extractors.douyin_extractor import extract_douyin_media
from packages.omni_crawlers.extractors.share_parser import parse_share_text as _parse_share_text
from packages.omni_crawlers.extractors.universal_ytdlp import extract_with_ytdlp
from packages.omni_crawlers.extractors.xhs_extractor import extract_xhs_media
from packages.omni_crawlers.platforms.wechat_article import (
    list_scraped_articles as _list_scraped_articles,
    scrape_article_url,
)
from packages.omni_crawlers.registry import (
    crawl_all,
    crawl_single,
    list_registered_platforms,
    query_trends,
)


def list_platforms() -> List[Dict[str, Any]]:
    return list_registered_platforms()


async def crawl_platform(platform: str, limit: int = 15, timeout_sec: float = 10.0) -> Dict[str, Any]:
    return await crawl_single(platform=platform, limit=limit, timeout_sec=timeout_sec)


async def crawl_all_platforms(
    platforms: Optional[List[str]] = None,
    per_platform_limit: int = 15,
    timeout_sec: float = 10.0,
) -> Dict[str, Any]:
    return await crawl_all(
        platforms=platforms,
        per_platform_limit=per_platform_limit,
        timeout_sec=timeout_sec,
    )


def list_trends(
    platform: Optional[str] = None,
    query: Optional[str] = None,
    limit: int = 80,
) -> List[Dict[str, Any]]:
    return query_trends(platform=platform, query=query, limit=limit)


async def scrape_article(url: str, timeout_sec: float = 15.0) -> Dict[str, Any]:
    return await scrape_article_url(url=url, timeout_sec=timeout_sec)


def list_scraped_articles(limit: int = 30) -> List[Dict[str, Any]]:
    return _list_scraped_articles(limit=limit)


def parse_share_text(raw_text: str) -> Dict[str, str]:
    return _parse_share_text(raw_text)


def extract_media(raw_input: str, max_seconds: int = 25) -> Dict[str, Any]:
    """Dispatch messy share links or URLs to the right platform watermark-free extractor."""
    parsed = _parse_share_text(raw_input)
    platform = parsed.get("platform") or "unknown"
    url = parsed.get("url") or ""
    if platform == "bilibili":
        return extract_bilibili_video(parsed.get("bvid") or url or raw_input, max_seconds=max_seconds)
    if platform == "douyin":
        return extract_douyin_media(url, max_seconds=max_seconds)
    if platform == "xiaohongshu":
        return extract_xhs_media(url, max_seconds=max_seconds)
    if platform in ("tiktok", "youtube", "generic") and url:
        return extract_with_ytdlp(url, platform=platform, max_seconds=max_seconds)
    raise ValueError(f"暂不支持自动解析该链接/文本：{raw_input[:80]!r}")


def dewatermark_asset(
    asset_id: Optional[int] = None,
    input_path: Optional[str] = None,
    *,
    delogo_regions: Optional[List[Dict[str, Any]]] = None,
    auto_cropdetect: bool = True,
    hflip: bool = True,
    apply_eq: bool = True,
    speed: float = 1.02,
    strip_metadata: bool = True,
) -> Dict[str, Any]:
    return dewatermark_media_asset(
        asset_id=asset_id,
        input_path=input_path,
        delogo_regions=delogo_regions,
        auto_cropdetect=auto_cropdetect,
        hflip=hflip,
        apply_eq=apply_eq,
        speed=speed,
        strip_metadata=strip_metadata,
    )


__all__ = [
    "crawl_all_platforms",
    "crawl_platform",
    "dewatermark_asset",
    "extract_media",
    "list_platforms",
    "list_scraped_articles",
    "list_trends",
    "parse_share_text",
    "scrape_article",
]
