"""Public domain facade for `packages.media_harvester` consumed by API routers and studio pipelines."""

from __future__ import annotations

from pathlib import Path
from typing import Any, Callable

from .batch_queue import batch_harvest_urls, batch_harvest_urls_async
from .broll_search import download_broll_item, get_broll_provider_status, search_broll_footage
from .domestic_resolvers import (
    DOMESTIC_SUPPORTED_PLATFORMS,
    download_domestic_media,
    probe_domestic_media,
)
from .shot_slicer import extract_audio_and_subtitles, slice_video_into_shots
from .storage_repo import (
    BROLL_DIR,
    delete_material_item,
    ensure_harvester_tables,
    get_library_stats,
    get_material_item,
    list_harvest_jobs,
    list_material_library,
    tag_material_item,
)
from .url_router import PLATFORM_CATALOG, parse_and_route_url, resolve_short_url
from .ytdlp_engine import (
    QUALITY_PRESETS,
    clamp_delogo_box,
    get_ytdlp_diagnostics,
    harvest_with_ytdlp,
    probe_media_url,
)


def get_harvester_capabilities() -> dict[str, Any]:
    """Return full harvesting engine diagnostics, `yt_dlp` SDK extractor count, B-roll providers, and DB stats."""
    ensure_harvester_tables()
    ytdlp_diag = get_ytdlp_diagnostics()
    broll_providers = get_broll_provider_status()
    stats = get_library_stats()

    return {
        "ok": True,
        **ytdlp_diag,
        "domestic_watermark_free_platforms": list(DOMESTIC_SUPPORTED_PLATFORMS),
        "broll_providers": broll_providers,
        "features": {
            "share_text_normalizer": True,
            "short_url_redirect_resolver": True,
            "native_ytdlp_python_sdk": True,
            "domestic_antibot_fallback": True,
            "safe_clamped_delogo": True,
            "clip_range_trimming": True,
            "ffmpeg_scene_shot_slicer": True,
            "non_blocking_audio_srt_extractor": True,
            "bounded_batch_queue": True,
            "procedural_motion_broll_fallback": True,
        },
        "storage": {
            "broll_dir": str(BROLL_DIR),
            **stats,
        },
    }


def harvest_media_url(
    raw_input: str,
    quality: str = "720p",
    mode: str = "video",
    clip_start_sec: float | None = None,
    clip_end_sec: float | None = None,
    max_seconds: float | int | None = 60,
    extract_subtitles: bool = True,
    extract_audio_mp3: bool = False,
    auto_dewatermark: bool = False,
    cookies_path: str | Path | None = None,
    tags: list[str] | str | None = None,
    progress_cb: Callable[[dict[str, Any]], None] | None = None,
) -> dict[str, Any]:
    """Harvest a video or audio clip from 15+ named platforms & 1,750+ `yt_dlp` extractors into Material Library."""
    if isinstance(raw_input, str) and raw_input.strip().startswith(("procedural://", "archive://item/")):
        return download_broll_item(
            raw_input.strip(),
            tags=tags,
            max_seconds=float(max_seconds or 12),
        )
    return harvest_with_ytdlp(
        raw_input=raw_input,
        quality=quality,
        mode=mode,
        clip_start_sec=clip_start_sec,
        clip_end_sec=clip_end_sec,
        max_seconds=max_seconds,
        extract_subtitles=extract_subtitles,
        extract_audio_mp3=extract_audio_mp3,
        auto_dewatermark=auto_dewatermark,
        cookies_path=cookies_path,
        tags=tags,
        progress_cb=progress_cb,
    )


__all__ = [
    "BROLL_DIR",
    "DOMESTIC_SUPPORTED_PLATFORMS",
    "PLATFORM_CATALOG",
    "QUALITY_PRESETS",
    "batch_harvest_urls",
    "batch_harvest_urls_async",
    "clamp_delogo_box",
    "delete_material_item",
    "download_broll_item",
    "download_domestic_media",
    "ensure_harvester_tables",
    "extract_audio_and_subtitles",
    "get_broll_provider_status",
    "get_harvester_capabilities",
    "get_library_stats",
    "get_material_item",
    "get_ytdlp_diagnostics",
    "harvest_media_url",
    "harvest_with_ytdlp",
    "list_harvest_jobs",
    "list_material_library",
    "parse_and_route_url",
    "probe_domestic_media",
    "probe_media_url",
    "resolve_short_url",
    "search_broll_footage",
    "slice_video_into_shots",
    "tag_material_item",
]
