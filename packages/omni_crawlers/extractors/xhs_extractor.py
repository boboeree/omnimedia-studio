"""Xiaohongshu (小红书) watermark-free note/video/atlas extractor."""
from __future__ import annotations

import json
import re
import uuid
from pathlib import Path
from typing import Any, Dict, List

import httpx
from bs4 import BeautifulSoup

from packages.core.config import ASSETS_DIR, COVERS_DIR
from packages.core.media_probe import extract_frame
from packages.omni_crawlers.base import MOBILE_UA
from packages.omni_crawlers.extractors.dewatermark_pro import save_media_asset
from packages.omni_crawlers.extractors.universal_ytdlp import extract_with_ytdlp


def extract_xhs_media(
    share_url: str,
    max_seconds: int = 30,
) -> Dict[str, Any]:
    """Extract Xiaohongshu note video or watermark-free image atlas from a share URL."""
    headers = {
        "User-Agent": MOBILE_UA,
        "Referer": "https://www.xiaohongshu.com/",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    }
    resolved_url = share_url
    title = "小红书笔记"
    desc = ""
    images: List[str] = []
    video_url = ""

    try:
        with httpx.Client(timeout=15.0, follow_redirects=True, headers=headers) as client:
            resp = client.get(share_url)
            resolved_url = str(resp.url)
            soup = BeautifulSoup(resp.text, "html.parser")
            if og_t := soup.find("meta", property="og:title"):
                title = str(og_t.get("content") or title).strip()[:120]
            if og_d := soup.find("meta", property="og:description"):
                desc = str(og_d.get("content") or "").strip()[:300]
            for og_i in soup.find_all("meta", property="og:image"):
                u = str(og_i.get("content") or "").strip()
                if u and u not in images:
                    images.append(u)
            if og_v := soup.find("meta", property="og:video"):
                video_url = str(og_v.get("content") or "").strip()

            # Try __INITIAL_STATE__ for higher-resolution origin video/images
            m = re.search(r"window\.__INITIAL_STATE__\s*=\s*(\{.*?\})</script>", resp.text, flags=re.S)
            if m:
                state = json.loads(m.group(1).replace("undefined", "null"))
                note_map = ((state.get("note") or {}).get("noteDetailMap") or {})
                for detail in note_map.values():
                    note = detail.get("note") or {}
                    title = str(note.get("title") or title)[:120]
                    desc = str(note.get("desc") or desc)[:360]
                    for img in (note.get("imageList") or []):
                        u = str(img.get("urlDefault") or img.get("url") or "").strip()
                        if u and u not in images:
                            images.append(u)
                    stream = ((note.get("video") or {}).get("media") or {}).get("stream") or {}
                    for codec in ("h264", "h265", "av1"):
                        entries = stream.get(codec) or []
                        if entries and isinstance(entries, list):
                            cand = str(entries[0].get("masterUrl") or "")
                            if cand:
                                video_url = cand
                                break
                    break

            if video_url:
                uid = uuid.uuid4().hex[:8]
                out_video = Path(ASSETS_DIR) / f"xhs_{uid}.mp4"
                out_cover = Path(COVERS_DIR) / f"xhs_{uid}.jpg"
                with client.stream("GET", video_url, headers={"User-Agent": MOBILE_UA}) as sr:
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
                        source_platform="xiaohongshu",
                        source_url=resolved_url,
                        asset_type="video",
                        file_path=out_video,
                        cover_path=out_cover if out_cover.exists() else None,
                        watermark_removed=1,
                        metadata={"description": desc, "image_count": len(images)},
                    )

            if images:
                return save_media_asset(
                    title=title,
                    source_platform="xiaohongshu",
                    source_url=resolved_url,
                    asset_type="atlas",
                    file_path=None,
                    cover_path=None,
                    watermark_removed=1,
                    metadata={"description": desc, "atlas_images": images[:20]},
                )
    except Exception:
        pass

    return extract_with_ytdlp(resolved_url or share_url, platform="xiaohongshu", max_seconds=max_seconds, watermark_removed=1)
