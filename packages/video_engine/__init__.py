"""OmniMedia Studio v2 — Multi-track Video Engine package."""

from .facade import (
    compose_video_project,
    create_video_project,
    generate_cover,
    generate_cover_suite,
    generate_scene_card,
    generate_subtitle_files,
    get_video_project,
    list_aspect_presets,
    list_bgm_styles,
    list_subtitle_styles,
    list_video_projects,
    list_voices,
    synthesize_text_to_audio,
    transcode_aspect_variant,
)

__all__ = [
    "compose_video_project",
    "create_video_project",
    "generate_cover",
    "generate_cover_suite",
    "generate_scene_card",
    "generate_subtitle_files",
    "get_video_project",
    "list_aspect_presets",
    "list_bgm_styles",
    "list_subtitle_styles",
    "list_video_projects",
    "list_voices",
    "synthesize_text_to_audio",
    "transcode_aspect_variant",
]
