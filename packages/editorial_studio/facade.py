"""Clean facade exports for FastAPI routers calling packages.editorial_studio."""

from __future__ import annotations

from packages.editorial_studio.agent_cast_writer import generate_article_with_cast
from packages.editorial_studio.hkr_evaluator import evaluate_article_hkr
from packages.editorial_studio.multi_platform_rewriter import rewrite_for_platforms
from packages.editorial_studio.social_card_slicer import slice_social_cards
from packages.editorial_studio.wechat_renderer import render_wechat_article
from packages.editorial_studio.wechat_themes import get_theme, list_wechat_themes

__all__ = [
    "evaluate_article_hkr",
    "generate_article_with_cast",
    "get_theme",
    "list_wechat_themes",
    "render_wechat_article",
    "rewrite_for_platforms",
    "slice_social_cards",
]
