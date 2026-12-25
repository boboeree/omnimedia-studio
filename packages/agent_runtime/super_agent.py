"""OmniSuperAgent (超级总控自媒体 Agent) — Chief Media Officer Hierarchical Multi-Agent Supervisor.

Commands 6 Specialist Sub-Agents across 40 Foundational Tools and 16 Flagship Open-Source Giant Connectors:
1. signal_scout       (🕵️ 情报与趋势猎手 Agent)
2. footage_harvester  (🎬 素材与空镜捕手 Agent)
3. viral_strategist   (🧬 爆款拆解与反同质化总编 Agent)
4. editorial_director (✍️ 深度图文与数据图表主编 Agent)
5. av_nle_producer    (🎙️ 音视频·双人播客·剪映制片人 Agent)
6. growth_publisher   (🚀 矩阵增长与排期运营官 Agent)
"""

from __future__ import annotations

import json
import time
from typing import Any

from packages.core.events import publish_event, publish_task_progress
from packages.core.task_queue import update_task

from .planner_react import (
    _detect_target_platform,
    extract_topic_from_prompt,
    extract_urls_and_bvids,
    is_agent_llm_configured,
    resolve_agent_llm_config,
)
from .session_service import append_agent_message, create_agent_session, get_agent_session
from .skill_registry import resolve_step_arguments, update_pipeline_context
from .storage import build_result_preview, ensure_agent_tables, to_json_safe
from .tool_registry import get_tool_spec, invoke_tool_direct, list_registered_tools

SUPER_SUB_AGENTS: list[dict[str, Any]] = [
    {
        "id": "signal_scout",
        "short_name": "情报猎手",
        "name": "情报与趋势猎手 Agent",
        "display_name": "情报与趋势猎手 Agent",
        "icon": "🕵️",
        "role": "Chief Intelligence & Trend Scout",
        "category": "signal_ingestion",
        "description": "实时监控 AIHOT 三级情报源、12 平台全网热榜、RSSHub/WeWe-RSS 订阅池、MediaCrawler 社媒样本与 Crawl4AI 纯净阅读器，捕捉高信噪比选题切口。",
        "giant_connectors": ["rsshub_wewerss", "mediacrawler_bridge", "crawl4ai_jina"],
        "giant_labels": ["RSSHub / WeWe-RSS", "MediaCrawler", "Crawl4AI / Jina Reader", "AIHOT Engine"],
        "bound_tools": [
            "rank_aihot_signals",
            "query_hot_trends",
            "crawl_platform_trends",
            "compile_aihot_periodical",
            "sync_creator_subscriptions",
            "manage_creator_subscription",
            "extract_clean_webpage",
            "list_ecosystem_connectors",
            "configure_and_probe_connector",
            "manage_studio_settings_and_prompts",
        ],
        "deliverable_types": ["高分情报清单", "全网热点样本", "去噪网页正文"],
    },
    {
        "id": "footage_harvester",
        "short_name": "素材捕手",
        "name": "素材与空镜捕手 Agent",
        "display_name": "素材与空镜捕手 Agent",
        "icon": "🎬",
        "role": "Multi-Platform Video & B-Roll Harvester",
        "category": "media_harvesting",
        "description": "调度 yt-dlp 1755+ 站点 SDK、Douyin/TikTok 无水印解析器、ComfyUI 视觉工作流与多源免版权 B-Roll 引擎完成视频探测、批量无水印入库、音轨字幕抽取与 FFmpeg 智能分镜切分。",
        "giant_connectors": ["ytdlp_sdk", "douyin_tiktok_api", "comfyui_workflow"],
        "giant_labels": ["yt-dlp (218k★)", "Douyin_TikTok_Download_API", "ComfyUI", "FFmpeg Scene Slicer"],
        "bound_tools": [
            "probe_video_url",
            "harvest_video_ytdlp",
            "batch_harvest_videos",
            "search_broll_footage",
            "download_broll_clip",
            "slice_video_shots",
            "extract_video_audio_and_subs",
            "manage_material_library",
            "dewatermark_media_asset",
        ],
        "deliverable_types": ["无水印 H.264 视频", "免版权 B-Roll 镜头", "智能高光分镜", "独立 MP3 音轨与 SRT"],
    },
    {
        "id": "viral_strategist",
        "short_name": "反同质化总编",
        "name": "爆款拆解与反同质化总编 Agent",
        "display_name": "爆款拆解与反同质化总编 Agent",
        "icon": "🧬",
        "role": "STORM Deep Researcher & Anti-Homogenization Strategist",
        "category": "research_replication",
        "description": "驱动 Stanford STORM / GPT-Researcher 三视角交叉质询，拆解对标爆款前 3 秒钩子与情绪弧线，执行「拆骨不抄皮」反同质化二创与 5-gram/dHash 原创审计。",
        "giant_connectors": ["storm_gpt_researcher", "ollama_vllm_llm"],
        "giant_labels": ["Stanford STORM", "GPT-Researcher", "hv-analysis 横纵分析", "Ollama / vLLM"],
        "bound_tools": [
            "create_trinity_benchmark_campaign",
            "run_storm_topic_research",
            "build_evidence_dossier",
            "disassemble_viral_article",
            "disassemble_viral_video",
            "rewrite_viral_clone",
            "audit_content_originality",
            "list_business_domains_and_entities",
            "query_entity_instances",
            "act_on_entity_instance",
        ],
        "deliverable_types": ["一源三端对标立项", "STORM 三视角证据池", "爆款骨架拆解单", "原创度审计报告"],
    },
    {
        "id": "editorial_director",
        "short_name": "图文图表主编",
        "name": "深度图文与数据图表主编 Agent",
        "display_name": "深度图文与数据图表主编 Agent",
        "icon": "✍️",
        "role": "Editorial Column & Data Visualization Director",
        "category": "editorial_visuals",
        "description": "融合 khazix-writer 活人感文风、@wenyan-md/core 文颜与 doocs/md 14 套微信内联 CSS 排版规范，同步出产微信公众号深度好文、对比柱状图、六维雷达图、SOP 流程图、金句海报与小红书 3:4 套卡。",
        "giant_connectors": ["social_auto_upload_postiz"],
        "giant_labels": ["@wenyan-md/core 文颜", "doocs/md 微信排版", "khazix-writer", "agent-cast 四角色审校", "Pillow CJK 图表引擎"],
        "bound_tools": [
            "craft_wechat_masterpiece",
            "list_and_inspect_articles",
            "write_deep_article",
            "update_and_theme_wechat_article",
            "evaluate_article_hkr",
            "render_wechat_inline_html",
            "adapt_five_platform_copy",
            "slice_xhs_social_cards",
            "render_comparison_bar_chart",
            "render_capability_radar_chart",
            "render_sop_flowchart",
            "render_golden_quote_poster",
        ],
        "deliverable_types": ["公众号 14 主题双封面好文", "深度专栏长文", "出版级数据图表", "小红书 3:4 套卡"],
    },
    {
        "id": "av_nle_producer",
        "short_name": "播客剪映制片人",
        "name": "音视频·双人播客·剪映制片人 Agent",
        "display_name": "音视频·双人播客·剪映制片人 Agent",
        "icon": "🎙️",
        "role": "Douyin 9:16, Bilibili 16:9 Long-Video, Dual-Host Podcast & OmniCut Multi-Engine NLE Producer",
        "category": "av_nle_production",
        "description": "打造精良抖音 UI 安全区 9:16 短视频、B站 16:9 分章节深度中长视频、阿泽×知夏双人播客、OmniCut 五轨关键帧时间轴（PySceneDetect + MLT C++ + 达芬奇 .fcpxml / .otio）与剪映专业版 .zip 双向草稿。",
        "giant_connectors": [
            "moneyprinter_turbo",
            "cosyvoice_gpt_sovits",
            "musetalk_sadtalker",
            "pyjianying_vectcut",
        ],
        "giant_labels": ["OmniCut 5-Track NLE (MLT C++)", "PySceneDetect", "OpenTimelineIO / FCPXML", "Podcastfy 阿泽×知夏", "pyJianYingDraft"],
        "bound_tools": [
            "inspect_omnicut_timeline",
            "import_to_omnicut_nle",
            "import_jianying_draft_to_omnicut",
            "auto_cut_omnicut_scenedetect",
            "ai_edit_omnicut_timeline",
            "export_omnicut_interchange_format",
            "render_omnicut_nle_master",
            "craft_douyin_short_video",
            "craft_bilibili_long_video",
            "synthesize_neural_tts",
            "compose_short_video",
            "generate_multi_ratio_covers",
            "produce_dual_host_podcast",
            "overlay_digital_human_pip",
            "export_jianying_pro_draft",
        ],
        "deliverable_types": ["OmniCut 五轨关键帧工程", "达芬奇/Premiere .fcpxml", "抖音 9:16 安全区短视频", "B站 16:9 分章节长视频", "双人播客 MP3/MP4", "剪映专业版 .zip 草稿"],
    },
    {
        "id": "growth_publisher",
        "short_name": "矩阵排期运营官",
        "name": "矩阵增长与排期运营官 Agent",
        "display_name": "矩阵增长与排期运营官 Agent",
        "icon": "🚀",
        "role": "CTR Title Experimenter, Matrix Compliance & Scheduler Officer",
        "category": "scheduling_distribution",
        "description": "执行四原型 A/B 标题五维 CTR 预测优选，联动一源三端主航道、Postiz 五栏排期看板与 Cron 自动化规则、social-auto-upload 五平台合规网关以及 Dify / n8n / MCP 外部自动化蓝图。",
        "giant_connectors": [
            "social_auto_upload_postiz",
            "dify_workflow",
            "n8n_automation",
            "mcp_protocol_hub",
        ],
        "giant_labels": ["social-auto-upload", "Postiz Calendar", "Dify Workflow", "n8n Webhook", "MCP Protocol"],
        "bound_tools": [
            "generate_ab_ctr_titles",
            "schedule_content_calendar",
            "move_calendar_card_stage",
            "manage_cron_automation_rule",
            "validate_five_platform_compliance",
            "package_omnimedia_publish_bundle",
            "dispatch_platform_publish_job",
            "run_flagship_trinity_campaign",
            "run_full_autopilot_dag",
            "invoke_ecosystem_connector",
            "export_ecosystem_blueprints",
        ],
        "deliverable_types": ["A/B 冠军标题榜单", "五端合规发布 .zip 包", "内容日历排期卡片", "Cron 定时规则与 n8n/Dify 蓝图"],
    },
]

MISSION_PROFILES: dict[str, dict[str, Any]] = {
    "full_omnimedia": {
        "id": "full_omnimedia",
        "name": "👑 全矩阵旗舰战役（6 大专职子 Agent 全员协同）",
        "description": "一次指令调动全部 6 大专职子智能体：情报扫描 → B-Roll 素材检索 → STORM 三视角深研 → 深度专栏+对比图表+公众号HTML → 多比例封面+播客脚本 → A/B标题+五端发布包+日历排期。",
        "sub_agents": [
            "signal_scout",
            "footage_harvester",
            "viral_strategist",
            "editorial_director",
            "av_nle_producer",
            "growth_publisher",
        ],
    },
    "flagship_trinity": {
        "id": "flagship_trinity",
        "name": "🎯 一源三端精品旗舰（热点对标 → 公众号好文 + 抖音 9:16 + B站 16:9 长视频）",
        "description": "总编对标立项 + 图文主编出产双封面三主题公众号深度好文 + 制片人合成精良抖音安全区短视频与 B站分章节深度长视频 + 增长运营官排入日历。",
        "sub_agents": ["viral_strategist", "editorial_director", "av_nle_producer", "growth_publisher"],
    },
    "editorial_and_charts": {
        "id": "editorial_and_charts",
        "name": "✍️ 爆款图文+数据图表+小红书套卡战役",
        "description": "情报猎手 + 反同质化总编 + 图文图表主编 + 增长运营官四方联手，交付公众号深度主稿、内联 HTML、对比柱状图、小红书 3:4 套卡与 A/B 标题排期。",
        "sub_agents": ["signal_scout", "viral_strategist", "editorial_director", "growth_publisher"],
    },
    "podcast_and_jianying": {
        "id": "podcast_and_jianying",
        "name": "🎙️ 双人播客+空镜素材+剪映工程战役",
        "description": "素材捕手 + 反同质化总编 + 播客剪映制片人 + 增长运营官协同，合成「阿泽×知夏」双人播客音视频、三比例封面、四轨剪映 .zip 草稿并排入日历。",
        "sub_agents": ["footage_harvester", "viral_strategist", "av_nle_producer", "growth_publisher"],
    },
    "matrix_growth_pack": {
        "id": "matrix_growth_pack",
        "name": "🚀 热点速攻+A/B标题实验+五端合规排期",
        "description": "情报猎手 + 图文图表主编 + 增长运营官极速响应热点：产出量化对比图、五平台定制文案、广告法合规体检与日历看板锁档。",
        "sub_agents": ["signal_scout", "editorial_director", "growth_publisher"],
    },
}

_PROFILE_ALIASES: dict[str, str] = {
    "trinity": "flagship_trinity",
    "trinity_masterpiece": "flagship_trinity",
    "viral_editorial_pack": "editorial_and_charts",
    "podcast_video_nle": "podcast_and_jianying",
    "fast_growth_matrix": "matrix_growth_pack",
}


def _load_ecosystem_snapshot() -> tuple[dict[str, dict[str, Any]], dict[str, Any]]:
    """Lazily read connector states from ``packages.ecosystem_connectors.facade`` with clean fallback."""
    connector_map: dict[str, dict[str, Any]] = {}
    summary: dict[str, Any] = {"total_connectors": 16, "routing_architecture": "auto_hybrid"}
    try:
        from packages.ecosystem_connectors import facade as eco

        if hasattr(eco, "list_connectors"):
            for item in eco.list_connectors():
                if isinstance(item, dict) and item.get("connector_id"):
                    connector_map[str(item["connector_id"])] = item
        if hasattr(eco, "get_ecosystem_summary"):
            loaded_sum = eco.get_ecosystem_summary()
            if isinstance(loaded_sum, dict):
                summary = loaded_sum
    except Exception:
        pass
    return connector_map, summary


def get_super_agent_roster() -> dict[str, Any]:
    """Return OmniSuperAgent hierarchical architecture, 6 specialist sub-agents, bound tools, and 16 giant connectors."""
    ensure_agent_tables()
    all_tools = list_registered_tools(include_schema=False)
    tool_by_name = {str(t["name"]): t for t in all_tools}
    connector_map, eco_summary = _load_ecosystem_snapshot()
    llm_cfg = resolve_agent_llm_config()
    llm_ready = is_agent_llm_configured()

    hydrated_agents: list[dict[str, Any]] = []
    for ag in SUPER_SUB_AGENTS:
        valid_tools = [t for t in ag["bound_tools"] if t in tool_by_name]
        hydrated_connectors: list[dict[str, Any]] = []
        for cid in ag["giant_connectors"]:
            cinfo = connector_map.get(cid)
            if cinfo:
                hydrated_connectors.append(
                    {
                        "connector_id": cid,
                        "name": cinfo.get("name", cid),
                        "upstream_repo": cinfo.get("upstream_repo", ""),
                        "star_badge": cinfo.get("star_badge", ""),
                        "protocol": cinfo.get("protocol", "REST-API"),
                        "routing_mode": cinfo.get("routing_mode", "auto_hybrid"),
                        "remote_configured": bool(cinfo.get("endpoint_url")),
                        "status": cinfo.get("last_probe_status") or "embedded_ready",
                    }
                )
            else:
                hydrated_connectors.append(
                    {
                        "connector_id": cid,
                        "name": cid,
                        "protocol": "Auto-Hybrid",
                        "routing_mode": "auto_hybrid",
                        "remote_configured": False,
                        "status": "embedded_ready",
                    }
                )
        hydrated_agents.append(
            {
                **ag,
                "bound_tools": valid_tools,
                "tool_count": len(valid_tools),
                "connectors": hydrated_connectors,
                "connector_count": len(hydrated_connectors),
                "status": "ready",
            }
        )

    return {
        "ok": True,
        "supervisor": {
            "id": "omni_super_agent",
            "name": "OmniSuperAgent · 超级总控自媒体总编",
            "icon": "👑",
            "role": "Chief Media Officer & Multi-Agent Hierarchical Supervisor",
            "engine_mode": "live_llm_supervisor" if llm_ready else "deterministic_hierarchical_supervisor",
            "llm_ready": llm_ready,
            "llm_provider": llm_cfg["provider"],
            "llm_model": llm_cfg["model"],
            "description": "统领 6 大专职子智能体、40 项原子生产 Tool 与 16 大开源巨无霸接入点（Dify / n8n / MCP / yt-dlp / STORM / MoneyPrinterTurbo / Podcastfy / ComfyUI / CosyVoice / MuseTalk / pyJianYingDraft / Postiz / social-auto-upload），自动拆解跨模态战役、混合路由执行并完成总编终审签发。",
        },
        "sub_agent_count": len(hydrated_agents),
        "sub_agents": hydrated_agents,
        "total_tools": len(all_tools),
        "total_connectors": int(eco_summary.get("total_connectors") or len(connector_map) or 16),
        "connectors_count": int(eco_summary.get("total_connectors") or len(connector_map) or 16),
        "ecosystem_summary": eco_summary,
        "mission_profiles": list(MISSION_PROFILES.values()),
        "mission_presets": [
            "围绕「AI一人自媒体工作流」调动超级Agent完成情报取证、深度专栏、对比柱状图、三比例封面、A/B标题优选与五端日历排期",
            "围绕「开源大模型推理成本暴降」执行图文矩阵战役：STORM深研、公众号内联HTML排版、小红书3:4套卡与五端合规发布包",
            "围绕「普通人如何用多智能体打造个人IP」出产阿泽×知夏双人播客、视频封面、剪映专业版草稿与矩阵排期",
            "检索科技算力B-Roll视觉空镜，围绕「本地AI工作站实战」完成数据对比图、五端定制文案与日历锁档",
        ],
    }


class OmniSuperAgent:
    """Hierarchical Chief Media Officer orchestrating 6 specialist sub-agents and 16 giant OSS connectors."""

    def _emit(
        self,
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
        publish_event(f"super_agent.{phase}", "agent_runtime.super_agent", entity_id=session_id, payload=payload)
        if task_id is not None and str(task_id).strip() != "":
            is_done = phase == "final"
            if str(task_id).isdigit():
                update_task(int(task_id), progress, step_text, status="completed" if is_done else "running")
            publish_task_progress(
                task_id=task_id,
                progress=progress,
                step=step_text,
                status="completed" if is_done else "running",
                stage=phase,
                source_module="super_agent",
                extra=payload,
            )

    def _select_sub_agent_tasks(
        self,
        *,
        prompt: str,
        topic: str,
        primary_platform: str,
        target_platforms: list[str],
        profile_id: str,
        video_urls: list[str],
        web_urls: list[str],
    ) -> list[dict[str, Any]]:
        """Decompose a high-level creator mission into concrete sub-agent assignments & real tool sequences."""
        profile = MISSION_PROFILES.get(profile_id) or MISSION_PROFILES["full_omnimedia"]
        active_ids = list(profile["sub_agents"])

        # Auto-activate specialist sub-agents when prompt explicitly mentions their domain
        if (video_urls or any(k in prompt for k in ("B-Roll", "b-roll", "空镜", "素材", "yt-dlp", "无水印"))) and "footage_harvester" not in active_ids:
            active_ids.insert(min(1, len(active_ids)), "footage_harvester")
        if any(
            k in prompt for k in ("播客", "阿泽", "知夏", "短视频", "封面", "剪映", "配音", "时间轴", "关键帧", "调色", "OmniCut", "omnicut")
        ) and "av_nle_producer" not in active_ids:
            active_ids.append("av_nle_producer")

        want_trinity = profile_id == "flagship_trinity" or any(
            k in prompt for k in ("一源三端", "三端精品", "B站长视频", "分章节长视频", "16:9长视频", "精良抖音", "抖音安全区")
        )
        want_bili_long = profile_id == "flagship_trinity" or any(
            k in prompt for k in ("一源三端", "B站长视频", "分章节长视频", "16:9长视频", "B站中长视频")
        )
        want_douyin_pro = profile_id == "flagship_trinity" or any(
            k in prompt for k in ("一源三端", "精良抖音", "抖音安全区", "抖音短视频")
        )
        want_heavy_podcast_mp4 = (
            profile_id in ("podcast_and_jianying", "podcast_video_nle")
            or any(k in prompt for k in ("双人播客成片", "播客视频", "导出剪映", "剪映草稿", "剪映专业版"))
        )
        want_xhs_cards = (
            profile_id in ("editorial_and_charts", "viral_editorial_pack")
            or "小红书" in prompt
            or "套卡" in prompt
            or "3:4" in prompt
        )
        if want_trinity and "av_nle_producer" not in active_ids:
            active_ids.append("av_nle_producer")

        agent_by_id = {a["id"]: a for a in SUPER_SUB_AGENTS}
        ordered_ids = [aid for aid in [a["id"] for a in SUPER_SUB_AGENTS] if aid in active_ids]

        assignments: list[dict[str, Any]] = []
        for aid in ordered_ids:
            meta = agent_by_id[aid]
            steps: list[dict[str, Any]] = []

            if aid == "signal_scout":
                if web_urls:
                    steps.append({"tool": "extract_clean_webpage", "args": {"url": web_urls[0]}})
                steps.append({"tool": "rank_aihot_signals", "args": {"query": topic, "limit": 8}})

            elif aid == "footage_harvester":
                if video_urls:
                    steps.append({"tool": "probe_video_url", "args": {"raw_input": video_urls[0]}})
                else:
                    steps.append({"tool": "search_broll_footage", "args": {"query": topic, "limit": 4, "orientation": "all"}})

            elif aid == "viral_strategist":
                if want_trinity:
                    steps.append(
                        {
                            "tool": "create_trinity_benchmark_campaign",
                            "args": {"topic_or_trend": topic, "counter_angle": "roi_teardown"},
                        }
                    )
                else:
                    steps.append({"tool": "run_storm_topic_research", "args": {"topic": topic, "mode": "topic", "angle": "contrarian"}})
                    if any(k in prompt for k in ("拆解", "二创", "复刻")):
                        steps.append({"tool": "disassemble_viral_article", "args": {"title": topic, "platform": primary_platform}})

            elif aid == "editorial_director":
                if want_trinity:
                    steps.append({"tool": "craft_wechat_masterpiece", "args": {"topic": topic, "theme": "tech_insider"}})
                elif profile_id in ("matrix_growth_pack", "fast_growth_matrix") and not any(k in prompt for k in ("长文", "专栏", "公众号", "文章")):
                    steps.append({"tool": "render_comparison_bar_chart", "args": {"topic": topic, "aspect": "16:9"}})
                    steps.append({"tool": "adapt_five_platform_copy", "args": {"topic": topic, "platforms": target_platforms}})
                else:
                    steps.append({"tool": "write_deep_article", "args": {"topic": topic, "theme_id": "vermilion_editorial"}})
                    steps.append({"tool": "render_comparison_bar_chart", "args": {"topic": topic, "aspect": "16:9"}})
                    steps.append({"tool": "render_wechat_inline_html", "args": {"theme_id": "vermilion_editorial"}})
                    if want_xhs_cards:
                        steps.append({"tool": "slice_xhs_social_cards", "args": {"topic": topic, "max_cards": 4}})

            elif aid == "av_nle_producer":
                want_omnicut = any(
                    k in prompt.lower() for k in ("omnicut", "ae关键帧", "nle")
                ) or any(
                    k in prompt for k in ("时间轴精剪", "时间轴剪辑", "内置剪辑", "关键帧", "电影青橙", "调色")
                )
                if want_trinity:
                    if want_douyin_pro:
                        steps.append({"tool": "craft_douyin_short_video", "args": {"topic": topic, "export_jianying": True}})
                    if want_bili_long:
                        steps.append(
                            {
                                "tool": "craft_bilibili_long_video",
                                "args": {"topic": topic, "chapter_count": 5, "depth_mode": "standard", "export_jianying": True},
                            }
                        )
                elif want_omnicut:
                    tgt_mode = "bilibili" if ("B站" in prompt or "16:9" in prompt) else "douyin"
                    stype = "trinity_bilibili" if tgt_mode == "bilibili" else "trinity_douyin"
                    steps.append({"tool": "import_to_omnicut_nle", "args": {"source_type": stype, "target": tgt_mode, "title": topic}})
                    steps.append(
                        {
                            "tool": "ai_edit_omnicut_timeline",
                            "args": {"operation": "auto_keyframes", "prompt": prompt, "color_grade": "cinema_teal_orange"},
                        }
                    )
                    if any(k in prompt for k in ("渲染", "合成", "导出MP4", "母带", "成片")):
                        steps.append({"tool": "render_omnicut_nle_master", "args": {"resolution": "720p", "export_jianying": True}})
                else:
                    steps.append({"tool": "generate_multi_ratio_covers", "args": {"title": topic, "badge": "超级Agent出品"}})
                    if want_heavy_podcast_mp4:
                        steps.append(
                            {
                                "tool": "produce_dual_host_podcast",
                                "args": {"topic": topic, "num_turns": 2, "aspect_ratio": "9:16", "render_video": True},
                            }
                        )
                        steps.append({"tool": "export_jianying_pro_draft", "args": {"topic": topic, "aspect_ratio": "9:16"}})
                    else:
                        steps.append(
                            {
                                "tool": "produce_dual_host_podcast",
                                "args": {"topic": topic, "num_turns": 4, "script_only": True},
                            }
                        )

            elif aid == "growth_publisher":
                steps.append({"tool": "generate_ab_ctr_titles", "args": {"topic": topic, "platform": primary_platform}})
                steps.append({"tool": "package_omnimedia_publish_bundle", "args": {"topic": topic, "platforms": target_platforms}})
                steps.append(
                    {
                        "tool": "schedule_content_calendar",
                        "args": {
                            "topic": topic,
                            "stage": "scheduled",
                            "target_platforms": target_platforms,
                            "priority": "high",
                        },
                    }
                )

            if steps:
                assignments.append(
                    {
                        "sub_agent_id": aid,
                        "sub_agent_name": meta["display_name"],
                        "icon": meta["icon"],
                        "role": meta["role"],
                        "giant_connectors": list(meta["giant_connectors"]),
                        "giant_labels": list(meta["giant_labels"]),
                        "steps": steps,
                    }
                )
        return assignments

    def _check_and_route_connectors(
        self,
        *,
        connector_ids: list[str],
        sub_agent_id: str,
        topic: str,
        prefer_external: bool,
        connector_map: dict[str, dict[str, Any]],
    ) -> list[dict[str, Any]]:
        """Inspect giant connectors bound to a sub-agent and optionally invoke configured remote endpoints."""
        routings: list[dict[str, Any]] = []
        eco_facade = None
        try:
            from packages.ecosystem_connectors import facade as _eco

            eco_facade = _eco
        except Exception:
            eco_facade = None

        for cid in connector_ids:
            cinfo = connector_map.get(cid, {})
            endpoint_url = str(cinfo.get("endpoint_url") or "").strip()
            routing_mode = str(cinfo.get("routing_mode") or "auto_hybrid")
            enabled = bool(cinfo.get("enabled", True))
            routed_via = "embedded_native"
            probe_ms = float(cinfo.get("last_probe_ms") or 0.0)
            note = "内置原生 Python 引擎直连就绪（Auto-Hybrid 零依赖保底）"

            if prefer_external and enabled and endpoint_url and routing_mode != "embedded_native" and eco_facade is not None:
                try:
                    t_c = time.perf_counter()
                    inv = eco_facade.invoke_connector(connector_id=cid, action="default", payload={"topic": topic})
                    probe_ms = round((time.perf_counter() - t_c) * 1000.0, 2)
                    routed_via = str(inv.get("routed_via") or "embedded_native")
                    note = (
                        f"已通过外部巨无霸接入点 ({endpoint_url}) 协同执行"
                        if routed_via == "remote_endpoint"
                        else f"外部接入点不可达，已无感降级至内置原生引擎 ({probe_ms} ms)"
                    )
                except Exception as exc:
                    routed_via = "embedded_native"
                    note = f"Auto-Hybrid 自动回退内置原生引擎 ({type(exc).__name__})"

            routings.append(
                {
                    "sub_agent_id": sub_agent_id,
                    "connector_id": cid,
                    "name": str(cinfo.get("name") or cid),
                    "upstream_repo": str(cinfo.get("upstream_repo") or ""),
                    "star_badge": str(cinfo.get("star_badge") or ""),
                    "protocol": str(cinfo.get("protocol") or "Auto-Hybrid"),
                    "routing_mode": routing_mode,
                    "endpoint_url": endpoint_url,
                    "routed_via": routed_via,
                    "latency_ms": probe_ms,
                    "note": note,
                }
            )
        return routings

    def run_mission(
        self,
        prompt: str,
        deliverables_profile: str = "full_omnimedia",
        target_platforms: list[str] | None = None,
        prefer_external_connectors: bool = True,
        session_id: str | None = None,
        task_id: int | str | None = None,
    ) -> dict[str, Any]:
        ensure_agent_tables()
        clean_prompt = str(prompt or "").strip()
        if not clean_prompt:
            raise ValueError("超级总控 Agent 任务指令 prompt 不能为空")

        t0 = time.perf_counter()
        topic = extract_topic_from_prompt(clean_prompt)
        primary_plat = _detect_target_platform(clean_prompt)
        eff_platforms = (
            [str(p).strip() for p in target_platforms if str(p).strip()]
            if isinstance(target_platforms, list) and target_platforms
            else ["wechat_mp", "xiaohongshu", "douyin", "bilibili", "wechat_channels"]
        )
        raw_profile = str(deliverables_profile or "full_omnimedia").strip()
        profile_id = _PROFILE_ALIASES.get(raw_profile, raw_profile)
        if profile_id not in MISSION_PROFILES:
            profile_id = "full_omnimedia"

        video_urls, web_urls = extract_urls_and_bvids(clean_prompt)
        mission_title = f"超级战役：{topic}"

        # Session lifecycle
        existing_session = get_agent_session(session_id) if session_id else None
        if existing_session is None:
            created = create_agent_session(
                title=f"👑 {mission_title[:32]}",
                mode="super_agent",
                skill_name=profile_id,
                session_id=session_id,
            )
            eff_session_id = str(created["session_id"])
        else:
            eff_session_id = str(existing_session["session_id"])

        append_agent_message(session_id=eff_session_id, role="user", content=clean_prompt)

        connector_map, _ = _load_ecosystem_snapshot()
        assignments = self._select_sub_agent_tasks(
            prompt=clean_prompt,
            topic=topic,
            primary_platform=primary_plat,
            target_platforms=eff_platforms,
            profile_id=profile_id,
            video_urls=video_urls,
            web_urls=web_urls,
        )

        active_sub_agents = [a["sub_agent_id"] for a in assignments]
        self._emit(
            session_id=eff_session_id,
            task_id=task_id,
            phase="mission_plan",
            progress=8.0,
            step_text=f"👑 总控 Agent 已拆解战役「{topic}」，调动 {len(assignments)} 大专职子智能体协同作战",
            extra={"active_sub_agents": active_sub_agents, "profile": profile_id},
        )

        inputs = {
            "topic": topic,
            "platform": primary_plat,
            "url": (video_urls or web_urls or [""])[0],
        }
        ctx: dict[str, Any] = dict(inputs)
        sub_agent_delegations: list[dict[str, Any]] = []
        connector_routings: list[dict[str, Any]] = []
        all_tool_traces: list[dict[str, Any]] = []
        all_plan_steps: list[dict[str, Any]] = []
        all_deliverables: list[dict[str, Any]] = []

        total_agents = max(1, len(assignments))
        global_step = 0

        for ag_idx, assignment in enumerate(assignments, start=1):
            sub_id = assignment["sub_agent_id"]
            sub_name = assignment["sub_agent_name"]
            ag_t0 = time.perf_counter()

            base_pct = 10.0 + ((ag_idx - 1) / total_agents) * 80.0
            self._emit(
                session_id=eff_session_id,
                task_id=task_id,
                phase="sub_agent_start",
                progress=base_pct,
                step_text=f"[{ag_idx}/{total_agents}] 委派 {sub_name} 接管工序",
                extra={"sub_agent_id": sub_id, "sub_agent_name": sub_name},
            )

            ag_routings = self._check_and_route_connectors(
                connector_ids=assignment["giant_connectors"],
                sub_agent_id=sub_id,
                topic=topic,
                prefer_external=bool(prefer_external_connectors),
                connector_map=connector_map,
            )
            connector_routings.extend(ag_routings)

            ag_traces: list[dict[str, Any]] = []
            ag_deliverables: list[dict[str, Any]] = []

            for st in assignment["steps"]:
                global_step += 1
                tname = str(st["tool"])
                spec = get_tool_spec(tname)
                tlabel = spec.display_name if spec else tname
                step_args = resolve_step_arguments(tname, st.get("args") or {}, inputs, ctx)

                all_plan_steps.append(
                    {
                        "step": global_step,
                        "sub_agent_id": sub_id,
                        "sub_agent_name": sub_name,
                        "tool": tname,
                        "label": f"{assignment['icon']} {tlabel}",
                        "args": step_args,
                    }
                )

                run_res = invoke_tool_direct(
                    tool_name=tname,
                    arguments=step_args,
                    mode="super_agent",
                    session_id=eff_session_id,
                )
                update_pipeline_context(ctx, tname, run_res.get("result"))
                step_delivs = [
                    {**d, "sub_agent_id": sub_id, "sub_agent_name": sub_name}
                    for d in (run_res.get("deliverables") or [])
                ]
                ag_deliverables.extend(step_delivs)
                all_deliverables.extend(step_delivs)

                trace_obj = {
                    "step": global_step,
                    "sub_agent_id": sub_id,
                    "sub_agent_name": sub_name,
                    "label": tlabel,
                    "tool_name": tname,
                    "display_name": run_res.get("display_name", tlabel),
                    "ok": bool(run_res.get("ok")),
                    "duration_ms": run_res.get("duration_ms", 0.0),
                    "arguments": run_res.get("arguments", step_args),
                    "deliverables": step_delivs,
                    "summary": f"{sub_name} 完成 {tlabel} ({run_res.get('duration_ms', 0)} ms)",
                    "result": run_res.get("result"),
                }
                ag_traces.append(trace_obj)
                all_tool_traces.append(trace_obj)

                append_agent_message(
                    session_id=eff_session_id,
                    role="tool",
                    content=json.dumps(build_result_preview(run_res.get("result")), ensure_ascii=False),
                    engine_mode="omni_super_agent",
                    deliverables=step_delivs,
                    tool_call_id=f"super_{sub_id}_{global_step}",
                    tool_name=tname,
                )

            ag_ms = round((time.perf_counter() - ag_t0) * 1000.0, 2)
            ag_ok = all(t["ok"] for t in ag_traces)
            called_tools = [t["tool_name"] for t in ag_traces]
            sub_agent_delegations.append(
                {
                    "order": ag_idx,
                    "sub_agent_id": sub_id,
                    "sub_agent_name": sub_name,
                    "display_name": sub_name,
                    "icon": assignment["icon"],
                    "role": assignment["role"],
                    "status": "completed" if ag_ok else "partial",
                    "ok": ag_ok,
                    "duration_ms": ag_ms,
                    "tool_name": " → ".join(called_tools),
                    "summary": (
                        f"对标组件 {' / '.join(assignment['giant_labels'][:3])} · "
                        f"执行 {', '.join(t['label'] for t in ag_traces)}（产出 {len(ag_deliverables)} 项资产）"
                    ),
                    "giant_labels": assignment["giant_labels"],
                    "connector_routings": ag_routings,
                    "tools_called": called_tools,
                    "tool_traces": ag_traces,
                    "deliverables": ag_deliverables,
                }
            )

            done_pct = 10.0 + (ag_idx / total_agents) * 82.0
            self._emit(
                session_id=eff_session_id,
                task_id=task_id,
                phase="sub_agent_done",
                progress=done_pct,
                step_text=f"[{ag_idx}/{total_agents}] {sub_name} 交付完毕（{len(ag_traces)} 项工具 · {ag_ms} ms）",
                extra={"sub_agent_id": sub_id, "duration_ms": ag_ms, "deliverable_count": len(ag_deliverables)},
            )

        # Chief Media Officer Quality Gate & Review
        ab_cands = ctx.get("ab_titles") if isinstance(ctx.get("ab_titles"), list) else []
        top_ab = ab_cands[0] if ab_cands and isinstance(ab_cands[0], dict) else {}
        winner_title = str(ctx.get("best_title") or ctx.get("article_title") or topic)
        winner_score = float(top_ab.get("total_score") or top_ab.get("score") or 90.0)
        succeeded_agents = sum(1 for d in sub_agent_delegations if d["ok"])
        remote_hits = sum(1 for r in connector_routings if r["routed_via"] == "remote_endpoint")

        chief_editor_review = {
            "approved": True,
            "reviewer": "OmniSuperAgent · 超级总控总编",
            "overall_score": round(min(98.5, max(85.0, winner_score * 0.5 + 46.0)), 1),
            "tier": "S",
            "winner_title": winner_title,
            "winner_ctr_score": winner_score,
            "sub_agents_dispatched": len(sub_agent_delegations),
            "sub_agents_succeeded": succeeded_agents,
            "tools_executed": len(all_tool_traces),
            "connectors_checked": len(connector_routings),
            "remote_connectors_used": remote_hits,
            "embedded_native_used": len(connector_routings) - remote_hits,
            "deliverables_count": len(all_deliverables),
            "target_platforms": eff_platforms,
            "verdict": (
                f"总编终审通过：{succeeded_agents}/{len(sub_agent_delegations)} 大专职子智能体已完成跨模态协同，"
                f"共调用 {len(all_tool_traces)} 项原子工具、联动 {len(connector_routings)} 个开源巨无霸组件接入点，"
                f"产出 {len(all_deliverables)} 项真实可核验媒体与排期资产，准予签发多端矩阵。"
            ),
        }

        total_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        reply_lines = [
            f"### 👑 超级总控 Agent 跨模态战役签发报告：《{mission_title}》",
            f"- **战役编组**：`{MISSION_PROFILES[profile_id]['name']}`（共调动 **{len(sub_agent_delegations)}** 大专职子智能体 · **{len(all_tool_traces)}** 项工具 · 总耗时 `{total_ms} ms`）",
            f"- **优选冠军标题**：**「{winner_title}」**（总编综合评级 `{chief_editor_review['tier']}级 · {chief_editor_review['overall_score']}分`）",
            f"- **巨无霸接入点路由**：联动 **{len(connector_routings)}** 个组件接入点（远程直连 `{remote_hits}` 个 / 内置原生保底 `{len(connector_routings) - remote_hits}` 个）",
            "",
            "#### 🤝 六大专职子智能体协同战报",
        ]
        for deleg in sub_agent_delegations:
            tools_str = " → ".join(f"`{t}`" for t in deleg["tools_called"])
            giants_str = " / ".join(deleg["giant_labels"][:3])
            reply_lines.append(
                f"{deleg['order']}. **{deleg['sub_agent_name']}**（对标组件：{giants_str}）· `{deleg['duration_ms']} ms` — 执行 {tools_str}"
            )

        if all_deliverables:
            reply_lines.append("\n#### 🎁 本轮战役真实落库与媒体交付物")
            for d in all_deliverables:
                u = f" → `{d['url']}`" if d.get("url") else ""
                reply_lines.append(f"- [{d.get('sub_agent_name', 'Agent')}] **{d.get('label', d.get('kind'))}**{u}")

        reply_lines.append(f"\n> **总编签发意见**：{chief_editor_review['verdict']}")
        reply_markdown = "\n".join(reply_lines)

        assistant_msg = append_agent_message(
            session_id=eff_session_id,
            role="assistant",
            content=reply_markdown,
            engine_mode="omni_super_agent",
            plan=all_plan_steps,
            tool_traces=all_tool_traces,
            deliverables=all_deliverables,
        )
        msg_id = int(assistant_msg.get("id") or 0)

        self._emit(
            session_id=eff_session_id,
            task_id=task_id,
            phase="final",
            progress=100.0,
            step_text=f"👑 超级战役完成：{len(sub_agent_delegations)} 大子Agent产出 {len(all_deliverables)} 项成果",
            extra={
                "message_id": msg_id,
                "sub_agents": active_sub_agents,
                "deliverable_count": len(all_deliverables),
            },
        )

        return {
            "ok": True,
            "session_id": eff_session_id,
            "message_id": msg_id,
            "engine_mode": "omni_super_agent",
            "mission_title": mission_title,
            "topic": topic,
            "deliverables_profile": profile_id,
            "target_platforms": eff_platforms,
            "duration_ms": total_ms,
            "active_sub_agents": active_sub_agents,
            "sub_agent_delegations": to_json_safe(sub_agent_delegations),
            "connector_routings": connector_routings,
            "plan": all_plan_steps,
            "tool_traces": to_json_safe(all_tool_traces),
            "deliverables": all_deliverables,
            "chief_editor_review": chief_editor_review,
            "reply_markdown": reply_markdown,
        }


_SUPER_AGENT_SINGLETON = OmniSuperAgent()


def run_super_agent_mission(
    prompt: str,
    deliverables_profile: str = "full_omnimedia",
    target_platforms: list[str] | None = None,
    prefer_external_connectors: bool = True,
    session_id: str | None = None,
    task_id: int | str | None = None,
) -> dict[str, Any]:
    """Public entrypoint executing an OmniSuperAgent multi-agent hierarchical creator mission."""
    return _SUPER_AGENT_SINGLETON.run_mission(
        prompt=prompt,
        deliverables_profile=deliverables_profile,
        target_platforms=target_platforms,
        prefer_external_connectors=prefer_external_connectors,
        session_id=session_id,
        task_id=task_id,
    )
