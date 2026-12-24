"""WeChat MP (公众号) article scraper & trend seed crawler.

Provides :func:`scrape_article_url` to fetch any ``mp.weixin.qq.com/s/...`` or
generic HTML article URL, convert ``#js_content`` (or semantic body) into clean
Markdown with extracted image links, and persist it into ``scraped_articles``.
"""
from __future__ import annotations

import json
import re
from typing import Any, Dict, List
from urllib.parse import quote

import httpx

from packages.aihot_engine.ingest.fulltext import fetch_fulltext_markdown_async
from packages.core.database import get_conn, rows_to_dicts, utc_now
from packages.omni_crawlers.base import BasePlatformCrawler, clean_text


def _table_columns(conn: Any, table: str) -> set[str]:
    return {str(r[1]) for r in conn.execute(f"PRAGMA table_info({table})").fetchall()}


async def scrape_article_url(url: str, timeout_sec: float = 15.0) -> Dict[str, Any]:
    """Fetch a WeChat MP or generic web article and store Markdown + images in ``scraped_articles``."""
    target = (url or "").strip()
    if not target.startswith(("http://", "https://")):
        raise ValueError(f"Invalid article URL: {url!r}")

    extracted = await fetch_fulltext_markdown_async(target, timeout_sec=timeout_sec)
    is_wechat = "mp.weixin.qq.com" in target.lower()
    platform = "wechat_mp" if is_wechat else "web"
    title = str(extracted.get("title") or target)[:240]
    author = str(extracted.get("author") or ("公众号" if is_wechat else "Web"))[:120]
    content_md = str(extracted.get("markdown") or "")
    images = extracted.get("images") or []
    plain_text = clean_text(re.sub(r"[#>*`!\[\]()]+", " ", content_md), 12000)
    summary = plain_text[:300]
    now = utc_now()

    record_id: int | None = None
    with get_conn() as conn:
        cols = _table_columns(conn, "scraped_articles")
        payload: Dict[str, Any] = {
            "url": target,
            "title": title,
            "author": author,
            "source_name": "微信公众号" if is_wechat else "Web",
            "published_at": str(extracted.get("published_at") or now),
            "markdown_content": content_md,
            "plain_text": plain_text,
            "images_json": json.dumps(images, ensure_ascii=False),
            "word_count": len(content_md),
            "metadata_json": json.dumps(
                {"platform": platform, "extractor": str(extracted.get("extractor") or "bs4"), "summary": summary},
                ensure_ascii=False,
            ),
            "created_at": now,
        }
        valid = {k: v for k, v in payload.items() if k in cols}
        existing = conn.execute("SELECT id FROM scraped_articles WHERE url = ? LIMIT 1", (target,)).fetchone()
        if existing:
            record_id = int(existing[0])
            up = {k: v for k, v in valid.items() if k not in ("url", "created_at")}
            if up:
                set_sql = ", ".join(f"{k} = ?" for k in up)
                conn.execute(f"UPDATE scraped_articles SET {set_sql} WHERE id = ?", (*up.values(), record_id))
        else:
            cur = conn.execute(
                f"INSERT INTO scraped_articles ({', '.join(valid.keys())}) VALUES ({', '.join('?' for _ in valid)})",
                tuple(valid.values()),
            )
            record_id = int(cur.lastrowid)
        conn.commit()

    return {
        "id": record_id,
        "url": target,
        "platform": platform,
        "title": title,
        "author": author,
        "summary": summary,
        "markdown_content": content_md,
        "images": images,
        "word_count": len(content_md),
        "extractor": extracted.get("extractor", "bs4"),
        "published_at": extracted.get("published_at") or now,
    }


def list_scraped_articles(limit: int = 30) -> List[Dict[str, Any]]:
    with get_conn() as conn:
        rows = conn.execute("SELECT * FROM scraped_articles ORDER BY id DESC LIMIT ?", (int(limit),)).fetchall()
    return rows_to_dicts(rows)


class WechatArticleCrawler(BasePlatformCrawler):
    platform = "wechat_article"
    platform_label = "公众号热文"
    category_default = "图文长文"

    # Public Sogou WeChat hot AI keyword search HTML (gracefully degrades if rate-limited)
    SEARCH_URL = "https://weixin.sogou.com/weixin?type=2&query={q}"

    async def fetch(self, client: httpx.AsyncClient, limit: int = 10) -> List[Dict[str, Any]]:
        resp = await client.get(
            self.SEARCH_URL.format(q=quote("AI大模型")),
            headers=self.headers(referer="https://weixin.sogou.com/"),
        )
        resp.raise_for_status()
        from bs4 import BeautifulSoup

        soup = BeautifulSoup(resp.text, "html.parser")
        out: List[Dict[str, Any]] = []
        nodes = soup.select(".news-list li")
        for idx, li in enumerate(nodes[:limit]):
            a = li.select_one("h3 a")
            if not a:
                continue
            title = clean_text(a.get_text(" ", strip=True), 200)
            href = str(a.get("href") or "").strip()
            if href.startswith("/"):
                href = "https://weixin.sogou.com" + href
            p = li.select_one("p.txt-info")
            summary = clean_text(p.get_text(" ", strip=True) if p else "", 240)
            account_el = li.select_one(".s-p a, .all-time-y2")
            account = clean_text(account_el.get_text(" ", strip=True) if account_el else "公众号", 40)
            if not title or not href:
                continue
            out.append(
                self.make_item(
                    title=title,
                    url=href,
                    rank=idx,
                    total=max(1, min(limit, len(nodes))),
                    summary=summary or f"来自公众号「{account}」的 AI 热点长文，支持粘贴原链接一键抓取正文。",
                    hot_value=account,
                    extra={"rank": idx + 1, "account": account, "can_scrape": True},
                )
            )
        return out
