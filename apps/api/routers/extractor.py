"""Extractor & FFmpeg Dewatermark Studio router."""

from __future__ import annotations

import shutil
import uuid
from pathlib import Path
from typing import Any

import httpx
from fastapi import APIRouter, File, Form, HTTPException, UploadFile

from apps.api.schemas import CleanAssetRequest, ExtractMediaRequest, hydrate_asset
from packages.core.config import ASSETS_DIR, COVERS_DIR
from packages.core.database import get_conn, row_to_dict, rows_to_dicts
from packages.core.media_probe import compute_dhash, extract_frame, media_url_for
from packages.omni_crawlers import facade as crawlers
from packages.omni_crawlers.extractors.dewatermark_pro import save_media_asset

router = APIRouter(prefix="/api/extractor", tags=["extractor"])

_DELOGO_PRESETS: dict[str, list[dict[str, float]]] = {
    "corners": [
        {"x": 0.02, "y": 0.02, "w": 0.16, "h": 0.08},
        {"x": 0.80, "y": 0.02, "w": 0.18, "h": 0.08},
        {"x": 0.80, "y": 0.88, "w": 0.18, "h": 0.09},
    ],
    "top_right": [{"x": 0.78, "y": 0.02, "w": 0.20, "h": 0.10}],
    "bottom_right": [{"x": 0.76, "y": 0.86, "w": 0.22, "h": 0.11}],
    "both_diagonal": [
        {"x": 0.02, "y": 0.02, "w": 0.18, "h": 0.09},
        {"x": 0.78, "y": 0.86, "w": 0.20, "h": 0.10},
    ],
    "none": [],
}


@router.get("/assets")
async def list_assets(asset_type: str = "", limit: int = 60) -> dict[str, Any]:
    with get_conn() as conn:
        if asset_type and asset_type != "all":
            rows = conn.execute(
                "SELECT * FROM media_assets WHERE asset_type = ? ORDER BY id DESC LIMIT ?",
                (asset_type, max(1, min(200, limit))),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM media_assets ORDER BY id DESC LIMIT ?",
                (max(1, min(200, limit)),),
            ).fetchall()
    assets = [hydrate_asset(r) for r in rows_to_dicts(rows)]
    return {"assets": assets, "items": assets, "count": len(assets)}


@router.get("/bilibili-hot")
async def get_bilibili_hot(limit: int = 12) -> dict[str, Any]:
    items: list[dict[str, Any]] = []
    try:
        async with httpx.AsyncClient(
            timeout=8.0,
            headers={"User-Agent": "Mozilla/5.0 OmniMediaStudio/2.0", "Referer": "https://www.bilibili.com/"},
            follow_redirects=True,
        ) as client:
            resp = await client.get(f"https://api.bilibili.com/x/web-interface/popular?ps={max(4, min(30, limit))}&pn=1")
            if resp.status_code == 200:
                payload = resp.json()
                for entry in (payload.get("data", {}) or {}).get("list", [])[:limit]:
                    bvid = entry.get("bvid", "")
                    if not bvid:
                        continue
                    items.append(
                        {
                            "bvid": bvid,
                            "title": entry.get("title", ""),
                            "url": f"https://www.bilibili.com/video/{bvid}",
                            "author": (entry.get("owner") or {}).get("name", ""),
                            "cover_url": entry.get("pic", ""),
                            "duration_sec": entry.get("duration", 0),
                            "view": (entry.get("stat") or {}).get("view", 0),
                        }
                    )
    except Exception:
        items = []

    if not items:
        cached = crawlers.list_trends(platform="bilibili", limit=limit)
        for row in cached:
            items.append(
                {
                    "bvid": (row.get("extra") or {}).get("bvid", ""),
                    "title": row.get("title", ""),
                    "url": row.get("url", ""),
                    "author": row.get("author", ""),
                    "cover_url": row.get("cover_url", ""),
                    "duration_sec": 0,
                    "view": row.get("hot_score", 0),
                }
            )
    return {"items": items, "videos": items, "count": len(items)}


@router.post("/extract")
async def extract_media_route(body: ExtractMediaRequest) -> dict[str, Any]:
    raw = body.url.strip()
    if not raw:
        raise HTTPException(status_code=400, detail="请粘贴 B站 / 抖音 / 小红书 / YouTube 链接或口令")
    try:
        asset = crawlers.extract_media(raw, max_seconds=max(5, min(60, body.max_seconds)))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"提取素材失败：{exc}") from exc
    hydrated = hydrate_asset(asset)
    return {"ok": True, "asset": hydrated, **hydrated}


@router.post("/upload")
async def upload_media(file: UploadFile = File(...), title: str = Form("")) -> dict[str, Any]:
    orig_name = file.filename or "upload.mp4"
    ext = Path(orig_name).suffix.lower() or ".mp4"
    if ext not in (".mp4", ".mov", ".mkv", ".webm", ".avi", ".png", ".jpg", ".jpeg", ".webp", ".mp3", ".wav"):
        raise HTTPException(status_code=400, detail=f"不支持的媒体格式：{ext}")
    stem = f"upload_{uuid.uuid4().hex[:10]}"
    dest = ASSETS_DIR / f"{stem}{ext}"
    with dest.open("wb") as fh:
        shutil.copyfileobj(file.file, fh)

    asset_type = "image" if ext in (".png", ".jpg", ".jpeg", ".webp") else ("audio" if ext in (".mp3", ".wav") else "video")
    cover_path = ""
    dhash = ""
    if asset_type == "video":
        cover_path = extract_frame(dest, COVERS_DIR / f"{stem}.jpg", timestamp_sec=0.5)
        if cover_path:
            dhash = compute_dhash(cover_path)
    elif asset_type == "image":
        cover_path = str(dest)
        dhash = compute_dhash(dest)

    saved = save_media_asset(
        title=(title or Path(orig_name).stem).strip()[:120],
        source_platform="local",
        source_url="",
        asset_type=asset_type,
        file_path=dest,
        cover_path=cover_path,
        dhash_before=dhash,
        metadata={"original_filename": orig_name},
    )
    hydrated = hydrate_asset(saved)
    return {"ok": True, "asset": hydrated, **hydrated}


@router.post("/assets/{asset_id}/clean")
async def clean_asset(asset_id: int, body: CleanAssetRequest) -> dict[str, Any]:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM media_assets WHERE id = ?", (int(asset_id),)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail=f"未找到素材 #{asset_id}")

    regions = body.delogo_regions if body.delogo_regions is not None else _DELOGO_PRESETS.get(body.delogo_preset, _DELOGO_PRESETS["corners"])
    try:
        cleaned = crawlers.dewatermark_asset(
            asset_id=asset_id,
            delogo_regions=regions,
            auto_cropdetect=body.crop_black_bars,
            hflip=body.hflip,
            apply_eq=body.color_tweak,
            speed=body.speed,
            strip_metadata=body.strip_metadata,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"去水印精修失败：{exc}") from exc
    hydrated = hydrate_asset(cleaned)
    return {"ok": True, "asset": hydrated, **hydrated}


@router.delete("/assets/{asset_id}")
async def delete_asset(asset_id: int) -> dict[str, Any]:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM media_assets WHERE id = ?", (int(asset_id),)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail=f"未找到素材 #{asset_id}")
        conn.execute("DELETE FROM media_assets WHERE id = ?", (int(asset_id),))
        conn.commit()
    return {"ok": True, "deleted": int(asset_id)}
