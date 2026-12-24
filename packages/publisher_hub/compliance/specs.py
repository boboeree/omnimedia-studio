"""Platform compliance specifications for wechat_mp, xiaohongshu, douyin, wechat_channels, and bilibili."""

from __future__ import annotations

from copy import deepcopy
from typing import Any

from packages.core.config import PLATFORM_SPECS

PLATFORM_ORDER: tuple[str, ...] = (
    "wechat_mp",
    "xiaohongshu",
    "douyin",
    "wechat_channels",
    "bilibili",
)

# Forbidden punctuation in WeChat Channels 6-16 char short title.
WECHAT_CHANNELS_FORBIDDEN_CHARS: str = str(
    (PLATFORM_SPECS.get("wechat_channels") or {}).get(
        "short_title_forbidden_chars",
        "!?！？。，,;；:：\"'“”‘’()（）[]【】<>《》/\\|@#$%^&*~`",
    )
)

# Common Bilibili partition TIDs for AI/tech/creator videos.
BILIBILI_PARTITIONS: dict[int, str] = {
    231: "科技 · 计算机技术",
    230: "科技 · 软件应用",
    95: "科技 · 数码",
    208: "知识 · 校园学习",
    207: "知识 · 财经商业",
    124: "知识 · 社科·法律·心理",
    160: "生活 · 日常",
    182: "影视 · 影视杂谈",
}

FORBIDDEN_REPLACEMENTS: dict[str, str] = {
    "国家级认证": "专业评测",
    "国家级": "行业级",
    "世界级": "国际化",
    "全球第一": "全球领先",
    "全网第一": "表现突出",
    "行业第一": "行业前列",
    "史上最强": "实力出众",
    "最强": "很强",
    "最好": "更合适",
    "最佳": "优选",
    "最优": "更优",
    "最大": "较大",
    "唯一": "少见",
    "顶级": "高水准",
    "极致": "扎实",
    "绝对": "大概率",
    "永久": "长期",
    "万能": "通用",
    "100%有效": "实测有效",
    "百分百": "高度",
    "稳赚不赔": "降低试错成本",
    "躺赚": "提升效率",
    "暴富": "增收",
    "必火": "更具传播潜力",
    "零风险": "低风险",
    "包教包会": "步骤清晰",
    "包过": "提升通过率",
    "秒杀全网": "竞争力突出",
    "全网最低": "性价比突出",
    "独家秘方": "实战方法",
    "治愈": "改善",
    "根治": "缓解",
    "药到病除": "见效快",
}


def get_platform_specs() -> dict[str, dict[str, Any]]:
    """Return a deep copy of all 5 platform specifications enriched with partition catalog."""
    specs: dict[str, dict[str, Any]] = {}
    for key in PLATFORM_ORDER:
        base = deepcopy(PLATFORM_SPECS.get(key, {}))
        base["key"] = key
        if key == "bilibili":
            base["partitions"] = [{"tid": tid, "name": name} for tid, name in BILIBILI_PARTITIONS.items()]
        specs[key] = base
    return specs


def get_platform_spec(platform: str) -> dict[str, Any]:
    all_specs = get_platform_specs()
    if platform in all_specs:
        return all_specs[platform]
    raise ValueError(f"Unsupported platform: {platform}")
