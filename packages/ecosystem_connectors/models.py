"""Canonical specifications, taxonomy, and data structures for the 16 Flagship Giant OSS Connectors."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

CONNECTOR_CATEGORIES: dict[str, dict[str, str]] = {
    "agent_workflow": {
        "key": "agent_workflow",
        "label": "Agent 与工作流巨无霸",
        "icon": "🤖",
        "en": "Dify · n8n · MCP · Ollama / vLLM",
        "description": "外部工作流编排、Webhook 自动化节点流、Model Context Protocol 标准双向总线与本地大模型推理网关",
    },
    "av_voice_avatar": {
        "key": "av_voice_avatar",
        "label": "音视频与数字人巨无霸",
        "icon": "🎬",
        "en": "MoneyPrinterTurbo · ComfyUI · CosyVoice · MuseTalk",
        "description": "AI 短视频批量合成、ComfyUI 节点式视觉生成、零样本语音克隆与口型驱动数字人画中画",
    },
    "crawler_harvester": {
        "key": "crawler_harvester",
        "label": "爬虫与素材巨无霸",
        "icon": "🕷️",
        "en": "yt-dlp · Douyin-TikTok-API · MediaCrawler · RSSHub · Crawl4AI",
        "description": "1,755+ 站点原生音视频提取、国内无水印流解析、社媒帖子与热评桥接、自建 RSSHub/公众号订阅与 LLM 纯净网页抽取",
    },
    "editorial_matrix": {
        "key": "editorial_matrix",
        "label": "排版剪映与矩阵巨无霸",
        "icon": "🚀",
        "en": "STORM · pyJianYingDraft · social-auto-upload · Postiz · doocs/md",
        "description": "多专家视角深度调研、剪映专业版/CapCut 微秒级多轨草稿生成、公众号内联 CSS 排版与五端矩阵排期分发",
    },
}

VALID_PROTOCOLS: tuple[str, ...] = (
    "REST-API",
    "Webhook",
    "MCP-JSONRPC",
    "Python-SDK",
    "Dataset-Bridge",
)

VALID_ROUTING_MODES: tuple[str, ...] = (
    "auto_hybrid",
    "embedded_native",
    "remote_endpoint",
)

SPECIALIST_AGENT_CONNECTOR_MAP: dict[str, list[str]] = {
    "signal_scout": ["rsshub_wewerss", "mediacrawler_bridge", "crawl4ai_jina"],
    "footage_harvester": ["ytdlp_sdk", "douyin_tiktok_api", "comfyui_workflow"],
    "viral_strategist": ["storm_gpt_researcher", "ollama_vllm_llm"],
    "editorial_director": ["social_auto_upload_postiz", "crawl4ai_jina"],
    "av_nle_producer": [
        "moneyprinter_turbo",
        "cosyvoice_gpt_sovits",
        "musetalk_sadtalker",
        "pyjianying_vectcut",
    ],
    "growth_publisher": [
        "social_auto_upload_postiz",
        "dify_workflow",
        "n8n_automation",
        "mcp_protocol_hub",
    ],
}


@dataclass(frozen=True)
class ConnectorSpec:
    """Immutable specification of an integrated flagship open-source giant connector."""

    connector_id: str
    name: str
    upstream_repo: str
    star_badge: str
    license: str
    category: str
    protocol: str
    default_endpoint: str
    env_var_hint: str
    native_fallback_module: str
    supported_actions: list[str]
    description: str
    secondary_repos: list[str] = field(default_factory=list)
    specialist_agent: str = ""
    default_routing_mode: str = "auto_hybrid"

    def to_dict(self, state: dict[str, Any] | None = None) -> dict[str, Any]:
        """Hydrate immutable connector metadata with live SQLite persistence state."""
        st = state or {}
        cat_meta = CONNECTOR_CATEGORIES.get(self.category, {})
        endpoint_url = str(st.get("endpoint_url") or self.default_endpoint)
        routing_mode = str(st.get("routing_mode") or self.default_routing_mode)
        if routing_mode not in VALID_ROUTING_MODES:
            routing_mode = self.default_routing_mode

        enabled_raw = st.get("enabled", 1)
        enabled = bool(enabled_raw) if enabled_raw is not None else True

        probe_status = str(st.get("last_probe_status") or "native_ready")
        remote_reachable = probe_status in ("online", "remote_online")
        api_key_masked = str(st.get("api_key_masked") or "")

        if not enabled:
            status_label = "⚪ 已停用"
        elif remote_reachable and routing_mode != "embedded_native":
            status_label = "⚡ 远程接入点已连接"
        else:
            status_label = "🟢 内置原生引擎就绪"

        repo_url = (
            self.upstream_repo
            if self.upstream_repo.startswith(("http://", "https://"))
            else f"https://github.com/{self.upstream_repo}"
        )

        return {
            "id": self.connector_id,
            "connector_id": self.connector_id,
            "name": self.name,
            "upstream_repo": self.upstream_repo,
            "upstream_url": repo_url,
            "secondary_repos": list(self.secondary_repos),
            "star_badge": self.star_badge,
            "license": self.license,
            "category": self.category,
            "category_label": cat_meta.get("label", self.category),
            "category_icon": cat_meta.get("icon", "🔌"),
            "protocol": self.protocol,
            "default_endpoint": self.default_endpoint,
            "endpoint_url": endpoint_url,
            "env_var_hint": self.env_var_hint,
            "native_fallback_module": self.native_fallback_module,
            "supported_actions": list(self.supported_actions),
            "description": self.description,
            "specialist_agent": self.specialist_agent,
            "routing_mode": routing_mode,
            "enabled": enabled,
            "api_key_configured": bool(api_key_masked or st.get("has_token")),
            "api_key_masked": api_key_masked,
            "native_ready": True,
            "remote_reachable": remote_reachable,
            "status_label": status_label,
            "last_probe_status": probe_status,
            "last_probe_ms": round(float(st.get("last_probe_ms") or 0.0), 2),
            "last_probe_detail": str(st.get("last_probe_detail") or ""),
            "last_invoked_at": str(st.get("last_invoked_at") or ""),
            "total_calls": int(st.get("total_calls") or 0),
        }


CONNECTOR_CATALOG: list[ConnectorSpec] = [
    # ==========================================================================
    # Track 1 · Agent & Workflow Giants (4)
    # ==========================================================================
    ConnectorSpec(
        connector_id="dify_workflow",
        name="Dify Workflow & Agent Hub",
        upstream_repo="langgenius/dify",
        star_badge="163k+ ★",
        license="Dify Open Source (Apache-2.0)",
        category="agent_workflow",
        protocol="REST-API",
        default_endpoint="http://127.0.0.1:5001",
        env_var_hint="DIFY_API_BASE_URL,DIFY_API_KEY",
        native_fallback_module="packages.autopilot_engine.facade",
        supported_actions=[
            "run_workflow",
            "chat_messages",
            "export_openapi",
            "default",
        ],
        description="对接 Dify 外部编排工作流 (/v1/workflows/run & /v1/chat-messages)，并双向生成声浪工坊 OpenAPI 3.1 自定义工具包，离线自动回退内置 Autopilot 编排引擎。",
        specialist_agent="growth_publisher",
    ),
    ConnectorSpec(
        connector_id="n8n_automation",
        name="n8n Visual Node Automation",
        upstream_repo="n8n-io/n8n",
        star_badge="215k+ ★",
        license="Sustainable Use License",
        category="agent_workflow",
        protocol="Webhook",
        default_endpoint="http://127.0.0.1:5678/webhook/omnimedia-pipeline",
        env_var_hint="N8N_WEBHOOK_URL,N8N_API_KEY",
        native_fallback_module="packages.scheduler_hub.facade",
        supported_actions=[
            "trigger_webhook",
            "export_workflow",
            "schedule_rule",
            "default",
        ],
        description="触发外部 n8n 自动化 Webhook 节点流，一键导出『热点→深度公众号→短视频→五端分发』可导入工作流 JSON，离线自动回退内置 Cron 排期总线。",
        specialist_agent="growth_publisher",
    ),
    ConnectorSpec(
        connector_id="mcp_protocol_hub",
        name="Model Context Protocol (MCP) Hub",
        upstream_repo="modelcontextprotocol/servers",
        star_badge="75k+ ★",
        license="MIT",
        category="agent_workflow",
        protocol="MCP-JSONRPC",
        default_endpoint="http://127.0.0.1:8931/mcp",
        env_var_hint="MCP_SERVER_URL,MCP_AUTH_TOKEN",
        native_fallback_module="packages.agent_runtime.facade",
        supported_actions=[
            "tools_list",
            "tools_call",
            "export_config",
            "default",
        ],
        description="标准 JSON-RPC 2.0 MCP 客户端与服务端双向桥接（tools/list & tools/call），支持 Claude Desktop、Cursor、AnythingLLM 一键挂载全站 40+ 自媒体工具。",
        secondary_repos=["Mintplex-Labs/anything-llm"],
        specialist_agent="growth_publisher",
    ),
    ConnectorSpec(
        connector_id="ollama_vllm_llm",
        name="Ollama & vLLM Local LLM Gateway",
        upstream_repo="ollama/ollama",
        star_badge="135k+ ★",
        license="MIT / Apache-2.0",
        category="agent_workflow",
        protocol="REST-API",
        default_endpoint="http://127.0.0.1:11434",
        env_var_hint="OLLAMA_BASE_URL,VLLM_API_KEY",
        native_fallback_module="packages.core.llm_router",
        supported_actions=[
            "chat_completion",
            "list_models",
            "default",
        ],
        description="本地私有化大模型推理接入网关（兼容 Ollama /api/tags 与 OpenAI/vLLM /v1/chat/completions），离线自动回退内置混合 LLM 路由与确定性结构化推理引擎。",
        secondary_repos=["vllm-project/vllm"],
        specialist_agent="viral_strategist",
    ),
    # ==========================================================================
    # Track 2 · Audio, Video & Digital Human Giants (4)
    # ==========================================================================
    ConnectorSpec(
        connector_id="moneyprinter_turbo",
        name="MoneyPrinterTurbo Short-Video Engine",
        upstream_repo="harry0703/MoneyPrinterTurbo",
        star_badge="150k+ ★",
        license="MIT",
        category="av_voice_avatar",
        protocol="REST-API",
        default_endpoint="http://127.0.0.1:8080",
        env_var_hint="MONEYPRINTER_API_URL,MONEYPRINTER_API_KEY",
        native_fallback_module="packages.video_engine.facade",
        supported_actions=[
            "generate_video",
            "create_project",
            "query_task",
            "default",
        ],
        description="对接外部 MoneyPrinterTurbo 短视频生成 API (/api/v1/videos)，未连接时无缝回退内置 FFmpeg 多轨 NLE 合成、Ken Burns 运镜与安全区字幕引擎。",
        specialist_agent="av_nle_producer",
    ),
    ConnectorSpec(
        connector_id="comfyui_workflow",
        name="ComfyUI Node-Graph Visual Studio",
        upstream_repo="comfyanonymous/ComfyUI",
        star_badge="75k+ ★",
        license="GPL-3.0 (HTTP API)",
        category="av_voice_avatar",
        protocol="REST-API",
        default_endpoint="http://127.0.0.1:8188",
        env_var_hint="COMFYUI_BASE_URL,COMFYUI_API_KEY",
        native_fallback_module="packages.video_engine.facade",
        supported_actions=[
            "generate_cover",
            "queue_prompt",
            "system_stats",
            "default",
        ],
        description="向外部 ComfyUI 节点图引擎提交 SDXL/Flux 工作流 (/prompt & /system_stats)，未启动 GPU 实例时自动回退内置 AI 生图与高分 CJK 杂志封面视觉引擎。",
        specialist_agent="footage_harvester",
    ),
    ConnectorSpec(
        connector_id="cosyvoice_gpt_sovits",
        name="CosyVoice & GPT-SoVITS Voice Clone",
        upstream_repo="FunAudioLLM/CosyVoice",
        star_badge="68k+ ★",
        license="Apache-2.0 / MIT",
        category="av_voice_avatar",
        protocol="REST-API",
        default_endpoint="http://127.0.0.1:9880",
        env_var_hint="COSYVOICE_API_URL,GPT_SOVITS_URL",
        native_fallback_module="packages.video_engine.facade",
        supported_actions=[
            "synthesize_speech",
            "zero_shot_clone",
            "list_voices",
            "default",
        ],
        description="对接阿里 CosyVoice 与 GPT-SoVITS 零样本高拟真音色克隆 (/v1/audio/speech)，离线自动回退内置 8 大中文神经网络主播配音引擎 (Edge-TTS / 离线兜底)。",
        secondary_repos=["RVC-Boss/GPT-SoVITS"],
        specialist_agent="av_nle_producer",
    ),
    ConnectorSpec(
        connector_id="musetalk_sadtalker",
        name="MuseTalk & SadTalker Lip-Sync Avatar",
        upstream_repo="TMElyralab/MuseTalk",
        star_badge="27k+ ★",
        license="MIT",
        category="av_voice_avatar",
        protocol="REST-API",
        default_endpoint="http://127.0.0.1:7860",
        env_var_hint="MUSETALK_API_URL,SADTALKER_API_URL",
        native_fallback_module="packages.digital_human.facade",
        supported_actions=[
            "apply_avatar_pip",
            "render_talking_head",
            "list_avatars",
            "default",
        ],
        description="连接腾讯 MuseTalk / SadTalker 实时唇形同步数字人 API，无外部 GPU 时自动回退内置零配置音频能量驱动的动态主播画中画 (PiP) 合成器。",
        secondary_repos=["OpenTalker/SadTalker"],
        specialist_agent="av_nle_producer",
    ),
    # ==========================================================================
    # Track 3 · Crawlers, RSS & Media Harvesting Giants (5)
    # ==========================================================================
    ConnectorSpec(
        connector_id="ytdlp_sdk",
        name="yt-dlp Native Universal Extractor SDK",
        upstream_repo="yt-dlp/yt-dlp",
        star_badge="218k+ ★",
        license="Unlicense",
        category="crawler_harvester",
        protocol="Python-SDK",
        default_endpoint="python://yt_dlp",
        env_var_hint="YTDLP_PROXY,YTDLP_COOKIES_DIR",
        native_fallback_module="packages.media_harvester.facade",
        supported_actions=[
            "capabilities",
            "probe",
            "harvest_media",
            "search_broll",
            "default",
        ],
        description="原生内嵌 yt-dlp Python SDK，直连全球 1,755+ 音视频站点提取器、B 站/YouTube 字幕轨抽取、FFmpeg 智能分镜切片与多源无版权 B-Roll 素材库。",
        specialist_agent="footage_harvester",
        default_routing_mode="embedded_native",
    ),
    ConnectorSpec(
        connector_id="douyin_tiktok_api",
        name="Douyin & TikTok Watermark-Free API",
        upstream_repo="Evil0ctal/Douyin_TikTok_Download_API",
        star_badge="40k+ ★",
        license="Apache-2.0 / GPL-3.0",
        category="crawler_harvester",
        protocol="REST-API",
        default_endpoint="http://127.0.0.1:8081",
        env_var_hint="DOUYIN_TIKTOK_API_URL",
        native_fallback_module="packages.media_harvester.facade",
        supported_actions=[
            "parse_share_url",
            "probe_video",
            "harvest_watermark_free",
            "default",
        ],
        description="对接 Douyin_TikTok_Download_API (/api/hybrid/video_data) 解析抖音/快手/小红书/TikTok 无水印原片流，离线自动回退内置口令清洗与国内反爬提取器。",
        secondary_repos=["JoeanAmier/TikTokDownloader"],
        specialist_agent="footage_harvester",
    ),
    ConnectorSpec(
        connector_id="mediacrawler_bridge",
        name="MediaCrawler Social Dataset Bridge",
        upstream_repo="NanmiCoder/MediaCrawler",
        star_badge="71k+ ★",
        license="Dataset-Bridge / MIT",
        category="crawler_harvester",
        protocol="Dataset-Bridge",
        default_endpoint="local://data/mediacrawler_import",
        env_var_hint="MEDIACRAWLER_DATA_DIR,MEDIACRAWLER_API_URL",
        native_fallback_module="packages.omni_crawlers.facade",
        supported_actions=[
            "sync_trends",
            "import_batch",
            "live_crawl",
            "default",
        ],
        description="无侵入摄入小红书/抖音/B站/知乎/微博 MediaCrawler JSON/CSV 社媒帖子与高赞评论批次直入 omni_trends 与 scraped_articles，或自动回退内置多平台实时热榜雷达。",
        specialist_agent="signal_scout",
    ),
    ConnectorSpec(
        connector_id="rsshub_wewerss",
        name="RSSHub & WeWe-RSS Subscription Gateway",
        upstream_repo="DIYgod/RSSHub",
        star_badge="57k+ ★",
        license="AGPL-3.0 / MIT (HTTP)",
        category="crawler_harvester",
        protocol="REST-API",
        default_endpoint="http://127.0.0.1:1200",
        env_var_hint="RSSHUB_BASE_URL,WEWERSS_BASE_URL",
        native_fallback_module="packages.subscription_hub.facade",
        supported_actions=[
            "sync_subscriptions",
            "fetch_route",
            "add_subscription",
            "default",
        ],
        description="接入自建 RSSHub 万物订阅路由与 WeWe-RSS 微信公众号全文源 (/feeds/...)，未部署外部容器时自动回退内置 7 大创作者订阅模板与并发同步池。",
        secondary_repos=["cooderl/wewe-rss"],
        specialist_agent="signal_scout",
    ),
    ConnectorSpec(
        connector_id="crawl4ai_jina",
        name="Crawl4AI & Jina LLM-Ready Reader",
        upstream_repo="unclecode/crawl4ai",
        star_badge="98k+ ★",
        license="Apache-2.0",
        category="crawler_harvester",
        protocol="REST-API",
        default_endpoint="http://127.0.0.1:11235",
        env_var_hint="CRAWL4AI_API_URL,JINA_API_KEY",
        native_fallback_module="packages.subscription_hub.facade",
        supported_actions=[
            "extract_clean_markdown",
            "crawl_url",
            "default",
        ],
        description="调用 Crawl4AI Docker (/crawl) 或 Jina Reader (r.jina.ai) 将任意复杂网页转换为高信噪比 LLM 纯净 Markdown，离线自动回退内置微信 #js_content 与智能正文抽取引擎。",
        secondary_repos=["jina-ai/reader"],
        specialist_agent="signal_scout",
    ),
    # ==========================================================================
    # Track 4 · Deep Research, JianYing NLE & Matrix Publishing Giants (3)
    # ==========================================================================
    ConnectorSpec(
        connector_id="storm_gpt_researcher",
        name="Stanford STORM & GPT-Researcher",
        upstream_repo="stanford-oval/storm",
        star_badge="63k+ ★",
        license="MIT / Apache-2.0",
        category="editorial_matrix",
        protocol="REST-API",
        default_endpoint="http://127.0.0.1:8001",
        env_var_hint="GPT_RESEARCHER_URL,STORM_API_URL",
        native_fallback_module="packages.autopilot_engine.facade",
        supported_actions=[
            "deep_research",
            "list_personas",
            "default",
        ],
        description="连接外部 GPT-Researcher / STORM 深度调研服务，离线无缝回退内置三视角专家（架构师×商业主理人×挑剔读者）交叉质询引擎并落库 topic_dossiers 证据包。",
        secondary_repos=["assafelovic/gpt-researcher"],
        specialist_agent="viral_strategist",
    ),
    ConnectorSpec(
        connector_id="pyjianying_vectcut",
        name="pyJianYingDraft & VectCutAPI NLE",
        upstream_repo="GuanYixuan/pyJianYingDraft",
        star_badge="8k+ ★",
        license="Apache-2.0 / MIT",
        category="editorial_matrix",
        protocol="REST-API",
        default_endpoint="http://127.0.0.1:9001",
        env_var_hint="VECTCUT_API_URL",
        native_fallback_module="packages.jianying_exporter.facade",
        supported_actions=[
            "export_jianying_zip",
            "inspect_draft",
            "list_exports",
            "default",
        ],
        description="对接 VectCutAPI / CapCutAPI 远程剪映草稿服务，离线自动回退内置微秒级多轨时间轴打包引擎（视频轨+配音轨+BGM轨+SRT字幕轨一键导出剪映专业版 .zip）。",
        secondary_repos=["sun-guannan/VectCutAPI"],
        specialist_agent="av_nle_producer",
    ),
    ConnectorSpec(
        connector_id="social_auto_upload_postiz",
        name="social-auto-upload + Postiz + doocs/md",
        upstream_repo="gitroomhq/postiz-app",
        star_badge="75k+ ★",
        license="MIT / AGPL-3.0 (API)",
        category="editorial_matrix",
        protocol="REST-API",
        default_endpoint="http://127.0.0.1:5000",
        env_var_hint="POSTIZ_API_URL,POSTIZ_API_KEY,SOCIAL_AUTO_UPLOAD_DIR",
        native_fallback_module="packages.publisher_hub.facade",
        supported_actions=[
            "validate_matrix",
            "publish_matrix",
            "render_wechat_html",
            "schedule_post",
            "check_cookies",
            "default",
        ],
        description="融合 Postiz (/api/public/v1/posts) 排期 API、doocs/md 微信公众号内联 CSS 渲染与 social-auto-upload 五端 Playwright Cookie 合规校验及一键发布包生成。",
        secondary_repos=["dreammis/social-auto-upload", "doocs/md"],
        specialist_agent="growth_publisher",
    ),
]

CONNECTOR_SPEC_MAP: dict[str, ConnectorSpec] = {spec.connector_id: spec for spec in CONNECTOR_CATALOG}

CONNECTOR_ALIASES: dict[str, str] = {
    "dify": "dify_workflow",
    "n8n": "n8n_automation",
    "mcp": "mcp_protocol_hub",
    "anythingllm": "mcp_protocol_hub",
    "ollama": "ollama_vllm_llm",
    "vllm": "ollama_vllm_llm",
    "moneyprinter": "moneyprinter_turbo",
    "moneyprinterturbo": "moneyprinter_turbo",
    "comfyui": "comfyui_workflow",
    "cosyvoice": "cosyvoice_gpt_sovits",
    "gpt_sovits": "cosyvoice_gpt_sovits",
    "gptsovits": "cosyvoice_gpt_sovits",
    "musetalk": "musetalk_sadtalker",
    "sadtalker": "musetalk_sadtalker",
    "yt-dlp": "ytdlp_sdk",
    "ytdlp": "ytdlp_sdk",
    "yt_dlp": "ytdlp_sdk",
    "douyin": "douyin_tiktok_api",
    "tiktok": "douyin_tiktok_api",
    "douyin_api": "douyin_tiktok_api",
    "mediacrawler": "mediacrawler_bridge",
    "rsshub": "rsshub_wewerss",
    "wewe_rss": "rsshub_wewerss",
    "wewerss": "rsshub_wewerss",
    "crawl4ai": "crawl4ai_jina",
    "jina": "crawl4ai_jina",
    "jina_reader": "crawl4ai_jina",
    "storm": "storm_gpt_researcher",
    "gpt_researcher": "storm_gpt_researcher",
    "pyjianying": "pyjianying_vectcut",
    "pyjianyingdraft": "pyjianying_vectcut",
    "jianying": "pyjianying_vectcut",
    "vectcut": "pyjianying_vectcut",
    "postiz": "social_auto_upload_postiz",
    "social_auto_upload": "social_auto_upload_postiz",
    "social-auto-upload": "social_auto_upload_postiz",
    "doocs_md": "social_auto_upload_postiz",
    "doocs": "social_auto_upload_postiz",
}


def resolve_connector_id(connector_id: str) -> str:
    """Normalize a connector identifier or shorthand alias to its canonical key."""
    key = (connector_id or "").strip().lower()
    if key in CONNECTOR_SPEC_MAP:
        return key
    return CONNECTOR_ALIASES.get(key, key)


def get_connector_spec(connector_id: str) -> ConnectorSpec | None:
    """Look up a ConnectorSpec by canonical ID or alias."""
    canonical = resolve_connector_id(connector_id)
    return CONNECTOR_SPEC_MAP.get(canonical)


def list_connector_specs(category: str | None = None) -> list[ConnectorSpec]:
    """Return all 16 ConnectorSpecs in canonical order, optionally filtered by category."""
    cat = (category or "").strip().lower()
    if not cat or cat == "all":
        return list(CONNECTOR_CATALOG)
    return [spec for spec in CONNECTOR_CATALOG if spec.category == cat]
