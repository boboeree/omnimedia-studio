"""One-Click Creator Scenario Presets & Editorial Angle Catalog for Autopilot Engine."""

from __future__ import annotations

from typing import Any

AUTOPILOT_ANGLES: dict[str, dict[str, str]] = {
    "contrarian": {
        "id": "contrarian",
        "label": "反常识拆解视角",
        "directive": "先戳破大众跟风误区，用真实成本与技术瓶颈给出反共识但经得起推敲的结论。",
    },
    "analytical": {
        "id": "analytical",
        "label": "硬核纵横研报视角",
        "directive": "按技术演进时间线与横向竞品指标矩阵展开，突出一手基准数据与边界条件。",
    },
    "practical_roi": {
        "id": "practical_roi",
        "label": "商业算账与落地 SOP",
        "directive": "聚焦投入产出账本（省多少工时、降多少成本）与明天就能照抄的 4 步实操清单。",
    },
    "debate": {
        "id": "debate",
        "label": "多方交锋碰撞视角",
        "directive": "呈现乐观派与挑剔实战派的正面交锋，在追问与反驳中逼出高含金量判断。",
    },
}

AUTOPILOT_PRESETS: list[dict[str, Any]] = [
    {
        "id": "hot_trend_full_pack",
        "name": "追今日热榜一键出全套",
        "icon": "🔥",
        "badge": "热榜全链路",
        "tagline": "自动锁定高热议题 → 三专家深研 → 公众号长文+数据图+小红书卡 → 竖屏成片+剪映草稿+五端包",
        "description": (
            "从全网热榜（或指定热搜词）出发，经过 STORM 三角色交叉核验，"
            "一次交付深度图文、实测对比图、3:4 多图卡、9:16 口播视频、剪映可编辑工程及五端合规包。"
        ),
        "defaults": {
            "mode": "trend",
            "angle": "contrarian",
            "video_mode": "single",
            "target_platform": "douyin",
            "export_jianying": True,
            "create_calendar": True,
        },
        "deliverables": ["STORM 纵横档案", "公众号长文+对比图", "小红书 3:4 卡片组", "9:16 多轨成片", "剪映草稿+五端包"],
    },
    {
        "id": "daily_aihot_brief_pack",
        "name": "今日 AIHOT 早报成文成片",
        "icon": "🤖",
        "badge": "AI 情报早报",
        "tagline": "精选高分一手 AI 情报 → 架构与商业双维解读 → 深度长文+雷达图 → 16:9 横屏解说成片",
        "description": (
            "自动提取 AI 情报库最新高分信源，由技术架构师与商业主理人联合拆解，"
            "生成带外链角标的公众号文章、六维雷达图、B站章节横屏视频与剪映工程包。"
        ),
        "defaults": {
            "mode": "aihot",
            "angle": "analytical",
            "video_mode": "single",
            "target_platform": "bilibili",
            "export_jianying": True,
            "create_calendar": True,
        },
        "deliverables": ["一手 AI 情报档案", "深度解读+六维雷达图", "小红书速览卡", "16:9 章节视频", "剪映草稿+五端包"],
    },
    {
        "id": "url_viral_clone_pack",
        "name": "粘贴爆款链接拆骨换肉",
        "icon": "🧬",
        "badge": "爆款高原创重构",
        "tagline": "输入任意网页/公众号链接 → 抽取正文与钩子骨架 → 注入新证据与对比图 → 全套原创交付",
        "description": (
            "抓取目标文章正文并拆解其叙事节奏，结合本地情报库注入全新事实论据与 SOP 流程图，"
            "产出高原创度图文、金句海报、短视频与五端分发包。"
        ),
        "defaults": {
            "mode": "url",
            "angle": "practical_roi",
            "video_mode": "single",
            "target_platform": "xiaohongshu",
            "export_jianying": True,
            "create_calendar": True,
        },
        "deliverables": ["网页拆解+新证据档案", "高原创长文+SOP图", "金句海报+3:4卡片", "口播短视频", "剪映草稿+五端包"],
    },
    {
        "id": "dual_host_podcast_pack",
        "name": "一句话生成双人对话播客",
        "icon": "🎙️",
        "badge": "阿泽 × 知夏对谈",
        "tagline": "输入一句话选题 → 三视角争议提纲 → 深度图文+金句卡 → 双主播对谈播客音频&动态视频",
        "description": (
            "将任意选题转化为行业分析师「阿泽」与犀利提问者「知夏」的多轮碰撞播客，"
            "同步生成配套公众号深度文、金句分享海报、剪映多轨草稿与五端合规包。"
        ),
        "defaults": {
            "mode": "topic",
            "angle": "debate",
            "video_mode": "podcast",
            "target_platform": "wechat_channels",
            "export_jianying": True,
            "create_calendar": True,
        },
        "deliverables": ["STORM 交锋提纲", "配套公众号深度稿", "杂志级金句海报", "双人播客 MP3+MP4", "剪映草稿+五端包"],
    },
]

_PRESET_ALIASES: dict[str, str] = {
    "hot_trend": "hot_trend_full_pack",
    "daily_aihot_brief": "daily_aihot_brief_pack",
    "url_viral_clone": "url_viral_clone_pack",
    "dual_host_podcast": "dual_host_podcast_pack",
}


def list_autopilot_presets() -> list[dict[str, Any]]:
    """Return the 4 one-click Autopilot creator scenario presets."""
    return [dict(item, defaults=dict(item["defaults"])) for item in AUTOPILOT_PRESETS]


def get_preset_by_id(preset_id: str) -> dict[str, Any] | None:
    """Lookup a preset by canonical ID or shorthand alias."""
    key = _PRESET_ALIASES.get((preset_id or "").strip(), (preset_id or "").strip())
    for item in AUTOPILOT_PRESETS:
        if item["id"] == key:
            return dict(item, defaults=dict(item["defaults"]))
    return None


def resolve_autopilot_params(
    mode: str = "topic",
    query_or_url: str = "",
    trend_id: int = 0,
    aihot_item_id: int = 0,
    angle: str = "contrarian",
    video_mode: str = "single",
    target_platform: str = "douyin",
    export_jianying: bool = True,
    create_calendar: bool = True,
    preset_id: str = "",
) -> dict[str, Any]:
    """Normalize raw parameters and apply preset defaults if mode or preset_id names a preset."""
    preset = get_preset_by_id(preset_id) or get_preset_by_id(mode)
    eff_mode = (mode or "topic").strip().lower()
    defaults = preset["defaults"] if preset else {}

    if preset and eff_mode in (preset["id"], _PRESET_ALIASES):
        eff_mode = str(defaults.get("mode", "topic"))
    elif preset and preset_id:
        if not mode or mode == "topic":
            eff_mode = str(defaults.get("mode", "topic"))

    clean_input = (query_or_url or "").strip()
    if clean_input.startswith(("http://", "https://")) and eff_mode == "topic":
        eff_mode = "url"
    elif int(trend_id or 0) > 0 and eff_mode == "topic" and not clean_input:
        eff_mode = "trend"
    elif int(aihot_item_id or 0) > 0 and eff_mode == "topic" and not clean_input:
        eff_mode = "aihot"

    if eff_mode not in ("topic", "trend", "aihot", "url"):
        eff_mode = str(defaults.get("mode", "topic"))

    eff_angle = (angle or defaults.get("angle") or "contrarian").strip()
    if eff_angle not in AUTOPILOT_ANGLES:
        eff_angle = "contrarian"

    eff_video_mode = (video_mode or defaults.get("video_mode") or "single").strip().lower()
    if preset and video_mode == "single" and defaults.get("video_mode") == "podcast" and (
        preset_id == "dual_host_podcast_pack" or mode in ("dual_host_podcast_pack", "dual_host_podcast")
    ):
        eff_video_mode = "podcast"
    if eff_video_mode not in ("single", "podcast"):
        eff_video_mode = "single"

    eff_platform = (target_platform or defaults.get("target_platform") or "douyin").strip().lower()
    if eff_platform not in ("douyin", "bilibili", "xiaohongshu", "wechat_channels", "wechat_mp"):
        eff_platform = "douyin"

    return {
        "preset_id": preset["id"] if preset else "",
        "mode": eff_mode,
        "query_or_url": clean_input,
        "trend_id": int(trend_id or 0),
        "aihot_item_id": int(aihot_item_id or 0),
        "angle": eff_angle,
        "angle_meta": AUTOPILOT_ANGLES[eff_angle],
        "video_mode": eff_video_mode,
        "target_platform": eff_platform,
        "export_jianying": bool(export_jianying),
        "create_calendar": bool(create_calendar),
    }
