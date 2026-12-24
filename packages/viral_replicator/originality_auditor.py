"""Originality & compliance auditor for cloned scripts and articles.

Checks:
- Character 3-gram & 5-gram Jaccard / containment overlap
- Structure delta (line/heading cadence similarity)
- khazix-writer clichés (CLICHE_PHRASES)
- Advertising law forbidden words (FORBIDDEN_WORDS)
- Optional image frame dHash Hamming distance uniqueness check
"""

from __future__ import annotations

import re
from typing import Any

from packages.core.config import CLICHE_PHRASES, FORBIDDEN_WORDS
from packages.core.media_probe import compute_dhash, hamming_distance


def _normalize(text: str) -> str:
    cleaned = re.sub(r"```[\s\S]*?```", "", text or "")
    cleaned = re.sub(r"https?://\S+", "", cleaned)
    cleaned = re.sub(r"[\s\W_]+", "", cleaned, flags=re.UNICODE)
    return cleaned.lower()


def _ngrams(text: str, n: int) -> set[str]:
    norm = _normalize(text)
    if len(norm) < n:
        return {norm} if norm else set()
    return {norm[i : i + n] for i in range(len(norm) - n + 1)}


def _containment(source_text: str, candidate_text: str, n: int) -> float:
    src = _ngrams(source_text, n)
    cand = _ngrams(candidate_text, n)
    if not src or not cand:
        return 0.0
    inter = len(src & cand)
    # Use candidate containment so long source templates don't artificially deflate copy risk
    return round(inter / max(1, len(cand)), 4)


def _structure_delta(source_text: str, candidate_text: str) -> float:
    src_h = len(re.findall(r"^#{1,3}\s+", source_text or "", re.MULTILINE))
    cand_h = len(re.findall(r"^#{1,3}\s+", candidate_text or "", re.MULTILINE))
    src_p = max(1, len([p for p in re.split(r"\n\s*\n", source_text or "") if p.strip()]))
    cand_p = max(1, len([p for p in re.split(r"\n\s*\n", candidate_text or "") if p.strip()]))
    len_src = max(1, len(_normalize(source_text)))
    len_cand = max(1, len(_normalize(candidate_text)))

    h_diff = abs(src_h - cand_h) / max(1, src_h, cand_h)
    p_diff = abs(src_p - cand_p) / max(src_p, cand_p)
    l_diff = abs(len_src - len_cand) / max(len_src, len_cand)
    return round((h_diff * 0.35 + p_diff * 0.35 + l_diff * 0.30), 4)


def audit_originality(
    candidate_text: str,
    source_text: str = "",
    source_frame_path: str = "",
    candidate_frame_path: str = "",
    source_dhash: str = "",
    candidate_dhash: str = "",
) -> dict[str, Any]:
    """Audit originality, cliché density, forbidden words, and optional visual dHash delta.

    Returns:
        {
          score, risk, overlap_3gram, overlap_5gram, structure_delta,
          cliche_hits, forbidden_hits, frame_hamming_dist, tips
        }
    """
    cand = candidate_text or ""
    src = source_text or ""

    overlap_3 = _containment(src, cand, 3) if src.strip() else 0.0
    overlap_5 = _containment(src, cand, 5) if src.strip() else 0.0
    struct_delta = _structure_delta(src, cand) if src.strip() else 1.0

    cliche_hits = [p for p in CLICHE_PHRASES if p and p in cand]
    forbidden_hits = [w for w in FORBIDDEN_WORDS if w and w in cand]

    frame_dist: int | None = None
    h1 = source_dhash or (compute_dhash(source_frame_path) if source_frame_path else "")
    h2 = candidate_dhash or (compute_dhash(candidate_frame_path) if candidate_frame_path else "")
    if h1 and h2:
        try:
            dist = int(hamming_distance(h1, h2))
            frame_dist = dist if dist >= 0 else None
        except Exception:
            frame_dist = None

    # Compute originality score (0–100, higher = more original & safer)
    score = 100.0
    score -= overlap_3 * 55.0
    score -= overlap_5 * 95.0
    score -= min(18.0, len(cliche_hits) * 4.5)
    score -= min(24.0, len(forbidden_hits) * 8.0)
    if frame_dist is not None and frame_dist < 8:
        score -= (8 - frame_dist) * 2.5

    final_score = max(0, min(100, int(round(score))))

    if overlap_5 >= 0.18 or overlap_3 >= 0.45 or len(forbidden_hits) >= 2 or final_score < 58:
        risk = "high"
    elif overlap_5 >= 0.08 or overlap_3 >= 0.25 or len(forbidden_hits) == 1 or len(cliche_hits) >= 3 or final_score < 78:
        risk = "medium"
    else:
        risk = "low"

    tips: list[str] = []
    if overlap_5 >= 0.08:
        tips.append(f"5-gram 重合率偏高 ({overlap_5 * 100:.1f}%)，请替换与原稿雷同的整句表述，仅保留结构骨架。")
    if overlap_3 >= 0.25:
        tips.append(f"3-gram 重合率 {overlap_3 * 100:.1f}%，建议补充自身案例、数据与第一人称观察。")
    if cliche_hits:
        tips.append(f"命中 AI 味/模板套话：{', '.join(cliche_hits[:6])}，请改为具体动词与真实场景。")
    if forbidden_hits:
        tips.append(f"命中广告法/平台敏感违禁词：{', '.join(forbidden_hits[:6])}，发布前务必删除或替换。")
    if frame_dist is not None and frame_dist < 10:
        tips.append(f"抽帧画面 dHash 汉明距离仅 {frame_dist}（过近），建议启用裁边/调色/镜像/B-Roll 替换提升去重度。")
    if not tips:
        tips.append("原创度与合规表现良好，3-gram/5-gram 重复度低且未命中高危违禁词，可直接进入排版与切片环节。")

    return {
        "score": final_score,
        "risk": risk,
        "overlap_3gram": overlap_3,
        "overlap_5gram": overlap_5,
        "overlap_3gram_pct": round(overlap_3 * 100, 2),
        "overlap_5gram_pct": round(overlap_5 * 100, 2),
        "structure_delta": struct_delta,
        "cliche_hits": cliche_hits,
        "forbidden_hits": forbidden_hits,
        "dhash_source": h1,
        "dhash_candidate": h2,
        "frame_hamming_dist": frame_dist,
        "tips": tips,
    }
