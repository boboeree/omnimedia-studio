"""Multi-source keyword B-Roll footage search & downloader with zero-key live APIs and procedural fallback."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import html
import math
import os
import re
import shutil
import subprocess
import uuid
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, quote, unquote, urlparse

import httpx
from PIL import Image, ImageDraw, ImageFont

from packages.core.config import resolve_cjk_font
from packages.core.media_probe import extract_frame, probe_media

from .storage_repo import (
    BROLL_DIR,
    COVERS_DIR,
    HARVEST_TMP_DIR,
    infer_orientation,
    normalize_tags,
    read_studio_setting,
    register_harvested_material,
)

WIKIMEDIA_API_URL = "https://commons.wikimedia.org/w/api.php"
ARCHIVE_SEARCH_URL = "https://archive.org/advancedsearch.php"
PEXELS_VIDEO_URL = "https://api.pexels.com/videos/search"
PIXABAY_VIDEO_URL = "https://pixabay.com/api/videos/"

BROLL_USER_AGENT = "OmniMediaStudio/3.0 (https://github.com/omnimedia-studio; media-harvester) httpx/0.27"

# Bilingual CJK -> English keyword expansion for Wikimedia Commons & Internet Archive search recall
_CJK_KEYWORD_EXPANSIONS: dict[str, str] = {
    "科技": "technology innovation",
    "人工智能": "artificial intelligence robot",
    "大模型": "data center server computer",
    "芯片": "microchip semiconductor circuit",
    "算力": "supercomputer server rack",
    "代码": "programming code screen",
    "编程": "software programming computer",
    "数据": "data visualization network",
    "机器人": "robotics automation robot",
    "城市": "city skyline timelapse",
    "夜景": "night city traffic lights",
    "商业": "business office finance",
    "金融": "stock market finance trading",
    "自然": "nature landscape clouds",
    "太空": "space earth orbit",
    "医疗": "medical laboratory science",
    "汽车": "electric vehicle driving",
    "新能源": "solar wind energy",
}

_PROCEDURAL_THEMES: tuple[dict[str, Any], ...] = (
    {
        "theme": "cyber_grid",
        "title_suffix": "赛博算力矩阵动态空镜",
        "bg_top": (10, 15, 30),
        "bg_bottom": (18, 34, 64),
        "accent": (56, 189, 248),
        "accent_alt": (99, 102, 241),
    },
    {
        "theme": "editorial_data",
        "title_suffix": "深色商业数据脉冲空镜",
        "bg_top": (18, 18, 24),
        "bg_bottom": (38, 24, 34),
        "accent": (244, 114, 182),
        "accent_alt": (251, 191, 36),
    },
    {
        "theme": "emerald_circuit",
        "title_suffix": "流光芯片电路微距空镜",
        "bg_top": (8, 22, 24),
        "bg_bottom": (14, 46, 44),
        "accent": (52, 211, 153),
        "accent_alt": (45, 212, 191),
    },
)


def _expand_broll_query(raw_query: str) -> str:
    q = (raw_query or "").strip() or "technology"
    expansions: list[str] = []
    for cjk, eng in _CJK_KEYWORD_EXPANSIONS.items():
        if cjk in q:
            expansions.append(eng)
    if expansions:
        return " ".join(expansions[:2])
    if re.search(r"[\u4e00-\u9fff]", q):
        ascii_tokens = " ".join(re.findall(r"[A-Za-z0-9]+", q))
        return f"{ascii_tokens} technology".strip() if ascii_tokens else f"{q} technology"
    return q


def _clean_html_tag(raw: str) -> str:
    return html.unescape(re.sub(r"<[^>]+>", "", raw or "")).strip()


def _matches_orientation(item_orient: str, target_orient: str) -> bool:
    if not target_orient or target_orient == "all":
        return True
    return item_orient == target_orient


def get_broll_provider_status() -> dict[str, Any]:
    """Return configured state of live zero-key and optional API-key B-roll providers."""
    pexels_key = read_studio_setting("pexels_api_key") or os.environ.get("PEXELS_API_KEY", "")
    pixabay_key = read_studio_setting("pixabay_api_key") or os.environ.get("PIXABAY_API_KEY", "")
    return {
        "wikimedia_commons": {"enabled": True, "requires_key": False, "live": True},
        "internet_archive": {"enabled": True, "requires_key": False, "live": True},
        "pexels": {"enabled": bool(pexels_key), "requires_key": True, "configured": bool(pexels_key)},
        "pixabay": {"enabled": bool(pixabay_key), "requires_key": True, "configured": bool(pixabay_key)},
        "studio_procedural_motion": {"enabled": True, "requires_key": False, "offline_guaranteed": True},
    }


def _search_wikimedia_commons(
    search_query: str,
    limit: int = 8,
    orientation: str = "all",
) -> list[dict[str, Any]]:
    """Query Wikimedia Commons MediaWiki API for open-licensed `.webm`/`.mp4`/`.ogv` videos and high-res photos."""
    headers = {"User-Agent": BROLL_USER_AGENT}
    collected: list[dict[str, Any]] = []

    search_expressions = [
        (f"{search_query} filetype:video", "video"),
        (f"{search_query} filetype:bitmap", "image_motion"),
    ]

    try:
        with httpx.Client(timeout=8.0, follow_redirects=True, headers=headers) as client:
            for gsr_expr, default_kind in search_expressions:
                if len(collected) >= limit * 2:
                    break
                resp = client.get(
                    WIKIMEDIA_API_URL,
                    params={
                        "action": "query",
                        "generator": "search",
                        "gsrnamespace": 6,
                        "gsrsearch": gsr_expr,
                        "gsrlimit": min(20, max(6, limit * 2)),
                        "prop": "imageinfo",
                        "iiprop": "url|size|dimensions|mime|mediatype|extmetadata",
                        "iiurlwidth": 640,
                        "format": "json",
                    },
                )
                if resp.status_code != 200 or "json" not in resp.headers.get("content-type", "").lower():
                    continue
                pages = ((resp.json().get("query") or {}).get("pages") or {})
                for page in pages.values():
                    ii_list = page.get("imageinfo") or []
                    if not ii_list:
                        continue
                    ii = ii_list[0]
                    url = str(ii.get("url") or "").strip()
                    mime = str(ii.get("mime") or "").lower()
                    if not url:
                        continue
                    is_video = mime.startswith("video/") or mime == "application/ogg" or url.lower().endswith((".webm", ".mp4", ".ogv"))
                    is_image = mime.startswith("image/") and not mime.endswith("svg+xml") and not mime.endswith("gif")
                    if not is_video and not is_image:
                        continue

                    width = int(ii.get("width") or 1280)
                    height = int(ii.get("height") or 720)
                    if is_image and (width < 800 or height < 500):
                        continue

                    item_orient = infer_orientation(width, height)
                    if not _matches_orientation(item_orient, orientation):
                        continue

                    size_bytes = int(ii.get("size") or 0)
                    dur_sec = round(float(ii.get("duration") or (8.0 if is_image else 0.0)), 2)
                    # Skip multi-hundred-MB raw conference dumps when compact B-roll clips exist
                    if is_video and size_bytes > 120 * 1024 * 1024:
                        continue

                    extmeta = ii.get("extmetadata") or {}
                    lic = _clean_html_tag(str((extmeta.get("LicenseShortName") or {}).get("value") or "CC Commons"))
                    artist = _clean_html_tag(str((extmeta.get("Artist") or {}).get("value") or "Wikimedia Contributor"))[:60]
                    raw_title = str(page.get("title") or "").removeprefix("File:")
                    clean_title = re.sub(r"\.[a-zA-Z0-9]{2,5}$", "", raw_title).replace("_", " ").strip()

                    # Rank short 3s-90s video clips highest
                    compact_bonus = 2 if (is_video and 2.0 <= dur_sec <= 95.0 and size_bytes <= 35 * 1024 * 1024) else (1 if is_video else 0)

                    collected.append(
                        {
                            "id": f"wikimedia_{page.get('pageid', uuid.uuid4().hex[:8])}",
                            "title": clean_title[:120] or f"Wikimedia {search_query}",
                            "source": "wikimedia",
                            "media_kind": "video" if is_video else default_kind,
                            "download_url": url.split("?utm_source=", 1)[0],
                            "page_url": str(ii.get("descriptionurl") or url),
                            "thumbnail": str(ii.get("thumburl") or url),
                            "duration_sec": dur_sec,
                            "width": width,
                            "height": height,
                            "orientation": item_orient,
                            "size_bytes": size_bytes,
                            "license": lic,
                            "author": artist,
                            "tags": ["wikimedia", "royalty_free", *search_query.split()[:2]],
                            "_rank": compact_bonus,
                        }
                    )
    except Exception:
        return []

    collected.sort(key=lambda x: (-int(x.get("_rank", 0)), int(x.get("size_bytes") or 0)))
    for item in collected:
        item.pop("_rank", None)
    return collected[:limit]


def _search_internet_archive(
    search_query: str,
    limit: int = 4,
    orientation: str = "all",
) -> list[dict[str, Any]]:
    """Query Internet Archive `advancedsearch.php` for open MPEG4 video items."""
    if orientation == "portrait":
        # Archive.org movies are predominantly landscape; skip only if strict portrait requested and plenty else
        pass
    headers = {"User-Agent": BROLL_USER_AGENT}
    items: list[dict[str, Any]] = []
    try:
        with httpx.Client(timeout=8.0, follow_redirects=True, headers=headers) as client:
            resp = client.get(
                ARCHIVE_SEARCH_URL,
                params={
                    "q": f"({search_query}) AND mediatype:(movies) AND format:(MPEG4) AND -collection:(opensource_movies)",
                    "fl[]": ["identifier", "title", "creator", "licenseurl", "item_size"],
                    "sort[]": "downloads desc",
                    "rows": max(4, min(12, limit * 2)),
                    "page": 1,
                    "output": "json",
                },
            )
            if resp.status_code != 200 or "json" not in resp.headers.get("content-type", "").lower():
                return []
            docs = ((resp.json().get("response") or {}).get("docs") or [])
            for doc in docs:
                ident = str(doc.get("identifier") or "").strip()
                if not ident:
                    continue
                item_size = int(doc.get("item_size") or 0)
                if item_size > 250 * 1024 * 1024:
                    continue
                creator = doc.get("creator")
                if isinstance(creator, list):
                    creator = ", ".join(str(c) for c in creator[:2])
                items.append(
                    {
                        "id": f"archive_{ident}",
                        "title": str(doc.get("title") or ident).strip()[:120],
                        "source": "archive_org",
                        "media_kind": "video",
                        "download_url": f"archive://item/{ident}",
                        "page_url": f"https://archive.org/details/{ident}",
                        "thumbnail": f"https://archive.org/services/img/{ident}",
                        "duration_sec": 15.0,
                        "width": 1280,
                        "height": 720,
                        "orientation": "landscape",
                        "size_bytes": item_size,
                        "license": str(doc.get("licenseurl") or "Internet Archive Open Access"),
                        "author": str(creator or "Internet Archive")[:60],
                        "tags": ["archive_org", "open_video", *search_query.split()[:2]],
                    }
                )
                if len(items) >= limit:
                    break
    except Exception:
        return []
    if orientation not in ("all", "", "landscape"):
        return []
    return items


def _search_pexels_videos(
    search_query: str,
    api_key: str,
    limit: int = 6,
    orientation: str = "all",
) -> list[dict[str, Any]]:
    if not api_key:
        return []
    params: dict[str, Any] = {"query": search_query, "per_page": min(15, max(4, limit))}
    if orientation in ("landscape", "portrait", "square"):
        params["orientation"] = orientation
    items: list[dict[str, Any]] = []
    try:
        with httpx.Client(timeout=8.0, headers={"Authorization": api_key, "User-Agent": BROLL_USER_AGENT}) as client:
            resp = client.get(PEXELS_VIDEO_URL, params=params)
            if resp.status_code != 200:
                return []
            for vid in (resp.json().get("videos") or [])[:limit]:
                vfiles = [vf for vf in (vid.get("video_files") or []) if vf.get("link")]
                if not vfiles:
                    continue
                vfiles.sort(key=lambda vf: abs(int(vf.get("height") or 720) - 720))
                chosen = vfiles[0]
                w = int(chosen.get("width") or vid.get("width") or 1280)
                h = int(chosen.get("height") or vid.get("height") or 720)
                items.append(
                    {
                        "id": f"pexels_{vid.get('id')}",
                        "title": f"Pexels · {search_query} #{vid.get('id')}",
                        "source": "pexels",
                        "media_kind": "video",
                        "download_url": str(chosen["link"]),
                        "page_url": str(vid.get("url") or ""),
                        "thumbnail": str(vid.get("image") or ""),
                        "duration_sec": float(vid.get("duration") or 10.0),
                        "width": w,
                        "height": h,
                        "orientation": infer_orientation(w, h),
                        "size_bytes": int(chosen.get("size") or 0),
                        "license": "Pexels Free License",
                        "author": str((vid.get("user") or {}).get("name") or "Pexels Creator"),
                        "tags": ["pexels", "hd_broll", *search_query.split()[:2]],
                    }
                )
    except Exception:
        return []
    return items


def _search_pixabay_videos(
    search_query: str,
    api_key: str,
    limit: int = 6,
    orientation: str = "all",
) -> list[dict[str, Any]]:
    if not api_key:
        return []
    items: list[dict[str, Any]] = []
    try:
        with httpx.Client(timeout=8.0, headers={"User-Agent": BROLL_USER_AGENT}) as client:
            resp = client.get(
                PIXABAY_VIDEO_URL,
                params={"key": api_key, "q": search_query, "per_page": min(15, max(3, limit))},
            )
            if resp.status_code != 200:
                return []
            for hit in (resp.json().get("hits") or [])[:limit]:
                vids = hit.get("videos") or {}
                chosen = vids.get("medium") or vids.get("small") or vids.get("large") or {}
                if not chosen.get("url"):
                    continue
                w = int(chosen.get("width") or 1280)
                h = int(chosen.get("height") or 720)
                item_orient = infer_orientation(w, h)
                if not _matches_orientation(item_orient, orientation):
                    continue
                items.append(
                    {
                        "id": f"pixabay_{hit.get('id')}",
                        "title": f"Pixabay · {hit.get('tags') or search_query}"[:120],
                        "source": "pixabay",
                        "media_kind": "video",
                        "download_url": str(chosen["url"]),
                        "page_url": str(hit.get("pageURL") or ""),
                        "thumbnail": str(chosen.get("thumbnail") or ""),
                        "duration_sec": float(hit.get("duration") or 10.0),
                        "width": w,
                        "height": h,
                        "orientation": item_orient,
                        "size_bytes": int(chosen.get("size") or 0),
                        "license": "Pixabay Content License",
                        "author": str(hit.get("user") or "Pixabay Creator"),
                        "tags": ["pixabay", "broll", *normalize_tags(str(hit.get("tags") or ""))[:3]],
                    }
                )
    except Exception:
        return []
    return items


def _build_procedural_presets(
    raw_query: str,
    orientation: str = "all",
    count: int = 3,
) -> list[dict[str, Any]]:
    """Build guaranteed offline/instant Studio Procedural Motion B-Roll presets."""
    target_orient = "portrait" if orientation == "portrait" else "landscape"
    w, h = (1080, 1920) if target_orient == "portrait" else (1280, 720)
    topic = (raw_query or "科技前沿").strip()[:32]
    presets: list[dict[str, Any]] = []
    for idx in range(max(1, count)):
        spec = _PROCEDURAL_THEMES[idx % len(_PROCEDURAL_THEMES)]
        theme = spec["theme"]
        spec_url = f"procedural://{theme}?query={quote(topic)}&orientation={target_orient}"
        presets.append(
            {
                "id": f"procedural_{theme}_{target_orient}_{idx + 1}",
                "title": f"{topic} · {spec['title_suffix']}",
                "source": "procedural",
                "media_kind": "procedural_motion",
                "download_url": spec_url,
                "page_url": spec_url,
                "thumbnail": "",
                "duration_sec": 6.0,
                "width": w,
                "height": h,
                "orientation": target_orient,
                "size_bytes": 0,
                "license": "OmniMedia Studio First-Party Procedural",
                "author": "OmniMedia Motion Synthesizer",
                "tags": ["procedural", "motion_broll", theme, topic],
            }
        )
    return presets


def search_broll_footage(
    query: str,
    limit: int = 12,
    orientation: str = "all",
) -> dict[str, Any]:
    """Search multi-source royalty-free B-roll footage across Wikimedia, Internet Archive, Pexels, Pixabay & Studio Motion."""
    raw_query = (query or "").strip() or "technology"
    expanded = _expand_broll_query(raw_query)
    safe_limit = max(1, min(40, int(limit or 12)))
    norm_orient = (orientation or "all").strip().lower()
    if norm_orient not in ("all", "landscape", "portrait", "square"):
        norm_orient = "all"

    pexels_key = read_studio_setting("pexels_api_key") or os.environ.get("PEXELS_API_KEY", "")
    pixabay_key = read_studio_setting("pixabay_api_key") or os.environ.get("PIXABAY_API_KEY", "")

    tasks: dict[str, Any] = {}
    with ThreadPoolExecutor(max_workers=4) as pool:
        tasks["wikimedia"] = pool.submit(_search_wikimedia_commons, expanded, max(6, safe_limit), norm_orient)
        tasks["archive_org"] = pool.submit(_search_internet_archive, expanded, max(3, safe_limit // 2), norm_orient)
        if pexels_key:
            tasks["pexels"] = pool.submit(_search_pexels_videos, expanded, pexels_key, safe_limit // 2 + 2, norm_orient)
        if pixabay_key:
            tasks["pixabay"] = pool.submit(_search_pixabay_videos, expanded, pixabay_key, safe_limit // 2 + 2, norm_orient)

        provider_results: dict[str, list[dict[str, Any]]] = {}
        for name, fut in tasks.items():
            try:
                provider_results[name] = fut.result(timeout=10.0)
            except Exception:
                provider_results[name] = []

    merged: list[dict[str, Any]] = []
    for pname in ("pexels", "pixabay", "wikimedia", "archive_org"):
        merged.extend(provider_results.get(pname, []))

    # Reserve at least 2 procedural presets (or fill remaining slots up to safe_limit if offline/rate-limited)
    live_cap = max(0, safe_limit - 2) if safe_limit >= 4 else safe_limit
    trimmed_live = merged[:live_cap]
    needed_procedural = max(1 if safe_limit >= 2 else 0, safe_limit - len(trimmed_live))
    procedural_items = _build_procedural_presets(raw_query, orientation=norm_orient, count=max(1, needed_procedural))

    final_items = (trimmed_live + procedural_items)[:safe_limit]
    provider_counts: dict[str, int] = {}
    for item in final_items:
        src = str(item.get("source") or "unknown")
        provider_counts[src] = provider_counts.get(src, 0) + 1

    return {
        "ok": True,
        "query": raw_query,
        "expanded_query": expanded,
        "orientation": norm_orient,
        "count": len(final_items),
        "providers_queried": [*tasks.keys(), "procedural"],
        "provider_counts": provider_counts,
        "items": final_items,
    }


# ---------------------------------------------------------------------------
# Procedural Motion Canvas + FFmpeg Ken Burns B-Roll Synthesizer & Downloader
# ---------------------------------------------------------------------------


def _render_procedural_frame_png(
    out_png: Path,
    *,
    topic: str,
    theme: str = "cyber_grid",
    orientation: str = "landscape",
) -> tuple[int, int]:
    """Render an oversampled high-contrast CJK/tech visual frame for Ken Burns motion synthesis."""
    target_w, target_h = (1080, 1920) if orientation == "portrait" else (1280, 720)
    # Render 1.25x oversampled canvas so zoompan never blurs
    cw, ch = int(target_w * 1.25), int(target_h * 1.25)

    spec = next((t for t in _PROCEDURAL_THEMES if t["theme"] == theme), _PROCEDURAL_THEMES[0])
    bg_top = spec["bg_top"]
    bg_bot = spec["bg_bottom"]
    acc = spec["accent"]
    acc2 = spec["accent_alt"]

    img = Image.new("RGB", (cw, ch), bg_top)
    draw = ImageDraw.Draw(img)

    # Smooth vertical gradient bands
    bands = 64
    for b in range(bands):
        t = b / max(1, bands - 1)
        r = int(bg_top[0] + (bg_bot[0] - bg_top[0]) * t)
        g = int(bg_top[1] + (bg_bot[1] - bg_top[1]) * t)
        bl = int(bg_top[2] + (bg_bot[2] - bg_top[2]) * t)
        y0 = int(b * ch / bands)
        y1 = int((b + 1) * ch / bands) + 1
        draw.rectangle((0, y0, cw, y1), fill=(r, g, bl))

    # Geometric perspective/HUD grid
    step = 80
    grid_color = (min(255, bg_bot[0] + 22), min(255, bg_bot[1] + 28), min(255, bg_bot[2] + 38))
    for gx in range(0, cw, step):
        draw.line([(gx, 0), (gx, ch)], fill=grid_color, width=1)
    for gy in range(0, ch, step):
        draw.line([(0, gy), (cw, gy)], fill=grid_color, width=1)

    # Telemetry bars & glowing nodes
    cx, cy = cw // 2, ch // 2
    for ring in (140, 240, 350):
        draw.ellipse((cx - ring, cy - ring, cx + ring, cy + ring), outline=acc2, width=2)

    bar_base_y = int(ch * 0.76)
    num_bars = 28 if orientation != "portrait" else 20
    bar_gap = int((cw * 0.72) / num_bars)
    start_x = int(cw * 0.14)
    for i in range(num_bars):
        bx = start_x + i * bar_gap
        bh = int(45 + 135 * abs(math.sin(i * 0.53 + 0.7)))
        c = acc if i % 2 == 0 else acc2
        draw.rounded_rectangle((bx, bar_base_y - bh, bx + max(8, bar_gap - 10), bar_base_y), radius=4, fill=c)

    # Typography overlay using host CJK font
    try:
        font_path = resolve_cjk_font(prefer_serif=False)
        f_tag = ImageFont.truetype(font_path, 26)
        f_title = ImageFont.truetype(font_path, 62 if orientation != "portrait" else 56)
        f_sub = ImageFont.truetype(font_path, 28)

        margin_x = int(cw * 0.14)
        top_y = int(ch * 0.22)
        draw.rounded_rectangle((margin_x, top_y, margin_x + 310, top_y + 46), radius=8, outline=acc, width=2)
        draw.text((margin_x + 18, top_y + 8), "OMNIMEDIA · MOTION B-ROLL", fill=acc, font=f_tag)
        draw.text((margin_x, top_y + 74), (topic or "前沿科技洞察")[:18], fill=(248, 250, 252), font=f_title)
        draw.text(
            (margin_x, top_y + 162),
            f"STUDIO PROCEDURAL FOOTAGE · {theme.upper()} · {target_w}x{target_h}",
            fill=(148, 163, 184),
            font=f_sub,
        )
    except Exception:
        pass

    out_png.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_png, "PNG")
    return target_w, target_h


def _animate_image_to_mp4(
    image_path: Path,
    out_mp4: Path,
    *,
    width: int = 1280,
    height: int = 720,
    duration_sec: float = 6.0,
) -> Path:
    """Animate a still frame into a smooth Ken Burns H.264 `+faststart` `.mp4` clip."""
    safe_dur = max(2.0, min(20.0, float(duration_sec or 6.0)))
    fps = 25
    total_frames = int(round(safe_dur * fps))
    out_mp4.parent.mkdir(parents=True, exist_ok=True)

    # Pre-normalize aspect ratio & oversample cleanly via Pillow to prevent zoompan jitter
    norm_png = image_path.parent / f"kenburns_src_{uuid.uuid4().hex[:6]}.png"
    with Image.open(image_path) as im:
        rgb = im.convert("RGB")
        over_w, over_h = int(width * 1.24), int(height * 1.24)
        scale = max(over_w / max(1, rgb.width), over_h / max(1, rgb.height))
        resized = rgb.resize((max(over_w, int(rgb.width * scale)), max(over_h, int(rgb.height * scale))))
        left = (resized.width - over_w) // 2
        top = (resized.height - over_h) // 2
        cropped = resized.crop((left, top, left + over_w, top + over_h))
        cropped.save(norm_png, "PNG")

    vf = (
        f"zoompan=z='min(zoom+0.0011,1.18)':"
        f"x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':"
        f"d={total_frames}:s={width}x{height}:fps={fps},"
        f"format=yuv420p"
    )
    cmd = [
        "ffmpeg",
        "-y",
        "-loop",
        "1",
        "-i",
        str(norm_png),
        "-vf",
        vf,
        "-t",
        f"{safe_dur:.2f}",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "22",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        str(out_mp4),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
    norm_png.unlink(missing_ok=True)
    if res.returncode != 0 or not out_mp4.is_file() or out_mp4.stat().st_size < 1024:
        raise RuntimeError(f"Ken Burns 动态空镜渲染失败: {(res.stderr or '')[-240:]}")
    return out_mp4


def _resolve_archive_mp4_url(identifier: str) -> str:
    """Resolve an Internet Archive item identifier to its cleanest direct `.mp4` download URL."""
    headers = {"User-Agent": BROLL_USER_AGENT}
    with httpx.Client(timeout=10.0, follow_redirects=True, headers=headers) as client:
        resp = client.get(f"https://archive.org/metadata/{identifier}")
        resp.raise_for_status()
        files = resp.json().get("files") or []

    mp4_candidates: list[tuple[int, str]] = []
    for f in files:
        name = str(f.get("name") or "")
        if not name.lower().endswith(".mp4"):
            continue
        sz = int(f.get("size") or 0) if str(f.get("size") or "").isdigit() else 50_000_000
        mp4_candidates.append((sz, name))

    if not mp4_candidates:
        raise RuntimeError(f"Internet Archive 条目 {identifier} 未包含可用 MP4 文件")

    # Pick compact MP4 (>100KB, smallest reasonable size for fast B-roll harvest)
    valid = [c for c in mp4_candidates if c[0] >= 100_000] or mp4_candidates
    valid.sort(key=lambda x: x[0])
    chosen_name = valid[0][1]
    return f"https://archive.org/download/{identifier}/{quote(chosen_name)}"


def download_broll_item(
    source_url_or_spec: str | dict[str, Any],
    title: str = "",
    source: str = "wikimedia",
    tags: list[str] | str | None = None,
    max_seconds: int | float = 12,
) -> dict[str, Any]:
    """Download or synthesize a B-roll item into normalized H.264 `+faststart` `.mp4` in `storage/broll/`."""
    spec_dict: dict[str, Any] = {}
    if isinstance(source_url_or_spec, dict):
        spec_dict = dict(source_url_or_spec)
        raw_url = str(spec_dict.get("download_url") or spec_dict.get("url") or spec_dict.get("page_url") or "")
        title = title or str(spec_dict.get("title") or "")
        source = str(spec_dict.get("source") or source or "wikimedia")
        if tags is None:
            tags = spec_dict.get("tags")
    else:
        raw_url = str(source_url_or_spec or "").strip()

    if not raw_url:
        raise ValueError("download_broll_item 需要有效的下载链接或 B-Roll 条目字典")

    safe_max_sec = max(2.0, min(90.0, float(max_seconds or 12.0)))
    uid = uuid.uuid4().hex[:8]
    safe_src = re.sub(r"[^a-z0-9_]", "", (source or "broll").lower())[:16] or "broll"
    out_mp4 = BROLL_DIR / f"broll_{safe_src}_{uid}.mp4"
    out_cover = COVERS_DIR / f"broll_{safe_src}_{uid}.jpg"
    work_dir = HARVEST_TMP_DIR / f"broll_{uid}"
    work_dir.mkdir(parents=True, exist_ok=True)

    license_name = str(spec_dict.get("license") or "")
    author = str(spec_dict.get("author") or source)
    effective_source = source

    try:
        # Path A: Studio Procedural Motion B-Roll Synthesizer
        if raw_url.startswith("procedural://") or source == "procedural":
            parsed = urlparse(raw_url if "://" in raw_url else f"procedural://cyber_grid?query={quote(raw_url)}")
            theme = parsed.netloc or "cyber_grid"
            qs = parse_qs(parsed.query)
            topic = unquote((qs.get("query") or [title or "前沿科技"])[0])
            orient = (qs.get("orientation") or [str(spec_dict.get("orientation") or "landscape")])[0]
            frame_png = work_dir / "procedural_frame.png"
            tw, th = _render_procedural_frame_png(frame_png, topic=topic, theme=theme, orientation=orient)
            _animate_image_to_mp4(frame_png, out_mp4, width=tw, height=th, duration_sec=min(safe_max_sec, 8.0))
            effective_source = "procedural"
            title = title or f"{topic} · 动态空镜"
            license_name = license_name or "OmniMedia Studio First-Party Procedural"
            author = author or "OmniMedia Motion Synthesizer"
        else:
            # Resolve Archive.org identifier URLs if needed
            active_url = raw_url
            if raw_url.startswith("archive://item/"):
                ident = raw_url.removeprefix("archive://item/").strip("/")
                active_url = _resolve_archive_mp4_url(ident)
                effective_source = "archive_org"
            elif "archive.org/details/" in raw_url:
                ident = raw_url.split("archive.org/details/", 1)[1].split("/", 1)[0].split("?", 1)[0]
                active_url = _resolve_archive_mp4_url(ident)
                effective_source = "archive_org"

            low_path = urlparse(active_url).path.lower()
            is_still_image = (
                spec_dict.get("media_kind") == "image_motion"
                or low_path.endswith((".jpg", ".jpeg", ".png", ".webp"))
            )

            headers = {"User-Agent": BROLL_USER_AGENT}
            transcoded_ok = False

            if is_still_image:
                with httpx.Client(timeout=20.0, follow_redirects=True, headers=headers) as client:
                    r = client.get(active_url)
                    r.raise_for_status()
                    img_file = work_dir / "still_source.img"
                    img_file.write_bytes(r.content)
                orient = str(spec_dict.get("orientation") or "landscape")
                tw, th = (1080, 1920) if orient == "portrait" else (1280, 720)
                _animate_image_to_mp4(img_file, out_mp4, width=tw, height=th, duration_sec=min(safe_max_sec, 8.0))
                transcoded_ok = True
            else:
                # Primary: Direct FFmpeg HTTP Range stream pull (fast even on long remote videos!)
                hdr_blob = f"User-Agent: {BROLL_USER_AGENT}\r\n"
                ff_cmd = [
                    "ffmpeg",
                    "-y",
                    "-headers",
                    hdr_blob,
                    "-i",
                    active_url,
                    "-t",
                    f"{safe_max_sec:.2f}",
                    "-vf",
                    "scale='min(1280,iw)':-2,scale=trunc(iw/2)*2:trunc(ih/2)*2",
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
                    str(out_mp4),
                ]
                res = subprocess.run(ff_cmd, capture_output=True, text=True, timeout=60)
                if res.returncode == 0 and out_mp4.is_file() and out_mp4.stat().st_size >= 1024:
                    transcoded_ok = True
                else:
                    # Secondary: Chunked HTTPX download + local FFmpeg H.264 normalization
                    try:
                        dl_raw = work_dir / "remote_broll.bin"
                        with httpx.Client(timeout=25.0, follow_redirects=True, headers=headers) as client:
                            with client.stream("GET", active_url) as sr:
                                sr.raise_for_status()
                                total = 0
                                with dl_raw.open("wb") as fh:
                                    for chunk in sr.iter_bytes(65536):
                                        fh.write(chunk)
                                        total += len(chunk)
                                        if total >= 45 * 1024 * 1024:
                                            break
                        if dl_raw.is_file() and dl_raw.stat().st_size > 1024:
                            res2 = subprocess.run(
                                [
                                    "ffmpeg",
                                    "-y",
                                    "-i",
                                    str(dl_raw),
                                    "-t",
                                    f"{safe_max_sec:.2f}",
                                    "-vf",
                                    "scale='min(1280,iw)':-2,scale=trunc(iw/2)*2:trunc(ih/2)*2",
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
                                    str(out_mp4),
                                ],
                                capture_output=True,
                                text=True,
                                timeout=60,
                            )
                            if res2.returncode == 0 and out_mp4.is_file() and out_mp4.stat().st_size >= 1024:
                                transcoded_ok = True
                    except Exception:
                        transcoded_ok = False

            # Guaranteed resilience fallback: Procedural Motion Synthesizer if remote host rate-limited/unreachable
            if not transcoded_ok:
                frame_png = work_dir / "fallback_frame.png"
                fallback_topic = title or Path(urlparse(raw_url).path).stem or "科技动态空镜"
                tw, th = _render_procedural_frame_png(frame_png, topic=fallback_topic, theme="cyber_grid")
                _animate_image_to_mp4(frame_png, out_mp4, width=tw, height=th, duration_sec=min(safe_max_sec, 6.0))
                effective_source = f"{effective_source}_procedural_fallback"

        extract_frame(out_mp4, out_cover, timestamp_sec=0.5)
        probed = probe_media(out_mp4)
        if not probed.get("exists") or not probed.get("has_video"):
            raise RuntimeError(f"B-Roll 视频校验未通过: {out_mp4}")

        clean_title = (title or Path(urlparse(raw_url).path).stem.replace("_", " ") or "B-Roll 动态空镜").strip()[:150]
        final_tags = normalize_tags(["broll", effective_source, *(normalize_tags(tags))])

        record = register_harvested_material(
            title=clean_title,
            source_platform=effective_source,
            source_provider=f"broll_{effective_source}",
            source_url=str(spec_dict.get("page_url") or raw_url),
            asset_type="video",
            category="broll",
            file_path=out_mp4,
            cover_path=out_cover if out_cover.is_file() else None,
            license_name=license_name or "Royalty-Free / Open License",
            author=author,
            watermark_removed=1,
            tags=final_tags,
            metadata={
                "broll_source": effective_source,
                "original_download_url": raw_url,
                "max_seconds": safe_max_sec,
            },
        )
        return {"ok": True, "asset": record, **record}
    finally:
        shutil.rmtree(work_dir, ignore_errors=True)
