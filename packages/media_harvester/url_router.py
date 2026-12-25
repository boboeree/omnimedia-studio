"""Universal copy-paste share text parser, 15-platform URL router, and short-link redirect resolver."""

from __future__ import annotations

import re
from typing import Any
from urllib.parse import parse_qs, urlparse

import httpx

DESKTOP_UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/128.0.0.0 Safari/537.36"
)

MOBILE_UA = (
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) "
    "AppleWebKit/605.1.15 (KHTML, like Gecko) "
    "Version/17.5 Mobile/15E148 Safari/604.1"
)

# 15 canonical platform entries (14 named platforms + generic direct stream/site)
PLATFORM_CATALOG: dict[str, dict[str, Any]] = {
    "douyin": {
        "key": "douyin",
        "label": "抖音 Douyin",
        "domains": ["douyin.com", "v.douyin.com", "iesdouyin.com"],
        "short_domains": ["v.douyin.com"],
        "is_domestic": True,
        "prefer_mobile_ua": True,
        "watermark_free": True,
        "engine": "yt_dlp+domestic_resolver",
    },
    "kuaishou": {
        "key": "kuaishou",
        "label": "快手 Kuaishou",
        "domains": ["kuaishou.com", "v.kuaishou.com", "chenzhongtech.com"],
        "short_domains": ["v.kuaishou.com"],
        "is_domestic": True,
        "prefer_mobile_ua": True,
        "watermark_free": True,
        "engine": "yt_dlp+domestic_resolver",
    },
    "xiaohongshu": {
        "key": "xiaohongshu",
        "label": "小红书 Xiaohongshu",
        "domains": ["xiaohongshu.com", "xhslink.com"],
        "short_domains": ["xhslink.com"],
        "is_domestic": True,
        "prefer_mobile_ua": True,
        "watermark_free": True,
        "engine": "yt_dlp+domestic_resolver",
    },
    "bilibili": {
        "key": "bilibili",
        "label": "哔哩哔哩 Bilibili",
        "domains": ["bilibili.com", "b23.tv", "bili2233.cn"],
        "short_domains": ["b23.tv", "bili2233.cn"],
        "is_domestic": True,
        "prefer_mobile_ua": False,
        "watermark_free": True,
        "engine": "yt_dlp+domestic_resolver",
    },
    "weibo": {
        "key": "weibo",
        "label": "微博视频 Weibo",
        "domains": ["weibo.com", "video.weibo.com", "h5.video.weibo.com", "weibo.cn", "m.weibo.cn"],
        "short_domains": ["t.cn"],
        "is_domestic": True,
        "prefer_mobile_ua": True,
        "watermark_free": True,
        "engine": "yt_dlp+domestic_resolver",
    },
    "ixigua": {
        "key": "ixigua",
        "label": "西瓜视频 Ixigua",
        "domains": ["ixigua.com", "v.ixigua.com"],
        "short_domains": ["v.ixigua.com"],
        "is_domestic": True,
        "prefer_mobile_ua": False,
        "watermark_free": False,
        "engine": "yt_dlp",
    },
    "wechat_mp": {
        "key": "wechat_mp",
        "label": "微信公众平台 / 视频号",
        "domains": ["mp.weixin.qq.com", "channels.weixin.qq.com"],
        "short_domains": [],
        "is_domestic": True,
        "prefer_mobile_ua": True,
        "watermark_free": False,
        "engine": "yt_dlp",
    },
    "youtube": {
        "key": "youtube",
        "label": "YouTube / Shorts",
        "domains": ["youtube.com", "youtu.be", "youtube-nocookie.com"],
        "short_domains": ["youtu.be"],
        "is_domestic": False,
        "prefer_mobile_ua": False,
        "watermark_free": True,
        "engine": "yt_dlp",
    },
    "tiktok": {
        "key": "tiktok",
        "label": "TikTok",
        "domains": ["tiktok.com", "vm.tiktok.com", "vt.tiktok.com"],
        "short_domains": ["vm.tiktok.com", "vt.tiktok.com"],
        "is_domestic": False,
        "prefer_mobile_ua": True,
        "watermark_free": True,
        "engine": "yt_dlp",
    },
    "twitter_x": {
        "key": "twitter_x",
        "label": "X (Twitter)",
        "domains": ["x.com", "twitter.com", "fxtwitter.com", "vxtwitter.com", "t.co"],
        "short_domains": ["t.co"],
        "is_domestic": False,
        "prefer_mobile_ua": False,
        "watermark_free": True,
        "engine": "yt_dlp",
    },
    "vimeo": {
        "key": "vimeo",
        "label": "Vimeo",
        "domains": ["vimeo.com", "player.vimeo.com"],
        "short_domains": [],
        "is_domestic": False,
        "prefer_mobile_ua": False,
        "watermark_free": True,
        "engine": "yt_dlp",
    },
    "reddit": {
        "key": "reddit",
        "label": "Reddit Video",
        "domains": ["reddit.com", "v.redd.it", "redd.it"],
        "short_domains": ["redd.it"],
        "is_domestic": False,
        "prefer_mobile_ua": False,
        "watermark_free": True,
        "engine": "yt_dlp",
    },
    "wikimedia": {
        "key": "wikimedia",
        "label": "Wikimedia Commons",
        "domains": ["commons.wikimedia.org", "upload.wikimedia.org", "wikimedia.org", "wikipedia.org"],
        "short_domains": [],
        "is_domestic": False,
        "prefer_mobile_ua": False,
        "watermark_free": True,
        "engine": "yt_dlp+direct_stream",
    },
    "archive_org": {
        "key": "archive_org",
        "label": "Internet Archive",
        "domains": ["archive.org"],
        "short_domains": [],
        "is_domestic": False,
        "prefer_mobile_ua": False,
        "watermark_free": True,
        "engine": "yt_dlp+direct_stream",
    },
    "generic": {
        "key": "generic",
        "label": "通用流媒体 / 直链 (MP4/M3U8/WebM)",
        "domains": ["*.mp4", "*.m3u8", "*.webm", "*.mov", "*.ogv", "*.mp3", "1800+ yt-dlp sites"],
        "short_domains": [],
        "is_domestic": False,
        "prefer_mobile_ua": False,
        "watermark_free": False,
        "engine": "yt_dlp+ffmpeg_direct",
    },
}

_URL_RE = re.compile(
    r"(?:https?|procedural|archive)://[^\s\u4e00-\u9fff，。！？；：、“”‘’（）【】《》「」『』\"'<>]+",
    re.IGNORECASE,
)
_BV_RE = re.compile(r"\b(BV[0-9A-Za-z]{10})\b")
_AV_RE = re.compile(r"(?:^|[^A-Za-z0-9])(av\d{3,14})(?:[^0-9]|$)", re.IGNORECASE)
_BRACKET_TITLE_RE = re.compile(r"[【《「『]([^】》」』]{2,80})[】》」』]")

_DY_ID_RE = re.compile(r"/(?:video|note|share/video|share/slides)/(\d{15,24})")
_KS_ID_RE = re.compile(r"/(?:short-video|photo|fw/photo)/([0-9A-Za-z_-]{10,32})")
_XHS_ID_RE = re.compile(r"/(?:explore|discovery/item|notes|item)/([0-9a-fA-F]{16,32})")
_WEIBO_FID_RE = re.compile(r"(1034:[0-9a-zA-Z]{16,40})")
_WEIBO_BID_RE = re.compile(r"weibo\.(?:com|cn)/(?:\d+|detail|status)/([0-9A-Za-z]{8,24})")
_YT_ID_RE = re.compile(
    r"(?:youtu\.be/|youtube\.com/(?:shorts/|embed/|live/|v/)|[?&]v=)([0-9A-Za-z_-]{11})"
)
_TIKTOK_ID_RE = re.compile(r"/video/(\d{15,24})")
_TWEET_ID_RE = re.compile(r"/status(?:es)?/(\d{10,24})")
_VIMEO_ID_RE = re.compile(r"vimeo\.com/(?:video/|channels/[^/]+/)?(\d{6,15})")
_REDDIT_ID_RE = re.compile(r"(?:comments/|v\.redd\.it/|redd\.it/)([0-9a-zA-Z]{5,16})")

_DIRECT_MEDIA_EXTS = (
    ".mp4",
    ".m3u8",
    ".webm",
    ".mov",
    ".mkv",
    ".ogv",
    ".ogg",
    ".flv",
    ".ts",
    ".mp3",
    ".m4a",
    ".wav",
    ".aac",
    ".flac",
)

_ALL_SHORT_DOMAINS = {
    sd
    for spec in PLATFORM_CATALOG.values()
    for sd in spec.get("short_domains", [])
} | {"bit.ly", "tinyurl.com", "is.gd", "dwz.cn", "url.cn"}


def _clean_extracted_url(raw_url: str) -> str:
    return raw_url.strip().rstrip(".,;:!?)]}，。；：！？）】》\"'")


def _host_matches(host: str, domain: str) -> bool:
    h = host.lower().split(":", 1)[0]
    d = domain.lower()
    return h == d or h.endswith("." + d)


def _is_direct_media_url(url: str) -> bool:
    try:
        path_low = urlparse(url).path.lower()
    except ValueError:
        return False
    return any(path_low.endswith(ext) for ext in _DIRECT_MEDIA_EXTS)


def _classify_url(url: str) -> tuple[str, str, str]:
    """Return `(platform, item_id, bvid)` for a clean HTTP(S)/procedural/archive URL."""
    try:
        parsed = urlparse(url)
    except ValueError:
        return ("generic", "", "")

    scheme = (parsed.scheme or "").lower()
    if scheme == "procedural":
        return ("procedural", f"{parsed.netloc}?{parsed.query}", "")
    if scheme == "archive":
        ident = parsed.path.strip("/") or parsed.netloc
        return ("archive_org", ident, "")

    host = (parsed.netloc or "").lower().split(":", 1)[0]
    query = parse_qs(parsed.query)

    # 1. Douyin
    if any(_host_matches(host, d) for d in ("douyin.com", "v.douyin.com", "iesdouyin.com")):
        m = _DY_ID_RE.search(url)
        modal_id = (query.get("modal_id") or query.get("vid") or [""])[0]
        return ("douyin", m.group(1) if m else modal_id, "")

    # 2. Kuaishou
    if any(_host_matches(host, d) for d in ("kuaishou.com", "v.kuaishou.com", "chenzhongtech.com")):
        m = _KS_ID_RE.search(url)
        pid = (query.get("photoId") or [""])[0]
        return ("kuaishou", m.group(1) if m else pid, "")

    # 3. Xiaohongshu
    if any(_host_matches(host, d) for d in ("xiaohongshu.com", "xhslink.com")):
        m = _XHS_ID_RE.search(url)
        return ("xiaohongshu", m.group(1) if m else "", "")

    # 4. Bilibili
    if any(_host_matches(host, d) for d in ("bilibili.com", "b23.tv", "bili2233.cn")):
        bvm = _BV_RE.search(url)
        if bvm:
            return ("bilibili", bvm.group(1), bvm.group(1))
        avm = _AV_RE.search(parsed.path)
        if avm:
            aid = avm.group(1).lower()
            return ("bilibili", aid, "")
        bvid_q = (query.get("bvid") or [""])[0]
        if bvid_q:
            return ("bilibili", bvid_q, bvid_q)
        return ("bilibili", "", "")

    # 5. Weibo
    if any(_host_matches(host, d) for d in ("weibo.com", "weibo.cn", "t.cn")):
        fid_m = _WEIBO_FID_RE.search(url)
        if fid_m:
            return ("weibo", fid_m.group(1), "")
        fid_q = (query.get("fid") or [""])[0]
        if fid_q:
            return ("weibo", fid_q, "")
        bid_m = _WEIBO_BID_RE.search(url)
        return ("weibo", bid_m.group(1) if bid_m else "", "")

    # 6. Ixigua
    if any(_host_matches(host, d) for d in ("ixigua.com",)):
        xm = re.search(r"/(\d{15,24})", parsed.path)
        return ("ixigua", xm.group(1) if xm else "", "")

    # 7. WeChat MP / Channels
    if any(_host_matches(host, d) for d in ("mp.weixin.qq.com", "channels.weixin.qq.com")):
        sn = (query.get("sn") or query.get("__biz") or [""])[0]
        return ("wechat_mp", sn, "")

    # 8. YouTube / Shorts
    if any(_host_matches(host, d) for d in ("youtube.com", "youtu.be", "youtube-nocookie.com")):
        ym = _YT_ID_RE.search(url)
        return ("youtube", ym.group(1) if ym else "", "")

    # 9. TikTok
    if any(_host_matches(host, d) for d in ("tiktok.com",)):
        tm = _TIKTOK_ID_RE.search(url)
        return ("tiktok", tm.group(1) if tm else "", "")

    # 10. Twitter / X
    if any(_host_matches(host, d) for d in ("x.com", "twitter.com", "fxtwitter.com", "vxtwitter.com", "t.co")):
        twm = _TWEET_ID_RE.search(url)
        return ("twitter_x", twm.group(1) if twm else "", "")

    # 11. Vimeo
    if any(_host_matches(host, d) for d in ("vimeo.com",)):
        vm = _VIMEO_ID_RE.search(url)
        return ("vimeo", vm.group(1) if vm else "", "")

    # 12. Reddit
    if any(_host_matches(host, d) for d in ("reddit.com", "redd.it")):
        rm = _REDDIT_ID_RE.search(url)
        return ("reddit", rm.group(1) if rm else "", "")

    # 13. Wikimedia Commons / Wikipedia
    if any(_host_matches(host, d) for d in ("wikimedia.org", "wikipedia.org")):
        wm = re.search(r"File:([^/?#]+)", url)
        item_id = wm.group(1) if wm else PathLikeName(parsed.path)
        return ("wikimedia", item_id, "")

    # 14. Internet Archive
    if _host_matches(host, "archive.org"):
        am = re.search(r"/(?:details|download|embed)/([^/?#]+)", parsed.path)
        return ("archive_org", am.group(1) if am else "", "")

    return ("generic", "", "")


def PathLikeName(url_path: str) -> str:
    segs = [s for s in (url_path or "").split("/") if s]
    return segs[-1] if segs else ""


def resolve_short_url(
    url: str,
    timeout_sec: float = 10.0,
    use_mobile_ua: bool | None = None,
) -> dict[str, Any]:
    """Safely follow 301/302/307/308 redirects via `httpx` without downloading large media bodies."""
    clean = _clean_extracted_url(url or "")
    if not clean or not clean.lower().startswith(("http://", "https://")):
        return {
            "original_url": clean,
            "resolved_url": clean,
            "status_code": 0,
            "redirected": False,
            "history_count": 0,
        }

    try:
        host = (urlparse(clean).netloc or "").lower().split(":", 1)[0]
    except ValueError:
        host = ""

    if use_mobile_ua is None:
        use_mobile_ua = any(
            _host_matches(host, d)
            for d in ("v.douyin.com", "douyin.com", "v.kuaishou.com", "kuaishou.com", "xhslink.com", "tiktok.com", "weibo.cn", "t.cn")
        )

    ua = MOBILE_UA if use_mobile_ua else DESKTOP_UA
    headers = {
        "User-Agent": ua,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
    }

    final_url = clean
    status_code = 0
    history_count = 0

    try:
        with httpx.Client(
            follow_redirects=True,
            max_redirects=8,
            timeout=max(2.0, float(timeout_sec)),
            headers=headers,
        ) as client:
            with client.stream("GET", clean) as resp:
                status_code = int(resp.status_code)
                final_url = str(resp.url)
                history_count = len(resp.history)
                ctype = resp.headers.get("content-type", "").lower()
                # Check tiny HTML meta-refresh wrappers (common on t.cn / b23 / mobile share)
                if "text/html" in ctype and final_url == clean:
                    buf = b""
                    for chunk in resp.iter_bytes(8192):
                        buf += chunk
                        if len(buf) >= 24576:
                            break
                    snippet = buf.decode("utf-8", errors="ignore")
                    meta_m = re.search(
                        r'http-equiv=["\']?refresh["\']?[^>]*content=["\'][^"\']*url=([^"\'>\s]+)',
                        snippet,
                        flags=re.IGNORECASE,
                    )
                    if meta_m:
                        cand = meta_m.group(1).strip()
                        if cand.startswith(("http://", "https://")):
                            final_url = cand
    except httpx.HTTPError:
        pass

    return {
        "original_url": clean,
        "resolved_url": final_url,
        "status_code": status_code,
        "redirected": final_url != clean,
        "history_count": history_count,
    }


def parse_and_route_url(
    raw_input: str,
    resolve_redirects: bool = False,
    timeout_sec: float = 10.0,
) -> dict[str, Any]:
    """Normalize arbitrary share copy or URL across 15 platforms and classify extraction route."""
    text = (raw_input or "").strip()
    if not text:
        return {
            "valid": False,
            "platform": "unknown",
            "platform_label": "未识别链接",
            "url": "",
            "original_url": "",
            "raw_input": "",
            "share_title_hint": "",
            "item_id": "",
            "bvid": "",
            "is_domestic": False,
            "is_short_url": False,
            "is_direct_media": False,
            "recommended_engine": "none",
        }

    title_m = _BRACKET_TITLE_RE.search(text)
    share_title_hint = title_m.group(1).strip() if title_m else ""

    # 1. Extract explicit HTTP/HTTPS URL if present in share text
    url_match = _URL_RE.search(text)
    extracted_url = _clean_extracted_url(url_match.group(0)) if url_match else ""

    # 2. Handle bare Bilibili BV / av IDs without full URL
    bvid_in_text = ""
    bv_m = _BV_RE.search(text)
    if bv_m:
        bvid_in_text = bv_m.group(1)
        if not extracted_url:
            extracted_url = f"https://www.bilibili.com/video/{bvid_in_text}"

    if not extracted_url:
        av_m = _AV_RE.search(text)
        if av_m:
            aid = av_m.group(1).lower()
            extracted_url = f"https://www.bilibili.com/video/{aid}"

    if not extracted_url:
        return {
            "valid": False,
            "platform": "unknown",
            "platform_label": "未识别链接",
            "url": "",
            "original_url": "",
            "raw_input": text[:500],
            "share_title_hint": share_title_hint,
            "item_id": "",
            "bvid": "",
            "is_domestic": False,
            "is_short_url": False,
            "is_direct_media": False,
            "recommended_engine": "none",
        }

    try:
        orig_host = (urlparse(extracted_url).netloc or "").lower().split(":", 1)[0]
    except ValueError:
        orig_host = ""

    is_short_url = any(_host_matches(orig_host, sd) for sd in _ALL_SHORT_DOMAINS)
    active_url = extracted_url
    redirect_meta: dict[str, Any] = {}

    if resolve_redirects and is_short_url:
        redirect_meta = resolve_short_url(extracted_url, timeout_sec=timeout_sec)
        if redirect_meta.get("resolved_url"):
            active_url = str(redirect_meta["resolved_url"])

    platform, item_id, bvid = _classify_url(active_url)
    if not bvid and bvid_in_text and platform == "bilibili":
        bvid = bvid_in_text
        item_id = item_id or bvid_in_text

    # Normalize YouTube Shorts / youtu.be or Bilibili canonical URLs cleanly while preserving query when needed
    if platform == "bilibili" and bvid and _host_matches(orig_host, "b23.tv"):
        active_url = f"https://www.bilibili.com/video/{bvid}"

    is_direct_media = _is_direct_media_url(active_url)
    spec = PLATFORM_CATALOG.get(platform, PLATFORM_CATALOG["generic"])
    is_domestic = bool(spec.get("is_domestic", False))

    if is_domestic and platform in ("bilibili", "douyin", "kuaishou", "xiaohongshu", "weibo"):
        recommended_engine = "yt_dlp_with_domestic_fallback"
    elif is_direct_media:
        recommended_engine = "yt_dlp_or_ffmpeg_direct"
    else:
        recommended_engine = "yt_dlp"

    return {
        "valid": True,
        "platform": platform,
        "platform_label": str(spec.get("label") or platform),
        "url": active_url,
        "original_url": extracted_url,
        "raw_input": text[:500],
        "share_title_hint": share_title_hint,
        "item_id": item_id,
        "bvid": bvid,
        "is_domestic": is_domestic,
        "is_short_url": is_short_url,
        "is_direct_media": is_direct_media,
        "watermark_free_supported": bool(spec.get("watermark_free", False)),
        "recommended_engine": recommended_engine,
        "redirect_resolved": bool(redirect_meta.get("redirected", False)),
    }
