"""Multi-source ingestion connectors and full-text Markdown fetcher."""
from __future__ import annotations

from packages.aihot_engine.ingest.connectors import (
    SUPPORTED_CONNECTORS,
    fetch_source_entries,
    ingest_all_sources,
    ingest_source,
    ingest_webhook_payload,
    normalize_url,
)
from packages.aihot_engine.ingest.fulltext import fetch_fulltext_markdown

__all__ = [
    "SUPPORTED_CONNECTORS",
    "fetch_fulltext_markdown",
    "fetch_source_entries",
    "ingest_all_sources",
    "ingest_source",
    "ingest_webhook_payload",
    "normalize_url",
]
