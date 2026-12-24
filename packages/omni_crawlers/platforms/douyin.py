"""Douyin (抖音) real-time hotsearch billboard crawler."""
from __future__ import annotations

from typing import Any, Dict, List
from urllib.parse import quote

import httpx

from packages.omni_crawlers.base import BasePlatformCrawler, format_wan


class DouyinCrawler(BasePlatformCrawler):
    platform = "douyin"
    platform_label = "抖音热搜"
    category_default = "短视频热点"
    supports_extract = True

    ENDPOINT = "https://www.iesdouyin.com/web/api/v2/hotsearch/billboard/word/"

    async def fetch(self, client: httpx.AsyncClient, limit: int = 15) -> List[Dict[str, Any]]:
        resp = await client.get(self.ENDPOINT, headers=self.headers(referer="https://www.douyin.com/"))
        resp.raise_for_status()
        data = resp.json()
        words = (data.get("word_list") or [])[:limit]
        out: List[Dict[str, Any]] = []
        for idx, w in enumerate(words):
            title = str(w.get("word") or "").strip()
            if not title:
                continue
            hv = int(w.get("hot_value") or 0)
            out.append(
                self.make_item(
                    title=title,
                    url=f"https://www.douyin.com/search/{quote(title)}",
                    rank=idx,
                    total=len(words),
                    summary=f"抖音实时热榜第 {idx + 1} 名，热度指数 {hv:,}，适合切入反共识快评与痛点情绪共鸣。",
                    hot_value=format_wan(hv),
                    score_boost=2,
                    extra={
                        "rank": idx + 1,
                        "raw_hot": hv,
                        "label": w.get("label", 0),
                        "sentence_id": w.get("sentence_id", ""),
                    },
                )
            )
        return out
