"""Viral Replicator package — ASR, shot/article disassembly, dossier building, borrowing-skeleton cloning & originality audit."""

from packages.viral_replicator.facade import (
    audit_originality,
    build_topic_dossier,
    clone_article_from_disassembly,
    clone_video_from_disassembly,
    disassemble_article,
    disassemble_video,
    get_disassembly,
    get_dossier,
    list_disassemblies,
    list_dossiers,
    transcribe_media,
)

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
