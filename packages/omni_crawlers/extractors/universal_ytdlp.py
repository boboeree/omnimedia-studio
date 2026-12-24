"""Universal ``yt-dlp`` media extractor with safe clipping and cover generation."""
from __future__ import annotations

import json
import subprocess
import uuid
from pathlib import Path
from typing import Any, Dict, List

from packages.core.config import ASSETS_DIR, COVERS_DIR
from packages.core.media_probe import extract_frame
from packages.omni_crawlers.extractors.dewatermark_pro import save_media_asset


def extract_with_ytdlp(
    url: str,
    platform: str = "generic",
    max_seconds: int = 45,
    watermark_removed: int = 0,
) -> Dict[str, Any]:
    """Download a video via ``yt-dlp``, clip to ``max_seconds``, and register in ``media_assets``."""
    target = (url or "").strip()
    if not target:
        raise ValueError("Empty URL provided to yt-dlp extractor")

    uid = uuid.uuid4().hex[:8]
    raw_out_tpl = str(Path(ASSETS_DIR) / f"{platform}_{uid}.%(ext)s")
    out_mp4 = Path(ASSETS_DIR) / f"{platform}_{uid}.mp4"
    out_cover = Path(COVERS_DIR) / f"{platform}_{uid}.jpg"
    Path(ASSETS_DIR).mkdir(parents=True, exist_ok=True)
    Path(COVERS_DIR).mkdir(parents=True, exist_ok=True)

    # Probe metadata first (fast, non-fatal)
    title = target[:80]
    uploader = ""
    description = ""
    meta_proc = subprocess.run(
        ["yt-dlp", "--dump-single-json", "--no-playlist", "--no-warnings", target],
        capture_output=True,
        text=True,
        timeout=30,
    )
    if meta_proc.returncode == 0 and meta_proc.stdout.strip():
        try:
            meta = json.loads(meta_proc.stdout)
            title = str(meta.get("title") or title)[:120]
            uploader = str(meta.get("uploader") or "")
            description = str(meta.get("description") or "")[:300]
        except Exception:
            pass

    cmd: List[str] = [
        "yt-dlp",
        "--no-playlist",
        "--no-warnings",
        "-f", "bv*[height<=720][ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b",
        "--merge-output-format", "mp4",
        "-o", raw_out_tpl,
        target,
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=90)
    if proc.returncode != 0:
        raise RuntimeError(f"yt-dlp 提取失败 ({platform}): {proc.stderr[-260:]}")

    # Locate downloaded file
    downloaded = out_mp4 if out_mp4.exists() else None
    if downloaded is None:
        matches = sorted(Path(ASSETS_DIR).glob(f"{platform}_{uid}.*"))
        downloaded = matches[0] if matches else None
    if downloaded is None or downloaded.stat().st_size < 1024:
        raise RuntimeError(f"yt-dlp 未生成有效视频文件 ({platform})")

    # Trim long clips cleanly for fast studio disassembly
    final_path = downloaded
    if max_seconds > 0:
        trimmed = Path(ASSETS_DIR) / f"{platform}_{uid}_clip.mp4"
        t_cmd = [
            "ffmpeg", "-y", "-i", str(downloaded),
            "-t", str(int(max_seconds)),
            "-c:v", "libx264", "-preset", "ultrafast", "-crf", "23", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart",
            str(trimmed),
        ]
        tr = subprocess.run(t_cmd, capture_output=True, text=True, timeout=60)
        if tr.returncode == 0 and trimmed.exists() and trimmed.stat().st_size > 1024:
            if downloaded != trimmed:
                try:
                    downloaded.unlink()
                except Exception:
                    pass
            final_path = trimmed

    extract_frame(str(final_path), str(out_cover), timestamp_sec=0.8)
    return save_media_asset(
        title=title,
        source_platform=platform,
        source_url=target,
        asset_type="video",
        file_path=final_path,
        cover_path=out_cover if out_cover.exists() else None,
        watermark_removed=watermark_removed,
        metadata={"uploader": uploader, "description": description, "extractor": "yt-dlp"},
    )
