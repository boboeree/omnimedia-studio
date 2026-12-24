"""Pro-grade FFmpeg pixel-level dewatermarking & fingerprint-uniqueness audit.

Pipeline features:
- Safely clamped multi-region ``delogo`` (enforces FFmpeg >=1px interior bounds)
- ``cropdetect`` automatic black-bar removal
- Optional ``hflip`` horizontal mirroring
- Subtle ``eq`` color/contrast/saturation adjustment
- ``1.02x`` speed shift (``setpts=PTS/1.02`` + ``atempo=1.02``)
- Metadata stripping (``-map_metadata -1``)
- ``compute_dhash`` & ``hamming_distance`` before/after uniqueness audit saved
  into ``media_assets``.
"""
from __future__ import annotations

import json
import re
import subprocess
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from packages.core.config import ASSETS_DIR, COVERS_DIR
from packages.core.database import get_conn, row_to_dict, utc_now
from packages.core.media_probe import (
    compute_dhash,
    extract_frame,
    hamming_distance,
    media_url_for,
    probe_media,
)


def _table_columns(conn: Any, table: str) -> set[str]:
    return {str(r[1]) for r in conn.execute(f"PRAGMA table_info({table})").fetchall()}


def save_media_asset(
    *,
    title: str,
    source_platform: str,
    source_url: str,
    asset_type: str = "video",
    file_path: str | Path | None = None,
    cover_path: str | Path | None = None,
    watermark_removed: int = 0,
    dhash_before: str = "",
    dhash_after: str = "",
    hamming_dist: int = 0,
    cc_subtitles: Optional[List[Dict[str, Any]]] = None,
    top_comments: Optional[List[Dict[str, Any]]] = None,
    metadata: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Insert a media asset record into ``media_assets`` and return hydrated dict."""
    fp_str = str(file_path) if file_path else ""
    cp_str = str(cover_path) if cover_path else ""
    info = probe_media(fp_str) if fp_str and Path(fp_str).exists() else {}
    duration_sec = float(info.get("duration") or info.get("duration_sec") or 0.0)
    width = int(info.get("width") or 0)
    height = int(info.get("height") or 0)
    now = utc_now()

    payload: Dict[str, Any] = {
        "title": title[:160],
        "source_platform": source_platform,
        "source_url": source_url,
        "asset_type": asset_type,
        "file_path": fp_str,
        "cover_path": cp_str,
        "duration_sec": round(duration_sec, 2),
        "width": width,
        "height": height,
        "watermark_removed": int(watermark_removed),
        "dhash_before": dhash_before,
        "dhash_after": dhash_after,
        "hamming_dist": int(hamming_dist),
        "cc_subtitles_json": json.dumps(cc_subtitles or [], ensure_ascii=False),
        "top_comments_json": json.dumps(top_comments or [], ensure_ascii=False),
        "metadata_json": json.dumps(metadata or {}, ensure_ascii=False),
        "created_at": now,
    }
    with get_conn() as conn:
        cols = _table_columns(conn, "media_assets")
        valid = {k: v for k, v in payload.items() if k in cols}
        cur = conn.execute(
            f"INSERT INTO media_assets ({', '.join(valid.keys())}) VALUES ({', '.join('?' for _ in valid)})",
            tuple(valid.values()),
        )
        asset_id = int(cur.lastrowid)
        conn.commit()
        row = conn.execute("SELECT * FROM media_assets WHERE id = ? LIMIT 1", (asset_id,)).fetchone()
    out = row_to_dict(row) if row else {"id": asset_id, **payload}
    out["media_url"] = media_url_for(fp_str) if fp_str else ""
    out["cover_url"] = media_url_for(cp_str) if cp_str else ""
    return out


def clamp_delogo_regions(
    regions: List[Dict[str, Any]],
    width: int,
    height: int,
) -> List[Tuple[int, int, int, int]]:
    """Clamp user or preset ``delogo`` boxes strictly inside FFmpeg's safe frame bounds.

    FFmpeg's ``delogo`` filter errors if ``x < 1``, ``y < 1``, ``x+w >= width``,
    or ``y+h >= height``. We keep a strict 2-pixel border margin.
    """
    if width < 16 or height < 16:
        return []
    safe: List[Tuple[int, int, int, int]] = []
    for box in regions:
        if not isinstance(box, dict):
            continue
        x = box.get("x")
        y = box.get("y")
        w = box.get("w")
        h = box.get("h")
        # Support normalized ratio coordinates (0..1) if passed
        if isinstance(x, float) and 0 < x < 1:
            x = int(round(x * width))
        if isinstance(y, float) and 0 < y < 1:
            y = int(round(y * height))
        if isinstance(w, float) and 0 < w <= 1:
            w = int(round(w * width))
        if isinstance(h, float) and 0 < h <= 1:
            h = int(round(h * height))
        try:
            xi, yi, wi, hi = int(x), int(y), int(w), int(h)
        except Exception:
            continue
        xi = max(2, min(xi, width - 8))
        yi = max(2, min(yi, height - 8))
        wi = max(4, min(wi, width - xi - 2))
        hi = max(4, min(hi, height - yi - 2))
        if wi >= 4 and hi >= 4:
            safe.append((xi, yi, wi, hi))
    return safe


def detect_crop_box(video_path: Path, orig_w: int, orig_h: int) -> Optional[str]:
    """Run FFmpeg ``cropdetect`` on up to 6 seconds to detect letterbox/pillarbox black bars."""
    if orig_w < 32 or orig_h < 32:
        return None
    cmd = [
        "ffmpeg", "-hide_banner", "-i", str(video_path),
        "-t", "6",
        "-vf", "cropdetect=limit=24:round=2:reset=0",
        "-f", "null", "-",
    ]
    try:
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=25)
        crops = re.findall(r"crop=(\d+):(\d+):(\d+):(\d+)", res.stderr or "")
        if not crops:
            return None
        cw, ch, cx, cy = (int(v) for v in crops[-1])
        # Ignore trivial crops (<2%) or overly aggressive crops (<60% of frame)
        if cw < int(orig_w * 0.6) or ch < int(orig_h * 0.6):
            return None
        if cw >= orig_w - 4 and ch >= orig_h - 4:
            return None
        return f"crop={cw}:{ch}:{cx}:{cy}"
    except Exception:
        return None


def dewatermark_media_asset(
    asset_id: Optional[int] = None,
    input_path: Optional[str | Path] = None,
    *,
    delogo_regions: Optional[List[Dict[str, Any]]] = None,
    auto_cropdetect: bool = True,
    hflip: bool = True,
    apply_eq: bool = True,
    speed: float = 1.02,
    strip_metadata: bool = True,
) -> Dict[str, Any]:
    """Execute full FFmpeg dewatermark & deduplication chain with dHash uniqueness audit."""
    source_meta: Dict[str, Any] = {}
    if asset_id is not None:
        with get_conn() as conn:
            row = conn.execute("SELECT * FROM media_assets WHERE id = ? LIMIT 1", (int(asset_id),)).fetchone()
        if not row:
            raise ValueError(f"media_assets id={asset_id} 不存在")
        source_meta = row_to_dict(row)
        src_path = Path(str(source_meta.get("file_path") or ""))
    elif input_path is not None:
        src_path = Path(input_path)
    else:
        raise ValueError("Provide either asset_id or input_path")

    if not src_path.exists():
        raise FileNotFoundError(f"源视频文件不存在: {src_path}")

    info = probe_media(str(src_path))
    width = int(info.get("width") or 0)
    height = int(info.get("height") or 0)
    has_audio = bool(info.get("has_audio"))

    uid = uuid.uuid4().hex[:8]
    before_frame = Path(COVERS_DIR) / f"audit_before_{uid}.jpg"
    after_frame = Path(COVERS_DIR) / f"audit_after_{uid}.jpg"
    out_video = Path(ASSETS_DIR) / f"clean_{src_path.stem}_{uid}.mp4"
    out_video.parent.mkdir(parents=True, exist_ok=True)
    before_frame.parent.mkdir(parents=True, exist_ok=True)

    probe_ts = min(0.8, max(0.0, float(info.get("duration") or 1.0) * 0.2))
    extract_frame(str(src_path), str(before_frame), timestamp_sec=probe_ts)
    dhash_before = compute_dhash(str(before_frame)) if before_frame.exists() else ""

    # Default subtle top-right / bottom-right watermark boxes if none specified
    regions = delogo_regions
    if regions is None and width >= 120 and height >= 120:
        regions = [
            {"x": int(width * 0.78), "y": int(height * 0.03), "w": int(width * 0.18), "h": int(height * 0.08)},
            {"x": int(width * 0.76), "y": int(height * 0.89), "w": int(width * 0.20), "h": int(height * 0.08)},
        ]

    vf_parts: List[str] = []
    # 1. Safely clamped multi-region delogo
    clamped_boxes = clamp_delogo_regions(regions or [], width, height)
    for x, y, w, h in clamped_boxes:
        vf_parts.append(f"delogo=x={x}:y={y}:w={w}:h={h}:show=0")

    # 2. Automatic black-bar cropdetect
    crop_filter = detect_crop_box(src_path, width, height) if auto_cropdetect else None
    if crop_filter:
        vf_parts.append(crop_filter)

    # 3. Horizontal mirror
    if hflip:
        vf_parts.append("hflip")

    # 4. Subtle visual color/contrast shift (natural look, breaks MD5/perceptual hash)
    if apply_eq:
        vf_parts.append("eq=brightness=0.025:contrast=1.04:saturation=1.06")

    # 5. Speed shift (default 1.02x)
    safe_speed = max(0.8, min(1.3, float(speed or 1.0)))
    if abs(safe_speed - 1.0) > 0.001:
        vf_parts.append(f"setpts=PTS/{safe_speed:.4f}")

    # Guarantee even H.264 dimensions
    vf_parts.append("scale=trunc(iw/2)*2:trunc(ih/2)*2")

    cmd: List[str] = ["ffmpeg", "-y", "-i", str(src_path), "-vf", ",".join(vf_parts)]
    if has_audio:
        if abs(safe_speed - 1.0) > 0.001:
            cmd.extend(["-af", f"atempo={safe_speed:.4f}"])
        cmd.extend(["-c:a", "aac", "-b:a", "128k"])
    else:
        cmd.append("-an")

    cmd.extend([
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p",
        "-movflags", "+faststart",
    ])
    if strip_metadata:
        cmd.extend(["-map_metadata", "-1", "-map_chapters", "-1"])
    cmd.append(str(out_video))

    res = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    if res.returncode != 0 or not out_video.exists() or out_video.stat().st_size < 1024:
        raise RuntimeError(f"FFmpeg 深度去水印失败: {res.stderr[-300:]}")

    extract_frame(str(out_video), str(after_frame), timestamp_sec=probe_ts)
    dhash_after = compute_dhash(str(after_frame)) if after_frame.exists() else ""
    h_dist = hamming_distance(dhash_before, dhash_after) if (dhash_before and dhash_after) else 0

    title_base = str(source_meta.get("title") or src_path.stem)
    saved = save_media_asset(
        title=f"{title_base} [深度去重]"[:160],
        source_platform=str(source_meta.get("source_platform") or "local"),
        source_url=str(source_meta.get("source_url") or ""),
        asset_type="video",
        file_path=out_video,
        cover_path=after_frame if after_frame.exists() else None,
        watermark_removed=1,
        dhash_before=dhash_before,
        dhash_after=dhash_after,
        hamming_dist=h_dist,
        cc_subtitles=source_meta.get("cc_subtitles") if isinstance(source_meta.get("cc_subtitles"), list) else [],
        top_comments=source_meta.get("top_comments") if isinstance(source_meta.get("top_comments"), list) else [],
        metadata={
            "parent_asset_id": asset_id,
            "delogo_boxes": clamped_boxes,
            "crop_filter": crop_filter or "",
            "hflip": bool(hflip),
            "eq": bool(apply_eq),
            "speed": safe_speed,
            "metadata_stripped": bool(strip_metadata),
            "before_cover_url": media_url_for(str(before_frame)) if before_frame.exists() else "",
            "after_cover_url": media_url_for(str(after_frame)) if after_frame.exists() else "",
            "uniqueness_pass": h_dist >= 6,
        },
    )
    return saved
