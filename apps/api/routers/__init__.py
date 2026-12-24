"""Modular FastAPI routers aligned 1:1 with apps/web/js/api.js."""

from . import aihot, crawlers, editorial, extractor, publishers, replicator, system, video_studio

__all__ = [
    "aihot",
    "crawlers",
    "editorial",
    "extractor",
    "publishers",
    "replicator",
    "system",
    "video_studio",
]
