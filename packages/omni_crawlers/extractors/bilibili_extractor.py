"""Bilibili video extractor with cached ``cid``, HTML5 MP4 clip, CC subtitles & top comments."""
from __future__ import annotations

import json
import subprocess
import uuid
from pathlib import Path
from typing import Any, Dict, List

import httpx

from packages.core.config import ASSETS_DIR, COVERS_DIR
from packages.core.database import get_conn
from packages.core.media_probe import extract_frame
from packages.omni_crawlers.base import DEFAULT_UA
from packages.omni_crawlers.extractors.dewatermark_pro import save_media_asset
from packages.omni_crawlers.extractors.share_parser import parse_share_text


def _lookup_cached_bilibili_meta(bvid: str) -> Dict[str, Any]:
    """Read cached ``cid``/``title``/``owner``/``aid`` stored by BilibiliCrawler in ``omni_trends``."""
    try:
        with get_conn() as conn:
            rows = conn.execute(
                "SELECT title, extra_json FROM omni_trends WHERE platform = 'bilibili'"
            ).fetchall()
    except Exception:
        return {}
    for row in rows:
        try:
            extra = json.loads(row["extra_json"] or "{}")
        except Exception:
            extra = {}
        if extra.get("bvid") == bvid and extra.get("cid"):
            return {
                "title": str(row["title"] or bvid),
                "cid": int(extra["cid"]),
                "aid": int(extra.get("aid") or 0),
                "owner": str(extra.get("owner") or "UP主"),
                "cover": str(extra.get("cover") or ""),
            }
    return {}


def _fetch_cc_subtitles(client: httpx.AsyncClient | httpx.Client, bvid: str, cid: int) -> List[Dict[str, Any]]:
    """Fetch public CC subtitle cues from Bilibili ``player/v2`` endpoint (best-effort)."""
    try:
        r = client.get(f"https://api.bilibili.com/x/player/v2?bvid={bvid}&cid={cid}")
        if "json" not in r.headers.get("content-type", "").lower():
            return []
        subs = (((r.json().get("data") or {}).get("subtitle") or {}).get("subtitles") or [])
        if not subs:
            return []
        sub_url = str(subs[0].get("subtitle_url") or "")
        if sub_url.startswith("//"):
            sub_url = "https:" + sub_url
        if not sub_url:
            return []
        sr = client.get(sub_url)
        body = (sr.json() or {}).get("body") or []
        return [
            {
                "start": round(float(seg.get("from") or 0.0), 2),
                "end": round(float(seg.get("to") or 0.0), 2),
                "text": str(seg.get("content") or "").strip(),
            }
            for seg in body[:300]
            if str(seg.get("content") or "").strip()
        ]
    except Exception:
        return []


def _fetch_top_comments(client: httpx.Client, aid: int, limit: int = 12) -> List[Dict[str, Any]]:
    """Fetch top hot comments via ``x/v2/reply`` (best-effort)."""
    if not aid:
        return []
    try:
        r = client.get(f"https://api.bilibili.com/x/v2/reply?type=1&oid={aid}&sort=2&ps={limit}&pn=1")
        if "json" not in r.headers.get("content-type", "").lower():
            return []
        replies = ((r.json().get("data") or {}).get("replies") or [])[:limit]
        out: List[Dict[str, Any]] = []
        for rep in replies:
            msg = str((rep.get("content") or {}).get("message") or "").strip()
            if not msg:
                continue
            out.append(
                {
                    "author": str((rep.get("member") or {}).get("uname") or "B站用户"),
                    "like": int(rep.get("like") or 0),
                    "text": msg[:260],
                }
            )
        return out
    except Exception:
        return []


def extract_bilibili_video(
    url_or_bvid: str,
    max_seconds: int = 20,
) -> Dict[str, Any]:
    """Extract Bilibili MP4 clip, cover frame, CC subtitles, and top comments."""
    parsed = parse_share_text(url_or_bvid)
    bvid = parsed.get("bvid") or (url_or_bvid.strip() if url_or_bvid.strip().startswith("BV") else "")
    headers = {"User-Agent": DEFAULT_UA, "Referer": "https://www.bilibili.com/"}

    with httpx.Client(timeout=15.0, follow_redirects=True, headers=headers) as client:
        # Resolve short b23.tv link if needed
        if not bvid and parsed.get("url"):
            rr = client.get(parsed["url"])
            p2 = parse_share_text(str(rr.url))
            bvid = p2.get("bvid") or ""
        if not bvid:
            raise ValueError(f"未能从输入中解析出有效 B站 BV 号：{url_or_bvid!r}")

        # 1. Check cached cid/owner/aid in omni_trends first
        cached = _lookup_cached_bilibili_meta(bvid)
        title = cached.get("title") or bvid
        cid = int(cached.get("cid") or 0)
        aid = int(cached.get("aid") or 0)
        owner = cached.get("owner") or "UP主"

        # 2. Fallback to pagelist endpoint
        if not cid:
            pl_resp = client.get(f"https://api.bilibili.com/x/player/pagelist?bvid={bvid}")
            if "json" in pl_resp.headers.get("content-type", "").lower():
                pl_data = pl_resp.json()
                if pl_data.get("code") == 0 and pl_data.get("data"):
                    cid = int(pl_data["data"][0].get("cid") or 0)
                    title = str(pl_data["data"][0].get("part") or title)

        # 3. Fallback to view endpoint for cid/aid/owner
        if not cid or not aid:
            v_resp = client.get(f"https://api.bilibili.com/x/web-interface/view?bvid={bvid}")
            if "json" in v_resp.headers.get("content-type", "").lower():
                v_data = v_resp.json()
                if v_data.get("code") == 0 and v_data.get("data"):
                    meta = v_data["data"]
                    title = str(meta.get("title") or title)
                    cid = cid or int(meta.get("cid") or 0)
                    aid = aid or int(meta.get("aid") or 0)
                    owner = str((meta.get("owner") or {}).get("name") or owner)

        if not cid:
            raise RuntimeError(f"未能获取 {bvid} 的分P CID，请先刷新 B站热门列表或上传本地视频。")

        # 4. Harvest CC subtitles & top comments before pulling video
        cc_subtitles = _fetch_cc_subtitles(client, bvid, cid)
        top_comments = _fetch_top_comments(client, aid, limit=12)

        # 5. HTML5 single-MP4 playurl
        p_resp = client.get(
            f"https://api.bilibili.com/x/player/playurl?bvid={bvid}&cid={cid}&qn=16&fnval=1&platform=html5&high_quality=0"
        )
        if "json" not in p_resp.headers.get("content-type", "").lower():
            raise RuntimeError("B站 playurl 接口返回非 JSON 响应")
        durls = ((p_resp.json().get("data") or {}).get("durl") or [])
        if not durls:
            raise RuntimeError(f"未获取到 {bvid} 的 HTML5 直链流")
        stream_url = str(durls[0]["url"])

    uid = uuid.uuid4().hex[:8]
    out_video = Path(ASSETS_DIR) / f"bili_{bvid}_{uid}.mp4"
    out_cover = Path(COVERS_DIR) / f"bili_{bvid}_{uid}.jpg"
    out_video.parent.mkdir(parents=True, exist_ok=True)
    out_cover.parent.mkdir(parents=True, exist_ok=True)

    ff_cmd = [
        "ffmpeg", "-y",
        "-headers", f"Referer: https://www.bilibili.com/\r\nUser-Agent: {DEFAULT_UA}\r\n",
        "-i", stream_url,
        "-t", str(int(max_seconds)),
        "-c:v", "libx264", "-preset", "ultrafast", "-crf", "23", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "96k",
        "-movflags", "+faststart",
        str(out_video),
    ]
    res = subprocess.run(ff_cmd, capture_output=True, text=True, timeout=75)
    if res.returncode != 0 or not out_video.exists() or out_video.stat().st_size < 1024:
        raise RuntimeError(f"FFmpeg B站拉流失败: {res.stderr[-260:]}")

    extract_frame(str(out_video), str(out_cover), timestamp_sec=1.0)
    return save_media_asset(
        title=title[:120],
        source_platform="bilibili",
        source_url=f"https://www.bilibili.com/video/{bvid}",
        asset_type="video",
        file_path=out_video,
        cover_path=out_cover if out_cover.exists() else None,
        watermark_removed=0,
        cc_subtitles=cc_subtitles,
        top_comments=top_comments,
        metadata={
            "bvid": bvid,
            "cid": cid,
            "aid": aid,
            "owner": owner,
            "max_seconds": max_seconds,
            "subtitle_count": len(cc_subtitles),
            "comment_count": len(top_comments),
        },
    )
