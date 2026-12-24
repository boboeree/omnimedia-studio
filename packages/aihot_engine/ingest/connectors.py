"""Seven AI intelligence source connectors with per-source fault tolerance.

Supported connectors:
- ``rss``: RSS 2.0 XML (uses ``feedparser`` if installed, else stdlib ElementTree)
- ``atom``: Atom 1.0 XML (arXiv, GitHub releases, HuggingFace, etc.)
- ``web_list``: HTML list scraping via BeautifulSoup link/article extraction
- ``json_api``: Generic JSON APIs (Algolia HN, HuggingFace daily papers, custom APIs)
- ``wechat_mp``: WeChat MP RSSHub / HTML list / single-article feed normalization
- ``x_syndication``: X/Twitter syndication JSON, RSSHub, or Nitter-style RSS feeds
- ``webhook``: Push-based webhook payload ingestion helper
"""
from __future__ import annotations

import asyncio
import html
import json
import re
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from typing import Any, Callable, Dict, List, Optional
from urllib.parse import parse_qsl, urlencode, urljoin, urlsplit, urlunsplit

import httpx
from bs4 import BeautifulSoup

from packages.core.database import get_conn, rows_to_dicts, utc_now

try:
    import feedparser  # type: ignore
except ImportError:  # pragma: no cover
    feedparser = None

UA = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36"
)

DEFAULT_HEADERS = {
    "User-Agent": UA,
    "Accept": "application/rss+xml, application/atom+xml, application/xml, application/json, text/html;q=0.9, */*;q=0.8",
}

_TRACKING_PARAMS = {
    "ref", "spm", "from", "source", "fbclid", "gclid", "igshid", "feature", "si",
}


def normalize_url(raw_url: str) -> str:
    """Strip tracking query params, fragments, and trailing slashes for deduplication."""
    if not raw_url:
        return ""
    u = raw_url.strip()
    if u.startswith("//"):
        u = "https:" + u
    try:
        parts = urlsplit(u)
        if not parts.scheme:
            return u
        clean_q = [
            (k, v)
            for k, v in parse_qsl(parts.query, keep_blank_values=False)
            if not k.lower().startswith("utm_") and k.lower() not in _TRACKING_PARAMS
        ]
        path = parts.path.rstrip("/") or "/"
        if path == "/" and not clean_q:
            path = ""
        return urlunsplit((parts.scheme.lower(), parts.netloc.lower(), path, urlencode(clean_q), ""))
    except Exception:
        return u


def _strip_html(raw: str, max_len: int = 800) -> str:
    if not raw:
        return ""
    text = html.unescape(raw)
    text = re.sub(r"<script[\s\S]*?</script>", " ", text, flags=re.I)
    text = re.sub(r"<style[\s\S]*?</style>", " ", text, flags=re.I)
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text[:max_len]


def _local_tag(tag: str) -> str:
    return tag.split("}", 1)[-1] if "}" in tag else tag


def _parse_datetime_str(raw: str) -> str:
    if not raw:
        return utc_now()
    s = raw.strip()
    # Try ISO 8601
    try:
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
    except Exception:
        pass
    # Try RFC 2822
    try:
        dt = parsedate_to_datetime(s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
    except Exception:
        pass
    return s[:19].replace("T", " ") or utc_now()


def _parse_xml_feed(raw_bytes: bytes, limit: int = 12) -> List[Dict[str, str]]:
    """Parse RSS 2.0 or Atom XML using feedparser when available, else stdlib XML."""
    if feedparser is not None:
        try:
            parsed = feedparser.parse(raw_bytes)
            if parsed.entries:
                out: List[Dict[str, str]] = []
                for entry in parsed.entries[:limit]:
                    title = _strip_html(str(entry.get("title") or ""), 240)
                    url = normalize_url(str(entry.get("link") or ""))
                    if not title or not url:
                        continue
                    summary_raw = str(entry.get("summary") or entry.get("description") or "")
                    content_list = entry.get("content") or []
                    if content_list and isinstance(content_list, list):
                        val = str(content_list[0].get("value") or "")
                        if len(val) > len(summary_raw):
                            summary_raw = val
                    pub_raw = str(entry.get("published") or entry.get("updated") or "")
                    out.append(
                        {
                            "title": title,
                            "url": url,
                            "summary": _strip_html(summary_raw, 1000),
                            "body_original": _strip_html(summary_raw, 4000),
                            "published_at": _parse_datetime_str(pub_raw),
                        }
                    )
                if out:
                    return out
        except Exception:
            pass

    text = raw_bytes.decode("utf-8", errors="ignore").lstrip("\ufeff \t\r\n")
    try:
        root = ET.fromstring(text)
    except ET.ParseError:
        # Clean stray control chars and retry
        cleaned = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", text)
        root = ET.fromstring(cleaned)

    root_name = _local_tag(root.tag).lower()
    items: List[Dict[str, str]] = []

    if root_name == "rss" or root_name == "rdf":
        nodes: List[ET.Element] = []
        for child in root:
            if _local_tag(child.tag).lower() == "channel":
                nodes.extend(list(child))
            elif _local_tag(child.tag).lower() == "item":
                nodes.append(child)
        if not nodes:
            nodes = list(root)
        for node in nodes:
            if _local_tag(node.tag).lower() != "item":
                continue
            title = url = desc = body = pub = ""
            for field in node:
                fn = _local_tag(field.tag).lower()
                val = (field.text or "").strip()
                if fn == "title" and not title:
                    title = val
                elif fn == "link" and not url:
                    url = val or field.attrib.get("href", "").strip()
                elif fn in ("description", "summary") and len(val) > len(desc):
                    desc = val
                elif fn in ("encoded", "content") and len(val) > len(body):
                    body = val
                elif fn in ("pubdate", "date", "published", "updated") and not pub:
                    pub = val
            if title and url:
                raw_long = body if len(body) > len(desc) else desc
                items.append(
                    {
                        "title": _strip_html(title, 240),
                        "url": normalize_url(url),
                        "summary": _strip_html(desc or body, 1000),
                        "body_original": _strip_html(raw_long, 4000),
                        "published_at": _parse_datetime_str(pub),
                    }
                )
            if len(items) >= limit:
                break
    else:
        for node in root.iter():
            if _local_tag(node.tag).lower() != "entry":
                continue
            title = url = desc = body = pub = ""
            for field in node:
                fn = _local_tag(field.tag).lower()
                val = (field.text or "").strip()
                if fn == "title" and not title:
                    title = val
                elif fn == "link":
                    href = field.attrib.get("href", "").strip() or val
                    rel = field.attrib.get("rel", "alternate")
                    if href and (not url or rel == "alternate"):
                        url = href
                elif fn == "summary" and len(val) > len(desc):
                    desc = val
                elif fn == "content" and len(val) > len(body):
                    body = val
                elif fn in ("published", "updated") and not pub:
                    pub = val
            if title and url:
                raw_long = body if len(body) > len(desc) else desc
                items.append(
                    {
                        "title": _strip_html(title, 240),
                        "url": normalize_url(url),
                        "summary": _strip_html(desc or body, 1000),
                        "body_original": _strip_html(raw_long, 4000),
                        "published_at": _parse_datetime_str(pub),
                    }
                )
            if len(items) >= limit:
                break
    return items


def _parse_json_items(data: Any, base_url: str, limit: int = 12) -> List[Dict[str, str]]:
    """Normalize common JSON API shapes (HN Algolia, HF daily papers, generic lists)."""
    records: List[Any] = []
    if isinstance(data, list):
        records = data
    elif isinstance(data, dict):
        for key in ("hits", "items", "articles", "data", "results", "entries", "posts"):
            val = data.get(key)
            if isinstance(val, list):
                records = val
                break
        if not records and isinstance(data.get("data"), dict):
            for key in ("list", "items", "records"):
                val = data["data"].get(key)
                if isinstance(val, list):
                    records = val
                    break

    out: List[Dict[str, str]] = []
    for rec in records[:limit]:
        if not isinstance(rec, dict):
            continue
        # HuggingFace daily papers shape: {"paper": {"id", "title", "summary", "publishedAt"}}
        if isinstance(rec.get("paper"), dict):
            p = rec["paper"]
            pid = str(p.get("id") or "").strip()
            title = _strip_html(str(p.get("title") or rec.get("title") or ""), 240)
            url = normalize_url(
                f"https://huggingface.co/papers/{pid}" if pid else str(rec.get("url") or "")
            )
            summary = _strip_html(str(p.get("summary") or rec.get("summary") or ""), 1000)
            pub = _parse_datetime_str(str(p.get("publishedAt") or rec.get("publishedAt") or ""))
            upvotes = p.get("upvotes") or rec.get("numComments") or 0
            if title and url:
                out.append(
                    {
                        "title": title,
                        "url": url,
                        "summary": f"{summary[:800]} (HF upvotes: {upvotes})" if upvotes else summary,
                        "body_original": summary,
                        "published_at": pub,
                    }
                )
            continue

        title = _strip_html(
            str(rec.get("title") or rec.get("name") or rec.get("headline") or rec.get("text") or ""),
            240,
        )
        raw_url = str(rec.get("url") or rec.get("link") or rec.get("html_url") or rec.get("permalink") or "")
        if not raw_url and rec.get("objectID"):
            raw_url = f"https://news.ycombinator.com/item?id={rec['objectID']}"
        if raw_url and not raw_url.startswith("http"):
            raw_url = urljoin(base_url, raw_url)
        url = normalize_url(raw_url)
        if not title or not url:
            continue

        summary = _strip_html(
            str(
                rec.get("summary")
                or rec.get("description")
                or rec.get("excerpt")
                or rec.get("content_text")
                or rec.get("content")
                or ""
            ),
            1000,
        )
        if not summary and ("points" in rec or "num_comments" in rec):
            pts = rec.get("points") or 0
            cmts = rec.get("num_comments") or 0
            summary = f"Community discussion ({pts} points, {cmts} comments): {title}"
        pub = _parse_datetime_str(
            str(
                rec.get("published_at")
                or rec.get("publishedAt")
                or rec.get("created_at")
                or rec.get("date_published")
                or rec.get("date")
                or ""
            )
        )
        out.append(
            {
                "title": title,
                "url": url,
                "summary": summary,
                "body_original": summary,
                "published_at": pub,
            }
        )
    return out


def _extract_source_url(source: Dict[str, Any]) -> str:
    for key in ("url", "feed_url", "feedUrl", "apiUrl", "listUrl", "endpoint", "accountUrl"):
        val = source.get(key)
        if val and str(val).strip():
            return str(val).strip()
    cfg = source.get("config")
    if not isinstance(cfg, dict):
        raw_cfg = source.get("config_json")
        if raw_cfg:
            try:
                cfg = json.loads(str(raw_cfg))
            except Exception:
                cfg = {}
        else:
            cfg = {}
    if isinstance(cfg, dict):
        for key in ("feedUrl", "apiUrl", "url", "listUrl", "endpoint", "accountUrl", "rssUrl", "homepageUrl"):
            val = cfg.get(key)
            if val and str(val).strip():
                return str(val).strip()
    return ""


def _resolve_config_dict(source: Dict[str, Any]) -> Dict[str, Any]:
    cfg = source.get("config")
    if isinstance(cfg, dict):
        return cfg
    raw = source.get("config_json")
    if raw:
        try:
            parsed = json.loads(str(raw))
            return parsed if isinstance(parsed, dict) else {}
        except Exception:
            return {}
    return {}


async def _connect_rss(
    client: httpx.AsyncClient, source: Dict[str, Any], limit: int
) -> List[Dict[str, str]]:
    url = _extract_source_url(source)
    resp = await client.get(url, headers=DEFAULT_HEADERS)
    resp.raise_for_status()
    return _parse_xml_feed(resp.content, limit=limit)


async def _connect_atom(
    client: httpx.AsyncClient, source: Dict[str, Any], limit: int
) -> List[Dict[str, str]]:
    return await _connect_rss(client, source, limit)


async def _connect_json_api(
    client: httpx.AsyncClient, source: Dict[str, Any], limit: int
) -> List[Dict[str, str]]:
    url = _extract_source_url(source)
    resp = await client.get(url, headers={**DEFAULT_HEADERS, "Accept": "application/json"})
    resp.raise_for_status()
    return _parse_json_items(resp.json(), base_url=url, limit=limit)


async def _connect_web_list(
    client: httpx.AsyncClient, source: Dict[str, Any], limit: int
) -> List[Dict[str, str]]:
    url = _extract_source_url(source)
    resp = await client.get(url, headers={"User-Agent": UA, "Accept": "text/html"})
    resp.raise_for_status()
    soup = BeautifulSoup(resp.text, "html.parser")
    cfg = _resolve_config_dict(source)
    selector = str(cfg.get("link_selector") or cfg.get("selector") or "article a[href], h2 a[href], h3 a[href], main a[href]")
    candidates = soup.select(selector)
    if not candidates:
        candidates = soup.find_all("a", href=True)

    base_host = urlsplit(url).netloc.lower()
    seen: set[str] = set()
    out: List[Dict[str, str]] = []
    for a in candidates:
        href = str(a.get("href") or "").strip()
        if not href or href.startswith(("#", "javascript:", "mailto:")):
            continue
        full_url = normalize_url(urljoin(url, href))
        if not full_url or full_url in seen:
            continue
        parsed = urlsplit(full_url)
        if parsed.path in ("", "/"):
            continue
        if base_host and parsed.netloc.lower() != base_host and len(parsed.path) < 12:
            continue
        title = _strip_html(a.get_text(" ", strip=True), 200)
        if len(title) < 12 or title.lower() in {"read more", "learn more", "subscribe", "sign in"}:
            continue
        seen.add(full_url)
        snippet = ""
        parent = a.find_parent(["article", "li", "div"])
        if parent:
            p_tag = parent.find("p")
            if p_tag:
                snippet = _strip_html(p_tag.get_text(" ", strip=True), 500)
        out.append(
            {
                "title": title,
                "url": full_url,
                "summary": snippet or title,
                "body_original": snippet,
                "published_at": utc_now(),
            }
        )
        if len(out) >= limit:
            break
    return out


async def _connect_wechat_mp(
    client: httpx.AsyncClient, source: Dict[str, Any], limit: int
) -> List[Dict[str, str]]:
    """Fetch WeChat MP feeds (RSSHub bridge, JSON mirror, or direct article page)."""
    url = _extract_source_url(source)
    resp = await client.get(url, headers=DEFAULT_HEADERS)
    resp.raise_for_status()
    ctype = resp.headers.get("content-type", "").lower()
    text_head = resp.text[:300].lstrip().lower()
    if "xml" in ctype or text_head.startswith("<?xml") or "<rss" in text_head or "<feed" in text_head:
        return _parse_xml_feed(resp.content, limit=limit)
    if "json" in ctype or text_head.startswith("{") or text_head.startswith("["):
        return _parse_json_items(resp.json(), base_url=url, limit=limit)

    soup = BeautifulSoup(resp.text, "html.parser")
    if "mp.weixin.qq.com/s" in url:
        title_el = soup.select_one("#activity-name") or soup.find("h1")
        title = _strip_html(title_el.get_text(" ", strip=True) if title_el else "", 200) or url
        content_el = soup.select_one("#js_content")
        body = _strip_html(content_el.get_text(" ", strip=True) if content_el else "", 4000)
        return [
            {
                "title": title,
                "url": normalize_url(url),
                "summary": body[:480] or title,
                "body_original": body,
                "published_at": utc_now(),
            }
        ]
    return await _connect_web_list(client, source, limit)


async def _connect_x_syndication(
    client: httpx.AsyncClient, source: Dict[str, Any], limit: int
) -> List[Dict[str, str]]:
    """Support X/Twitter RSSHub/Nitter feeds or syndication JSON endpoints."""
    url = _extract_source_url(source)
    resp = await client.get(url, headers=DEFAULT_HEADERS)
    resp.raise_for_status()
    ctype = resp.headers.get("content-type", "").lower()
    text_head = resp.text[:250].lstrip().lower()
    if "xml" in ctype or text_head.startswith("<?xml") or "<rss" in text_head or "<feed" in text_head:
        return _parse_xml_feed(resp.content, limit=limit)
    if "json" in ctype or text_head.startswith("{") or text_head.startswith("["):
        data = resp.json()
        if isinstance(data, dict) and isinstance(data.get("timeline"), list):
            out: List[Dict[str, str]] = []
            for entry in data["timeline"][:limit]:
                tweet = (entry.get("content") or {}).get("tweet") or entry
                txt = _strip_html(str(tweet.get("full_text") or tweet.get("text") or ""), 400)
                if not txt:
                    continue
                tid = str(tweet.get("id_str") or tweet.get("id") or "")
                screen = str((tweet.get("user") or {}).get("screen_name") or "x")
                t_url = f"https://x.com/{screen}/status/{tid}" if tid else url
                out.append(
                    {
                        "title": txt[:110],
                        "url": normalize_url(t_url),
                        "summary": txt,
                        "body_original": txt,
                        "published_at": _parse_datetime_str(str(tweet.get("created_at") or "")),
                    }
                )
            return out
        return _parse_json_items(data, base_url=url, limit=limit)

    soup = BeautifulSoup(resp.text, "html.parser")
    out_html: List[Dict[str, str]] = []
    for div in soup.select(".tweet-content, [data-testid='tweetText']")[:limit]:
        txt = _strip_html(div.get_text(" ", strip=True), 400)
        if not txt:
            continue
        link_el = div.find_parent().find("a", href=True) if div.find_parent() else None
        link = normalize_url(urljoin(url, str(link_el["href"]))) if link_el else url
        out_html.append(
            {
                "title": txt[:110],
                "url": link,
                "summary": txt,
                "body_original": txt,
                "published_at": utc_now(),
            }
        )
    return out_html


async def _connect_webhook(
    client: httpx.AsyncClient, source: Dict[str, Any], limit: int
) -> List[Dict[str, str]]:
    """Webhook sources are push-driven; return empty list during pull ingestion."""
    _ = (client, source, limit)
    return []


SUPPORTED_CONNECTORS: Dict[str, Callable[..., Any]] = {
    "rss": _connect_rss,
    "atom": _connect_atom,
    "web_list": _connect_web_list,
    "json_api": _connect_json_api,
    "wechat_mp": _connect_wechat_mp,
    "x_syndication": _connect_x_syndication,
    "webhook": _connect_webhook,
}


def _resolve_connector_kind(source: Dict[str, Any]) -> str:
    raw = str(source.get("connector") or source.get("kind") or source.get("source_kind") or "rss").lower().strip()
    aliases = {
        "json": "json_api",
        "api": "json_api",
        "web": "web_list",
        "html": "web_list",
        "scrape": "web_list",
        "wechat": "wechat_mp",
        "mp": "wechat_mp",
        "twitter": "x_syndication",
        "x": "x_syndication",
    }
    kind = aliases.get(raw, raw)
    return kind if kind in SUPPORTED_CONNECTORS else "rss"


def _table_columns(conn: Any, table: str) -> set[str]:
    rows = conn.execute(f"PRAGMA table_info({table})").fetchall()
    return {str(r[1]) for r in rows}


def _insert_raw_items(source: Dict[str, Any], entries: List[Dict[str, str]]) -> int:
    """Insert deduplicated raw entries into ``ai_items`` and return count inserted."""
    if not entries:
        return 0
    source_id = source.get("id")
    source_name = str(source.get("name") or source.get("source_name") or "Unknown Source")
    source_kind = _resolve_connector_kind(source)
    tier = str(source.get("tier") or "T2").upper()
    now = utc_now()
    inserted = 0

    with get_conn() as conn:
        cols = _table_columns(conn, "ai_items")
        for e in entries:
            url = normalize_url(e.get("url", ""))
            title = (e.get("title") or "").strip()
            if not url or not title:
                continue
            exists = conn.execute("SELECT id FROM ai_items WHERE url = ? LIMIT 1", (url,)).fetchone()
            if exists:
                continue
            data: Dict[str, Any] = {
                "source_id": source_id,
                "source_name": source_name,
                "source_kind": source_kind,
                "tier": tier,
                "url": url,
                "original_title": title[:300],
                "zh_title": "",
                "raw_summary": (e.get("summary") or "")[:1200],
                "body_original": (e.get("body_original") or e.get("summary") or "")[:8000],
                "body_zh": "",
                "answer_summary": "",
                "recommend_reason": "",
                "item_type": "",
                "category": "industry",
                "tags_json": "[]",
                "entities_json": "[]",
                "facts_json": "{}",
                "prefilter_status": "PENDING",
                "dim_scores_json": "{}",
                "score_1": 0,
                "score_2": 0,
                "final_score": 0,
                "selected": 0,
                "cluster_id": None,
                "prompt_hash": "",
                "published_at": e.get("published_at") or now,
                "created_at": now,
            }
            valid = {k: v for k, v in data.items() if k in cols}
            keys_sql = ", ".join(valid.keys())
            placeholders = ", ".join("?" for _ in valid)
            conn.execute(f"INSERT INTO ai_items ({keys_sql}) VALUES ({placeholders})", tuple(valid.values()))
            inserted += 1
        conn.commit()
    return inserted


async def fetch_source_entries(
    source: Dict[str, Any],
    limit: int = 10,
    timeout_sec: float = 12.0,
) -> List[Dict[str, str]]:
    """Fetch normalized entries for a single source configuration."""
    url = _extract_source_url(source)
    kind = _resolve_connector_kind(source)
    if kind != "webhook" and not url:
        raise ValueError(f"Source {source.get('name')} has no URL")
    fn = SUPPORTED_CONNECTORS[kind]
    async with httpx.AsyncClient(timeout=timeout_sec, follow_redirects=True) as client:
        return await fn(client, source, limit)


async def ingest_source(
    source: Dict[str, Any],
    limit: int = 10,
    timeout_sec: float = 12.0,
) -> Dict[str, Any]:
    """Ingest one source with error isolation and status tracking."""
    kind = _resolve_connector_kind(source)
    name = str(source.get("name") or source.get("source_name") or "")
    try:
        entries = await fetch_source_entries(source, limit=limit, timeout_sec=timeout_sec)
        inserted = _insert_raw_items(source, entries)
        status = "ok"
        error = ""
    except Exception as exc:
        entries = []
        inserted = 0
        status = "error"
        error = str(exc)[:300]

    sid = source.get("id")
    if sid is not None:
        try:
            with get_conn() as conn:
                scols = _table_columns(conn, "ai_sources")
                updates: List[str] = []
                params: List[Any] = []
                if "last_fetched_at" in scols:
                    updates.append("last_fetched_at = ?")
                    params.append(utc_now())
                if "last_error" in scols:
                    updates.append("last_error = ?")
                    params.append(error)
                if "item_count" in scols:
                    cnt = conn.execute("SELECT COUNT(*) FROM ai_items WHERE source_id = ?", (sid,)).fetchone()[0]
                    updates.append("item_count = ?")
                    params.append(int(cnt))
                if updates:
                    params.append(sid)
                    conn.execute(f"UPDATE ai_sources SET {', '.join(updates)} WHERE id = ?", tuple(params))
                    conn.commit()
        except Exception:
            pass

    return {
        "source_id": sid,
        "source_name": name,
        "connector": kind,
        "status": status,
        "fetched": len(entries),
        "inserted": inserted,
        "error": error,
    }


async def ingest_all_sources(
    enabled_only: bool = True,
    per_source_limit: int = 8,
    max_concurrency: int = 8,
    timeout_sec: float = 10.0,
) -> Dict[str, Any]:
    """Concurrently ingest all configured sources from ``ai_sources``."""
    with get_conn() as conn:
        scols = _table_columns(conn, "ai_sources")
        if enabled_only and "enabled" in scols:
            rows = conn.execute("SELECT * FROM ai_sources WHERE enabled = 1 ORDER BY id ASC").fetchall()
        else:
            rows = conn.execute("SELECT * FROM ai_sources ORDER BY id ASC").fetchall()
    sources = rows_to_dicts(rows)
    sem = asyncio.Semaphore(max(1, max_concurrency))

    async def _run_one(src: Dict[str, Any]) -> Dict[str, Any]:
        async with sem:
            return await ingest_source(src, limit=per_source_limit, timeout_sec=timeout_sec)

    results = await asyncio.gather(*(_run_one(s) for s in sources))
    ok_count = sum(1 for r in results if r["status"] == "ok")
    total_inserted = sum(int(r["inserted"]) for r in results)
    total_fetched = sum(int(r["fetched"]) for r in results)
    return {
        "sources_total": len(sources),
        "sources_ok": ok_count,
        "sources_error": len(sources) - ok_count,
        "fetched": total_fetched,
        "inserted": total_inserted,
        "details": results,
    }


def ingest_webhook_payload(
    payload: Dict[str, Any] | List[Dict[str, Any]],
    source_name: str = "Webhook Push",
    tier: str = "T1_5",
) -> Dict[str, Any]:
    """Synchronously accept push-based webhook items into ``ai_items``."""
    entries = _parse_json_items(payload, base_url="https://webhook.local/", limit=50)
    src = {"id": None, "name": source_name, "connector": "webhook", "tier": tier}
    inserted = _insert_raw_items(src, entries)
    return {"source_name": source_name, "connector": "webhook", "fetched": len(entries), "inserted": inserted}
