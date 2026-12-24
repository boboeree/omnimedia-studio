"""System router: overview stats, health, async tasks, settings, persona, OSS matrix, voices, themes."""

from __future__ import annotations

import shutil
from typing import Any

from fastapi import APIRouter, HTTPException

from apps.api.schemas import PersonaUpdate, SettingsUpdate
from packages.core.config import OSS_RESEARCH_MATRIX, VOICE_CATALOG, resolve_cjk_font
from packages.core.database import (
    DEFAULT_PERSONA,
    SECRET_SETTING_KEYS,
    get_all_settings,
    get_conn,
    set_setting,
)
from packages.core.llm_router import is_llm_configured
from packages.core.task_queue import get_task, list_tasks
from packages.editorial_studio.facade import list_wechat_themes

router = APIRouter(prefix="/api/system", tags=["system"])


def _count(conn: Any, table: str, where: str = "") -> int:
    try:
        sql = f"SELECT COUNT(*) FROM {table}" + (f" WHERE {where}" if where else "")
        row = conn.execute(sql).fetchone()
        return int(row[0]) if row else 0
    except Exception:
        return 0


@router.get("/overview")
async def get_overview() -> dict[str, Any]:
    with get_conn() as conn:
        ai_total = _count(conn, "ai_items")
        ai_selected = _count(conn, "ai_items", "selected = 1")
        ai_clusters = _count(conn, "ai_clusters")
        ai_periodicals = _count(conn, "ai_periodicals")
        ai_sources = _count(conn, "ai_sources", "enabled = 1")
        trends = _count(conn, "omni_trends")
        scraped = _count(conn, "scraped_articles")
        dossiers = _count(conn, "topic_dossiers")
        disassemblies = _count(conn, "viral_disassemblies")
        assets = _count(conn, "media_assets")
        articles = _count(conn, "articles")
        videos = _count(conn, "video_projects")
        jobs = _count(conn, "publish_jobs")
    return {
        "ai_selected": ai_selected,
        "ai_total": ai_total,
        "ai_items_selected": ai_selected,
        "ai_items_total": ai_total,
        "ai_clusters": ai_clusters,
        "ai_periodicals": ai_periodicals,
        "ai_sources": ai_sources,
        "trends": trends,
        "omni_trends": trends,
        "scraped_articles": scraped,
        "dossiers": dossiers,
        "topic_dossiers": dossiers,
        "disassemblies": disassemblies,
        "assets": assets,
        "media_assets": assets,
        "articles": articles,
        "videos": videos,
        "video_projects": videos,
        "jobs": jobs,
        "publish_jobs": jobs,
    }


@router.get("/health")
async def get_health() -> dict[str, Any]:
    return {
        "ok": True,
        "status": "ok",
        "version": "2.0.0",
        "brand": "OmniMedia Studio 声浪工坊",
        "llm_configured": is_llm_configured(),
        "ffmpeg_available": bool(shutil.which("ffmpeg")),
        "ffprobe_available": bool(shutil.which("ffprobe")),
        "cjk_font": resolve_cjk_font(False),
        "cjk_serif_font": resolve_cjk_font(True),
    }


@router.get("/tasks")
async def get_tasks(limit: int = 25) -> dict[str, Any]:
    tasks = list_tasks(limit=limit)
    return {"tasks": tasks, "items": tasks}


@router.get("/tasks/{task_id}")
async def get_task_detail(task_id: int) -> dict[str, Any]:
    task = get_task(task_id)
    if not task:
        raise HTTPException(status_code=404, detail=f"未找到任务 #{task_id}")
    return task


@router.get("/settings")
async def read_settings() -> dict[str, Any]:
    cfg = get_all_settings(mask_secrets=True)
    return {"settings": cfg, **cfg}


@router.put("/settings")
async def save_settings(payload: SettingsUpdate) -> dict[str, Any]:
    raw = payload.settings if isinstance(payload.settings, dict) else payload.model_dump(exclude={"settings"}, exclude_none=True)
    updated: list[str] = []
    for k, v in raw.items():
        if v is None:
            continue
        val_str = str(v)
        # Skip overwriting secret keys with masked placeholders echoed back from UI
        if k in SECRET_SETTING_KEYS and ("*" in val_str and len(val_str) >= 6):
            continue
        set_setting(k, val_str)
        updated.append(k)
    cfg = get_all_settings(mask_secrets=True)
    return {"ok": True, "updated": updated, "settings": cfg, **cfg}


@router.get("/persona")
async def read_persona() -> dict[str, Any]:
    cfg = get_all_settings(mask_secrets=False)
    persona = {
        "name": cfg.get("persona_name") or DEFAULT_PERSONA["name"],
        "handle": cfg.get("persona_handle") or DEFAULT_PERSONA["handle"],
        "positioning": cfg.get("persona_positioning") or DEFAULT_PERSONA["positioning"],
        "tone": cfg.get("persona_tone") or DEFAULT_PERSONA["tone"],
        "experience_bank": cfg.get("persona_experience_bank") or DEFAULT_PERSONA["experience_bank"],
        "signature_cta": cfg.get("persona_signature_cta") or DEFAULT_PERSONA["signature_cta"],
        "forbidden_topics": cfg.get("persona_forbidden_topics") or DEFAULT_PERSONA["forbidden_topics"],
    }
    return {"persona": persona, **persona}


@router.put("/persona")
async def save_persona(payload: PersonaUpdate) -> dict[str, Any]:
    mapping = {
        "name": "persona_name",
        "handle": "persona_handle",
        "positioning": "persona_positioning",
        "tone": "persona_tone",
        "experience_bank": "persona_experience_bank",
        "signature_cta": "persona_signature_cta",
        "forbidden_topics": "persona_forbidden_topics",
    }
    data = payload.model_dump(exclude_none=True)
    for field, key in mapping.items():
        if field in data:
            set_setting(key, data[field])
    return await read_persona()


@router.get("/oss-matrix")
async def get_oss_matrix() -> dict[str, Any]:
    return {"matrix": OSS_RESEARCH_MATRIX, "items": OSS_RESEARCH_MATRIX, "count": len(OSS_RESEARCH_MATRIX)}


@router.get("/voices")
async def get_voices() -> dict[str, Any]:
    return {"voices": VOICE_CATALOG, "items": VOICE_CATALOG}


@router.get("/themes")
async def get_themes() -> dict[str, Any]:
    themes = list_wechat_themes()
    return {"themes": themes, "items": themes}
