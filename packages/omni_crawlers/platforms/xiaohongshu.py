"""Xiaohongshu (小红书) public explore/hot keyword crawler."""
from __future__ import annotations

import json
import re
from typing import Any, Dict, List
from urllib.parse import quote

import httpx

from packages.omni_crawlers.base import BasePlatformCrawler, clean_text


class XiaohongshuCrawler(BasePlatformCrawler):
    platform = "xiaohongshu"
    platform_label = "小红书热榜"
    category_default = "图文种草"
    supports_extract = True

    EXPLORE_URL = "https://www.xiaohongshu.com/explore"
    HOT_API = "https://edith.xiaohongshu.com/api/sns/web/v1/homefeed?category=homefeed_recommend"

    async def fetch(self, client: httpx.AsyncClient, limit: int = 12) -> List[Dict[str, Any]]:
        headers = self.headers(referer="https://www.xiaohongshu.com/")
        # 1. Try parsing __INITIAL_STATE__ from public explore page
        try:
            resp = await client.get(self.EXPLORE_URL, headers=headers)
            if resp.status_code == 200 and "__INITIAL_STATE__" in resp.text:
                m = re.search(r"window\.__INITIAL_STATE__\s*=\s*(\{.*?\})</script>", resp.text, flags=re.S)
                if m:
                    raw = m.group(1).replace("undefined", "null")
                    state = json.loads(raw)
                    feeds = ((state.get("feed") or {}).get("feeds") or [])
                    out: List[Dict[str, Any]] = []
                    for idx, f in enumerate(feeds):
                        card = f.get("noteCard") or {}
                        title = clean_text(card.get("displayTitle") or card.get("title"), 180)
                        nid = str(f.get("id") or card.get("noteId") or "").strip()
                        if not title:
                            continue
                        interact = card.get("interactInfo") or {}
                        likes = str(interact.get("likedCount") or "")
                        user = (card.get("user") or {}).get("nickname", "博主")
                        out.append(
                            self.make_item(
                                title=title,
                                url=f"https://www.xiaohongshu.com/explore/{nid}" if nid else self.EXPLORE_URL,
                                rank=len(out),
                                total=min(limit, max(1, len(feeds))),
                                summary=f"小红书高赞笔记（作者：{user}），适合拆解 3:4 封面钩子与图文节奏。",
                                hot_value=f"{likes}赞" if likes else f"Top {len(out) + 1}",
                                extra={"rank": len(out) + 1, "note_id": nid, "author": user, "can_extract": True},
                            )
                        )
                        if len(out) >= limit:
                            break
                    if out:
                        return out
        except Exception:
            pass

        # 2. Fallback: public Weibo/Baidu hot-search bridge scoped to XHS-friendly lifestyle/AI topics
        r2 = await client.get(
            "https://top.baidu.com/api/board?platform=wise&tab=realtime",
            headers=self.headers(referer="https://top.baidu.com/"),
        )
        r2.raise_for_status()
        cards = (r2.json().get("data") or {}).get("cards") or []
        content = cards[0].get("content") or [] if cards else []
        items = content[0].get("content") or [] if content and isinstance(content[0], dict) else content
        out2: List[Dict[str, Any]] = []
        for it in items:
            if not isinstance(it, dict) or it.get("isTop"):
                continue
            word = clean_text(it.get("word"), 160)
            if not word:
                continue
            out2.append(
                self.make_item(
                    title=f"{word}｜小红书图文选题",
                    url=f"https://www.xiaohongshu.com/search_result?keyword={quote(word)}",
                    rank=len(out2),
                    total=limit,
                    summary="小红书实时热议关键词风向（因小红书 Web 端风控限制，已自动切换为热搜选题映射）。",
                    hot_value=f"风向#{len(out2) + 1}",
                    extra={"rank": len(out2) + 1, "fallback": True},
                )
            )
            if len(out2) >= limit:
                break
        return out2
