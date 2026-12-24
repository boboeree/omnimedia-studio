"""Baidu (百度) realtime hot-search board crawler."""
from __future__ import annotations

from typing import Any, Dict, List
from urllib.parse import quote

import httpx

from packages.omni_crawlers.base import BasePlatformCrawler, clean_text, format_wan


class BaiduCrawler(BasePlatformCrawler):
    platform = "baidu"
    platform_label = "百度热搜"
    category_default = "搜索风向"

    ENDPOINT = "https://top.baidu.com/api/board?platform=wise&tab=realtime"

    async def fetch(self, client: httpx.AsyncClient, limit: int = 15) -> List[Dict[str, Any]]:
        resp = await client.get(self.ENDPOINT, headers=self.headers(referer="https://top.baidu.com/"))
        resp.raise_for_status()
        cards = (resp.json().get("data") or {}).get("cards") or []
        content = cards[0].get("content") or [] if cards else []
        items = content[0].get("content") or [] if content and isinstance(content[0], dict) else content
        out: List[Dict[str, Any]] = []
        for idx, it in enumerate(items):
            if not isinstance(it, dict) or it.get("isTop"):
                continue
            title = clean_text(it.get("word") or it.get("query"), 200)
            if not title:
                continue
            desc = clean_text(it.get("desc"), 240)
            hs = it.get("hotScore") or 0
            out.append(
                self.make_item(
                    title=title,
                    url=str(it.get("url") or f"https://www.baidu.com/s?wd={quote(title)}"),
                    rank=len(out),
                    total=limit,
                    summary=desc or "全网搜索热度飙升关键词，适合布局微信公众号搜索长尾词。",
                    hot_value=format_wan(hs) if hs else f"热搜#{len(out) + 1}",
                    extra={"rank": len(out) + 1, "hot_score": hs},
                )
            )
            if len(out) >= limit:
                break
        return out
