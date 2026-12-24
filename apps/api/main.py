"""OmniMedia Studio v2 · 声浪工坊 — FastAPI Application Entrypoint."""

from __future__ import annotations

from contextlib import asynccontextmanager
from typing import AsyncIterator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from apps.api.routers import (
    aihot,
    crawlers,
    editorial,
    extractor,
    publishers,
    replicator,
    system,
    video_studio,
)
from packages.core.config import STORAGE_DIR, WEB_DIR
from packages.core.database import init_db


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    """Initialize SQLite WAL schema and default seed records on startup."""
    init_db()
    yield


app = FastAPI(
    title="OmniMedia Studio 声浪工坊 API",
    version="2.0.0",
    description="Industrial AI-powered Chinese omnimedia intelligence, viral replication, editorial, NLE video, and 5-platform publishing workbench.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register all 8 modular API routers aligned 1:1 to apps/web/js/api.js
app.include_router(system.router)
app.include_router(aihot.router)
app.include_router(crawlers.router)
app.include_router(replicator.router)
app.include_router(extractor.router)
app.include_router(editorial.router)
app.include_router(video_studio.router)
app.include_router(publishers.router)

# Static mounts for pure Vanilla ES6 frontend and generated media assets
app.mount("/static", StaticFiles(directory=str(WEB_DIR)), name="static")
app.mount("/media", StaticFiles(directory=str(STORAGE_DIR)), name="media")


@app.get("/", include_in_schema=False)
async def serve_spa_index() -> FileResponse:
    """Serve the OmniMedia Studio v2 single-page workbench."""
    return FileResponse(str(WEB_DIR / "index.html"), media_type="text/html; charset=utf-8")
