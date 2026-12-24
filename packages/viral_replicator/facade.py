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
from packages.viral_replicator.originality_auditor import audit_originality
from packages.viral_replicator.shot_disassembler import (
    disassemble_video,
    get_disassembly,
    list_disassemblies,
)
from packages.viral_replicator.video_cloner import clone_video_from_disassembly

__all__ = [
    "audit_originality",
    "build_topic_dossier",
    "clone_article_from_disassembly",
    "clone_video_from_disassembly",
    "disassemble_article",
    "disassemble_video",
    "get_disassembly",
    "get_dossier",
    "list_disassemblies",
    "list_dossiers",
    "transcribe_media",
]
