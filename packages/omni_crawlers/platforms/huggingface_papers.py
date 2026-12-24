"""Hugging Face Daily Papers + arXiv cs.AI Atom fallback crawler."""
from __future__ import annotations

import xml.etree.ElementTree as ET
from typing import Any, Dict, List

import httpx

from packages.omni_crawlers.base import BasePlatformCrawler, clean_text


class HuggingFacePapersCrawler(BasePlatformCrawler):
    platform = "huggingface_papers"
    platform_label = "HF 每日论文 / arXiv"
    category_default = "前沿论文"

    HF_ENDPOINT = "https://huggingface.co/api/daily_papers"
    ARXIV_CSAI = "https://export.arxiv.org/api/query?search_query=cat:cs.AI&sortBy=submittedDate&sortOrder=descending&max_results=15"

    async def fetch(self, client: httpx.AsyncClient, limit: int = 15) -> List[Dict[str, Any]]:
        out: List[Dict[str, Any]] = []
        # Primary: Hugging Face Daily Papers API
        try:
            resp = await client.get(self.HF_ENDPOINT, headers=self.headers(referer="https://huggingface.co/papers"))
            if resp.status_code == 200:
                rows = resp.json()
                if isinstance(rows, list):
                    for idx, rec in enumerate(rows[:limit]):
                        p = rec.get("paper") or rec
                        pid = str(p.get("id") or "").strip()
                        title = clean_text(p.get("title") or rec.get("title"), 220)
                        if not title:
                            continue
                        summary = clean_text(p.get("summary") or rec.get("summary"), 300)
                        upvotes = int(p.get("upvotes") or 0)
                        url = f"https://huggingface.co/papers/{pid}" if pid else "https://huggingface.co/papers"
                        out.append(
                            self.make_item(
                                title=title,
                                url=url,
                                rank=idx,
                                total=min(limit, max(1, len(rows))),
                                summary=summary or "Hugging Face 社区高赞 AI 论文。",
                                hot_value=f"{upvotes}赞" if upvotes else f"Paper #{idx + 1}",
                                score_boost=2,
                                extra={
                                    "rank": idx + 1,
                                    "arxiv_id": pid,
                                    "upvotes": upvotes,
                                    "source": "huggingface",
                                },
                            )
                        )
        except Exception:
            pass

        # Supplement or fallback with arXiv cs.AI Atom feed
        if len(out) < min(5, limit):
            try:
                ar = await client.get(self.ARXIV_CSAI, headers=self.headers())
                ar.raise_for_status()
                root = ET.fromstring(ar.content)
                entries = [el for el in root.iter() if el.tag.split("}")[-1].lower() == "entry"]
                for entry in entries:
                    if len(out) >= limit:
                        break
                    title = link = summary = ""
                    for child in entry:
                        fn = child.tag.split("}")[-1].lower()
                        if fn == "title" and not title:
                            title = clean_text(child.text, 220)
                        elif fn == "id" and not link:
                            link = (child.text or "").strip()
                        elif fn == "summary" and not summary:
                            summary = clean_text(child.text, 300)
                    if not title or not link:
                        continue
                    idx = len(out)
                    out.append(
                        self.make_item(
                            title=title,
                            url=link,
                            rank=idx,
                            total=limit,
                            summary=summary or "arXiv cs.AI 最新预印本论文。",
                            hot_value=f"arXiv #{idx + 1}",
                            extra={"rank": idx + 1, "source": "arxiv_cs_ai"},
                        )
                    )
            except Exception:
                pass
        return out
