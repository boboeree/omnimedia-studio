"""khazix-writer HKR rubric evaluator (Happy / Knowledge / Resonance 0-100 + S/A/B tier)."""

from __future__ import annotations

import re
from typing import Any

from packages.core.config import CLICHE_PHRASES


_EMOTION_MARKERS = (
    "说实话", "扎心", "荒谬", "离谱", "反常识", "醒悟", "后悔", "痛点",
    "焦虑", "崩溃", "爽", "惊喜", "反转", "真相", "忍不住", "那一刻",
    "本质", "底层", "破局", "共鸣", "别再", "真正在", "刺痛", "终于",
)
_KNOWLEDGE_MARKERS = (
    "步骤", "方法", "框架", "公式", "对比", "指标", "实测", "清单",
    "成本", "效率", "阈值", "流程", "工具", "模型", "开源", "源码",
    "数据", "案例", "复盘", "结论", "建议", "策略", "原理", "机制",
)
_HAPPY_MARKERS = (
    "?", "？", "!", "！", "举个例子", "就像", "比方", "换句话说",
    "想象一下", "画面感", "第一眼", "笑", "有趣", "好玩", "直白",
    "简单来说", "一句话", "划重点", "避坑", "省事",
)


def _clamp(val: float, lo: int = 0, hi: int = 100) -> int:
    return max(lo, min(hi, int(round(val))))


def _split_paragraphs(text: str) -> list[str]:
    return [p.strip() for p in re.split(r"\n\s*\n", text or "") if p.strip()]


def evaluate_article_hkr(markdown_content: str, title: str = "") -> dict[str, Any]:
    """Score an article on the khazix-writer HKR rubric (Happy / Knowledge / Resonance).

    Returns:
        {
          happy, knowledge, resonance, total, tier (S/A/B/C),
          metrics, cliche_hits, suggestions
        }
    """
    body = (markdown_content or "").strip()
    plain = re.sub(r"```[\s\S]*?```", "", body)
    paragraphs = _split_paragraphs(plain)
    total_chars = len(re.findall(r"[\u4e00-\u9fffA-Za-z0-9]", plain))
    headings = re.findall(r"^#{2,3}\s+.+$", body, re.MULTILINE)
    numbers = re.findall(r"\d+(?:\.\d+)?%|\d+(?:\.\d+)?[倍万亿秒分钟小时元$￥]", plain)
    questions = len(re.findall(r"[？?]", plain))
    quotes = re.findall(r"^>\s+.+$", body, re.MULTILINE)
    lists = re.findall(r"^(?:[-*+]|\d+\.)\s+", body, re.MULTILINE)
    has_table = bool(re.search(r"\|.+\|\n\|[\s:|-]+\|", body))
    has_code = "```" in body
    links = re.findall(r"\[[^\]]+\]\(https?://[^)]+\)", body)

    avg_para_len = (
        sum(len(p) for p in paragraphs) / max(1, len(paragraphs))
        if paragraphs
        else 0.0
    )
    short_para_ratio = (
        sum(1 for p in paragraphs if 15 <= len(p) <= 130) / max(1, len(paragraphs))
        if paragraphs
        else 0.0
    )

    cliche_hits = [p for p in CLICHE_PHRASES if p in body or p in title]

    # Happy (可读性 / 爽感 / 节奏)
    happy_marker_hits = sum(1 for m in _HAPPY_MARKERS if m in body or m in title)
    happy = 46.0
    happy += min(18.0, short_para_ratio * 22.0)
    happy += min(14.0, happy_marker_hits * 2.2)
    happy += min(10.0, len(headings) * 2.3)
    happy += min(8.0, questions * 2.0)
    if avg_para_len > 220:
        happy -= 12.0
    elif 45 <= avg_para_len <= 135:
        happy += 6.0
    happy -= min(18.0, len(cliche_hits) * 4.5)
    happy_score = _clamp(happy)

    # Knowledge (信息密度 / 干货 / 实证)
    know_marker_hits = sum(1 for m in _KNOWLEDGE_MARKERS if m in body)
    knowledge = 38.0
    if total_chars >= 1500:
        knowledge += 14.0
    elif total_chars >= 900:
        knowledge += 8.0
    elif total_chars >= 400:
        knowledge += 3.0
    knowledge += min(16.0, len(numbers) * 2.2)
    knowledge += min(14.0, know_marker_hits * 1.4)
    knowledge += 7.0 if has_table else 0.0
    knowledge += 5.0 if len(lists) >= 3 else min(4.0, len(lists) * 1.2)
    knowledge += 4.0 if has_code else 0.0
    knowledge += min(6.0, len(links) * 2.0)
    knowledge_score = _clamp(knowledge)

    # Resonance (情绪张力 / 立场 / 共鸣 / 传播欲)
    emo_hits = sum(1 for m in _EMOTION_MARKERS if m in body or m in title)
    has_you_dialogue = len(re.findall(r"(你|咱们|我们)", plain))
    opening = (paragraphs[0] if paragraphs else "")[:160]
    hook_strength = 6.0 if (re.search(r"[？?！!]", opening) or re.search(r"\d", opening)) else 2.0
    closing = (paragraphs[-1] if paragraphs else "")[:180]
    cta_strength = 6.0 if any(k in closing for k in ("评论区", "转发", "收藏", "在看", "留言", "聊聊", "你怎么看")) else 1.5
    resonance = 42.0
    resonance += min(22.0, emo_hits * 2.6)
    resonance += min(12.0, has_you_dialogue * 0.7)
    resonance += min(8.0, len(quotes) * 2.8)
    resonance += hook_strength + cta_strength
    if title and (12 <= len(title) <= 32):
        resonance += 5.0
    resonance -= min(14.0, len(cliche_hits) * 3.5)
    resonance_score = _clamp(resonance)

    total = round((happy_score * 0.30 + knowledge_score * 0.38 + resonance_score * 0.32), 1)
    if total >= 82 and min(happy_score, knowledge_score, resonance_score) >= 72:
        tier = "S"
    elif total >= 70:
        tier = "A"
    elif total >= 55:
        tier = "B"
    else:
        tier = "C"

    suggestions: list[str] = []
    if total_chars < 1200:
        suggestions.append("正文信息量偏薄，建议补充纵横对比案例与实操细节至 1500 字以上。")
    if len(numbers) < 3:
        suggestions.append("缺少可验证量化指标，建议加入具体时间、比例、成本或样本量数据。")
    if len(headings) < 3:
        suggestions.append("小标题层级较少，建议拆分为 3–5 个带观点判断的 H2 章节。")
    if not has_table and len(lists) < 3:
        suggestions.append("建议增加对照表格或分步清单，提升收藏欲与扫读效率。")
    if avg_para_len > 170:
        suggestions.append("部分段落偏长，手机端阅读压迫感强，建议控制在 2–4 行/段。")
    if cliche_hits:
        suggestions.append(f"检测到模板化套话：{', '.join(cliche_hits[:5])}，建议改写为具体动作与场景。")
    if cta_strength < 5.0:
        suggestions.append("结尾互动钩子较弱，建议抛出具体二选一或场景化问题引导评论区讨论。")
    if not suggestions:
        suggestions.append("HKR 三维均衡，节奏与干货密度均达刊发水准，可直接进入微信排版与多图切片。")

    return {
        "happy": happy_score,
        "knowledge": knowledge_score,
        "resonance": resonance_score,
        "total": total,
        "tier": tier,
        "metrics": {
            "char_count": total_chars,
            "paragraph_count": len(paragraphs),
            "avg_paragraph_len": round(avg_para_len, 1),
            "heading_count": len(headings),
            "number_token_count": len(numbers),
            "quote_count": len(quotes),
            "list_item_count": len(lists),
            "has_table": has_table,
            "link_count": len(links),
        },
        "cliche_hits": cliche_hits,
        "suggestions": suggestions,
    }
