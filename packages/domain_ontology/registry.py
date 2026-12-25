"""Canonical Registry of OmniMedia Studio's 6 Business Domains, 16 Entity Models, ER Graph & Bound Tools."""

from __future__ import annotations

import re
from typing import Any

from .models import (
    BusinessDomainSpec,
    EntityFieldSpec,
    EntityModel,
    EntityRelationSpec,
    EntityStateMachineSpec,
    StateTransitionSpec,
)

# ==============================================================================
# 6 Macro Business Domains (业务域)
# ==============================================================================

BUSINESS_DOMAINS: tuple[BusinessDomainSpec, ...] = (
    BusinessDomainSpec(
        domain_key="intelligence_domain",
        display_name="情报与热点信号域 (Intelligence & Signal Domain)",
        label_zh="情报与热点信号域",
        label_en="Intelligence & Signal Domain",
        order=1,
        accent_color="indigo",
        studio_views=("radar", "aihot", "extractor"),
        description="全网多平台热榜采集、三级信源双轮评分精选流、热点事件聚类与创作者 RSS/GitHub/UP主订阅池。",
        entity_keys=("HotTrend", "AihotSignal", "SignalCluster", "CreatorSubscription"),
    ),
    BusinessDomainSpec(
        domain_key="asset_domain",
        display_name="多模态素材与片库域 (Multimodal Asset & Footage Domain)",
        label_zh="多模态素材与片库域",
        label_en="Multimodal Asset & Footage Domain",
        order=2,
        accent_color="cyan",
        studio_views=("harvester", "extractor"),
        description="1755+ 站点无水印音视频抓取、dHash 去重精修原始素材与免版权 H.264 高清 B-Roll 空镜片库。",
        entity_keys=("MediaAsset", "BrollClip"),
    ),
    BusinessDomainSpec(
        domain_key="campaign_research_domain",
        display_name="反同质化调研与战役立项域 (Research & Trinity Campaign Domain)",
        label_zh="反同质化调研与战役立项域",
        label_en="Research & Trinity Campaign Domain",
        order=3,
        accent_color="amber",
        studio_views=("replicator", "trinity", "autopilot"),
        description="横纵分析证据档案、爆款长文/短视频前3秒钩子与节奏拆解，以及一源三端旗舰战役统筹立项。",
        entity_keys=("TopicDossier", "ViralDisassembly", "TrinityCampaign"),
    ),
    BusinessDomainSpec(
        domain_key="editorial_visual_domain",
        display_name="深度图文与公众号排版域 (Editorial & WeChat Visual Domain)",
        label_zh="深度图文与公众号排版域",
        label_en="Editorial & WeChat Visual Domain",
        order=4,
        accent_color="crimson",
        studio_views=("editorial", "extractor"),
        description="四角色去 AI 味深度专栏稿件、14 套文颜/doocs 内联 CSS 主题渲染、数据图表、3:4 图卡与外部去噪样文。",
        entity_keys=("EditorialArticle", "ScrapedArticle"),
    ),
    BusinessDomainSpec(
        domain_key="nle_av_domain",
        display_name="音视频合成与非线性剪辑域 (AV Synthesis & OmniCut NLE Domain)",
        label_zh="音视频合成与非线性剪辑域",
        label_en="AV Synthesis & OmniCut NLE Domain",
        order=5,
        accent_color="violet",
        studio_views=("video", "omnicut"),
        description="多轨配音花字短视频、双人对话播客、五轨贝塞尔关键帧非线性时间轴、MLT/FFmpeg 渲染与达芬奇/剪映互导。",
        entity_keys=("VideoProject", "OmniCutTimeline"),
    ),
    BusinessDomainSpec(
        domain_key="distribution_ecosystem_domain",
        display_name="矩阵排期、分发与外部引擎域 (Distribution & Ecosystem Domain)",
        label_zh="矩阵排期、分发与外部引擎域",
        label_en="Distribution & Ecosystem Domain",
        order=6,
        accent_color="emerald",
        studio_views=("calendar", "publisher", "connectors"),
        description="五栏排期日历看板、五平台《广告法》与字数合规校验、发布流水归档及 16 大开源巨无霸连接器混合路由。",
        entity_keys=("CalendarCard", "PublishJob", "EcosystemConnector"),
    ),
)


# ==============================================================================
# 16 Formal Entity Models (核心业务实体模型)
# ==============================================================================

def _f(
    name: str,
    field_type: str,
    label: str,
    *,
    required: bool = False,
    is_json: bool = False,
    pk: bool = False,
    fk: str = "",
) -> EntityFieldSpec:
    return EntityFieldSpec(
        name=name,
        field_type=field_type,
        label=label,
        required=required,
        is_json=is_json,
        is_primary_key=pk,
        foreign_entity=fk,
    )


def _t(from_s: str, to_s: str, tool: str, label: str) -> StateTransitionSpec:
    return StateTransitionSpec(
        from_state=from_s,
        to_state=to_s,
        trigger_tool=tool,
        label=label,
    )


def _r(src: str, tgt: str, rtype: str, via: str, label: str) -> EntityRelationSpec:
    return EntityRelationSpec(
        source_entity=src,
        target_entity=tgt,
        relation_type=rtype,
        via_field=via,
        label=label,
    )


ENTITY_MODELS: tuple[EntityModel, ...] = (
    # --------------------------------------------------------------------------
    # Domain 1: intelligence_domain (4 entities)
    # --------------------------------------------------------------------------
    EntityModel(
        entity_key="HotTrend",
        display_name="全网热榜信号 (HotTrend)",
        label_zh="全网热榜信号",
        label_en="Hot Trend Signal",
        domain_key="intelligence_domain",
        table_name="omni_trends",
        primary_key="id",
        id_param="trend_id",
        id_param_aliases=("trend_id", "id"),
        studio_view="radar",
        description="B站、微博、知乎、GitHub、少数派、百度等多平台实时抓取的热榜词条与热度信号。",
        fields=(
            _f("id", "integer", "热榜条目 ID", required=True, pk=True),
            _f("platform", "string", "来源平台", required=True),
            _f("rank", "integer", "热榜排名"),
            _f("title", "string", "热榜标题", required=True),
            _f("url", "string", "原始链接"),
            _f("hot_score", "float", "热度分值"),
            _f("hot_label", "string", "热度标签"),
            _f("category", "string", "所属分类"),
            _f("summary", "string", "摘要描述"),
            _f("author", "string", "作者/来源号"),
            _f("cover_url", "string", "封面地址"),
            _f("extra_json", "json_object", "扩展元数据", is_json=True),
            _f("fetched_at", "datetime", "抓取时间"),
            _f("created_at", "datetime", "入库时间"),
        ),
        state_machine=EntityStateMachineSpec(
            state_field="platform",
            states=("ingested", "benchmarked", "archived"),
            initial_state="ingested",
            terminal_states=("benchmarked", "archived"),
            transitions=(
                _t("ingested", "benchmarked", "create_trinity_benchmark_campaign", "以该热点对标立项一源三端战役"),
                _t("ingested", "archived", "build_evidence_dossier", "归档至主题横纵证据库"),
            ),
        ),
        relations=(
            _r("HotTrend", "TopicDossier", "N:M", "trend_refs_json", "热点信号归档取证"),
            _r("HotTrend", "TrinityCampaign", "1:N", "source_trend_title", "热点对标立项"),
        ),
        explicit_bound_tools=(
            "create_trinity_benchmark_campaign",
            "build_evidence_dossier",
            "run_storm_topic_research",
            "query_hot_trends",
            "crawl_platform_trends",
            "run_full_autopilot_dag",
        ),
        title_fields=("title",),
        subtitle_fields=("platform", "category", "hot_label"),
        status_field="platform",
        flow_position=(40, 40),
        search_columns=("title", "platform", "summary", "category"),
        aliases=("trend", "hot_trend", "omni_trend", "omni_trends"),
    ),
    EntityModel(
        entity_key="AihotSignal",
        display_name="AIHOT 精选情报 (AihotSignal)",
        label_zh="AIHOT 精选情报",
        label_en="AIHOT Signal Item",
        domain_key="intelligence_domain",
        table_name="ai_items",
        primary_key="id",
        id_param="item_id",
        id_param_aliases=("item_id", "ai_item_id", "id"),
        studio_view="aihot",
        description="经 T1/T2 信源抓取、预过滤与双轮多维打分产出的高信噪比 AI 行业论文与技术动态。",
        fields=(
            _f("id", "integer", "情报 ID", required=True, pk=True),
            _f("source_id", "string", "信源 ID"),
            _f("source_name", "string", "信源名称"),
            _f("source_kind", "string", "信源类型"),
            _f("tier", "string", "信源等级 (T1/T2)"),
            _f("url", "string", "原文链接"),
            _f("original_title", "string", "原始英文/原文标题"),
            _f("zh_title", "string", "中文精译标题"),
            _f("raw_summary", "string", "原始摘要"),
            _f("answer_summary", "string", "结构化核心结论"),
            _f("recommend_reason", "string", "编辑部推荐理由"),
            _f("item_type", "string", "情报类型"),
            _f("category", "string", "赛道分类"),
            _f("tags_json", "json_array", "标签列表", is_json=True),
            _f("entities_json", "json_array", "涉及技术实体", is_json=True),
            _f("facts_json", "json_object", "核验事实字典", is_json=True),
            _f("prefilter_status", "string", "预过滤状态"),
            _f("dim_scores_json", "json_object", "多维评分明细", is_json=True),
            _f("score_1", "float", "一轮初评分数"),
            _f("score_2", "float", "二轮精评分数"),
            _f("final_score", "float", "最终综合得分"),
            _f("selected", "boolean", "是否入选精选流"),
            _f("cluster_id", "integer", "所属事件聚类 ID", fk="SignalCluster"),
            _f("published_at", "datetime", "发布时间"),
            _f("created_at", "datetime", "入库时间"),
        ),
        state_machine=EntityStateMachineSpec(
            state_field="prefilter_status",
            states=("RAW", "PASS", "SELECTED", "COMPILED"),
            initial_state="RAW",
            terminal_states=("SELECTED", "COMPILED"),
            transitions=(
                _t("PASS", "SELECTED", "rank_aihot_signals", "双轮评分筛选高分情报"),
                _t("SELECTED", "COMPILED", "compile_aihot_periodical", "汇编入 AI 日报/周报/月刊"),
            ),
        ),
        relations=(
            _r("AihotSignal", "SignalCluster", "N:1", "cluster_id", "归属热点事件聚类"),
            _r("AihotSignal", "TopicDossier", "N:M", "ai_item_ids_json", "一手技术证据注入"),
        ),
        explicit_bound_tools=(
            "rank_aihot_signals",
            "compile_aihot_periodical",
            "build_evidence_dossier",
            "write_deep_article",
            "create_trinity_benchmark_campaign",
        ),
        title_fields=("zh_title", "original_title"),
        subtitle_fields=("source_name", "category", "tier"),
        status_field="prefilter_status",
        flow_position=(40, 210),
        search_columns=("zh_title", "original_title", "source_name", "answer_summary", "category"),
        aliases=("aihot_signal", "ai_item", "ai_items", "signal"),
    ),
    EntityModel(
        entity_key="SignalCluster",
        display_name="事件热度聚类 (SignalCluster)",
        label_zh="事件热度聚类",
        label_en="Event Signal Cluster",
        domain_key="intelligence_domain",
        table_name="ai_clusters",
        primary_key="id",
        id_param="cluster_id",
        id_param_aliases=("cluster_id", "id"),
        studio_view="aihot",
        description="跨多信源语义聚合成的同一行业热点事件簇，跟踪 6 小时热度增量与多方报道交叉。",
        fields=(
            _f("id", "integer", "事件聚类 ID", required=True, pk=True),
            _f("title", "string", "聚类事件主标题", required=True),
            _f("story_digest", "string", "事件脉络综述"),
            _f("primary_item_id", "integer", "主报道情报 ID", fk="AihotSignal"),
            _f("item_ids_json", "json_array", "聚合情报 ID 列表", is_json=True),
            _f("source_names_json", "json_array", "覆盖信源列表", is_json=True),
            _f("unique_source_count", "integer", "独立信源数"),
            _f("item_count", "integer", "关联报道总数"),
            _f("heat_score", "float", "事件综合热度分"),
            _f("delta_6h", "float", "6 小时热度增量"),
            _f("is_rising", "boolean", "是否快速升温"),
            _f("is_new", "boolean", "是否新发事件"),
            _f("category", "string", "事件分类"),
            _f("entities_json", "json_array", "核心关联实体", is_json=True),
            _f("manual_locked", "boolean", "人工锁定标记"),
            _f("first_seen_at", "datetime", "首次发现时间"),
            _f("last_seen_at", "datetime", "最近更新时间"),
            _f("updated_at", "datetime", "更新时间"),
            _f("created_at", "datetime", "创建时间"),
        ),
        state_machine=EntityStateMachineSpec(
            state_field="category",
            states=("emerging", "rising", "locked", "compiled"),
            initial_state="emerging",
            terminal_states=("compiled",),
            transitions=(
                _t("emerging", "rising", "rank_aihot_signals", "热度升温重排"),
                _t("rising", "compiled", "compile_aihot_periodical", "编译进当期 AI 期刊"),
            ),
        ),
        relations=(
            _r("SignalCluster", "AihotSignal", "1:N", "cluster_id", "聚合多源情报条目"),
            _r("SignalCluster", "TopicDossier", "1:N", "topic", "升级为深度调研选题"),
        ),
        explicit_bound_tools=(
            "rank_aihot_signals",
            "compile_aihot_periodical",
            "run_storm_topic_research",
            "build_evidence_dossier",
            "create_trinity_benchmark_campaign",
        ),
        title_fields=("title",),
        subtitle_fields=("category", "story_digest"),
        status_field="category",
        flow_position=(40, 380),
        search_columns=("title", "story_digest", "category"),
        aliases=("signal_cluster", "ai_cluster", "ai_clusters", "cluster"),
    ),
    EntityModel(
        entity_key="CreatorSubscription",
        display_name="创作者订阅源 (CreatorSubscription)",
        label_zh="创作者订阅源",
        label_en="Creator Subscription",
        domain_key="intelligence_domain",
        table_name="creator_subscriptions",
        primary_key="id",
        id_param="subscription_id",
        id_param_aliases=("subscription_id", "sub_id", "id"),
        studio_view="extractor",
        description="持续追踪的 GitHub 开源仓库、B站 UP 主、arXiv 专题、微信公众号与 RSS 创作者订阅源。",
        fields=(
            _f("id", "integer", "订阅源 ID", required=True, pk=True),
            _f("name", "string", "订阅源名称", required=True),
            _f("sub_type", "string", "订阅类型 (github_repo/bilibili_up/arxiv/rss)", required=True),
            _f("target_id_or_url", "string", "目标标识或 Feed URL", required=True),
            _f("category", "string", "内容分类"),
            _f("check_interval_min", "integer", "轮询间隔(分钟)"),
            _f("enabled", "boolean", "是否启用"),
            _f("last_synced_at", "datetime", "上次同步时间"),
            _f("last_item_count", "integer", "最新抓取条数"),
            _f("items_preview_json", "json_array", "最新条目预览", is_json=True),
            _f("created_at", "datetime", "创建时间", required=True),
        ),
        state_machine=EntityStateMachineSpec(
            state_field="enabled",
            states=("enabled", "synced", "paused"),
            initial_state="enabled",
            terminal_states=("paused",),
            transitions=(
                _t("enabled", "synced", "sync_creator_subscriptions", "并发拉取订阅源最新动态"),
                _t("enabled", "paused", "manage_creator_subscription", "停用或调整订阅源配置"),
            ),
        ),
        relations=(
            _r("CreatorSubscription", "ScrapedArticle", "1:N", "source_name", "同步抽取外部纯净正文"),
        ),
        explicit_bound_tools=(
            "sync_creator_subscriptions",
            "manage_creator_subscription",
            "extract_clean_webpage",
        ),
        title_fields=("name",),
        subtitle_fields=("sub_type", "category", "target_id_or_url"),
        status_field="enabled",
        flow_position=(40, 550),
        search_columns=("name", "sub_type", "target_id_or_url", "category"),
        aliases=("creator_subscription", "creator_subscriptions", "subscription", "sub"),
    ),

    # --------------------------------------------------------------------------
    # Domain 2: asset_domain (2 entities)
    # --------------------------------------------------------------------------
    EntityModel(
        entity_key="MediaAsset",
        display_name="原始音视频素材 (MediaAsset)",
        label_zh="原始音视频素材",
        label_en="Raw Media Asset",
        domain_key="asset_domain",
        table_name="media_assets",
        primary_key="id",
        id_param="asset_id",
        id_param_aliases=("asset_id", "media_asset_id", "id"),
        studio_view="harvester",
        description="通过 yt-dlp 或本地导入的原始音视频资产，记录分辨率、时长、CC 字幕与去水印前后感知哈希。",
        fields=(
            _f("id", "integer", "素材 ID", required=True, pk=True),
            _f("title", "string", "素材标题"),
            _f("source_platform", "string", "来源平台"),
            _f("source_url", "string", "原始视频链接"),
            _f("asset_type", "string", "资产类型 (video/audio/image)"),
            _f("file_path", "string", "本地存储路径"),
            _f("cover_path", "string", "封面图路径"),
            _f("duration_sec", "float", "时长(秒)"),
            _f("width", "integer", "画面宽度"),
            _f("height", "integer", "画面高度"),
            _f("watermark_removed", "boolean", "是否已完成去水印精修"),
            _f("dhash_before", "string", "精修前 dHash 指纹"),
            _f("dhash_after", "string", "精修后 dHash 指纹"),
            _f("hamming_dist", "integer", "感知哈希汉明距离"),
            _f("cc_subtitles_json", "json_array", "CC 字幕列表", is_json=True),
            _f("top_comments_json", "json_array", "高赞热评列表", is_json=True),
            _f("metadata_json", "json_object", "媒体编码元数据", is_json=True),
            _f("created_at", "datetime", "入库时间"),
        ),
        state_machine=EntityStateMachineSpec(
            state_field="watermark_removed",
            states=("harvested", "dewatermarked", "sliced", "disassembled"),
            initial_state="harvested",
            terminal_states=("dewatermarked", "sliced", "disassembled"),
            transitions=(
                _t("harvested", "dewatermarked", "dewatermark_media_asset", "安全去水印与镜像变速去重"),
                _t("harvested", "sliced", "slice_video_shots", "FFmpeg 场景检测切分独立镜头"),
                _t("harvested", "disassembled", "disassemble_viral_video", "拆解爆款短视频节奏与分镜"),
            ),
        ),
        relations=(
            _r("MediaAsset", "BrollClip", "1:N", "media_asset_id", "切片衍生空镜入库"),
            _r("MediaAsset", "ViralDisassembly", "1:N", "source_ref_id", "爆款视频分镜拆解"),
            _r("MediaAsset", "OmniCutTimeline", "1:N", "source_ref_id", "视频素材导入五轨时间轴"),
        ),
        explicit_bound_tools=(
            "dewatermark_media_asset",
            "slice_video_shots",
            "extract_video_audio_and_subs",
            "disassemble_viral_video",
            "manage_material_library",
            "probe_video_url",
            "harvest_video_ytdlp",
        ),
        title_fields=("title", "file_path"),
        subtitle_fields=("source_platform", "asset_type"),
        status_field="watermark_removed",
        flow_position=(330, 150),
        search_columns=("title", "source_platform", "source_url", "asset_type", "file_path"),
        aliases=("media_asset", "media_assets", "asset"),
    ),
    EntityModel(
        entity_key="BrollClip",
        display_name="B-Roll 空镜片段 (BrollClip)",
        label_zh="B-Roll 空镜片段",
        label_en="B-Roll Footage Clip",
        domain_key="asset_domain",
        table_name="broll_library",
        primary_key="id",
        id_param="broll_id",
        id_param_aliases=("broll_id", "item_id", "id"),
        studio_view="harvester",
        description="统一素材片库中的免版权高清 H.264 空镜、高光切镜与打标复用视觉片段。",
        fields=(
            _f("id", "integer", "空镜 ID", required=True, pk=True),
            _f("media_asset_id", "integer", "关联原始素材 ID", fk="MediaAsset"),
            _f("title", "string", "空镜标题", required=True),
            _f("source_platform", "string", "来源平台"),
            _f("source_provider", "string", "提供方引擎"),
            _f("source_url", "string", "来源 URL"),
            _f("asset_type", "string", "素材子类型"),
            _f("category", "string", "视觉场景分类"),
            _f("orientation", "string", "画幅朝向 (landscape/portrait)"),
            _f("file_path", "string", "本地视频路径"),
            _f("cover_path", "string", "缩略封面路径"),
            _f("subtitle_path", "string", "关联字幕路径"),
            _f("audio_path", "string", "独立音轨路径"),
            _f("duration_sec", "float", "片段时长(秒)"),
            _f("width", "integer", "宽度"),
            _f("height", "integer", "高度"),
            _f("fps", "float", "帧率"),
            _f("video_codec", "string", "视频编码"),
            _f("audio_codec", "string", "音频编码"),
            _f("size_bytes", "integer", "文件字节大小"),
            _f("license", "string", "版权许可协议"),
            _f("author", "string", "原作者"),
            _f("watermark_removed", "boolean", "无水印校验"),
            _f("tags_json", "json_array", "检索标签数组", is_json=True),
            _f("metadata_json", "json_object", "扩展元数据", is_json=True),
            _f("created_at", "datetime", "入库时间"),
            _f("updated_at", "datetime", "更新时间"),
        ),
        state_machine=EntityStateMachineSpec(
            state_field="category",
            states=("indexed", "tagged", "mounted_in_nle"),
            initial_state="indexed",
            terminal_states=("mounted_in_nle",),
            transitions=(
                _t("indexed", "tagged", "manage_material_library", "批量打标归类空镜"),
                _t("tagged", "mounted_in_nle", "import_to_omnicut_nle", "挂载至 OmniCut V2 覆叠轨"),
            ),
        ),
        relations=(
            _r("BrollClip", "MediaAsset", "N:1", "media_asset_id", "派生自原始音视频素材"),
            _r("BrollClip", "OmniCutTimeline", "N:M", "timeline_json", "装配至五轨时间轴 V2 覆叠轨"),
        ),
        explicit_bound_tools=(
            "manage_material_library",
            "search_broll_footage",
            "download_broll_clip",
            "import_to_omnicut_nle",
        ),
        title_fields=("title",),
        subtitle_fields=("category", "orientation", "source_provider"),
        status_field="category",
        flow_position=(330, 420),
        search_columns=("title", "category", "source_platform", "tags_json", "orientation"),
        aliases=("broll_clip", "broll_library", "broll"),
    ),

    # --------------------------------------------------------------------------
    # Domain 3: campaign_research_domain (3 entities)
    # --------------------------------------------------------------------------
    EntityModel(
        entity_key="TopicDossier",
        display_name="横纵证据档案 (TopicDossier)",
        label_zh="横纵证据档案",
        label_en="Topic Evidence Dossier",
        domain_key="campaign_research_domain",
        table_name="topic_dossiers",
        primary_key="id",
        id_param="dossier_id",
        id_param_aliases=("dossier_id", "id"),
        studio_view="replicator",
        description="聚合多平台热榜、AIHOT 一手论文、外部样文与爆款拆解构建的横纵分析证据账本。",
        fields=(
            _f("id", "integer", "证据档案 ID", required=True, pk=True),
            _f("topic", "string", "核心调研选题", required=True),
            _f("keywords_json", "json_array", "核心关键词列表", is_json=True),
            _f("summary", "string", "调研核心综述"),
            _f("core_angle", "string", "差异化切入视角"),
            _f("hv_json", "json_object", "横向竞品×纵向演进矩阵", is_json=True),
            _f("evidence_items_json", "json_array", "核验论据条目清单", is_json=True),
            _f("trend_refs_json", "json_array", "引用热榜信号列表", is_json=True, fk="HotTrend"),
            _f("article_refs_json", "json_array", "引用外部样文列表", is_json=True, fk="ScrapedArticle"),
            _f("disassembly_refs_json", "json_array", "引用爆款拆解列表", is_json=True, fk="ViralDisassembly"),
            _f("ai_item_ids_json", "json_array", "引用 AIHOT 情报 ID 列表", is_json=True, fk="AihotSignal"),
            _f("status", "string", "档案状态"),
            _f("created_at", "datetime", "创建时间"),
            _f("updated_at", "datetime", "更新时间"),
        ),
        state_machine=EntityStateMachineSpec(
            state_field="status",
            states=("drafting", "ready", "synthesized"),
            initial_state="drafting",
            terminal_states=("ready", "synthesized"),
            transitions=(
                _t("drafting", "ready", "build_evidence_dossier", "汇总多源信号完成证据归档"),
                _t("ready", "synthesized", "write_deep_article", "基于证据档案生成深度专栏长文"),
            ),
        ),
        relations=(
            _r("TopicDossier", "EditorialArticle", "1:N", "dossier_id", "证据驱动深度撰稿"),
            _r("TopicDossier", "VideoProject", "1:N", "dossier_id", "证据驱动视频/播客生产"),
            _r("TopicDossier", "TrinityCampaign", "1:N", "evidence_json", "支撑一源三端战役立项"),
        ),
        explicit_bound_tools=(
            "write_deep_article",
            "produce_dual_host_podcast",
            "rewrite_viral_clone",
            "build_evidence_dossier",
            "run_storm_topic_research",
            "create_trinity_benchmark_campaign",
        ),
        title_fields=("topic",),
        subtitle_fields=("core_angle", "summary"),
        status_field="status",
        flow_position=(620, 80),
        search_columns=("topic", "summary", "core_angle", "keywords_json"),
        aliases=("topic_dossier", "topic_dossiers", "dossier"),
    ),
    EntityModel(
        entity_key="ViralDisassembly",
        display_name="爆款基因拆解单 (ViralDisassembly)",
        label_zh="爆款基因拆解单",
        label_en="Viral Disassembly",
        domain_key="campaign_research_domain",
        table_name="viral_disassemblies",
        primary_key="id",
        id_param="disassembly_id",
        id_param_aliases=("disassembly_id", "id"),
        studio_view="replicator",
        description="对标爆款长文或短视频拆解出的前 3 秒钩子公式、语速 WPM、分镜节奏 DNA 与叙事论证骨架。",
        fields=(
            _f("id", "integer", "拆解单 ID", required=True, pk=True),
            _f("target_type", "string", "拆解对象类型 (article/video)", required=True),
            _f("source_ref_id", "integer", "关联样文或视频素材 ID"),
            _f("source_url", "string", "对标样本链接"),
            _f("title", "string", "对标样本标题"),
            _f("platform", "string", "样本所属平台"),
            _f("hook_formula", "string", "爆款开篇钩子公式"),
            _f("transcript_json", "json_array", "逐句台词文本轨", is_json=True),
            _f("shots_json", "json_array", "分镜切点列表", is_json=True),
            _f("pacing_dna_json", "json_object", "节奏与情绪曲线 DNA", is_json=True),
            _f("skeleton_json", "json_object", "可复用论证结构骨架", is_json=True),
            _f("wpm", "float", "每分钟语速 (WPM)"),
            _f("total_duration_sec", "float", "样本总时长(秒)"),
            _f("notes", "string", "拆解批注"),
            _f("created_at", "datetime", "拆解时间"),
        ),
        state_machine=EntityStateMachineSpec(
            state_field="target_type",
            states=("disassembled", "cloned", "audited"),
            initial_state="disassembled",
            terminal_states=("audited",),
            transitions=(
                _t("disassembled", "cloned", "rewrite_viral_clone", "按骨架执行反同质化新选题二创"),
                _t("cloned", "audited", "audit_content_originality", "5-gram 重合度与广告法原创审计"),
            ),
        ),
        relations=(
            _r("ViralDisassembly", "TopicDossier", "N:M", "disassembly_refs_json", "爆款钩子公式入档"),
            _r("ViralDisassembly", "EditorialArticle", "1:N", "disassembly_id", "骨架复刻二创长文"),
            _r("ViralDisassembly", "VideoProject", "1:N", "disassembly_id", "节奏复刻短视频工程"),
        ),
        explicit_bound_tools=(
            "rewrite_viral_clone",
            "audit_content_originality",
            "disassemble_viral_article",
            "disassemble_viral_video",
            "create_trinity_benchmark_campaign",
        ),
        title_fields=("title", "hook_formula"),
        subtitle_fields=("target_type", "platform", "hook_formula"),
        status_field="target_type",
        flow_position=(620, 290),
        search_columns=("title", "hook_formula", "platform", "target_type", "notes"),
        aliases=("viral_disassembly", "viral_disassemblies", "disassembly"),
    ),
    EntityModel(
        entity_key="TrinityCampaign",
        display_name="一源三端旗舰战役 (TrinityCampaign)",
        label_zh="一源三端旗舰战役",
        label_en="Flagship Trinity Campaign",
        domain_key="campaign_research_domain",
        table_name="trinity_campaigns",
        primary_key="id",
        id_param="campaign_id",
        id_param_aliases=("campaign_id", "source_id", "id"),
        studio_view="trinity",
        description="第一性原理旗舰创作战役：同一份核验数据账本原生衍生微信公众号四章深度长文、抖音 9:16 安全区短视频与 B站 16:9 分章节长视频。",
        fields=(
            _f("id", "integer", "战役 ID", required=True, pk=True),
            _f("title", "string", "战役核心选题", required=True),
            _f("source_trend_title", "string", "对标热点源标题"),
            _f("benchmark_url", "string", "对标竞品 URL"),
            _f("viral_dna_json", "json_object", "爆款基因与同质化红线", is_json=True),
            _f("counter_angle", "string", "差异化破局切角"),
            _f("evidence_json", "json_object", "量化对比账单与四步 SOP", is_json=True),
            _f("wechat_json", "json_object", "微信公众号交付载荷(含 article_id)", is_json=True, fk="EditorialArticle"),
            _f("douyin_json", "json_object", "抖音 9:16 短视频交付载荷(含 video_project_id)", is_json=True, fk="VideoProject"),
            _f("bilibili_json", "json_object", "B站 16:9 长视频交付载荷(含 video_project_id)", is_json=True, fk="VideoProject"),
            _f("quality_audit_json", "json_object", "三端原生质量审计报告", is_json=True),
            _f("status", "string", "战役阶段状态"),
            _f("created_at", "datetime", "立项时间"),
            _f("updated_at", "datetime", "最近更新时间"),
        ),
        state_machine=EntityStateMachineSpec(
            state_field="status",
            states=("planned", "wechat_ready", "douyin_ready", "bilibili_ready", "completed"),
            initial_state="planned",
            terminal_states=("completed",),
            transitions=(
                _t("planned", "wechat_ready", "craft_wechat_masterpiece", "精修公众号双封面深度长文"),
                _t("wechat_ready", "douyin_ready", "craft_douyin_short_video", "合成抖音 9:16 黄金安全区短视频"),
                _t("douyin_ready", "completed", "craft_bilibili_long_video", "合成 B站 16:9 顶栏章节导航长视频"),
                _t("planned", "completed", "run_flagship_trinity_campaign", "一键全跑三端旗舰精品交付"),
            ),
        ),
        relations=(
            _r("TrinityCampaign", "EditorialArticle", "1:N", "wechat_json.article_id", "产出公众号深度专栏稿件"),
            _r("TrinityCampaign", "VideoProject", "1:N", "douyin_json.video_project_id", "产出抖音/B站双制式视频工程"),
            _r("TrinityCampaign", "OmniCutTimeline", "1:N", "source_ref_id", "一键导入五轨时间轴精剪"),
        ),
        explicit_bound_tools=(
            "craft_wechat_masterpiece",
            "craft_douyin_short_video",
            "craft_bilibili_long_video",
            "update_and_theme_wechat_article",
            "import_to_omnicut_nle",
            "create_trinity_benchmark_campaign",
            "run_flagship_trinity_campaign",
        ),
        title_fields=("title",),
        subtitle_fields=("counter_angle", "source_trend_title"),
        status_field="status",
        flow_position=(620, 500),
        search_columns=("title", "source_trend_title", "counter_angle"),
        aliases=("trinity_campaign", "trinity_campaigns", "campaign", "trinity"),
    ),

    # --------------------------------------------------------------------------
    # Domain 4: editorial_visual_domain (2 entities)
    # --------------------------------------------------------------------------
    EntityModel(
        entity_key="EditorialArticle",
        display_name="深度图文专栏稿 (EditorialArticle)",
        label_zh="深度图文专栏稿",
        label_en="Editorial WeChat Article",
        domain_key="editorial_visual_domain",
        table_name="articles",
        primary_key="id",
        id_param="article_id",
        id_param_aliases=("article_id", "id"),
        studio_view="editorial",
        description="公众号深度长文核心资产，包含 Markdown 正文、14 套文颜/doocs 内联 CSS HTML、HKR 评分、小红书套卡与五端改写。",
        fields=(
            _f("id", "integer", "文章 ID", required=True, pk=True),
            _f("title", "string", "文章主标题", required=True),
            _f("subtitle", "string", "副标题/导语"),
            _f("topic", "string", "所属选题"),
            _f("dossier_id", "integer", "关联证据档案 ID", fk="TopicDossier"),
            _f("disassembly_id", "integer", "关联爆款拆解 ID", fk="ViralDisassembly"),
            _f("markdown_content", "string", "Markdown 正文"),
            _f("wechat_html", "string", "100% 内联 CSS 微信 HTML"),
            _f("theme", "string", "当前排版主题 ID"),
            _f("link_footnotes_enabled", "boolean", "外链转文末角标开关"),
            _f("cover_path", "string", "文章头图路径"),
            _f("cards_json", "json_array", "小红书 3:4 图文套卡列表", is_json=True),
            _f("hkr_score_json", "json_object", "HKR 爽感·知识·共鸣评分", is_json=True),
            _f("originality_json", "json_object", "5-gram 原创度审计结果", is_json=True),
            _f("agent_cast_log_json", "json_array", "四角色撰稿协作轨迹", is_json=True),
            _f("rewrites_json", "json_object", "五平台原生文案改写字典", is_json=True),
            _f("word_count", "integer", "正文字数"),
            _f("status", "string", "稿件状态"),
            _f("created_at", "datetime", "创建时间"),
            _f("updated_at", "datetime", "更新时间"),
        ),
        state_machine=EntityStateMachineSpec(
            state_field="status",
            states=("draft", "themed", "evaluated", "ready", "published"),
            initial_state="draft",
            terminal_states=("ready", "published"),
            transitions=(
                _t("draft", "themed", "update_and_theme_wechat_article", "切换 14 套文颜/doocs 公众号排版主题"),
                _t("themed", "evaluated", "evaluate_article_hkr", "执行 HKR 三维质量评分"),
                _t("evaluated", "ready", "slice_xhs_social_cards", "切片渲染小红书 3:4 高清套卡"),
                _t("ready", "published", "dispatch_platform_publish_job", "派发多端发布或归档物料包"),
            ),
        ),
        relations=(
            _r("EditorialArticle", "VideoProject", "1:N", "article_id", "图文衍生短视频与双人播客"),
            _r("EditorialArticle", "CalendarCard", "1:N", "article_id", "挂载至排期日历看板"),
            _r("EditorialArticle", "PublishJob", "1:N", "article_id", "生成五平台合规分发任务"),
        ),
        explicit_bound_tools=(
            "update_and_theme_wechat_article",
            "evaluate_article_hkr",
            "render_wechat_inline_html",
            "adapt_five_platform_copy",
            "slice_xhs_social_cards",
            "audit_content_originality",
            "list_and_inspect_articles",
            "render_comparison_bar_chart",
            "render_capability_radar_chart",
            "render_sop_flowchart",
            "render_golden_quote_poster",
            "compose_short_video",
            "produce_dual_host_podcast",
            "validate_five_platform_compliance",
            "package_omnimedia_publish_bundle",
            "schedule_content_calendar",
            "dispatch_platform_publish_job",
        ),
        title_fields=("title",),
        subtitle_fields=("theme", "topic", "subtitle"),
        status_field="status",
        flow_position=(910, 140),
        search_columns=("title", "subtitle", "topic", "theme", "markdown_content"),
        aliases=("editorial_article", "articles", "article"),
    ),
    EntityModel(
        entity_key="ScrapedArticle",
        display_name="外部去噪样文 (ScrapedArticle)",
        label_zh="外部去噪样文",
        label_en="Scraped Reference Article",
        domain_key="editorial_visual_domain",
        table_name="scraped_articles",
        primary_key="id",
        id_param="scraped_id",
        id_param_aliases=("scraped_id", "scraped_article_id", "id"),
        studio_view="extractor",
        description="从微信公众号、博客或技术站点提取并清洗掉广告噪音的纯净 Markdown 参考样文。",
        fields=(
            _f("id", "integer", "样文 ID", required=True, pk=True),
            _f("url", "string", "原文 URL"),
            _f("title", "string", "原文标题"),
            _f("author", "string", "原作者"),
            _f("source_name", "string", "来源站点/公众号"),
            _f("published_at", "datetime", "原文发布时间"),
            _f("markdown_content", "string", "去噪 Markdown 正文"),
            _f("plain_text", "string", "纯文本内容"),
            _f("images_json", "json_array", "文中配图 URL 列表", is_json=True),
            _f("word_count", "integer", "字数统计"),
            _f("metadata_json", "json_object", "抽取元数据", is_json=True),
            _f("created_at", "datetime", "抽取时间"),
        ),
        state_machine=EntityStateMachineSpec(
            state_field="source_name",
            states=("extracted", "disassembled", "cited"),
            initial_state="extracted",
            terminal_states=("disassembled", "cited"),
            transitions=(
                _t("extracted", "disassembled", "disassemble_viral_article", "拆解样文钩子公式与叙事骨架"),
                _t("extracted", "cited", "build_evidence_dossier", "作为参考样文引证入档"),
            ),
        ),
        relations=(
            _r("ScrapedArticle", "ViralDisassembly", "1:N", "source_ref_id", "拆解爆款长文结构"),
            _r("ScrapedArticle", "TopicDossier", "N:M", "article_refs_json", "引证至横纵证据档案"),
        ),
        explicit_bound_tools=(
            "disassemble_viral_article",
            "build_evidence_dossier",
            "extract_clean_webpage",
            "write_deep_article",
        ),
        title_fields=("title", "url"),
        subtitle_fields=("source_name", "author"),
        status_field="source_name",
        flow_position=(910, 460),
        search_columns=("title", "source_name", "author", "url", "plain_text"),
        aliases=("scraped_article", "scraped_articles", "scraped"),
    ),

    # --------------------------------------------------------------------------
    # Domain 5: nle_av_domain (2 entities)
    # --------------------------------------------------------------------------
    EntityModel(
        entity_key="VideoProject",
        display_name="音视频合成工程 (VideoProject)",
        label_zh="音视频合成工程",
        label_en="Video Synthesis Project",
        domain_key="nle_av_domain",
        table_name="video_projects",
        primary_key="id",
        id_param="video_id",
        id_param_aliases=("video_id", "video_project_id", "project_id", "source_id", "id"),
        studio_view="video",
        description="9:16 抖音短视频或 16:9 B站分章节长视频工程，含神经配音、SRT/VTT 字幕、闪避 BGM、封面与成品 MP4。",
        fields=(
            _f("id", "integer", "视频工程 ID", required=True, pk=True),
            _f("title", "string", "视频工程标题", required=True),
            _f("topic", "string", "关联选题"),
            _f("article_id", "integer", "关联专栏文章 ID", fk="EditorialArticle"),
            _f("dossier_id", "integer", "关联证据档案 ID", fk="TopicDossier"),
            _f("disassembly_id", "integer", "关联爆款拆解 ID", fk="ViralDisassembly"),
            _f("aspect_ratio", "string", "画幅比例 (9:16/16:9/3:4)"),
            _f("target_platform", "string", "目标平台 (douyin/bilibili/wechat_channels)"),
            _f("voice_id", "string", "TTS 主播音色 ID"),
            _f("subtitle_style", "string", "花字字幕样式"),
            _f("bgm_style", "string", "背景音乐风格"),
            _f("ken_burns", "boolean", "动态推拉运镜开关"),
            _f("show_chapters", "boolean", "顶部章节导航开关"),
            _f("scenes_json", "json_array", "分镜脚本与画面序列", is_json=True),
            _f("chapters_json", "json_array", "分段时间戳章节列表", is_json=True),
            _f("tags_json", "json_array", "推荐话题标签", is_json=True),
            _f("short_title", "string", "短标题"),
            _f("description", "string", "发布简介与章节导航"),
            _f("output_video_path", "string", "成品 MP4 路径"),
            _f("voiceover_path", "string", "配音音轨路径"),
            _f("srt_path", "string", "SRT 字幕路径"),
            _f("vtt_path", "string", "VTT 字幕路径"),
            _f("cover_path", "string", "视频封面路径"),
            _f("duration_sec", "float", "成片时长(秒)"),
            _f("originality_json", "json_object", "视频原创度核验", is_json=True),
            _f("status", "string", "工程状态"),
            _f("created_at", "datetime", "创建时间"),
            _f("updated_at", "datetime", "更新时间"),
        ),
        state_machine=EntityStateMachineSpec(
            state_field="status",
            states=("draft", "rendering", "ready", "pip_enhanced", "exported"),
            initial_state="draft",
            terminal_states=("ready", "pip_enhanced", "exported"),
            transitions=(
                _t("draft", "ready", "compose_short_video", "合成配音+花字+BGM 多轨成片"),
                _t("ready", "pip_enhanced", "overlay_digital_human_pip", "叠加口播数字人主播画中画"),
                _t("ready", "exported", "export_jianying_pro_draft", "导出剪映专业版四轨微秒草稿 (.zip)"),
            ),
        ),
        relations=(
            _r("VideoProject", "OmniCutTimeline", "1:N", "source_ref_id", "升维导入五轨关键帧时间轴"),
            _r("VideoProject", "CalendarCard", "1:N", "video_project_id", "视频挂载至排期日历"),
            _r("VideoProject", "PublishJob", "1:N", "video_id", "视频派发五端矩阵发布"),
        ),
        explicit_bound_tools=(
            "generate_multi_ratio_covers",
            "overlay_digital_human_pip",
            "export_jianying_pro_draft",
            "import_to_omnicut_nle",
            "compose_short_video",
            "validate_five_platform_compliance",
            "package_omnimedia_publish_bundle",
            "schedule_content_calendar",
            "dispatch_platform_publish_job",
        ),
        title_fields=("title",),
        subtitle_fields=("target_platform", "aspect_ratio", "topic"),
        status_field="status",
        flow_position=(1200, 140),
        search_columns=("title", "topic", "target_platform", "aspect_ratio", "description"),
        aliases=("video_project", "video_projects", "video"),
    ),
    EntityModel(
        entity_key="OmniCutTimeline",
        display_name="五轨关键帧时间轴 (OmniCutTimeline)",
        label_zh="五轨关键帧时间轴",
        label_en="OmniCut 5-Track NLE Timeline",
        domain_key="nle_av_domain",
        table_name="omnicut_projects",
        primary_key="id",
        id_param="project_id",
        id_param_aliases=("project_id", "id"),
        studio_view="omnicut",
        description="专业五轨非线性剪辑时间轴工程 (V1/V2/FX/T1/A1-A2)，支持贝塞尔关键帧、PySceneDetect 切镜、MLT/FFmpeg 渲染与达芬奇/剪映双向互导。",
        fields=(
            _f("id", "integer", "时间轴工程 ID", required=True, pk=True),
            _f("title", "string", "时间轴工程标题", required=True),
            _f("source_type", "string", "导入来源类型 (trinity_douyin/trinity_bilibili/video_project)"),
            _f("source_ref_id", "string", "来源战役或视频工程 ID"),
            _f("aspect_ratio", "string", "画幅比例 (9:16/16:9/3:4)"),
            _f("duration_sec", "float", "时间轴总时长(秒)"),
            _f("version_no", "integer", "时间轴修订版本号"),
            _f("timeline_json", "json_object", "五轨完整片段、关键帧与调色 JSON", is_json=True),
            _f("render_output_path", "string", "母带渲染输出 MP4 路径"),
            _f("jianying_zip_path", "string", "剪映专业版互导包路径"),
            _f("thumbnail_path", "string", "工程缩略图路径"),
            _f("status", "string", "工程状态"),
            _f("created_at", "datetime", "创建时间"),
            _f("updated_at", "datetime", "最近修订时间"),
        ),
        state_machine=EntityStateMachineSpec(
            state_field="status",
            states=("ready", "scene_cut", "ai_graded", "rendered", "interchange_exported"),
            initial_state="ready",
            terminal_states=("rendered", "interchange_exported"),
            transitions=(
                _t("ready", "scene_cut", "auto_cut_omnicut_scenedetect", "PySceneDetect 智能视觉边界切镜"),
                _t("ready", "ai_graded", "ai_edit_omnicut_timeline", "注入贝塞尔关键帧、转场与电影青橙调色"),
                _t("ai_graded", "rendered", "render_omnicut_nle_master", "MLT C++ / FFmpeg 内核渲染母带 MP4"),
                _t("ready", "interchange_exported", "export_omnicut_interchange_format", "导出达芬奇 .fcpxml / .otio / .mlt"),
            ),
        ),
        relations=(
            _r("OmniCutTimeline", "PublishJob", "1:N", "title", "母带成片进入多端发布流水"),
        ),
        explicit_bound_tools=(
            "inspect_omnicut_timeline",
            "ai_edit_omnicut_timeline",
            "auto_cut_omnicut_scenedetect",
            "export_omnicut_interchange_format",
            "render_omnicut_nle_master",
            "import_to_omnicut_nle",
            "import_jianying_draft_to_omnicut",
        ),
        title_fields=("title",),
        subtitle_fields=("source_type", "aspect_ratio"),
        status_field="status",
        flow_position=(1200, 440),
        search_columns=("title", "source_type", "aspect_ratio", "status"),
        aliases=("omnicut_timeline", "omnicut_project", "omnicut_projects", "timeline", "nle_project", "omnicut"),
    ),

    # --------------------------------------------------------------------------
    # Domain 6: distribution_ecosystem_domain (3 entities)
    # --------------------------------------------------------------------------
    EntityModel(
        entity_key="CalendarCard",
        display_name="排期日历看板卡 (CalendarCard)",
        label_zh="排期日历看板卡",
        label_en="Content Calendar Card",
        domain_key="distribution_ecosystem_domain",
        table_name="content_calendar",
        primary_key="id",
        id_param="entry_id",
        id_param_aliases=("entry_id", "item_id", "id"),
        studio_view="calendar",
        description="五栏内容排期看板（待办/创作中/待审校/定时待发/已发布）条目，关联图文、视频与四原型 A/B 候选标题。",
        fields=(
            _f("id", "integer", "排期卡片 ID", required=True, pk=True),
            _f("title", "string", "排期标题", required=True),
            _f("stage", "string", "看板阶段 (backlog/drafting/review/scheduled/published)", required=True),
            _f("target_platforms_json", "json_array", "目标分发平台列表", is_json=True),
            _f("scheduled_for", "datetime", "计划发布时间"),
            _f("article_id", "integer", "绑定专栏文章 ID", fk="EditorialArticle"),
            _f("video_project_id", "integer", "绑定视频工程 ID", fk="VideoProject"),
            _f("autopilot_run_id", "integer", "来源 Autopilot 运行 ID"),
            _f("priority", "string", "优先级 (low/normal/high/urgent)"),
            _f("notes", "string", "排期备注"),
            _f("ab_titles_json", "json_array", "A/B 标题实验组与 CTR 评分", is_json=True),
            _f("created_at", "datetime", "创建时间", required=True),
            _f("updated_at", "datetime", "更新时间", required=True),
        ),
        state_machine=EntityStateMachineSpec(
            state_field="stage",
            states=("backlog", "drafting", "review", "scheduled", "published"),
            initial_state="backlog",
            terminal_states=("published",),
            transitions=(
                _t("backlog", "drafting", "move_calendar_card_stage", "推进至创作中"),
                _t("drafting", "review", "move_calendar_card_stage", "推进至合规待审校"),
                _t("review", "scheduled", "move_calendar_card_stage", "锁定定时待发窗口"),
                _t("scheduled", "published", "dispatch_platform_publish_job", "执行多平台矩阵发布"),
            ),
        ),
        relations=(
            _r("CalendarCard", "PublishJob", "1:N", "article_id", "排期到期派发平台发布任务"),
        ),
        explicit_bound_tools=(
            "move_calendar_card_stage",
            "generate_ab_ctr_titles",
            "dispatch_platform_publish_job",
            "schedule_content_calendar",
            "manage_cron_automation_rule",
        ),
        title_fields=("title",),
        subtitle_fields=("stage", "priority", "scheduled_for"),
        status_field="stage",
        flow_position=(1490, 80),
        search_columns=("title", "stage", "priority", "notes", "target_platforms_json"),
        aliases=("calendar_card", "content_calendar", "calendar", "calendar_entry"),
    ),
    EntityModel(
        entity_key="PublishJob",
        display_name="矩阵分发任务单 (PublishJob)",
        label_zh="矩阵分发任务单",
        label_en="Platform Publish Job",
        domain_key="distribution_ecosystem_domain",
        table_name="publish_jobs",
        primary_key="id",
        id_param="job_id",
        id_param_aliases=("job_id", "id"),
        studio_view="publisher",
        description="面向微信公众号、小红书、抖音、B站、微信视频号五端的广告法合规审校记录、离线物料包与发布回执。",
        fields=(
            _f("id", "integer", "发布任务 ID", required=True, pk=True),
            _f("batch_id", "string", "矩阵批次号"),
            _f("platform", "string", "目标发布平台", required=True),
            _f("article_id", "integer", "关联专栏文章 ID", fk="EditorialArticle"),
            _f("video_id", "integer", "关联视频工程 ID", fk="VideoProject"),
            _f("mode", "string", "分发模式 (package/dry_run/live)"),
            _f("title", "string", "平台适配标题"),
            _f("short_title", "string", "平台短标题"),
            _f("payload_json", "json_object", "平台投递载荷", is_json=True),
            _f("compliance_report_json", "json_object", "《广告法》与字数合规报告", is_json=True),
            _f("passed", "boolean", "合规校验是否通过"),
            _f("bundle_path", "string", "五端离线发布包路径"),
            _f("bundle_url", "string", "离线发布包下载 URL"),
            _f("remote_url", "string", "远端草稿箱/发布回执链接"),
            _f("screenshot_path", "string", "投递截图路径"),
            _f("status", "string", "发布任务状态"),
            _f("error_message", "string", "异常诊断信息"),
            _f("created_at", "datetime", "创建时间"),
            _f("updated_at", "datetime", "更新时间"),
        ),
        state_machine=EntityStateMachineSpec(
            state_field="status",
            states=("pending", "needs_review", "packaged", "published", "failed"),
            initial_state="pending",
            terminal_states=("packaged", "published", "failed"),
            transitions=(
                _t("pending", "needs_review", "validate_five_platform_compliance", "《广告法》极限词与字数审校"),
                _t("needs_review", "packaged", "package_omnimedia_publish_bundle", "自动净化并打包五端离线 .zip"),
                _t("packaged", "published", "dispatch_platform_publish_job", "派发平台草稿箱/正式发布"),
            ),
        ),
        relations=(
            _r("PublishJob", "EcosystemConnector", "N:1", "platform", "经由 Postiz/social-auto-upload 引擎投递"),
        ),
        explicit_bound_tools=(
            "validate_five_platform_compliance",
            "package_omnimedia_publish_bundle",
            "dispatch_platform_publish_job",
            "generate_ab_ctr_titles",
        ),
        title_fields=("title", "short_title", "batch_id"),
        subtitle_fields=("platform", "mode", "batch_id"),
        status_field="status",
        flow_position=(1490, 300),
        search_columns=("title", "platform", "batch_id", "status", "mode"),
        aliases=("publish_job", "publish_jobs", "job"),
    ),
    EntityModel(
        entity_key="EcosystemConnector",
        display_name="开源巨无霸连接器 (EcosystemConnector)",
        label_zh="开源巨无霸连接器",
        label_en="Giant OSS Ecosystem Connector",
        domain_key="distribution_ecosystem_domain",
        table_name="ecosystem_connectors",
        primary_key="connector_id",
        id_param="connector_id",
        id_param_aliases=("connector_id", "id"),
        studio_view="connectors",
        description="16 大旗舰开源基础设施连接器（Dify / n8n / MCP / Ollama / ComfyUI / CosyVoice / MuseTalk / yt-dlp / STORM / Postiz 等），支持 Auto-Hybrid 混合降级路由。",
        fields=(
            _f("connector_id", "string", "连接器唯一标识", required=True, pk=True),
            _f("endpoint_url", "string", "远程/本地服务端点 URL"),
            _f("api_key_masked", "string", "脱敏认证密钥摘要"),
            _f("routing_mode", "string", "路由策略 (auto_hybrid/embedded_native/remote_endpoint)", required=True),
            _f("enabled", "boolean", "是否启用", required=True),
            _f("last_probe_status", "string", "最近探活状态"),
            _f("last_probe_ms", "float", "最近探活延迟(ms)"),
            _f("last_probe_detail", "string", "最近探活诊断详情"),
            _f("last_invoked_at", "datetime", "最近调用时间"),
            _f("total_calls", "integer", "累计调用次数", required=True),
            _f("extra_json", "json_object", "最近调用路由遥测", is_json=True),
            _f("created_at", "datetime", "注册时间", required=True),
            _f("updated_at", "datetime", "更新时间", required=True),
        ),
        state_machine=EntityStateMachineSpec(
            state_field="last_probe_status",
            states=("native_ready", "online", "native_fallback", "offline", "disabled"),
            initial_state="native_ready",
            terminal_states=("disabled",),
            transitions=(
                _t("native_ready", "online", "configure_and_probe_connector", "探活远程自托管服务端点"),
                _t("online", "native_fallback", "invoke_ecosystem_connector", "远程不可达时零中断自动回退内置引擎"),
            ),
        ),
        relations=(
            _r("EcosystemConnector", "MediaAsset", "1:N", "connector_id", "yt-dlp/MediaCrawler 驱动多源素材采集"),
            _r("EcosystemConnector", "TopicDossier", "1:N", "connector_id", "STORM/Ollama 驱动深度取证推理"),
            _r("EcosystemConnector", "PublishJob", "1:N", "connector_id", "Postiz/Dify/n8n 驱动矩阵编排分发"),
        ),
        explicit_bound_tools=(
            "invoke_ecosystem_connector",
            "configure_and_probe_connector",
            "list_ecosystem_connectors",
            "export_ecosystem_blueprints",
        ),
        title_fields=("name", "connector_id"),
        subtitle_fields=("routing_mode", "last_probe_status", "endpoint_url"),
        status_field="last_probe_status",
        flow_position=(1490, 520),
        search_columns=("connector_id", "endpoint_url", "routing_mode", "last_probe_status"),
        aliases=("ecosystem_connector", "ecosystem_connectors", "connector", "connectors"),
    ),
)

DOMAIN_BY_KEY: dict[str, BusinessDomainSpec] = {d.domain_key: d for d in BUSINESS_DOMAINS}
ENTITY_BY_KEY: dict[str, EntityModel] = {e.entity_key: e for e in ENTITY_MODELS}


def _to_snake(name: str) -> str:
    s1 = re.sub(r"(.)([A-Z][a-z]+)", r"\1_\2", name)
    return re.sub(r"([a-z0-9])([A-Z])", r"\1_\2", s1).lower()


_ENTITY_ALIAS_INDEX: dict[str, EntityModel] = {}
for _ent in ENTITY_MODELS:
    _ENTITY_ALIAS_INDEX[_ent.entity_key] = _ent
    _ENTITY_ALIAS_INDEX[_ent.entity_key.lower()] = _ent
    _ENTITY_ALIAS_INDEX[_to_snake(_ent.entity_key)] = _ent
    _ENTITY_ALIAS_INDEX[_ent.table_name.lower()] = _ent
    for _al in _ent.aliases:
        _ENTITY_ALIAS_INDEX[_al.lower()] = _ent


def resolve_entity_model(entity_key_or_alias: str) -> EntityModel | None:
    """Resolve an EntityModel by canonical PascalCase key, case-insensitive name, snake_case, or SQLite table name."""
    raw = str(entity_key_or_alias or "").strip().lstrip("@")
    if not raw:
        return None
    if raw in ENTITY_BY_KEY:
        return ENTITY_BY_KEY[raw]
    lowered = raw.lower()
    if lowered in _ENTITY_ALIAS_INDEX:
        return _ENTITY_ALIAS_INDEX[lowered]
    normalized = re.sub(r"[\-\s]+", "_", lowered)
    return _ENTITY_ALIAS_INDEX.get(normalized)


def get_registered_tools_index() -> dict[str, dict[str, Any]]:
    """Defensively read registered atomic tools from `packages.agent_runtime.facade`."""
    try:
        from packages.agent_runtime.facade import list_registered_tools

        tools = list_registered_tools(include_schema=True)
        return {str(t["name"]): t for t in tools if isinstance(t, dict) and t.get("name")}
    except Exception:
        return {}


_ONTOLOGY_META_TOOLS = {
    "list_business_domains_and_entities",
    "query_entity_instances",
    "act_on_entity_instance",
}


def resolve_entity_bound_tools(
    entity: EntityModel,
    tools_index: dict[str, dict[str, Any]] | None = None,
) -> tuple[list[str], list[dict[str, Any]]]:
    """Combine explicit entity-bound tools with dynamic schema/view matching against live tool registry."""
    idx = tools_index if tools_index is not None else get_registered_tools_index()
    ordered_names: list[str] = []

    for explicit_name in entity.explicit_bound_tools:
        if explicit_name not in ordered_names and (not idx or explicit_name in idx):
            ordered_names.append(explicit_name)

    if idx:
        specific_id_params = {
            p for p in (entity.id_param, *entity.id_param_aliases)
            if p not in ("id", "item_id", "source_id")
        }
        for t_name, t_meta in idx.items():
            if t_name in ordered_names or t_name in _ONTOLOGY_META_TOOLS:
                continue
            schema = t_meta.get("parameters_schema") or t_meta.get("input_schema") or {}
            props = schema.get("properties") if isinstance(schema, dict) else {}
            prop_keys = set(props.keys()) if isinstance(props, dict) else set()
            t_view = str(t_meta.get("traditional_view") or "").strip()

            if specific_id_params and (prop_keys & specific_id_params):
                ordered_names.append(t_name)
            elif t_view and t_view == entity.studio_view and entity.studio_view not in ("extractor",):
                ordered_names.append(t_name)

    if not ordered_names:
        ordered_names = list(entity.explicit_bound_tools)

    hydrated_specs: list[dict[str, Any]] = []
    for t_name in ordered_names:
        t_meta = idx.get(t_name)
        if t_meta:
            schema = t_meta.get("parameters_schema") or {}
            props = schema.get("properties") if isinstance(schema, dict) else {}
            hydrated_specs.append(
                {
                    "name": t_name,
                    "display_name": str(t_meta.get("display_name") or t_name),
                    "category": str(t_meta.get("category") or ""),
                    "traditional_view": str(t_meta.get("traditional_view") or entity.studio_view),
                    "traditional_api": str(t_meta.get("traditional_api") or ""),
                    "description": str(t_meta.get("description") or ""),
                    "accepted_params": list(props.keys()) if isinstance(props, dict) else [],
                }
            )
        else:
            hydrated_specs.append(
                {
                    "name": t_name,
                    "display_name": t_name,
                    "category": "",
                    "traditional_view": entity.studio_view,
                    "traditional_api": "",
                    "description": "",
                    "accepted_params": [],
                }
            )
    return ordered_names, hydrated_specs


def collect_all_entity_relations() -> list[EntityRelationSpec]:
    """Return deduplicated canonical ER edges across all 16 EntityModels."""
    seen: set[tuple[str, str, str]] = set()
    relations: list[EntityRelationSpec] = []
    for ent in ENTITY_MODELS:
        for rel in ent.relations:
            pair_key = tuple(sorted((rel.source_entity, rel.target_entity))) + (rel.via_field,)
            if pair_key in seen:
                continue
            seen.add(pair_key)
            relations.append(rel)
    return relations


def get_symmetric_relations_for_entity(entity_key: str) -> list[dict[str, Any]]:
    """Return both outgoing and incoming ER relations for a specific EntityModel."""
    ent = ENTITY_BY_KEY.get(entity_key)
    if ent is None:
        return []
    items: list[dict[str, Any]] = [r.to_dict() for r in ent.relations]
    existing_pairs = {(r.source_entity, r.target_entity, r.via_field) for r in ent.relations}
    inverse_type = {"1:N": "N:1", "N:1": "1:N", "N:M": "N:M", "1:1": "1:1"}

    for other in ENTITY_MODELS:
        if other.entity_key == entity_key:
            continue
        for rel in other.relations:
            if rel.target_entity == entity_key:
                inv_key = (entity_key, rel.source_entity, rel.via_field)
                if inv_key not in existing_pairs and (rel.source_entity, entity_key, rel.via_field) not in existing_pairs:
                    items.append(
                        {
                            "source_entity": entity_key,
                            "target_entity": rel.source_entity,
                            "relation_type": inverse_type.get(rel.relation_type, "N:1"),
                            "via_field": rel.via_field,
                            "label": f"上游关联 · {rel.label}",
                        }
                    )
                    existing_pairs.add(inv_key)
    return items


def build_er_flow_graph(
    instance_counts: dict[str, int] | None = None,
    tools_index: dict[str, dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Build `@xyflow/react` compatible ER nodes & edges covering all 6 domains and 16 entities."""
    counts = instance_counts or {}
    idx = tools_index if tools_index is not None else get_registered_tools_index()

    nodes: list[dict[str, Any]] = []
    for ent in ENTITY_MODELS:
        dom = DOMAIN_BY_KEY[ent.domain_key]
        cnt = int(counts.get(ent.entity_key, 0))
        bound_names, _ = resolve_entity_bound_tools(ent, idx)
        nodes.append(
            {
                "id": ent.entity_key,
                "type": "default",
                "position": {"x": ent.flow_position[0], "y": ent.flow_position[1]},
                "data": {
                    "label": f"{ent.label_zh} ({ent.entity_key}) · {cnt}",
                    "entity_key": ent.entity_key,
                    "display_name": ent.display_name,
                    "label_zh": ent.label_zh,
                    "label_en": ent.label_en,
                    "domain_key": ent.domain_key,
                    "domain_label": dom.label_zh,
                    "accent_color": dom.accent_color,
                    "table_name": ent.table_name,
                    "primary_key": ent.primary_key,
                    "studio_view": ent.studio_view,
                    "instance_count": cnt,
                    "field_count": len(ent.fields),
                    "bound_tool_count": len(bound_names),
                    "bound_tools": bound_names[:6],
                },
            }
        )

    edges: list[dict[str, Any]] = []
    for edge_i, rel in enumerate(collect_all_entity_relations(), start=1):
        edges.append(
            {
                "id": f"er-edge-{edge_i}-{rel.source_entity}-{rel.target_entity}",
                "source": rel.source_entity,
                "target": rel.target_entity,
                "label": f"{rel.relation_type} · {rel.label}",
                "relation_type": rel.relation_type,
                "via_field": rel.via_field,
                "animated": rel.source_entity in ("TrinityCampaign", "TopicDossier", "EditorialArticle"),
                "data": rel.to_dict(),
            }
        )

    return {
        "nodes": nodes,
        "edges": edges,
        "node_count": len(nodes),
        "edge_count": len(edges),
    }
