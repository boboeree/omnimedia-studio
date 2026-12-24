"""Sspai (少数派) public article index API crawler."""
from __future__ import annotations

from typing import Any, Dict, List

import httpx

from packages.omni_crawlers.base import BasePlatformCrawler, clean_text


class SspaiCrawler(BasePlatformCrawler):
    platform = "sspai"
    platform_label = "少数派热门"
    category_default = "效率数码"

    ENDPOINT = "https://sspai.com/api/v1/article/index/page/get?limit=20&offset=0&created_at=0"

    async def fetch(self, client: httpx.AsyncClient, limit: int = 15) -> List[Dict[str, Any]]:
        resp = await client.get(self.ENDPOINT, headers=self.headers(referer="https://sspai.com/"))
        resp.raise_for_status()
        items = (resp.json().get("data") or [])[:limit]
        out: List[Dict[str, Any]] = []
        for idx, it in enumerate(items):
            title = clean_text(it.get("title"), 200)
            aid = it.get("id")
            if not title or not aid:
                continue
            likes = int(it.get("like_count") or 0)
            comments = int(it.get("comment_count") or 0)
            author = str((it.get("author") or {}).get("nickname") or "作者")
            summary = clean_text(it.get("summary"), 240) or f"少数派「{author}」精选效率工具与工作流文章。"
            out.append(
                self.make_item(
                    title=title,
                    url=f"https://sspai.com/post/{aid}",
                    rank=idx,
                    total=len(items),
                    summary=summary,
                    hot_value=f"{likes}赞",
                    extra={"rank": idx + 1, "author": author, "likes": likes, "comments": comments},
                )
            )
        return out
