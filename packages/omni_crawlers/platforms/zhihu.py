"""Zhihu (知乎) topstory hot-list crawler."""
from __future__ import annotations

from typing import Any, Dict, List

import httpx

from packages.omni_crawlers.base import BasePlatformCrawler, clean_text


class ZhihuCrawler(BasePlatformCrawler):
    platform = "zhihu"
    platform_label = "知乎热榜"
    category_default = "深度议题"

    ENDPOINT = "https://api.zhihu.com/topstory/hot-list?limit=20"

    async def fetch(self, client: httpx.AsyncClient, limit: int = 15) -> List[Dict[str, Any]]:
        resp = await client.get(self.ENDPOINT, headers=self.headers(referer="https://www.zhihu.com/hot"))
        resp.raise_for_status()
        items = (resp.json().get("data") or [])[:limit]
        out: List[Dict[str, Any]] = []
        for idx, it in enumerate(items):
            target = it.get("target") or {}
            title = clean_text(target.get("title"), 200)
            if not title:
                continue
            qid = target.get("id") or ""
            excerpt = clean_text(target.get("excerpt"), 240)
            out.append(
                self.make_item(
                    title=title,
                    url=f"https://www.zhihu.com/question/{qid}" if qid else "https://www.zhihu.com/hot",
                    rank=idx,
                    total=len(items),
                    summary=excerpt or "知乎高关注深度议题，适合提炼结构化长文与专业回答。",
                    hot_value=clean_text(it.get("detail_text"), 30) or f"Top {idx + 1}",
                    score_boost=1,
                    extra={
                        "rank": idx + 1,
                        "question_id": qid,
                        "answer_count": int(target.get("answer_count") or 0),
                    },
                )
            )
        return out
