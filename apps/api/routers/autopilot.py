"""Autopilot router: 4 scenario presets, 5-stage async & sync DAG execution, run history & hydrated showcase."""

from __future__ import annotations

import asyncio
from typing import Any

from fastapi import APIRouter, HTTPException

from apps.api.schemas import FlexibleModel, hydrate_article, hydrate_video_project, parse_json_safe
from packages.autopilot_engine import facade as ap
from packages.core.media_probe import media_url_for

router = APIRouter(prefix="/api/autopilot", tags=["autopilot"])


class AutopilotLaunchRequest(FlexibleModel):
    preset: str = ""
    preset_id: str = ""
    mode: str = "topic"
    query_or_url: str = ""
    topic: str = ""
    query: str = ""
    url: str = ""
    trend_id: int = 0
    aihot_item_id: int = 0
    angle: str = "contrarian"
    video_mode: str = "single"
    target_platform: str = "douyin"
    export_jianying: bool = True
    create_calendar: bool = True
    use_llm: bool = True


def _hydrate_autopilot_run(raw: dict[str, Any]) -> dict[str, Any]:
    out = dict(raw)
    out["run_id"] = out.get("id") or out.get("run_id") or 0
    out["config"] = parse_json_safe(out.get("config") if out.get("config") is not None else out.get("config_json"), {})
    out["stages_log"] = parse_json_safe(
        out.get("stages_log") if out.get("stages_log") is not None else out.get("stages_log_json"),
        [],
    )

    jy_path = str(out.get("jianying_zip_path") or "")
    bd_path = str(out.get("bundle_zip_path") or "")
    pod_path = str(out.get("podcast_path") or "")

    if jy_path and not out.get("jianying_zip_url"):
        out["jianying_zip_url"] = media_url_for(jy_path)
    if bd_path and not out.get("bundle_zip_url"):
        out["bundle_zip_url"] = media_url_for(bd_path)
        out.setdefault("bundle_url", out["bundle_zip_url"])
    if pod_path:
        pod_url = media_url_for(pod_path)
        if pod_path.endswith(".mp4") and not out.get("podcast_video_url"):
            out["podcast_video_url"] = pod_url
        elif pod_path.endswith(".mp3") and not out.get("podcast_audio_url"):
            out["podcast_audio_url"] = pod_url

    if isinstance(out.get("article"), dict):
        out["article"] = hydrate_article(out["article"])
    if isinstance(out.get("video_project"), dict):
        out["video_project"] = hydrate_video_project(out["video_project"])

    return out


@router.get("/presets")
async def get_presets() -> dict[str, Any]:
    raw_presets = ap.list_autopilot_presets()
    items = []
    for p in raw_presets:
        d = dict(p)
        key = str(d.get("key") or d.get("id") or d.get("preset_id") or "")
        d["key"] = key
        d.setdefault("id", key)
        if "description" in d and "desc" not in d:
            d["desc"] = d["description"]
        items.append(d)
    return {"ok": True, "presets": items, "items": items, "count": len(items)}


@router.get("/runs")
async def list_runs(limit: int = 25) -> dict[str, Any]:
    runs = [_hydrate_autopilot_run(r) for r in ap.list_autopilot_runs(limit=limit)]
    return {"ok": True, "runs": runs, "items": runs, "count": len(runs)}


@router.get("/runs/{run_id}")
async def get_run_detail(run_id: int) -> dict[str, Any]:
    run = ap.get_autopilot_run(run_id)
    if not run:
        raise HTTPException(status_code=404, detail=f"未找到全自动生产批次 #{run_id}")
    hydrated = _hydrate_autopilot_run(run)
    return {"ok": True, "run": hydrated, **hydrated}


@router.post("/start")
async def start_run_async(body: AutopilotLaunchRequest) -> dict[str, Any]:
    query = (body.query_or_url or body.topic or body.query or body.url or "").strip()
    preset_id = (body.preset or body.preset_id or "").strip()
    res = ap.start_autopilot_async(
        mode=body.mode,
        query_or_url=query,
        trend_id=int(body.trend_id or 0),
        aihot_item_id=int(body.aihot_item_id or 0),
        angle=body.angle,
        video_mode=body.video_mode,
        target_platform=body.target_platform,
        export_jianying=body.export_jianying,
        create_calendar=body.create_calendar,
        preset_id=preset_id,
        use_llm=body.use_llm,
    )
    return {"ok": True, "run": res, **res}


@router.post("/run-sync")
async def start_run_sync(body: AutopilotLaunchRequest) -> dict[str, Any]:
    query = (body.query_or_url or body.topic or body.query or body.url or "").strip()
    preset_id = (body.preset or body.preset_id or "").strip()
    res = await asyncio.to_thread(
        ap.start_autopilot_sync,
        mode=body.mode,
        query_or_url=query,
        trend_id=int(body.trend_id or 0),
        aihot_item_id=int(body.aihot_item_id or 0),
        angle=body.angle,
        video_mode=body.video_mode,
        target_platform=body.target_platform,
        export_jianying=body.export_jianying,
        create_calendar=body.create_calendar,
        preset_id=preset_id,
        use_llm=body.use_llm,
    )
    hydrated = _hydrate_autopilot_run(res)
    return {"ok": True, "run": hydrated, **hydrated}
