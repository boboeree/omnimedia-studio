"""Douyin / TikTok watermark-free stream & atlas extractor (``playwm`` -> ``play``)."""
from __future__ import annotations

import json
import re
import uuid
from pathlib import Path
from typing import Any, Dict, List

import httpx

from packages.core.config import ASSETS_DIR, COVERS_DIR
from packages.core.media_probe import extract_frame
from packages.omni_crawlers.base import MOBILE_UA
from packages.omni_crawlers.extractors.dewatermark_pro import save_media_asset
from packages.omni_crawlers.extractors.universal_ytdlp import extract_with_ytdlp


def normalize_douyin_play_url(playwm_url: str) -> str:
    """Convert watermarked Douyin/TikTok stream URL (``playwm``) to clean ``play`` stream."""
    if not playwm_url:
        return ""
    return (
        playwm_url.replace("/playwm/", "/play/")
        .replace("watermark=1", "watermark=0")
        .replace("ratio=720p", "ratio=1080p")
    )


def _extract_router_data(html_text: str) -> Dict[str, Any]:
    for pat in (
        r"window\._ROUTER_DATA\s*=\s*(\{.*?\})</script>",
        r"<script id=\"RENDER_DATA\"[^>]*>(.*?)</script>",
    ):
        m = re.search(pat, html_text, flags=re.S)
        if not m:
            continue
        blob = m.group(1).strip()
        try:
            return json.loads(blob)
        except Exception:
            try:
                from urllib.parse import unquote

                return json.loads(unquote(blob))
            except Exception:
                continue
    return {}


def _find_aweme_dict(obj: Any) -> Dict[str, Any]:
    if isinstance(obj, dict):
        if "video" in obj and ("desc" in obj or "aweme_id" in obj):
            return obj
        if "images" in obj and ("desc" in obj or "aweme_id" in obj):
            return obj
        for val in obj.values():
            found = _find_aweme_dict(val)
            if found:
                return found
    elif isinstance(obj, list):
        for el in obj:
            found = _find_aweme_dict(el)
            if found:
                return found
    return {}


def extract_douyin_media(
    share_url: str,
    max_seconds: int = 30,
    download_file: bool = True,
) -> Dict[str, Any]:
    """Resolve Douyin share link and extract clean ``play`` video stream or image atlas."""
    headers = {
        "User-Agent": MOBILE_UA,
        "Referer": "https://www.iesdouyin.com/",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    }

    title = "抖音素材"
    author = ""
    resolved_url = share_url
    clean_stream_url = ""
    atlas_images: List[str] = []
    comments: List[Dict[str, Any]] = []

    try:
        with httpx.Client(timeout=15.0, follow_redirects=True, headers=headers) as client:
            resp = client.get(share_url)
            resolved_url = str(resp.url)
            id_m = re.search(r"/(?:video|note)/(\d{15,22})", resolved_url)
            aweme_id = id_m.group(1) if id_m else ""

            # Parse embedded router data on mobile share page
            router = _extract_router_data(resp.text)
            aweme = _find_aweme_dict(router)

            # Fallback: fetch iesdouyin mobile share page when aweme_id known
            if not aweme and aweme_id:
                sr = client.get(f"https://www.iesdouyin.com/share/video/{aweme_id}/")
                router = _extract_router_data(sr.text)
                aweme = _find_aweme_dict(router)

            if aweme:
                title = str(aweme.get("desc") or title).strip()[:120]
                author = str((aweme.get("author") or {}).get("nickname") or "")
                video = aweme.get("video") or {}
                play_addr = video.get("play_addr") or {}
                url_list = play_addr.get("url_list") or []
                if url_list:
                    clean_stream_url = normalize_douyin_play_url(str(url_list[0]))
                for img in (aweme.get("images") or []):
                    if isinstance(img, dict) and img.get("url_list"):
                        atlas_images.append(str(img["url_list"][0]))

            # Direct stream download when clean URL was obtained
            if download_file and clean_stream_url:
                uid = uuid.uuid4().hex[:8]
                out_video = Path(ASSETS_DIR) / f"douyin_{aweme_id or uid}_{uid}.mp4"
                out_cover = Path(COVERS_DIR) / f"douyin_{aweme_id or uid}_{uid}.jpg"
                with client.stream("GET", clean_stream_url, headers={"User-Agent": MOBILE_UA}) as sr:
                    sr.raise_for_status()
                    with out_video.open("wb") as fh:
                        total = 0
                        for chunk in sr.iter_bytes(65536):
                            fh.write(chunk)
                            total += len(chunk)
                            if total > 45 * 1024 * 1024:
                                break
                if out_video.exists() and out_video.stat().st_size > 2048:
                    extract_frame(str(out_video), str(out_cover), timestamp_sec=0.5)
                    return save_media_asset(
                        title=title,
                        source_platform="douyin",
                        source_url=resolved_url,
                        asset_type="video",
                        file_path=out_video,
                        cover_path=out_cover if out_cover.exists() else None,
                        watermark_removed=1,
                        top_comments=comments,
                        metadata={
                            "aweme_id": aweme_id,
                            "author": author,
                            "play_url_normalized": True,
                            "atlas_count": len(atlas_images),
                        },
                    )

            # Image atlas post (no video stream)
            if atlas_images:
                return save_media_asset(
                    title=title,
                    source_platform="douyin",
                    source_url=resolved_url,
                    asset_type="atlas",
                    file_path=None,
                    cover_path=None,
                    watermark_removed=1,
                    metadata={
                        "aweme_id": aweme_id,
                        "author": author,
                        "atlas_images": atlas_images[:20],
                    },
                )
    except Exception:
        pass

    # Fallback to universal yt-dlp extraction for resilient handling
    return extract_with_ytdlp(
        resolved_url or share_url,
        platform="douyin",
        max_seconds=max_seconds,
        watermark_removed=1,
    )
