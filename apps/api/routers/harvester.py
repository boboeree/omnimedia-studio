"""Multi-Platform Video & B-Roll Asset Harvester router (/api/harvester/*)."""

from __future__ import annotations

import asyncio
from typing import Any

from fastapi import APIRouter, HTTPException

from apps.api.schemas import FlexibleModel, resolve_storage_path
from packages.media_harvester import facade as hv

router = APIRouter(prefix="/api/harvester", tags=["harvester"])


class HarvesterProbeRequest(FlexibleModel):
    raw_input: str = ""
    url: str = ""
    cookies_path: str | None = None
    timeout_sec: float = 25.0


class HarvesterDownloadRequest(FlexibleModel):
    raw_input: str = ""
    url: str = ""
    quality: str = "720p"
    mode: str = "video"
    clip_start_sec: float | None = None
    clip_end_sec: float | None = None
    max_seconds: float | int | None = 60
    extract_subtitles: bool = True
    extract_audio_mp3: bool = False
    auto_dewatermark: bool = False
    cookies_path: str | None = None
    tags: list[str] | str | None = None


class HarvesterBatchRequest(FlexibleModel):
    raw_lines: str | list[str] = ""
    urls: list[str] | None = None
    quality: str = "720p"
    mode: str = "video"
    max_seconds: float | int | None = 45
    auto_dewatermark: bool = False
    tags: list[str] | str | None = None
    max_workers: int = 3
    cookies_path: str | None = None


class BrollDownloadRequest(FlexibleModel):
    source_url_or_spec: str | dict[str, Any] = ""
    url: str = ""
    title: str = ""
    source: str = "wikimedia"
    tags: list[str] | str | None = None
    max_seconds: float = 12.0


class ShotSliceRequest(FlexibleModel):
    asset_id: int | None = None
    input_path: str | None = None
    threshold: float = 0.28
    min_shot_sec: float = 1.8
    max_shots: int = 6
    mute_audio: bool = False


class AudioSubExtractRequest(FlexibleModel):
    asset_id: int | None = None
    input_path: str | None = None


class MaterialTagRequest(FlexibleModel):
    tags: list[str] | str
    mode: str = "set"


@router.get("/capabilities")
async def get_capabilities() -> dict[str, Any]:
    return hv.get_harvester_capabilities()


@router.post("/probe")
async def probe_url(body: HarvesterProbeRequest) -> dict[str, Any]:
    raw = (body.raw_input or body.url or "").strip()
    if not raw:
        raise HTTPException(status_code=400, detail="请粘贴视频分享口令或 URL")
    res = await asyncio.to_thread(
        hv.probe_media_url,
        raw,
        cookies_path=body.cookies_path,
        timeout_sec=body.timeout_sec,
    )
    if res.get("ok") is False and res.get("error"):
        raise HTTPException(status_code=400, detail=str(res["error"]))
    return {"ok": True, "probe": res, **res}


@router.post("/download")
async def download_single(body: HarvesterDownloadRequest) -> dict[str, Any]:
    raw = (body.raw_input or body.url or "").strip()
    if not raw:
        raise HTTPException(status_code=400, detail="请粘贴视频分享口令或 URL")
    res = await asyncio.to_thread(
        hv.harvest_media_url,
        raw_input=raw,
        quality=body.quality,
        mode=body.mode,
        clip_start_sec=body.clip_start_sec,
        clip_end_sec=body.clip_end_sec,
        max_seconds=body.max_seconds,
        extract_subtitles=body.extract_subtitles,
        extract_audio_mp3=body.extract_audio_mp3,
        auto_dewatermark=body.auto_dewatermark,
        cookies_path=body.cookies_path,
        tags=body.tags,
    )
    if res.get("ok") is False and res.get("error"):
        raise HTTPException(status_code=400, detail=str(res["error"]))
    return {"ok": True, **res}


@router.post("/batch")
async def download_batch(body: HarvesterBatchRequest) -> dict[str, Any]:
    lines = body.raw_lines if body.raw_lines else (body.urls or [])
    if not lines:
        raise HTTPException(status_code=400, detail="请提供至少一条待采集的视频链接")
    res = await hv.batch_harvest_urls_async(
        raw_lines=lines,
        quality=body.quality,
        mode=body.mode,
        max_seconds=body.max_seconds,
        auto_dewatermark=body.auto_dewatermark,
        tags=body.tags,
        max_workers=body.max_workers,
        cookies_path=body.cookies_path,
    )
    return {"ok": True, **res}


@router.get("/broll/search")
async def search_broll(
    q: str = "",
    query: str = "",
    orientation: str = "all",
    limit: int = 12,
) -> dict[str, Any]:
    kw = (q or query or "technology").strip()
    res = await asyncio.to_thread(hv.search_broll_footage, kw, limit=limit, orientation=orientation)
    items = res.get("results") or res.get("items") or []
    return {"ok": True, **res, "results": items, "items": items, "count": len(items)}


@router.post("/broll/download")
async def download_broll(body: BrollDownloadRequest) -> dict[str, Any]:
    spec = body.source_url_or_spec or body.url
    if not spec:
        raise HTTPException(status_code=400, detail="请提供 B-Roll 素材地址或合成描述")
    res = await asyncio.to_thread(
        hv.download_broll_item,
        spec,
        title=body.title,
        source=body.source,
        tags=body.tags,
        max_seconds=body.max_seconds,
    )
    if res.get("ok") is False and res.get("error"):
        raise HTTPException(status_code=400, detail=str(res["error"]))
    return {"ok": True, **res}


@router.post("/slice-shots")
async def slice_shots(body: ShotSliceRequest) -> dict[str, Any]:
    resolved_path = resolve_storage_path(body.input_path) if body.input_path else None
    if not body.asset_id and not resolved_path:
        raise HTTPException(status_code=400, detail="请提供 asset_id 或 input_path 进行智能镜头切分")
    try:
        res = await asyncio.to_thread(
            hv.slice_video_into_shots,
            asset_id=body.asset_id,
            input_path=resolved_path,
            threshold=body.threshold,
            min_shot_sec=body.min_shot_sec,
            max_shots=body.max_shots,
            mute_audio=body.mute_audio,
        )
    except (FileNotFoundError, LookupError, ValueError) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    if res.get("ok") is False and res.get("error"):
        raise HTTPException(status_code=400, detail=str(res["error"]))
    return {"ok": True, **res}


@router.post("/extract-audio-subs")
async def extract_audio_subs(body: AudioSubExtractRequest) -> dict[str, Any]:
    resolved_path = resolve_storage_path(body.input_path) if body.input_path else None
    if not body.asset_id and not resolved_path:
        raise HTTPException(status_code=400, detail="请提供 asset_id 或 input_path 提取音轨与字幕")
    try:
        res = await asyncio.to_thread(
            hv.extract_audio_and_subtitles,
            asset_id=body.asset_id,
            input_path=resolved_path,
        )
    except (FileNotFoundError, LookupError, ValueError) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    if res.get("ok") is False and res.get("error"):
        raise HTTPException(status_code=400, detail=str(res["error"]))
    return {"ok": True, **res}


@router.get("/library")
async def get_library(
    platform: str | None = None,
    asset_type: str | None = None,
    tag: str | None = None,
    q: str | None = None,
    query: str | None = None,
    category: str | None = None,
    orientation: str | None = None,
    limit: int = 60,
    offset: int = 0,
) -> dict[str, Any]:
    res = hv.list_material_library(
        platform=platform or None,
        asset_type=asset_type or None,
        tag=tag or None,
        query=(q or query) or None,
        category=category or None,
        orientation=orientation or None,
        limit=limit,
        offset=offset,
    )
    items = res.get("items", []) if isinstance(res, dict) else list(res)
    return {
        "ok": True,
        **(res if isinstance(res, dict) else {}),
        "items": items,
        "materials": items,
        "assets": items,
    }


@router.patch("/library/{item_id}/tags")
async def update_item_tags(item_id: int, body: MaterialTagRequest) -> dict[str, Any]:
    try:
        res = hv.tag_material_item(item_id, body.tags, mode=body.mode)
    except (LookupError, ValueError) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    if isinstance(res, dict) and res.get("ok") is False:
        raise HTTPException(status_code=404, detail=str(res.get("error") or f"未找到素材 #{item_id}"))
    return {"ok": True, **(res if isinstance(res, dict) else {"item": res})}


@router.delete("/library/{item_id}")
async def delete_item(item_id: int, delete_files: bool = False) -> dict[str, Any]:
    res = hv.delete_material_item(item_id, delete_files=delete_files)
    if isinstance(res, dict) and res.get("ok") is False and not res.get("deleted"):
        raise HTTPException(status_code=404, detail=f"未找到素材 #{item_id}")
    return {"ok": True, **(res if isinstance(res, dict) else {"deleted": item_id})}
