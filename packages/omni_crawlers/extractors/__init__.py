"""Watermark-free video/atlas extractors and FFmpeg pixel-level dewatermarking."""
from __future__ import annotations

from packages.omni_crawlers.extractors.bilibili_extractor import extract_bilibili_video
from packages.omni_crawlers.extractors.dewatermark_pro import (
    clamp_delogo_regions,
    detect_crop_box,
    dewatermark_media_asset,
    save_media_asset,
)
from packages.omni_crawlers.extractors.douyin_extractor import (
    extract_douyin_media,
    normalize_douyin_play_url,
)
from packages.omni_crawlers.extractors.share_parser import parse_share_text
from packages.omni_crawlers.extractors.universal_ytdlp import extract_with_ytdlp
from packages.omni_crawlers.extractors.xhs_extractor import extract_xhs_media

__all__ = [
    "clamp_delogo_regions",
    "detect_crop_box",
    "dewatermark_media_asset",
    "extract_bilibili_video",
    "extract_douyin_media",
    "extract_with_ytdlp",
    "extract_xhs_media",
    "normalize_douyin_play_url",
    "parse_share_text",
    "save_media_asset",
]
