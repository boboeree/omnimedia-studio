"""OmniCut Built-in JianYing / AE-Class 5-Track Timeline, Keyframe & FFmpeg Compositor Router (/api/nle/*)."""

from __future__ import annotations

import asyncio
import importlib
import inspect
from typing import Any

from fastapi import APIRouter, HTTPException

from apps.api.schemas import FlexibleModel, parse_json_safe, resolve_storage_path
from packages.core.database import get_conn
from packages.core.media_probe import media_url_for

router = APIRouter(prefix="/api/nle", tags=["nle"])


def _nle_facade() -> Any:
    try:
        return importlib.import_module("packages.omnicut_nle.facade")
    except ModuleNotFoundError as exc:
        raise HTTPException(status_code=503, detail=f"OmniCut 时间轴剪辑引擎正在初始化: {exc}") from exc


def _call_compat(fn: Any, *args: Any, **kwargs: Any) -> Any:
    sig = inspect.signature(fn)
    has_var_kw = any(p.kind == inspect.Parameter.VAR_KEYWORD for p in sig.parameters.values())
    if has_var_kw:
        return fn(*args, **kwargs)
    filtered = {k: v for k, v in kwargs.items() if k in sig.parameters}
    return fn(*args, **filtered)


def _hydrate_nle_project(raw: dict[str, Any]) -> dict[str, Any]:
    out = dict(raw)
    if "timeline" not in out and out.get("timeline_json"):
        out["timeline"] = parse_json_safe(out.get("timeline_json"), {})
    if isinstance(out.get("timeline"), dict) and "tracks" not in out and "tracks" in out["timeline"]:
        out["tracks"] = out["timeline"]["tracks"]

    rop = str(out.get("render_output_path") or out.get("output_video_path") or "")
    jzp = str(out.get("jianying_zip_path") or "")
    thp = str(out.get("thumbnail_path") or out.get("cover_path") or "")

    if rop and not out.get("render_output_url"):
        out["render_output_url"] = media_url_for(rop)
    if out.get("render_output_url"):
        out.setdefault("video_url", out["render_output_url"])
        out.setdefault("output_video_url", out["render_output_url"])
    if jzp and not out.get("jianying_zip_url"):
        out["jianying_zip_url"] = media_url_for(jzp)
    if out.get("jianying_zip_url"):
        out.setdefault("zip_url", out["jianying_zip_url"])
    if thp and not out.get("thumbnail_url"):
        out["thumbnail_url"] = media_url_for(thp)
    if out.get("thumbnail_url"):
        out.setdefault("cover_url", out["thumbnail_url"])
    return out


class NleProjectCreateRequest(FlexibleModel):
    title: str = "新建多轨时间轴工程"
    aspect_ratio: str = "9:16"
    media_asset_ids: list[int] | None = None
    template: str = ""
    color_grade_preset: str = "clean_broadcast"


class NleTimelineUpdateRequest(FlexibleModel):
    title: str | None = None
    aspect_ratio: str | None = None
    color_grade_preset: str | None = None
    timeline: dict[str, Any] | None = None
    tracks: Any = None


class NleImportRequest(FlexibleModel):
    source_type: str = "trinity_douyin"
    source_id: int | str | None = None
    campaign_id: int | None = None
    video_project_id: int | None = None
    target: str = ""
    zip_path: str = ""
    zip_url: str = ""
    draft_json: dict[str, Any] | str | None = None
    title: str = ""


class NleAiEditRequest(FlexibleModel):
    operation: str = ""
    op_type: str = ""
    prompt: str = ""
    params: dict[str, Any] | None = None


class NleRenderRequest(FlexibleModel):
    resolution: str = "720p"
    backend_engine: str = "mlt_melt"
    engine: str = ""
    task_id: int | None = None


class NleKeyframeEvalRequest(FlexibleModel):
    keyframes: list[dict[str, Any]] = []
    duration_sec: float = 5.0
    sample_count: int = 25
    prop_default: float = 1.0
    property_name: str = "scale"


@router.get("/capabilities")
async def get_capabilities() -> dict[str, Any]:
    nle = _nle_facade()
    fn = getattr(nle, "get_nle_capabilities", None) or getattr(nle, "get_nle_Presets_and_capabilities", None)
    if fn is None:
        raise HTTPException(status_code=503, detail="OmniCut capabilities 接口未就绪")
    res = fn()
    return {"ok": True, **(res if isinstance(res, dict) else {"capabilities": res})}


@router.get("/projects")
async def list_projects(limit: int = 40, offset: int = 0, aspect_ratio: str = "") -> dict[str, Any]:
    nle = _nle_facade()
    res = _call_compat(nle.list_nle_projects, limit=limit, offset=offset, aspect_ratio=aspect_ratio or "")
    raw_items = res.get("projects") or res.get("items") or [] if isinstance(res, dict) else list(res)
    items = [_hydrate_nle_project(p) for p in raw_items]
    return {
        "ok": True,
        **(res if isinstance(res, dict) else {}),
        "projects": items,
        "items": items,
        "count": len(items),
    }


@router.post("/projects")
async def create_project(body: NleProjectCreateRequest) -> dict[str, Any]:
    nle = _nle_facade()
    res = await asyncio.to_thread(
        _call_compat,
        nle.create_nle_project,
        title=body.title.strip() or "新建多轨时间轴工程",
        aspect_ratio=body.aspect_ratio or "9:16",
        media_asset_ids=body.media_asset_ids,
    )
    proj_raw = res.get("project", res) if isinstance(res, dict) else res
    proj = _hydrate_nle_project(proj_raw) if isinstance(proj_raw, dict) else {}
    return {"ok": True, "project": proj, **proj}


@router.get("/projects/{project_id}")
async def get_project(project_id: int) -> dict[str, Any]:
    nle = _nle_facade()
    proj_raw = nle.get_nle_project(int(project_id))
    if not proj_raw:
        raise HTTPException(status_code=404, detail=f"未找到 OmniCut 剪辑工程 #{project_id}")
    proj = _hydrate_nle_project(proj_raw.get("project", proj_raw) if isinstance(proj_raw, dict) else proj_raw)
    return {"ok": True, "project": proj, **proj}


@router.put("/projects/{project_id}")
async def save_project_timeline(project_id: int, body: NleTimelineUpdateRequest) -> dict[str, Any]:
    nle = _nle_facade()
    timeline_payload: dict[str, Any] = dict(body.timeline) if isinstance(body.timeline, dict) else {}
    if body.tracks is not None and "tracks" not in timeline_payload:
        timeline_payload["tracks"] = body.tracks
    if body.title is not None:
        timeline_payload.setdefault("title", body.title)
    if body.color_grade_preset is not None:
        timeline_payload.setdefault("color_grade_preset", body.color_grade_preset)
    if body.aspect_ratio is not None:
        canvas = timeline_payload.get("canvas") if isinstance(timeline_payload.get("canvas"), dict) else {}
        canvas.setdefault("aspect_ratio", body.aspect_ratio)
        timeline_payload["canvas"] = canvas

    try:
        res = await asyncio.to_thread(
            nle.update_nle_timeline,
            int(project_id),
            timeline_payload,
            title=body.title or "",
        )
    except (KeyError, LookupError, ValueError) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    if not res:
        raise HTTPException(status_code=404, detail=f"未找到 OmniCut 剪辑工程 #{project_id}")
    proj_raw = res.get("project", res) if isinstance(res, dict) else res
    proj = _hydrate_nle_project(proj_raw) if isinstance(proj_raw, dict) else {}
    return {"ok": True, "project": proj, **proj}


@router.delete("/projects/{project_id}")
async def delete_nle_project(project_id: int) -> dict[str, Any]:
    nle = _nle_facade()
    del_fn = getattr(nle, "delete_nle_project", None)
    if callable(del_fn):
        res = del_fn(int(project_id))
        return {"ok": True, **(res if isinstance(res, dict) else {"deleted": int(project_id)})}
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM omnicut_projects WHERE id = ?", (int(project_id),))
        conn.commit()
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail=f"未找到 OmniCut 剪辑工程 #{project_id}")
    return {"ok": True, "deleted": int(project_id)}


@router.post("/import")
async def import_project_into_nle(body: NleImportRequest) -> dict[str, Any]:
    nle = _nle_facade()
    stype = (body.source_type or "trinity_douyin").strip().lower()
    target = body.target.strip().lower()
    if not target:
        if "bilibili" in stype:
            target = "bilibili"
        elif "douyin" in stype:
            target = "douyin"

    raw_zip_or_json: Any = body.draft_json
    if not raw_zip_or_json and (body.zip_path or body.zip_url):
        raw_zip_or_json = resolve_storage_path(body.zip_path or body.zip_url)
    elif not raw_zip_or_json and isinstance(body.source_id, str) and (
        body.source_id.endswith((".zip", ".json")) or "/" in body.source_id
    ):
        raw_zip_or_json = resolve_storage_path(body.source_id)

    src_id = body.source_id
    if src_id is None:
        src_id = body.campaign_id if body.campaign_id is not None else (body.video_project_id or 1)
    num_src = int(src_id) if str(src_id).isdigit() else 0

    try:
        if stype.startswith("jianying") and raw_zip_or_json is not None and hasattr(nle, "import_jianying_to_nle"):
            res = await asyncio.to_thread(
                nle.import_jianying_to_nle,
                raw_zip_or_json,
                title=body.title or "",
            )
        else:
            res = await asyncio.to_thread(
                _call_compat,
                nle.import_to_nle,
                source_type=stype,
                source_id=src_id,
                target=target or "",
                campaign_id=int(body.campaign_id or num_src),
                video_project_id=int(body.video_project_id or num_src),
                draft_path=raw_zip_or_json if isinstance(raw_zip_or_json, str) else "",
                title=body.title or "",
            )
    except (FileNotFoundError, KeyError, LookupError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    proj_raw = res.get("project", res) if isinstance(res, dict) else res
    proj = _hydrate_nle_project(proj_raw) if isinstance(proj_raw, dict) else {}
    return {"ok": True, "project": proj, **proj}


@router.post("/projects/{project_id}/ai-edit")
async def ai_edit_timeline(project_id: int, body: NleAiEditRequest) -> dict[str, Any]:
    nle = _nle_facade()
    op_or_prompt = (body.operation or body.op_type or body.prompt or "").strip()
    if not op_or_prompt:
        raise HTTPException(status_code=400, detail="请提供 AI 剪辑指令或操作类型 (operation / prompt)")
    merged_params = dict(body.params or {})
    if body.prompt and body.operation:
        merged_params.setdefault("prompt", body.prompt)

    try:
        res = await asyncio.to_thread(
            _call_compat,
            nle.apply_nle_ai_operation,
            int(project_id),
            op_or_prompt,
            params=merged_params,
            operation=body.operation or body.op_type,
            prompt=body.prompt,
        )
    except (KeyError, LookupError) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    out = dict(res) if isinstance(res, dict) else {"result": res}
    if isinstance(out.get("project"), dict):
        out["project"] = _hydrate_nle_project(out["project"])
    elif "timeline" in out or "timeline_json" in out:
        out = _hydrate_nle_project(out)
    return {"ok": True, **out}


@router.post("/projects/{project_id}/render")
async def render_project_master(project_id: int, body: NleRenderRequest | None = None) -> dict[str, Any]:
    nle = _nle_facade()
    req = body or NleRenderRequest()
    chosen_engine = (req.backend_engine or req.engine or "mlt_melt").strip()
    try:
        res = await asyncio.to_thread(
            _call_compat,
            nle.render_nle_project,
            int(project_id),
            resolution=req.resolution or "720p",
            backend_engine=chosen_engine,
            task_id=req.task_id,
        )
    except (KeyError, LookupError) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except (RuntimeError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    out = _hydrate_nle_project(res) if isinstance(res, dict) else {"result": res}
    if isinstance(out.get("project"), dict):
        out["project"] = _hydrate_nle_project(out["project"])
    return {"ok": True, "backend_engine": out.get("backend_engine") or chosen_engine, **out}


@router.post("/projects/{project_id}/export-jianying")
async def export_project_jianying(project_id: int) -> dict[str, Any]:
    nle = _nle_facade()
    try:
        res = await asyncio.to_thread(nle.export_nle_jianying_zip, int(project_id))
    except (KeyError, LookupError) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    out = _hydrate_nle_project(res) if isinstance(res, dict) else {"result": res}
    return {"ok": True, **out}


class NleInterchangeExportRequest(FlexibleModel):
    target_format: str = "otio"
    format: str = ""


class NleAutoSceneCutRequest(FlexibleModel):
    clip_id: str | None = None
    threshold: float = 27.0


@router.post("/projects/{project_id}/export-interchange")
async def export_project_interchange(
    project_id: int,
    body: NleInterchangeExportRequest | None = None,
) -> dict[str, Any]:
    nle = _nle_facade()
    req = body or NleInterchangeExportRequest()
    fmt = (req.target_format or req.format or "otio").strip().lower()
    export_fn = getattr(nle, "export_nle_interchange", None)
    if not callable(export_fn):
        if fmt == "jianying":
            return await export_project_jianying(project_id)
        raise HTTPException(status_code=503, detail="多软件工程互导接口正在初始化")
    try:
        res = await asyncio.to_thread(export_fn, int(project_id), fmt)
    except (KeyError, LookupError) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    out = _hydrate_nle_project(res) if isinstance(res, dict) else {"result": res}
    fpath = str(out.get("file_path") or out.get("export_path") or out.get("zip_path") or "")
    if fpath:
        furl = out.get("file_url") or out.get("download_url") or out.get("url") or media_url_for(fpath)
        if furl:
            out.setdefault("file_url", furl)
            out.setdefault("download_url", furl)
            out.setdefault("url", furl)
    return {"ok": True, "target_format": fmt, **out}


@router.post("/projects/{project_id}/auto-scene-cut")
async def auto_scene_cut_project(
    project_id: int,
    body: NleAutoSceneCutRequest | None = None,
) -> dict[str, Any]:
    nle = _nle_facade()
    req = body or NleAutoSceneCutRequest()
    cut_fn = getattr(nle, "auto_cut_clip_with_scenedetect", None)
    if callable(cut_fn):
        try:
            res = await asyncio.to_thread(
                _call_compat,
                cut_fn,
                int(project_id),
                clip_id=req.clip_id,
                threshold=req.threshold,
            )
        except (KeyError, LookupError) as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        out = dict(res) if isinstance(res, dict) else {"result": res}
        if isinstance(out.get("project"), dict):
            out["project"] = _hydrate_nle_project(out["project"])
        return {"ok": True, **out}
    return await ai_edit_timeline(
        project_id,
        NleAiEditRequest(
            operation="auto_scene_cut",
            params={"clip_id": req.clip_id, "threshold": req.threshold},
        ),
    )


@router.post("/keyframes/evaluate")
async def evaluate_keyframes(body: NleKeyframeEvalRequest) -> dict[str, Any]:
    nle = _nle_facade()
    fn = getattr(nle, "evaluate_keyframes_preview", None)
    if not callable(fn):
        raise HTTPException(status_code=503, detail="关键帧曲线预览接口未就绪")
    res = _call_compat(
        fn,
        keyframes=body.keyframes,
        duration_sec=body.duration_sec,
        sample_count=body.sample_count,
        prop_default=body.prop_default,
        property_name=body.property_name,
    )
    return {"ok": True, **(res if isinstance(res, dict) else {"samples": res})}
