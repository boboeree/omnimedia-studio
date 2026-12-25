"""System router: overview stats, health, v3 architecture & desktop-info, EventBus events, async tasks + SSE stream, settings, persona, 28-row OSS matrix."""

from __future__ import annotations

import asyncio
import json
import os
import platform
import shutil
from pathlib import Path
from typing import Any, AsyncIterator

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse

from apps.api.middleware.observability import get_api_metrics
from apps.api.schemas import PersonaUpdate, SettingsUpdate, parse_json_safe
from packages.agent_runtime.facade import ensure_agent_tables, get_agent_architecture_summary
from packages.core.config import BASE_DIR, DB_PATH, OSS_RESEARCH_MATRIX, VOICE_CATALOG, resolve_cjk_font
from packages.core.database import (
    DEFAULT_PERSONA,
    SECRET_SETTING_KEYS,
    get_all_settings,
    get_conn,
    set_setting,
)
from packages.core.events import (
    format_sse,
    get_event_bus_stats,
    list_domain_events,
    stream_task_events,
)
from packages.core.llm_router import is_llm_configured
from packages.core.logging_config import get_logging_stats, get_recent_logs
from packages.core.migrations import get_migration_status, run_migrations
from packages.core.task_queue import get_task, list_tasks
from packages.editorial_studio.facade import list_wechat_themes
from packages.media_harvester.facade import ensure_harvester_tables
from packages.scheduler_hub.facade import get_scheduler_status

router = APIRouter(prefix="/api/system", tags=["system"])


def _count(conn: Any, table: str, where: str = "") -> int:
    try:
        sql = f"SELECT COUNT(*) FROM {table}" + (f" WHERE {where}" if where else "")
        row = conn.execute(sql).fetchone()
        return int(row[0]) if row else 0
    except Exception:
        return 0


def _ensure_all_domain_tables() -> None:
    """Ensure lazy domain tables exist so table counts in /architecture and /overview are complete."""
    try:
        ensure_agent_tables()
    except Exception:
        pass
    try:
        ensure_harvester_tables()
    except Exception:
        pass
    try:
        from packages.ecosystem_connectors.storage import ensure_connector_tables

        ensure_connector_tables()
    except Exception:
        pass
    try:
        from packages.flagship_trinity.facade import list_trinity_campaigns

        list_trinity_campaigns(limit=1)
    except Exception:
        pass
    try:
        from packages.omnicut_nle.facade import list_nle_projects

        list_nle_projects(limit=1)
    except Exception:
        pass


@router.get("/overview")
async def get_overview() -> dict[str, Any]:
    _ensure_all_domain_tables()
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
        broll = _count(conn, "broll_library")
        articles = _count(conn, "articles")
        videos = _count(conn, "video_projects")
        jobs = _count(conn, "publish_jobs")
        autopilot_runs = _count(conn, "autopilot_runs")
        subscriptions = _count(conn, "creator_subscriptions")
        calendar_items = _count(conn, "content_calendar")
        automation_rules = _count(conn, "automation_rules")
        agent_sessions = _count(conn, "agent_sessions")
        agent_tool_runs = _count(conn, "agent_tool_runs")
        domain_events = _count(conn, "domain_events")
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
        "assets": max(assets, broll),
        "media_assets": assets,
        "broll_library": broll,
        "articles": articles,
        "videos": videos,
        "video_projects": videos,
        "jobs": jobs,
        "publish_jobs": jobs,
        "autopilot_runs": autopilot_runs,
        "subscriptions": subscriptions,
        "calendar_items": calendar_items,
        "automation_rules": automation_rules,
        "agent_sessions": agent_sessions,
        "agent_tool_runs": agent_tool_runs,
        "domain_events": domain_events,
    }


@router.get("/health")
async def get_health() -> dict[str, Any]:
    return {
        "ok": True,
        "status": "ok",
        "version": "3.0.0",
        "brand": "OmniMedia Studio 声浪工坊",
        "llm_configured": is_llm_configured(),
        "ffmpeg_available": bool(shutil.which("ffmpeg")),
        "ffprobe_available": bool(shutil.which("ffprobe")),
        "cjk_font": resolve_cjk_font(False),
        "cjk_serif_font": resolve_cjk_font(True),
    }


@router.get("/architecture")
async def get_architecture() -> dict[str, Any]:
    """Return full v3 SQLite WAL migration status, 25+ table counts, HTTP latency metrics, EventBus, Scheduler, Agent & OSS Matrix."""
    _ensure_all_domain_tables()
    health = await get_health()

    with get_conn() as conn:
        run_migrations(conn)
        mig_status = get_migration_status(conn)
        jm_row = conn.execute("PRAGMA journal_mode").fetchone()
        journal_mode = str(jm_row[0]).upper() if jm_row else "WAL"

        table_rows = conn.execute(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC"
        ).fetchall()
        table_counts: dict[str, int] = {}
        for tr in table_rows:
            tname = str(tr[0])
            table_counts[tname] = _count(conn, tname)

    raw_metrics = get_api_metrics()
    norm_top_routes = [
        {
            **r,
            "path": r.get("route", ""),
            "avg_ms": r.get("avg_latency_ms", 0.0),
            "latency_ms": r.get("avg_latency_ms", 0.0),
        }
        for r in raw_metrics.get("top_routes", [])
    ]
    api_metrics = {
        **raw_metrics,
        "error_count": int(raw_metrics.get("error_count_4xx", 0)) + int(raw_metrics.get("error_count_5xx", 0)),
        "top_routes": norm_top_routes,
    }

    eb_stats = get_event_bus_stats()
    event_bus_info = {
        **eb_stats,
        "total_published": eb_stats.get("persisted_total", 0),
    }
    recent_events = []
    for ev in list_domain_events(limit=20):
        item = dict(ev)
        item["payload"] = parse_json_safe(item.get("payload") or item.get("payload_json"), {})
        recent_events.append(item)

    sched_status = get_scheduler_status()
    agent_summary = get_agent_architecture_summary()
    recent_logs = get_recent_logs(limit=30)
    log_stats = get_logging_stats()

    ecosystem_summary: dict[str, Any] = {}
    try:
        from packages.ecosystem_connectors.facade import get_ecosystem_summary  # type: ignore[import-not-found]

        ecosystem_summary = get_ecosystem_summary()
    except Exception:
        ecosystem_summary = {}

    schema_label = f"v3.{mig_status['current_version']}"
    db_info = {
        "engine": "SQLite WAL",
        "journal_mode": journal_mode,
        "db_path": str(DB_PATH),
        "db_size_bytes": DB_PATH.stat().st_size if DB_PATH.is_file() else 0,
        "schema_version": schema_label,
        "migration_version": mig_status["current_version"],
        "up_to_date": mig_status["up_to_date"],
        "table_count": len(table_counts),
        "tables": table_counts,
        "total_rows": sum(table_counts.values()),
    }

    layers = [
        {
            "name": "SQLite WAL + Versioned Migrations",
            "status": "ok" if mig_status["up_to_date"] else "degraded",
            "detail": f"{len(table_counts)} 张归一化表 · Schema {schema_label} ({journal_mode})",
        },
        {
            "name": "ObservabilityMiddleware + EventBus SSE",
            "status": "ok",
            "detail": f"X-Request-ID / X-Process-Time-Ms · {eb_stats.get('persisted_total', 0)} 条领域事件",
        },
        {
            "name": "Dual-Mode Agent & Skill Runtime",
            "status": "ok",
            "detail": f"{agent_summary.get('total_tools', 38)} Tools · {agent_summary.get('total_skills', 9)} Skills · {agent_summary.get('active_agent_engine', 'smart_intent_planner')}",
        },
        {
            "name": "Autopilot 5-Stage DAG & Visual Charts",
            "status": "ok",
            "detail": "STORM深研 → 公众号图文&数据图 → 3:4组图 → 视频/双人播客 → 剪映&五端包",
        },
        {
            "name": "JianYing Pro NLE, Podcast & yt-dlp Harvester",
            "status": "ok",
            "detail": "微秒4轨剪映草稿 .zip · 阿泽×知夏播客 · 1,755+ 站点无水印采集",
        },
        {
            "name": "Cron Scheduler & Title A/B CTR Scorer",
            "status": "ok",
            "detail": f"启用规则 {sched_status.get('enabled_rules', 0)}/{sched_status.get('total_rules', 0)} · 五维点击率预测",
        },
    ]

    return {
        "ok": True,
        "version": "3.0.0",
        "health": health,
        "migrations": mig_status,
        "database": db_info,
        "api_metrics": api_metrics,
        "metrics": api_metrics,
        "event_bus": event_bus_info,
        "total_events": eb_stats.get("persisted_total", 0),
        "recent_events": recent_events,
        "scheduler": sched_status,
        "agent_runtime": agent_summary,
        "ecosystem": ecosystem_summary,
        "logging": {
            "stats": log_stats,
            "recent_logs": recent_logs,
        },
        "recent_logs": recent_logs,
        "layers": layers,
        "oss_matrix": OSS_RESEARCH_MATRIX,
        "oss_count": len(OSS_RESEARCH_MATRIX),
    }


def _read_json_file(path: Path) -> dict[str, Any]:
    try:
        if path.is_file():
            data = json.loads(path.read_text(encoding="utf-8"))
            return data if isinstance(data, dict) else {}
    except Exception:
        pass
    return {}


@router.get("/desktop-info")
async def get_desktop_info() -> dict[str, Any]:
    """Return Web + Electron Monorepo workspace topology, Electron version, build targets, JianYing OS draft paths, and unpacked bundle status."""
    root_pkg = _read_json_file(BASE_DIR / "package.json")
    desktop_pkg = _read_json_file(BASE_DIR / "apps" / "desktop" / "package.json")
    installed_electron_pkg = _read_json_file(BASE_DIR / "node_modules" / "electron" / "package.json")

    dev_deps = desktop_pkg.get("devDependencies") if isinstance(desktop_pkg.get("devDependencies"), dict) else {}
    electron_ver = str(
        installed_electron_pkg.get("version")
        or str(dev_deps.get("electron") or "33.4.11").lstrip("^~")
    )
    builder_ver = str(dev_deps.get("electron-builder") or "25.1.8").lstrip("^~")

    builder_yml_path = BASE_DIR / "apps" / "desktop" / "electron-builder.yml"
    builder_yml_exists = builder_yml_path.is_file()

    unpacked_candidates = [
        BASE_DIR / "release" / "linux-unpacked" / "omnimedia-studio",
        BASE_DIR / "release" / "mac" / "OmniMedia Studio.app",
        BASE_DIR / "release" / "mac-arm64" / "OmniMedia Studio.app",
        BASE_DIR / "release" / "win-unpacked" / "OmniMedia Studio.exe",
    ]
    found_unpacked = next((p for p in unpacked_candidates if p.exists()), None)

    home = Path.home()
    sys_name = platform.system().lower()
    custom_jy = os.getenv("OMNIMEDIA_JIANYING_DRAFT_DIR", "").strip()
    if custom_jy:
        default_jy_dir = custom_jy
    elif sys_name == "darwin":
        default_jy_dir = str(home / "Movies" / "JianyingPro" / "User Data" / "Projects" / "com.lveditor.draft")
    elif sys_name == "windows":
        local_app = os.getenv("LOCALAPPDATA") or str(home / "AppData" / "Local")
        default_jy_dir = f"{local_app}\\JianyingPro\\User Data\\Projects\\com.lveditor.draft"
    else:
        default_jy_dir = str(home / "JianyingPro" / "Drafts")

    jianying_os_paths = {
        "macos": "~/Movies/JianyingPro/User Data/Projects/com.lveditor.draft",
        "macos_mas": "~/Library/Containers/com.lemon.lvpro/Data/Movies/JianyingPro/User Data/Projects/com.lveditor.draft",
        "windows": "%LOCALAPPDATA%\\JianyingPro\\User Data\\Projects\\com.lveditor.draft",
        "linux": "~/JianyingPro/Drafts",
    }

    bridge_sdk_candidates = [
        BASE_DIR / "packages" / "desktop-bridge" / "dist" / "browser-sdk.js",
        BASE_DIR / "packages" / "desktop-bridge" / "browser-sdk.js",
    ]
    bridge_sdk_path = next((p for p in bridge_sdk_candidates if p.is_file()), bridge_sdk_candidates[0])
    web_pkg = _read_json_file(BASE_DIR / "apps" / "web" / "package.json")
    web_dist_built = (BASE_DIR / "apps" / "web" / "dist" / "index.html").is_file()
    desktop_dist_built = (BASE_DIR / "apps" / "desktop" / "dist" / "main.js").is_file()
    bridge_types_built = (BASE_DIR / "packages" / "desktop-bridge" / "dist" / "index.d.ts").is_file()

    return {
        "ok": True,
        "app_id": "com.omnimedia.studio",
        "product_name": "OmniMedia Studio",
        "product_cn_name": "声浪工坊",
        "version": str(root_pkg.get("version") or desktop_pkg.get("version") or "3.0.0"),
        "electron_version": electron_ver,
        "electron_builder_version": builder_ver,
        "electron_builder_yml_present": builder_yml_exists,
        "frontend_stack": "TypeScript 5 + React 18 + Vite 6 + Radix UI Themes",
        "desktop_stack": f"TypeScript 5 + Electron {electron_ver} + FastAPI Sidecar",
        "stack": {
            "language": "TypeScript + Python",
            "web": "React 18 + TypeScript 5 + Vite 6 + Radix UI Themes",
            "desktop": f"Electron {electron_ver} + TypeScript 5",
            "bridge": "@omnimedia/desktop-bridge (TypeScript UMD + CommonJS)",
            "api": "FastAPI + SQLite WAL",
        },
        "monorepo": {
            "name": str(root_pkg.get("name") or "omnimedia-studio-monorepo"),
            "version": str(root_pkg.get("version") or "3.0.0"),
            "workspaces": root_pkg.get("workspaces") or ["apps/web", "apps/desktop", "packages/desktop-bridge"],
            "python_packages_count": len([p for p in (BASE_DIR / "packages").iterdir() if p.is_dir() and (p / "__init__.py").is_file()]),
            "apps": ["apps/web", "apps/api", "apps/desktop"],
            "web_package": str(web_pkg.get("name") or "@omnimedia/web"),
            "frontend_stack": "TypeScript + React + Vite",
        },
        "targets": [
            "macOS (.dmg / .zip)",
            "Windows (.exe NSIS)",
            "Linux (.AppImage / .deb)",
        ],
        "build_targets": ["mac: dmg, zip", "win: nsis", "linux: AppImage, deb"],
        "targets_by_os": {
            "mac": ["dmg", "zip"],
            "win": ["nsis"],
            "linux": ["AppImage", "deb"],
        },
        "jianying_draft_dir": default_jy_dir,
        "jianying_default_path": default_jy_dir,
        "jianying_os_paths": jianying_os_paths,
        "bridge_sdk_url": "/bridge/browser-sdk.js",
        "bridge_sdk_exists": bridge_sdk_path.is_file(),
        "web_dist_built": web_dist_built,
        "desktop_dist_built": desktop_dist_built,
        "bridge_types_built": bridge_types_built,
        "unpacked_bundle_exists": found_unpacked is not None,
        "unpacked_bundle_path": str(found_unpacked) if found_unpacked else "",
        "desktop_packaged": found_unpacked is not None,
        "electron_ready": True,
    }


@router.get("/events")
async def get_domain_events(
    limit: int = 30,
    event_type: str = "",
    entity_id: str = "",
    since_id: int = 0,
) -> dict[str, Any]:
    raw_events = list_domain_events(
        limit=limit,
        event_type=event_type,
        entity_id=entity_id,
        since_id=since_id,
    )
    events = []
    for ev in raw_events:
        d = dict(ev)
        d["payload"] = parse_json_safe(d.get("payload") or d.get("payload_json"), {})
        events.append(d)
    return {"ok": True, "events": events, "items": events, "count": len(events)}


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


async def _safe_task_sse_generator(task_id: int) -> AsyncIterator[str]:
    """Stream real-time task SSE events while closing cleanly if probing an unallocated task ID."""
    existing = get_task(task_id)
    if existing is None:
        yield format_sse(
            {
                "task_id": task_id,
                "status": "idle",
                "progress": 0,
                "step": "SSE 通道已连接",
            },
            event="snapshot",
        )
        await asyncio.sleep(0.15)
        if get_task(task_id) is None:
            yield format_sse(
                {
                    "task_id": task_id,
                    "status": "completed",
                    "progress": 100,
                    "step": "无活动异步任务",
                },
                event="complete",
            )
            return

    async for frame in stream_task_events(task_id):
        yield frame


@router.get("/tasks/{task_id}/stream")
async def stream_task_progress(task_id: int) -> StreamingResponse:
    return StreamingResponse(
        _safe_task_sse_generator(task_id),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/settings")
async def read_settings() -> dict[str, Any]:
    cfg = get_all_settings(mask_secrets=True)
    return {"settings": cfg, **cfg}


@router.put("/settings")
async def save_settings(payload: SettingsUpdate) -> dict[str, Any]:
    raw = (
        payload.settings
        if isinstance(payload.settings, dict)
        else payload.model_dump(exclude={"settings"}, exclude_none=True)
    )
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
    positioning = cfg.get("persona_positioning") or DEFAULT_PERSONA["positioning"]
    exp_bank = cfg.get("persona_experience_bank") or DEFAULT_PERSONA["experience_bank"]
    sig_cta = cfg.get("persona_signature_cta") or DEFAULT_PERSONA["signature_cta"]
    notes_list = [ln.lstrip("-• ").strip() for ln in str(exp_bank).splitlines() if ln.strip()]
    persona = {
        "name": cfg.get("persona_name") or DEFAULT_PERSONA["name"],
        "handle": cfg.get("persona_handle") or DEFAULT_PERSONA["handle"],
        "positioning": positioning,
        "audience": cfg.get("persona_audience") or positioning,
        "tone": cfg.get("persona_tone") or DEFAULT_PERSONA["tone"],
        "experience_bank": exp_bank,
        "experience_notes": notes_list,
        "signature_cta": sig_cta,
        "signature_view": cfg.get("persona_signature_view") or sig_cta,
        "forbidden_topics": cfg.get("persona_forbidden_topics") or DEFAULT_PERSONA["forbidden_topics"],
    }
    return {"persona": persona, **persona}


@router.put("/persona")
async def save_persona(payload: PersonaUpdate) -> dict[str, Any]:
    data = payload.model_dump(exclude_none=True)
    if "name" in data:
        set_setting("persona_name", str(data["name"]))
    if "handle" in data:
        set_setting("persona_handle", str(data["handle"]))
    if "tone" in data:
        set_setting("persona_tone", str(data["tone"]))
    if "positioning" in data:
        set_setting("persona_positioning", str(data["positioning"]))
    if "audience" in data:
        set_setting("persona_audience", str(data["audience"]))
        if "positioning" not in data:
            set_setting("persona_positioning", str(data["audience"]))

    sig = data.get("signature_cta") or data.get("signature_view") or data.get("signature")
    if sig is not None:
        set_setting("persona_signature_cta", str(sig))
        set_setting("persona_signature_view", str(sig))

    notes_raw = data.get("experience_bank")
    if notes_raw is None:
        notes_raw = data.get("experience_notes") if "experience_notes" in data else data.get("experiences")
    if notes_raw is not None:
        if isinstance(notes_raw, list):
            joined = "\n".join(f"- {str(x).lstrip('- ').strip()}" for x in notes_raw if str(x).strip())
            set_setting("persona_experience_bank", joined)
        else:
            set_setting("persona_experience_bank", str(notes_raw))

    if "forbidden_topics" in data:
        set_setting("persona_forbidden_topics", str(data["forbidden_topics"]))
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
