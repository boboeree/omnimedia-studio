"""Cross-platform watermark-free video extractor and FFmpeg pixel-level dewatermarking."""
from __future__ import annotations

import json
import re
import subprocess
import uuid
from pathlib import Path
from typing import Any, Dict, Optional

import httpx

from backend.config import ASSETS_DIR, COVERS_DIR
from backend.database import get_conn, row_to_dict, rows_to_dicts, utc_now

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"


def probe_media(file_path: str | Path) -> Dict[str, Any]:
    """Run ffprobe to measure exact resolution, codecs, duration, and file size."""
    p = Path(file_path)
    if not p.exists():
        return {"exists": False, "width": 0, "height": 0, "duration": 0.0, "video_codec": "", "audio_codec": "", "size_bytes": 0}
    cmd = [
        "ffprobe",
        "-v",
        "quiet",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        str(p),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=20)
    if res.returncode != 0:
        return {"exists": True, "error": res.stderr[:300], "width": 0, "height": 0, "duration": 0.0, "size_bytes": p.stat().st_size}
    info = json.loads(res.stdout or "{}")
    fmt = info.get("format", {}) or {}
    streams = info.get("streams", []) or []
    v_stream = next((s for s in streams if s.get("codec_type") == "video"), {})
    a_stream = next((s for s in streams if s.get("codec_type") == "audio"), {})
    duration = float(fmt.get("duration") or v_stream.get("duration") or 0.0)
    return {
        "exists": True,
        "width": int(v_stream.get("width") or 0),
        "height": int(v_stream.get("height") or 0),
        "duration": round(duration, 2),
        "video_codec": str(v_stream.get("codec_name") or ""),
        "audio_codec": str(a_stream.get("codec_name") or ""),
        "has_video": bool(v_stream),
        "has_audio": bool(a_stream),
        "size_bytes": int(fmt.get("size") or p.stat().st_size),
        "pix_fmt": str(v_stream.get("pix_fmt") or ""),
    }


def _extract_cover_frame(video_path: Path, cover_path: Path) -> str:
    cmd = [
        "ffmpeg",
        "-y",
        "-ss",
        "00:00:01",
        "-i",
        str(video_path),
        "-frames:v",
        "1",
        "-q:v",
        "3",
        str(cover_path),
    ]
    res = subprocess.run(cmd, capture_output=True, timeout=20)
    if res.returncode != 0 or not cover_path.exists():
        # Retry at 0s for very short clips
        subprocess.run(
            ["ffmpeg", "-y", "-i", str(video_path), "-frames:v", "1", "-q:v", "3", str(cover_path)],
            capture_output=True,
            timeout=20,
        )
    return str(cover_path) if cover_path.exists() else ""


def parse_share_text(raw_text: str) -> Dict[str, str]:
    """Extract BV id or clean URL from messy Chinese copy-paste share strings."""
    text = (raw_text or "").strip()
    bv_match = re.search(r"(BV[0-9A-Za-z]{10})", text)
    if bv_match:
        return {"platform": "bilibili", "bvid": bv_match.group(1), "url": f"https://www.bilibili.com/video/{bv_match.group(1)}"}
    url_match = re.search(r"https?://[^\s\u4e00-\u9fff，。！？；\"'<>]+", text)
    if url_match:
        u = url_match.group(0).rstrip(".,;)")
        if "douyin.com" in u or "iesdouyin.com" in u:
            return {"platform": "douyin", "url": u, "bvid": ""}
        if "bilibili.com" in u or "b23.tv" in u:
            return {"platform": "bilibili", "url": u, "bvid": ""}
        if "tiktok.com" in u:
            return {"platform": "tiktok", "url": u, "bvid": ""}
        return {"platform": "generic", "url": u, "bvid": ""}
    return {"platform": "unknown", "url": "", "bvid": ""}


def _normalize_douyin_wm_url(playwm_url: str) -> str:
    """Classic Douyin/TikTok stream dewatermark trick from Evil0ctal/Douyin_TikTok_Download_API."""
    return playwm_url.replace("/playwm/", "/play/").replace("watermark=1", "watermark=0")


def _extract_bilibili(bvid: str, max_seconds: int = 15) -> Dict[str, Any]:
    headers = {"User-Agent": UA, "Referer": "https://www.bilibili.com/"}
    title = bvid
    cid = 0
    owner = "UP主"

    # 1. Check cached metadata from trend_radar (already includes cid, title, owner from popular API)
    with get_conn() as conn:
        t_rows = conn.execute("SELECT title, extra_json FROM trends WHERE platform = 'bilibili'").fetchall()
    for tr in t_rows:
        try:
            extra = json.loads(tr["extra_json"] or "{}")
        except json.JSONDecodeError:
            extra = {}
        if extra.get("bvid") == bvid and extra.get("cid"):
            title = str(tr["title"] or bvid)
            cid = int(extra["cid"])
            owner = str(extra.get("owner") or "UP主")
            break

    with httpx.Client(timeout=12.0, follow_redirects=True, headers=headers) as client:
        # 2. Fallback to pagelist / view endpoints with strict JSON content-type guard
        if not cid:
            pl_resp = client.get(f"https://api.bilibili.com/x/player/pagelist?bvid={bvid}")
            if "json" in pl_resp.headers.get("content-type", "").lower():
                pl_data = pl_resp.json()
                if pl_data.get("code") == 0 and pl_data.get("data"):
                    cid = int(pl_data["data"][0].get("cid") or 0)
                    title = str(pl_data["data"][0].get("part") or bvid)

        if not cid:
            v_resp = client.get(f"https://api.bilibili.com/x/web-interface/view?bvid={bvid}")
            if "json" in v_resp.headers.get("content-type", "").lower():
                v_data = v_resp.json()
                if v_data.get("code") == 0:
                    meta = v_data["data"]
                    title = meta.get("title", bvid)
                    cid = int(meta.get("cid") or 0)
                    owner = (meta.get("owner") or {}).get("name", "UP主")

        if not cid:
            raise RuntimeError(f"未能获取 {bvid} 的视频分P CID（可能受风控限制，请先从热点雷达列表快选或上传本地视频）")

        p_resp = client.get(
            f"https://api.bilibili.com/x/player/playurl?bvid={bvid}&cid={cid}&qn=16&fnval=1&platform=html5&high_quality=0"
        )
        if "json" not in p_resp.headers.get("content-type", "").lower():
            raise RuntimeError("B站播放流接口返回非 JSON 响应，请稍后重试或改用本地上传。")
        p_data = p_resp.json()
        durls = (p_data.get("data") or {}).get("durl") or []
        if not durls:
            raise RuntimeError("未获取到 B站 HTML5 直链流")
        stream_url = durls[0]["url"]

    uid = uuid.uuid4().hex[:8]
    out_video = ASSETS_DIR / f"bili_{bvid}_{uid}.mp4"
    out_cover = COVERS_DIR / f"bili_{bvid}_{uid}.jpg"

    # Pull first `max_seconds` cleanly with Referer header so cloud extraction finishes in seconds
    ff_cmd = [
        "ffmpeg",
        "-y",
        "-headers",
        f"Referer: https://www.bilibili.com/\r\nUser-Agent: {UA}\r\n",
        "-i",
        stream_url,
        "-t",
        str(max_seconds),
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-crf",
        "23",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "96k",
        "-movflags",
        "+faststart",
        str(out_video),
    ]
    res = subprocess.run(ff_cmd, capture_output=True, text=True, timeout=60)
    if res.returncode != 0 or not out_video.exists() or out_video.stat().st_size < 1024:
        raise RuntimeError(f"FFmpeg 拉流失败: {res.stderr[-280:]}")

    _extract_cover_frame(out_video, out_cover)
    info = probe_media(out_video)
    return _save_asset_record(
        title=title[:80],
        source_platform="bilibili",
        source_url=f"https://www.bilibili.com/video/{bvid}",
        file_path=out_video,
        cover_path=out_cover if out_cover.exists() else None,
        info=info,
        watermark_removed=0,
        metadata={"bvid": bvid, "owner": owner, "mode": "html5_native_stream", "clipped_sec": max_seconds},
    )


def _extract_douyin_or_ytdlp(url: str, platform: str, max_seconds: int = 15) -> Dict[str, Any]:
    """Attempt Douyin redirect/playwm->play extraction first, then yt-dlp generic fallback."""
    uid = uuid.uuid4().hex[:8]
    out_video = ASSETS_DIR / f"{platform}_{uid}.mp4"
    out_cover = COVERS_DIR / f"{platform}_{uid}.jpg"

    if platform == "douyin":
        try:
            with httpx.Client(timeout=10.0, follow_redirects=True, headers={"User-Agent": UA}) as client:
                r = client.get(url)
                final_url = str(r.url)
                body = r.text
                m = re.search(r'"playAddr"\s*:\s*\[\{"src"\s*:\s*"([^"]+)"', body) or re.search(
                    r"https?://[^\"'\s]*playwm[^\"'\s]*", body
                )
                if m:
                    raw_stream = m.group(1) if m.lastindex else m.group(0)
                    raw_stream = raw_stream.replace("\\u002F", "/")
                    no_wm = _normalize_douyin_wm_url(raw_stream)
                    res = subprocess.run(
                        [
                            "ffmpeg", "-y", "-headers", f"User-Agent: {UA}\r\n",
                            "-i", no_wm, "-t", str(max_seconds),
                            "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
                            "-c:a", "aac", "-movflags", "+faststart", str(out_video),
                        ],
                        capture_output=True, text=True, timeout=45,
                    )
                    if res.returncode == 0 and out_video.exists() and out_video.stat().st_size > 2048:
                        _extract_cover_frame(out_video, out_cover)
                        info = probe_media(out_video)
                        return _save_asset_record(
                            title=f"抖音无水印素材 ({uid})",
                            source_platform="douyin",
                            source_url=final_url,
                            file_path=out_video,
                            cover_path=out_cover if out_cover.exists() else None,
                            info=info,
                            watermark_removed=1,
                            metadata={"mode": "playwm_to_play", "original_url": url},
                        )
        except Exception:
            pass

    # Fallback: yt-dlp Python API
    import yt_dlp

    ydl_opts = {
        "outtmpl": str(ASSETS_DIR / f"dl_{uid}.%(ext)s"),
        "format": "best[ext=mp4][height<=720]/best[ext=mp4]/best",
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "socket_timeout": 12,
        "max_filesize": 25 * 1024 * 1024,
    }
    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        meta = ydl.extract_info(url, download=True)
        dl_path = Path(ydl.prepare_filename(meta))
    if not dl_path.exists():
        raise RuntimeError("yt-dlp 未产出本地视频文件")

    # Normalize & clip for fast preview
    subprocess.run(
        [
            "ffmpeg", "-y", "-i", str(dl_path), "-t", str(max_seconds),
            "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-movflags", "+faststart", str(out_video),
        ],
        capture_output=True, timeout=45,
    )
    if out_video.exists() and out_video.stat().st_size > 1024:
        try:
            dl_path.unlink()
        except OSError:
            pass
    else:
        out_video = dl_path

    _extract_cover_frame(out_video, out_cover)
    info = probe_media(out_video)
    return _save_asset_record(
        title=(meta.get("title") or f"外部采集视频 ({uid})")[:80],
        source_platform=platform,
        source_url=url,
        file_path=out_video,
        cover_path=out_cover if out_cover.exists() else None,
        info=info,
        watermark_removed=0,
        metadata={"mode": "yt_dlp", "uploader": meta.get("uploader", "")},
    )


def _save_asset_record(
    title: str,
    source_platform: str,
    source_url: str,
    file_path: Path,
    cover_path: Optional[Path],
    info: Dict[str, Any],
    watermark_removed: int,
    metadata: Dict[str, Any],
) -> Dict[str, Any]:
    now = utc_now()
    with get_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO assets (title, source_platform, source_url, asset_type, file_path, cover_path, duration_sec, width, height, watermark_removed, metadata_json, created_at)
            VALUES (?, ?, ?, 'video', ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                title,
                source_platform,
                source_url,
                str(file_path),
                str(cover_path) if cover_path else "",
                float(info.get("duration", 0.0)),
                int(info.get("width", 0)),
                int(info.get("height", 0)),
                watermark_removed,
                json.dumps({**metadata, "video_codec": info.get("video_codec"), "audio_codec": info.get("audio_codec"), "size_bytes": info.get("size_bytes")}, ensure_ascii=False),
                now,
            ),
        )
        row = conn.execute("SELECT * FROM assets WHERE id = ?", (cur.lastrowid,)).fetchone()
    return _decorate_asset(row_to_dict(row) or {})


def _decorate_asset(asset: Dict[str, Any]) -> Dict[str, Any]:
    if not asset:
        return asset
    fp = asset.get("file_path", "")
    cp = asset.get("cover_path", "")
    if fp and Path(fp).exists():
        asset["media_url"] = f"/media/assets/{Path(fp).name}"
    if cp and Path(cp).exists():
        asset["cover_url"] = f"/media/covers/{Path(cp).name}"
    return asset


def extract_video(raw_input: str, max_seconds: int = 15) -> Dict[str, Any]:
    parsed = parse_share_text(raw_input)
    if parsed["platform"] == "bilibili":
        bvid = parsed["bvid"]
        if not bvid:
            # Resolve b23.tv short link
            with httpx.Client(timeout=8.0, follow_redirects=True, headers={"User-Agent": UA}) as client:
                r = client.get(parsed["url"])
                m = re.search(r"(BV[0-9A-Za-z]{10})", str(r.url))
                if m:
                    bvid = m.group(1)
        if bvid:
            return _extract_bilibili(bvid, max_seconds=max_seconds)
    if parsed["url"]:
        return _extract_douyin_or_ytdlp(parsed["url"], parsed["platform"], max_seconds=max_seconds)
    raise ValueError("未能从输入中识别有效的视频链接或 B站 BV 号。支持粘贴抖音口令、B站链接或 BV 号。")


def save_uploaded_video(filename: str, content: bytes) -> Dict[str, Any]:
    uid = uuid.uuid4().hex[:8]
    safe_ext = Path(filename).suffix.lower() if Path(filename).suffix.lower() in (".mp4", ".mov", ".mkv", ".webm") else ".mp4"
    out_video = ASSETS_DIR / f"upload_{uid}{safe_ext}"
    out_cover = COVERS_DIR / f"upload_{uid}.jpg"
    out_video.write_bytes(content)
    _extract_cover_frame(out_video, out_cover)
    info = probe_media(out_video)
    return _save_asset_record(
        title=Path(filename).stem[:60],
        source_platform="upload",
        source_url="",
        file_path=out_video,
        cover_path=out_cover if out_cover.exists() else None,
        info=info,
        watermark_removed=0,
        metadata={"original_filename": filename},
    )


def dewatermark_video(
    asset_id: int,
    region: str = "top_right",
    crop_bars: bool = False,
    flip_horizontal: bool = False,
    color_boost: bool = True,
    speed_factor: float = 1.02,
) -> Dict[str, Any]:
    """Apply real FFmpeg pixel-level delogo (safely clamped inside frame bounds) + dedup filters."""
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM assets WHERE id = ?", (asset_id,)).fetchone()
    if not row:
        raise ValueError(f"素材 #{asset_id} 不存在")
    src = Path(row["file_path"])
    if not src.exists():
        raise FileNotFoundError(f"源文件丢失: {src}")

    info = probe_media(src)
    w, h = info["width"], info["height"]
    if w < 64 or h < 64:
        raise RuntimeError("视频分辨率异常，无法执行去水印")

    # Calculate safe delogo box with at least 4px margin on every side so FFmpeg never errors out
    dw = max(36, min(w - 16, int(w * 0.22)))
    dh = max(24, min(h - 16, int(h * 0.10)))
    region_coords = {
        "top_right": (w - dw - 8, 8),
        "bottom_right": (w - dw - 8, h - dh - 8),
        "top_left": (8, 8),
        "bottom_left": (8, h - dh - 8),
    }
    dx, dy = region_coords.get(region, region_coords["top_right"])
    dx = max(2, min(w - dw - 4, dx))
    dy = max(2, min(h - dh - 4, dy))

    vf_parts = [f"delogo=x={dx}:y={dy}:w={dw}:h={dh}:show=0"]
    if crop_bars:
        cw = max(64, (int(w * 0.96) // 2) * 2)
        ch = max(64, (int(h * 0.94) // 2) * 2)
        vf_parts.append(f"crop={cw}:{ch}:(iw-{cw})/2:(ih-{ch})/2")
        vf_parts.append(f"scale={w}:{h}")
    if flip_horizontal:
        vf_parts.append("hflip")
    if color_boost:
        vf_parts.append("eq=contrast=1.03:saturation=1.05:brightness=0.01")

    speed = max(0.85, min(1.25, float(speed_factor or 1.0)))
    af_parts = []
    if abs(speed - 1.0) > 0.005:
        vf_parts.append(f"setpts={1.0 / speed:.4f}*PTS")
        af_parts.append(f"atempo={speed:.3f}")

    uid = uuid.uuid4().hex[:8]
    out_video = ASSETS_DIR / f"clean_{asset_id}_{uid}.mp4"
    out_cover = COVERS_DIR / f"clean_{asset_id}_{uid}.jpg"

    cmd = ["ffmpeg", "-y", "-i", str(src), "-vf", ",".join(vf_parts)]
    if info.get("has_audio") and af_parts:
        cmd.extend(["-af", ",".join(af_parts)])
    cmd.extend([
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", str(out_video),
    ])
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=90)
    if res.returncode != 0 or not out_video.exists():
        raise RuntimeError(f"FFmpeg 去水印处理失败: {res.stderr[-300:]}")

    _extract_cover_frame(out_video, out_cover)
    new_info = probe_media(out_video)
    return _save_asset_record(
        title=f"[已去水印] {row['title'][:58]}",
        source_platform=row["source_platform"],
        source_url=row["source_url"],
        file_path=out_video,
        cover_path=out_cover if out_cover.exists() else None,
        info=new_info,
        watermark_removed=1,
        metadata={
            "parent_asset_id": asset_id,
            "delogo_region": region,
            "delogo_box": {"x": dx, "y": dy, "w": dw, "h": dh},
            "crop_bars": crop_bars,
            "flip_horizontal": flip_horizontal,
            "speed_factor": speed,
        },
    )


def list_assets(limit: int = 30) -> list[Dict[str, Any]]:
    with get_conn() as conn:
        rows = rows_to_dicts(conn.execute("SELECT * FROM assets ORDER BY id DESC LIMIT ?", (limit,)).fetchall())
    return [_decorate_asset(r) for r in rows]


def get_asset(asset_id: int) -> Optional[Dict[str, Any]]:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM assets WHERE id = ?", (asset_id,)).fetchone()
    return _decorate_asset(row_to_dict(row)) if row else None
