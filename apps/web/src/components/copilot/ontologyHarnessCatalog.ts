import { api, asList } from '@/lib/api';
import { stripEmojis } from '@/lib/runtime';
import { useStudioStore } from '@/store/useStudioStore';
import type {
  OntologyDomainSpec,
  OntologyEntityInstance,
  OntologyEntitySpec,
  OntologyRelationSpec,
  StudioKey,
} from '@/types/models';
import { resolveStudioKey } from './copilotCatalog';

/* ============================================================================
 * 1. Universal Agent Harness Catalog (Claude SDK / DeepSeek dsh / OpenAI+MCP / Local)
 * ============================================================================ */

export interface HarnessDriverOption {
  id: string;
  shortLabel: string;
  name: string;
  vendor: string;
  paradigm: string;
  description: string;
  capabilities: string[];
  wireFormat: string;
}

export const HARNESS_DRIVER_OPTIONS: HarnessDriverOption[] = [
  {
    id: 'auto',
    shortLabel: '智能路由 (Auto)',
    name: 'Auto-Hybrid Harness Router',
    vendor: 'OmniMedia Universal Router',
    paradigm: '自动探测可用密钥与 CLI，失败零中断平滑回退本地确定性引擎',
    description:
      '按优先级探测 Claude Agent SDK -> DeepSeek Harness (dsh) -> OpenAI/Ollama + MCP -> Local Deterministic Engine。',
    capabilities: ['自动健康探测', '零中断降级', '@Entity:ID 注入', 'PreToolUse 门禁'],
    wireFormat: 'Auto-Negotiated Wire Protocol',
  },
  {
    id: 'claude_agent_sdk',
    shortLabel: 'Claude Agent SDK',
    name: 'Anthropic Claude Agent SDK',
    vendor: 'Anthropic (claude-agent-sdk)',
    paradigm: 'In-Process SDK MCP Server (create_sdk_mcp_server + ClaudeAgentOptions)',
    description:
      '通过进程内 MCP Server 将全站原子工具映射为 mcp__omnimedia__*，原生支持 PreToolUse 权限钩子与多轮思考推理。',
    capabilities: ['In-Process MCP', 'ClaudeAgentOptions', 'PreToolUse Hook', 'Extended Thinking'],
    wireFormat: 'mcp__omnimedia__<tool_name>',
  },
  {
    id: 'deepseek_harness',
    shortLabel: 'DeepSeek Harness (dsh)',
    name: 'DeepSeek Harness (Cordis dsh + Thinking Loop)',
    vendor: 'DeepSeek (deepseek-harness / Cordis)',
    paradigm: 'Everything-is-a-Plugin (cordis.patch.yml) + DeepSeek R1/V4 reasoning_content 工具循环',
    description:
      '兼容 dsh --profile sdk Cordis 插件体系与 DeepSeek Thinking-Mode HTTP 工具调用闭环，完整采集 reasoning_content 思考链。',
    capabilities: ['cordis.patch.yml', 'reasoning_content 思考链', 'JSON 参数自修复', '并行 tool_calls'],
    wireFormat: '@deepseek-ai/dsh-mcp-client + strict:true',
  },
  {
    id: 'universal_openai_mcp',
    shortLabel: 'OpenAI / Ollama + MCP',
    name: 'Universal OpenAI-Compatible + MCP Runtime',
    vendor: 'OpenAI / Qwen / GLM / Kimi / Ollama',
    paradigm: '跨厂商标准 Chat Completions Function-Calling + MCP JSON-RPC 2.0 桥接',
    description:
      '无供应商锁定，统一驱动 OpenAI、通义千问、GLM、Kimi、Gemini 兼容端点及本地 Ollama (127.0.0.1:11434) 多步并行工具调用。',
    capabilities: ['多云与本地 Ollama', '并行 Function Calling', 'Schema 类型自愈', 'MCP 2024-11-05'],
    wireFormat: 'OpenAI Tools Schema + MCP JSON-RPC 2.0',
  },
  {
    id: 'local_deterministic',
    shortLabel: '本地确定性引擎',
    name: 'Local Deterministic Ontology Planner',
    vendor: 'OmniMedia Embedded Engine',
    paradigm: '零外部密钥离线确定性意图规划 + SQLite 本体实例实时注入',
    description:
      '无需任何云端 API Key，离线解析自然语言、斜杠命令与 @Entity:ID 本体实例，确定性调度 67 项原子工具与 1+6 总控编排。',
    capabilities: ['100% 离线可用', '本体实例自动绑定', 'ReAct + 1+6 编排', '毫秒级响应'],
    wireFormat: 'Direct Python Facade Execution',
  },
];

export const HARNESS_DRIVER_LABELS: Record<string, string> = HARNESS_DRIVER_OPTIONS.reduce(
  (acc, item) => {
    acc[item.id] = item.shortLabel;
    return acc;
  },
  {} as Record<string, string>,
);

export const HARNESS_PERMISSION_OPTIONS: Array<{
  id: string;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: 'auto_approve',
    label: '全自动执行 (auto_approve)',
    shortLabel: '自动执行',
    description: '允许直接执行查询与创作写库工具，实时回写左侧工作台。',
  },
  {
    id: 'workspace_write',
    label: '工作区读写 (workspace_write)',
    shortLabel: '工作区读写',
    description: '允许读写内容草稿、时间轴与排期，拦截高危系统变更。',
  },
  {
    id: 'read_only',
    label: '只读安全沙箱 (read_only)',
    shortLabel: '只读沙箱',
    description: 'PreToolUse 钩子自动拦截全部写库与发布动作，仅允许检索与规划。',
  },
];

export const HARNESS_SLASH_COMMANDS: Array<{
  cmd: string;
  template: string;
  label: string;
  description: string;
}> = [
  {
    cmd: '/plan',
    template: '/plan ',
    label: '/plan 规划',
    description: '先拆解分步执行计划与依赖工具链，再按步骤推进',
  },
  {
    cmd: '/goal',
    template: '/goal ',
    label: '/goal 战役',
    description: '启动跨工坊多智能体端到端全矩阵交付战役',
  },
  {
    cmd: '/compact',
    template: '/compact 提炼压缩当前会话核心上下文与已交付资产状态',
    label: '/compact 压缩',
    description: '压缩长对话历史并保留关键实体引用与资产锚点',
  },
];

export const FALLBACK_CORDIS_PATCH_YAML = `# OmniMedia Studio — DeepSeek Harness (dsh / Cordis) Everything-is-a-Plugin Patch
# Usage: dsh --profile sdk --config cordis.patch.yml
plugins:
  "@deepseek-ai/dsh-mcp-client":
    servers:
      omnimedia:
        transport: http
        endpoint: "http://127.0.0.1:8000/api/harness/mcp"
        protocol_version: "2024-11-05"
        tool_prefix: "mcp__omnimedia__"
        expose_ontology_resources: true
  "@deepseek-ai/dsh-thinking-loop":
    capture_reasoning_content: true
    strict_tool_schema: true
    auto_repair_json_args: true
    max_turns: 8
`;

export const FALLBACK_CLAUDE_SDK_SNIPPET = `from claude_agent_sdk import ClaudeAgentOptions, query
from packages.agent_harness.tool_bridge import build_claude_sdk_mcp_server

omnimedia_mcp = build_claude_sdk_mcp_server(name="omnimedia", version="4.2.0")

options = ClaudeAgentOptions(
    mcp_servers={"omnimedia": omnimedia_mcp},
    allowed_tools=["mcp__omnimedia__*"],
    permission_mode="acceptEdits",
    max_turns=8,
)

async for message in query(prompt="把 @EditorialArticle:1 切换为文颜·青金石主题", options=options):
    print(message)
`;

/* ============================================================================
 * 2. Six Business Domains & 16 Core Entity Models Canonical Ontology
 * ============================================================================ */

export const CANONICAL_ONTOLOGY_DOMAINS: OntologyDomainSpec[] = [
  {
    domain_key: 'intelligence_domain',
    name: '情报与热点信号域',
    description: '监控 16 平台实时热榜、AIHOT 双维评分信号、热点聚类与创作者 RSS 订阅源。',
    entity_keys: ['HotTrend', 'AihotSignal', 'SignalCluster', 'CreatorSubscription'],
  },
  {
    domain_key: 'asset_domain',
    name: '多模态素材与片库域',
    description: '管理跨平台无水印采集音视频素材、去水印精修资产与标准化免版权 B-Roll 镜头库。',
    entity_keys: ['MediaAsset', 'BrollClip'],
  },
  {
    domain_key: 'campaign_research_domain',
    name: '选题调研与全案创作域',
    description: '承载 STORM 证据选题档案、对标爆款结构拆解单与跨平台全案创作任务。',
    entity_keys: ['TopicDossier', 'ViralDisassembly', 'TrinityCampaign'],
  },
  {
    domain_key: 'editorial_visual_domain',
    name: '深度图文与公众号排版域',
    description: '管理深度主稿、14 套文颜/doocs 内联排版、量化图表、小红书套卡与网页抽取正文。',
    entity_keys: ['EditorialArticle', 'ScrapedArticle'],
  },
  {
    domain_key: 'nle_av_domain',
    name: '音视频合成与非线性剪辑域',
    description: '承载多轨短视频工程、双人对话播客与 OmniCut 五轨 AE 关键帧非线性剪辑时间轴。',
    entity_keys: ['VideoProject', 'OmniCutTimeline'],
  },
  {
    domain_key: 'distribution_ecosystem_domain',
    name: '矩阵排期、分发与外部引擎域',
    description: '管理五阶段内容日历看板、五平台合规发布任务单与 16 个旗舰开源引擎连接器。',
    entity_keys: ['CalendarCard', 'PublishJob', 'EcosystemConnector'],
  },
];

export const CANONICAL_ONTOLOGY_RELATIONS: OntologyRelationSpec[] = [
  {
    source_entity: 'HotTrend',
    target_entity: 'TopicDossier',
    relation_type: '1:N',
    via_field: 'trend_ids',
    label: '沉淀档案',
  },
  {
    source_entity: 'AihotSignal',
    target_entity: 'SignalCluster',
    relation_type: 'N:1',
    via_field: 'cluster_id',
    label: '聚合主题',
  },
  {
    source_entity: 'AihotSignal',
    target_entity: 'TrinityCampaign',
    relation_type: '1:N',
    via_field: 'aihot_item_id',
    label: '热点立项',
  },
  {
    source_entity: 'CreatorSubscription',
    target_entity: 'ScrapedArticle',
    relation_type: '1:N',
    via_field: 'source_url',
    label: '同步抽取',
  },
  {
    source_entity: 'ScrapedArticle',
    target_entity: 'ViralDisassembly',
    relation_type: '1:N',
    via_field: 'source_url',
    label: '爆款复制',
  },
  {
    source_entity: 'ViralDisassembly',
    target_entity: 'TopicDossier',
    relation_type: 'N:1',
    via_field: 'dossier_id',
    label: '注入骨架',
  },
  {
    source_entity: 'TopicDossier',
    target_entity: 'TrinityCampaign',
    relation_type: '1:N',
    via_field: 'topic',
    label: '立项驱动',
  },
  {
    source_entity: 'TrinityCampaign',
    target_entity: 'EditorialArticle',
    relation_type: '1:1',
    via_field: 'article_id',
    label: '产出深文',
  },
  {
    source_entity: 'TrinityCampaign',
    target_entity: 'VideoProject',
    relation_type: '1:N',
    via_field: 'video_project_id',
    label: '产出双端视频',
  },
  {
    source_entity: 'MediaAsset',
    target_entity: 'OmniCutTimeline',
    relation_type: 'N:M',
    via_field: 'asset_id',
    label: '入轨剪辑',
  },
  {
    source_entity: 'BrollClip',
    target_entity: 'OmniCutTimeline',
    relation_type: 'N:M',
    via_field: 'broll_id',
    label: '空镜铺轨',
  },
  {
    source_entity: 'VideoProject',
    target_entity: 'OmniCutTimeline',
    relation_type: '1:1',
    via_field: 'source_id',
    label: '送入精剪',
  },
  {
    source_entity: 'EditorialArticle',
    target_entity: 'CalendarCard',
    relation_type: '1:N',
    via_field: 'article_id',
    label: '日历锁档',
  },
  {
    source_entity: 'EditorialArticle',
    target_entity: 'PublishJob',
    relation_type: '1:N',
    via_field: 'article_id',
    label: '合规分发',
  },
  {
    source_entity: 'VideoProject',
    target_entity: 'PublishJob',
    relation_type: '1:N',
    via_field: 'video_project_id',
    label: '多端投递',
  },
  {
    source_entity: 'EcosystemConnector',
    target_entity: 'TrinityCampaign',
    relation_type: 'N:M',
    via_field: 'connector_id',
    label: '混合引擎赋能',
  },
];

export const CANONICAL_ONTOLOGY_ENTITIES: OntologyEntitySpec[] = [
  {
    entity_key: 'HotTrend',
    display_name: '全网热榜信号 (HotTrend)',
    domain_key: 'intelligence_domain',
    table_name: 'omni_trends',
    primary_key: 'id',
    id_param_aliases: ['trend_id', 'id'],
    studio_view: 'radar',
    description: '16 平台实时抓取的热榜词条、热度指数与平台排名快照。',
    fields: [
      { name: 'id', field_type: 'integer', label: '主键 ID', required: true },
      { name: 'platform', field_type: 'string', label: '来源平台', required: true },
      { name: 'title', field_type: 'string', label: '热榜标题', required: true },
      { name: 'hot_score', field_type: 'number', label: '热度分值' },
      { name: 'url', field_type: 'string', label: '源链接' },
    ],
    state_machine: {
      states: ['captured', 'archived_to_dossier', 'campaigned'],
      initial_state: 'captured',
      terminal_states: ['campaigned'],
    },
    bound_tools: ['crawl_platform_trends', 'query_hot_trends', 'create_trinity_benchmark_campaign'],
  },
  {
    entity_key: 'AihotSignal',
    display_name: 'AI 精选情报 (AihotSignal)',
    domain_key: 'intelligence_domain',
    table_name: 'ai_items',
    primary_key: 'id',
    id_param_aliases: ['item_id', 'aihot_item_id', 'id'],
    studio_view: 'aihot',
    description: '经重要性、新颖度与可信度双维评分筛选的高信噪比科技情报条目。',
    fields: [
      { name: 'id', field_type: 'integer', label: '主键 ID', required: true },
      { name: 'title', field_type: 'string', label: '情报标题', required: true },
      { name: 'total_score', field_type: 'number', label: '综合评分' },
      { name: 'selected', field_type: 'boolean', label: '是否入选' },
      { name: 'summary', field_type: 'string', label: '结构化摘要' },
    ],
    state_machine: {
      states: ['ingested', 'scored', 'selected', 'compiled'],
      initial_state: 'ingested',
      terminal_states: ['compiled'],
    },
    bound_tools: ['rank_aihot_signals', 'compile_aihot_periodical', 'create_trinity_benchmark_campaign'],
  },
  {
    entity_key: 'SignalCluster',
    display_name: '热点主题聚类 (SignalCluster)',
    domain_key: 'intelligence_domain',
    table_name: 'ai_clusters',
    primary_key: 'id',
    id_param_aliases: ['cluster_id', 'id'],
    studio_view: 'aihot',
    description: '多源同事件聚合而成的热点主题簇与综合热度曲线。',
    fields: [
      { name: 'id', field_type: 'integer', label: '主键 ID', required: true },
      { name: 'title', field_type: 'string', label: '聚类主题', required: true },
      { name: 'heat_score', field_type: 'number', label: '聚合热度' },
      { name: 'item_count', field_type: 'integer', label: '关联信号数' },
    ],
    state_machine: {
      states: ['open', 'locked'],
      initial_state: 'open',
      terminal_states: ['locked'],
    },
    bound_tools: ['rank_aihot_signals', 'compile_aihot_periodical'],
  },
  {
    entity_key: 'CreatorSubscription',
    display_name: '创作者订阅源 (CreatorSubscription)',
    domain_key: 'intelligence_domain',
    table_name: 'creator_subscriptions',
    primary_key: 'id',
    id_param_aliases: ['sub_id', 'subscription_id', 'id'],
    studio_view: 'radar',
    description: 'RSSHub / WeWe-RSS / GitHub Releases 创作者持续追踪订阅源。',
    fields: [
      { name: 'id', field_type: 'integer', label: '主键 ID', required: true },
      { name: 'name', field_type: 'string', label: '订阅名称', required: true },
      { name: 'sub_type', field_type: 'string', label: '订阅协议' },
      { name: 'enabled', field_type: 'boolean', label: '启用状态' },
    ],
    state_machine: {
      states: ['enabled', 'paused', 'synced'],
      initial_state: 'enabled',
      terminal_states: ['synced'],
    },
    bound_tools: ['manage_creator_subscription', 'sync_creator_subscriptions'],
  },
  {
    entity_key: 'MediaAsset',
    display_name: '音视频媒体资产 (MediaAsset)',
    domain_key: 'asset_domain',
    table_name: 'media_assets',
    primary_key: 'id',
    id_param_aliases: ['asset_id', 'item_id', 'id'],
    studio_view: 'harvester',
    description: 'yt-dlp 无水印下载或本地上传的视频、音频、字幕与去水印精修资产。',
    fields: [
      { name: 'id', field_type: 'integer', label: '主键 ID', required: true },
      { name: 'title', field_type: 'string', label: '素材标题', required: true },
      { name: 'asset_type', field_type: 'string', label: '媒体类型' },
      { name: 'file_url', field_type: 'string', label: '媒体文件地址' },
      { name: 'clean_status', field_type: 'string', label: '精修去重状态' },
    ],
    state_machine: {
      states: ['harvested', 'sliced', 'cleaned'],
      initial_state: 'harvested',
      terminal_states: ['cleaned'],
    },
    bound_tools: [
      'dewatermark_media_asset',
      'slice_video_shots',
      'extract_video_audio_and_subs',
      'manage_material_library',
    ],
  },
  {
    entity_key: 'BrollClip',
    display_name: '免版权空镜片库 (BrollClip)',
    domain_key: 'asset_domain',
    table_name: 'broll_library',
    primary_key: 'id',
    id_param_aliases: ['broll_id', 'item_id', 'id'],
    studio_view: 'harvester',
    description: '标准化转码 H.264 的免版权高清 B-Roll 视觉空镜片段。',
    fields: [
      { name: 'id', field_type: 'integer', label: '主键 ID', required: true },
      { name: 'title', field_type: 'string', label: '空镜描述', required: true },
      { name: 'orientation', field_type: 'string', label: '画幅方向' },
      { name: 'duration_sec', field_type: 'number', label: '时长 (秒)' },
    ],
    state_machine: {
      states: ['indexed', 'downloaded', 'tagged'],
      initial_state: 'indexed',
      terminal_states: ['tagged'],
    },
    bound_tools: ['search_broll_footage', 'download_broll_clip', 'manage_material_library'],
  },
  {
    entity_key: 'TopicDossier',
    display_name: '选题证据档案 (TopicDossier)',
    domain_key: 'campaign_research_domain',
    table_name: 'topic_dossiers',
    primary_key: 'id',
    id_param_aliases: ['dossier_id', 'id'],
    studio_view: 'replicator',
    description: '聚合热点样本、STORM 交叉质询证据与反同质化切角的立项档案。',
    fields: [
      { name: 'id', field_type: 'integer', label: '主键 ID', required: true },
      { name: 'topic', field_type: 'string', label: '核心命题', required: true },
      { name: 'status', field_type: 'string', label: '档案状态' },
      { name: 'notes', field_type: 'string', label: '调研证据摘要' },
    ],
    state_machine: {
      states: ['draft', 'researched', 'approved'],
      initial_state: 'draft',
      terminal_states: ['approved'],
    },
    bound_tools: ['build_evidence_dossier', 'run_storm_topic_research', 'write_deep_article'],
  },
  {
    entity_key: 'ViralDisassembly',
    display_name: '爆款基因拆解单 (ViralDisassembly)',
    domain_key: 'campaign_research_domain',
    table_name: 'viral_disassemblies',
    primary_key: 'id',
    id_param_aliases: ['disassembly_id', 'id'],
    studio_view: 'replicator',
    description: '对标爆款长文或短视频的黄金 3 秒钩子、叙事骨架与情绪节奏拆解报告。',
    fields: [
      { name: 'id', field_type: 'integer', label: '主键 ID', required: true },
      { name: 'source_title', field_type: 'string', label: '对标标题', required: true },
      { name: 'media_type', field_type: 'string', label: '媒介形态' },
      { name: 'hook_formula', field_type: 'string', label: '钩子公式' },
    ],
    state_machine: {
      states: ['analyzed', 'cloned', 'audited'],
      initial_state: 'analyzed',
      terminal_states: ['audited'],
    },
    bound_tools: ['disassemble_viral_article', 'disassemble_viral_video', 'rewrite_viral_clone'],
  },
  {
    entity_key: 'TrinityCampaign',
    display_name: '全案创作任务 (TrinityCampaign)',
    domain_key: 'campaign_research_domain',
    table_name: 'trinity_campaigns',
    primary_key: 'id',
    id_param_aliases: ['campaign_id', 'id'],
    studio_view: 'trinity',
    description: '跨平台全案创作实体：同源调研证据驱动公众号文章、抖音 9:16 短视频与 B站 16:9 长视频。',
    fields: [
      { name: 'id', field_type: 'integer', label: '任务 ID', required: true },
      { name: 'topic', field_type: 'string', label: '创作主题', required: true },
      { name: 'counter_angle', field_type: 'string', label: '切入视角' },
      { name: 'wechat_json', field_type: 'json', label: '公众号交付包', is_json: true },
      { name: 'douyin_json', field_type: 'json', label: '抖音 9:16 交付包', is_json: true },
      { name: 'bilibili_json', field_type: 'json', label: 'B站 16:9 交付包', is_json: true },
    ],
    state_machine: {
      states: ['benchmarked', 'wechat_ready', 'douyin_ready', 'bilibili_ready', 'completed'],
      initial_state: 'benchmarked',
      terminal_states: ['completed'],
    },
    bound_tools: [
      'craft_wechat_masterpiece',
      'update_and_theme_wechat_article',
      'craft_douyin_short_video',
      'craft_bilibili_long_video',
      'import_to_omnicut_nle',
    ],
  },
  {
    entity_key: 'EditorialArticle',
    display_name: '公众号深度图文 (EditorialArticle)',
    domain_key: 'editorial_visual_domain',
    table_name: 'articles',
    primary_key: 'id',
    id_param_aliases: ['article_id', 'id'],
    studio_view: 'editorial',
    description: '支持 14 套文颜/doocs 内联 CSS 主题、HKR 质量评分、数据图表与小红书 3:4 切片的图文主稿。',
    fields: [
      { name: 'id', field_type: 'integer', label: '文章 ID', required: true },
      { name: 'title', field_type: 'string', label: '文章主标题', required: true },
      { name: 'theme', field_type: 'string', label: '内联排版主题' },
      { name: 'markdown_content', field_type: 'text', label: 'Markdown 正文' },
      { name: 'wechat_html', field_type: 'text', label: '微信内联 HTML' },
    ],
    state_machine: {
      states: ['draft', 'rendered', 'evaluated', 'sliced', 'published'],
      initial_state: 'draft',
      terminal_states: ['published'],
    },
    bound_tools: [
      'update_and_theme_wechat_article',
      'render_wechat_inline_html',
      'evaluate_article_hkr',
      'slice_xhs_social_cards',
      'render_comparison_bar_chart',
      'adapt_five_platform_copy',
    ],
  },
  {
    entity_key: 'ScrapedArticle',
    display_name: '纯净抽取网页 (ScrapedArticle)',
    domain_key: 'editorial_visual_domain',
    table_name: 'scraped_articles',
    primary_key: 'id',
    id_param_aliases: ['scraped_id', 'id'],
    studio_view: 'radar',
    description: '经 Crawl4AI / Jina 去噪提取的外部参考长文与结构化摘录。',
    fields: [
      { name: 'id', field_type: 'integer', label: '主键 ID', required: true },
      { name: 'title', field_type: 'string', label: '网页标题', required: true },
      { name: 'url', field_type: 'string', label: '原始 URL' },
      { name: 'word_count', field_type: 'integer', label: '正文字数' },
    ],
    state_machine: {
      states: ['extracted', 'disassembled'],
      initial_state: 'extracted',
      terminal_states: ['disassembled'],
    },
    bound_tools: ['extract_clean_webpage', 'disassemble_viral_article'],
  },
  {
    entity_key: 'VideoProject',
    display_name: '多轨视频工程 (VideoProject)',
    domain_key: 'nle_av_domain',
    table_name: 'video_projects',
    primary_key: 'id',
    id_param_aliases: ['video_id', 'video_project_id', 'project_id', 'id'],
    studio_view: 'video',
    description: '配音、花字字幕、闪避 BGM、数字人 PiP 与剪映草稿绑定的音视频制片工程。',
    fields: [
      { name: 'id', field_type: 'integer', label: '视频工程 ID', required: true },
      { name: 'title', field_type: 'string', label: '工程标题', required: true },
      { name: 'aspect_ratio', field_type: 'string', label: '画幅比例' },
      { name: 'output_url', field_type: 'string', label: '成片 MP4 地址' },
    ],
    state_machine: {
      states: ['scripted', 'rendered', 'pip_applied', 'exported_jianying'],
      initial_state: 'scripted',
      terminal_states: ['exported_jianying'],
    },
    bound_tools: [
      'compose_short_video',
      'overlay_digital_human_pip',
      'generate_multi_ratio_covers',
      'export_jianying_pro_draft',
    ],
  },
  {
    entity_key: 'OmniCutTimeline',
    display_name: 'OmniCut 五轨时间轴 (OmniCutTimeline)',
    domain_key: 'nle_av_domain',
    table_name: 'omnicut_projects',
    primary_key: 'id',
    id_param_aliases: ['project_id', 'nle_project_id', 'id'],
    studio_view: 'omnicut',
    description: '内置五轨非线性剪辑时间轴，支持 PySceneDetect 切分、AE 关键帧缓动、MLT 渲染与 6 格式交换。',
    fields: [
      { name: 'id', field_type: 'integer', label: '剪辑工程 ID', required: true },
      { name: 'title', field_type: 'string', label: '工程名称', required: true },
      { name: 'aspect_ratio', field_type: 'string', label: '画布比例' },
      { name: 'timeline', field_type: 'json', label: '五轨关键帧时间轴', is_json: true },
      { name: 'output_url', field_type: 'string', label: '母带 MP4 地址' },
    ],
    state_machine: {
      states: ['editing', 'scene_cut', 'keyframed', 'rendered', 'interchange_exported'],
      initial_state: 'editing',
      terminal_states: ['rendered', 'interchange_exported'],
    },
    bound_tools: [
      'inspect_omnicut_timeline',
      'auto_cut_omnicut_scenedetect',
      'ai_edit_omnicut_timeline',
      'render_omnicut_nle_master',
      'export_omnicut_interchange_format',
    ],
  },
  {
    entity_key: 'CalendarCard',
    display_name: '日历排期卡片 (CalendarCard)',
    domain_key: 'distribution_ecosystem_domain',
    table_name: 'content_calendar',
    primary_key: 'id',
    id_param_aliases: ['item_id', 'entry_id', 'id'],
    studio_view: 'calendar',
    description: '五阶段拖拽排期看板卡片（选题池 / 制作中 / 待审校 / 已排期 / 已发布）。',
    fields: [
      { name: 'id', field_type: 'integer', label: '排期卡片 ID', required: true },
      { name: 'title', field_type: 'string', label: '排期标题', required: true },
      { name: 'stage', field_type: 'string', label: '看板阶段' },
      { name: 'scheduled_for', field_type: 'string', label: '计划发布时间' },
    ],
    state_machine: {
      states: ['backlog', 'drafting', 'review', 'scheduled', 'published'],
      initial_state: 'backlog',
      terminal_states: ['published'],
    },
    bound_tools: ['schedule_content_calendar', 'move_calendar_card_stage'],
  },
  {
    entity_key: 'PublishJob',
    display_name: '多端分发任务单 (PublishJob)',
    domain_key: 'distribution_ecosystem_domain',
    table_name: 'publish_jobs',
    primary_key: 'id',
    id_param_aliases: ['job_id', 'id'],
    studio_view: 'publisher',
    description: '经过五平台字数与广告法合规校验的多端打包或自动化投递作业单。',
    fields: [
      { name: 'id', field_type: 'integer', label: '作业 ID', required: true },
      { name: 'title', field_type: 'string', label: '发布主标题', required: true },
      { name: 'platforms', field_type: 'json', label: '目标平台列表', is_json: true },
      { name: 'status', field_type: 'string', label: '投递状态' },
    ],
    state_machine: {
      states: ['validated', 'bundled', 'dispatched', 'published'],
      initial_state: 'validated',
      terminal_states: ['published'],
    },
    bound_tools: [
      'validate_five_platform_compliance',
      'package_omnimedia_publish_bundle',
      'dispatch_platform_publish_job',
    ],
  },
  {
    entity_key: 'EcosystemConnector',
    display_name: '外部插件工具 (EcosystemConnector)',
    domain_key: 'distribution_ecosystem_domain',
    table_name: 'ecosystem_connectors',
    primary_key: 'connector_id',
    id_param_aliases: ['connector_id', 'id'],
    studio_view: 'connectors',
    description: 'Dify、n8n、MCP、ComfyUI、CosyVoice、pyJianYingDraft、Postiz 等 16 款外部工具插件。',
    fields: [
      { name: 'connector_id', field_type: 'string', label: '连接器标识', required: true },
      { name: 'name', field_type: 'string', label: '引擎名称', required: true },
      { name: 'routing_mode', field_type: 'string', label: '混合路由策略' },
      { name: 'status', field_type: 'string', label: '在线探活状态' },
    ],
    state_machine: {
      states: ['embedded_ready', 'configured', 'remote_online'],
      initial_state: 'embedded_ready',
      terminal_states: ['remote_online'],
    },
    bound_tools: [
      'list_ecosystem_connectors',
      'configure_and_probe_connector',
      'invoke_ecosystem_connector',
      'export_ecosystem_blueprints',
    ],
  },
];

function cleanOntologyLabel(raw: unknown): string {
  return stripEmojis(raw).replace(
    /\u4e00\u6e90\u4e09\u7aef(?:\u65d7\u8230\u521b\u4f5c\u6218\u5f79|\u521b\u4f5c|\u6218\u5f79)?/g,
    '全案创作任务',
  );
}

/**
 * Resolves the currently open studio's primary live @EntityKey:InstanceID reference
 */
export function getAutoPageEntityRef(state: {
  activeStudio: StudioKey;
  activeCampaignId: string | number | null;
  activeArticleId: string | number | null;
  activeNleProjectId: string | number | null;
  activeVideoId: string | number | null;
  activeAssetId: string | number | null;
  activeDossierId: string | number | null;
}): { ref: string; label: string; studio: StudioKey } | null {
  const {
    activeStudio,
    activeCampaignId,
    activeArticleId,
    activeNleProjectId,
    activeVideoId,
    activeAssetId,
    activeDossierId,
  } = state;

  switch (activeStudio) {
    case 'trinity':
      return null;
    case 'editorial':
      if (activeArticleId !== null && activeArticleId !== undefined) {
        return {
          ref: `@EditorialArticle:${activeArticleId}`,
          label: `公众号文章 #${activeArticleId}`,
          studio: 'editorial',
        };
      }
      break;
    case 'omnicut':
      if (activeNleProjectId !== null && activeNleProjectId !== undefined) {
        return {
          ref: `@OmniCutTimeline:${activeNleProjectId}`,
          label: `视频剪辑草稿 #${activeNleProjectId}`,
          studio: 'omnicut',
        };
      }
      break;
    case 'video':
      if (activeVideoId !== null && activeVideoId !== undefined) {
        return {
          ref: `@VideoProject:${activeVideoId}`,
          label: `视频工程 #${activeVideoId}`,
          studio: 'video',
        };
      }
      break;
    case 'harvester':
    case 'extractor':
      if (activeAssetId !== null && activeAssetId !== undefined) {
        return {
          ref: `@MediaAsset:${activeAssetId}`,
          label: `媒体素材 #${activeAssetId}`,
          studio: activeStudio,
        };
      }
      break;
    case 'replicator':
      if (activeDossierId !== null && activeDossierId !== undefined) {
        return {
          ref: `@TopicDossier:${activeDossierId}`,
          label: `选题档案 #${activeDossierId}`,
          studio: 'replicator',
        };
      }
      break;
    default:
      break;
  }
  return null;
}

/**
 * Parses @EntityKey:InstanceID into studio navigation target
 */
export function resolveEntityRefNavigation(ref: string): {
  studio: StudioKey;
  entityKey: string;
  instanceId: string;
} | null {
  const clean = String(ref || '').trim().replace(/^@/, '');
  const [entityKey, instanceId] = clean.split(':');
  if (!entityKey || !instanceId) return null;
  const spec = CANONICAL_ONTOLOGY_ENTITIES.find(
    (e) => e.entity_key.toLowerCase() === entityKey.toLowerCase(),
  );
  if (!spec) return null;
  const studio = resolveStudioKey(spec.studio_view) || 'agent';
  return { studio, entityKey: spec.entity_key, instanceId };
}

/**
 * Normalizes /api/ontology/overview payload with full 6-domain x 16-entity fallback
 */
export function normalizeOntologyOverview(raw: unknown): {
  domains: OntologyDomainSpec[];
  entities: OntologyEntitySpec[];
  relations: OntologyRelationSpec[];
  totalInstances: number;
  totalBoundTools: number;
} {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;

  const remoteEntities = Array.isArray(obj?.entities) ? obj.entities : [];
  const entityMap = new Map<string, OntologyEntitySpec>();
  for (const item of CANONICAL_ONTOLOGY_ENTITIES) {
    entityMap.set(item.entity_key, item);
  }

  for (const item of remoteEntities) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const key = String(rec.entity_key || rec.key || rec.name || '').trim();
    if (!key) continue;
    const base = entityMap.get(key);
    const fields = Array.isArray(rec.fields)
      ? rec.fields.map((f: any) => ({
          name: String(f.name || ''),
          field_type: String(f.field_type || f.type || 'string'),
          label: cleanOntologyLabel(f.label || f.description || f.name || ''),
          required: Boolean(f.required),
          is_json: Boolean(f.is_json),
        }))
      : base?.fields || [];

    const boundTools = Array.isArray(rec.bound_tools)
      ? rec.bound_tools.map((t: any) => (typeof t === 'string' ? t : String(t?.name || ''))).filter(Boolean)
      : base?.bound_tools || [];

    const relations = Array.isArray(rec.relations)
      ? rec.relations.map((r: any) => ({
          source_entity: String(r.source_entity || key),
          target_entity: String(r.target_entity || ''),
          relation_type: String(r.relation_type || '1:N'),
          via_field: String(r.via_field || ''),
          label: cleanOntologyLabel(r.label || r.via_field || ''),
        }))
      : base?.relations;

    entityMap.set(key, {
      entity_key: key,
      display_name: cleanOntologyLabel(rec.display_name || rec.label || base?.display_name || key),
      domain_key: String(rec.domain_key || base?.domain_key || 'campaign_research_domain'),
      table_name: String(rec.table_name || base?.table_name || ''),
      primary_key: String(rec.primary_key || base?.primary_key || 'id'),
      id_param_aliases: Array.isArray(rec.id_param_aliases)
        ? rec.id_param_aliases.map(String)
        : base?.id_param_aliases,
      studio_view: String(rec.studio_view || base?.studio_view || 'agent'),
      description: cleanOntologyLabel(rec.description || base?.description || ''),
      instance_count: Number(rec.instance_count ?? rec.row_count ?? rec.count ?? base?.instance_count ?? 0),
      fields,
      state_machine:
        rec.state_machine && typeof rec.state_machine === 'object'
          ? (rec.state_machine as OntologyEntitySpec['state_machine'])
          : base?.state_machine,
      relations,
      bound_tools: boundTools,
    });
  }

  const entities = Array.from(entityMap.values());

  const remoteDomains = Array.isArray(obj?.domains) ? obj.domains : [];
  const domainMap = new Map<string, OntologyDomainSpec>();
  for (const d of CANONICAL_ONTOLOGY_DOMAINS) {
    domainMap.set(d.domain_key, d);
  }
  for (const d of remoteDomains) {
    if (!d || typeof d !== 'object') continue;
    const rec = d as Record<string, unknown>;
    const dKey = String(rec.domain_key || rec.key || rec.id || '').trim();
    if (!dKey) continue;
    const base = domainMap.get(dKey);
    const eKeys = Array.isArray(rec.entity_keys)
      ? rec.entity_keys.map(String)
      : Array.isArray(rec.entities)
        ? rec.entities.map((e: any) => (typeof e === 'string' ? e : String(e?.entity_key || '')))
        : base?.entity_keys || [];
    domainMap.set(dKey, {
      domain_key: dKey,
      name: cleanOntologyLabel(rec.name || rec.display_name || rec.label || base?.name || dKey),
      description: cleanOntologyLabel(rec.description || base?.description || ''),
      entity_keys: eKeys.filter(Boolean),
      entity_count: Number(rec.entity_count ?? eKeys.length),
      instance_count: Number(rec.instance_count ?? 0),
    });
  }

  const domains = Array.from(domainMap.values()).map((dom) => {
    const domEntities = entities.filter((e) => e.domain_key === dom.domain_key);
    const computedInstances = domEntities.reduce((sum, e) => sum + Number(e.instance_count || 0), 0);
    return {
      ...dom,
      entity_count: domEntities.length || dom.entity_keys.length,
      instance_count: dom.instance_count || computedInstances,
    };
  });

  // Extract ER relations from graph.edges or entity.relations or canonical relations
  const graphObj =
    obj?.er_graph && typeof obj.er_graph === 'object'
      ? (obj.er_graph as Record<string, unknown>)
      : obj?.graph && typeof obj.graph === 'object'
        ? (obj.graph as Record<string, unknown>)
        : null;
  const rawEdges = Array.isArray(graphObj?.edges)
    ? graphObj!.edges
    : Array.isArray(obj?.relations)
      ? (obj!.relations as unknown[])
      : [];

  let relations: OntologyRelationSpec[] = [];
  if (rawEdges.length > 0) {
    relations = rawEdges
      .map((e: any) => ({
        source_entity: String(e.source || e.source_entity || ''),
        target_entity: String(e.target || e.target_entity || ''),
        relation_type: String(e.relation_type || e.data?.relation_type || '1:N'),
        via_field: String(e.via_field || e.data?.via_field || ''),
        label: stripEmojis(e.label || e.data?.label || e.relation_type || ''),
      }))
      .filter((r) => r.source_entity && r.target_entity);
  } else {
    const fromEntities = entities.flatMap((e) => e.relations || []);
    relations = fromEntities.length > 0 ? fromEntities : CANONICAL_ONTOLOGY_RELATIONS;
  }

  const totalInstances =
    Number(obj?.total_instances ?? obj?.total_live_instances ?? 0) ||
    entities.reduce((s, e) => s + Number(e.instance_count || 0), 0);

  const uniqueTools = new Set<string>(entities.flatMap((e) => e.bound_tools));
  const totalBoundTools = Number(obj?.total_bound_tools ?? 0) || uniqueTools.size || 67;

  return {
    domains,
    entities,
    relations,
    totalInstances,
    totalBoundTools,
  };
}

/**
 * Fetches live instances for an entityKey from /api/ontology/entities/{key}/instances,
 * gracefully falling back to the corresponding existing domain REST API if /api/ontology is not yet mounted.
 */
export async function loadEntityInstancesWithFallback(
  entityKey: string,
  q = '',
  limit = 25,
): Promise<OntologyEntityInstance[]> {
  try {
    const res = await api.ontology.instances(entityKey, { q: q || undefined, limit });
    const list = asList<Record<string, any>>(res, ['instances', 'items', 'data', 'rows']);
    if (list.length > 0 || res?.ok) {
      return list.map((item) => ({
        ref: String(item.ref || `@${entityKey}:${item.instance_id ?? item.id}`),
        entity_key: String(item.entity_key || entityKey),
        entity_label: stripEmojis(item.entity_label || ''),
        domain_key: String(item.domain_key || ''),
        instance_id: item.instance_id ?? item.id ?? '1',
        title: stripEmojis(
          item.title || item.topic || item.name || `${entityKey} #${item.instance_id ?? item.id}`,
        ),
        subtitle: stripEmojis(item.subtitle || ''),
        status: stripEmojis(item.status || item.stage || 'ready'),
        studio_view: String(item.studio_view || ''),
        created_at: item.created_at,
        updated_at: item.updated_at,
        summary: stripEmojis(item.summary || ''),
        metrics: item.metrics && typeof item.metrics === 'object' ? item.metrics : undefined,
        properties:
          item.properties && typeof item.properties === 'object' ? item.properties : item,
        bound_tools: Array.isArray(item.bound_tools) ? item.bound_tools.map(String) : undefined,
      }));
    }
  } catch {
    // Fallback to live domain endpoints below
  }

  const spec = CANONICAL_ONTOLOGY_ENTITIES.find((e) => e.entity_key === entityKey);
  let rows: Array<Record<string, any>> = [];
  try {
    switch (entityKey) {
      case 'TrinityCampaign':
        rows = asList(await api.trinity.campaigns(limit));
        break;
      case 'EditorialArticle':
        rows = asList(await api.editorial.articles(limit));
        break;
      case 'OmniCutTimeline':
        rows = asList(await api.nle.projects(limit));
        break;
      case 'VideoProject':
        rows = asList(await api.video.projects(limit));
        break;
      case 'TopicDossier':
        rows = asList(await api.replicator.dossiers(limit));
        break;
      case 'ViralDisassembly':
        rows = asList(await api.replicator.disassemblies({ limit }));
        break;
      case 'HotTrend':
        rows = asList(await api.crawlers.trends({ q: q || undefined, limit }));
        break;
      case 'AihotSignal':
        rows = asList(await api.aihot.items({ q: q || undefined, limit }));
        break;
      case 'SignalCluster':
        rows = asList(await api.aihot.clusters({ limit }));
        break;
      case 'CreatorSubscription':
        rows = asList(await api.subscriptions.list());
        break;
      case 'MediaAsset':
        rows = asList(await api.extractor.assets({ limit }));
        break;
      case 'BrollClip':
        rows = asList(await api.harvester.library({ q: q || undefined, limit }));
        break;
      case 'ScrapedArticle':
        rows = asList(await api.crawlers.scraped(limit));
        break;
      case 'CalendarCard':
        rows = asList(await api.calendar.items({ limit }));
        break;
      case 'PublishJob':
        rows = asList(await api.publish.jobs(limit));
        break;
      case 'EcosystemConnector':
        rows = asList(await api.connectors.list());
        break;
      default:
        break;
    }
  } catch {
    rows = [];
  }

  const kw = q.trim().toLowerCase();
  return rows
    .map((r) => {
      const pk = spec?.primary_key || 'id';
      const id = r[pk] ?? r.id ?? r.connector_id ?? '1';
      const title = stripEmojis(
        r.title || r.topic || r.name || r.source_title || `${entityKey} #${id}`,
      );
      return {
        ref: `@${entityKey}:${id}`,
        entity_key: entityKey,
        entity_label: spec?.display_name || entityKey,
        domain_key: spec?.domain_key || '',
        instance_id: id,
        title,
        subtitle: stripEmojis(r.platform || r.theme || r.aspect_ratio || r.category || ''),
        status: stripEmojis(r.status || r.stage || (r.enabled !== undefined ? (r.enabled ? 'enabled' : 'disabled') : 'ready')),
        studio_view: spec?.studio_view || 'agent',
        created_at: r.created_at,
        updated_at: r.updated_at,
        bound_tools: spec?.bound_tools || [],
        properties: r,
      };
    })
    .filter((inst) => {
      if (!kw) return true;
      return `${inst.ref} ${inst.title} ${inst.subtitle || ''}`.toLowerCase().includes(kw);
    });
}

export function syncActiveEntityRefToStore(ref: string) {
  const parsed = resolveEntityRefNavigation(ref);
  if (!parsed) return;
  const st = useStudioStore.getState();
  const { entityKey, instanceId } = parsed;
  if (instanceId === 'latest') return;
  if (entityKey === 'TrinityCampaign') st.setActiveCampaignId(instanceId);
  if (entityKey === 'EditorialArticle') st.setActiveArticleId(instanceId);
  if (entityKey === 'OmniCutTimeline') st.setActiveNleProjectId(instanceId);
  if (entityKey === 'VideoProject') st.setActiveVideoId(instanceId);
  if (entityKey === 'MediaAsset' || entityKey === 'BrollClip') st.setActiveAssetId(instanceId);
  if (entityKey === 'TopicDossier') st.setActiveDossier(instanceId);
}
