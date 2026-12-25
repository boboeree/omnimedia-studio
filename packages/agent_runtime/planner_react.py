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


# ---------------------------------------------------------------------------
# Zero-Key Deterministic Smart Intent Planner
# ---------------------------------------------------------------------------


def build_smart_intent_plan(
    prompt: str,
    *,
    skill_spec: SkillSpec | None = None,
    allowed_tools: list[str] | None = None,
    max_steps: int = 6,
) -> dict[str, Any]:
    """Parse prompt intent, URLs/BV codes, topic, and deliverables into an explicit 2..6 real Tool Plan."""
    text = (prompt or "").strip()
    low = text.lower()
    topic = extract_topic_from_prompt(text)
    platform = _detect_target_platform(text)
    video_urls, web_urls = extract_urls_and_bvids(text)
    step_cap = max(1, min(8, int(max_steps or 6)))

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
        # Check if user asked for specific tools first; if prompt is general or explicitly invokes skill, use skill steps
        for st in skill_spec.pipeline_steps:
            tname = str(st.get("tool") or "")
            _add_step(tname, f"遵循技能「{skill_spec.display_name}」标准工序", st.get("args") or {})

    # 1. Signal & Media Harvesting Intents
    if video_urls:
        _add_step("probe_video_url", "检测到视频平台分享链接/BV号，先探测流信息与清晰度", {"raw_input": video_urls[0]})
        if any(k in text for k in ("下载", "抓取", "提取视频", "无水印", "素材")):
            _add_step(
                "harvest_video_ytdlp",
                "下载并转码标准化 H.264 视频素材入库",
                {"raw_input": video_urls[0], "quality": "720p", "max_seconds": 20},
            )
    elif web_urls:
        _add_step("extract_clean_webpage", "检测到外部网页 URL，提取高信噪比 Markdown 正文", {"url": web_urls[0]})

    if any(k in low for k in ("b-roll", "broll")) or "空镜" in text:
        _add_step("search_broll_footage", "检索主题匹配的免版权 B-Roll 镜头", {"query": topic, "limit": 6})
        if any(k in text for k in ("下载", "入库", "合成", "切片")):
            _add_step("download_broll_clip", "下载/合成标准化 H.264 B-Roll 镜头", {"query": topic, "max_seconds": 6})

    if any(k in text for k in ("分镜切片", "镜头切分", "切分镜头", "高光切片")):
        _add_step("slice_video_shots", "执行 FFmpeg 智能场景切分生成独立分镜", {"max_shots": 4})

    if any(k in text for k in ("去水印", "去重精修", "镜像翻转")):
        _add_step("dewatermark_media_asset", "执行视频安全去水印与镜像微变速去重", {})

    if any(k in low for k in ("aihot", "ai情报")) or "情报排序" in text:
        _add_step("rank_aihot_signals", "检索并按热度聚类排序 AIHOT 高分行业信号", {"query": topic, "limit": 12})

    if any(k in text for k in ("日报", "周报", "月刊", "三刊")):
        ptype = "weekly" if "周报" in text else ("monthly" if "月刊" in text else "daily")
        _add_step("compile_aihot_periodical", f"编译结构化 AIHOT {ptype} 期刊", {"period_type": ptype})

    if any(k in text for k in ("抓热榜", "刷新热榜", "实时热榜")):
        _add_step("crawl_platform_trends", "实时抓取多平台热榜趋势", {"platform": "all", "limit": 8})
    elif any(k in text for k in ("热榜", "热点趋势", "热搜")):
        _add_step("query_hot_trends", "检索本地全网热榜趋势库", {"query": topic, "limit": 12})

    if any(k in text for k in ("订阅源", "同步订阅")) or "rss" in low:
        _add_step("sync_creator_subscriptions", "并发同步创作者 RSS/UP主订阅源", {"limit_per_sub": 5})

    # 2. Research & Viral Replication Intents
    if any(k in low for k in ("storm",)) or any(k in text for k in ("深度调研", "调研", "研究一下", "多视角")):
        _add_step("run_storm_topic_research", "执行 STORM 三视角交叉质询深度调研", {"topic": topic, "mode": "topic"})
    elif any(k in text for k in ("证据档案", "证据池", "横纵分析")) or "dossier" in low:
        _add_step("build_evidence_dossier", "构建横纵分析主题证据档案", {"topic": topic})

    if "拆解视频" in text:
        _add_step("disassemble_viral_video", "拆解目标视频黄金 3 秒钩子与分镜节奏", {"title": topic})
    elif any(k in text for k in ("爆款拆解", "拆解骨架", "拆解文章", "拆解")):
        _add_step("disassemble_viral_article", "拆解同赛道爆款钩子与叙事弧线", {"title": topic, "platform": platform})

    if any(k in text for k in ("二创", "复刻", "仿写", "反同质化重写")):
        _add_step("rewrite_viral_clone", "基于爆款骨架完成反同质化新选题二创", {"topic": topic, "target_type": "article"})

    # 3. Editorial Writing & Visual Charts Intents
    if any(k in text for k in ("公众号长文", "深度长文", "深度文章", "写一篇", "写篇", "撰写", "专栏", "长文", "出稿")):
        _add_step("write_deep_article", "四角色协同撰写去 AI 味深度专栏长文", {"topic": topic})

    if "hkr" in low or "传播力评分" in text:
        _add_step("evaluate_article_hkr", "执行 HKR (爽感·知识·共鸣) 三维质量评分", {})

    if any(k in text for k in ("原创度", "查重", "5-gram")):
        _add_step("audit_content_originality", "执行 5-gram 文本重合度与套话审计", {})

    if any(k in text for k in ("内联排版", "内联html", "公众号排版", "微信排版")) or "inline" in low:
        _add_step("render_wechat_inline_html", "编译微信公众号 100% 内联 CSS 排版 HTML", {"theme_id": "vermilion_editorial"})

    if any(k in text for k in ("五端改写", "多平台文案", "五平台文案", "一鱼多吃")):
        _add_step("adapt_five_platform_copy", "改写五平台原生语态定制文案", {"topic": topic})

    if any(k in text for k in ("对比柱状图", "柱状图", "对比图", "数据图表", "数据对比图")):
        _add_step(
            "render_comparison_bar_chart",
            "渲染出版级双序列量化对比柱状图 PNG",
            {"topic": topic, "aspect": "16:9"},
        )

    if any(k in text for k in ("雷达图", "六维雷达", "能力雷达")):
        _add_step("render_capability_radar_chart", "渲染六维内容竞争力与原创度雷达图 PNG", {"topic": topic})

    if any(k in text for k in ("流程图", "步骤图")) or "sop" in low:
        _add_step("render_sop_flowchart", "渲染标准化可执行 SOP 流程图卡 PNG", {"topic": topic})

    if any(k in text for k in ("金句海报", "分享海报", "海报")):
        _add_step("render_golden_quote_poster", "渲染 1080×1440 杂志级金句分享海报 PNG", {"topic": topic})

    if any(k in text for k in ("图文套卡", "小红书套卡", "小红书图卡", "切片卡", "3:4套卡", "小红书卡片")):
        _add_step("slice_xhs_social_cards", "切片渲染小红书 3:4 (1080×1440) 高清图文套卡", {"topic": topic, "max_cards": 5})

    # 4. Flagship Trinity + Audio / Video / Dual-Host Podcast / JianYing Draft Intents
    is_trinity_req = "一源三端" in text or "三端精品" in text
    if is_trinity_req:
        _add_step("create_trinity_benchmark_campaign", "创建一源三端热点对标与爆款基因拆解战役", {"topic_or_trend": topic})
        _add_step("craft_wechat_masterpiece", "精修微信公众号双封面三主题深度好文", {"topic": topic})
        _add_step("craft_douyin_short_video", "生成精良抖音 9:16 UI安全区快节奏短视频", {"topic": topic})
        _add_step("craft_bilibili_long_video", "生成 B站 16:9 分章节深度中长视频", {"topic": topic})

    if any(k in text for k in ("B站长视频", "分章节长视频", "16:9长视频", "B站中长视频")):
        _add_step("craft_bilibili_long_video", "生成 B站 16:9 分章节深度中长视频 (.mp4 + .bcc + 剪映包)", {"topic": topic})

    if any(k in text for k in ("精良抖音", "抖音安全区")):
        _add_step("craft_douyin_short_video", "生成精良抖音 9:16 UI安全区快节奏短视频", {"topic": topic})

    if any(k in text for k in ("双人播客", "播客", "阿泽", "知夏", "对谈音频")):
        _add_step(
            "produce_dual_host_podcast",
            "合成「阿泽 × 知夏」双人对话播客 MP3 与声波演播室 MP4",
            {"topic": topic, "num_turns": 4, "aspect_ratio": "9:16", "render_video": True},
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
        _add_step("overlay_digital_human_pip", "叠加音频响应数字人主播口播画中画", {"preset": "analyst_aze"})

    if any(k in low for k in ("omnicut", "nle")) or any(
        k in text for k in ("时间轴精剪", "时间轴剪辑", "内置剪辑", "关键帧", "电影青橙", "AE动效")
    ):
        tgt = "bilibili" if ("B站" in text or "16:9" in text) else "douyin"
        _add_step(
            "import_to_omnicut_nle",
            "导入工程至内置 OmniCut 五轨关键帧时间轴剪辑台",
            {"source_type": f"trinity_{tgt}", "target": tgt, "title": topic},
        )
        _add_step(
            "ai_edit_omnicut_timeline",
            "应用 AE 关键帧曲线、智能转场与电影青橙调色",
            {"operation": "auto_keyframes", "prompt": text, "color_grade": "cinema_teal_orange"},
        )
        if any(k in text for k in ("渲染", "导出MP4", "母带", "合成导出")):
            _add_step("render_omnicut_nle_master", "FFmpeg 编译导出五轨关键帧母带 MP4", {"resolution": "720p"})

    if any(k in text for k in ("剪映", "草稿包", "可编辑草稿")) or "capcut" in low:
        _add_step("export_jianying_pro_draft", "导出剪映专业版四轨微秒时间轴草稿 .zip", {"topic": topic, "aspect_ratio": "9:16"})

    # 5. Titles / Compliance / Bundle / Calendar Scheduling Intents

    if any(k in low for k in ("a/b", "ab标题", "ctr")) or any(k in text for k in ("爆款标题", "候选标题", "标题")):
        _add_step(
            "generate_ab_ctr_titles",
            "生成四原型爆款 A/B 候选标题并按五维 CTR 模型打分优选",
            {"topic": topic, "platform": platform},
        )

    if any(k in text for k in ("合规校验", "违禁词", "广告法", "合规检查")):
        _add_step("validate_five_platform_compliance", "执行五平台字数红线与广告法违禁词自动修复核验", {"topic": topic})

    if any(k in text for k in ("发布包", "发布物料包", "五端打包", "矩阵发布包")):
        _add_step("package_omnimedia_publish_bundle", "打包五平台合规发布物料 .zip 归档包", {"topic": topic})

    if any(k in text for k in ("内容日历", "排入日历", "日历排期", "排期", "排入")):
        _add_step(
            "schedule_content_calendar",
            "将优胜标题与产出物料排入多平台内容日历看板",
            {
                "topic": topic,
                "stage": "scheduled",
                "target_platforms": ["wechat_mp", "xiaohongshu", "douyin"],
                "priority": "high",
            },
        )

    # Ensure a rich multi-step plan (at least 2 real registered tools when max_steps >= 2)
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
    elif len(planned) == 1 and step_cap >= 2:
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
    if tname in ("write_deep_article", "rewrite_viral_clone"):
        return f"已落库文章 **#{res.get('id', '')}**《{res.get('title', '')}》（约 `{len(str(res.get('markdown_content') or ''))}` 字）"
    if tname == "render_wechat_inline_html":
        html_str = str(res.get("html") or res.get("inline_html") or "")
        return f"已编译微信公众号内联 CSS 排版 HTML（`{len(html_str)}` 字符）"
    if tname == "slice_xhs_social_cards":
        cards = res.get("cards") or []
        return f"已渲染小红书 3:4 图文套卡 `{len(cards)}` 张"
    if tname == "produce_dual_host_podcast":
        return f"已合成双人播客（时长 `{res.get('duration_sec', 0)}s`）· 音频 `{res.get('audio_url', '')}` · 视频 `{res.get('video_url', '')}`"
    if tname == "export_jianying_pro_draft":
        return f"已导出剪映专业版四轨草稿包 → `{res.get('zip_url') or res.get('zip_path') or ''}`"
    if tname == "package_omnimedia_publish_bundle":
        return f"已生成五端合规发布物料包 → `{res.get('bundle_url') or res.get('bundle_path') or ''}`"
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
) -> dict[str, Any] | None:
    """Attempt native OpenAI-compatible tool-calling ReAct loop; return None if unconfigured or unsupported on step 0."""
    if not is_agent_llm_configured():
        return None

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

    sys_prompt = (
        "你是 OmniMedia Studio（声浪工坊）的全媒体创作 ReAct 智能体。"
        "你必须通过调用已注册的真实 Python 工具（Tools）来完成调研、写稿、渲染数据图表、生成 A/B 标题、合成双人播客、导出剪映草稿与排入内容日历，"
        "严禁口头假装已生成文件而不调用工具。每次根据用户需求规划并调用 2~6 个工具，最后用清晰的中文 Markdown 汇总所有真实产物与评分。"
        f"{skill_context}"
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


def run_agent_chat(
    prompt: str,
    session_id: str | None = None,
    skill_name: str | None = None,
    allowed_tools: list[str] | None = None,
    max_steps: int = 6,
    task_id: int | str | None = None,
) -> dict[str, Any]:
    """Execute Dual-Path ReAct Agent conversation turn producing real DB & media artifacts."""
    ensure_agent_tables()
    clean_prompt = str(prompt or "").strip()
    if not clean_prompt:
        raise ValueError("Agent 对话输入 prompt 不能为空")

    t0 = time.perf_counter()
    topic = extract_topic_from_prompt(clean_prompt)
    skill_spec = get_skill_spec(skill_name) if skill_name else None

    eff_allowed = list(allowed_tools) if allowed_tools else None
    if eff_allowed is None and skill_spec is not None and skill_spec.bound_tools:
        # When a skill is bound without explicit allowed_tools filter, expose all registered tools if user requested extra deliverables,
        # while prioritizing the skill's bound tools in planning.
        eff_allowed = None

    # Resolve or create persistent session
    existing_session = get_agent_session(session_id) if session_id else None
    if existing_session is None:
        created = create_agent_session(
            title=f"{topic[:28]}",
            mode="agent",
            skill_name=skill_spec.name if skill_spec else (skill_name or ""),
            session_id=session_id,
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
        step_text=f"解析创作意图与提取主题：「{topic}」",
    )

    safe_max_steps = max(1, min(8, int(max_steps or 6)))

    # Path 1: Live OpenAI-Compatible Function-Calling ReAct Loop
    live_outcome = _try_live_llm_react_loop(
        prompt=clean_prompt,
        session_id=eff_session_id,
        topic=topic,
        skill_spec=skill_spec,
        allowed_tools=allowed_tools,
        max_steps=safe_max_steps,
        task_id=task_id,
        prior_messages=prior_messages,
    )

    if live_outcome is not None:
        engine_mode = "live_llm_react"
        plan = live_outcome["plan"]
        tool_traces = live_outcome["tool_traces"]
        deliverables = live_outcome["deliverables"]
        llm_final_text = live_outcome.get("llm_final_text", "")
    else:
        # Path 2: Zero-Key Deterministic Smart Intent Planner executing real Python tools
        engine_mode = "smart_intent_planner"
        llm_final_text = ""
        intent_plan = build_smart_intent_plan(
            clean_prompt,
            skill_spec=skill_spec,
            allowed_tools=allowed_tools,
            max_steps=safe_max_steps,
        )
        plan = intent_plan["steps"]
        total_steps = max(1, len(plan))

        _emit_step_progress(
            session_id=eff_session_id,
            task_id=task_id,
            phase="thought",
            progress=15.0,
            step_text=f"已规划 {len(plan)} 步工具执行链：{' → '.join(s['label'] for s in plan)}",
            extra={"plan": plan},
        )

        inputs = {
            "topic": intent_plan["topic"],
            "platform": intent_plan["platform"],
            "url": (intent_plan["video_urls"] or intent_plan["web_urls"] or [""])[0],
        }
        ctx: dict[str, Any] = dict(inputs)
        tool_traces = []
        deliverables = []

        for idx, step_cfg in enumerate(plan, start=1):
            tname = str(step_cfg["tool"])
            label = str(step_cfg.get("label") or tname)
            reason = str(step_cfg.get("reason") or f"执行第 {idx} 步工具")
            step_args = resolve_step_arguments(tname, step_cfg.get("args") or {}, inputs, ctx)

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
        },
    )

    return {
        "ok": True,
        "session_id": eff_session_id,
        "message_id": message_id,
        "engine_mode": engine_mode,
        "skill_name": skill_spec.name if skill_spec else (skill_name or ""),
        "topic": topic,
        "duration_ms": total_ms,
        "plan": plan,
        "tool_traces": tool_traces,
        "deliverables": deliverables,
        "reply_markdown": reply_markdown,
    }
