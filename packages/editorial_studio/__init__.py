"""Editorial Studio package — HKR evaluation, agent-cast writing, WeChat MP HTML rendering, card slicing & multi-platform rewriting."""

from packages.editorial_studio.facade import (
    slice_social_cards,
    evaluate_article_hkr,
    generate_article_with_cast,
    list_wechat_themes,
    render_wechat_article,
    rewrite_for_platforms,
)

__all__ = [
    "evaluate_article_hkr",
    "generate_article_with_cast",
    "list_wechat_themes",
    "render_wechat_article",
    "rewrite_for_platforms",
    "slice_social_cards",
]
