"""AIHOT Stage-2 prefilter: ``PASS`` / ``UNKNOWN`` / ``BLOCK``.

Filters out off-topic or low-signal promotional noise while protecting genuine
AI model releases, papers, tooling, open-source projects, benchmarks, chips,
and industry moves. LLM-first when configured, deterministic rule fallback
otherwise.
"""
from __future__ import annotations

import json
import re
from typing import Any, Dict, List

from packages.aihot_engine.prompts_registry import get_prompt_hash, render_prompt
from packages.core.llm_router import call_llm

AI_CORE_TERMS = [
    "ai", "llm", "llms", "gpt", "claude", "gemini", "gemma", "deepseek", "qwen",
    "llama", "mistral", "grok", "o1", "o3", "o4", "sonnet", "opus", "haiku",
    "agent", "agents", "agentic", "mcp", "rag", "fine-tun", "lora", "rlhf", "dpo",
    "grpo", "reasoning", "benchmark", "evals", "eval", "multimodal", "vision-language",
    "vlm", "diffusion", "sora", "veo", "kling", "runway", "midjourney", "flux",
    "tts", "asr", "whisper", "transformer", "mamba", "moe", "quantiz", "distill",
    "inference", "token", "context window", "open-weight", "open weight", "open-source",
    "huggingface", "hugging face", "arxiv", "paper", "technical report", "neural",
    "machine learning", "deep learning", "foundation model", "frontier model",
    "copilot", "cursor", "windsurf", "codex", "claude code", "devin", "langgraph",
    "vllm", "sglang", "ollama", "cuda", "gpu", "npu", "tpu", "nvidia", "blackwell",
    "h100", "h200", "b200", "openai", "anthropic", "deepmind", "xai", "zhipu",
    "moonshot", "kimi", "minimax", "seedance", "bytedance", "alibaba", "tencent",
    "baidu", "robot", "embodied", "world model", "alignment", "safety",
    "大模型", "人工智能", "智能体", "开源模型", "推理模型", "多模态", "微调",
    "蒸馏", "量化", "算力", "芯片", "论文", "提示词", "工作流", "知识库", "语音合成",
    "视频生成", "图像生成", "代码生成", "编程助手", "具身智能", "世界模型", "对齐",
]

AI_STRONG_BORDERLINE = [
    "api", "sdk", "developer", "cli", "python", "rust", "startup", "funding",
    "acquisition", "regulation", "copyright", "compute", "data center", "cloud",
    "search", "browser", "automation", "workflow", "productivity", "saas",
    "开源", "发布", "融资", "收购", "监管", "数据中心", "自动化", "效率工具",
]

BLOCK_NOISE_PATTERNS = [
    r"\bwebinar\b",
    r"\bregister now\b",
    r"\bwe(?:'| a)re hiring\b",
    r"\bjob opening(?:s)?\b",
    r"\bcareer opportunities\b",
    r"\bsponsored post\b",
    r"\bconference booth\b",
    r"\bpodcast episode\b",
    r"\bmerch(?:andise)?\b",
    r"\bprivacy policy\b",
    r"\bcookie notice\b",
    r"\bdiscount code\b",
    r"\bblack friday sale\b",
    r"招聘启事",
    r"限免领取",
    r"点击报名",
    r"扫码进群",
    r"商务合作",
    r"抽奖活动",
]

_COMPILED_NOISE = [re.compile(p, re.I) for p in BLOCK_NOISE_PATTERNS]
_WORD_BOUNDARY_SHORT = {"ai", "ml", "rl", "o1", "o3", "o4", "rag", "mcp", "moe", "llm", "tts", "asr", "api", "sdk", "cli", "gpu", "npu", "tpu", "vlm", "dpo"}


def _term_present(term: str, haystack_lower: str) -> bool:
    if any("\u4e00" <= ch <= "\u9fff" for ch in term):
        return term in haystack_lower
    if term in _WORD_BOUNDARY_SHORT:
        return re.search(rf"(?<![a-z0-9]){re.escape(term)}(?![a-z0-9])", haystack_lower) is not None
    return term in haystack_lower


def _parse_json_obj(raw: Any) -> Dict[str, Any]:
    if isinstance(raw, dict):
        return raw
    if not isinstance(raw, str):
        return {}
    s = raw.strip()
    if s.startswith("```"):
        s = re.sub(r"^```(?:json)?\s*|\s*```$", "", s, flags=re.I)
    m = re.search(r"\{[\s\S]*\}", s)
    if not m:
        return {}
    try:
        obj = json.loads(m.group(0))
        return obj if isinstance(obj, dict) else {}
    except Exception:
        return {}


def prefilter_item(item: Dict[str, Any], use_llm: bool = True) -> Dict[str, Any]:
    """Classify an item into ``PASS``, ``UNKNOWN``, or ``BLOCK``."""
    title = str(item.get("original_title") or item.get("title") or "").strip()
    summary = str(item.get("raw_summary") or item.get("summary") or "").strip()
    source_name = str(item.get("source_name") or "").strip()
    url = str(item.get("url") or "").strip()
    combined = f"{title}\n{summary}\n{source_name}".lower()

    prompt_hash = get_prompt_hash("prefilter")
    if len(title) < 4:
        return {"status": "BLOCK", "reason": "Empty or degenerate title", "method": "rule", "prompt_hash": prompt_hash}

    noise_hits = [p.pattern for p in _COMPILED_NOISE if p.search(f"{title} {summary}")]
    core_hits = [t for t in AI_CORE_TERMS if _term_present(t, combined)]

    # Clear spam / non-news noise without substantive AI release keywords
    if noise_hits and len(core_hits) <= 1 and not any(k in title.lower() for k in ("release", "launch", "paper", "model", "发布", "开源", "论文")):
        return {
            "status": "BLOCK",
            "reason": f"Matched promotional/noise filter ({len(noise_hits)} hit)",
            "core_hits": core_hits[:6],
            "method": "rule",
            "prompt_hash": prompt_hash,
        }

    # Optional LLM judgment for borderline or enabled runs
    if use_llm:
        try:
            rendered = render_prompt(
                "prefilter",
                {
                    "title": title,
                    "summary": summary[:600],
                    "source_name": source_name,
                    "url": url,
                },
            )
            system_msg = (
                "You are a strict AI news prefilter. Respond with JSON only: "
                '{"status":"PASS|UNKNOWN|BLOCK","reason":"short reason"}.'
            )
            llm_prompt = f"{rendered['rendered']}\n\n---\nTitle: {title}\nSource: {source_name}\nURL: {url}\nSummary: {summary[:600]}"
            raw = call_llm(llm_prompt, system_prompt=system_msg, json_mode=True, max_tokens=200)
            parsed = _parse_json_obj(raw)
            status = str(parsed.get("status") or "").upper().strip()
            if status in ("PASS", "UNKNOWN", "BLOCK"):
                return {
                    "status": status,
                    "reason": str(parsed.get("reason") or "LLM prefilter decision")[:200],
                    "core_hits": core_hits[:6],
                    "method": "llm",
                    "prompt_hash": rendered["short_hash"],
                }
        except Exception:
            pass

    if core_hits:
        return {
            "status": "PASS",
            "reason": f"AI relevance matched ({', '.join(core_hits[:4])})",
            "core_hits": core_hits[:6],
            "method": "rule",
            "prompt_hash": prompt_hash,
        }

    # Tier-1 official AI sources default to UNKNOWN instead of dropping prematurely
    tier = str(item.get("tier") or "").upper()
    border_hits = [t for t in AI_STRONG_BORDERLINE if _term_present(t, combined)]
    if tier in ("T1", "T1_5") or border_hits:
        return {
            "status": "UNKNOWN",
            "reason": f"Borderline AI/tech signal ({', '.join(border_hits[:3]) or tier})",
            "core_hits": [],
            "method": "rule",
            "prompt_hash": prompt_hash,
        }

    return {
        "status": "BLOCK",
        "reason": "No AI/LLM/agent/research signal detected",
        "core_hits": [],
        "method": "rule",
        "prompt_hash": prompt_hash,
    }


def run_prefilter_batch(items: List[Dict[str, Any]], use_llm: bool = True) -> List[Dict[str, Any]]:
    """Run :func:`prefilter_item` across a batch of items."""
    out: List[Dict[str, Any]] = []
    for it in items:
        res = prefilter_item(it, use_llm=use_llm)
        out.append({"item_id": it.get("id"), **res})
    return out
