"""AIHOT Stage-3 dual independent scoring across 5 dimensions x 7 item types.

Dimensions:
- ``sig``   (significance / importance)
- ``nov``   (novelty / breakthrough)
- ``cred``  (credibility / first-hand evidence)
- ``reson`` (resonance / discussion & creator appeal)
- ``act``   (actionability / reproducible takeaway)

Aligned with AIHOT ``selection-score.md`` tier thresholds:
- ``T1``   -> 60
- ``T1_5`` -> 65
- ``T2``   -> 76
- ``understandFloor`` -> 50
"""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, Dict, List, Tuple

from packages.aihot_engine.prompts_registry import get_prompt_hash, render_prompt
from packages.core.config import (
    AIHOT_THRESHOLDS,
    AIHOT_UNDERSTAND_FLOOR,
    INDUSTRY_DIR,
)
from packages.core.llm_router import call_llm

DIMENSION_KEYS: Tuple[str, ...] = ("sig", "nov", "cred", "reson", "act")

# 5-dim x 7 ITEM_TYPES weights matrix (each row sums to 1.0)
ITEM_TYPE_WEIGHTS: Dict[str, Dict[str, float]] = {
    "model_release": {"sig": 0.30, "nov": 0.25, "cred": 0.20, "reson": 0.15, "act": 0.10},
    "paper": {"sig": 0.25, "nov": 0.30, "cred": 0.25, "reson": 0.10, "act": 0.10},
    "product_tool": {"sig": 0.20, "nov": 0.20, "cred": 0.15, "reson": 0.20, "act": 0.25},
    "engineering_guide": {"sig": 0.15, "nov": 0.15, "cred": 0.20, "reson": 0.15, "act": 0.35},
    "industry_event": {"sig": 0.32, "nov": 0.18, "cred": 0.22, "reson": 0.20, "act": 0.08},
    "opinion_analysis": {"sig": 0.18, "nov": 0.22, "cred": 0.18, "reson": 0.27, "act": 0.15},
    "ecosystem_open_source": {"sig": 0.20, "nov": 0.22, "cred": 0.18, "reson": 0.15, "act": 0.25},
}

_SELECTION_OVERRIDES_CACHE: Dict[str, Any] = {}


def _load_selection_config() -> Dict[str, Any]:
    global _SELECTION_OVERRIDES_CACHE
    if _SELECTION_OVERRIDES_CACHE:
        return _SELECTION_OVERRIDES_CACHE
    cfg_path = Path(INDUSTRY_DIR) / "selection.json"
    if cfg_path.exists():
        try:
            data = json.loads(cfg_path.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                _SELECTION_OVERRIDES_CACHE = data
                return data
        except Exception:
            pass
    return {}


def tier_threshold(tier: str) -> int:
    """Return selection threshold for a source tier (T1:60, T1_5:65, T2:76)."""
    key = str(tier or "T2").upper().replace(".", "_")
    if key in ("T1", "TIER1"):
        return int(AIHOT_THRESHOLDS.get("T1", 60))
    if key in ("T1_5", "T15", "TIER1_5"):
        return int(AIHOT_THRESHOLDS.get("T1_5", 65))
    return int(AIHOT_THRESHOLDS.get("T2", 76))


def classify_item_type(title: str, summary: str, source_name: str = "") -> str:
    """Classify an item into one of the 7 AIHOT item types."""
    text = f"{title} {summary} {source_name}".lower()
    if any(k in text for k in ("arxiv", "paper", "technical report", "preprint", "dataset", "ablation", "论文", "实验")):
        return "paper"
    if any(k in text for k in ("how to", "tutorial", "guide", "cookbook", "walkthrough", "best practice", "playbook", "教程", "实战", "指南", "工作流")):
        return "engineering_guide"
    if any(k in text for k in ("open-source", "open source", "open-weight", "open weight", "github", "apache-2", "mit license", "weights", "开源", "仓库")):
        if any(k in text for k in ("model", "llm", "7b", "8b", "32b", "70b", "权重", "模型")):
            return "model_release"
        return "ecosystem_open_source"
    if any(k in text for k in ("introducing ", "new model", "announc", "release", "gpt-", "claude ", "gemini ", "deepseek", "qwen", "llama", "grok", "o3", "o4", "发布", "新一代")):
        if any(k in text for k in ("funding", "raised", "acquir", "valuation", "lawsuit", "ban", "tariff", "融资", "收购", "禁令")):
            return "industry_event"
        if any(k in text for k in ("app", "editor", "browser", "plugin", "studio", "platform", "feature", "cursor", "copilot", "工具", "产品")):
            return "product_tool"
        return "model_release"
    if any(k in text for k in ("funding", "raised", "series ", "acquir", "valuation", "ipo", "regulation", "antitrust", "layoff", "partnership", "融资", "收购", "监管", "估值")):
        return "industry_event"
    if any(k in text for k in ("why ", "opinion", "essay", "thoughts", "future of", "debate", "prediction", "thesis", "观点", "思考", "预测", "评论")):
        return "opinion_analysis"
    return "product_tool"


def _clamp_score(v: Any, default: int = 55) -> int:
    try:
        num = int(round(float(v)))
    except Exception:
        num = default
    return max(0, min(100, num))


def _weighted_total(dims: Dict[str, int], item_type: str) -> int:
    weights = ITEM_TYPE_WEIGHTS.get(item_type) or ITEM_TYPE_WEIGHTS["product_tool"]
    total = sum(dims.get(k, 50) * w for k, w in weights.items())
    return max(0, min(100, int(round(total))))


def _heuristic_dims(
    title: str,
    summary: str,
    source_name: str,
    tier: str,
    item_type: str,
    perspective: str = "primary",
) -> Dict[str, int]:
    """Deterministic multi-signal scorer supporting two distinct reviewer lenses.

    ``perspective="primary"`` emphasizes significance/credibility/frontier impact.
    ``perspective="creator"`` emphasizes novelty/resonance/actionability for readers.
    """
    text = f"{title} {summary}".lower()
    src_l = source_name.lower()
    t_norm = str(tier or "T2").upper()

    # Baseline grounded in source tier reliability
    tier_bonus = {"T1": 14, "T1_5": 9, "T2": 0}.get(t_norm, 0)
    official_lab = any(
        k in src_l
        for k in ("openai", "anthropic", "deepmind", "google", "meta", "huggingface", "hugging face", "qwen", "deepseek", "arxiv", "microsoft", "nvidia")
    )

    sig = 52 + tier_bonus + (6 if official_lab else 0)
    nov = 50 + (tier_bonus // 2)
    cred = 56 + tier_bonus + (8 if official_lab else 0)
    reson = 48 + (tier_bonus // 2)
    act = 46

    # Significance signals
    for kw, pts in (
        ("frontier", 9), ("breakthrough", 10), ("sota", 9), ("state-of-the-art", 9),
        ("million", 5), ("billion", 6), ("api", 4), ("pricing", 7), ("benchmark", 6),
        ("release", 7), ("launch", 6), ("introduc", 7), ("flagship", 8), ("general availability", 6),
        ("发布", 7), ("突破", 9), ("降价", 8), ("开源", 6), ("重大", 8),
    ):
        if kw in text:
            sig += pts

    # Novelty signals
    for kw, pts in (
        ("first", 6), ("new ", 5), ("novel", 8), ("reasoning", 7), ("agent", 6),
        ("mcp", 7), ("multimodal", 6), ("world model", 9), ("open-weight", 8), ("open weight", 8),
        ("distill", 7), ("quantiz", 6), ("video", 5), ("voice", 5), ("claude code", 8),
        ("codex", 8), ("首创", 9), ("新一代", 7), ("原生", 6), ("多模态", 6), ("智能体", 6),
    ):
        if kw in text:
            nov += pts

    # Credibility signals (numbers, citations, primary artifacts)
    if re.search(r"\b\d+(?:\.\d+)?%\b", text):
        cred += 8
        sig += 4
    if re.search(r"\b\d+(?:\.\d+)?x\b", text):
        cred += 6
        nov += 4
    if any(k in text for k in ("technical report", "github", "arxiv", "weights", "eval", "reproduc", "benchmark", "论文", "代码", "实测")):
        cred += 9

    # Resonance signals
    for kw, pts in (
        ("free", 7), ("cheap", 6), ("10x", 8), ("developer", 5), ("coding", 6),
        ("workflow", 5), ("vs ", 6), ("comparison", 6), ("争议", 7), ("翻车", 8),
        ("免费", 7), ("神器", 7), ("重构", 6), ("颠覆", 6), ("对比", 6),
    ):
        if kw in text:
            reson += pts
    if "?" in title or "？" in title or "why " in title.lower():
        reson += 5

    # Actionability signals
    for kw, pts in (
        ("how to", 12), ("tutorial", 12), ("guide", 11), ("github", 10), ("pip install", 10),
        ("npm ", 8), ("docker", 8), ("open-source", 8), ("open source", 8), ("prompt", 8),
        ("workflow", 9), ("api", 7), ("sdk", 8), ("cookbook", 11), ("demo", 6),
        ("教程", 12), ("实战", 11), ("指南", 10), ("提示词", 9), ("一键", 8), ("源码", 9),
    ):
        if kw in text:
            act += pts

    # Item-type priors
    if item_type == "paper":
        cred += 5
        nov += 5
    elif item_type == "engineering_guide":
        act += 10
    elif item_type == "model_release":
        sig += 6
        nov += 5

    # Low-value penalty
    if len(summary) < 40:
        cred -= 6
        act -= 4
    if any(k in text for k in ("rumor", "unconfirmed", "leak", "传闻", "据传")):
        cred -= 12

    # Second reviewer lens creates genuinely independent variance (dual scoring)
    if perspective == "creator":
        sig -= 2
        nov += 3
        cred -= 3
        reson += 5
        act += 4

    return {
        "sig": _clamp_score(sig),
        "nov": _clamp_score(nov),
        "cred": _clamp_score(cred),
        "reson": _clamp_score(reson),
        "act": _clamp_score(act),
    }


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


def _llm_score_pass(
    title: str,
    summary: str,
    source_name: str,
    tier: str,
    item_type: str,
    lens: str,
) -> Dict[str, Any] | None:
    rendered = render_prompt(
        "selection-score",
        {
            "title": title,
            "summary": summary[:1200],
            "source_name": source_name,
            "tier": tier,
            "item_type": item_type,
        },
    )
    lens_instruction = (
        "Evaluator A (Technical Editor): prioritize factual credibility, significance, and frontier novelty."
        if lens == "primary"
        else "Evaluator B (Creator Strategist): prioritize reader resonance, practical actionability, and timeliness."
    )
    sys_msg = (
        f"{lens_instruction} Return strict JSON only: "
        '{"item_type":"...","dims":{"sig":0-100,"nov":0-100,"cred":0-100,"reson":0-100,"act":0-100},"reason":"..."}'
    )
    user_msg = f"{rendered['rendered']}\n\n---\nTier: {tier}\nSource: {source_name}\nTitle: {title}\nSummary: {summary[:1200]}"
    raw = call_llm(user_msg, system_prompt=sys_msg, json_mode=True, max_tokens=320)
    parsed = _parse_json_obj(raw)
    dims_raw = parsed.get("dims") if isinstance(parsed.get("dims"), dict) else parsed
    if not all(k in dims_raw for k in DIMENSION_KEYS):
        return None
    dims = {k: _clamp_score(dims_raw.get(k)) for k in DIMENSION_KEYS}
    it = str(parsed.get("item_type") or item_type).strip()
    if it not in ITEM_TYPE_WEIGHTS:
        it = item_type
    return {"dims": dims, "item_type": it, "reason": str(parsed.get("reason") or "")[:200], "prompt_hash": rendered["short_hash"]}


def score_item(item: Dict[str, Any], use_llm: bool = True) -> Dict[str, Any]:
    """Run dual independent scoring and compute selection / understanding flags."""
    title = str(item.get("original_title") or item.get("title") or "").strip()
    summary = str(item.get("raw_summary") or item.get("summary") or item.get("body_original") or "").strip()
    source_name = str(item.get("source_name") or "").strip()
    tier = str(item.get("tier") or "T2").upper()

    item_type = str(item.get("item_type") or "").strip()
    if item_type not in ITEM_TYPE_WEIGHTS:
        item_type = classify_item_type(title, summary, source_name)

    prompt_hash = get_prompt_hash("selection-score")
    method = "heuristic"
    dims_1: Dict[str, int] | None = None
    dims_2: Dict[str, int] | None = None
    reasons: List[str] = []

    if use_llm:
        try:
            r1 = _llm_score_pass(title, summary, source_name, tier, item_type, lens="primary")
            if r1:
                dims_1 = r1["dims"]
                item_type = r1["item_type"]
                prompt_hash = r1["prompt_hash"]
                if r1["reason"]:
                    reasons.append(r1["reason"])
                method = "llm"
            r2 = _llm_score_pass(title, summary, source_name, tier, item_type, lens="creator")
            if r2:
                dims_2 = r2["dims"]
                if r2["reason"]:
                    reasons.append(r2["reason"])
                method = "llm_dual" if dims_1 else "llm"
        except Exception:
            pass

    if dims_1 is None:
        dims_1 = _heuristic_dims(title, summary, source_name, tier, item_type, perspective="primary")
    if dims_2 is None:
        dims_2 = _heuristic_dims(title, summary, source_name, tier, item_type, perspective="creator")

    avg_dims = {k: int(round((dims_1[k] + dims_2[k]) / 2.0)) for k in DIMENSION_KEYS}
    score_1 = _weighted_total(dims_1, item_type)
    score_2 = _weighted_total(dims_2, item_type)
    final_score = int(round((score_1 + score_2) / 2.0))

    threshold = tier_threshold(tier)
    floor = int(AIHOT_UNDERSTAND_FLOOR)
    selected = 1 if final_score >= threshold else 0
    should_understand = final_score >= floor

    return {
        "item_type": item_type,
        "dims": avg_dims,
        "dims_1": dims_1,
        "dims_2": dims_2,
        "weights": ITEM_TYPE_WEIGHTS[item_type],
        "score_1": score_1,
        "score_2": score_2,
        "final_score": final_score,
        "threshold": threshold,
        "understand_floor": floor,
        "selected": selected,
        "should_understand": should_understand,
        "method": method,
        "reason": " | ".join(reasons)[:240] or f"{item_type} ({tier} threshold {threshold})",
        "prompt_hash": prompt_hash,
    }
