"""Hacker News AI frontpage crawler using Algolia search API + Firebase fallback."""
from __future__ import annotations

from typing import Any, Dict, List

import httpx

from packages.omni_crawlers.base import BasePlatformCrawler, clean_text


class HackerNewsCrawler(BasePlatformCrawler):
    platform = "hackernews"
    platform_label = "Hacker News"
    category_default = "海外极客"

    ALGOLIA_URL = "https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=20"
    FIREBASE_TOP = "https://hacker-news.firebaseio.com/v0/topstories.json"

    async def fetch(self, client: httpx.AsyncClient, limit: int = 15) -> List[Dict[str, Any]]:
        try:
            resp = await client.get(self.ALGOLIA_URL, headers=self.headers())
            if resp.status_code == 200:
                hits = (resp.json().get("hits") or [])[:limit]
                out: List[Dict[str, Any]] = []
                for idx, h in enumerate(hits):
                    title = clean_text(h.get("title"), 220)
                    oid = str(h.get("objectID") or "")
                    url = str(h.get("url") or f"https://news.ycombinator.com/item?id={oid}")
                    if not title:
                        continue
                    pts = int(h.get("points") or 0)
                    cmts = int(h.get("num_comments") or 0)
                    out.append(
                        self.make_item(
                            title=title,
                            url=url,
                            rank=idx,
                            total=len(hits),
                            summary=f"Hacker News 首页热议（{pts} points / {cmts} 评论），适合提炼海外一线开发者视角。",
                            hot_value=f"{pts} pts",
                            score_boost=1,
                            extra={"rank": idx + 1, "points": pts, "comments": cmts, "object_id": oid},
                        )
                    )
                if out:
                    return out
        except Exception:
            pass

        r2 = await client.get(self.FIREBASE_TOP, headers=self.headers())
        r2.raise_for_status()
        ids = (r2.json() or [])[:limit]
        out2: List[Dict[str, Any]] = []
        for idx, sid in enumerate(ids):
            ir = await client.get(f"https://hacker-news.firebaseio.com/v0/item/{sid}.json", headers=self.headers())
            if ir.status_code != 200:
                continue
            item = ir.json() or {}
            title = clean_text(item.get("title"), 220)
            if not title:
                continue
            pts = int(item.get("score") or 0)
            out2.append(
                self.make_item(
                    title=title,
                    url=str(item.get("url") or f"https://news.ycombinator.com/item?id={sid}"),
                    rank=len(out2),
                    total=len(ids),
                    summary=f"Hacker News 热门讨论（{pts} points）。",
                    hot_value=f"{pts} pts",
                    extra={"rank": len(out2) + 1, "points": pts, "id": sid},
                )
            )
        return out2
