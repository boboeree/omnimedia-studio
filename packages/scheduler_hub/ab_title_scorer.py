"""Title A/B CTR & Hook Virality Scorer and 4-Archetype High-CTR Variant Generator."""

from __future__ import annotations

import re
from typing import Any

from packages.core.config import (
    AIHOT_ENTITIES,
    CLICHE_PHRASES,
    EXTENDED_PLATFORM_SPECS,
    FORBIDDEN_WORDS,
)
from packages.core.llm_router import call_llm

TITLE_ARCHETYPES: tuple[dict[str, str], ...] = (
    {
        "key": "contrarian",
        "name": "悬念反常识型",
        "formula": "打破行业惯性认知 + 抛出真实结果反差，制造好奇心缺口",
    },
    {
        "key": "numeric_ledger",
        "name": "数字账单型",
        "formula": "具体时间/金钱/效率倍数锚点 + 可复现结论，降低阅读不确定性",
    },
    {
        "key": "identity_pain",
        "name": "身份痛点型",
        "formula": "精准点名目标人群高频卡点 + 避坑止损动作，触发强代入感",
    },
    {
        "key": "comparison_test",
        "name": "对比实测型",
        "formula": "新旧方案/横评实测正面交锋 + 一手踩坑数据，强化可信度",
    },
)

_CURIOSITY_MARKERS = (
    "为什么",
    "真相",
    "却",
    "反而",
    "别再",
    "被低估",
    "看懂",
    "背后",
    "其实",
    "居然",
    "到底",
    "没想到",
    "换掉",
    "反常识",
    "误区",
    "秘密",
    "复盘",
    "拆解",
)

_IDENTITY_PAIN_MARKERS = (
    "普通人",
    "打工人",
    "独立开发",
    "自媒体",
    "创作者",
    "团队",
    "一人公司",
    "程序员",
    "运营",
    "做号",
    "日更",
    "老板",
    "新手",
    "避坑",
    "踩坑",
    "省下",
    "卡点",
    "焦虑",
    "手把手",
    "实测",
    "横评",
    "对比",
)

_SHOCK_CLICKBAIT_WORDS = (
    "震惊",
    "惊呆了",
    "不转不是",
    "删前速看",
    "刚刚突发",
    "全完了",
    "彻底凉了",
    "吓尿",
    "99%的人不知道",
    "不看后悔一辈子",
    "绝密流出",
)

_NUMERIC_UNIT_RE = re.compile(
    r"(?:\d+(?:\.\d+)?\s*(?:%|倍|万|亿|元|块|刀|小时|分钟|秒|天|周|个月|年|篇|条|款|步|个|次|w|W|k|K))|(?:\d+\s*[xX×])"
)
_ANY_NUMBER_RE = re.compile(r"\d+|[一二三四五六七八九十百千万两半]+(?:倍|天|步|个|条|次|小时|分钟|万|元)")

_PLATFORM_SWEET_SPOTS: dict[str, tuple[int, int, float]] = {
    "wechat_mp": (14, 32, 4.2),
    "xiaohongshu": (10, 20, 6.8),
    "douyin": (10, 26, 5.6),
    "wechat_channels": (6, 16, 4.9),
    "bilibili": (14, 36, 5.4),
    "kuaishou": (8, 24, 6.1),
    "zhihu_column": (12, 30, 3.9),
}


def _collect_entity_aliases() -> tuple[str, ...]:
    aliases: list[str] = []
    for meta in AIHOT_ENTITIES.values():
        for alias in meta.get("aliases", []):
            if alias and alias not in aliases:
                aliases.append(str(alias))
    return tuple(aliases)


_ENTITY_ALIASES = _collect_entity_aliases()


def _resolve_platform_spec(platform: str) -> dict[str, Any]:
    key = str(platform or "wechat_mp").strip().lower()
    return EXTENDED_PLATFORM_SPECS.get(key, EXTENDED_PLATFORM_SPECS["wechat_mp"])


def _score_single_title(title: str, platform: str, topic: str = "") -> dict[str, Any]:
    clean = str(title or "").strip()
    spec = _resolve_platform_spec(platform)
    plat_key = str(spec["key"])
    char_len = len(clean)

    title_min = int(spec.get("short_title_min") or spec.get("title_min") or 4)
    title_max = int(spec.get("short_title_max") or spec.get("title_max") or 64)
    sweet_min, sweet_max, base_ctr = _PLATFORM_SWEET_SPOTS.get(plat_key, (12, 30, 4.5))

    strengths: list[str] = []
    suggestions: list[str] = []

    if not clean:
        return {
            "title": "",
            "char_count": 0,
            "platform": plat_key,
            "overall_score": 0.0,
            "estimated_ctr_pct": 0.5,
            "grade": "D",
            "compliant": False,
            "dimensions": {
                "curiosity": 0,
                "specificity": 0,
                "emotional_resonance": 0,
                "platform_length_safety": 0,
                "anti_clickbait_compliance": 0,
            },
            "forbidden_hits": [],
            "cliche_hits": [],
            "strengths": [],
            "suggestions": ["标题为空，请输入有效候选标题"],
        }

    # 1. Curiosity & Hook Tension (0..100)
    curiosity = 52
    matched_curiosity = [m for m in _CURIOSITY_MARKERS if m in clean]
    if matched_curiosity:
        curiosity += min(28, 14 + 7 * len(matched_curiosity))
        strengths.append(f"含反差/悬念钩子（{'/'.join(matched_curiosity[:2])}）")
    if "？" in clean or "?" in clean or "：" in clean or ":" in clean or "｜" in clean:
        curiosity += 10
    if any(w in clean for w in ("对比", "vs", "VS", "还是", "从", "到")):
        curiosity += 10
    if curiosity < 65:
        suggestions.append("可加入结果反差或具体冲突点（如「却」「反而」「为什么」）拉开好奇心缺口")
    curiosity = max(0, min(100, curiosity))

    # 2. Specificity & Numeric / Entity Anchors (0..100)
    specificity = 46
    unit_nums = _NUMERIC_UNIT_RE.findall(clean)
    any_nums = _ANY_NUMBER_RE.findall(clean)
    if unit_nums:
        specificity += min(32, 20 + 6 * len(unit_nums))
        strengths.append(f"带量化账单锚点（{unit_nums[0].strip()}）")
    elif any_nums:
        specificity += 16
        strengths.append("包含数字锚点提升确定性")
    else:
        suggestions.append("建议补充具体数字（耗时/成本/倍数/样本数）增强信息颗粒度")

    matched_entities = [a for a in _ENTITY_ALIASES if a.lower() in clean.lower()]
    if matched_entities:
        specificity += 14
        strengths.append(f"锚定明确技术/品牌实体（{matched_entities[0]}）")
    elif topic:
        topic_tokens = [tok for tok in re.split(r"[\s,，、/|-]+", topic.strip()) if len(tok) >= 2]
        if any(tok.lower() in clean.lower() for tok in topic_tokens[:4]):
            specificity += 10
    if any(k in clean for k in ("API", "工作流", "流水线", "脚本", "草稿", "成本", "实测", "开源", "本地")):
        specificity += 10
    specificity = max(0, min(100, specificity))

    # 3. Emotional Resonance & Audience Identity (0..100)
    resonance = 48
    matched_identity = [m for m in _IDENTITY_PAIN_MARKERS if m in clean]
    if matched_identity:
        resonance += min(36, 16 + 8 * len(matched_identity))
        strengths.append(f"直击受众身份或场景痛点（{'/'.join(matched_identity[:2])}）")
    if any(p in clean for p in ("你", "我们", "我用", "我把", "亲测", "一人")):
        resonance += 12
    if resonance < 62:
        suggestions.append("可点名目标读者身份或直接收益（如「省下 3 小时」「一人团队避坑」）")
    resonance = max(0, min(100, resonance))

    # 4. Platform Length & Formatting Safety (0..100)
    length_safety = 100
    if char_len < title_min:
        deficit = title_min - char_len
        length_safety = max(20, 70 - deficit * 12)
        suggestions.append(f"{spec['name']}标题偏短（当前 {char_len} 字，建议 ≥{title_min} 字）")
    elif char_len > title_max:
        overflow = char_len - title_max
        length_safety = max(10, 55 - overflow * 6)
        suggestions.append(f"超出{spec['name']}上限（当前 {char_len} 字 > 上限 {title_max} 字），将被截断或拒审")
    elif sweet_min <= char_len <= sweet_max:
        length_safety = 98
        strengths.append(f"字数精准落在{spec['name']}黄金完读区间（{char_len} 字）")
    else:
        length_safety = 84

    forbidden_punct_str = str(spec.get("short_title_forbidden_chars") or "")
    if plat_key == "wechat_channels" and forbidden_punct_str:
        bad_chars = sorted({ch for ch in clean if ch in forbidden_punct_str})
        if bad_chars:
            length_safety = max(25, length_safety - 30)
            suggestions.append(f"视频号短标题禁用特殊标点（需移除：{''.join(bad_chars[:5])}）")

    # 5. Anti-Clickbait & Advertising Law Compliance (0..100)
    compliance_score = 98
    forbidden_hits = [w for w in FORBIDDEN_WORDS if w in clean]
    cliche_hits = [w for w in CLICHE_PHRASES if w in clean]
    shock_hits = [w for w in _SHOCK_CLICKBAIT_WORDS if w in clean]

    if forbidden_hits:
        compliance_score -= min(65, 35 + 15 * len(forbidden_hits))
        suggestions.append(f"触发广告法/平台极限违禁词（{'、'.join(forbidden_hits)}），必须替换")
    if cliche_hits:
        compliance_score -= min(35, 14 * len(cliche_hits))
        suggestions.append(f"含高 AI 味套话（{'、'.join(cliche_hits)}），建议改为大白话事实")
    if shock_hits:
        compliance_score -= min(40, 20 * len(shock_hits))
        suggestions.append(f"含低质震惊体标题党词汇（{'、'.join(shock_hits)}），易被平台限流")
    if clean.count("！") + clean.count("!") >= 2 or clean.count("？") + clean.count("?") >= 3:
        compliance_score -= 15
        suggestions.append("感叹号/问号堆叠过多，建议克制标点增强专业感")

    compliance_score = max(5, min(100, compliance_score))
    is_compliant = len(forbidden_hits) == 0 and char_len <= title_max and char_len >= title_min

    # Weighted Overall Virality Score
    overall = round(
        curiosity * 0.24
        + specificity * 0.24
        + resonance * 0.18
        + length_safety * 0.17
        + compliance_score * 0.17,
        1,
    )

    # Calibrated CTR prediction (%)
    ctr_multiplier = 0.45 + (overall / 100.0) * 1.35
    if not is_compliant:
        ctr_multiplier *= 0.72
    estimated_ctr = round(max(0.8, min(16.5, base_ctr * ctr_multiplier)), 2)

    if overall >= 86 and is_compliant:
        grade = "S"
    elif overall >= 76 and is_compliant:
        grade = "A"
    elif overall >= 64:
        grade = "B"
    else:
        grade = "C"

    return {
        "title": clean,
        "char_count": char_len,
        "platform": plat_key,
        "platform_name": spec["name"],
        "platform_limit": {"min": title_min, "max": title_max, "sweet_spot": [sweet_min, sweet_max]},
        "overall_score": overall,
        "score": overall,
        "estimated_ctr_pct": estimated_ctr,
        "grade": grade,
        "compliant": is_compliant,
        "dimensions": {
            "curiosity": curiosity,
            "specificity": specificity,
            "emotional_resonance": resonance,
            "platform_length_safety": length_safety,
            "anti_clickbait_compliance": compliance_score,
        },
        "forbidden_hits": forbidden_hits,
        "cliche_hits": cliche_hits,
        "strengths": strengths[:4],
        "suggestions": suggestions[:4],
    }


def score_ab_titles(
    titles: list[str] | tuple[str, ...],
    platform: str = "wechat_mp",
    topic: str = "",
) -> dict[str, Any]:
    """Evaluate 2-5 candidate titles across 5 CTR & compliance dimensions and declare the A/B winner."""
    if isinstance(titles, str):
        raw_list = [line.strip() for line in titles.splitlines() if line.strip()]
    elif isinstance(titles, (list, tuple)):
        raw_list = [str(t).strip() for t in titles if str(t).strip()]
    else:
        raw_list = []

    if not raw_list:
        raise ValueError("请至少提供 1 个待评测标题 (titles list cannot be empty)")

    spec = _resolve_platform_spec(platform)
    evaluated = [_score_single_title(t, platform=spec["key"], topic=topic) for t in raw_list[:10]]
    for idx, item in enumerate(evaluated):
        item["index"] = idx
        item["variant_label"] = f"方案 {chr(65 + idx)}"

    ranked = sorted(
        evaluated,
        key=lambda x: (1 if x["compliant"] else 0, x["overall_score"], x["estimated_ctr_pct"]),
        reverse=True,
    )
    for rank_pos, item in enumerate(ranked, start=1):
        item["rank"] = rank_pos
        item["is_winner"] = rank_pos == 1

    winner = ranked[0]
    runner_up = ranked[1] if len(ranked) > 1 else None
    lift_pct = 0.0
    if runner_up and runner_up["estimated_ctr_pct"] > 0:
        lift_pct = round(
            ((winner["estimated_ctr_pct"] - runner_up["estimated_ctr_pct"]) / runner_up["estimated_ctr_pct"]) * 100.0,
            1,
        )

    reason_parts = winner["strengths"][:2] or ["字数与合规度表现均衡"]
    recommendation = (
        f"推荐采用 {winner['variant_label']}「{winner['title']}」（综合 {winner['overall_score']} 分，"
        f"预估点击率 {winner['estimated_ctr_pct']}%）：{'；'.join(reason_parts)}。"
    )

    return {
        "platform": spec["key"],
        "platform_name": spec["name"],
        "topic": topic,
        "candidate_count": len(evaluated),
        "winner_index": winner["index"],
        "winner_title": winner["title"],
        "winner_score": winner["overall_score"],
        "winner_estimated_ctr_pct": winner["estimated_ctr_pct"],
        "lift_vs_runner_up_pct": lift_pct,
        "recommendation": recommendation,
        "winner": winner,
        "candidates": evaluated,
        "ranking": ranked,
    }


def _sanitize_title_for_platform(raw_title: str, platform: str) -> str:
    cleaned = str(raw_title or "").strip().strip("\"'“”‘’")
    for bad in FORBIDDEN_WORDS:
        if bad in cleaned:
            cleaned = cleaned.replace(bad, "主力" if "最" in bad or "第一" in bad else "高口碑")
    for cliche in CLICHE_PHRASES:
        if cliche in cleaned:
            cleaned = cleaned.replace(cliche, "")

    spec = _resolve_platform_spec(platform)
    plat_key = str(spec["key"])

    if plat_key == "wechat_channels":
        forbidden_chars = str(spec.get("short_title_forbidden_chars") or "")
        cleaned = "".join(" " if ch in forbidden_chars else ch for ch in cleaned)
        cleaned = re.sub(r"\s+", " ", cleaned).strip()
        max_len = int(spec.get("short_title_max") or 16)
        if len(cleaned) > max_len:
            cleaned = cleaned[:max_len].rstrip()
        return cleaned

    max_len = int(spec.get("title_max") or 64)
    if len(cleaned) > max_len:
        cleaned = cleaned[:max_len].rstrip("，,、：:；; ")
    return cleaned


def _extract_core_subject(topic: str) -> str:
    raw = re.sub(r"\s+", " ", str(topic or "").strip())
    if not raw:
        return "AI自动化工作流"
    # Keep concise core noun phrase for tight platforms like Xiaohongshu / WeChat Channels
    parts = re.split(r"[：:｜|，,。！？!?—\-]+", raw)
    primary = next((p.strip() for p in parts if len(p.strip()) >= 2), raw)
    return primary[:18]


def _build_deterministic_variants(topic: str, platform: str, key_points_text: str = "") -> list[dict[str, str]]:
    spec = _resolve_platform_spec(platform)
    plat_key = str(spec["key"])
    subject = _extract_core_subject(topic)

    # Extract any concrete metric mentioned in topic or key_points
    metric_match = _NUMERIC_UNIT_RE.search(f"{topic} {key_points_text}")
    metric = metric_match.group(0).strip() if metric_match else "3小时"

    if plat_key == "xiaohongshu":
        # Strict <= 20 chars
        short_subj = subject[:7]
        templates = [
            ("contrarian", "悬念反常识型", f"别盲追{short_subj}，真相很反常识"),
            ("numeric_ledger", "数字账单型", f"实测{short_subj}：日省{metric}"),
            ("identity_pain", "身份痛点型", f"一人做号用{short_subj}少踩3坑"),
            ("comparison_test", "对比实测型", f"{short_subj}横评：新旧方案差4倍"),
        ]
    elif plat_key == "wechat_channels":
        # Strict 6-16 chars, no special punctuation
        short_subj = re.sub(r"[^\w\u4e00-\u9fff]", "", subject)[:6] or "AI流水线"
        templates = [
            ("contrarian", "悬念反常识型", f"别再用笨办法做{short_subj}"),
            ("numeric_ledger", "数字账单型", f"{short_subj}实测日省3小时"),
            ("identity_pain", "身份痛点型", f"普通人用{short_subj}避坑指南"),
            ("comparison_test", "对比实测型", f"{short_subj}新旧方案对比实测"),
        ]
    elif plat_key in ("douyin", "kuaishou"):
        # <= 30 chars, punchy 3-second spoken hook
        short_subj = subject[:10]
        templates = [
            ("contrarian", "悬念反常识型", f"为什么90%的人用不好{short_subj}？真相在这"),
            ("numeric_ledger", "数字账单型", f"把{short_subj}跑通后，每天省下{metric}成本减半"),
            ("identity_pain", "身份痛点型", f"一人团队做{short_subj}，先避开这3个隐形大坑"),
            ("comparison_test", "对比实测型", f"连测7天{short_subj}：手工流vs自动流差了4倍"),
        ]
    else:
        # WeChat MP / Bilibili / Zhihu Column (16-34 chars editorial precision)
        short_subj = subject[:14]
        templates = [
            ("contrarian", "悬念反常识型", f"大家都在吹{short_subj}，实测后我却发现了反常识真相"),
            ("numeric_ledger", "数字账单型", f"算完这笔账：用{short_subj}跑通日更，每周省下{metric}"),
            ("identity_pain", "身份痛点型", f"给独立创作者的{short_subj}避坑复盘：少走3个月弯路"),
            ("comparison_test", "对比实测型", f"横评对比3套{short_subj}方案：成本降70%的真实数据"),
        ]

    variants: list[dict[str, str]] = []
    for key, name, raw_text in templates:
        variants.append(
            {
                "archetype_key": key,
                "archetype": name,
                "title": _sanitize_title_for_platform(raw_text, plat_key),
            }
        )
    return variants


def generate_ab_titles(
    topic: str,
    platform: str = "wechat_mp",
    key_points: str | list[str] = "",
    persona: str = "",
) -> dict[str, Any]:
    """Generate 4 high-CTR A/B title variants [悬念反常识型 / 数字账单型 / 身份痛点型 / 对比实测型] and score them."""
    clean_topic = str(topic or "").strip()
    if not clean_topic:
        raise ValueError("生成 A/B 标题需要提供主题 (topic is required)")

    spec = _resolve_platform_spec(platform)
    plat_key = str(spec["key"])
    max_len = int(spec.get("short_title_max") or spec.get("title_max") or 64)
    kp_text = "；".join(str(x) for x in key_points) if isinstance(key_points, (list, tuple)) else str(key_points or "")

    prompt = (
        f"请围绕主题「{clean_topic}」为平台【{spec['name']}】（字数硬上限 {max_len} 字）生成 4 个高点击率且零标题党违禁词的中文 A/B 候选标题。\n"
        f"补充要点：{kp_text or '突出真实成本账、实测细节与受众获得感'}\n"
        f"人设语气：{persona or '一线实战创作者，直给数字和反差判断，禁用AI套话与极限词'}\n"
        "必须严格对应以下 4 种原型并返回 JSON 对象 {\"variants\": [{\"archetype_key\": \"...\", \"archetype\": \"...\", \"title\": \"...\"}]}：\n"
        "1. contrarian - 悬念反常识型\n"
        "2. numeric_ledger - 数字账单型\n"
        "3. identity_pain - 身份痛点型\n"
        "4. comparison_test - 对比实测型"
    )

    llm_data = call_llm(
        prompt=prompt,
        system_prompt="你是资深新媒体主编与增长实验专家，只输出合法 JSON，绝不使用广告法极限词（最强/第一/顶级/必火）和AI套话（赋能/闭环/抓手）。",
        json_mode=True,
        max_tokens=700,
    )

    raw_variants: list[dict[str, str]] = []
    if isinstance(llm_data, dict) and isinstance(llm_data.get("variants"), list):
        for idx, entry in enumerate(llm_data["variants"][:4]):
            if isinstance(entry, dict) and str(entry.get("title") or "").strip():
                arch_meta = TITLE_ARCHETYPES[min(idx, len(TITLE_ARCHETYPES) - 1)]
                raw_variants.append(
                    {
                        "archetype_key": str(entry.get("archetype_key") or arch_meta["key"]),
                        "archetype": str(entry.get("archetype") or arch_meta["name"]),
                        "title": _sanitize_title_for_platform(str(entry["title"]), plat_key),
                    }
                )

    if len(raw_variants) < 4:
        fallback_variants = _build_deterministic_variants(clean_topic, plat_key, kp_text)
        existing_keys = {v["archetype_key"] for v in raw_variants}
        for fb in fallback_variants:
            if len(raw_variants) >= 4:
                break
            if fb["archetype_key"] not in existing_keys:
                raw_variants.append(fb)

    scored = score_ab_titles([v["title"] for v in raw_variants], platform=plat_key, topic=clean_topic)

    # Attach archetype metadata onto each scored candidate
    arch_by_key = {a["key"]: a for a in TITLE_ARCHETYPES}
    for idx, candidate in enumerate(scored["candidates"]):
        meta = raw_variants[idx]
        arch_info = arch_by_key.get(meta["archetype_key"], TITLE_ARCHETYPES[idx % len(TITLE_ARCHETYPES)])
        candidate["archetype_key"] = meta["archetype_key"]
        candidate["archetype"] = meta["archetype"]
        candidate["formula"] = arch_info["formula"]

    scored["variants"] = scored["candidates"]
    scored["archetypes"] = list(TITLE_ARCHETYPES)
    return scored
