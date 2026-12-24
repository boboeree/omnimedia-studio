"""Bilibili (B站) popular video crawler preserving cached ``cid``, ``bvid``, and ``owner``."""
from __future__ import annotations

from typing import Any, Dict, List

import httpx

from packages.omni_crawlers.base import BasePlatformCrawler, clean_text, format_wan


class BilibiliCrawler(BasePlatformCrawler):
    platform = "bilibili"
    platform_label = "B站热门"
    category_default = "视频爆款"
    supports_extract = True

    ENDPOINT = "https://api.bilibili.com/x/web-interface/popular?ps=20&pn=1"

    async def fetch(self, client: httpx.AsyncClient, limit: int = 15) -> List[Dict[str, Any]]:
        resp = await client.get(self.ENDPOINT, headers=self.headers(referer="https://www.bilibili.com/"))
        resp.raise_for_status()
        data = resp.json()
        items = ((data.get("data") or {}).get("list") or [])[:limit]
        out: List[Dict[str, Any]] = []
        for idx, it in enumerate(items):
            bvid = str(it.get("bvid") or "").strip()
            title = clean_text(it.get("title"), 200)
            if not title or not bvid:
                continue
            stat = it.get("stat") or {}
            views = int(stat.get("view") or 0)
            likes = int(stat.get("like") or 0)
            reply = int(stat.get("reply") or 0)
            owner_obj = it.get("owner") or {}
            owner = str(owner_obj.get("name") or "UP主")
            tname = str(it.get("tname") or "综合")
            desc = clean_text(it.get("desc"), 200) or f"UP主「{owner}」爆款视频，分区：{tname}。"
            out.append(
                self.make_item(
                    title=title,
                    url=f"https://www.bilibili.com/video/{bvid}",
                    rank=idx,
                    total=len(items),
                    summary=desc,
                    hot_value=format_wan(views, "播放"),
                    category=tname,
                    score_boost=1,
                    extra={
                        "rank": idx + 1,
                        "bvid": bvid,
                        "aid": it.get("aid", 0),
                        "cid": int(it.get("cid") or 0),
                        "owner": owner,
                        "owner_mid": owner_obj.get("mid", 0),
                        "views": views,
                        "likes": likes,
                        "reply": reply,
                        "cover": it.get("pic", ""),
                        "duration": int(it.get("duration") or 0),
                        "can_extract": True,
                    },
                )
            )
        return out
