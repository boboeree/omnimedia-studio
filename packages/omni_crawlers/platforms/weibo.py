"""Weibo (微博) ``m.weibo.cn`` realtimehot crawler with ``weibo.com/ajax/side/hotSearch`` fallback."""
from __future__ import annotations

from typing import Any, Dict, List
from urllib.parse import quote

import httpx

from packages.omni_crawlers.base import BasePlatformCrawler, clean_text, format_wan


class WeiboCrawler(BasePlatformCrawler):
    platform = "weibo"
    platform_label = "微博热搜"
    category_default = "社交舆情"

    MOBILE_ENDPOINT = "https://m.weibo.cn/api/container/getIndex?containerid=106003type%3D25%26t%3D3%26disable_hot%3D1%26filter_type%3Drealtimehot"
    AJAX_ENDPOINT = "https://weibo.com/ajax/side/hotSearch"

    async def fetch(self, client: httpx.AsyncClient, limit: int = 15) -> List[Dict[str, Any]]:
        # Primary: m.weibo.cn realtimehot container
        try:
            resp = await client.get(
                self.MOBILE_ENDPOINT,
                headers=self.headers(referer="https://m.weibo.cn/", mobile=True),
            )
            if resp.status_code == 200 and "json" in resp.headers.get("content-type", "").lower():
                cards = ((resp.json().get("data") or {}).get("cards") or [])
                card_group = cards[0].get("card_group", []) if cards else []
                out: List[Dict[str, Any]] = []
                for idx, entry in enumerate(card_group):
                    title = clean_text(entry.get("desc"), 180)
                    if not title:
                        continue
                    hv_raw = str(entry.get("desc_extr") or "").strip()
                    hot_val = format_wan(hv_raw) if hv_raw.isdigit() else (hv_raw or f"Top {len(out) + 1}")
                    scheme = str(entry.get("scheme") or f"https://s.weibo.com/weibo?q={quote(title)}")
                    out.append(
                        self.make_item(
                            title=title,
                            url=scheme,
                            rank=len(out),
                            total=limit,
                            summary=f"微博实时热搜榜热点，具备强社交互动与情绪发酵空间（{hot_val}）。",
                            hot_value=hot_val,
                            score_boost=1,
                            extra={"rank": len(out) + 1, "raw_extr": hv_raw, "source": "m.weibo.cn"},
                        )
                    )
                    if len(out) >= limit:
                        break
                if out:
                    return out
        except Exception:
            pass

        # Fallback: desktop ajax hotSearch endpoint
        resp2 = await client.get(self.AJAX_ENDPOINT, headers=self.headers(referer="https://weibo.com/"))
        resp2.raise_for_status()
        realtime = ((resp2.json().get("data") or {}).get("realtime") or [])[:limit]
        out2: List[Dict[str, Any]] = []
        for idx, entry in enumerate(realtime):
            word = clean_text(entry.get("word") or entry.get("note"), 180)
            if not word:
                continue
            num = int(entry.get("num") or 0)
            out2.append(
                self.make_item(
                    title=word,
                    url=f"https://s.weibo.com/weibo?q={quote(word)}",
                    rank=idx,
                    total=len(realtime),
                    summary=f"微博热搜第 {idx + 1} 名（热度 {format_wan(num)}）。",
                    hot_value=format_wan(num),
                    extra={"rank": idx + 1, "num": num, "source": "weibo.com/ajax"},
                )
            )
        return out2
