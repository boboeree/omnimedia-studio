"""V2EX hot topics JSON API crawler."""
from __future__ import annotations

from typing import Any, Dict, List

import httpx

from packages.omni_crawlers.base import BasePlatformCrawler, clean_text


class V2exCrawler(BasePlatformCrawler):
    platform = "v2ex"
    platform_label = "V2EX 热议"
    category_default = "科技职场"

    ENDPOINT = "https://www.v2ex.com/api/topics/hot.json"

    async def fetch(self, client: httpx.AsyncClient, limit: int = 15) -> List[Dict[str, Any]]:
        resp = await client.get(self.ENDPOINT, headers=self.headers(referer="https://www.v2ex.com/"))
        resp.raise_for_status()
        items = (resp.json() or [])[:limit]
        out: List[Dict[str, Any]] = []
        for idx, it in enumerate(items):
            title = clean_text(it.get("title"), 200)
            if not title:
                continue
            replies = int(it.get("replies") or 0)
            node = str((it.get("node") or {}).get("title") or "")
            summary = clean_text(it.get("content"), 240) or f"程序员社区高密度讨论贴，已有 {replies} 条回复。"
            out.append(
                self.make_item(
                    title=title,
                    url=str(it.get("url") or "https://www.v2ex.com/"),
                    rank=idx,
                    total=len(items),
                    summary=summary,
                    hot_value=f"{replies}回复",
                    score_boost=-1,
                    extra={"rank": idx + 1, "node": node, "replies": replies},
                )
            )
        return out
