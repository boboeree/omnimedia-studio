"""Clean facade exports for FastAPI routers calling packages.viral_replicator."""

from __future__ import annotations

from packages.viral_replicator.article_cloner import clone_article_from_disassembly
from packages.viral_replicator.article_disassembler import disassemble_article
from packages.viral_replicator.asr_engine import transcribe_media
from packages.viral_replicator.dossier_builder import (
    build_topic_dossier,
    get_dossier,
    list_dossiers,
)
from packages.viral_replicator.omni_cloner import (
    ANTI_HOMOGENIZATION_ANGLES,
    OMNI_BENCHMARK_PRESETS,
    STYLE_PERSONAS,
    XHS_PALETTES,
    analyze_omni_source,
    detect_source_platform,
    ensure_omni_clones_table,
    ensure_omni_showcase_seeds,
    get_omni_clone,
    get_omni_presets,
    handoff_omni_clone,
    list_omni_clones,
    render_xhs_card_png,
    render_xhs_card_suite,
    rerender_xhs_cards,
    run_omni_clone,
    sanitize_human_chinese,
)
from packages.viral_replicator.originality_auditor import audit_originality
from packages.viral_replicator.shot_disassembler import (
    disassemble_video,
    get_disassembly,
    list_disassemblies,
)
from packages.viral_replicator.video_cloner import clone_video_from_disassembly

__all__ = [
    "ANTI_HOMOGENIZATION_ANGLES",
    "OMNI_BENCHMARK_PRESETS",
    "STYLE_PERSONAS",
    "XHS_PALETTES",
    "analyze_omni_source",
    "audit_originality",
    "build_topic_dossier",
    "clone_article_from_disassembly",
    "clone_video_from_disassembly",
    "detect_source_platform",
    "disassemble_article",
    "disassemble_video",
    "ensure_omni_clones_table",
    "ensure_omni_showcase_seeds",
    "get_disassembly",
    "get_dossier",
    "get_omni_clone",
    "get_omni_presets",
    "handoff_omni_clone",
    "list_disassemblies",
    "list_dossiers",
    "list_omni_clones",
    "render_xhs_card_png",
    "render_xhs_card_suite",
    "rerender_xhs_cards",
    "run_omni_clone",
    "sanitize_human_chinese",
    "transcribe_media",
]
