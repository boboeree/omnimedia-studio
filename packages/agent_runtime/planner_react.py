"""Dual-Path ReAct Agent Execution Engine (Live OpenAI Function-Calling + Zero-Key Deterministic Smart Intent Planner)."""

from __future__ import annotations

import json
import os
import re
import time
from typing import Any

import httpx

from packages.core.database import get_setting
from packages.core.events import publish_event, publish_task_progress
from packages.core.llm_router import resolve_llm_config
from packages.core.task_queue import update_task

from .models import SkillSpec
from .session_service import append_agent_message, create_agent_session, get_agent_session
from .skill_registry import get_skill_spec, resolve_step_arguments, update_pipeline_context
from .storage import build_result_preview, ensure_agent_tables
from .tool_registry import export_openai_tools, get_tool_spec, invoke_tool_direct, list_registered_tools

_URL_RE = re.compile(r"https?://[^\s<>\"')\]}，。；！？]+", re.IGNORECASE)
_BVID_RE = re.compile(r"\b(BV[0-9A-Za-z]{10})\b")
_VIDEO_HOST_HINTS = (
    "bilibili.com",
    "b23.tv",
    "douyin.com",
    "iesdouyin.com",
    "xiaohongshu.com",
    "xhslink.com",
    "kuaishou.com",
    "youtube.com",
    "youtu.be",
    "tiktok.com",
    "weibo.com/tv",
    "video.weibo.com",
    "vimeo.com",
)


def resolve_agent_llm_config() -> dict[str, str]:
    """Resolve OpenAI-compatible function-calling configuration from SQLite settings or environment variables."""
    base_cfg = resolve_llm_config()
    extra_key = (
        base_cfg.get("api_key")
        or get_setting("deepseek_api_key", "")
        or get_setting("openai_api_key", "")
        or get_setting("gemini_api_key", "")
        or os.getenv("LLM_API_KEY", "")
        or os.getenv("OPENAI_API_KEY", "")
        or os.getenv("DEEPSEEK_API_KEY", "")
        or os.getenv("GEMINI_API_KEY", "")
    ).strip()

    provider = str(base_cfg.get("provider") or "openai_compatible").strip().lower()
    base_url = str(base_cfg.get("base_url") or "").strip().rstrip("/")
    model = str(base_cfg.get("model") or "gpt-4o-mini").strip()

    if not base_cfg.get("api_key") and extra_key:
        if (get_setting("deepseek_api_key", "") or os.getenv("DEEPSEEK_API_KEY", "")).strip() == extra_key:
            if not get_setting("llm_base_url", ""):
                base_url = "https://api.deepseek.com/v1"
                model = get_setting("llm_model", "") or "deepseek-chat"
                provider = "deepseek"

    return {
        "provider": provider,
        "base_url": base_url,
        "model": model,
        "api_key": extra_key,
    }


def is_agent_llm_configured() -> bool:
    """Return True when an OpenAI-compatible function-calling LLM endpoint has live credentials."""
    cfg = resolve_agent_llm_config()
    if cfg["api_key"] and cfg["base_url"]:
        return True
    if cfg["provider"] == "ollama" and cfg["base_url"]:
        return True
    return False


# ---------------------------------------------------------------------------
# Intent, URL, Platform & Topic Extraction
# ---------------------------------------------------------------------------


def _detect_target_platform(prompt: str) -> str:
    low = prompt.lower()
    if "小红书" in prompt or "xhs" in low or "小绿书" in prompt:
        return "xiaohongshu"
    if "抖音" in prompt or "douyin" in low:
        return "douyin"
    if "b站" in low or "哔哩哔哩" in prompt or "bilibili" in low:
        return "bilibili"
    if "视频号" in prompt:
        return "wechat_channels"
    return "wechat_mp"


def extract_urls_and_bvids(prompt: str) -> tuple[list[str], list[str]]:
    """Return (video_urls_or_bvids, webpage_urls) detected inside a user prompt."""
    urls = [u.rstrip(".,;:!?)") for u in _URL_RE.findall(prompt or "")]
    bvids = _BVID_RE.findall(prompt or "")

    video_targets: list[str] = []
    web_targets: list[str] = []
    for u in urls:
        ulow = u.lower()
        if any(h in ulow for h in _VIDEO_HOST_HINTS) or ulow.endswith((".mp4", ".webm", ".mov", ".m3u8")):
            video_targets.append(u)
        else:
            web_targets.append(u)
    for bv in bvids:
        if not any(bv in v for v in video_targets):
            video_targets.append(bv)
    return video_targets, web_targets


def extract_topic_from_prompt(prompt: str) -> str:
    """Extract a clean, human-readable creation topic from a conversational Chinese/English prompt."""
    raw = re.sub(r"\s+", " ", (prompt or "").strip())
    if not raw:
        return "AI 一人自媒体工作流"

    # Strip raw URLs before matching topic phrases
    without_urls = _URL_RE.sub("", raw).strip()

    # 1. Explicit quoted topic: 「...」 / 《...》 / “...” / "..."
    quoted = re.search(r"[「《“\"']([^」》”\"']{2,42})[」》”\"']", without_urls)
    if quoted:
        cand = quoted.group(1).strip()
        if cand:
            return cand

    # 2. Explicit Chinese topic prepositions: 围绕 X 生成/制作/写/做/输出/产出/打造/规划/排入...
    patterns = (
        r"围绕\s*(.+?)\s*(?:生成|制作|撰写|写一|写出|写篇|输出|产出|做一|做出|打造|规划|创建|排入|进行|来一|渲染|编译|合成|打包|完成)",
        r"(?:关于|针对|聚焦|以)\s*(.+?)\s*(?:为主题|为选题|生成|制作|撰写|写一|输出|产出|做一|的爆款|的长文|的公众号|的播客|的图表|的标题)",
        r"(?:主题为|主题是|选题为|选题是)\s*[:：]?\s*([^，。,；;！!？?\n]{2,42})",
    )
    for pat in patterns:
        m = re.search(pat, without_urls)
        if m:
            cand = m.group(1).strip(" ，,、：:「」《》“”\"'")
            if 2 <= len(cand) <= 46:
                return cand

    # 3. Clean conversational prefixes & deliverable suffixes
    cleaned = re.sub(r"^(?:请帮我|帮我|麻烦帮我|麻烦|请你|请|能不能|可以帮我)\s*", "", without_urls)
    cleaned = re.sub(r"^(?:围绕|关于|针对|聚焦)\s*", "", cleaned)
    cleaned = re.split(
        r"(?:生成|制作|撰写|渲染|导出|并排入|排入|输出|产出|打包|同时|并且|，|,|。|；)",
        cleaned,
        maxsplit=1,
    )[0].strip(" 、：:「」《》“”\"'")

    if 2 <= len(cleaned) <= 44:
        return cleaned
    return (without_urls[:32] or "AI 一人自媒体工作流").strip()


_CANONICAL_STUDIOS = frozenset(
    {
        "trinity",
        "omnicut",
        "autopilot",
        "agent",
        "calendar",
        "radar",
        "aihot",
        "harvester",
        "replicator",
        "extractor",
        "editorial",
        "video",
        "publisher",
        "connectors",
        "settings",
    }
)

_STUDIO_VIEW_ALIASES: dict[str, str] = {
    "flagship_trinity": "trinity",
    "nle": "omnicut",
    "omnicut_nle": "omnicut",
    "scheduler": "calendar",
    "subscriptions": "radar",
    "trend_radar": "radar",
    "aihot_engine": "aihot",
    "media_harvester": "harvester",
    "viral_replicator": "replicator",
    "asset_cleaner": "extractor",
    "editorial_studio": "editorial",
    "charts": "editorial",
    "video_studio": "video",
    "podcast": "video",
    "jianying": "video",
    "publish": "publisher",
    "publish_matrix": "publisher",
    "ecosystem": "connectors",
    "system": "settings",
}

_ATOMIC_FOCUSED_UI_TOOLS = frozenset(
    {
        "manage_creator_subscription",
        "sync_creator_subscriptions",
        "batch_harvest_videos",
        "extract_video_audio_and_subs",
        "manage_material_library",
        "probe_video_url",
        "harvest_video_ytdlp",
        "search_broll_footage",
        "download_broll_clip",
        "slice_video_shots",
        "dewatermark_media_asset",
        "list_and_inspect_articles",
        "update_and_theme_wechat_article",
        "inspect_omnicut_timeline",
        "auto_cut_omnicut_scenedetect",
        "export_omnicut_interchange_format",
        "import_jianying_draft_to_omnicut",
        "ai_edit_omnicut_timeline",
        "render_omnicut_nle_master",
        "move_calendar_card_stage",
        "schedule_content_calendar",
        "manage_cron_automation_rule",
        "configure_and_probe_connector",
        "list_ecosystem_connectors",
        "invoke_ecosystem_connector",
        "export_ecosystem_blueprints",
        "dispatch_platform_publish_job",
        "validate_five_platform_compliance",
        "manage_studio_settings_and_prompts",
        "create_trinity_benchmark_campaign",
        "craft_wechat_masterpiece",
        "craft_douyin_short_video",
        "craft_bilibili_long_video",
        "run_flagship_trinity_campaign",
        "run_full_autopilot_dag",
        "list_business_domains_and_entities",
        "query_entity_instances",
        "act_on_entity_instance",
    }
)


def _safe_int(val: Any) -> int:
    if val is None or isinstance(val, bool):
        return 0
    try:
        return max(0, int(str(val).strip()))
    except (ValueError, TypeError):
        return 0


def _canonical_studio_key(raw_view: Any) -> str:
    clean = str(raw_view or "").strip().lower()
    if clean in _CANONICAL_STUDIOS:
        return clean
    return _STUDIO_VIEW_ALIASES.get(clean, "")


def normalize_ui_context(ui_context: dict[str, Any] | None) -> dict[str, Any]:
    """Normalize live frontend workspace context (supporting both snake_case and camelCase keys)."""
    raw = ui_context if isinstance(ui_context, dict) else {}
    studio = _canonical_studio_key(
        raw.get("active_studio")
        or raw.get("activeStudio")
        or raw.get("active_view")
        or raw.get("activeView")
        or raw.get("studio")
        or raw.get("view")
    )
    active_topic = str(raw.get("active_topic") or raw.get("activeTopic") or raw.get("topic") or "").strip()
    return {
        "active_studio": studio,
        "active_topic": active_topic,
        "campaign_id": _safe_int(raw.get("campaign_id") or raw.get("activeCampaignId") or raw.get("active_campaign_id")),
        "article_id": _safe_int(raw.get("article_id") or raw.get("activeArticleId") or raw.get("active_article_id")),
        "nle_project_id": _safe_int(
            raw.get("nle_project_id")
            or raw.get("activeNleProjectId")
            or raw.get("active_nle_project_id")
            or raw.get("omnicut_project_id")
            or (raw.get("project_id") if studio == "omnicut" else 0)
        ),
        "video_project_id": _safe_int(
            raw.get("video_project_id")
            or raw.get("activeVideoId")
            or raw.get("active_video_id")
            or raw.get("video_id")
        ),
        "asset_id": _safe_int(raw.get("asset_id") or raw.get("activeAssetId") or raw.get("active_asset_id")),
        "dossier_id": _safe_int(raw.get("dossier_id") or raw.get("activeDossierId") or raw.get("active_dossier_id")),
        "calendar_item_id": _safe_int(raw.get("calendar_item_id") or raw.get("activeCalendarItemId") or raw.get("item_id")),
        "rule_id": _safe_int(raw.get("rule_id") or raw.get("activeRuleId")),
        "sub_id": _safe_int(raw.get("sub_id") or raw.get("activeSubId")),
    }


def _detect_wechat_theme_from_prompt(text: str) -> str:
    low = text.lower()
    theme_checks: tuple[tuple[tuple[str, ...], str], ...] = (
        (("wenyan_lapis", "青金石", "lapis"), "wenyan_lapis"),
        (("wenyan_orangeheart", "橙心", "orangeheart"), "wenyan_orangeheart"),
        (("wenyan_pie", "少数派", "文颜·少数派"), "wenyan_pie"),
        (("wenyan_phycat", "物理猫", "薄荷", "phycat"), "wenyan_phycat"),
        (("wenyan_maize", "麦黄", "玉米黄", "maize"), "wenyan_maize"),
        (("wenyan_rainbow", "清新彩虹", "彩虹主题", "rainbow"), "wenyan_rainbow"),
        (("vermilion_editorial", "朱砂刊首", "朱砂主题", "朱砂"), "vermilion_editorial"),
        (("emerald_biz", "翡翠商参", "翡翠主题", "商业内参"), "emerald_biz"),
        (("warm_essay", "暖纸随笔", "温润人文"), "warm_essay"),
        (("swiss_minimal", "瑞士极简"), "swiss_minimal"),
        (("midnight_tech", "午夜极客"), "midnight_tech"),
        (("ocean_brief", "深海简报"), "ocean_brief"),
        (("bamboo_note", "竹青手记"), "bamboo_note"),
        (("amber_journal", "琥珀日志"), "amber_journal"),
    )
    for keywords, theme_id in theme_checks:
        if any((k in low if k.isascii() else k in text) for k in keywords):
            return theme_id
    return ""


def _detect_connector_id_from_prompt(text: str) -> str:
    low = text.lower()
    mapping = (
        (("dify",), "dify_workflow"),
        (("n8n",), "n8n_automation"),
        (("mcp", "anythingllm"), "mcp_protocol_hub"),
        (("ollama", "vllm"), "ollama_vllm_llm"),
        (("moneyprinter",), "moneyprinter_turbo"),
        (("comfyui",), "comfyui_workflow"),
        (("cosyvoice", "sovits", "gpt-sovits"), "cosyvoice_gpt_sovits"),
        (("musetalk", "sadtalker"), "musetalk_sadtalker"),
        (("yt-dlp", "ytdlp"), "ytdlp_sdk"),
        (("douyin_tiktok",), "douyin_tiktok_api"),
        (("mediacrawler",), "mediacrawler_bridge"),
        (("rsshub", "wewe-rss", "wewerss"), "rsshub_wewerss"),
        (("crawl4ai", "jina"), "crawl4ai_jina"),
        (("storm", "gpt-researcher"), "storm_gpt_researcher"),
        (("pyjianying", "vectcut"), "pyjianying_vectcut"),
        (("postiz", "social-auto-upload"), "social_auto_upload_postiz"),
    )
    for keys, cid in mapping:
        if any(k in low for k in keys):
            return cid
    return "dify_workflow"


# ---------------------------------------------------------------------------
# Zero-Key Deterministic Smart Intent Planner (Context-Aware across 64 Tools)
# ---------------------------------------------------------------------------


def build_smart_intent_plan(
    prompt: str,
    *,
    skill_spec: SkillSpec | None = None,
    allowed_tools: list[str] | None = None,
    max_steps: int = 6,
    ui_context: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Parse prompt intent, live ``ui_context``, URLs/BV codes, topic, and deliverables into an explicit Tool Plan."""
    text = (prompt or "").strip()
    low = text.lower()
    norm_ctx = normalize_ui_context(ui_context)

    has_explicit_topic = bool(
        re.search(r"[「《“\"']([^」》”\"']{2,42})[」》”\"']", text)
        or re.search(r"(?:围绕|关于|针对|聚焦|主题为|主题是|选题为|选题是)\s*", text)
    )
    is_relative_ref = any(k in text for k in ("当前", "本文", "这篇", "本篇", "全片", "该文章", "该工程"))
    extracted_topic = extract_topic_from_prompt(text)
    if norm_ctx["active_topic"] and (is_relative_ref or not has_explicit_topic):
        topic = norm_ctx["active_topic"]
    else:
        topic = extracted_topic

    platform = _detect_target_platform(text)
    video_urls, web_urls = extract_urls_and_bvids(text)
    step_cap = max(1, min(8, int(max_steps or 6)))

    ctx_studio = norm_ctx["active_studio"]
    ctx_campaign_id = norm_ctx["campaign_id"]
    ctx_article_id = norm_ctx["article_id"]
    ctx_nle_id = norm_ctx["nle_project_id"]
    ctx_video_id = norm_ctx["video_project_id"]
    ctx_asset_id = norm_ctx["asset_id"]
    ctx_cal_id = norm_ctx["calendar_item_id"]
    ctx_rule_id = norm_ctx["rule_id"]
    ctx_sub_id = norm_ctx["sub_id"]

    allowed_set: set[str] | None = None
    if allowed_tools:
        valid_allowed = {str(t).strip() for t in allowed_tools if get_tool_spec(str(t).strip()) is not None}
        if valid_allowed:
            allowed_set = valid_allowed

    planned: list[dict[str, Any]] = []
    seen_tools: set[str] = set()

    def _add_step(tool_name: str, reason: str, args: dict[str, Any] | None = None) -> None:
        if len(planned) >= step_cap or tool_name in seen_tools:
            return
        if allowed_set is not None and tool_name not in allowed_set:
            return
        spec = get_tool_spec(tool_name)
        if spec is None:
            return
        seen_tools.add(tool_name)
        planned.append(
            {
                "step": len(planned) + 1,
                "tool": tool_name,
                "label": spec.display_name,
                "reason": reason,
                "args": dict(args or {}),
            }
        )

    # If a specific Skill was selected and user gave a general prompt, seed from Skill pipeline
    if skill_spec is not None and skill_spec.pipeline_steps:
        for st in skill_spec.pipeline_steps:
            tname = str(st.get("tool") or "")
            _add_step(tname, f"遵循技能「{skill_spec.display_name}」标准工序", st.get("args") or {})

    # -----------------------------------------------------------------------
    # 0. Fine-Grained UI-Context & 16 Atomic Studio Operations
    # -----------------------------------------------------------------------

    # 0A. Editorial / Trinity WeChat 14-Theme Live Switching & Article Inspection
    detected_theme = _detect_wechat_theme_from_prompt(text)
    wants_theme_switch = bool(detected_theme) or (
        "主题" in text and any(k in text for k in ("换", "切", "改", "设为", "设置", "应用", "文颜", "公众号", "当前文章", "长文"))
    )
    if any(k in text for k in ("文章列表", "列出文章", "查看文章库", "有哪些排版主题", "有哪些主题", "14套主题", "14 套主题")):
        _add_step(
            "list_and_inspect_articles",
            "读取已落库公众号文章列表与全部 14 套文颜/doocs 内联排版主题",
            {"article_id": ctx_article_id, "include_themes": True, "limit": 20},
        )
    elif wants_theme_switch:
        target_theme = detected_theme or "wenyan_orangeheart"
        _add_step(
            "update_and_theme_wechat_article",
            f"将目标公众号文章实时切换为 {target_theme} 主题并编译内联 CSS 落库",
            {
                "article_id": ctx_article_id,
                "campaign_id": ctx_campaign_id,
                "theme_id": target_theme,
            },
        )

    # 0B. OmniCut 5-Track NLE: PySceneDetect, Interchange (.fcpxml/.otio/.mlt), MLT C++ Render, JianYing Import, Timeline Inspect
    is_omnicut_scenedetect = (
        "scenedetect" in low
        or "pyscenedetect" in low
        or ("切分" in text and ("时间轴" in text or "omnicut" in low or ctx_studio == "omnicut"))
    )
    if is_omnicut_scenedetect:
        _add_step(
            "auto_cut_omnicut_scenedetect",
            "调用 PySceneDetect 智能检测镜头边界并自动切分 OmniCut V1 时间轴",
            {"project_id": ctx_nle_id or 1, "threshold": 27.0},
        )

    wants_interchange = any(
        k in low for k in ("fcpxml", "otio", "opentimelineio", "kdenlive", ".mlt", "losslesscut", ".llc", "opencut")
    ) or any(k in text for k in ("达芬奇", "交换格式", "交换工程")) or ("premiere" in low or "final cut" in low)
    if wants_interchange:
        if any(k in low for k in ("fcpxml", "premiere", "final cut")) or "达芬奇" in text:
            ix_fmt = "fcpxml"
        elif "otio" in low or "opentimelineio" in low:
            ix_fmt = "otio"
        elif "kdenlive" in low or ".mlt" in low:
            ix_fmt = "kdenlive_mlt"
        elif "losslesscut" in low or ".llc" in low:
            ix_fmt = "losslesscut"
        elif "opencut" in low:
            ix_fmt = "opencut"
        else:
            ix_fmt = "fcpxml"
        _add_step(
            "export_omnicut_interchange_format",
            f"编译导出专业非线性剪辑交换格式 ({ix_fmt})",
            {"project_id": ctx_nle_id or 1, "target_format": ix_fmt},
        )

    wants_mlt_or_nle_render = (
        any(k in low for k in ("mlt", "melt"))
        or ("moviepy" in low and any(k in text for k in ("渲染", "导出", "合成")))
        or (
            any(k in text for k in ("渲染成", "渲染", "导出MP4", "导出 MP4", "导出mp4", "母带"))
            and (any(k in text for k in ("剪辑", "时间轴", "当前工程")) or "omnicut" in low or ctx_studio == "omnicut")
        )
    )
    if wants_mlt_or_nle_render and "export_omnicut_interchange_format" not in seen_tools or (
        any(k in low for k in ("mlt", "melt")) and any(k in text for k in ("渲染", "导出", "mp4", "MP4"))
    ):
        eng = "mlt_melt" if any(k in low for k in ("mlt", "melt", "c++")) else ("moviepy" if "moviepy" in low else "ffmpeg_filtergraph")
        _add_step(
            "render_omnicut_nle_master",
            f"使用 {eng} 多轨合成内核将当前 OmniCut 时间轴渲染为高清 MP4",
            {"project_id": ctx_nle_id or 1, "resolution": "720p", "backend_engine": eng, "export_jianying": True},
        )

    if any(k in text for k in ("导入剪映", "剪映导入", "还原剪映")) or ("剪映" in text and "导入" in text):
        _add_step(
            "import_jianying_draft_to_omnicut",
            "反向解析剪映专业版草稿包导入 OmniCut 五轨时间轴",
            {"title": f"剪映导入 · {topic[:18]}"},
        )

    if any(k in text for k in ("查看时间轴", "检视时间轴", "时间轴详情", "剪辑内核状态", "查看剪辑工程")):
        _add_step(
            "inspect_omnicut_timeline",
            "读取 OmniCut 五轨时间轴工程详情与渲染内核能力",
            {"project_id": ctx_nle_id},
        )

    # 0C. Calendar Kanban Stage Transition & Cron Automation Rule CRUD
    wants_cal_move = (
        any(k in text for k in ("卡片移", "移到", "移动到", "推进到", "流转到", "改为已发布", "设为已发布"))
        and any(k in text for k in ("排期", "看板", "日历", "已发布", "待审", "创作中", "待办"))
    ) or (ctx_studio == "calendar" and any(k in text for k in ("移到", "移动到", "已发布", "待审校", "删除卡片")))
    if wants_cal_move:
        cal_act = "delete" if "删除" in text else "move"
        if "已发布" in text or "published" in low:
            tgt_stage = "published"
        elif "待审" in text or "review" in low:
            tgt_stage = "review"
        elif "创作中" in text or "撰写中" in text or "drafting" in low:
            tgt_stage = "drafting"
        elif "待办" in text or "选题池" in text or "backlog" in low:
            tgt_stage = "backlog"
        else:
            tgt_stage = "scheduled"
        _add_step(
            "move_calendar_card_stage",
            f"在排期日历五栏看板中将卡片状态更新为 {tgt_stage}",
            {"item_id": ctx_cal_id, "stage": tgt_stage, "action": cal_act},
        )

    wants_cron_rule = any(k in text for k in ("定时规则", "自动化规则", "定时自动化")) or "cron" in low or (
        "每天" in text and any(k in text for k in ("规则", "定时", "自动"))
    )
    if wants_cron_rule:
        if any(k in text for k in ("新建", "创建", "添加", "新增")):
            r_act = "create"
        elif any(k in text for k in ("触发", "立即执行", "运行")):
            r_act = "trigger"
        elif any(k in text for k in ("暂停", "停用", "禁用", "关闭")):
            r_act = "toggle"
        elif "删除" in text:
            r_act = "delete"
        else:
            r_act = "list"

        hour_m = re.search(r"(?:早|晚|上午|下午)?\s*(\d{1,2})\s*(?:点|:00|时)", text)
        hour_val = int(hour_m.group(1)) if hour_m else 8
        if "晚" in text or "下午" in text:
            if 1 <= hour_val <= 11:
                hour_val += 12
        hour_val = max(0, min(23, hour_val))
        cron_str = f"0 {hour_val} * * *"
        preset = "sync_subscriptions" if "订阅" in text else "daily_aihot_brief"
        rule_name = f"每日 {hour_val:02d}:00 自动巡检流水线" if r_act == "create" else ""
        _add_step(
            "manage_cron_automation_rule",
            f"执行 Cron 定时自动化规则管理 ({r_act})",
            {
                "action": r_act,
                "rule_id": ctx_rule_id,
                "name": rule_name,
                "cron_expr": cron_str,
                "pipeline_preset": preset,
                "enabled": not any(k in text for k in ("暂停", "停用", "禁用", "关闭")),
            },
        )

    # 0D. 16 Giant Ecosystem Connectors Probe/Configure & Blueprints Export
    if any(k in text for k in ("探活", "探测接入点", "配置接入点", "连接器健康")) or (
        "接入点" in text and any(k in text for k in ("探", "检", "测", "配置", "路由"))
    ):
        c_act = (
            "probe_all"
            if any(k in text for k in ("全部", "所有", "16", "并发", "全量"))
            else ("configure" if ("配置" in text and web_urls) else "probe")
        )
        cid = _detect_connector_id_from_prompt(text)
        _add_step(
            "configure_and_probe_connector",
            f"执行开源巨无霸接入点健康探活/路由配置 ({c_act})",
            {
                "connector_id": cid,
                "action": c_act,
                "endpoint_url": web_urls[0] if (c_act == "configure" and web_urls) else "",
                "routing_mode": "auto_hybrid",
                "enabled": True,
            },
        )

    if any(k in text for k in ("蓝图", "集成配置")) or "blueprint" in low or (
        "导出" in text and any(k in low for k in ("n8n", "dify", "mcp", "docker"))
    ):
        if "n8n" in low and "dify" not in low and "mcp" not in low and "全部" not in text:
            bp_type = "n8n_workflow_json"
        elif "dify" in low and "n8n" not in low and "全部" not in text:
            bp_type = "dify_openapi_schema"
        elif "mcp" in low and "n8n" not in low and "全部" not in text:
            bp_type = "mcp_server_config"
        else:
            bp_type = "all"
        _add_step(
            "export_ecosystem_blueprints",
            f"生成并导出外部自动化生态集成蓝图 ({bp_type})",
            {"blueprint_type": bp_type},
        )

    # 0E. Creator Subscriptions CRUD (Radar)
    if "订阅" in text and any(k in text for k in ("添加", "新增", "新建", "创建", "删除", "移除", "暂停", "停用", "启用", "查看订阅", "订阅列表")):
        if any(k in text for k in ("添加", "新增", "新建", "创建")):
            s_act = "add"
        elif any(k in text for k in ("删除", "移除")):
            s_act = "delete"
        elif any(k in text for k in ("暂停", "停用", "启用", "开启")):
            s_act = "toggle"
        else:
            s_act = "list"

        repo_m = re.search(r"\b([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)\b", _URL_RE.sub("", text))
        if "github" in low or repo_m:
            stype = "github_releases"
            starget = repo_m.group(1) if repo_m else "langgenius/dify"
        elif "arxiv" in low or "论文" in text:
            stype = "arxiv_category"
            starget = "cs.AI"
        elif "b站" in low or "up主" in low:
            stype = "bilibili_up"
            starget = "946974"
        elif "hn" in low or "hacker" in low:
            stype = "hn_keyword"
            starget = "AI Agent"
        elif "公众号" in text:
            stype = "wechat_mp_watchlist"
            starget = topic
        elif web_urls:
            stype = "custom_rss"
            starget = web_urls[0]
        else:
            stype = "github_releases"
            starget = "langgenius/dify"

        _add_step(
            "manage_creator_subscription",
            f"执行创作者订阅源管理 ({s_act} · {stype})",
            {
                "action": s_act,
                "sub_type": stype,
                "target_id_or_url": starget,
                "name": f"GitHub · {starget}" if stype == "github_releases" else f"订阅 · {starget[:24]}",
                "sub_id": ctx_sub_id,
                "enabled": not any(k in text for k in ("暂停", "停用")),
            },
        )

    # 0F. Harvester Batch / Audio+SRT / Material Library
    if len(video_urls) >= 2 or any(k in text for k in ("批量抓取", "批量下载", "多链接抓取", "批量入库")):
        _add_step(
            "batch_harvest_videos",
            "多链接并发去重无水印视频抓取入库",
            {"urls_text": "\n".join(video_urls), "quality": "720p", "mode": "video", "max_seconds": 45},
        )

    if any(k in text for k in ("提取音频", "提取音轨", "提取字幕", "音轨与字幕", "抽音频", "抽取字幕")) or "srt字幕" in low:
        _add_step(
            "extract_video_audio_and_subs",
            "无阻塞提取视频独立 MP3 音轨与 SRT/VTT 字幕",
            {"asset_id": ctx_asset_id or 1},
        )

    if "素材库" in text and any(k in text for k in ("查看", "检索", "列表", "打标", "标签", "删除", "清理", "管理")):
        m_act = "tag" if any(k in text for k in ("打标", "标签")) else ("delete" if any(k in text for k in ("删除", "清理")) else "list")
        _add_step(
            "manage_material_library",
            f"执行统一视频与 B-Roll 素材库管理 ({m_act})",
            {"action": m_act, "item_id": ctx_asset_id, "limit": 20},
        )

    # 0G. Publisher Job Dispatch & Studio Settings / 27 AIHOT Prompts
    if any(k in text for k in ("派发发布", "执行发布", "分发任务", "一键分发", "发布历史", "发布记录", "发布账号")):
        p_act = "list_jobs" if any(k in text for k in ("历史", "记录")) else ("list_accounts" if "账号" in text else "dispatch")
        _add_step(
            "dispatch_platform_publish_job",
            f"执行多端分发网关任务 ({p_act})",
            {
                "action": p_act,
                "article_id": ctx_article_id,
                "video_project_id": ctx_video_id,
                "platforms": ["wechat_mp", "douyin", "bilibili"],
                "dry_run": True,
            },
        )

    if any(k in text for k in ("系统设置", "创作者人设", "修改人设", "更新人设", "提示词模板", "27套提示词", "AIHOT提示词")) or (
        "prompt" in low and any(k in text for k in ("模板", "列表", "查看", "修改"))
    ):
        st_act = "list_prompts" if ("提示词" in text or "prompt" in low) else "get_settings"
        _add_step(
            "manage_studio_settings_and_prompts",
            f"安全读取/管理系统人设配置与 AIHOT 提示词模板 ({st_act})",
            {"action": st_act},
        )

    # 0H. Business Domain · Entity · Live Instance Ontology Intents
    if any(k in text for k in ("业务域", "实体本体", "本体模型", "16个核心实体", "16 核心实体", "实体Schema")) or "ontology" in low:
        _add_step(
            "list_business_domains_and_entities",
            "读取平台 6 大业务域与 16 个核心实体本体 Schema 及血缘关系",
            {},
        )
    if any(k in text for k in ("实体实例", "实例列表", "查询实例", "检索最新公众号文章实例")) or re.search(
        r"查询\s*[A-Z][A-Za-z]+", text
    ):
        ent_m = re.search(
            r"\b(HotTrend|AihotSignal|SignalCluster|CreatorSubscription|MediaAsset|BrollClip|TopicDossier|ViralDisassembly|TrinityCampaign|EditorialArticle|ScrapedArticle|VideoProject|OmniCutTimeline|CalendarCard|PublishJob|EcosystemConnector)\b",
            text,
        )
        ekey = ent_m.group(1) if ent_m else "EditorialArticle"
        _add_step(
            "query_entity_instances",
            f"检索业务实体 {ekey} 的实时 SQLite 数据实例",
            {"entity_key": ekey, "limit": 10},
        )

    # -----------------------------------------------------------------------
    # 1. Signal & Media Harvesting Intents
    # -----------------------------------------------------------------------
    if video_urls and "batch_harvest_videos" not in seen_tools:
        _add_step("probe_video_url", "检测到视频平台分享链接/BV号，先探测流信息与清晰度", {"raw_input": video_urls[0]})
        if any(k in text for k in ("下载", "抓取", "提取视频", "无水印", "素材")):
            _add_step(
                "harvest_video_ytdlp",
                "下载并转码标准化 H.264 视频素材入库",
                {"raw_input": video_urls[0], "quality": "720p", "max_seconds": 20},
            )
    elif web_urls and "configure_and_probe_connector" not in seen_tools and "manage_creator_subscription" not in seen_tools:
        _add_step("extract_clean_webpage", "检测到外部网页 URL，提取高信噪比 Markdown 正文", {"url": web_urls[0]})
    elif "探测" in text and any(k in text for k in ("视频", "画质", "格式", "B站", "抖音")):
        _add_step("probe_video_url", "探测目标平台视频可用画质与音频字幕轨道", {"raw_input": "https://www.bilibili.com/video/BV1xx411c7mD"})

    if any(k in low for k in ("b-roll", "broll")) or "空镜" in text:
        broll_q = re.sub(r"(?:检索|搜索|查找|下载|免版权|B-Roll|b-roll|空镜|素材)+", " ", text).strip() or topic
        _add_step("search_broll_footage", "检索主题匹配的免版权 B-Roll 镜头", {"query": broll_q[:36], "limit": 6})
        if any(k in text for k in ("下载", "入库", "合成", "切片")):
            _add_step("download_broll_clip", "下载/合成标准化 H.264 B-Roll 镜头", {"query": broll_q[:36], "max_seconds": 6})

    if not is_omnicut_scenedetect and any(k in text for k in ("分镜切片", "镜头切分", "切分镜头", "高光切片")):
        _add_step("slice_video_shots", "执行 FFmpeg 智能场景切分生成独立分镜", {"asset_id": ctx_asset_id, "max_shots": 4})

    if any(k in text for k in ("去水印", "去重精修", "镜像翻转")):
        _add_step("dewatermark_media_asset", "执行视频安全去水印与镜像微变速去重", {"asset_id": ctx_asset_id})

    if (any(k in low for k in ("aihot", "ai情报")) or "情报排序" in text) and "manage_studio_settings_and_prompts" not in seen_tools:
        _add_step("rank_aihot_signals", "检索并按热度聚类排序 AIHOT 高分行业信号", {"query": topic, "limit": 12})

    if any(k in text for k in ("日报", "周报", "月刊", "三刊")):
        ptype = "weekly" if "周报" in text else ("monthly" if "月刊" in text else "daily")
        _add_step("compile_aihot_periodical", f"编译结构化 AIHOT {ptype} 期刊", {"period_type": ptype})

    if any(k in text for k in ("抓热榜", "刷新热榜", "实时热榜")):
        _add_step("crawl_platform_trends", "实时抓取多平台热榜趋势", {"platform": "all", "limit": 8})
    elif any(k in text for k in ("热榜", "热点趋势", "热搜")) and "probe_video_url" not in seen_tools:
        _add_step("query_hot_trends", "检索本地全网热榜趋势库", {"query": topic, "limit": 12})

    if ("同步订阅" in text or (("订阅源" in text or "rss" in low) and "manage_creator_subscription" not in seen_tools)):
        _add_step("sync_creator_subscriptions", "并发同步创作者 RSS/UP主订阅源", {"sub_id": ctx_sub_id, "limit_per_sub": 5})

    # 2. Research & Viral Replication Intents
    if any(k in text for k in ("爆款基因", "对标立项")) or ("立项" in text and ("拆解" in text or ctx_studio == "trinity")):
        _add_step("create_trinity_benchmark_campaign", "拆解选题爆款基因并创建一源三端对标战役", {"topic_or_trend": topic})
    else:
        if any(k in low for k in ("storm",)) or any(k in text for k in ("深度调研", "调研", "研究一下", "多视角")):
            _add_step("run_storm_topic_research", "执行 STORM 三视角交叉质询深度调研", {"topic": topic, "mode": "topic"})
        elif any(k in text for k in ("证据档案", "证据池", "横纵分析")) or "dossier" in low:
            _add_step("build_evidence_dossier", "构建横纵分析主题证据档案", {"topic": topic})

        if "拆解视频" in text:
            _add_step("disassemble_viral_video", "拆解目标视频黄金 3 秒钩子与分镜节奏", {"asset_id": ctx_asset_id, "title": topic})
        elif any(k in text for k in ("爆款拆解", "拆解骨架", "拆解文章", "拆解")):
            _add_step("disassemble_viral_article", "拆解同赛道爆款钩子与叙事弧线", {"title": topic, "platform": platform})

    if any(k in text for k in ("二创", "复刻", "仿写", "反同质化重写")):
        _add_step("rewrite_viral_clone", "基于爆款骨架完成反同质化新选题二创", {"topic": topic, "target_type": "article"})

    # 3. Editorial Writing & Visual Charts Intents
    if "update_and_theme_wechat_article" not in seen_tools and any(
        k in text for k in ("公众号长文", "深度长文", "深度文章", "写一篇", "写篇", "撰写", "专栏", "长文", "出稿")
    ):
        _add_step("write_deep_article", "四角色协同撰写去 AI 味深度专栏长文", {"topic": topic})

    if "hkr" in low or "传播力评分" in text:
        _add_step("evaluate_article_hkr", "执行 HKR (爽感·知识·共鸣) 三维质量评分", {"article_id": ctx_article_id})

    if any(k in text for k in ("原创度", "查重", "5-gram")):
        _add_step("audit_content_originality", "执行 5-gram 文本重合度与套话审计", {"article_id": ctx_article_id})

    if "update_and_theme_wechat_article" not in seen_tools and (
        any(k in text for k in ("内联排版", "内联html", "公众号排版", "微信排版")) or "inline" in low
    ):
        _add_step(
            "render_wechat_inline_html",
            "编译微信公众号 100% 内联 CSS 排版 HTML",
            {"article_id": ctx_article_id, "theme_id": detected_theme or "vermilion_editorial"},
        )

    if any(k in text for k in ("五端改写", "多平台文案", "五平台文案", "一鱼多吃")):
        _add_step("adapt_five_platform_copy", "改写五平台原生语态定制文案", {"article_id": ctx_article_id, "topic": topic})

    if any(k in text for k in ("对比柱状图", "柱状图", "对比图", "数据图表", "数据对比图")):
        _add_step(
            "render_comparison_bar_chart",
            "渲染出版级双序列量化对比柱状图 PNG",
            {"topic": topic, "aspect": "16:9"},
        )

    if any(k in text for k in ("雷达图", "六维雷达", "能力雷达")):
        _add_step("render_capability_radar_chart", "渲染六维内容竞争力与原创度雷达图 PNG", {"topic": topic})

    if any(k in text for k in ("流程图", "步骤图", "SOP 图", "SOP图")) or "sop" in low:
        _add_step("render_sop_flowchart", "渲染标准化可执行 SOP 流程图卡 PNG", {"topic": topic})

    if any(k in text for k in ("金句海报", "分享海报", "海报")):
        _add_step("render_golden_quote_poster", "渲染 1080×1440 杂志级金句分享海报 PNG", {"topic": topic})

    if any(k in text for k in ("图文套卡", "小红书套卡", "小红书图卡", "切片卡", "3:4套卡", "3:4 图文套卡", "小红书卡片")):
        _add_step(
            "slice_xhs_social_cards",
            "切片渲染小红书 3:4 (1080×1440) 高清图文套卡",
            {"article_id": ctx_article_id, "topic": topic, "max_cards": 5},
        )

    # 4. Flagship Trinity + Audio / Video / Dual-Host Podcast / JianYing Draft Intents
    is_trinity_req = "一源三端" in text or "三端精品" in text
    if is_trinity_req:
        _add_step("create_trinity_benchmark_campaign", "创建一源三端热点对标与爆款基因拆解战役", {"topic_or_trend": topic})
        _add_step("craft_wechat_masterpiece", "精修微信公众号双封面三主题深度好文", {"campaign_id": ctx_campaign_id, "topic": topic})
        _add_step("craft_douyin_short_video", "生成精良抖音 9:16 UI安全区快节奏短视频", {"campaign_id": ctx_campaign_id, "topic": topic})
        _add_step("craft_bilibili_long_video", "生成 B站 16:9 分章节深度中长视频", {"campaign_id": ctx_campaign_id, "topic": topic})

    if any(k in text for k in ("B站长视频", "分章节长视频", "16:9长视频", "B站中长视频")):
        _add_step(
            "craft_bilibili_long_video",
            "生成 B站 16:9 分章节深度中长视频 (.mp4 + .bcc + 剪映包)",
            {"campaign_id": ctx_campaign_id, "topic": topic},
        )

    if any(k in text for k in ("精良抖音", "抖音安全区", "抖音 9:16 短视频")):
        _add_step(
            "craft_douyin_short_video",
            "生成精良抖音 9:16 UI安全区快节奏短视频",
            {"campaign_id": ctx_campaign_id, "topic": topic},
        )

    if any(k in text for k in ("双人播客", "播客", "阿泽", "知夏", "对谈音频")):
        _add_step(
            "produce_dual_host_podcast",
            "合成「阿泽 × 知夏」双人对话播客 MP3 与声波演播室 MP4",
            {"topic": topic, "article_id": ctx_article_id, "num_turns": 4, "aspect_ratio": "9:16", "render_video": True},
        )
    elif not is_trinity_req and "craft_douyin_short_video" not in seen_tools and any(
        k in text for k in ("短视频", "多轨视频", "口播视频", "视频成片")
    ):
        _add_step("compose_short_video", "合成多轨配音+花字字幕+闪避BGM短视频成片", {"topic": topic, "aspect_ratio": "9:16"})
    elif any(k in low for k in ("tts",)) or any(k in text for k in ("语音配音", "配音合成")):
        _add_step("synthesize_neural_tts", "合成中文神经网络语音配音 MP3", {"text": f"围绕{topic}的核心效率突破与实操指南。"})

    if any(k in text for k in ("多比例封面", "三比例封面", "视频封面", "封面套件")):
        _add_step("generate_multi_ratio_covers", "生成 9:16 / 3:4 / 16:9 三比例封面套件", {"title": topic})

    if any(k in text for k in ("数字人", "画中画")) or "pip" in low:
        _add_step("overlay_digital_human_pip", "叠加音频响应数字人主播口播画中画", {"video_project_id": ctx_video_id, "preset": "analyst_aze"})

    if (
        any(k in low for k in ("omnicut", "nle"))
        or any(k in text for k in ("时间轴精剪", "时间轴剪辑", "内置剪辑", "关键帧", "青橙调色", "电影青橙", "AE动效"))
    ) and not (is_omnicut_scenedetect or wants_interchange or wants_mlt_or_nle_render):
        tgt = "bilibili" if ("B站" in text or "16:9" in text) else "douyin"
        if ctx_nle_id <= 0 and ctx_studio != "omnicut" and "当前" not in text and "全片" not in text:
            _add_step(
                "import_to_omnicut_nle",
                "导入工程至内置 OmniCut 五轨关键帧时间轴剪辑台",
                {"source_type": f"trinity_{tgt}", "source_id": ctx_campaign_id or 1, "target": tgt, "title": topic},
            )
        _add_step(
            "ai_edit_omnicut_timeline",
            "应用 AE 关键帧曲线、智能转场与电影青橙调色",
            {
                "project_id": ctx_nle_id,
                "operation": "auto_keyframes",
                "prompt": text,
                "color_grade": "cinema_teal_orange",
            },
        )
        if any(k in text for k in ("渲染", "导出MP4", "母带", "合成导出")):
            _add_step(
                "render_omnicut_nle_master",
                "编译导出五轨关键帧母带 MP4",
                {"project_id": ctx_nle_id, "resolution": "720p", "backend_engine": "mlt_melt"},
            )

    if "import_jianying_draft_to_omnicut" not in seen_tools and (
        any(k in text for k in ("剪映", "草稿包", "可编辑草稿")) or "capcut" in low
    ):
        _add_step(
            "export_jianying_pro_draft",
            "导出剪映专业版四轨微秒时间轴草稿 .zip",
            {"project_id": ctx_video_id, "topic": topic, "aspect_ratio": "9:16"},
        )

    # 5. Titles / Compliance / Bundle / Calendar Scheduling Intents
    if any(k in low for k in ("a/b", "ab标题", "ctr")) or any(k in text for k in ("爆款标题", "候选标题", "标题")):
        _add_step(
            "generate_ab_ctr_titles",
            "生成四原型爆款 A/B 候选标题并按五维 CTR 模型打分优选",
            {"topic": topic, "platform": platform},
        )

    if any(k in text for k in ("合规校验", "违禁词", "广告法", "合规检查")):
        _add_step(
            "validate_five_platform_compliance",
            "执行五平台字数红线与广告法违禁词自动修复核验",
            {"article_id": ctx_article_id, "video_id": ctx_video_id, "topic": topic},
        )

    if any(k in text for k in ("发布包", "发布物料包", "五端打包", "矩阵发布包")):
        _add_step(
            "package_omnimedia_publish_bundle",
            "打包五平台合规发布物料 .zip 归档包",
            {"article_id": ctx_article_id, "video_id": ctx_video_id, "topic": topic},
        )

    if "move_calendar_card_stage" not in seen_tools and "manage_cron_automation_rule" not in seen_tools and any(
        k in text for k in ("内容日历", "排入日历", "日历排期", "排期卡片", "排期", "排入")
    ):
        _add_step(
            "schedule_content_calendar",
            "将优胜标题与产出物料排入多平台内容日历看板",
            {
                "topic": topic,
                "article_id": ctx_article_id,
                "video_project_id": ctx_video_id,
                "stage": "scheduled",
                "target_platforms": ["wechat_mp", "xiaohongshu", "douyin"],
                "priority": "high",
            },
        )

    if any(k in text for k in ("全链路流水线", "批量工作流")) or "autopilot" in low:
        _add_step("run_full_autopilot_dag", "执行五阶段全链路 Autopilot 自动生产 DAG", {"query_or_url": topic})

    # Ensure a rich multi-step plan for open-ended creation prompts while keeping focused UI mutations surgical
    if len(planned) == 0:
        default_chain = [
            ("run_storm_topic_research", "围绕主题执行 STORM 三视角深度取证调研", {"topic": topic}),
            ("write_deep_article", "四角色协同撰写深度专栏主稿", {"topic": topic}),
            ("render_comparison_bar_chart", "生成配套量化效能对比柱状图", {"topic": topic}),
            ("generate_ab_ctr_titles", "优选高点击率四原型 A/B 标题", {"topic": topic, "platform": platform}),
        ]
        for tname, reason, args in default_chain:
            _add_step(tname, reason, args)
        if not planned and allowed_set:
            for tname in list(allowed_set)[: min(3, step_cap)]:
                _add_step(tname, "调用授权基础能力工具完成创作任务", {"topic": topic})
    elif len(planned) == 1 and step_cap >= 2 and planned[0]["tool"] not in _ATOMIC_FOCUSED_UI_TOOLS:
        only_tool = planned[0]["tool"]
        companion_candidates = [
            ("generate_ab_ctr_titles", "配套生成四原型爆款 A/B 候选标题", {"topic": topic, "platform": platform}),
            ("render_comparison_bar_chart", "配套生成主题量化对比柱状图", {"topic": topic}),
            ("schedule_content_calendar", "同步排入多平台内容日历看板", {"topic": topic, "stage": "scheduled"}),
        ]
        for tname, reason, args in companion_candidates:
            if tname != only_tool:
                _add_step(tname, reason, args)
                if len(planned) >= 2:
                    break

    return {
        "topic": topic,
        "platform": platform,
        "ui_context": norm_ctx,
        "video_urls": video_urls,
        "web_urls": web_urls,
        "steps": planned[:step_cap],
    }


# ---------------------------------------------------------------------------
# Summary Markdown Renderer
# ---------------------------------------------------------------------------


def _summarize_tool_trace_line(trace: dict[str, Any]) -> str:
    res = trace.get("result") if isinstance(trace.get("result"), dict) else {}
    tname = str(trace.get("tool_name") or "")

    if tname == "generate_ab_ctr_titles":
        cands = res.get("candidates") or []
        if isinstance(cands, list) and cands:
            top = cands[0]
            return (
                f"冠军标题：**「{top.get('title')}」**（综合 CTR 评分 `{top.get('total_score', top.get('score', 0))}` 分 · "
                f"{top.get('archetype', '优选原型')}，共评估 {len(cands)} 组候选）"
            )
    if tname in (
        "render_comparison_bar_chart",
        "render_capability_radar_chart",
        "render_sop_flowchart",
        "render_golden_quote_poster",
    ):
        if res.get("url"):
            return f"已生成高清图表 `{res.get('filename', '')}`（`{res.get('width')}×{res.get('height')}`）→ [预览图表]({res['url']})"
    if tname == "schedule_content_calendar":
        item = res.get("item") if isinstance(res.get("item"), dict) else res
        cid = item.get("id") or res.get("id")
        return (
            f"已写入内容日历 **#{cid}** · 标题：「{item.get('title', '')}」 · "
            f"阶段：`{item.get('stage', 'scheduled')}` · 计划时间：`{item.get('scheduled_for', '')}`"
        )
    if tname == "move_calendar_card_stage":
        item = res.get("item") if isinstance(res.get("item"), dict) else {}
        return f"排期卡片 **#{res.get('item_id', item.get('id', ''))}** 已更新至阶段 `{res.get('stage', item.get('stage', ''))}`"
    if tname == "manage_cron_automation_rule":
        rule = res.get("rule") if isinstance(res.get("rule"), dict) else {}
        if rule:
            return f"定时规则 **#{rule.get('id', '')}**「{rule.get('name', '')}」（`{rule.get('cron_expr', '')}` · 动作 `{res.get('action', '')}`）"
        return f"已读取 Cron 自动化规则共 `{res.get('count', len(res.get('rules') or []))}` 条"
    if tname in ("write_deep_article", "rewrite_viral_clone"):
        return f"已落库文章 **#{res.get('id', '')}**《{res.get('title', '')}》（约 `{len(str(res.get('markdown_content') or ''))}` 字）"
    if tname == "update_and_theme_wechat_article":
        return (
            f"文章 **#{res.get('article_id', '')}** 已切换为 **{res.get('theme_name', res.get('theme_id', ''))}** "
            f"(`{res.get('theme_id', '')}` · 内联 HTML `{res.get('html_length', 0)}` 字符)"
        )
    if tname == "list_and_inspect_articles":
        return f"已检视 `{res.get('article_count', 0)}` 篇公众号文稿与 `{res.get('theme_count', 14)}` 套内联排版主题"
    if tname == "render_wechat_inline_html":
        html_str = str(res.get("html") or res.get("inline_html") or "")
        return f"已编译微信公众号内联 CSS 排版 HTML（`{len(html_str)}` 字符）"
    if tname == "slice_xhs_social_cards":
        cards = res.get("cards") or []
        return f"已渲染小红书 3:4 图文套卡 `{len(cards)}` 张"
    if tname == "produce_dual_host_podcast":
        return f"已合成双人播客（时长 `{res.get('duration_sec', 0)}s`）· 音频 `{res.get('audio_url', '')}` · 视频 `{res.get('video_url', '')}`"
    if tname == "auto_cut_omnicut_scenedetect":
        return f"OmniCut 工程 **#{res.get('project_id', '')}** 已通过 `{res.get('engine', 'PySceneDetect')}` 完成智能镜头切分"
    if tname == "export_omnicut_interchange_format":
        return (
            f"已导出 `{res.get('target_format', 'fcpxml')}` 专业交换工程 `{res.get('file_name', '')}` "
            f"→ `{res.get('download_url') or res.get('zip_url') or ''}`"
        )
    if tname == "render_omnicut_nle_master":
        return (
            f"已使用 `{res.get('backend_engine') or res.get('backend_engine_requested') or 'mlt_melt'}` 渲染五轨母带 MP4 "
            f"→ `{res.get('video_url') or res.get('render_output_url') or ''}`"
        )
    if tname == "manage_creator_subscription":
        sub = res.get("subscription") if isinstance(res.get("subscription"), dict) else {}
        if sub:
            return f"订阅源 **#{sub.get('id', '')}**「{sub.get('name', '')}」（`{sub.get('sub_type', '')}` · 动作 `{res.get('action', '')}`）"
        return f"创作者订阅池共 `{res.get('count', 0)}` 条订阅源"
    if tname == "configure_and_probe_connector":
        if res.get("action") == "probe_all":
            return f"已完成 `{res.get('total', 16)}` 个开源巨无霸接入点并发探活（原生就绪 `{res.get('native_ready_count', 16)}` 个）"
        return f"接入点 `{res.get('connector_id', '')}` 状态：`{res.get('status', 'ready')}`（有效路由 `{res.get('effective_route', 'embedded_native')}`）"
    if tname == "export_ecosystem_blueprints":
        return f"已导出开源自动化蓝图（n8n / Dify / MCP / Docker）→ `{res.get('primary_download_url', '')}`"
    if tname == "export_jianying_pro_draft":
        return f"已导出剪映专业版四轨草稿包 → `{res.get('zip_url') or res.get('zip_path') or ''}`"
    if tname in ("package_omnimedia_publish_bundle", "dispatch_platform_publish_job"):
        return f"已执行多端合规分发任务 → `{res.get('bundle_url') or res.get('bundle_path') or res.get('action', 'done')}`"
    if tname in ("run_storm_topic_research", "build_evidence_dossier"):
        did = res.get("dossier_id") or res.get("id")
        return f"已建立主题证据档案 **#{did}**"
    return f"执行完成（耗时 `{trace.get('duration_ms', 0)} ms`）"


def _compose_agent_reply_markdown(
    *,
    topic: str,
    engine_mode: str,
    skill_spec: SkillSpec | None,
    plan: list[dict[str, Any]],
    tool_traces: list[dict[str, Any]],
    deliverables: list[dict[str, Any]],
    total_ms: float,
    llm_final_text: str = "",
) -> str:
    mode_badge = "Live LLM ReAct Function-Calling" if engine_mode == "live_llm_react" else "Smart Intent ReAct Planner"
    lines: list[str] = []
    if llm_final_text.strip():
        lines.append(llm_final_text.strip())
        lines.append("")

    skill_line = f" · 绑定技能：`{skill_spec.display_name}`" if skill_spec else ""
    lines.append(f"### 🤖 Agent 自主编排交付报告（主题：「{topic}」）")
    lines.append(f"- **执行引擎**：`{mode_badge}`{skill_line}")
    lines.append(f"- **调用工具链**：共执行 **{len(tool_traces)}** 个真实基础能力工具（总耗时 `{total_ms} ms`）")
    lines.append("")
    lines.append("#### 🛠️ ReAct 工具执行轨迹与结果")

    for idx, tr in enumerate(tool_traces, start=1):
        icon = "✅" if tr.get("ok") else "⚠️"
        detail = _summarize_tool_trace_line(tr)
        lines.append(f"{idx}. {icon} **{tr.get('display_name', tr.get('tool_name'))}** (`{tr.get('tool_name')}` · `{tr.get('duration_ms')} ms`) — {detail}")

    # Highlight A/B Title table if generated
    for tr in tool_traces:
        if tr.get("tool_name") == "generate_ab_ctr_titles" and isinstance(tr.get("result"), dict):
            cands = tr["result"].get("candidates") or []
            if isinstance(cands, list) and cands:
                lines.append("")
                lines.append("#### 🏆 爆款 A/B 标题五维 CTR 评分榜单")
                lines.append("| 排名 | 原型 | 候选标题 | 综合得分 |")
                lines.append("| :--- | :--- | :--- | :--- |")
                for rank_i, c in enumerate(cands[:4], start=1):
                    lines.append(
                        f"| #{rank_i} | {c.get('archetype', '-')} | {c.get('title', '')} | **{c.get('total_score', c.get('score', 0))}** |"
                    )

    # Embed rendered chart previews directly in Markdown
    chart_delivs = [d for d in deliverables if d.get("kind") == "chart" and d.get("url")]
    if chart_delivs:
        lines.append("")
        lines.append("#### 📊 生成视觉图表资产")
        for cd in chart_delivs:
            lines.append(f"- **{cd.get('label')}**：`{cd['url']}`")
            lines.append(f"  ![{cd.get('label')}]({cd['url']})")

    other_delivs = [d for d in deliverables if d.get("kind") != "chart"]
    if other_delivs:
        lines.append("")
        lines.append("#### 📦 已落库与可下载产物清单")
        for d in other_delivs:
            link_suffix = f"（`{d['url']}`）" if d.get("url") else ""
            lines.append(f"- **{d.get('label', d.get('kind'))}**{link_suffix}")

    return "\n".join(lines)


# ---------------------------------------------------------------------------
# Live LLM ReAct Path + Unified Dual-Path Entrypoint
# ---------------------------------------------------------------------------


def _emit_step_progress(
    *,
    session_id: str,
    task_id: int | str | None,
    phase: str,
    progress: float,
    step_text: str,
    extra: dict[str, Any] | None = None,
) -> None:
    payload: dict[str, Any] = {
        "session_id": session_id,
        "phase": phase,
        "step": step_text,
        "progress": round(progress, 1),
    }
    if extra:
        payload.update(extra)

    publish_event(
        f"agent.{phase}",
        "agent_runtime",
        entity_id=session_id,
        payload=payload,
    )
    if task_id is not None and str(task_id).strip() != "":
        if str(task_id).isdigit():
            status = "completed" if phase == "final" else "running"
            update_task(int(task_id), progress, step_text, status=status)
        publish_task_progress(
            task_id=task_id,
            progress=progress,
            step=step_text,
            status="completed" if phase == "final" else "running",
            stage=phase,
            source_module="agent_runtime",
            extra=payload,
        )


def _bind_ui_context_to_args(fn_name: str, parsed_args: dict[str, Any], norm_ctx: dict[str, Any]) -> dict[str, Any]:
    """Fill missing/zero entity IDs from live ``ui_context`` when an LLM or user omits explicit IDs."""
    out = dict(parsed_args or {})
    spec = get_tool_spec(fn_name)
    props = (spec.parameters_schema.get("properties") or {}) if spec else {}

    if "article_id" in props and not _safe_int(out.get("article_id")) and norm_ctx["article_id"]:
        out["article_id"] = norm_ctx["article_id"]
    if "campaign_id" in props and not _safe_int(out.get("campaign_id")) and norm_ctx["campaign_id"]:
        out["campaign_id"] = norm_ctx["campaign_id"]
    if fn_name in (
        "inspect_omnicut_timeline",
        "auto_cut_omnicut_scenedetect",
        "export_omnicut_interchange_format",
        "ai_edit_omnicut_timeline",
        "render_omnicut_nle_master",
    ) and "project_id" in props and not _safe_int(out.get("project_id")) and norm_ctx["nle_project_id"]:
        out["project_id"] = norm_ctx["nle_project_id"]
    if "video_project_id" in props and not _safe_int(out.get("video_project_id")) and norm_ctx["video_project_id"]:
        out["video_project_id"] = norm_ctx["video_project_id"]
    if "video_id" in props and not _safe_int(out.get("video_id")) and norm_ctx["video_project_id"]:
        out["video_id"] = norm_ctx["video_project_id"]
    if "asset_id" in props and not _safe_int(out.get("asset_id")) and norm_ctx["asset_id"]:
        out["asset_id"] = norm_ctx["asset_id"]
    if "dossier_id" in props and not _safe_int(out.get("dossier_id")) and norm_ctx["dossier_id"]:
        out["dossier_id"] = norm_ctx["dossier_id"]
    if fn_name == "move_calendar_card_stage" and not _safe_int(out.get("item_id")) and norm_ctx["calendar_item_id"]:
        out["item_id"] = norm_ctx["calendar_item_id"]
    if fn_name == "manage_cron_automation_rule" and not _safe_int(out.get("rule_id")) and norm_ctx["rule_id"]:
        out["rule_id"] = norm_ctx["rule_id"]
    if fn_name in ("manage_creator_subscription", "sync_creator_subscriptions") and not _safe_int(out.get("sub_id")) and norm_ctx["sub_id"]:
        out["sub_id"] = norm_ctx["sub_id"]
    return out


def _compute_ui_effects(
    tool_traces: list[dict[str, Any]],
    deliverables: list[dict[str, Any]],
    norm_ctx: dict[str, Any],
) -> dict[str, Any]:
    """Derive mutated workspace studios, recommended studio jump target, and resolved entity IDs for live React sync."""
    mutated_studios: list[str] = []
    entity_ids: dict[str, int] = {}

    def _add_studio(view_val: Any) -> None:
        st = _canonical_studio_key(view_val)
        if st and st not in mutated_studios:
            mutated_studios.append(st)

    def _set_eid(key: str, val: Any) -> None:
        iv = _safe_int(val)
        if iv > 0:
            entity_ids[key] = iv

    for k in (
        "campaign_id",
        "article_id",
        "nle_project_id",
        "video_project_id",
        "asset_id",
        "dossier_id",
        "calendar_item_id",
        "rule_id",
        "sub_id",
    ):
        _set_eid(k, norm_ctx.get(k))

    for tr in tool_traces:
        if not tr.get("ok"):
            continue
        tname = str(tr.get("tool_name") or "")
        spec = get_tool_spec(tname)
        tview = tr.get("traditional_view") or (spec.traditional_view if spec else "")
        _add_studio(tview)

        args = tr.get("arguments") if isinstance(tr.get("arguments"), dict) else {}
        res = tr.get("result") if isinstance(tr.get("result"), dict) else {}

        _set_eid("article_id", res.get("article_id") or args.get("article_id"))
        _set_eid("campaign_id", res.get("campaign_id") or args.get("campaign_id"))
        _set_eid("dossier_id", res.get("dossier_id") or args.get("dossier_id"))
        _set_eid("video_project_id", res.get("video_project_id") or args.get("video_project_id"))
        _set_eid("asset_id", res.get("asset_id") or res.get("media_asset_id") or res.get("audio_asset_id"))
        _set_eid("rule_id", res.get("rule_id") or (res.get("rule") or {}).get("id" if isinstance(res.get("rule"), dict) else ""))
        _set_eid("sub_id", res.get("sub_id") or (res.get("subscription") or {}).get("id" if isinstance(res.get("subscription"), dict) else ""))

        if tname in ("write_deep_article", "rewrite_viral_clone") and res.get("id"):
            _set_eid("article_id", res.get("id"))
        if tname == "update_and_theme_wechat_article" and _safe_int(res.get("campaign_id")) > 0:
            _add_studio("trinity")
        if tname == "manage_studio_settings_and_prompts" and str(res.get("action") or "") in (
            "list_prompts",
            "get_prompt",
            "update_prompt",
        ):
            _add_studio("aihot")
        if tname in (
            "inspect_omnicut_timeline",
            "import_to_omnicut_nle",
            "import_jianying_draft_to_omnicut",
            "auto_cut_omnicut_scenedetect",
            "export_omnicut_interchange_format",
            "ai_edit_omnicut_timeline",
            "render_omnicut_nle_master",
        ):
            _set_eid(
                "nle_project_id",
                res.get("project_id")
                or res.get("id")
                or ((res.get("project") or {}).get("id") if isinstance(res.get("project"), dict) else 0)
                or args.get("project_id"),
            )
        if tname in ("schedule_content_calendar", "move_calendar_card_stage"):
            item_d = res.get("item") if isinstance(res.get("item"), dict) else {}
            _set_eid("calendar_item_id", res.get("item_id") or item_d.get("id") or res.get("id"))

    for d in deliverables:
        if not isinstance(d, dict):
            continue
        _add_studio(d.get("view"))
        _set_eid("article_id", d.get("article_id"))
        _set_eid("campaign_id", d.get("campaign_id"))
        _set_eid("nle_project_id", d.get("nle_project_id"))
        _set_eid("video_project_id", d.get("video_project_id"))
        _set_eid("calendar_item_id", d.get("calendar_id"))
        _set_eid("rule_id", d.get("rule_id"))
        _set_eid("sub_id", d.get("sub_id"))

    active_studio = norm_ctx.get("active_studio") or ""
    if active_studio and active_studio in mutated_studios:
        recommended_studio = active_studio
    elif mutated_studios:
        recommended_studio = mutated_studios[-1]
    else:
        recommended_studio = active_studio or "trinity"

    return {
        "mutated_studios": mutated_studios,
        "recommended_studio": recommended_studio,
        "entity_ids": entity_ids,
        "refresh_required": len(mutated_studios) > 0,
    }


def _try_live_llm_react_loop(
    *,
    prompt: str,
    session_id: str,
    topic: str,
    skill_spec: SkillSpec | None,
    allowed_tools: list[str] | None,
    max_steps: int,
    task_id: int | str | None,
    prior_messages: list[dict[str, Any]],
    ui_context: dict[str, Any] | None = None,
) -> dict[str, Any] | None:
    """Attempt native OpenAI-compatible tool-calling ReAct loop; return None if unconfigured or unsupported on step 0."""
    if not is_agent_llm_configured():
        return None

    norm_ctx = normalize_ui_context(ui_context)
    cfg = resolve_agent_llm_config()
    endpoint = cfg["base_url"]
    if not endpoint.endswith("/chat/completions"):
        endpoint = f"{endpoint}/chat/completions"

    openai_tools = export_openai_tools(allowed_tools)
    if not openai_tools:
        openai_tools = export_openai_tools()

    skill_context = ""
    if skill_spec is not None:
        skill_context = (
            f"\n\n当前激活技能：{skill_spec.display_name} ({skill_spec.name})\n"
            f"优先绑定工具：{', '.join(skill_spec.bound_tools)}\n"
            f"技能 SOP 指引：\n{skill_spec.instructions_md[:2500]}"
        )

    ui_ctx_lines: list[str] = []
    if any(v for v in norm_ctx.values()):
        ui_ctx_lines.append("\n\n当前用户在前端打开的工作台实时上下文 (ui_context)：")
        if norm_ctx["active_studio"]:
            ui_ctx_lines.append(f"- 当前活跃工作台 (active_studio): {norm_ctx['active_studio']}")
        if norm_ctx["active_topic"]:
            ui_ctx_lines.append(f"- 当前焦点选题 (active_topic): {norm_ctx['active_topic']}")
        for id_k in ("campaign_id", "article_id", "nle_project_id", "video_project_id", "asset_id", "dossier_id", "calendar_item_id"):
            if norm_ctx.get(id_k):
                ui_ctx_lines.append(f"- 当前 {id_k}: {norm_ctx[id_k]}")
        ui_ctx_lines.append(
            "当用户说“当前文章”、“当前时间轴”、“当前选题”、“当前素材”等相对指代时，必须优先将该上下文中的对应 ID 传给原子工具！"
        )
    ui_context_block = "\n".join(ui_ctx_lines)

    sys_prompt = (
        "你是 OmniMedia Studio（声浪工坊）的全媒体创作与全工作台直控 ReAct 智能体。"
        "你拥有覆盖全部 15 个工作台的 64 项原子 Python 工具（Tools），人工在界面能点击的任何操作（热榜与订阅管理、视频批量抓取与音轨字幕提取、"
        "14 套文颜 @wenyan-md/core 与 doocs/md 公众号主题实时切换、OmniCut 五轨时间轴 PySceneDetect 智能切镜 / MLT C++ 渲染 / 达芬奇 .fcpxml 导出、"
        "排期看板状态流转与 Cron 定时规则、16 大开源接入点探活与 n8n/Dify 蓝图导出、五端合规分发与系统人设/27套提示词管理），你都必须直接调用对应工具真实落库执行，"
        "严禁口头假装已执行而不调用工具。最后用清晰的中文 Markdown 汇总所有真实变更、产物与评分。"
        f"{skill_context}{ui_context_block}"
    )

    llm_messages: list[dict[str, Any]] = [{"role": "system", "content": sys_prompt}]
    for pm in prior_messages[-6:]:
        role = str(pm.get("role") or "")
        if role in ("user", "assistant") and pm.get("content"):
            llm_messages.append({"role": role, "content": str(pm["content"])[:1800]})
    llm_messages.append({"role": "user", "content": prompt})

    headers = {"Content-Type": "application/json"}
    if cfg["api_key"]:
        headers["Authorization"] = f"Bearer {cfg['api_key']}"

    plan: list[dict[str, Any]] = []
    tool_traces: list[dict[str, Any]] = []
    deliverables: list[dict[str, Any]] = []
    final_content = ""

    for turn_idx in range(1, max_steps + 1):
        payload: dict[str, Any] = {
            "model": cfg["model"],
            "messages": llm_messages,
            "tools": openai_tools,
            "tool_choice": "auto",
            "temperature": 0.4,
            "max_tokens": 1600,
        }
        try:
            with httpx.Client(timeout=45.0) as client:
                resp = client.post(endpoint, json=payload, headers=headers)
                if resp.status_code >= 400:
                    if not tool_traces:
                        return None
                    break
                data = resp.json()
        except Exception:
            if not tool_traces:
                return None
            break

        choices = data.get("choices") if isinstance(data, dict) else None
        if not choices or not isinstance(choices, list):
            if not tool_traces:
                return None
            break

        msg = choices[0].get("message") or {}
        assistant_text = str(msg.get("content") or "").strip()
        tool_calls = msg.get("tool_calls") if isinstance(msg.get("tool_calls"), list) else []

        if not tool_calls:
            if not tool_traces:
                # Model answered with plain text without calling any real tools; fall back to Smart Intent Planner so tools actually run!
                return None
            final_content = assistant_text
            break

        thought_text = assistant_text or f"第 {turn_idx} 轮思考：调用 {', '.join(tc.get('function', {}).get('name', '') for tc in tool_calls)}"
        _emit_step_progress(
            session_id=session_id,
            task_id=task_id,
            phase="thought",
            progress=min(85.0, 12.0 + turn_idx * 12.0),
            step_text=thought_text[:140],
        )

        llm_messages.append(
            {
                "role": "assistant",
                "content": assistant_text or None,
                "tool_calls": tool_calls,
            }
        )

        for tc in tool_calls:
            tc_id = str(tc.get("id") or f"call_{len(tool_traces) + 1}")
            fn_obj = tc.get("function") or {}
            fn_name = str(fn_obj.get("name") or "").strip()
            raw_fn_args = fn_obj.get("arguments") or "{}"

            if get_tool_spec(fn_name) is None:
                obs = {"ok": False, "error": f"Unknown tool {fn_name}"}
                llm_messages.append(
                    {"role": "tool", "tool_call_id": tc_id, "name": fn_name, "content": json.dumps(obs, ensure_ascii=False)}
                )
                continue

            parsed_args: dict[str, Any] = {}
            if isinstance(raw_fn_args, dict):
                parsed_args = raw_fn_args
            elif isinstance(raw_fn_args, str):
                try:
                    loaded = json.loads(raw_fn_args)
                    if isinstance(loaded, dict):
                        parsed_args = loaded
                except json.JSONDecodeError:
                    parsed_args = {"topic": topic}

            parsed_args = _bind_ui_context_to_args(fn_name, parsed_args, norm_ctx)

            step_no = len(tool_traces) + 1
            spec = get_tool_spec(fn_name)
            label = spec.display_name if spec else fn_name
            plan.append({"step": step_no, "tool": fn_name, "label": label, "args": parsed_args})

            _emit_step_progress(
                session_id=session_id,
                task_id=task_id,
                phase="tool_call",
                progress=min(90.0, 18.0 + step_no * 14.0),
                step_text=f"调用工具 {label} ({fn_name})",
                extra={"tool_name": fn_name, "arguments": parsed_args},
            )

            run_res = invoke_tool_direct(
                tool_name=fn_name,
                arguments=parsed_args,
                mode="agent",
                session_id=session_id,
            )
            step_deliv = list(run_res.get("deliverables") or [])
            deliverables.extend(step_deliv)

            trace_entry = {
                "step": step_no,
                "thought": thought_text,
                "label": label,
                "tool_name": fn_name,
                "display_name": label,
                "traditional_view": run_res.get("traditional_view", ""),
                "traditional_api": run_res.get("traditional_api", ""),
                "ok": bool(run_res.get("ok")),
                "duration_ms": run_res.get("duration_ms", 0.0),
                "arguments": run_res.get("arguments", parsed_args),
                "deliverables": step_deliv,
                "result": run_res.get("result"),
            }
            trace_entry["summary"] = _summarize_tool_trace_line(trace_entry)
            tool_traces.append(trace_entry)

            compact_obs = build_result_preview(run_res.get("result"))
            obs_str = json.dumps(compact_obs, ensure_ascii=False)
            append_agent_message(
                session_id=session_id,
                role="tool",
                content=obs_str,
                engine_mode="live_llm_react",
                deliverables=step_deliv,
                tool_call_id=tc_id,
                tool_name=fn_name,
            )
            llm_messages.append(
                {
                    "role": "tool",
                    "tool_call_id": tc_id,
                    "name": fn_name,
                    "content": obs_str,
                }
            )
            _emit_step_progress(
                session_id=session_id,
                task_id=task_id,
                phase="tool_result",
                progress=min(94.0, 22.0 + step_no * 14.0),
                step_text=f"完成 {label} ({run_res.get('duration_ms', 0)} ms)",
                extra={"tool_name": fn_name, "ok": run_res.get("ok"), "deliverables": step_deliv},
            )

    return {
        "engine_mode": "live_llm_react",
        "plan": plan,
        "tool_traces": tool_traces,
        "deliverables": deliverables,
        "llm_final_text": final_content,
    }


_ENTITY_MENTION_RE = re.compile(
    r"@(HotTrend|AihotSignal|SignalCluster|CreatorSubscription|MediaAsset|BrollClip|TopicDossier|ViralDisassembly|TrinityCampaign|EditorialArticle|ScrapedArticle|VideoProject|OmniCutTimeline|CalendarCard|PublishJob|EcosystemConnector):([A-Za-z0-9_.-]+)"
)

_ENTITY_KEY_TO_UI_CTX_FIELD: dict[str, tuple[str, str]] = {
    "TrinityCampaign": ("campaign_id", "trinity_campaigns"),
    "EditorialArticle": ("article_id", "articles"),
    "OmniCutTimeline": ("nle_project_id", "omnicut_projects"),
    "VideoProject": ("video_project_id", "video_projects"),
    "MediaAsset": ("asset_id", "media_assets"),
    "BrollClip": ("asset_id", "broll_library"),
    "TopicDossier": ("dossier_id", "topic_dossiers"),
    "CalendarCard": ("calendar_item_id", "content_calendar"),
    "CreatorSubscription": ("sub_id", "creator_subscriptions"),
}

_PURE_READ_ONLY_TOOLS = frozenset(
    {
        "query_hot_trends",
        "rank_aihot_signals",
        "probe_video_url",
        "search_broll_footage",
        "list_and_inspect_articles",
        "inspect_omnicut_timeline",
        "list_ecosystem_connectors",
        "evaluate_article_hkr",
        "audit_content_originality",
        "list_business_domains_and_entities",
        "query_entity_instances",
    }
)


def _is_read_only_tool_call(tool_name: str, step_args: dict[str, Any]) -> bool:
    if tool_name in _PURE_READ_ONLY_TOOLS:
        return True
    act = str((step_args or {}).get("action") or "").strip().lower()
    if tool_name in ("manage_creator_subscription", "manage_material_library", "manage_cron_automation_rule", "move_calendar_card_stage") and act == "list":
        return True
    if tool_name == "dispatch_platform_publish_job" and act in ("list_jobs", "list_accounts"):
        return True
    if tool_name == "manage_studio_settings_and_prompts" and act in ("", "get_settings", "list_prompts", "get_prompt"):
        return True
    return False


def _resolve_entity_refs_into_ui_context(
    prompt: str,
    entity_refs: list[str] | None,
    norm_ctx: dict[str, Any],
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """Resolve ``@EntityKey:ID`` / ``@EntityKey:latest`` from prompt & ``entity_refs`` and bind IDs into ``ui_context``."""
    updated_ctx = dict(norm_ctx)
    resolved_entities: list[dict[str, Any]] = []
    clean_refs = [str(r).strip() for r in (entity_refs or []) if str(r).strip()]
    has_mentions = bool(clean_refs) or ("@" in prompt and bool(_ENTITY_MENTION_RE.search(prompt)))
    if not has_mentions:
        return updated_ctx, resolved_entities

    # Try formal packages.domain_ontology.facade first when available
    try:
        from packages.domain_ontology import facade as ont_facade

        if hasattr(ont_facade, "resolve_entity_mentions"):
            ont_res = ont_facade.resolve_entity_mentions(
                prompt_text=prompt,
                explicit_refs=clean_refs,
                active_view=updated_ctx.get("active_studio", ""),
            )
            if isinstance(ont_res, dict) and isinstance(ont_res.get("instances"), list):
                resolved_entities = list(ont_res["instances"])
    except Exception:
        resolved_entities = []

    # Fallback / supplement parsing so norm_ctx entity IDs are always hydrated
    raw_pairs: list[tuple[str, str]] = list(_ENTITY_MENTION_RE.findall(prompt))
    for ref_str in clean_refs:
        m = _ENTITY_MENTION_RE.search(ref_str if ref_str.startswith("@") else f"@{ref_str}")
        if m:
            pair = (m.group(1), m.group(2))
            if pair not in raw_pairs:
                raw_pairs.append(pair)

    if not resolved_entities and raw_pairs:
        from packages.core.database import get_conn, row_to_dict

        with get_conn() as conn:
            for ekey, raw_iid in raw_pairs:
                mapping = _ENTITY_KEY_TO_UI_CTX_FIELD.get(ekey)
                table = mapping[1] if mapping else ""
                resolved_id = raw_iid
                title_val = f"{ekey}:{raw_iid}"
                if table:
                    try:
                        if raw_iid.lower() == "latest":
                            row = conn.execute(f"SELECT * FROM {table} ORDER BY id DESC LIMIT 1").fetchone()
                        elif raw_iid.isdigit():
                            row = conn.execute(f"SELECT * FROM {table} WHERE id = ? LIMIT 1", (int(raw_iid),)).fetchone()
                        else:
                            row = None
                        if row:
                            d = row_to_dict(row) or {}
                            resolved_id = str(d.get("id") or raw_iid)
                            title_val = str(d.get("title") or d.get("name") or d.get("topic") or title_val)
                    except Exception:
                        pass
                resolved_entities.append(
                    {
                        "ref": f"@{ekey}:{resolved_id}",
                        "entity_key": ekey,
                        "instance_id": str(resolved_id),
                        "title": title_val,
                    }
                )

    for ent in resolved_entities:
        if not isinstance(ent, dict):
            continue
        ekey = str(ent.get("entity_key") or "")
        iid_val = _safe_int(ent.get("instance_id"))
        mapping = _ENTITY_KEY_TO_UI_CTX_FIELD.get(ekey)
        if mapping and iid_val > 0 and not updated_ctx.get(mapping[0]):
            updated_ctx[mapping[0]] = iid_val
        if not updated_ctx.get("active_topic") and ent.get("title") and ":" not in str(ent.get("title")):
            updated_ctx["active_topic"] = str(ent["title"])[:48]

    return updated_ctx, resolved_entities


def run_agent_chat(
    prompt: str,
    session_id: str | None = None,
    skill_name: str | None = None,
    allowed_tools: list[str] | None = None,
    max_steps: int = 6,
    task_id: int | str | None = None,
    ui_context: dict[str, Any] | None = None,
    *,
    entity_refs: list[str] | None = None,
    permission_mode: str = "auto_approve",
) -> dict[str, Any]:
    """Execute Context-Aware Dual-Path ReAct Agent turn producing real DB & media mutations plus ``ui_effects``."""
    ensure_agent_tables()
    clean_prompt = str(prompt or "").strip()
    if not clean_prompt:
        raise ValueError("Agent 对话输入 prompt 不能为空")

    t0 = time.perf_counter()
    eff_perm = str(permission_mode or "auto_approve").strip().lower() or "auto_approve"
    norm_ctx, resolved_entities = _resolve_entity_refs_into_ui_context(
        clean_prompt,
        entity_refs,
        normalize_ui_context(ui_context),
    )

    clean_prompt_for_topic = _ENTITY_MENTION_RE.sub("", clean_prompt).strip() or clean_prompt
    has_explicit_topic = bool(
        re.search(r"[「《“\"']([^」》”\"']{2,42})[」》”\"']", clean_prompt_for_topic)
        or re.search(r"(?:围绕|关于|针对|聚焦|主题为|主题是|选题为|选题是)\s*", clean_prompt_for_topic)
    )
    if norm_ctx["active_topic"] and not has_explicit_topic:
        topic = norm_ctx["active_topic"]
    else:
        topic = extract_topic_from_prompt(clean_prompt_for_topic)

    skill_spec = get_skill_spec(skill_name) if skill_name else None
    thinking_trace: list[str] = [
        f"工作台上下文识别：active_studio={norm_ctx.get('active_studio') or 'global'}，topic={topic}，permission_mode={eff_perm}"
    ]
    if resolved_entities:
        thinking_trace.append(
            "已绑定实体实例引用：" + ", ".join(str(e.get("ref") or "") for e in resolved_entities if isinstance(e, dict))
        )

    # Resolve or create persistent session
    existing_session = get_agent_session(session_id) if session_id else None
    if existing_session is None:
        created = create_agent_session(
            title=f"{topic[:28]}",
            mode="agent",
            skill_name=skill_spec.name if skill_spec else (skill_name or ""),
            session_id=session_id,
            metadata={"ui_context": norm_ctx, "entity_refs": entity_refs or []} if (any(v for v in norm_ctx.values()) or entity_refs) else None,
        )
        eff_session_id = str(created["session_id"])
        prior_messages: list[dict[str, Any]] = []
    else:
        eff_session_id = str(existing_session["session_id"])
        prior_messages = list(existing_session.get("messages") or [])

    append_agent_message(
        session_id=eff_session_id,
        role="user",
        content=clean_prompt,
    )

    _emit_step_progress(
        session_id=eff_session_id,
        task_id=task_id,
        phase="thought",
        progress=8.0,
        step_text=f"解析创作意图与工作台上下文：「{topic}」",
        extra={"ui_context": norm_ctx, "resolved_entities": resolved_entities},
    )

    safe_max_steps = max(1, min(8, int(max_steps or 6)))

    # Path 1: Live OpenAI-Compatible Function-Calling ReAct Loop (when not in strict read_only guardrail)
    live_outcome = (
        _try_live_llm_react_loop(
            prompt=clean_prompt,
            session_id=eff_session_id,
            topic=topic,
            skill_spec=skill_spec,
            allowed_tools=allowed_tools,
            max_steps=safe_max_steps,
            task_id=task_id,
            prior_messages=prior_messages,
            ui_context=norm_ctx,
        )
        if eff_perm != "read_only"
        else None
    )

    if live_outcome is not None:
        engine_mode = "live_llm_react"
        executed_driver = "universal_openai_mcp"
        plan = live_outcome["plan"]
        tool_traces = live_outcome["tool_traces"]
        deliverables = live_outcome["deliverables"]
        llm_final_text = live_outcome.get("llm_final_text", "")
        for tr in tool_traces:
            if tr.get("thought"):
                thinking_trace.append(str(tr["thought"]))
    else:
        # Path 2: Zero-Key Deterministic Smart Intent Planner executing real Python tools
        engine_mode = "smart_intent_planner"
        executed_driver = "local_deterministic"
        llm_final_text = ""
        intent_plan = build_smart_intent_plan(
            clean_prompt,
            skill_spec=skill_spec,
            allowed_tools=allowed_tools,
            max_steps=safe_max_steps,
            ui_context=norm_ctx,
        )
        topic = intent_plan["topic"]
        plan = intent_plan["steps"]
        total_steps = max(1, len(plan))
        thinking_trace.append(f"规划 {len(plan)} 步原子工具链：{' -> '.join(s['tool'] for s in plan)}")

        _emit_step_progress(
            session_id=eff_session_id,
            task_id=task_id,
            phase="thought",
            progress=15.0,
            step_text=f"已规划 {len(plan)} 步工具执行链：{' → '.join(s['label'] for s in plan)}",
            extra={"plan": plan},
        )

        inputs: dict[str, Any] = {
            "topic": intent_plan["topic"],
            "platform": intent_plan["platform"],
            "url": (intent_plan["video_urls"] or intent_plan["web_urls"] or [""])[0],
        }
        ctx: dict[str, Any] = dict(inputs)
        for id_key in (
            "campaign_id",
            "article_id",
            "nle_project_id",
            "video_project_id",
            "asset_id",
            "dossier_id",
            "calendar_item_id",
            "rule_id",
            "sub_id",
        ):
            if norm_ctx.get(id_key):
                ctx[id_key] = norm_ctx[id_key]

        tool_traces = []
        deliverables = []

        for idx, step_cfg in enumerate(plan, start=1):
            tname = str(step_cfg["tool"])
            label = str(step_cfg.get("label") or tname)
            reason = str(step_cfg.get("reason") or f"执行第 {idx} 步工具")
            step_args = resolve_step_arguments(tname, step_cfg.get("args") or {}, inputs, ctx)
            step_args = _bind_ui_context_to_args(tname, step_args, norm_ctx)
            thinking_trace.append(f"Step {idx}: {reason} -> {tname}")

            if eff_perm == "read_only" and not _is_read_only_tool_call(tname, step_args):
                blocked_res = {
                    "ok": False,
                    "blocked_by_permission": True,
                    "permission_mode": "read_only",
                    "error": f"当前处于只读权限模式 (read_only)，已拦截写操作工具 {tname}",
                }
                trace_item = {
                    "step": idx,
                    "thought": reason,
                    "label": label,
                    "tool_name": tname,
                    "display_name": label,
                    "traditional_view": "",
                    "traditional_api": "",
                    "ok": False,
                    "blocked": True,
                    "duration_ms": 0.0,
                    "arguments": step_args,
                    "deliverables": [],
                    "result": blocked_res,
                    "summary": blocked_res["error"],
                }
                tool_traces.append(trace_item)
                thinking_trace.append(f"PreToolUse Hook 拦截：{blocked_res['error']}")
                continue

            base_pct = 18.0 + ((idx - 1) / total_steps) * 72.0
            _emit_step_progress(
                session_id=eff_session_id,
                task_id=task_id,
                phase="tool_call",
                progress=base_pct,
                step_text=f"[{idx}/{total_steps}] 调用 {label} (`{tname}`)",
                extra={"step": idx, "tool_name": tname, "reason": reason, "arguments": step_args},
            )

            run_res = invoke_tool_direct(
                tool_name=tname,
                arguments=step_args,
                mode="agent",
                session_id=eff_session_id,
            )
            update_pipeline_context(ctx, tname, run_res.get("result"))
            step_deliv = list(run_res.get("deliverables") or [])
            deliverables.extend(step_deliv)

            trace_item = {
                "step": idx,
                "thought": reason,
                "label": label,
                "tool_name": tname,
                "display_name": run_res.get("display_name", label),
                "traditional_view": run_res.get("traditional_view", ""),
                "traditional_api": run_res.get("traditional_api", ""),
                "ok": bool(run_res.get("ok")),
                "duration_ms": run_res.get("duration_ms", 0.0),
                "arguments": run_res.get("arguments", step_args),
                "deliverables": step_deliv,
                "result": run_res.get("result"),
            }
            trace_item["summary"] = _summarize_tool_trace_line(trace_item)
            tool_traces.append(trace_item)

            append_agent_message(
                session_id=eff_session_id,
                role="tool",
                content=json.dumps(build_result_preview(run_res.get("result")), ensure_ascii=False),
                engine_mode=engine_mode,
                deliverables=step_deliv,
                tool_call_id=f"plan_step_{idx}",
                tool_name=tname,
            )

            done_pct = 18.0 + (idx / total_steps) * 74.0
            _emit_step_progress(
                session_id=eff_session_id,
                task_id=task_id,
                phase="tool_result",
                progress=done_pct,
                step_text=f"[{idx}/{total_steps}] 完成 {label}（{run_res.get('duration_ms', 0)} ms）",
                extra={"step": idx, "tool_name": tname, "ok": run_res.get("ok"), "deliverables": step_deliv},
            )

    total_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    ui_effects = _compute_ui_effects(tool_traces, deliverables, norm_ctx)

    reply_markdown = _compose_agent_reply_markdown(
        topic=topic,
        engine_mode=engine_mode,
        skill_spec=skill_spec,
        plan=plan,
        tool_traces=tool_traces,
        deliverables=deliverables,
        total_ms=total_ms,
        llm_final_text=llm_final_text,
    )

    assistant_msg = append_agent_message(
        session_id=eff_session_id,
        role="assistant",
        content=reply_markdown,
        engine_mode=engine_mode,
        plan=plan,
        tool_traces=tool_traces,
        deliverables=deliverables,
    )
    message_id = int(assistant_msg.get("id") or 0)

    _emit_step_progress(
        session_id=eff_session_id,
        task_id=task_id,
        phase="final",
        progress=100.0,
        step_text=f"Agent 交付完成：执行 {len(tool_traces)} 个工具，产出 {len(deliverables)} 项成果",
        extra={
            "message_id": message_id,
            "engine_mode": engine_mode,
            "tool_count": len(tool_traces),
            "deliverable_count": len(deliverables),
            "ui_effects": ui_effects,
        },
    )

    return {
        "ok": True,
        "session_id": eff_session_id,
        "message_id": message_id,
        "engine_mode": engine_mode,
        "executed_driver": executed_driver,
        "permission_mode": eff_perm,
        "skill_name": skill_spec.name if skill_spec else (skill_name or ""),
        "topic": topic,
        "duration_ms": total_ms,
        "thinking_trace": thinking_trace,
        "plan": plan,
        "plan_steps": plan,
        "tool_traces": tool_traces,
        "tool_calls": tool_traces,
        "deliverables": deliverables,
        "resolved_entities": resolved_entities,
        "ui_context": norm_ctx,
        "ui_effects": ui_effects,
        "reply_markdown": reply_markdown,
        "final_response": reply_markdown,
    }
