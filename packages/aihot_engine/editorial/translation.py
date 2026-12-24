"""Editorial translation helper (English -> crisp Simplified Chinese)."""
from __future__ import annotations

import re
from typing import Dict

from packages.aihot_engine.prompts_registry import render_prompt
from packages.core.llm_router import call_llm

_CJK_RE = re.compile(r"[\u4e00-\u9fff]")

# Concise domain glossary for zero-LLM deterministic title/snippet localization
_DOMAIN_GLOSSARY: Dict[str, str] = {
    "Introducing": "正式发布",
    "Announcing": "宣布",
    "Open-source": "开源",
    "Open source": "开源",
    "open-weight": "开放权重",
    "open weight": "开放权重",
    "technical report": "技术报告",
    "benchmark": "基准评测",
    "reasoning model": "推理模型",
    "multimodal": "多模态",
    "fine-tuning": "微调",
    "inference": "推理",
    "pricing": "定价",
    "guide": "指南",
    "tutorial": "教程",
    "release": "发布",
    "agents": "智能体",
    "agent": "智能体",
}


def has_cjk(text: str, min_ratio: float = 0.15) -> bool:
    """Return True if ``text`` already contains a meaningful proportion of CJK chars."""
    s = (text or "").strip()
    if not s:
        return False
    cjk_count = len(_CJK_RE.findall(s))
    return cjk_count >= 4 or (cjk_count / max(1, len(s))) >= min_ratio


def _glossary_hint(text: str) -> str:
    out = (text or "").strip()
    for eng, zh in _DOMAIN_GLOSSARY.items():
        if re.search(rf"\b{re.escape(eng)}\b", out, flags=re.I):
            out = re.sub(rf"\b{re.escape(eng)}\b", zh, out, count=1, flags=re.I)
    return out


def translate_to_zh(
    text: str,
    use_llm: bool = True,
    max_tokens: int = 800,
) -> str:
    """Translate English AI news text to Simplified Chinese with graceful fallback."""
    s = (text or "").strip()
    if not s:
        return ""
    if has_cjk(s, min_ratio=0.35):
        return s

    if use_llm:
        try:
            rendered = render_prompt("translate-body", {"text": s[:3000]})
            sys_msg = (
                "Translate into accurate, natural, concise Simplified Chinese. "
                "Preserve model names, code identifiers, numbers, and proper nouns. "
                "Output translation only without commentary."
            )
            prompt = f"{rendered['rendered']}\n\n---\n{s[:3000]}"
            result = call_llm(prompt, system_prompt=sys_msg, json_mode=False, max_tokens=max_tokens)
            if isinstance(result, str) and result.strip():
                return result.strip()
        except Exception:
            pass

    # Clean deterministic fallback when LLM is not configured
    return _glossary_hint(s)


def translate_item_fields(title: str, summary: str = "", body: str = "", use_llm: bool = True) -> Dict[str, str]:
    """Translate title, summary, and an optional body excerpt into Chinese."""
    return {
        "zh_title": translate_to_zh(title, use_llm=use_llm, max_tokens=150),
        "summary_zh": translate_to_zh(summary, use_llm=use_llm, max_tokens=300) if summary else "",
        "body_zh": translate_to_zh(body[:2400], use_llm=use_llm, max_tokens=900) if body else "",
    }
