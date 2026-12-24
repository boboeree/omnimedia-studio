"""OmniMedia Studio v2 — AIHOT-inspired AI Intelligence Engine.

Provides multi-source ingestion, full-text Markdown extraction, prefiltering,
dual-score editorial evaluation, anti-hallucination understanding, Chinese
translation, SelectBench calibration, BM25/cosine event clustering, 48h decay
heat ranking, daily/weekly/monthly periodical compilation, model leaderboard
parsing, and RSS / llms.txt syndication.
"""
from __future__ import annotations

from packages.aihot_engine.facade import (
    build_leaderboard,
    compile_periodical,
    get_cluster_detail,
    get_digest_xml,
    get_item_detail,
    get_llms_txt,
    get_prompt,
    get_selected_rss,
    list_clusters,
    list_items,
    list_periodicals,
    list_prompts,
    list_selectbench_runs,
    list_sources,
    recluster_events,
    refresh_heats,
    run_full_pipeline,
    run_ingest,
    run_selectbench,
    save_prompt,
    update_item_manual,
)

__all__ = [
    "build_leaderboard",
    "compile_periodical",
    "get_cluster_detail",
    "get_digest_xml",
    "get_item_detail",
    "get_llms_txt",
    "get_prompt",
    "get_selected_rss",
    "list_clusters",
    "list_items",
    "list_periodicals",
    "list_prompts",
    "list_selectbench_runs",
    "list_sources",
    "recluster_events",
    "refresh_heats",
    "run_full_pipeline",
    "run_ingest",
    "run_selectbench",
    "save_prompt",
    "update_item_manual",
]
