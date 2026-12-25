"""Track 3 Domain Adapters: Crawlers, RSS & Media Harvesting Giants (yt-dlp SDK, Douyin/TikTok API, MediaCrawler Bridge, RSSHub/WeWe-RSS, Crawl4AI/Jina)."""

from __future__ import annotations

import asyncio
import concurrent.futures
import csv
import json
import re
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any, Callable
from urllib.parse import quote

import httpx

from packages.core.config import DATA_DIR
from packages.core.database import utc_now

from .storage import db_cursor, quick_http_socket_reachable


def _run_coro_sync(coro: Any, timeout: float = 14.0) -> Any:
    """Safely run an async coroutine whether or not an event loop is already active."""
    try:
        asyncio.get_running_loop()
        with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
            return pool.submit(asyncio.run, coro).result(timeout=timeout)
    except RuntimeError:
        return asyncio.run(coro)


def _auth_headers(auth_token: str, extra: dict[str, str] | None = None) -> dict[str, str]:
    headers: dict[str, str] = {"Accept": "application/json, application/xml, text/xml, */*"}
    if auth_token:
        headers["Authorization"] = (
            auth_token if auth_token.lower().startswith("bearer ") else f"Bearer {auth_token}"
        )
    if extra:
        headers.update(extra)
    return headers


def _parse_cn_number(raw: Any) -> float:
    """Parse Chinese social metric strings like '1.8w', '3.2万', '12,400' into float."""
    if isinstance(raw, (int, float)):
        return float(raw)
    text = str(raw or "").strip().lower().replace(",", "")
    if not text:
        return 0.0
    mult = 1.0
    if text.endswith(("w", "万")):
        mult = 10000.0
        text = text[:-1].strip()
    elif text.endswith(("k", "千")):
        mult = 1000.0
        text = text[:-1].strip()
    elif text.endswith("亿"):
        mult = 100000000.0
        text = text[:-1].strip()
    match = re.search(r"[-+]?\d*\.?\d+", text)
    return round(float(match.group(0)) * mult, 2) if match else 0.0


def _extract_url_from_payload(payload: dict[str, Any]) -> str:
    for key in ("url", "raw_input", "share_text", "video_url", "target_url"):
        val = payload.get(key)
        if isinstance(val, str) and ("http://" in val or "https://" in val):
            return val.strip()
    for key in ("query", "topic", "prompt"):
        val = payload.get(key)
        if isinstance(val, str) and ("http://" in val or "https://" in val):
            return val.strip()
    return ""


# ==============================================================================
# 9. yt-dlp Native Python SDK (`ytdlp_sdk` — yt-dlp/yt-dlp)
# ==============================================================================
def probe_ytdlp(endpoint_url: str, auth_token: str, timeout_sec: float) -> tuple[bool, str]:
    if endpoint_url.startswith(("http://", "https://")):
        ok_sock, sock_msg = quick_http_socket_reachable(endpoint_url, timeout_sec)
        if not ok_sock:
            return False, sock_msg
        with httpx.Client(timeout=timeout_sec, follow_redirects=True) as client:
            try:
                resp = client.get(endpoint_url, headers=_auth_headers(auth_token))
                if resp.status_code < 400:
                    return True, f"Remote yt-dlp RPC HTTP {resp.status_code}"
            except httpx.HTTPError as exc:
                return False, str(exc)

    from packages.media_harvester.facade import get_ytdlp_diagnostics

    diag = get_ytdlp_diagnostics()
    count = diag.get("extractor_count") or diag.get("extractors_count") or 1800
    ver = diag.get("ytdlp_version") or diag.get("version") or "embedded"
    return False, f"Embedded Python SDK active (yt_dlp {ver}, {count} extractors)"


def invoke_ytdlp_remote(
    action: str,
    endpoint_url: str,
    auth_token: str,
    payload: dict[str, Any],
    timeout_sec: float,
) -> dict[str, Any]:
    if not endpoint_url.startswith(("http://", "https://")):
        raise ConnectionError("ytdlp_sdk uses embedded Python SDK protocol (python://yt_dlp)")

    ok_sock, sock_msg = quick_http_socket_reachable(endpoint_url, timeout_sec)
    if not ok_sock:
        raise ConnectionError(sock_msg)

    with httpx.Client(timeout=max(timeout_sec, 12.0), follow_redirects=True) as client:
        resp = client.post(
            f"{endpoint_url.rstrip('/')}/extract",
            headers=_auth_headers(auth_token, {"Content-Type": "application/json"}),
            json=payload,
        )
        resp.raise_for_status()
        return {"engine": "ytdlp_remote_rpc", "data": resp.json()}


def invoke_ytdlp_native(action: str, payload: dict[str, Any]) -> dict[str, Any]:
    from packages.media_harvester.facade import (
        get_harvester_capabilities,
        harvest_media_url,
        parse_and_route_url,
        probe_media_url,
        search_broll_footage,
    )

    act = (action or "default").strip().lower()
    target_url = _extract_url_from_payload(payload)

    if act in ("harvest_media", "harvest", "download"):
        raw_input = target_url or str(payload.get("raw_input") or "procedural://tech_grid")
        return {
            "engine": "omnimedia_ytdlp_python_sdk",
            **harvest_media_url(
                raw_input=raw_input,
                quality=str(payload.get("quality") or "720p"),
                mode=str(payload.get("mode") or "video"),
                max_seconds=int(payload.get("max_seconds") or 20),
                auto_dewatermark=bool(payload.get("auto_dewatermark", False)),
            ),
        }

    if act == "search_broll":
        query = str(payload.get("query") or payload.get("topic") or "technology studio")
        return {
            "engine": "omnimedia_ytdlp_broll_search",
            **search_broll_footage(query=query, per_page=int(payload.get("limit") or 6)),
        }

    if act in ("probe", "probe_url") and target_url:
        try:
            probed = probe_media_url(target_url, timeout_sec=float(payload.get("timeout_sec") or 12.0))
            return {"engine": "omnimedia_ytdlp_python_sdk", **probed}
        except Exception as exc:
            return {
                "engine": "omnimedia_ytdlp_python_sdk",
                "route": parse_and_route_url(target_url),
                "probe_note": str(exc),
            }

    caps = get_harvester_capabilities()
    return {
        "engine": "omnimedia_ytdlp_python_sdk",
        "ytdlp_version": caps.get("ytdlp_version") or caps.get("version"),
        "extractor_count": caps.get("extractor_count") or 1800,
        "domestic_watermark_free_platforms": caps.get("domestic_watermark_free_platforms", []),
        "features": caps.get("features", {}),
        "storage": caps.get("storage", {}),
    }


# ==============================================================================
# 10. Douyin / TikTok Download API (`douyin_tiktok_api` — Evil0ctal)
# ==============================================================================
def probe_douyin_tiktok(endpoint_url: str, auth_token: str, timeout_sec: float) -> tuple[bool, str]:
    ok_sock, sock_msg = quick_http_socket_reachable(endpoint_url, timeout_sec)
    if not ok_sock:
        return False, sock_msg

    base = endpoint_url.rstrip("/")
    headers = _auth_headers(auth_token)
    with httpx.Client(timeout=timeout_sec, follow_redirects=True) as client:
        for path in ("/docs", "/api/hybrid/video_data?url=https://www.douyin.com", "/"):
            try:
                resp = client.get(f"{base}{path}", headers=headers)
                if resp.status_code < 400:
                    return True, f"Douyin/TikTok API {path.split('?')[0]} -> HTTP {resp.status_code}"
            except httpx.HTTPError:
                continue
    return False, f"Douyin/TikTok API at {base} did not respond"


def invoke_douyin_tiktok_remote(
    action: str,
    endpoint_url: str,
    auth_token: str,
    payload: dict[str, Any],
    timeout_sec: float,
) -> dict[str, Any]:
    ok_sock, sock_msg = quick_http_socket_reachable(endpoint_url, timeout_sec)
    if not ok_sock:
        raise ConnectionError(sock_msg)

    target_url = _extract_url_from_payload(payload)
    if not target_url:
        raise ValueError("Remote Douyin/TikTok API requires a share link or video URL")

    base = endpoint_url.rstrip("/")
    encoded = quote(target_url, safe="")
    api_url = f"{base}/api/hybrid/video_data?url={encoded}&minimal=false"
    with httpx.Client(timeout=max(timeout_sec, 10.0), follow_redirects=True) as client:
        resp = client.get(api_url, headers=_auth_headers(auth_token))
        resp.raise_for_status()
        return {
            "engine": "douyin_tiktok_download_api_remote",
            "endpoint": f"{base}/api/hybrid/video_data",
            "data": resp.json(),
        }


def invoke_douyin_tiktok_native(action: str, payload: dict[str, Any]) -> dict[str, Any]:
    from packages.media_harvester.facade import (
        DOMESTIC_SUPPORTED_PLATFORMS,
        harvest_media_url,
        parse_and_route_url,
        probe_media_url,
    )

    act = (action or "default").strip().lower()
    raw_url = _extract_url_from_payload(payload)
    sample_used = False
    if not raw_url:
        sample_used = True
        topic = str(payload.get("topic") or payload.get("query") or "AI自媒体爆款视频拆解")
        raw_url = f"7.46 复制打开抖音，看看【{topic[:20]}】 https://www.douyin.com/video/7388888888888888888"

    routed = parse_and_route_url(raw_url)
    if not sample_used and act in ("harvest_watermark_free", "harvest", "download"):
        return {
            "engine": "omnimedia_domestic_dewatermark_fallback",
            "route": routed,
            "harvest": harvest_media_url(
                raw_input=raw_url,
                max_seconds=int(payload.get("max_seconds") or 30),
                auto_dewatermark=True,
            ),
        }

    if not sample_used and (act in ("probe_video", "probe") or payload.get("live_probe")):
        try:
            probed = probe_media_url(raw_url, timeout_sec=10.0)
            return {
                "engine": "omnimedia_domestic_dewatermark_fallback",
                "route": routed,
                "probe": probed,
            }
        except Exception as exc:
            return {
                "engine": "omnimedia_domestic_dewatermark_fallback",
                "route": routed,
                "probe_fallback_reason": str(exc),
                "supported_platforms": list(DOMESTIC_SUPPORTED_PLATFORMS),
            }

    return {
        "engine": "omnimedia_domestic_dewatermark_fallback",
        "sample_demo": sample_used,
        "parsed_route": routed,
        "supported_platforms": list(DOMESTIC_SUPPORTED_PLATFORMS),
    }


# ==============================================================================
# 11. MediaCrawler Dataset Bridge (`mediacrawler_bridge` — NanmiCoder/MediaCrawler)
# ==============================================================================
def probe_mediacrawler(endpoint_url: str, auth_token: str, timeout_sec: float) -> tuple[bool, str]:
    if endpoint_url.startswith(("http://", "https://")):
        ok_sock, sock_msg = quick_http_socket_reachable(endpoint_url, timeout_sec)
        if not ok_sock:
            return False, sock_msg
        with httpx.Client(timeout=timeout_sec, follow_redirects=True) as client:
            for path in ("/health", "/api/status", "/"):
                try:
                    resp = client.get(f"{endpoint_url.rstrip('/')}{path}", headers=_auth_headers(auth_token))
                    if resp.status_code < 400:
                        return True, f"MediaCrawler HTTP bridge {path} -> HTTP {resp.status_code}"
                except httpx.HTTPError:
                    continue
        return False, "MediaCrawler HTTP endpoint did not respond"

    import_dir = Path(DATA_DIR) / "mediacrawler_import"
    import_dir.mkdir(parents=True, exist_ok=True)
    batch_files = list(import_dir.glob("*.json")) + list(import_dir.glob("*.jsonl")) + list(import_dir.glob("*.csv"))
    return False, f"Dataset-Bridge ready ({import_dir}, {len(batch_files)} staged files)"


def _load_mediacrawler_records_from_file(file_path: Path) -> list[dict[str, Any]]:
    if not file_path.is_file():
        return []
    suffix = file_path.suffix.lower()
    raw_text = file_path.read_text(encoding="utf-8", errors="replace").strip()
    if not raw_text:
        return []
    if suffix == ".csv":
        reader = csv.DictReader(raw_text.splitlines())
        return [dict(row) for row in reader]
    if suffix == ".jsonl":
        out: list[dict[str, Any]] = []
        for line in raw_text.splitlines():
            line = line.strip()
            if line:
                try:
                    obj = json.loads(line)
                    if isinstance(obj, dict):
                        out.append(obj)
                except json.JSONDecodeError:
                    continue
        return out
    parsed = json.loads(raw_text)
    if isinstance(parsed, list):
        return [x for x in parsed if isinstance(x, dict)]
    if isinstance(parsed, dict):
        items = parsed.get("items") or parsed.get("data") or parsed.get("notes") or []
        return [x for x in items if isinstance(x, dict)]
    return []


def ingest_mediacrawler_records(
    records: list[dict[str, Any]],
    default_platform: str = "xiaohongshu",
) -> dict[str, Any]:
    """Ingest MediaCrawler JSON/CSV social post & comment batches straight into omni_trends and scraped_articles."""
    now = utc_now()
    ingested_trends = 0
    ingested_articles = 0
    platforms_seen: set[str] = set()

    with db_cursor() as cur:
        for idx, rec in enumerate(records, start=1):
            if not isinstance(rec, dict):
                continue
            platform = str(
                rec.get("platform")
                or rec.get("source")
                or rec.get("source_platform")
                or default_platform
            ).strip().lower()
            title = str(
                rec.get("title")
                or rec.get("desc")
                or rec.get("content")
                or rec.get("note_title")
                or ""
            ).strip()
            if not title:
                continue
            short_title = title.splitlines()[0][:110]
            post_id = str(
                rec.get("note_id")
                or rec.get("aweme_id")
                or rec.get("video_id")
                or rec.get("bvid")
                or rec.get("id")
                or f"{idx}"
            )
            url = str(
                rec.get("note_url")
                or rec.get("aweme_url")
                or rec.get("video_url")
                or rec.get("url")
                or f"https://mediacrawler.local/{platform}/{post_id}"
            ).strip()
            author = str(
                rec.get("nickname")
                or rec.get("author")
                or rec.get("user_name")
                or ""
            ).strip()
            likes = _parse_cn_number(
                rec.get("liked_count")
                or rec.get("digg_count")
                or rec.get("like_count")
                or rec.get("hot_score")
                or 0
            )
            comments_cnt = _parse_cn_number(rec.get("comment_count") or rec.get("comments_count") or 0)
            hot_score = round(likes + comments_cnt * 2.5, 2) or float(max(100, 1000 - idx * 10))
            body = str(rec.get("desc") or rec.get("content") or title).strip()
            comments_list = rec.get("comments") or rec.get("top_comments") or []
            if isinstance(comments_list, str):
                try:
                    comments_list = json.loads(comments_list)
                except json.JSONDecodeError:
                    comments_list = [comments_list]

            extra = {
                "source_bridge": "mediacrawler",
                "post_id": post_id,
                "liked_count": likes,
                "comment_count": comments_cnt,
                "top_comments": comments_list[:8] if isinstance(comments_list, list) else [],
            }

            cur.execute(
                """
                INSERT INTO omni_trends (
                    platform, rank, title, url, hot_score, hot_label,
                    category, summary, author, cover_url, extra_json, fetched_at, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(platform, title) DO UPDATE SET
                    url = excluded.url,
                    hot_score = excluded.hot_score,
                    hot_label = excluded.hot_label,
                    summary = excluded.summary,
                    author = excluded.author,
                    extra_json = excluded.extra_json,
                    fetched_at = excluded.fetched_at
                """,
                (
                    platform,
                    idx,
                    short_title,
                    url,
                    hot_score,
                    f"{int(likes)}赞/{int(comments_cnt)}评" if (likes or comments_cnt) else "社媒深爬",
                    str(rec.get("tag_list") or rec.get("category") or "社媒热点")[:40],
                    body[:320],
                    author,
                    str(rec.get("cover_url") or rec.get("image_list", "") or "")[:300],
                    json.dumps(extra, ensure_ascii=False),
                    now,
                    now,
                ),
            )
            ingested_trends += 1
            platforms_seen.add(platform)

            comment_md = ""
            if isinstance(comments_list, list) and comments_list:
                rendered_comments = []
                for c in comments_list[:10]:
                    if isinstance(c, dict):
                        c_user = c.get("nickname") or c.get("author") or "读者"
                        c_txt = c.get("content") or c.get("text") or ""
                        if c_txt:
                            rendered_comments.append(f"- **{c_user}**：{c_txt}")
                    elif isinstance(c, str) and c.strip():
                        rendered_comments.append(f"- {c.strip()}")
                if rendered_comments:
                    comment_md = "\n\n## 高赞评论区舆情\n" + "\n".join(rendered_comments)

            md_doc = f"# {short_title}\n\n{body}{comment_md}".strip()
            cur.execute(
                """
                INSERT INTO scraped_articles (
                    url, title, author, source_name, published_at,
                    markdown_content, plain_text, images_json, word_count,
                    metadata_json, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?)
                ON CONFLICT(url) DO UPDATE SET
                    title = excluded.title,
                    markdown_content = excluded.markdown_content,
                    plain_text = excluded.plain_text,
                    word_count = excluded.word_count,
                    metadata_json = excluded.metadata_json
                """,
                (
                    url,
                    short_title,
                    author,
                    f"MediaCrawler:{platform}",
                    str(rec.get("time") or rec.get("published_at") or now),
                    md_doc,
                    body,
                    len(md_doc),
                    json.dumps(extra, ensure_ascii=False),
                    now,
                ),
            )
            ingested_articles += 1

    return {
        "ingested_trends": ingested_trends,
        "ingested_articles": ingested_articles,
        "platforms": sorted(platforms_seen),
    }


def invoke_mediacrawler_remote(
    action: str,
    endpoint_url: str,
    auth_token: str,
    payload: dict[str, Any],
    timeout_sec: float,
) -> dict[str, Any]:
    if not endpoint_url.startswith(("http://", "https://")):
        raise ConnectionError("MediaCrawler configured as local Dataset-Bridge")

    ok_sock, sock_msg = quick_http_socket_reachable(endpoint_url, timeout_sec)
    if not ok_sock:
        raise ConnectionError(sock_msg)

    base = endpoint_url.rstrip("/")
    with httpx.Client(timeout=max(timeout_sec, 10.0), follow_redirects=True) as client:
        resp = client.post(
            f"{base}/api/results",
            headers=_auth_headers(auth_token, {"Content-Type": "application/json"}),
            json=payload,
        )
        if resp.status_code in (404, 405):
            resp = client.get(f"{base}/api/results", headers=_auth_headers(auth_token))
        resp.raise_for_status()
        remote_data = resp.json()
        items = remote_data.get("items") if isinstance(remote_data, dict) else remote_data
        ingested = (
            ingest_mediacrawler_records(items)
            if isinstance(items, list) and items
            else {"ingested_trends": 0, "ingested_articles": 0, "platforms": []}
        )
        return {
            "engine": "mediacrawler_remote_bridge",
            "ingested": ingested,
            "remote_count": len(items) if isinstance(items, list) else 0,
        }


def invoke_mediacrawler_native(action: str, payload: dict[str, Any]) -> dict[str, Any]:
    from packages.omni_crawlers.facade import crawl_platform, list_platforms, list_trends

    act = (action or "default").strip().lower()
    records: list[dict[str, Any]] = []

    if isinstance(payload.get("items"), list):
        records.extend([x for x in payload["items"] if isinstance(x, dict)])
    elif isinstance(payload.get("records"), list):
        records.extend([x for x in payload["records"] if isinstance(x, dict)])

    for path_key in ("file_path", "json_path", "csv_path"):
        fp = payload.get(path_key)
        if isinstance(fp, str) and fp.strip():
            records.extend(_load_mediacrawler_records_from_file(Path(fp.strip())))

    if records or act in ("import_batch", "ingest_batch", "import_file"):
        ingested = ingest_mediacrawler_records(
            records,
            default_platform=str(payload.get("platform") or "xiaohongshu"),
        )
        return {
            "engine": "omnimedia_mediacrawler_dataset_bridge",
            "records_received": len(records),
            **ingested,
        }

    platform = str(payload.get("platform") or "").strip() or None
    limit = int(payload.get("limit") or 10)
    if act in ("live_crawl", "live_crawl_fallback") or bool(payload.get("live_crawl", False)):
        target_plat = platform or "hn"
        crawl_res = _run_coro_sync(crawl_platform(platform=target_plat, limit=limit, timeout_sec=8.0))
        return {
            "engine": "omnimedia_crawlers_live_fallback",
            "platform": target_plat,
            "crawl_result": crawl_res,
        }

    trends = list_trends(platform=platform, limit=limit)
    return {
        "engine": "omnimedia_crawlers_radar_fallback",
        "registered_platforms": len(list_platforms()),
        "trend_count": len(trends),
        "trends_preview": [
            {
                "platform": t.get("platform"),
                "title": t.get("title"),
                "hot_score": t.get("hot_score"),
            }
            for t in trends[:6]
        ],
        "dataset_bridge_supported_formats": ["json", "jsonl", "csv"],
    }


# ==============================================================================
# 12. RSSHub & WeWe-RSS (`rsshub_wewerss` — DIYgod/RSSHub & cooderl/wewe-rss)
# ==============================================================================
def probe_rsshub_wewerss(endpoint_url: str, auth_token: str, timeout_sec: float) -> tuple[bool, str]:
    ok_sock, sock_msg = quick_http_socket_reachable(endpoint_url, timeout_sec)
    if not ok_sock:
        return False, sock_msg

    base = endpoint_url.rstrip("/")
    headers = _auth_headers(auth_token)
    with httpx.Client(timeout=timeout_sec, follow_redirects=True) as client:
        for path in ("/healthz", "/feeds", "/"):
            try:
                resp = client.get(f"{base}{path}", headers=headers)
                if resp.status_code < 400:
                    return True, f"RSSHub/WeWe-RSS {path} -> HTTP {resp.status_code}"
            except httpx.HTTPError:
                continue
    return False, f"RSSHub/WeWe-RSS at {base} did not respond"


def _parse_rss_or_json_feed(raw_text: str) -> list[dict[str, str]]:
    text = (raw_text or "").strip()
    if not text:
        return []
    if text.startswith("{"):
        try:
            data = json.loads(text)
            items = data.get("items") or data.get("entries") or []
            return [
                {
                    "title": str(it.get("title") or ""),
                    "url": str(it.get("url") or it.get("link") or ""),
                    "published_at": str(it.get("date_published") or it.get("pubDate") or ""),
                    "summary": str(it.get("content_text") or it.get("summary") or "")[:240],
                }
                for it in items[:20]
                if isinstance(it, dict)
            ]
        except json.JSONDecodeError:
            pass

    items_out: list[dict[str, str]] = []
    try:
        root = ET.fromstring(text)
        for item_el in root.findall(".//item")[:20]:
            items_out.append(
                {
                    "title": (item_el.findtext("title") or "").strip(),
                    "url": (item_el.findtext("link") or "").strip(),
                    "published_at": (item_el.findtext("pubDate") or "").strip(),
                    "summary": (item_el.findtext("description") or "").strip()[:240],
                }
            )
        if not items_out:
            ns = {"atom": "http://www.w3.org/2005/Atom"}
            for entry in (root.findall(".//atom:entry", ns) or root.findall(".//entry"))[:20]:
                title_el = entry.find("atom:title", ns)
                if title_el is None:
                    title_el = entry.find("title")
                link_el = entry.find("atom:link", ns)
                if link_el is None:
                    link_el = entry.find("link")
                href = link_el.attrib.get("href", "") if link_el is not None else ""
                items_out.append(
                    {
                        "title": (title_el.text if title_el is not None and title_el.text else "").strip(),
                        "url": href.strip(),
                        "published_at": "",
                        "summary": "",
                    }
                )
    except ET.ParseError:
        pass
    return items_out


def invoke_rsshub_wewerss_remote(
    action: str,
    endpoint_url: str,
    auth_token: str,
    payload: dict[str, Any],
    timeout_sec: float,
) -> dict[str, Any]:
    ok_sock, sock_msg = quick_http_socket_reachable(endpoint_url, timeout_sec)
    if not ok_sock:
        raise ConnectionError(sock_msg)

    base = endpoint_url.rstrip("/")
    route = str(payload.get("route") or payload.get("feed_path") or "/github/trending/daily/python").strip()
    if not route.startswith("/"):
        route = f"/{route}"

    with httpx.Client(timeout=max(timeout_sec, 8.0), follow_redirects=True) as client:
        resp = client.get(f"{base}{route}", headers=_auth_headers(auth_token))
        resp.raise_for_status()
        parsed_items = _parse_rss_or_json_feed(resp.text)
        return {
            "engine": "rsshub_wewerss_remote",
            "feed_url": f"{base}{route}",
            "item_count": len(parsed_items),
            "items": parsed_items,
        }


def invoke_rsshub_wewerss_native(action: str, payload: dict[str, Any]) -> dict[str, Any]:
    from packages.subscription_hub.facade import (
        add_subscription,
        list_subscription_templates,
        list_subscriptions,
        resolve_subscription_spec,
        sync_all_subscriptions,
    )

    act = (action or "default").strip().lower()
    if act == "add_subscription" and (payload.get("target_id_or_url") or payload.get("url") or payload.get("route")):
        target = str(payload.get("target_id_or_url") or payload.get("url") or payload.get("route"))
        created = add_subscription(
            name=str(payload.get("name") or f"RSSHub 订阅 · {target[:28]}"),
            sub_type=str(payload.get("sub_type") or "custom_rss"),
            target_id_or_url=target,
            category=str(payload.get("category") or "科技"),
            auto_sync=False,
        )
        return {"engine": "omnimedia_subscription_hub_fallback", "subscription": created}

    if bool(payload.get("live_sync", False)):
        sync_res = sync_all_subscriptions(limit_per_sub=5, timeout_sec=6.0)
        return {"engine": "omnimedia_subscription_hub_fallback", **sync_res}

    templates = list_subscription_templates()
    subs = list_subscriptions()
    route = str(payload.get("route") or "").strip()
    resolved = (
        resolve_subscription_spec("custom_rss", f"https://rsshub.app/{route.lstrip('/')}")
        if route
        else None
    )
    return {
        "engine": "omnimedia_subscription_hub_fallback",
        "template_count": len(templates),
        "templates": [t.get("sub_type") or t.get("id") for t in templates],
        "active_subscription_count": len(subs),
        "subscriptions_preview": [
            {"id": s.get("id"), "name": s.get("name"), "sub_type": s.get("sub_type")}
            for s in subs[:6]
        ],
        "resolved_route": resolved,
    }


# ==============================================================================
# 13. Crawl4AI & Jina Reader (`crawl4ai_jina` — unclecode/crawl4ai & jina-ai)
# ==============================================================================
def probe_crawl4ai_jina(endpoint_url: str, auth_token: str, timeout_sec: float) -> tuple[bool, str]:
    ok_sock, sock_msg = quick_http_socket_reachable(endpoint_url, timeout_sec)
    if not ok_sock:
        return False, sock_msg

    base = endpoint_url.rstrip("/")
    headers = _auth_headers(auth_token)
    with httpx.Client(timeout=timeout_sec, follow_redirects=True) as client:
        for path in ("/health", "/"):
            try:
                resp = client.get(f"{base}{path}", headers=headers)
                if resp.status_code < 400:
                    return True, f"Crawl4AI/Jina {path} -> HTTP {resp.status_code}"
            except httpx.HTTPError:
                continue
    return False, f"Crawl4AI/Jina at {base} did not respond"


def invoke_crawl4ai_jina_remote(
    action: str,
    endpoint_url: str,
    auth_token: str,
    payload: dict[str, Any],
    timeout_sec: float,
) -> dict[str, Any]:
    ok_sock, sock_msg = quick_http_socket_reachable(endpoint_url, timeout_sec)
    if not ok_sock:
        raise ConnectionError(sock_msg)

    target_url = _extract_url_from_payload(payload)
    if not target_url:
        raise ValueError("Remote Crawl4AI/Jina requires a target URL in payload")

    base = endpoint_url.rstrip("/")
    with httpx.Client(timeout=max(timeout_sec, 12.0), follow_redirects=True) as client:
        if "r.jina.ai" in base:
            resp = client.get(
                f"{base}/{target_url}",
                headers=_auth_headers(auth_token, {"Accept": "application/json"}),
            )
            resp.raise_for_status()
            data = resp.json() if resp.headers.get("content-type", "").startswith("application/json") else {"markdown": resp.text}
            return {
                "engine": "jina_reader_remote",
                "url": target_url,
                "data": data,
            }

        headers = _auth_headers(auth_token, {"Content-Type": "application/json"})
        resp = client.post(
            f"{base}/md",
            headers=headers,
            json={"url": target_url, "f": "fit"},
        )
        if resp.status_code in (404, 405):
            resp = client.post(
                f"{base}/crawl",
                headers=headers,
                json={"urls": [target_url], "priority": 10},
            )
        resp.raise_for_status()
        return {
            "engine": "crawl4ai_docker_remote",
            "url": target_url,
            "data": resp.json(),
        }


def invoke_crawl4ai_jina_native(action: str, payload: dict[str, Any]) -> dict[str, Any]:
    from packages.subscription_hub.facade import extract_clean_reader_view

    target_url = _extract_url_from_payload(payload)
    raw_html = payload.get("raw_html") if isinstance(payload.get("raw_html"), str) else None

    if not target_url and not raw_html:
        topic = str(payload.get("topic") or payload.get("query") or "AI 一人自媒体高信噪比情报工作流")
        target_url = "https://omnimedia.local/reader-preview"
        raw_html = (
            f"<html><head><title>{topic}</title></head>"
            f"<body><article id='js_content'>"
            f"<h1 id='activity-name'>{topic}</h1>"
            f"<h2>一、为什么必须做网页降噪与结构化抽取</h2>"
            f"<p>复杂网页平均含有 65% 的导航栏、推荐流与弹窗噪声。通过 Crawl4AI 与内置 #js_content 净读引擎，"
            f"可将正文提纯为高密度 LLM Markdown，显著降低大模型幻觉率与 Token 消耗。</p>"
            f"<h2>二、一人自媒体的三步情报落库闭环</h2>"
            f"<p>第一步抓取一手信源；第二步提取结构化标题、导语与关键论据；第三步沉淀至选题证据档案。</p>"
            f"</article></body></html>"
        )

    extracted = extract_clean_reader_view(
        url=target_url or "https://omnimedia.local/article",
        raw_html=raw_html,
        timeout_sec=float(payload.get("timeout_sec") or 12.0),
        save_to_scraped=bool(payload.get("save_to_scraped", False)),
        use_jina_fallback=bool(payload.get("use_jina_fallback", False)),
    )
    return {
        "engine": "omnimedia_clean_reader_fallback",
        **extracted,
    }


PROBE_HANDLERS: dict[str, Callable[[str, str, float], tuple[bool, str]]] = {
    "ytdlp_sdk": probe_ytdlp,
    "douyin_tiktok_api": probe_douyin_tiktok,
    "mediacrawler_bridge": probe_mediacrawler,
    "rsshub_wewerss": probe_rsshub_wewerss,
    "crawl4ai_jina": probe_crawl4ai_jina,
}

REMOTE_HANDLERS: dict[str, Callable[[str, str, str, dict[str, Any], float], dict[str, Any]]] = {
    "ytdlp_sdk": invoke_ytdlp_remote,
    "douyin_tiktok_api": invoke_douyin_tiktok_remote,
    "mediacrawler_bridge": invoke_mediacrawler_remote,
    "rsshub_wewerss": invoke_rsshub_wewerss_remote,
    "crawl4ai_jina": invoke_crawl4ai_jina_remote,
}

NATIVE_HANDLERS: dict[str, Callable[[str, dict[str, Any]], dict[str, Any]]] = {
    "ytdlp_sdk": invoke_ytdlp_native,
    "douyin_tiktok_api": invoke_douyin_tiktok_native,
    "mediacrawler_bridge": invoke_mediacrawler_native,
    "rsshub_wewerss": invoke_rsshub_wewerss_native,
    "crawl4ai_jina": invoke_crawl4ai_jina_native,
}
