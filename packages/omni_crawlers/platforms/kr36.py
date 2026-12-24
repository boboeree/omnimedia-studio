"""36Kr (36氪) RSS feed crawler."""
from __future__ import annotations

import xml.etree.ElementTree as ET
from typing import Any, Dict, List

import httpx

from packages.omni_crawlers.base import BasePlatformCrawler, clean_text


class Kr36Crawler(BasePlatformCrawler):
    platform = "kr36"
    platform_label = "36氪快讯"
    category_default = "创投科技"

    ENDPOINT = "https://36kr.com/feed"

    async def fetch(self, client: httpx.AsyncClient, limit: int = 15) -> List[Dict[str, Any]]:
        resp = await client.get(
            self.ENDPOINT,
            headers={**self.headers(referer="https://36kr.com/"), "Accept": "application/rss+xml, application/xml, */*"},
        )
        resp.raise_for_status()
        root = ET.fromstring(resp.content.lstrip(b"\xef\xbb\xbf \t\r\n"))
        items = [el for el in root.iter() if el.tag.split("}")[-1].lower() == "item"][:limit]
        out: List[Dict[str, Any]] = []
        for idx, node in enumerate(items):
            title = link = desc = pub = ""
            for child in node:
                fn = child.tag.split("}")[-1].lower()
                txt = (child.text or "").strip()
                if fn == "title" and not title:
                    title = clean_text(txt, 200)
                elif fn == "link" and not link:
                    link = txt
                elif fn in ("description", "encoded") and len(txt) > len(desc):
                    desc = txt
                elif fn == "pubdate" and not pub:
                    pub = txt
            if not title or not link:
                continue
            out.append(
                self.make_item(
                    title=title,
                    url=link,
                    rank=idx,
                    total=len(items),
                    summary=clean_text(desc, 260) or "36氪科技与创投前沿报道。",
                    hot_value=f"36Kr #{idx + 1}",
                    extra={"rank": idx + 1, "published_at": pub},
                )
            )
        return out
