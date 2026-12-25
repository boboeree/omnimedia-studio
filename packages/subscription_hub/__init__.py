"""Creator Subscription Hub & Clean Reader Extraction Engine for OmniMedia Studio v3."""

from __future__ import annotations

from .facade import (
    add_subscription,
    delete_subscription,
    ensure_subscriptions_table,
    extract_clean_reader_view,
    extract_clean_reader_view_async,
    get_subscription,
    list_subscription_templates,
    list_subscriptions,
    parse_html_to_reader_view,
    resolve_subscription_spec,
    sync_all_subscriptions,
    sync_all_subscriptions_async,
    sync_subscription,
    sync_subscription_async,
    toggle_subscription,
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
