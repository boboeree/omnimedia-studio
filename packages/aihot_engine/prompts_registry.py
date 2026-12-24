"""Prompt registry backed by markdown templates in ``PROMPTS_DIR``.

Reads ``*.md`` prompt files with SHA-256 content hashing (used for audit trails
in ``ai_items.prompt_hash``), template variable rendering, listing, and safe
hot-saving from the studio editor.
"""
from __future__ import annotations

import hashlib
import re
from pathlib import Path
from typing import Any, Dict, List, Optional

from packages.core.config import PROMPTS_DIR

_SAFE_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$")
_DOUBLE_BRACE_RE = re.compile(r"\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}")
_SINGLE_BRACE_RE = re.compile(r"(?<!\{)\{([A-Za-z_][A-Za-z0-9_]*)\}(?!\})")

# Fallback snippets used only when a prompt markdown file is missing on disk.
_BUILTIN_FALLBACKS: Dict[str, str] = {
    "prefilter": (
        "You are an AI intelligence prefilter. Decide whether the item is strictly "
        "relevant to AI/LLM/agents/ML research/products/chips. Reply JSON: "
        '{"status":"PASS|UNKNOWN|BLOCK","reason":"..."}'
    ),
    "selection-score": (
        "Score the AI item on five 0-100 dimensions: sig (significance), nov (novelty), "
        "cred (credibility), reson (resonance), act (actionability). Classify item_type "
        "into model_release, paper, product_tool, engineering_guide, industry_event, "
        "opinion_analysis, or ecosystem_open_source. Reply strict JSON."
    ),
    "understanding": (
        "Extract structured JSON from the AI item: zh_title, answer_summary, "
        "recommend_reason, category (ai-models|ai-products|paper|industry|tip|opinion), "
        "tags (<=4), entities (ONLY entities explicitly mentioned in text), "
        "facts ({who, did_what, to_what, metrics})."
    ),
    "translation": (
        "Translate the provided English AI news content into accurate, crisp, natural "
        "Simplified Chinese without adding opinions or fabricating facts."
    ),
}


def _normalize_key(name: str) -> str:
    stem = (name or "").strip()
    if stem.endswith(".md"):
        stem = stem[:-3]
    return stem


def _resolve_prompt_path(name: str) -> Path:
    stem = _normalize_key(name)
    if not stem or not _SAFE_NAME_RE.match(stem) or ".." in stem:
        raise ValueError(f"Invalid prompt name: {name!r}")
    root = Path(PROMPTS_DIR).resolve()
    candidate = (root / f"{stem}.md").resolve()
    if candidate.parent != root:
        raise ValueError(f"Prompt path escapes PROMPTS_DIR: {name!r}")
    return candidate


def sha256_text(text: str) -> str:
    """Return full SHA-256 hex digest for arbitrary prompt text."""
    return hashlib.sha256((text or "").encode("utf-8")).hexdigest()


def short_hash(text: str, length: int = 12) -> str:
    return sha256_text(text)[:length]


def _extract_title(content: str, fallback: str) -> str:
    for line in content.splitlines():
        s = line.strip()
        if s.startswith("#"):
            return s.lstrip("#").strip()[:120] or fallback
    return fallback


def _extract_placeholders(content: str) -> List[str]:
    found = set(_DOUBLE_BRACE_RE.findall(content)) | set(_SINGLE_BRACE_RE.findall(content))
    return sorted(found)


def load_prompt(name: str, fallback: Optional[str] = None) -> Dict[str, Any]:
    """Load a prompt template by stem name (with or without ``.md``)."""
    stem = _normalize_key(name)
    path = Path(PROMPTS_DIR) / f"{stem}.md"
    source = "file"
    if path.exists() and path.is_file():
        content = path.read_text(encoding="utf-8")
        mtime = path.stat().st_mtime
    else:
        source = "fallback"
        content = fallback if fallback is not None else _BUILTIN_FALLBACKS.get(stem, "")
        mtime = 0.0
    digest = sha256_text(content)
    return {
        "name": stem,
        "filename": f"{stem}.md",
        "title": _extract_title(content, stem),
        "content": content,
        "sha256": digest,
        "short_hash": digest[:12],
        "size_bytes": len(content.encode("utf-8")),
        "placeholders": _extract_placeholders(content),
        "source": source,
        "path": str(path),
        "updated_ts": mtime,
    }


def get_prompt_hash(name: str) -> str:
    """Return 12-char SHA-256 hash of a prompt template."""
    return str(load_prompt(name)["short_hash"])


def get_combined_prompt_hash(*names: str) -> str:
    """Return combined 12-char hash across multiple prompt templates."""
    joined = "|".join(f"{n}:{load_prompt(n)['sha256']}" for n in names)
    return sha256_text(joined)[:12]


def render_prompt(name: str, variables: Optional[Dict[str, Any]] = None, fallback: Optional[str] = None) -> Dict[str, Any]:
    """Load and render ``{{var}}`` and ``{var}`` placeholders safely."""
    meta = load_prompt(name, fallback=fallback)
    template = str(meta["content"])
    vals = {k: "" if v is None else str(v) for k, v in (variables or {}).items()}

    def _sub_double(match: re.Match[str]) -> str:
        key = match.group(1)
        return vals[key] if key in vals else match.group(0)

    def _sub_single(match: re.Match[str]) -> str:
        key = match.group(1)
        return vals[key] if key in vals else match.group(0)

    rendered = _DOUBLE_BRACE_RE.sub(_sub_double, template)
    rendered = _SINGLE_BRACE_RE.sub(_sub_single, rendered)
    meta["rendered"] = rendered
    return meta


def list_prompts() -> List[Dict[str, Any]]:
    """List all markdown prompts present in ``PROMPTS_DIR``."""
    root = Path(PROMPTS_DIR)
    if not root.exists():
        return [load_prompt(k) for k in sorted(_BUILTIN_FALLBACKS)]
    results: List[Dict[str, Any]] = []
    for path in sorted(root.glob("*.md")):
        if not path.is_file():
            continue
        content = path.read_text(encoding="utf-8", errors="ignore")
        digest = sha256_text(content)
        stem = path.stem
        results.append(
            {
                "name": stem,
                "filename": path.name,
                "title": _extract_title(content, stem),
                "sha256": digest,
                "short_hash": digest[:12],
                "size_bytes": len(content.encode("utf-8")),
                "placeholders": _extract_placeholders(content),
                "source": "file",
                "path": str(path),
                "updated_ts": path.stat().st_mtime,
            }
        )
    return results


def save_prompt(name: str, content: str) -> Dict[str, Any]:
    """Hot-save a markdown prompt into ``PROMPTS_DIR`` and return updated metadata."""
    path = _resolve_prompt_path(name)
    path.parent.mkdir(parents=True, exist_ok=True)
    normalized = (content or "").replace("\r\n", "\n")
    path.write_text(normalized, encoding="utf-8")
    return load_prompt(path.stem)
