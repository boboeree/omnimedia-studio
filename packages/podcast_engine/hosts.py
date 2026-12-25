"""Dual-host persona registry, voice profiles, and anti-cliché dialogue sanitizer for Podcast Engine."""

from __future__ import annotations

import re
from typing import Any

from packages.core.config import CLICHE_PHRASES, FORBIDDEN_WORDS

PODCAST_HOSTS: dict[str, dict[str, Any]] = {
    "aze": {
        "id": "aze",
        "name": "阿泽",
        "role": "深度行业分析师",
        "voice": "zh-CN-YunxiNeural",
        "gender": "male",
        "espeak_voice": "cmn",
        "espeak_pitch": 40,
        "tone_base_hz": 172.0,
        "accent_hex": "#E34D1C",
        "accent_rgb": [227, 77, 28],
        "badge": "一线架构与成本算账",
        "bio": "深耕 AI 工程架构与真实投入产出账单，习惯拿一手测试数据、延迟和单次调用成本说话。",
    },
    "zhixia": {
        "id": "zhixia",
        "name": "知夏",
        "role": "犀利受众嘴替",
        "voice": "zh-CN-XiaoxiaoNeural",
        "gender": "female",
        "espeak_voice": "cmn+f3",
        "espeak_pitch": 64,
        "tone_base_hz": 238.0,
        "accent_hex": "#1D8559",
        "accent_rgb": [29, 133, 89],
        "badge": "反黑话追问与实操检验",
        "bio": "敏锐挑剔的实战派听众代表，专门打断行业黑话，追问“那普通人怎么用？真不是噱头吗？”，逼出可执行结论。",
    },
}

_CLICHE_REPLACEMENTS: dict[str, str] = {
    "说白了": "直接看账面",
    "意味着什么": "带来哪些变化",
    "这意味着": "直接结果是",
    "本质上": "拆到最后",
    "不可否认": "实测下来",
    "综上所述": "聊到这儿",
    "总的来说": "整体看下来",
    "总而言之": "合在一起看",
    "值得注意的是": "有个细节很关键",
    "不难发现": "对比就能看到",
    "随着AI的发展": "这两年工具迭代下来",
    "在当今时代": "放在现在的工作流里",
    "赋能": "提效",
    "抓手": "切入点",
    "闭环": "完整流程",
    "组合拳": "配套打法",
    "底层逻辑": "核心机制",
    "降本增效": "省钱省时间",
    "颠覆性": "大幅改变格局",
    "划时代": "关键转折",
    "里程碑": "重要节点",
}


def get_podcast_hosts() -> list[dict[str, Any]]:
    """Return canonical dual-host profile metadata list."""
    return [dict(PODCAST_HOSTS["aze"]), dict(PODCAST_HOSTS["zhixia"])]


def resolve_host(speaker_raw: str | None, turn_index: int = 0) -> dict[str, Any]:
    """Normalize arbitrary speaker name/ID ('Host A', '阿泽', 'zhixia', etc.) into a canonical host dict."""
    token = (speaker_raw or "").strip().lower()
    if any(k in token for k in ("知夏", "zhixia", "host b", "host_b", "xiaoxiao", "speaker b", "女")):
        return dict(PODCAST_HOSTS["zhixia"])
    if any(k in token for k in ("阿泽", "aze", "host a", "host_a", "yunxi", "speaker a", "男")):
        return dict(PODCAST_HOSTS["aze"])
    default_key = "aze" if (int(turn_index) % 2 == 0) else "zhixia"
    return dict(PODCAST_HOSTS[default_key])


def clean_conversational_line(text: str) -> str:
    """Strip speaker prefixes, Markdown formatting, clichés, and ad-law forbidden words for natural TTS."""
    line = (text or "").strip()
    # Remove leading speaker tags if an LLM included "阿泽：" or "**Host A**:" inside text
    line = re.sub(
        r"^(?:\*+)?(?:阿泽|知夏|Host\s*[AB]|主持人[AB甲乙])\s*(?:\*+)?\s*[：:]\s*",
        "",
        line,
        flags=re.IGNORECASE,
    )
    # Strip markdown bold/code/links while keeping readable labels
    line = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", line)
    line = re.sub(r"[`*_#>~]+", "", line)
    line = re.sub(r"\s+", " ", line).strip()

    for phrase, repl in _CLICHE_REPLACEMENTS.items():
        if phrase in line:
            line = line.replace(phrase, repl)
    for phrase in CLICHE_PHRASES:
        if phrase in line and phrase not in _CLICHE_REPLACEMENTS:
            line = line.replace(phrase, "")
    for bad in FORBIDDEN_WORDS:
        if bad in line:
            line = line.replace(bad, "头部水准")

    line = re.sub(r"[，,]{2,}", "，", line)
    return line.strip()
