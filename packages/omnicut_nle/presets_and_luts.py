"""Built-in AE Motion Presets, Transition Catalog, FX Templates, and Cinema Color Grade LUT Presets."""

from __future__ import annotations

from typing import Any

# ---------------------------------------------------------------------------
# 1. Built-in AE Keyframe Motion Presets (5 Flagship Presets)
# ---------------------------------------------------------------------------

AE_MOTION_PRESETS: dict[str, dict[str, Any]] = {
    "ken_burns_push": {
        "id": "ken_burns_push",
        "name": "希区柯克缓推 (Ken Burns Push)",
        "category": "camera_move",
        "description": "从 1.00x 平滑推进至 1.12x，三次贝塞尔缓入缓出，赋予静态图卡或口播镜头电影呼吸感。",
        "target_tracks": ["V1", "V2"],
        "build_keyframes": lambda dur: [
            {"property": "scale", "t": 0.0, "time_sec": 0.0, "value": 1.0, "easing": "ease_in_out", "bezier": [0.42, 0.0, 0.58, 1.0]},
            {"property": "scale", "t": round(max(0.5, dur), 3), "time_sec": round(max(0.5, dur), 3), "value": 1.12, "easing": "ease_in_out", "bezier": [0.42, 0.0, 0.58, 1.0]},
            {"property": "y", "t": 0.0, "time_sec": 0.0, "value": 0.0, "easing": "ease_in_out", "bezier": [0.42, 0.0, 0.58, 1.0]},
            {"property": "y", "t": round(max(0.5, dur), 3), "time_sec": round(max(0.5, dur), 3), "value": -0.02, "easing": "ease_in_out", "bezier": [0.42, 0.0, 0.58, 1.0]},
        ],
    },
    "spring_pop_in": {
        "id": "spring_pop_in",
        "name": "弹簧Q弹卡点弹出 (Spring Pop-In)",
        "category": "entrance",
        "description": "0.42 秒内从 0.72x 欠阻尼弹簧回弹至 1.00x 并伴随透明度渐显，适合数据图表卡与金句卡入场。",
        "target_tracks": ["V1", "V2", "FX"],
        "build_keyframes": lambda dur: [
            {"property": "scale", "t": 0.0, "time_sec": 0.0, "value": 0.72, "easing": "spring_overshoot", "bezier": [0.34, 1.56, 0.64, 1.0]},
            {"property": "scale", "t": round(min(0.45, max(0.2, dur * 0.35)), 3), "time_sec": round(min(0.45, max(0.2, dur * 0.35)), 3), "value": 1.0, "easing": "spring_overshoot", "bezier": [0.34, 1.56, 0.64, 1.0]},
            {"property": "opacity", "t": 0.0, "time_sec": 0.0, "value": 0.15, "easing": "ease_out", "bezier": [0.0, 0.0, 0.58, 1.0]},
            {"property": "opacity", "t": round(min(0.28, max(0.15, dur * 0.25)), 3), "time_sec": round(min(0.28, max(0.15, dur * 0.25)), 3), "value": 1.0, "easing": "ease_out", "bezier": [0.0, 0.0, 0.58, 1.0]},
        ],
    },
    "slide_lower_third": {
        "id": "slide_lower_third",
        "name": "新闻条丝滑侧滑入场 (Lower-Third Slide)",
        "category": "motion_graphics",
        "description": "从左侧滑入并带急停减速度（cubic-bezier 0.22, 1.0, 0.36, 1.0），结尾优雅滑出。",
        "target_tracks": ["FX", "V2"],
        "build_keyframes": lambda dur: [
            {"property": "x", "t": 0.0, "time_sec": 0.0, "value": -0.35, "easing": "cubic_bezier", "bezier": [0.22, 1.0, 0.36, 1.0]},
            {"property": "x", "t": 0.38, "time_sec": 0.38, "value": 0.0, "easing": "cubic_bezier", "bezier": [0.22, 1.0, 0.36, 1.0]},
            {"property": "x", "t": round(max(0.6, dur - 0.35), 3), "time_sec": round(max(0.6, dur - 0.35), 3), "value": 0.0, "easing": "ease_in", "bezier": [0.42, 0.0, 1.0, 1.0]},
            {"property": "x", "t": round(max(0.8, dur), 3), "time_sec": round(max(0.8, dur), 3), "value": -0.25, "easing": "ease_in", "bezier": [0.42, 0.0, 1.0, 1.0]},
        ],
    },
    "dramatic_zoom_punch": {
        "id": "dramatic_zoom_punch",
        "name": "黄金3秒暴击急推 (Zoom Punch)",
        "category": "hook_emphasis",
        "description": "开场 0.35 秒快速冲击放大至 1.16x 后缓慢回落至 1.04x，专为抖音前 3 秒钩子镜头设计。",
        "target_tracks": ["V1"],
        "build_keyframes": lambda dur: [
            {"property": "scale", "t": 0.0, "time_sec": 0.0, "value": 1.0, "easing": "cubic_bezier", "bezier": [0.16, 1.0, 0.3, 1.0]},
            {"property": "scale", "t": round(min(0.36, max(0.18, dur * 0.25)), 3), "time_sec": round(min(0.36, max(0.18, dur * 0.25)), 3), "value": 1.16, "easing": "cubic_bezier", "bezier": [0.16, 1.0, 0.3, 1.0]},
            {"property": "scale", "t": round(max(0.6, dur), 3), "time_sec": round(max(0.6, dur), 3), "value": 1.04, "easing": "ease_out", "bezier": [0.0, 0.0, 0.58, 1.0]},
        ],
    },
    "floating_pip": {
        "id": "floating_pip",
        "name": "画中画悬浮微动 (Floating PiP)",
        "category": "pip_overlay",
        "description": "适合数据对比图与主播角标的轻微上下呼吸浮动与柔和入场。",
        "target_tracks": ["V2"],
        "build_keyframes": lambda dur: [
            {"property": "scale", "t": 0.0, "time_sec": 0.0, "value": 0.32, "easing": "spring_overshoot", "bezier": [0.34, 1.56, 0.64, 1.0]},
            {"property": "scale", "t": 0.4, "time_sec": 0.4, "value": 0.40, "easing": "spring_overshoot", "bezier": [0.34, 1.56, 0.64, 1.0]},
            {"property": "y", "t": 0.0, "time_sec": 0.0, "value": -0.22, "easing": "ease_in_out", "bezier": [0.42, 0.0, 0.58, 1.0]},
            {"property": "y", "t": round(max(0.8, dur * 0.5), 3), "time_sec": round(max(0.8, dur * 0.5), 3), "value": -0.25, "easing": "ease_in_out", "bezier": [0.42, 0.0, 0.58, 1.0]},
            {"property": "y", "t": round(max(1.2, dur), 3), "time_sec": round(max(1.2, dur), 3), "value": -0.22, "easing": "ease_in_out", "bezier": [0.42, 0.0, 0.58, 1.0]},
        ],
    },
}


# ---------------------------------------------------------------------------
# 2. Transition Catalog (6 FFmpeg `xfade` + MLT `luma` + HTML5 Canvas Transitions)
# ---------------------------------------------------------------------------

TRANSITION_CATALOG: dict[str, dict[str, Any]] = {
    "none": {
        "id": "none",
        "name": "硬切直连 (Hard Cut)",
        "ffmpeg_xfade": "",
        "mlt_luma": "",
        "default_sec": 0.0,
        "description": "零延迟干脆利落硬切，适合快节奏口播信息点密集段。",
    },
    "fade": {
        "id": "fade",
        "name": "柔和叠化 (Cross Fade)",
        "ffmpeg_xfade": "fade",
        "mlt_luma": "dissolve",
        "default_sec": 0.42,
        "description": "经典透明度平滑交叉叠化，适合话题段落自然过渡。",
    },
    "dissolve": {
        "id": "dissolve",
        "name": "电影溶解 (Film Dissolve)",
        "ffmpeg_xfade": "dissolve",
        "mlt_luma": "dissolve",
        "default_sec": 0.48,
        "description": "柔和胶片感像素溶解过渡，适合B站深度长视频章节切换。",
    },
    "wipeleft": {
        "id": "wipeleft",
        "name": "利落左划擦除 (Wipe Left)",
        "ffmpeg_xfade": "wipeleft",
        "mlt_luma": "wipe_left",
        "default_sec": 0.36,
        "description": "横向线性划像转场，强化前后对比感（传统做法 vs 实测方案）。",
    },
    "slideup": {
        "id": "slideup",
        "name": "竖屏上推滑入 (Slide Up)",
        "ffmpeg_xfade": "slideup",
        "mlt_luma": "slide_up",
        "default_sec": 0.35,
        "description": "契合抖音 9:16 竖屏浏览习惯的向上推镜转场。",
    },
    "circleopen": {
        "id": "circleopen",
        "name": "聚光圆环展开 (Circle Open)",
        "ffmpeg_xfade": "circleopen",
        "mlt_luma": "iris_circle",
        "default_sec": 0.45,
        "description": "从画面中心向外圆形揭示新画面，适合揭晓实测核心结论。",
    },
}


# ---------------------------------------------------------------------------
# 3. Cinema Color Grade Presets (5 Broadcast & Editorial LUT Profiles)
#    Strictly warm/cinema/editorial broadcast tones — ZERO purple/violet!
# ---------------------------------------------------------------------------

COLOR_GRADE_PRESETS: dict[str, dict[str, Any]] = {
    "clean_broadcast": {
        "id": "clean_broadcast",
        "name": "广播级原色 (Clean Broadcast)",
        "description": "标准 Rec.709 纯净广电直出色彩，通透自然。",
        "ffmpeg_filter": "eq=contrast=1.02:brightness=0.0:saturation=1.03",
        "canvas_css_filter": "contrast(1.02) saturate(1.03)",
        "mlt_filters": {"brightness": 1.0, "contrast": 1.02, "saturation": 1.03},
        "swatch": ["#15181E", "#E34D1C", "#F4F6F9"],
    },
    "cinema_teal_orange": {
        "id": "cinema_teal_orange",
        "name": "电影青橙调 (Cinema Teal & Orange)",
        "description": "暗部沉稳冷青、高光与肤色温暖琥珀橙，商业纪录片与科技深度长视频首选。",
        "ffmpeg_filter": "eq=contrast=1.08:brightness=-0.01:saturation=1.14,colorbalance=rs=-0.07:gs=-0.01:bs=0.08:rm=0.04:gm=0.01:bm=-0.04:rh=0.07:gh=0.02:bh=-0.06",
        "canvas_css_filter": "contrast(1.08) saturate(1.14) sepia(0.08)",
        "mlt_filters": {"brightness": 0.99, "contrast": 1.08, "saturation": 1.14, "frei0r_tint": "teal_orange"},
        "swatch": ["#0F2C36", "#D9822B", "#F3E8D8"],
    },
    "docu_crisp": {
        "id": "docu_crisp",
        "name": "硬核纪录片高反差 (Docu Crisp)",
        "description": "压低冗余艳度、强化微反差与金属质感，适合算账拆解与商业调查。",
        "ffmpeg_filter": "eq=contrast=1.15:brightness=-0.02:saturation=0.88:gamma=0.97",
        "canvas_css_filter": "contrast(1.15) brightness(0.98) saturate(0.88)",
        "mlt_filters": {"brightness": 0.98, "contrast": 1.15, "saturation": 0.88},
        "swatch": ["#12151A", "#3B4654", "#E6ECF2"],
    },
    "warm_magazine": {
        "id": "warm_magazine",
        "name": "暖调人文杂志 (Warm Editorial Magazine)",
        "description": "柔和胶片暖白高光与微金暗部，适合人物访谈、双人播客与深度书评。",
        "ffmpeg_filter": "eq=contrast=1.04:brightness=0.015:saturation=1.06,colorbalance=rm=0.05:gm=0.02:bm=-0.05:rh=0.06:gh=0.03:bh=-0.04",
        "canvas_css_filter": "contrast(1.04) brightness(1.02) saturate(1.06) sepia(0.14)",
        "mlt_filters": {"brightness": 1.02, "contrast": 1.04, "saturation": 1.06},
        "swatch": ["#2B2118", "#C86428", "#FAF3E8"],
    },
    "cyber_cool": {
        "id": "cyber_cool",
        "name": "极客冰川冷青调 (Tech Glacier Cool)",
        "description": "利落深海蓝青与银白高光（严禁廉价霓虹紫），适合大模型评测与代码架构演示。",
        "ffmpeg_filter": "eq=contrast=1.10:brightness=-0.01:saturation=1.05,colorbalance=rs=-0.06:gs=0.02:bs=0.09:rh=-0.03:gh=0.03:bh=0.06",
        "canvas_css_filter": "contrast(1.10) saturate(1.05) hue-rotate(-8deg)",
        "mlt_filters": {"brightness": 0.99, "contrast": 1.10, "saturation": 1.05},
        "swatch": ["#0D1F2D", "#1D8559", "#E2F1F8"],
    },
}


# ---------------------------------------------------------------------------
# 4. AE Motion Graphics (`FX` Track) Templates
# ---------------------------------------------------------------------------

FX_MOTION_TEMPLATES: dict[str, dict[str, Any]] = {
    "lower_third_news": {
        "id": "lower_third_news",
        "fx_type": "lower_third",
        "name": "新闻演播室铭牌条 (Broadcast Lower-Third)",
        "headline": "声浪观察员 · 实测真账单",
        "sub_text": "一线四步可复制 SOP · 数据一手核验",
        "accent_color": "#E34D1C",
        "bg_color": "#15181E",
        "y_pct": 0.72,
        "entrance": "slide_left",
        "default_duration_sec": 4.2,
    },
    "chapter_progress_bar": {
        "id": "chapter_progress_bar",
        "fx_type": "chapter_bar",
        "name": "B站顶栏章节进度导航 (Chapter Nav Bar)",
        "headline": "01 核心反常识结论",
        "sub_text": "五维实测账单 → 四步落地闭环",
        "accent_color": "#D9822B",
        "bg_color": "#15181E",
        "y_pct": 0.05,
        "entrance": "fade_down",
        "default_duration_sec": 6.0,
    },
    "data_callout_badge": {
        "id": "data_callout_badge",
        "fx_type": "callout_badge",
        "name": "硬核实测数据角标 (Metric Callout Badge)",
        "headline": "实测耗时 -78.7%",
        "sub_text": "完读率 +42% · 零洗稿高原创",
        "accent_color": "#1D8559",
        "bg_color": "#15181E",
        "y_pct": 0.16,
        "entrance": "spring_pop",
        "default_duration_sec": 3.8,
    },
    "cta_triple_like_sticker": {
        "id": "cta_triple_like_sticker",
        "fx_type": "sticker",
        "name": "一键三连 / 评论区钩子贴纸 (CTA Action Pill)",
        "headline": "点赞 · 投币 · 收藏",
        "sub_text": "评论区扣【SOP】领完整清单",
        "accent_color": "#E34D1C",
        "bg_color": "#1F242D",
        "y_pct": 0.22,
        "entrance": "spring_pop",
        "default_duration_sec": 4.0,
    },
}


def build_preset_keyframes(preset_id: str, duration_sec: float = 3.5) -> list[dict[str, Any]]:
    """Instantiate a motion preset's keyframe array scaled to `duration_sec`."""
    key = str(preset_id or "ken_burns_push").strip().lower()
    preset = AE_MOTION_PRESETS.get(key) or AE_MOTION_PRESETS["ken_burns_push"]
    builder = preset["build_keyframes"]
    return list(builder(max(0.4, float(duration_sec))))


def list_motion_presets() -> list[dict[str, Any]]:
    """Return serializable catalog of AE motion presets."""
    out: list[dict[str, Any]] = []
    for key, p in AE_MOTION_PRESETS.items():
        out.append(
            {
                "id": key,
                "name": p["name"],
                "category": p["category"],
                "description": p["description"],
                "target_tracks": p["target_tracks"],
                "sample_keyframes": build_preset_keyframes(key, 3.5),
            }
        )
    return out


def list_transitions() -> list[dict[str, Any]]:
    """Return serializable catalog of supported transitions."""
    return list(TRANSITION_CATALOG.values())


def list_color_grades() -> list[dict[str, Any]]:
    """Return serializable catalog of Cinema Color Grade presets."""
    return list(COLOR_GRADE_PRESETS.values())


def list_fx_templates() -> list[dict[str, Any]]:
    """Return serializable catalog of AE Motion Graphics FX templates."""
    return list(FX_MOTION_TEMPLATES.values())
