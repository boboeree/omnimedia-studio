"""OmniMedia Studio v3 · 声浪工坊 — Unified Web + Electron FastAPI Application Entrypoint."""

from __future__ import annotations

from contextlib import asynccontextmanager
import os
from pathlib import Path
from typing import Any, AsyncIterator

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles

from apps.api.middleware.observability import install_observability_middleware
from apps.api.routers import (
    agent,
    aihot,
    autopilot,
    connectors,
    crawlers,
    editorial,
    extractor,
    harness,
    harvester,
    media_v3,
    nle,
    ontology,
    publishers,
    replicator,
    scheduler,
    subscriptions,
    system,
    trinity,
    video_studio,
)
from packages.autopilot_engine.facade import start_autopilot_sync
from packages.core.config import BASE_DIR, STORAGE_DIR, WEB_DIR
from packages.core.database import init_db
from packages.core.logging_config import configure_logging, get_logger
from packages.scheduler_hub.facade import (
    register_pipeline_handler,
    start_scheduler,
    stop_scheduler,
)
from packages.subscription_hub.facade import sync_all_subscriptions

logger = get_logger("api.main")


REPO_ROOT = BASE_DIR


def _resolve_web_dir() -> Path:
    """Resolve frontend web directory: check OMNIMEDIA_WEB_DIR first, then prefer apps/web/dist over apps/web."""
    env_dir = os.environ.get("OMNIMEDIA_WEB_DIR", "").strip()
    if env_dir:
        candidate = Path(env_dir).resolve()
        if (candidate / "dist" / "index.html").is_file() and not (candidate / "assets").is_dir():
            return candidate / "dist"
        if candidate.is_dir():
            return candidate
    dist_dir = REPO_ROOT / "apps" / "web" / "dist"
    if (dist_dir / "index.html").exists():
        return dist_dir
    if (WEB_DIR / "dist" / "index.html").exists():
        return WEB_DIR / "dist"
    return REPO_ROOT / "apps" / "web"


def _resolve_bridge_sdk_path() -> Path | None:
    """Locate compiled packages/desktop-bridge/dist/browser-sdk.js (with legacy fallback) across dev and packaged layouts."""
    active_web = _resolve_web_dir()
    candidates = [
        REPO_ROOT / "packages" / "desktop-bridge" / "dist" / "browser-sdk.js",
        REPO_ROOT / "packages" / "desktop-bridge" / "browser-sdk.js",
        active_web.parent / "backend" / "packages" / "desktop-bridge" / "dist" / "browser-sdk.js",
        active_web.parent / "backend" / "packages" / "desktop-bridge" / "browser-sdk.js",
        active_web.parent / "packages" / "desktop-bridge" / "dist" / "browser-sdk.js",
        active_web.parent / "packages" / "desktop-bridge" / "browser-sdk.js",
    ]
    for p in candidates:
        if p.is_file():
            return p
    return None


def _register_cron_pipeline_handlers() -> None:
    """Bind Autopilot DAG presets and Subscription sync into scheduler_hub Cron dispatcher."""

    def _make_autopilot_handler(preset_key: str):
        def _handler(rule: dict[str, Any]) -> dict[str, Any]:
            cfg = rule.get("config") if isinstance(rule.get("config"), dict) else {}
            return start_autopilot_sync(
                preset_id=preset_key,
                query_or_url=str(cfg.get("topic") or cfg.get("query_or_url") or ""),
                export_jianying=bool(cfg.get("export_jianying", True)),
                create_calendar=bool(cfg.get("create_calendar", True)),
            )

        return _handler

    for preset in (
        "daily_aihot_brief",
        "daily_aihot_brief_pack",
        "hot_trend_full_pack",
        "url_viral_clone_pack",
        "dual_host_podcast_pack",
    ):
        register_pipeline_handler(preset, _make_autopilot_handler(preset))

    register_pipeline_handler(
        "sync_subscriptions",
        lambda _rule: sync_all_subscriptions(enabled_only=True),
    )


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    """Initialize trace logging, SQLite WAL migrations, Cron pipeline handlers, and background scheduler."""
    configure_logging()
    init_db()
    _register_cron_pipeline_handlers()
    await start_scheduler()
    logger.info("OmniMedia Studio v3 API started (web_dir=%s, storage_dir=%s)", _resolve_web_dir(), STORAGE_DIR)
    try:
        yield
    finally:
        await stop_scheduler()
        logger.info("OmniMedia Studio v3 API shut down cleanly")


app = FastAPI(
    title="OmniMedia Studio 声浪工坊 v3 API",
    version="3.0.0",
    description=(
        "Industrial AI-powered Chinese omnimedia workbench: First-Principles Trinity (WeChat + Douyin 9:16 + Bilibili 16:9 Long Video), "
        "OmniSuperAgent (6 Specialist Sub-Agents + 40 Tools + SKILL.md), 16 Flagship Giant Connectors, Autopilot 5-Stage DAG, "
        "Dual-Host Podcast [阿泽×知夏], JianYing Pro Drafts, yt-dlp Harvester, Content Calendar & 5-Platform Publishing."
    ),
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Request-ID", "X-Process-Time-Ms"],
)

# Outermost pure-ASGI observability middleware (zero SSE buffering, X-Request-ID, X-Process-Time-Ms, latency metrics)
install_observability_middleware(app)

# Register all 19 modular v2 + v3 + v4.2 API routers (including Domain Ontology & Universal Agent Harness)
app.include_router(system.router)
app.include_router(trinity.router)
app.include_router(nle.router)
app.include_router(agent.router)
app.include_router(ontology.router)
app.include_router(harness.router)
app.include_router(connectors.router)
app.include_router(autopilot.router)
app.include_router(scheduler.router)
app.include_router(subscriptions.router)
app.include_router(media_v3.router)
app.include_router(harvester.router)
app.include_router(aihot.router)
app.include_router(crawlers.router)
app.include_router(replicator.router)
app.include_router(extractor.router)
app.include_router(editorial.router)
app.include_router(video_studio.router)
app.include_router(publishers.router)

# Static & HTTP 206 Byte-Range mounts for Web/Electron frontend and all storage media subdirectories
_ACTIVE_WEB_DIR = _resolve_web_dir()
for _subdir in (
    "assets",
    "broll",
    "cards",
    "charts",
    "cookies",
    "covers",
    "exports",
    "jianying",
    "keyframes",
    "podcasts",
    "renders",
):
    (STORAGE_DIR / _subdir).mkdir(parents=True, exist_ok=True)

app.mount("/static", StaticFiles(directory=str(_ACTIVE_WEB_DIR)), name="static")
app.mount("/media", StaticFiles(directory=str(STORAGE_DIR)), name="media")
app.mount("/storage", StaticFiles(directory=str(STORAGE_DIR)), name="storage")


@app.get("/bridge/browser-sdk.js", include_in_schema=False)
async def serve_isomorphic_bridge_sdk() -> Response:
    """Serve packages/desktop-bridge/browser-sdk.js exposing window.OmniRuntime in Web & Electron."""
    sdk_path = _resolve_bridge_sdk_path()
    if sdk_path is not None:
        return FileResponse(str(sdk_path), media_type="application/javascript")
    fallback_js = (
        "window.OmniRuntime = window.OmniRuntime || {"
        "isElectron:()=>Boolean(window.electronAPI&&window.electronAPI.isElectron),"
        "getMode:()=>'web',getBadge:()=>'🌐 Web 工作台',getInfo:async()=>({mode:'web'}),"
        "installJianyingDraft:async()=>({fallback:true}),revealFile:async()=>({fallback:true}),"
        "openCreatorLogin:async()=>({fallback:true}),readClipboardUrl:async()=>'',notify:()=>{}"
        "};\n"
    )
    return Response(content=fallback_js, media_type="application/javascript")


@app.get("/assets/{asset_path:path}", include_in_schema=False)
async def serve_vite_assets(asset_path: str) -> FileResponse:
    """Serve Vite compiled JS/CSS/font bundles from apps/web/dist/assets."""
    assets_root = (_resolve_web_dir() / "assets").resolve()
    candidate = (assets_root / asset_path).resolve()
    if not str(candidate).startswith(str(assets_root) + os.sep) or not candidate.is_file():
        raise HTTPException(status_code=404, detail="Static asset not found")
    return FileResponse(str(candidate))


@app.get("/", include_in_schema=False)
async def serve_spa_index() -> FileResponse:
    """Serve the OmniMedia Studio v3 single-page workbench."""
    web_dir = _resolve_web_dir()
    return FileResponse(str(web_dir / "index.html"), media_type="text/html; charset=utf-8")
