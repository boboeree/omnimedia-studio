"""Clean facade exporting Video Engine capabilities for FastAPI routers and publisher_hub."""

from __future__ import annotations

from .audio_mixer import generate_bgm_wav, generate_whoosh_sfx, list_bgm_styles, mix_voice_bgm_sfx
from .composer import (
    compose_video_project,
    create_video_project,
    get_video_project,
    list_video_projects,
)
from .cover_studio import COVER_DIMENSIONS, generate_cover, generate_cover_suite
from .motion_effects import (
    list_aspect_presets,
    render_chapter_bar_overlay,
    resolve_dimensions,
    transcode_aspect_variant,
)
from .providers.tts_providers import (
    get_voice_catalog as list_voices,
    synthesize_scenes,
    synthesize_text_to_audio,
)
from .providers.visual_providers import (
    download_stock_video,
    generate_ai_image,
    generate_scene_card,
    lookup_local_broll,
    search_stock_videos,
    search_wikimedia_images,
)
from .subtitle_renderer import list_subtitle_styles, render_subtitle_overlay
from .subtitle_splitter import build_subtitle_cues, generate_subtitle_files, split_chinese_clause

__all__ = [
    "COVER_DIMENSIONS",
    "build_subtitle_cues",
    "compose_video_project",
    "create_video_project",
    "download_stock_video",
    "generate_ai_image",
    "generate_bgm_wav",
    "generate_cover",
    "generate_cover_suite",
    "generate_scene_card",
    "generate_subtitle_files",
    "generate_whoosh_sfx",
    "get_video_project",
    "list_aspect_presets",
    "list_bgm_styles",
    "list_subtitle_styles",
    "list_video_projects",
    "list_voices",
    "lookup_local_broll",
    "mix_voice_bgm_sfx",
    "render_chapter_bar_overlay",
    "render_subtitle_overlay",
    "resolve_dimensions",
    "search_stock_videos",
    "search_wikimedia_images",
    "split_chinese_clause",
    "synthesize_scenes",
    "synthesize_text_to_audio",
    "transcode_aspect_variant",
]
