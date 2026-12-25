"""High-level facade for ``packages.subscription_hub`` consumed by FastAPI routers."""

from __future__ import annotations

from typing import Any

from .reader_extractor import (
    extract_clean_reader_view as _extract_clean_reader_view,
    extract_clean_reader_view_async,
    parse_html_to_reader_view,
)
from .sync_service import (
    add_subscription as _add_subscription,
    delete_subscription,
    ensure_subscriptions_table,
    get_subscription,
    list_subscriptions,
    sync_all_subscriptions as _sync_all_subscriptions,
    sync_all_subscriptions_async,
    sync_subscription as _sync_subscription,
    sync_subscription_async,
    toggle_subscription,
)
from .templates import get_subscription_templates, resolve_subscription_spec


def list_subscription_templates() -> list[dict[str, Any]]:
    """Return all 7 creator subscription templates (Bilibili, GitHub, arXiv, HN, Tech Media, WeChat, Custom RSS)."""
    return get_subscription_templates()


def add_subscription(
    name: str | dict[str, Any] = "",
    sub_type: str = "custom_rss",
    target_id_or_url: str = "",
    category: str = "科技",
    check_interval_min: int = 60,
    enabled: bool | int = 1,
    auto_sync: bool = False,
) -> dict[str, Any]:
    """Create a creator subscription from explicit arguments or a payload dictionary."""
    if isinstance(name, dict):
        payload = name
        return _add_subscription(
            name=str(payload.get("name") or ""),
            sub_type=str(payload.get("sub_type") or "custom_rss"),
            target_id_or_url=str(
                payload.get("target_id_or_url") or payload.get("target") or payload.get("url") or ""
            ),
            category=str(payload.get("category") or "科技"),
            check_interval_min=int(payload.get("check_interval_min") or 60),
            enabled=payload.get("enabled", 1),
            auto_sync=bool(payload.get("auto_sync", False)),
        )
    return _add_subscription(
        name=name,
        sub_type=sub_type,
        target_id_or_url=target_id_or_url,
        category=category,
        check_interval_min=check_interval_min,
        enabled=enabled,
        auto_sync=auto_sync,
    )


def sync_subscription(
    sub_id: int,
    limit: int = 12,
    save_to_scraped: bool = False,
    build_dossier: bool = False,
    timeout_sec: float = 12.0,
) -> dict[str, Any]:
    """Sync a single subscription row and optionally save items to scraped_articles / topic_dossiers."""
    return _sync_subscription(
        sub_id,
        limit=limit,
        save_to_scraped=save_to_scraped,
        build_dossier=build_dossier,
        timeout_sec=timeout_sec,
    )


def sync_all_subscriptions(
    enabled_only: bool = True,
    limit_per_sub: int = 10,
    save_to_scraped: bool = False,
    build_dossier: bool = False,
    max_concurrency: int = 6,
    timeout_sec: float = 12.0,
) -> dict[str, Any]:
    """Concurrently sync all enabled creator subscriptions via HTTPX."""
    return _sync_all_subscriptions(
        enabled_only=enabled_only,
        limit_per_sub=limit_per_sub,
        save_to_scraped=save_to_scraped,
        build_dossier=build_dossier,
        max_concurrency=max_concurrency,
        timeout_sec=timeout_sec,
    )


def extract_clean_reader_view(
    url: str,
    raw_html: str | None = None,
    timeout_sec: float = 15.0,
    save_to_scraped: bool = False,
    use_jina_fallback: bool = False,
) -> dict[str, Any]:
    """Extract high-signal clean Markdown, lead, headings, links, images, and reading time from a webpage."""
    return _extract_clean_reader_view(
        url,
        raw_html=raw_html,
        timeout_sec=timeout_sec,
        save_to_scraped=save_to_scraped,
        use_jina_fallback=use_jina_fallback,
    )


__all__ = [
    "add_subscription",
    "delete_subscription",
    "ensure_subscriptions_table",
    "extract_clean_reader_view",
    "extract_clean_reader_view_async",
    "get_subscription",
    "list_subscription_templates",
    "list_subscriptions",
    "parse_html_to_reader_view",
    "resolve_subscription_spec",
    "sync_all_subscriptions",
    "sync_all_subscriptions_async",
    "sync_subscription",
    "sync_subscription_async",
    "toggle_subscription",
]
