"""AI Video Studio router: voices, subtitle/BGM styles, projects CRUD, async FFmpeg render, cover studio."""

from __future__ import annotations

import asyncio
import json
import uuid
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException

from apps.api.schemas import (
    VideoPipRequest,
    VideoProjectCreateRequest,
    VideoProjectUpdateRequest,
    hydrate_video_project,
)
from packages.core.config import COVERS_DIR, RENDERS_DIR
from packages.core.database import get_conn, row_to_dict, utc_now
from packages.core.task_queue import create_task, update_task
from packages.digital_human import facade as dh
from packages.video_engine import facade as vid

router = APIRouter(prefix="/api/video", tags=["video"])

# Retain strong references to background render tasks so GC never cancels them mid-flight
_BG_TASKS: set[asyncio.Task[Any]] = set()


def _load_project_or_404(project_id: int) -> dict[str, Any]:
    proj = vid.get_video_project(project_id)
    if not proj:
        raise HTTPException(status_code=404, detail=f"未找到视频工程 #{project_id}")
    return proj


@router.get("/voices")
async def get_voices() -> dict[str, Any]:
    voices = vid.list_voices()
    return {"voices": voices, "items": voices}


@router.get("/subtitle-styles")
async def get_subtitle_styles() -> dict[str, Any]:
    styles = vid.list_subtitle_styles()
    return {"styles": styles, "items": styles}


@router.get("/bgm-styles")
async def get_bgm_styles() -> dict[str, Any]:
    styles = vid.list_bgm_styles()
    return {"styles": styles, "items": styles}


@router.get("/projects")
async def list_projects(limit: int = 40) -> dict[str, Any]:
    items = [hydrate_video_project(p) for p in vid.list_video_projects(limit=limit)]
    return {"projects": items, "items": items, "count": len(items)}


@router.get("/projects/{project_id}")
async def get_project(project_id: int) -> dict[str, Any]:
    proj = hydrate_video_project(_load_project_or_404(project_id))
    return {"project": proj, **proj}


@router.post("/projects")
async def create_project(body: VideoProjectCreateRequest) -> dict[str, Any]:
    proj = vid.create_video_project(
        title=body.title.strip() or "未命名视频工程",
        scenes=body.scenes,
        aspect_ratio=body.aspect_ratio,
        target_platform=body.target_platform,
        voice_id=body.voice_id,
        subtitle_style=body.subtitle_style,
        bgm_style=body.bgm_style,
        ken_burns=body.ken_burns,
        show_chapters=body.show_chapters,
        topic=body.topic,
        article_id=body.article_id,
        dossier_id=body.dossier_id,
        disassembly_id=body.disassembly_id,
        short_title=body.short_title,
        description=body.description,
        tags=body.tags,
    )
    hydrated = hydrate_video_project(proj)
    return {"ok": True, "project": hydrated, **hydrated}


@router.put("/projects/{project_id}")
async def update_project(project_id: int, body: VideoProjectUpdateRequest) -> dict[str, Any]:
    _load_project_or_404(project_id)
    updates: dict[str, Any] = {}
    simple_fields = (
        "title",
        "topic",
        "aspect_ratio",
        "target_platform",
        "voice_id",
        "subtitle_style",
        "bgm_style",
        "short_title",
        "description",
    )
    data = body.model_dump(exclude_none=True)
    for key in simple_fields:
        if key in data:
            updates[key] = data[key]
    if "ken_burns" in data:
        updates["ken_burns"] = 1 if data["ken_burns"] else 0
    if "show_chapters" in data:
        updates["show_chapters"] = 1 if data["show_chapters"] else 0
    if "scenes" in data:
        updates["scenes_json"] = json.dumps(data["scenes"], ensure_ascii=False)
    if "chapters" in data:
        updates["chapters_json"] = json.dumps(data["chapters"], ensure_ascii=False)
    if "tags" in data:
        updates["tags_json"] = json.dumps(data["tags"], ensure_ascii=False)
    updates["updated_at"] = utc_now()

    with get_conn() as conn:
        set_sql = ", ".join(f"{k} = ?" for k in updates)
        conn.execute(f"UPDATE video_projects SET {set_sql} WHERE id = ?", (*updates.values(), int(project_id)))
        conn.commit()
    hydrated = hydrate_video_project(_load_project_or_404(project_id))
    return {"ok": True, "project": hydrated, **hydrated}


@router.delete("/projects/{project_id}")
async def delete_project(project_id: int) -> dict[str, Any]:
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM video_projects WHERE id = ?", (int(project_id),))
        conn.commit()
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail=f"未找到视频工程 #{project_id}")
    return {"ok": True, "deleted": int(project_id)}


async def _run_render_bg(project_id: int, task_id: int) -> None:
    try:
        await asyncio.to_thread(vid.compose_video_project, project_id, task_id)
    except Exception as exc:
        update_task(task_id, progress=100, step="渲染失败", status="failed", error=str(exc))


@router.post("/projects/{project_id}/render")
async def render_project(project_id: int, sync: bool = False) -> dict[str, Any]:
    proj = _load_project_or_404(project_id)
    task_id = create_task("video_render", title=f"合成视频工程 #{project_id}: {proj.get('title', '')}")

    if sync:
        result = await asyncio.to_thread(vid.compose_video_project, project_id, task_id)
        hydrated = hydrate_video_project(_load_project_or_404(project_id))
        return {"ok": True, "task_id": task_id, "project_id": project_id, "project": hydrated, "render": result, **hydrated}

    task = asyncio.create_task(_run_render_bg(project_id, task_id))
    _BG_TASKS.add(task)
    task.add_done_callback(_BG_TASKS.discard)
    return {"ok": True, "task_id": task_id, "project_id": project_id, "status": "queued"}


@router.post("/projects/{project_id}/cover")
async def generate_project_cover(project_id: int) -> dict[str, Any]:
    proj = _load_project_or_404(project_id)
    aspect = str(proj.get("aspect_ratio") or "9:16")
    out_path = COVERS_DIR / f"video_{project_id}_{uuid.uuid4().hex[:6]}.png"
    cover_path = vid.generate_cover(
        title=str(proj.get("title") or "AI 视频封面")[:28],
        out_path=out_path,
        subtitle=str(proj.get("description") or "")[:36],
        badge=f"{aspect} · {proj.get('target_platform', 'douyin')}",
        aspect=aspect,
    )
    with get_conn() as conn:
        conn.execute(
            "UPDATE video_projects SET cover_path = ?, updated_at = ? WHERE id = ?",
            (cover_path, utc_now(), int(project_id)),
        )
        conn.commit()
    hydrated = hydrate_video_project(_load_project_or_404(project_id))
    return {"ok": True, "cover_url": hydrated["cover_url"], "project": hydrated}


@router.get("/avatars")
async def get_avatars() -> dict[str, Any]:
    presets = []
    for item in dh.list_avatar_presets():
        entry = dict(item)
        entry.setdefault("label", f"{entry.get('name', entry.get('id', '主播'))} ({entry.get('role', '口播角标')})")
        presets.append(entry)
    providers = dh.check_digital_human_providers()
    return {
        "ok": True,
        "avatars": presets,
        "presets": presets,
        "items": presets,
        "count": len(presets),
        "providers": providers,
    }


@router.post("/projects/{project_id}/pip")
async def apply_project_pip(project_id: int, body: VideoPipRequest) -> dict[str, Any]:
    proj = _load_project_or_404(project_id)
    src_video = str(proj.get("output_video_path") or "")
    if not src_video or not Path(src_video).is_file():
        await asyncio.to_thread(vid.compose_video_project, project_id)
        proj = _load_project_or_404(project_id)
        src_video = str(proj.get("output_video_path") or "")
    if not src_video or not Path(src_video).is_file():
        raise HTTPException(status_code=400, detail="视频工程尚未生成基础成片，无法叠加数字人角标")

    vo_path = str(proj.get("voiceover_path") or "")
    audio_arg = vo_path if (vo_path and Path(vo_path).is_file()) else None
    out_mp4 = RENDERS_DIR / f"project_{project_id}_pip_{body.preset}_{uuid.uuid4().hex[:6]}.mp4"

    pip_res = await asyncio.to_thread(
        dh.apply_presenter_pip,
        src_video,
        audio_arg,
        body.preset,
        out_mp4,
        position=body.position,
        scale=body.scale,
        provider=body.provider,
    )
    new_video_path = str(pip_res.get("output_video_path") or pip_res.get("video_path") or out_mp4)
    with get_conn() as conn:
        conn.execute(
            "UPDATE video_projects SET output_video_path = ?, updated_at = ? WHERE id = ?",
            (new_video_path, utc_now(), int(project_id)),
        )
        conn.commit()

    hydrated = hydrate_video_project(_load_project_or_404(project_id))
    return {
        "ok": True,
        **pip_res,
        "pip_video_url": pip_res.get("video_url", hydrated["output_video_url"]),
        "output_video_url": hydrated["output_video_url"],
        "project": hydrated,
    }
