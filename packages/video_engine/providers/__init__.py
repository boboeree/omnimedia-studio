"""TTS and visual media providers for OmniMedia Studio Video Engine."""

from .tts_providers import (
    DEFAULT_VOICES,
    get_voice_catalog,
    synthesize_scenes,
    synthesize_text_to_audio,
)
from .visual_providers import (
    download_stock_video,
    generate_ai_image,
    generate_scene_card,
    lookup_local_broll,
    search_stock_videos,
    search_wikimedia_images,
)

__all__ = [
    "DEFAULT_VOICES",
    "get_voice_catalog",
    "synthesize_scenes",
    "synthesize_text_to_audio",
    "download_stock_video",
    "generate_ai_image",
    "generate_scene_card",
    "lookup_local_broll",
    "search_stock_videos",
    "search_wikimedia_images",
]
