"""Toutiao (今日头条) PC hot-board crawler."""
from __future__ import annotations

from typing import Any, Dict, List

import httpx

from packages.omni_crawlers.base import BasePlatformCrawler, clean_text, format_wan


class ToutiaoCrawler(BasePlatformCrawler):
    platform = "toutiao"
    platform_label = "今日头条"
    category_default = "大众民生"

    ENDPOINT = "https://www.toutiao.com/hot-event/hot-board/?origin=toutiao_pc"

    async def fetch(self, client: httpx.AsyncClient, limit: int = 15) -> List[Dict[str, Any]]:
        resp = await client.get(self.ENDPOINT, headers=self.headers(referer="https://www.toutiao.com/"))
        resp.raise_for_status()
        items = (resp.json().get("data") or [])[:limit]
        out: List[Dict[str, Any]] = []
        for idx, it in enumerate(items):
            title = clean_text(it.get("Title"), 200)
            if not title:
                continue
            hv = int(it.get("HotValue") or 0)
            raw_url = str(it.get("Url") or "").split("?")[0]
            out.append(
                self.make_item(
                    title=title,
                    url=raw_url or "https://www.toutiao.com/",
                    rank=idx,
                    total=len(items),
                    summary=f"今日头条热榜第 {idx + 1} 名，具备大众传播与社会情绪讨论基础。",
                    hot_value=format_wan(hv),
                    extra={"rank": idx + 1, "raw_hot": hv, "label": it.get("Label", "")},
                )
            )
        return out
