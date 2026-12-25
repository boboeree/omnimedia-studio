"""Specialized watermark-free domestic media resolvers (Bilibili, Douyin, Kuaishou, Xiaohongshu, Weibo)."""

from __future__ import annotations

import html
import json
import re
import subprocess
import uuid
from pathlib import Path
from typing import Any, Callable
from urllib.parse import unquote

import httpx
from PIL import Image

from .storage_repo import HARVEST_TMP_DIR, db_cursor
from .url_router import DESKTOP_UA, MOBILE_UA, parse_and_route_url

DOMESTIC_SUPPORTED_PLATFORMS = ("bilibili", "douyin", "kuaishou", "xiaohongshu", "weibo")


def normalize_douyin_play_url(playwm_url: str, quality: str = "1080p") -> str:
    """Rewrite Douyin `playwm` watermarked stream URL into clean `play` watermark-free URL."""
    if not playwm_url:
        return ""
    target_ratio = "1080p" if quality == "1080p" else ("720p" if quality == "720p" else "540p")
    cleaned = (
        playwm_url.replace("/playwm/", "/play/")
        .replace("watermark=1", "watermark=0")
    )
    cleaned = re.sub(r"ratio=\d+p", f"ratio={target_ratio}", cleaned)
    return cleaned


def _is_json_response(resp: httpx.Response) -> bool:
    return "json" in resp.headers.get("content-type", "").lower()


def _load_cookie_header(cookies_path: str | None, domain_keyword: str) -> str:
    """Extract matching `name=value` cookie pairs from a Netscape cookies.txt file."""
    if not cookies_path or not Path(cookies_path).is_file():
        return ""
    pairs: list[str] = []
    try:
        for line in Path(cookies_path).read_text(encoding="utf-8", errors="ignore").splitlines():
            s = line.strip()
            if not s or s.startswith("#"):
                continue
            parts = s.split("\t")
            if len(parts) >= 7 and domain_keyword in parts[0].lower():
                pairs.append(f"{parts[5]}={parts[6]}")
    except OSError:
        return ""
    return "; ".join(pairs)


def _default_format_tiers(
    stream_url: str,
    *,
    width: int = 1280,
    height: int = 720,
    ext: str = "mp4",
    vcodec: str = "h264",
    acodec: str = "aac",
) -> list[dict[str, Any]]:
    has_stream = bool(stream_url)
    max_dim = max(width, height) if (width and height) else 720
    raw_tiers = [
        {
            "tier": "1080p",
            "available": has_stream and max_dim >= 960,
            "format_id": "domestic_hd_1080",
            "ext": ext,
            "width": width if max_dim >= 960 else 0,
            "height": height if max_dim >= 960 else 0,
            "codec": f"{vcodec.upper()}/{acodec.upper()}",
            "vcodec": vcodec,
            "acodec": acodec,
            "filesize": 0,
            "estimated_bytes": 0,
            "filesize_bytes": 0,
        },
        {
            "tier": "720p",
            "available": has_stream,
            "format_id": "domestic_hd_720",
            "ext": ext,
            "width": width or 1280,
            "height": height or 720,
            "codec": f"{vcodec.upper()}/{acodec.upper()}",
            "vcodec": vcodec,
            "acodec": acodec,
            "filesize": 0,
            "estimated_bytes": 0,
            "filesize_bytes": 0,
        },
        {
            "tier": "480p",
            "available": has_stream,
            "format_id": "domestic_sd_480",
            "ext": ext,
            "width": 854 if width >= height else 480,
            "height": 480 if width >= height else 854,
            "codec": f"{vcodec.upper()}/{acodec.upper()}",
            "vcodec": vcodec,
            "acodec": acodec,
            "filesize": 0,
            "estimated_bytes": 0,
            "filesize_bytes": 0,
        },
        {
            "tier": "audio_only",
            "available": has_stream,
            "format_id": "domestic_audio",
            "ext": "mp3",
            "width": 0,
            "height": 0,
            "codec": "MP3 192k",
            "vcodec": "none",
            "acodec": acodec,
            "filesize": 0,
            "estimated_bytes": 0,
            "filesize_bytes": 0,
        },
    ]
    return [t for t in raw_tiers if t["available"]] or raw_tiers


# ---------------------------------------------------------------------------
# 1. Bilibili Resolver (cached omni_trends cid -> pagelist -> view -> playurl HTML5/DASH)
# ---------------------------------------------------------------------------


def _lookup_cached_bilibili_trend(bvid: str = "", aid: int = 0) -> dict[str, Any]:
    """Check `omni_trends` cached Bilibili items for pre-fetched `cid`/`aid`/`title`/`owner`."""
    try:
        with db_cursor() as cur:
            rows = cur.execute(
                "SELECT title, author, cover_url, extra_json FROM omni_trends WHERE platform = 'bilibili'"
            ).fetchall()
    except Exception:
        return {}

    for row in rows:
        try:
            extra = json.loads(row["extra_json"] or "{}")
        except (json.JSONDecodeError, TypeError):
            extra = {}
        row_bvid = str(extra.get("bvid") or "")
        row_aid = int(extra.get("aid") or 0)
        if (bvid and row_bvid == bvid) or (aid and row_aid == aid):
            return {
                "bvid": row_bvid or bvid,
                "cid": int(extra.get("cid") or 0),
                "aid": row_aid or aid,
                "title": str(row["title"] or row_bvid or bvid),
                "owner": str(extra.get("owner") or row["author"] or "B站UP主"),
                "cover": str(extra.get("cover") or row["cover_url"] or ""),
                "duration": float(extra.get("duration") or 0.0),
                "views": int(extra.get("views") or 0),
                "likes": int(extra.get("likes") or 0),
            }
    return {}


def _fetch_bilibili_cc_subtitles(client: httpx.Client, bvid: str, cid: int) -> list[dict[str, Any]]:
    if not bvid or not cid:
        return []
    try:
        resp = client.get(f"https://api.bilibili.com/x/player/v2?bvid={bvid}&cid={cid}")
        if not _is_json_response(resp):
            return []
        subs = (((resp.json().get("data") or {}).get("subtitle") or {}).get("subtitles") or [])
        if not subs:
            return []
        sub_url = str(subs[0].get("subtitle_url") or "")
        if sub_url.startswith("//"):
            sub_url = "https:" + sub_url
        if not sub_url:
            return []
        sr = client.get(sub_url)
        if not _is_json_response(sr):
            return []
        body = (sr.json() or {}).get("body") or []
        return [
            {
                "start": round(float(seg.get("from") or 0.0), 2),
                "end": round(float(seg.get("to") or 0.0), 2),
                "text": str(seg.get("content") or "").strip(),
            }
            for seg in body[:400]
            if str(seg.get("content") or "").strip()
        ]
    except Exception:
        return []


def _probe_bilibili(
    route: dict[str, Any],
    cookies_path: str | None = None,
    timeout_sec: float = 20.0,
) -> dict[str, Any]:
    headers = {
        "User-Agent": DESKTOP_UA,
        "Referer": "https://www.bilibili.com/",
        "Accept": "application/json, text/plain, */*",
    }
    cookie_hdr = _load_cookie_header(cookies_path, "bilibili")
    if cookie_hdr:
        headers["Cookie"] = cookie_hdr

    bvid = str(route.get("bvid") or "")
    item_id = str(route.get("item_id") or "")
    aid = int(item_id[2:]) if item_id.lower().startswith("av") and item_id[2:].isdigit() else 0
    url = str(route.get("url") or "")

    with httpx.Client(timeout=max(5.0, timeout_sec), follow_redirects=True, headers=headers) as client:
        if not bvid and not aid and url:
            rr = client.get(url)
            rerouted = parse_and_route_url(str(rr.url), resolve_redirects=False)
            bvid = str(rerouted.get("bvid") or "")
            rid = str(rerouted.get("item_id") or "")
            if rid.lower().startswith("av") and rid[2:].isdigit():
                aid = int(rid[2:])

        if not bvid and not aid:
            raise ValueError(f"未能解析出有效的 B站 BV/av 编号: {url or route.get('raw_input')}")

        cached = _lookup_cached_bilibili_trend(bvid=bvid, aid=aid)
        bvid = cached.get("bvid") or bvid
        cid = int(cached.get("cid") or 0)
        aid = int(cached.get("aid") or aid or 0)
        title = str(cached.get("title") or route.get("share_title_hint") or bvid or f"av{aid}")
        owner = str(cached.get("owner") or "B站UP主")
        cover = str(cached.get("cover") or "")
        duration_sec = float(cached.get("duration") or 0.0)
        views = int(cached.get("views") or 0)
        likes = int(cached.get("likes") or 0)

        id_param = f"bvid={bvid}" if bvid else f"aid={aid}"

        # Fallback 1: x/player/pagelist (resilient lightweight endpoint)
        if not cid:
            pl_resp = client.get(f"https://api.bilibili.com/x/player/pagelist?{id_param}")
            if _is_json_response(pl_resp):
                pl_json = pl_resp.json()
                if pl_json.get("code") == 0 and pl_json.get("data"):
                    first_page = pl_json["data"][0]
                    cid = int(first_page.get("cid") or 0)
                    duration_sec = duration_sec or float(first_page.get("duration") or 0.0)
                    part_title = str(first_page.get("part") or "").strip()
                    if part_title and title in (bvid, f"av{aid}"):
                        title = part_title

        # Fallback 2: x/web-interface/view
        if not cid or not cover or title in (bvid, f"av{aid}"):
            v_resp = client.get(f"https://api.bilibili.com/x/web-interface/view?{id_param}")
            if _is_json_response(v_resp):
                v_json = v_resp.json()
                if v_json.get("code") == 0 and isinstance(v_json.get("data"), dict):
                    meta = v_json["data"]
                    bvid = str(meta.get("bvid") or bvid)
                    aid = int(meta.get("aid") or aid or 0)
                    cid = cid or int(meta.get("cid") or 0)
                    title = str(meta.get("title") or title)
                    owner = str((meta.get("owner") or {}).get("name") or owner)
                    cover = str(meta.get("pic") or cover)
                    duration_sec = float(meta.get("duration") or duration_sec or 0.0)
                    stat = meta.get("stat") or {}
                    views = int(stat.get("view") or views)
                    likes = int(stat.get("like") or likes)

        if not cid:
            raise RuntimeError(f"B站接口受限未能获取 CID ({bvid or aid})，请配置 cookies/bilibili.txt 后重试")

        id_param = f"bvid={bvid}" if bvid else f"aid={aid}"
        cc_subtitles = _fetch_bilibili_cc_subtitles(client, bvid, cid) if bvid else []

        stream_url = ""
        audio_stream_url = ""
        width, height = 1280, 720

        # Primary stream strategy: HTML5 progressive MP4 (qn=64 720p -> qn=16 360p/480p)
        for qn, hi_q in ((64, 1), (32, 0), (16, 0)):
            p_resp = client.get(
                f"https://api.bilibili.com/x/player/playurl?{id_param}&cid={cid}&qn={qn}&fnval=1&platform=html5&high_quality={hi_q}"
            )
            if not _is_json_response(p_resp):
                continue
            p_data = p_resp.json().get("data") or {}
            durls = p_data.get("durl") or []
            if durls and durls[0].get("url"):
                stream_url = str(durls[0]["url"])
                if not duration_sec and durls[0].get("length"):
                    duration_sec = round(float(durls[0]["length"]) / 1000.0, 2)
                if qn <= 16:
                    width, height = 640, 360
                break

        # Secondary stream strategy: DASH video + audio streams (fnval=16)
        if not stream_url:
            dash_resp = client.get(
                f"https://api.bilibili.com/x/player/playurl?{id_param}&cid={cid}&qn=64&fnval=16&fourk=0"
            )
            if _is_json_response(dash_resp):
                dash = ((dash_resp.json().get("data") or {}).get("dash") or {})
                v_list = dash.get("video") or []
                a_list = dash.get("audio") or []
                if v_list:
                    # Prefer AVC/H.264 (`codecs` starting with `avc1`) <= 1080p
                    avc = [v for v in v_list if str(v.get("codecs") or "").startswith("avc")]
                    chosen_v = (avc or v_list)[0]
                    stream_url = str(chosen_v.get("baseUrl") or chosen_v.get("base_url") or "")
                    width = int(chosen_v.get("width") or 1280)
                    height = int(chosen_v.get("height") or 720)
                if a_list:
                    audio_stream_url = str(a_list[0].get("baseUrl") or a_list[0].get("base_url") or "")

        if not stream_url:
            raise RuntimeError(f"未能获取 B站视频 {bvid or aid} 的可用媒体直链流")

    if cover.startswith("http://"):
        cover = "https://" + cover[len("http://") :]
    elif cover.startswith("//"):
        cover = "https:" + cover

    canonical_url = f"https://www.bilibili.com/video/{bvid}" if bvid else f"https://www.bilibili.com/video/av{aid}"
    tiers = _default_format_tiers(stream_url, width=width, height=height)
    return {
        "ok": True,
        "engine": "domestic_bilibili_resolver",
        "platform": "bilibili",
        "url": canonical_url,
        "item_id": bvid or f"av{aid}",
        "bvid": bvid,
        "cid": cid,
        "aid": aid,
        "title": title,
        "uploader": owner,
        "duration_sec": round(duration_sec, 2),
        "view_count": views,
        "like_count": likes,
        "thumbnail": cover,
        "description": title,
        "subtitle_langs": ["zh-CN"] if cc_subtitles else [],
        "formats": tiers,
        "format_map": {t["tier"]: t for t in tiers},
        "available_qualities": [t["tier"] for t in tiers if t.get("available")],
        "watermark_free": True,
        "stream_url": stream_url,
        "audio_stream_url": audio_stream_url,
        "request_headers": {
            "Referer": "https://www.bilibili.com/",
            "User-Agent": DESKTOP_UA,
            **({"Cookie": cookie_hdr} if cookie_hdr else {}),
        },
        "cc_subtitles": cc_subtitles,
        "carousel_images": [],
    }


# ---------------------------------------------------------------------------
# 2. Douyin Resolver (`_ROUTER_DATA` / `RENDER_DATA` + `playwm` -> `play`)
# ---------------------------------------------------------------------------


def _extract_douyin_router_json(html_text: str) -> dict[str, Any]:
    patterns = (
        r"window\._ROUTER_DATA\s*=\s*(\{.*?\})\s*(?:;</script>|</script>)",
        r'<script[^>]+id=["\']RENDER_DATA["\'][^>]*>(.*?)</script>',
        r"window\.__INIT_PROPS__\s*=\s*(\{.*?\})\s*(?:;</script>|</script>)",
    )
    for pat in patterns:
        m = re.search(pat, html_text, flags=re.DOTALL)
        if not m:
            continue
        blob = m.group(1).strip()
        for candidate in (blob, unquote(blob)):
            try:
                parsed = json.loads(candidate)
                if isinstance(parsed, dict):
                    return parsed
            except json.JSONDecodeError:
                continue
    return {}


def _find_douyin_aweme(node: Any) -> dict[str, Any]:
    if isinstance(node, dict):
        if ("video" in node or "images" in node) and ("desc" in node or "aweme_id" in node or "awemeId" in node):
            return node
        for val in node.values():
            found = _find_douyin_aweme(val)
            if found:
                return found
    elif isinstance(node, list):
        for item in node:
            found = _find_douyin_aweme(item)
            if found:
                return found
    return {}


def _probe_douyin(
    route: dict[str, Any],
    cookies_path: str | None = None,
    timeout_sec: float = 20.0,
) -> dict[str, Any]:
    headers = {
        "User-Agent": MOBILE_UA,
        "Referer": "https://www.iesdouyin.com/",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    }
    cookie_hdr = _load_cookie_header(cookies_path, "douyin")
    if cookie_hdr:
        headers["Cookie"] = cookie_hdr

    target_url = str(route.get("url") or route.get("original_url") or "")
    aweme_id = str(route.get("item_id") or "")

    with httpx.Client(timeout=max(5.0, timeout_sec), follow_redirects=True, headers=headers) as client:
        resp = client.get(target_url)
        resolved_url = str(resp.url)
        if not aweme_id:
            m = re.search(r"/(?:video|note|slides)/(\d{15,24})", resolved_url)
            if m:
                aweme_id = m.group(1)

        router_data = _extract_douyin_router_json(resp.text)
        aweme = _find_douyin_aweme(router_data)

        if not aweme and aweme_id:
            ies_resp = client.get(f"https://www.iesdouyin.com/share/video/{aweme_id}/")
            router_data = _extract_douyin_router_json(ies_resp.text)
            aweme = _find_douyin_aweme(router_data)

    if not aweme:
        raise RuntimeError(f"抖音分享页触发风控或未找到作品数据 ({aweme_id or resolved_url})")

    aweme_id = str(aweme.get("aweme_id") or aweme.get("awemeId") or aweme_id)
    title = str(aweme.get("desc") or route.get("share_title_hint") or f"抖音作品_{aweme_id}").strip()[:140]
    author = str((aweme.get("author") or {}).get("nickname") or "抖音创作者")
    stats = aweme.get("statistics") or {}
    likes = int(stats.get("digg_count") or stats.get("diggCount") or 0)
    views = int(stats.get("play_count") or stats.get("playCount") or 0)

    video = aweme.get("video") or {}
    dur_raw = float(video.get("duration") or aweme.get("duration") or 0.0)
    duration_sec = round(dur_raw / 1000.0, 2) if dur_raw > 600 else round(dur_raw, 2)
    width = int(video.get("width") or 720)
    height = int(video.get("height") or 1280)

    cover = ""
    for c_key in ("origin_cover", "cover", "dynamic_cover"):
        c_list = (video.get(c_key) or {}).get("url_list") or []
        if c_list:
            cover = str(c_list[0])
            break

    play_addr = video.get("play_addr") or video.get("playAddr") or {}
    url_list = play_addr.get("url_list") or play_addr.get("urlList") or []
    uri = str(play_addr.get("uri") or "")
    stream_url = ""
    if url_list:
        stream_url = normalize_douyin_play_url(str(url_list[0]), quality="1080p")
    elif uri:
        stream_url = f"https://aweme.snssdk.com/aweme/v1/play/?video_id={uri}&ratio=1080p&line=0"

    carousel_images: list[str] = []
    for img in aweme.get("images") or []:
        if isinstance(img, dict):
            ulist = img.get("url_list") or img.get("urlList") or []
            if ulist:
                carousel_images.append(str(ulist[0]))

    if not stream_url and not carousel_images:
        raise RuntimeError(f"未能从抖音作品 {aweme_id} 中解析出无水印视频流或图集")

    tiers = _default_format_tiers(stream_url or "carousel", width=width, height=height)
    return {
        "ok": True,
        "engine": "domestic_douyin_resolver",
        "platform": "douyin",
        "url": resolved_url,
        "item_id": aweme_id,
        "title": title,
        "uploader": author,
        "duration_sec": duration_sec,
        "view_count": views,
        "like_count": likes,
        "thumbnail": cover or (carousel_images[0] if carousel_images else ""),
        "description": title,
        "subtitle_langs": [],
        "formats": tiers,
        "format_map": {t["tier"]: t for t in tiers},
        "available_qualities": [t["tier"] for t in tiers if t.get("available")],
        "watermark_free": True,
        "stream_url": stream_url,
        "audio_stream_url": "",
        "request_headers": {"User-Agent": MOBILE_UA, "Referer": "https://www.iesdouyin.com/"},
        "cc_subtitles": [],
        "carousel_images": carousel_images[:20],
    }


# ---------------------------------------------------------------------------
# 3. Kuaishou Mobile Share `photoId` SSR/JSON Resolver
# ---------------------------------------------------------------------------


def _probe_kuaishou(
    route: dict[str, Any],
    cookies_path: str | None = None,
    timeout_sec: float = 20.0,
) -> dict[str, Any]:
    headers = {
        "User-Agent": MOBILE_UA,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "zh-CN,zh;q=0.9",
    }
    cookie_hdr = _load_cookie_header(cookies_path, "kuaishou")
    if cookie_hdr:
        headers["Cookie"] = cookie_hdr

    target_url = str(route.get("url") or route.get("original_url") or "")
    with httpx.Client(timeout=max(5.0, timeout_sec), follow_redirects=True, headers=headers) as client:
        resp = client.get(target_url)
        resolved_url = str(resp.url)
        page_html = resp.text

    photo_id = str(route.get("item_id") or "")
    pm = re.search(r"(?:short-video/|photo/|photoId=)([0-9A-Za-z_-]{8,32})", resolved_url)
    if pm:
        photo_id = pm.group(1)

    stream_url = ""
    title = str(route.get("share_title_hint") or f"快手作品_{photo_id or 'clip'}")
    uploader = "快手创作者"
    cover = ""
    duration_sec = 0.0

    # Parse INIT_STATE / __APOLLO_STATE__ or embedded mainMvUrls / mp4Url
    mv_m = re.search(r'"mainMvUrls"\s*:\s*(\[\s*\{.*?\}\s*\])', page_html, flags=re.DOTALL)
    if mv_m:
        try:
            mv_list = json.loads(mv_m.group(1))
            if isinstance(mv_list, list) and mv_list and mv_list[0].get("url"):
                stream_url = str(mv_list[0]["url"]).encode("utf-8").decode("unicode_escape")
        except Exception:
            pass

    if not stream_url:
        mp4_m = re.search(r'"(?:mp4Url|photoUrl|playUrl)"\s*:\s*"(https?:[^"]+)"', page_html)
        if mp4_m:
            stream_url = mp4_m.group(1).replace("\\u002F", "/").replace("\\/", "/")

    if not stream_url:
        og_v = re.search(r'<meta[^>]+property=["\']og:video(?::url)?["\'][^>]+content=["\']([^"\']+)["\']', page_html)
        if og_v:
            stream_url = html.unescape(og_v.group(1))

    cap_m = re.search(r'"caption"\s*:\s*"([^"]{1,200})"', page_html)
    if cap_m:
        title = cap_m.group(1).replace("\\n", " ").strip()
    else:
        og_t = re.search(r'<meta[^>]+property=["\']og:title["\'][^>]+content=["\']([^"\']+)["\']', page_html)
        if og_t:
            title = html.unescape(og_t.group(1)).strip()

    user_m = re.search(r'"userName"\s*:\s*"([^"]{1,80})"', page_html)
    if user_m:
        uploader = user_m.group(1).strip()

    cov_m = re.search(r'<meta[^>]+property=["\']og:image["\'][^>]+content=["\']([^"\']+)["\']', page_html)
    if cov_m:
        cover = html.unescape(cov_m.group(1))

    dur_m = re.search(r'"duration"\s*:\s*(\d+)', page_html)
    if dur_m:
        dval = float(dur_m.group(1))
        duration_sec = round(dval / 1000.0, 2) if dval > 600 else round(dval, 2)

    if not stream_url:
        raise RuntimeError(f"快手分享页未能提取无水印视频直链 ({photo_id or resolved_url})")

    tiers = _default_format_tiers(stream_url, width=720, height=1280)
    return {
        "ok": True,
        "engine": "domestic_kuaishou_resolver",
        "platform": "kuaishou",
        "url": resolved_url,
        "item_id": photo_id,
        "title": title[:140],
        "uploader": uploader,
        "duration_sec": duration_sec,
        "view_count": 0,
        "like_count": 0,
        "thumbnail": cover,
        "description": title,
        "subtitle_langs": [],
        "formats": tiers,
        "format_map": {t["tier"]: t for t in tiers},
        "available_qualities": [t["tier"] for t in tiers if t.get("available")],
        "watermark_free": True,
        "stream_url": stream_url,
        "audio_stream_url": "",
        "request_headers": {"User-Agent": MOBILE_UA, "Referer": resolved_url},
        "cc_subtitles": [],
        "carousel_images": [],
    }


# ---------------------------------------------------------------------------
# 4. Xiaohongshu `__INITIAL_STATE__` Master H.264 & Carousel Resolver
# ---------------------------------------------------------------------------


def _safe_parse_xhs_initial_state(page_html: str) -> dict[str, Any]:
    m = re.search(r"window\.__INITIAL_STATE__\s*=\s*(\{.*?\})\s*</script>", page_html, flags=re.DOTALL)
    if not m:
        return {}
    raw = re.sub(r"\bundefined\b", "null", m.group(1))
    try:
        data = json.loads(raw)
        return data if isinstance(data, dict) else {}
    except json.JSONDecodeError:
        return {}


def _probe_xiaohongshu(
    route: dict[str, Any],
    cookies_path: str | None = None,
    timeout_sec: float = 20.0,
) -> dict[str, Any]:
    headers = {
        "User-Agent": MOBILE_UA,
        "Referer": "https://www.xiaohongshu.com/",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    }
    cookie_hdr = _load_cookie_header(cookies_path, "xiaohongshu")
    if cookie_hdr:
        headers["Cookie"] = cookie_hdr

    target_url = str(route.get("url") or route.get("original_url") or "")
    with httpx.Client(timeout=max(5.0, timeout_sec), follow_redirects=True, headers=headers) as client:
        resp = client.get(target_url)
        resolved_url = str(resp.url)
        page_html = resp.text

    note_id = str(route.get("item_id") or "")
    nm = re.search(r"/(?:explore|discovery/item|notes|item)/([0-9a-fA-F]{16,32})", resolved_url)
    if nm:
        note_id = nm.group(1)

    title = str(route.get("share_title_hint") or "小红书笔记")
    desc = ""
    uploader = "小红书博主"
    stream_url = ""
    carousel_images: list[str] = []
    duration_sec = 0.0
    likes = 0

    for og_t in re.findall(r'<meta[^>]+property=["\']og:title["\'][^>]+content=["\']([^"\']+)["\']', page_html):
        title = html.unescape(og_t).strip()[:140] or title
    for og_v in re.findall(r'<meta[^>]+property=["\']og:video["\'][^>]+content=["\']([^"\']+)["\']', page_html):
        stream_url = html.unescape(og_v).strip()
    for og_i in re.findall(r'<meta[^>]+property=["\']og:image["\'][^>]+content=["\']([^"\']+)["\']', page_html):
        u = html.unescape(og_i).strip()
        if u and u not in carousel_images:
            carousel_images.append(u)

    state = _safe_parse_xhs_initial_state(page_html)
    note_candidates: list[dict[str, Any]] = []
    note_map = ((state.get("note") or {}).get("noteDetailMap") or {})
    if isinstance(note_map, dict):
        for detail in note_map.values():
            if isinstance(detail, dict) and isinstance(detail.get("note"), dict):
                note_candidates.append(detail["note"])
    note_data = (((state.get("noteData") or {}).get("data") or {}).get("noteData"))
    if isinstance(note_data, dict):
        note_candidates.append(note_data)

    for note in note_candidates:
        title = str(note.get("title") or note.get("desc") or title).strip()[:140]
        desc = str(note.get("desc") or desc).strip()[:400]
        user = note.get("user") or {}
        uploader = str(user.get("nickname") or uploader)
        interact = note.get("interactInfo") or {}
        raw_likes = str(interact.get("likedCount") or "0").replace("+", "")
        if raw_likes.isdigit():
            likes = int(raw_likes)

        for img in note.get("imageList") or []:
            if not isinstance(img, dict):
                continue
            u = str(img.get("urlDefault") or img.get("urlPre") or img.get("url") or "").strip()
            if u.startswith("http://"):
                u = "https://" + u[7:]
            if u and u not in carousel_images:
                carousel_images.append(u)

        video = note.get("video") or {}
        consumer = video.get("consumer") or {}
        origin_key = str(consumer.get("originVideoKey") or "").strip()
        if origin_key:
            stream_url = f"https://sns-video-bd.xhscdn.com/{origin_key}"
        else:
            stream_dict = ((video.get("media") or {}).get("stream") or {})
            for codec in ("h264", "h265", "av1"):
                entries = stream_dict.get(codec) or []
                if isinstance(entries, list) and entries:
                    cand = str(entries[0].get("masterUrl") or "")
                    if cand:
                        stream_url = cand
                        duration_sec = round(float(entries[0].get("duration") or 0) / 1000.0, 2)
                        break
        break

    if not stream_url and not carousel_images:
        raise RuntimeError(f"小红书分享页未能提取无水印视频或笔记图集 ({note_id or resolved_url})")

    tiers = _default_format_tiers(stream_url or "carousel", width=1080, height=1440)
    return {
        "ok": True,
        "engine": "domestic_xiaohongshu_resolver",
        "platform": "xiaohongshu",
        "url": resolved_url,
        "item_id": note_id,
        "title": title,
        "uploader": uploader,
        "duration_sec": duration_sec or (len(carousel_images) * 2.2 if carousel_images else 0.0),
        "view_count": 0,
        "like_count": likes,
        "thumbnail": carousel_images[0] if carousel_images else "",
        "description": desc or title,
        "subtitle_langs": [],
        "formats": tiers,
        "format_map": {t["tier"]: t for t in tiers},
        "available_qualities": [t["tier"] for t in tiers if t.get("available")],
        "watermark_free": True,
        "stream_url": stream_url,
        "audio_stream_url": "",
        "request_headers": {"User-Agent": MOBILE_UA, "Referer": "https://www.xiaohongshu.com/"},
        "cc_subtitles": [],
        "carousel_images": carousel_images[:20],
    }


# ---------------------------------------------------------------------------
# 5. Weibo Video `ajax/statuses/show` & `h5.video.weibo.com` HD Stream Resolver
# ---------------------------------------------------------------------------


def _probe_weibo(
    route: dict[str, Any],
    cookies_path: str | None = None,
    timeout_sec: float = 20.0,
) -> dict[str, Any]:
    target_url = str(route.get("url") or route.get("original_url") or "")
    item_id = str(route.get("item_id") or "")
    cookie_hdr = _load_cookie_header(cookies_path, "weibo")

    fid = item_id if item_id.startswith("1034:") else ""
    bid = "" if fid else item_id

    headers = {
        "User-Agent": DESKTOP_UA,
        "Referer": "https://weibo.com/",
        "Accept": "application/json, text/plain, */*",
    }
    if cookie_hdr:
        headers["Cookie"] = cookie_hdr

    stream_url = ""
    title = str(route.get("share_title_hint") or f"微博视频_{item_id or 'clip'}")
    uploader = "微博博主"
    cover = ""
    duration_sec = 0.0
    likes = 0

    with httpx.Client(timeout=max(5.0, timeout_sec), follow_redirects=True, headers=headers) as client:
        if not fid and not bid and target_url:
            rr = client.get(target_url)
            rerouted = parse_and_route_url(str(rr.url))
            rid = str(rerouted.get("item_id") or "")
            if rid.startswith("1034:"):
                fid = rid
            else:
                bid = rid

        # Strategy A: h5.video.weibo.com component Playinfo API for 1034:fid
        if fid:
            h5_headers = {
                **headers,
                "Referer": f"https://h5.video.weibo.com/show/{fid}",
                "Content-Type": "application/x-www-form-urlencoded",
            }
            payload_str = json.dumps({"Component_Play_Playinfo": {"oid": fid}})
            resp = client.post(
                f"https://h5.video.weibo.com/api/component?page=/show/{fid}",
                data={"data": payload_str},
                headers=h5_headers,
            )
            if _is_json_response(resp):
                pinfo = ((resp.json().get("data") or {}).get("Component_Play_Playinfo") or {})
                title = str(pinfo.get("title") or pinfo.get("text") or title).strip()[:140]
                uploader = str(pinfo.get("author") or uploader)
                cover = str(pinfo.get("cover_image") or cover)
                duration_sec = float(pinfo.get("duration") or 0.0)
                urls_map = pinfo.get("urls") or {}
                if isinstance(urls_map, dict):
                    for q_label in ("高清 1080P", "高清 720P", "标清 480P", "流畅 360P", *urls_map.keys()):
                        cand = str(urls_map.get(q_label) or "")
                        if cand:
                            stream_url = "https:" + cand if cand.startswith("//") else cand
                            break

        # Strategy B: weibo.com/ajax/statuses/show or m.weibo.cn/statuses/show for status bid/mid
        if not stream_url and bid:
            for endpoint in (
                f"https://weibo.com/ajax/statuses/show?id={bid}",
                f"https://m.weibo.cn/statuses/show?id={bid}",
            ):
                resp = client.get(endpoint, headers={**headers, "X-Requested-With": "XMLHttpRequest"})
                if not _is_json_response(resp):
                    continue
                body = resp.json()
                status_obj = body.get("data") if isinstance(body.get("data"), dict) else body
                if not isinstance(status_obj, dict):
                    continue
                raw_txt = re.sub(r"<[^>]+>", "", str(status_obj.get("text_raw") or status_obj.get("text") or "")).strip()
                if raw_txt:
                    title = raw_txt[:120]
                uploader = str((status_obj.get("user") or {}).get("screen_name") or uploader)
                likes = int(status_obj.get("attitudes_count") or 0)
                pinfo = status_obj.get("page_info") or {}
                cover = str((pinfo.get("page_pic") or {}).get("url") if isinstance(pinfo.get("page_pic"), dict) else (pinfo.get("page_pic") or cover))
                minfo = pinfo.get("media_info") or {}
                duration_sec = float(minfo.get("duration") or duration_sec or 0.0)
                for k in ("mp4_720p_mp4", "stream_url_hd", "mp4_hd_url", "stream_url", "mp4_sd_url"):
                    cand = str(minfo.get(k) or "")
                    if cand:
                        stream_url = cand
                        break
                if stream_url:
                    break

    if cover.startswith("//"):
        cover = "https:" + cover
    if not stream_url:
        raise RuntimeError(f"微博视频接口未能提取直链 ({fid or bid or target_url})")

    tiers = _default_format_tiers(stream_url, width=1280, height=720)
    return {
        "ok": True,
        "engine": "domestic_weibo_resolver",
        "platform": "weibo",
        "url": target_url,
        "item_id": fid or bid,
        "title": title,
        "uploader": uploader,
        "duration_sec": round(duration_sec, 2),
        "view_count": 0,
        "like_count": likes,
        "thumbnail": cover,
        "description": title,
        "subtitle_langs": [],
        "formats": tiers,
        "format_map": {t["tier"]: t for t in tiers},
        "available_qualities": [t["tier"] for t in tiers if t.get("available")],
        "watermark_free": True,
        "stream_url": stream_url,
        "audio_stream_url": "",
        "request_headers": {"User-Agent": DESKTOP_UA, "Referer": "https://weibo.com/"},
        "cc_subtitles": [],
        "carousel_images": [],
    }


# ---------------------------------------------------------------------------
# Unified Domestic Probe & Download Entrypoints
# ---------------------------------------------------------------------------


def probe_domestic_media(
    url_or_route: str | dict[str, Any],
    *,
    cookies_path: str | None = None,
    timeout_sec: float = 20.0,
) -> dict[str, Any]:
    """Probe metadata and watermark-free stream URLs across domestic platforms."""
    route = (
        url_or_route
        if isinstance(url_or_route, dict)
        else parse_and_route_url(str(url_or_route), resolve_redirects=True, timeout_sec=min(10.0, timeout_sec))
    )
    platform = str(route.get("platform") or "").lower()
    if platform == "bilibili":
        return _probe_bilibili(route, cookies_path=cookies_path, timeout_sec=timeout_sec)
    if platform == "douyin":
        return _probe_douyin(route, cookies_path=cookies_path, timeout_sec=timeout_sec)
    if platform == "kuaishou":
        return _probe_kuaishou(route, cookies_path=cookies_path, timeout_sec=timeout_sec)
    if platform == "xiaohongshu":
        return _probe_xiaohongshu(route, cookies_path=cookies_path, timeout_sec=timeout_sec)
    if platform == "weibo":
        return _probe_weibo(route, cookies_path=cookies_path, timeout_sec=timeout_sec)
    raise ValueError(f"国内平台专用无水印解析器暂不支持平台: {platform!r}")


def _render_carousel_to_video(
    image_urls: list[str],
    out_mp4: Path,
    headers: dict[str, str],
    max_seconds: float | None = 20.0,
) -> Path:
    """Download multi-image note carousel and render a smooth 1080x1440 H.264 slideshow MP4."""
    work_dir = HARVEST_TMP_DIR / f"carousel_{uuid.uuid4().hex[:8]}"
    work_dir.mkdir(parents=True, exist_ok=True)
    frame_paths: list[Path] = []

    with httpx.Client(timeout=12.0, follow_redirects=True, headers=headers) as client:
        for idx, img_url in enumerate(image_urls[:8]):
            try:
                r = client.get(img_url)
                r.raise_for_status()
                raw_p = work_dir / f"raw_{idx:02d}.img"
                raw_p.write_bytes(r.content)
                norm_p = work_dir / f"slide_{len(frame_paths):02d}.jpg"
                with Image.open(raw_p) as im:
                    rgb = im.convert("RGB")
                    canvas = Image.new("RGB", (1080, 1440), (16, 18, 24))
                    rgb.thumbnail((1080, 1440))
                    ox = (1080 - rgb.width) // 2
                    oy = (1440 - rgb.height) // 2
                    canvas.paste(rgb, (ox, oy))
                    canvas.save(norm_p, "JPEG", quality=92)
                frame_paths.append(norm_p)
            except Exception:
                continue

    if not frame_paths:
        raise RuntimeError("图集图片下载失败，无法合成视频流")

    per_slide = 2.2
    if max_seconds and max_seconds > 0:
        per_slide = min(per_slide, max(1.0, float(max_seconds) / len(frame_paths)))

    concat_txt = work_dir / "slides.txt"
    lines: list[str] = []
    for fp in frame_paths:
        lines.append(f"file '{fp.as_posix()}'")
        lines.append(f"duration {per_slide:.2f}")
    lines.append(f"file '{frame_paths[-1].as_posix()}'")
    concat_txt.write_text("\n".join(lines) + "\n", encoding="utf-8")

    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        "ffmpeg",
        "-y",
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        str(concat_txt),
        "-vf",
        "fps=25,format=yuv420p",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "23",
        "-movflags",
        "+faststart",
        str(out_mp4),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=45)
    if res.returncode != 0 or not out_mp4.is_file() or out_mp4.stat().st_size < 1024:
        raise RuntimeError(f"图集合成视频失败: {(res.stderr or '')[-240:]}")
    return out_mp4


def download_domestic_media(
    url_or_route: str | dict[str, Any],
    *,
    out_dir: Path | str | None = None,
    quality: str = "720p",
    mode: str = "video",
    clip_start_sec: float | None = None,
    clip_end_sec: float | None = None,
    max_seconds: float | int | None = 60,
    cookies_path: str | None = None,
    timeout_sec: float = 60.0,
    progress_cb: Callable[[dict[str, Any]], None] | None = None,
) -> dict[str, Any]:
    """Resolve and download raw domestic watermark-free media into `out_dir`."""
    probed = probe_domestic_media(url_or_route, cookies_path=cookies_path, timeout_sec=min(25.0, timeout_sec))
    if progress_cb:
        progress_cb({"stage": "domestic_probed", "progress": 30.0, "platform": probed["platform"]})

    work_dir = Path(out_dir) if out_dir else (HARVEST_TMP_DIR / f"dom_{uuid.uuid4().hex[:8]}")
    work_dir.mkdir(parents=True, exist_ok=True)

    stream_url = str(probed.get("stream_url") or "")
    if probed["platform"] == "douyin" and stream_url:
        stream_url = normalize_douyin_play_url(stream_url, quality=quality)

    audio_stream_url = str(probed.get("audio_stream_url") or "")
    req_headers: dict[str, str] = dict(probed.get("request_headers") or {})
    carousel_images: list[str] = list(probed.get("carousel_images") or [])

    ext = "mp3" if mode == "audio" else "mp4"
    raw_out = work_dir / f"domestic_raw_{uuid.uuid4().hex[:8]}.{ext}"

    start_s = max(0.0, float(clip_start_sec or 0.0))
    dur_s: float | None = None
    if clip_end_sec is not None and float(clip_end_sec) > start_s:
        dur_s = float(clip_end_sec) - start_s
    elif max_seconds is not None and float(max_seconds) > 0:
        dur_s = float(max_seconds)

    if not stream_url and carousel_images:
        if mode == "audio":
            raise RuntimeError("该图文笔记不含音频轨道，无法以纯音频模式提取")
        _render_carousel_to_video(carousel_images, raw_out, req_headers, max_seconds=dur_s)
        return {**probed, "raw_file_path": str(raw_out), "already_trimmed": True}

    header_blob = "".join(f"{k}: {v}\r\n" for k, v in req_headers.items() if v)
    ff_cmd: list[str] = ["ffmpeg", "-y"]
    if header_blob:
        ff_cmd.extend(["-headers", header_blob])
    if start_s > 0:
        ff_cmd.extend(["-ss", f"{start_s:.3f}"])
    ff_cmd.extend(["-i", stream_url])

    if audio_stream_url and mode != "audio":
        if header_blob:
            ff_cmd.extend(["-headers", header_blob])
        if start_s > 0:
            ff_cmd.extend(["-ss", f"{start_s:.3f}"])
        ff_cmd.extend(["-i", audio_stream_url])

    if dur_s is not None and dur_s > 0:
        ff_cmd.extend(["-t", f"{dur_s:.3f}"])

    if mode == "audio":
        ff_cmd.extend(["-vn", "-c:a", "libmp3lame", "-q:a", "2", str(raw_out)])
    else:
        ff_cmd.extend(
            [
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-crf",
                "23",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                "-b:a",
                "128k",
                "-movflags",
                "+faststart",
                str(raw_out),
            ]
        )

    res = subprocess.run(ff_cmd, capture_output=True, text=True, timeout=max(30, int(timeout_sec) + 25))
    if res.returncode == 0 and raw_out.is_file() and raw_out.stat().st_size >= 1024:
        if progress_cb:
            progress_cb({"stage": "domestic_downloaded", "progress": 75.0})
        return {**probed, "raw_file_path": str(raw_out), "already_trimmed": True}

    # Fallback: direct chunked HTTPX download when CDN rejects FFmpeg's HTTP client
    dl_tmp = work_dir / f"http_stream_{uuid.uuid4().hex[:8]}.mp4"
    with httpx.Client(timeout=max(15.0, timeout_sec), follow_redirects=True, headers=req_headers) as client:
        with client.stream("GET", stream_url) as sr:
            sr.raise_for_status()
            total = 0
            with dl_tmp.open("wb") as fh:
                for chunk in sr.iter_bytes(65536):
                    fh.write(chunk)
                    total += len(chunk)
                    if total >= 80 * 1024 * 1024:
                        break

    if not dl_tmp.is_file() or dl_tmp.stat().st_size < 1024:
        raise RuntimeError(f"国内平台直链拉流失败: {(res.stderr or '')[-240:]}")

    if progress_cb:
        progress_cb({"stage": "domestic_downloaded", "progress": 75.0})
    return {**probed, "raw_file_path": str(dl_tmp), "already_trimmed": False}
