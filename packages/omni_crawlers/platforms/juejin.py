"""Juejin (掘金) hot article ranking API crawler."""
from __future__ import annotations

from typing import Any, Dict, List

import httpx

from packages.omni_crawlers.base import BasePlatformCrawler, clean_text, format_wan


class JuejinCrawler(BasePlatformCrawler):
    platform = "juejin"
    platform_label = "掘金热榜"
    category_default = "工程开发"

    ENDPOINT = "https://api.juejin.cn/content_api/v1/content/article_rank?category_id=1&type=hot"

    async def fetch(self, client: httpx.AsyncClient, limit: int = 15) -> List[Dict[str, Any]]:
        resp = await client.get(self.ENDPOINT, headers=self.headers(referer="https://juejin.cn/"))
        resp.raise_for_status()
        items = (resp.json().get("data") or [])[:limit]
        out: List[Dict[str, Any]] = []
        for idx, it in enumerate(items):
            content = it.get("content") or {}
            counter = it.get("content_counter") or {}
            author = (it.get("author") or {}).get("name") or "开发者"
            cid = str(content.get("content_id") or "").strip()
            title = clean_text(content.get("title"), 200)
            if not title or not cid:
                continue
            hot = int(counter.get("hot_rank") or counter.get("view") or 0)
            likes = int(counter.get("like") or 0)
            collect = int(counter.get("collect") or 0)
            out.append(
                self.make_item(
                    title=title,
                    url=f"https://juejin.cn/post/{cid}",
                    rank=idx,
                    total=len(items),
                    summary=f"掘金热门技术长文（作者：{author} · {likes}赞 / {collect}收藏），适合改写为实战清单与架构图卡。",
                    hot_value=f"热度 {format_wan(hot)}" if hot else f"{likes}赞",
                    extra={"rank": idx + 1, "author": author, "likes": likes, "collect": collect, "hot_rank": hot},
                )
            )
        return out
