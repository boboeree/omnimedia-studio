"""GitHub Trending daily HTML crawler with GitHub Search API fallback."""
from __future__ import annotations

import re
from typing import Any, Dict, List

import httpx
from bs4 import BeautifulSoup

from packages.omni_crawlers.base import BasePlatformCrawler, clean_text, format_wan


class GitHubTrendingCrawler(BasePlatformCrawler):
    platform = "github_trending"
    platform_label = "GitHub Trending"
    category_default = "开源热榜"

    TRENDING_URL = "https://github.com/trending?since=daily"
    SEARCH_FALLBACK = "https://api.github.com/search/repositories?q=topic:ai+pushed:>2026-01-01&sort=stars&order=desc&per_page=15"

    async def fetch(self, client: httpx.AsyncClient, limit: int = 15) -> List[Dict[str, Any]]:
        try:
            resp = await client.get(self.TRENDING_URL, headers=self.headers(referer="https://github.com/"))
            if resp.status_code == 200:
                soup = BeautifulSoup(resp.text, "html.parser")
                articles = soup.select("article.Box-row")[:limit]
                out: List[Dict[str, Any]] = []
                for idx, art in enumerate(articles):
                    h2a = art.select_one("h2 a")
                    if not h2a:
                        continue
                    slug = re.sub(r"\s+", "", h2a.get_text(strip=True))
                    href = str(h2a.get("href") or "").strip()
                    if not slug:
                        continue
                    p = art.select_one("p")
                    desc = clean_text(p.get_text(" ", strip=True) if p else "", 240)
                    lang_el = art.select_one("[itemprop='programmingLanguage']")
                    lang = lang_el.get_text(strip=True) if lang_el else ""
                    today_el = art.select_one("span.d-inline-block.float-sm-right")
                    today_stars = clean_text(today_el.get_text(" ", strip=True) if today_el else "", 40)
                    out.append(
                        self.make_item(
                            title=slug,
                            url=f"https://github.com{href}" if href.startswith("/") else f"https://github.com/{slug}",
                            rank=idx,
                            total=len(articles),
                            summary=desc or f"GitHub 今日飙星开源仓库（{lang or 'Multi-lang'}）。",
                            hot_value=today_stars or f"Trending #{idx + 1}",
                            score_boost=2,
                            extra={"rank": idx + 1, "language": lang, "today_stars": today_stars},
                        )
                    )
                if out:
                    return out
        except Exception:
            pass

        r2 = await client.get(
            self.SEARCH_FALLBACK,
            headers={**self.headers(), "Accept": "application/vnd.github+json"},
        )
        r2.raise_for_status()
        items = (r2.json().get("items") or [])[:limit]
        return [
            self.make_item(
                title=str(repo.get("full_name") or ""),
                url=str(repo.get("html_url") or ""),
                rank=idx,
                total=len(items),
                summary=clean_text(repo.get("description"), 240) or "GitHub AI 热门开源仓库。",
                hot_value=f"{format_wan(repo.get('stargazers_count', 0))} stars",
                extra={"rank": idx + 1, "language": repo.get("language", ""), "stars": repo.get("stargazers_count", 0)},
            )
            for idx, repo in enumerate(items)
            if repo.get("full_name")
        ]
