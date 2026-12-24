"""OmniMedia Studio v2 — Multi-platform Trend Crawlers & Watermark-free Media Extractors."""
from __future__ import annotations

from packages.omni_crawlers.facade import (
    crawl_all_platforms,
    crawl_platform,
    dewatermark_asset,
    extract_media,
    list_platforms,
    list_scraped_articles,
    list_trends,
    parse_share_text,
    scrape_article,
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
