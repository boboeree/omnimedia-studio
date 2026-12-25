import { stripEmojis } from '@/lib/runtime';
import {
  isStudioKey,
  STUDIO_GROUPS,
  STUDIO_LABELS,
  STUDIO_REGISTRY,
  useStudioStore,
} from '@/store/useStudioStore';
import type { AgentUiContext, ParityStudioRow, StudioKey } from '@/types/models';

const STUDIO_GROUP_LABEL_BY_KEY: Record<StudioKey, string> = STUDIO_REGISTRY.reduce(
  (acc, item) => {
    const grp = STUDIO_GROUPS.find((g) => g.id === item.group);
    acc[item.key] = grp?.label || '发布与工具';
    return acc;
  },
  {} as Record<StudioKey, string>,
);

const LEGACY_STUDIO_VIEW_MAP: Record<string, StudioKey> = {
  trinity: 'trinity',
  workbench: 'trinity',
  flagship_trinity: 'trinity',
  omnicut: 'omnicut',
  nle: 'omnicut',
  omnicut_nle: 'omnicut',
  autopilot: 'autopilot',
  agent: 'agent',
  agent_runtime: 'agent',
  calendar: 'calendar',
  scheduler: 'calendar',
  scheduler_hub: 'calendar',
  radar: 'radar',
  trend_radar: 'radar',
  subscriptions: 'radar',
  subscription_hub: 'radar',
  crawlers: 'radar',
  aihot: 'aihot',
  aihot_engine: 'aihot',
  harvester: 'harvester',
  media_harvester: 'harvester',
  replicator: 'replicator',
  viral_replicator: 'replicator',
  extractor: 'extractor',
  asset_cleaner: 'extractor',
  editorial: 'editorial',
  editorial_studio: 'editorial',
  charts: 'editorial',
  video: 'video',
  video_studio: 'video',
  podcast: 'video',
  jianying: 'video',
  publisher: 'publisher',
  publish: 'publisher',
  publisher_hub: 'publisher',
  publish_matrix: 'publisher',
  connectors: 'connectors',
  ecosystem: 'connectors',
  ecosystem_connectors: 'connectors',
  settings: 'settings',
  system: 'settings',
};

export function resolveStudioKey(raw: unknown): StudioKey | null {
  const key = String(raw ?? '').trim().toLowerCase();
  if (!key) return null;
  if (isStudioKey(key)) return key;
  return LEGACY_STUDIO_VIEW_MAP[key] || null;
}

/**
 * 1:1 Tool -> Studio lookup across all 64 registered atomic tools
 */
export const TOOL_TO_STUDIO_MAP: Record<string, StudioKey> = {
  // Trinity (5)
  create_trinity_benchmark_campaign: 'trinity',
  craft_wechat_masterpiece: 'trinity',
  craft_douyin_short_video: 'trinity',
  craft_bilibili_long_video: 'trinity',
  run_flagship_trinity_campaign: 'trinity',

  // OmniCut 5-Track NLE (7)
  inspect_omnicut_timeline: 'omnicut',
  import_to_omnicut_nle: 'omnicut',
  import_jianying_draft_to_omnicut: 'omnicut',
  auto_cut_omnicut_scenedetect: 'omnicut',
  ai_edit_omnicut_timeline: 'omnicut',
  render_omnicut_nle_master: 'omnicut',
  export_omnicut_interchange_format: 'omnicut',

  // Autopilot (2)
  run_storm_topic_research: 'autopilot',
  run_full_autopilot_dag: 'autopilot',

  // Calendar & Cron Automation (4)
  schedule_content_calendar: 'calendar',
  move_calendar_card_stage: 'calendar',
  manage_cron_automation_rule: 'calendar',
  generate_ab_ctr_titles: 'publisher',

  // Radar & Creator Subscriptions (5)
  crawl_platform_trends: 'radar',
  query_hot_trends: 'radar',
  manage_creator_subscription: 'radar',
  sync_creator_subscriptions: 'radar',
  extract_clean_webpage: 'radar',

  // AIHOT Intelligence (2)
  rank_aihot_signals: 'aihot',
  compile_aihot_periodical: 'aihot',

  // Video Harvester & B-Roll Library (8)
  probe_video_url: 'harvester',
  harvest_video_ytdlp: 'harvester',
  batch_harvest_videos: 'harvester',
  search_broll_footage: 'harvester',
  download_broll_clip: 'harvester',
  slice_video_shots: 'harvester',
  extract_video_audio_and_subs: 'harvester',
  manage_material_library: 'harvester',

  // Viral Replicator & Originality Audit (5)
  build_evidence_dossier: 'replicator',
  disassemble_viral_article: 'replicator',
  disassemble_viral_video: 'replicator',
  rewrite_viral_clone: 'replicator',
  audit_content_originality: 'replicator',

  // Extractor & Dewatermark (1)
  dewatermark_media_asset: 'extractor',

  // Editorial Studio & Visual Charts (11)
  list_and_inspect_articles: 'editorial',
  write_deep_article: 'editorial',
  update_and_theme_wechat_article: 'editorial',
  render_wechat_inline_html: 'editorial',
  evaluate_article_hkr: 'editorial',
  adapt_five_platform_copy: 'editorial',
  slice_xhs_social_cards: 'editorial',
  render_comparison_bar_chart: 'editorial',
  render_capability_radar_chart: 'editorial',
  render_sop_flowchart: 'editorial',
  render_golden_quote_poster: 'editorial',

  // Video, Dual-Host Podcast & JianYing Pro (6)
  synthesize_neural_tts: 'video',
  compose_short_video: 'video',
  generate_multi_ratio_covers: 'video',
  produce_dual_host_podcast: 'video',
  overlay_digital_human_pip: 'video',
  export_jianying_pro_draft: 'video',

  // Five-Platform Publisher (3)
  validate_five_platform_compliance: 'publisher',
  package_omnimedia_publish_bundle: 'publisher',
  dispatch_platform_publish_job: 'publisher',

  // 16 Giant OSS Connectors (4)
  list_ecosystem_connectors: 'connectors',
  configure_and_probe_connector: 'connectors',
  invoke_ecosystem_connector: 'connectors',
  export_ecosystem_blueprints: 'connectors',

  // System Settings & Prompt Studio (1)
  manage_studio_settings_and_prompts: 'settings',

  // Domain Ontology & Live Instance Tools (3)
  list_business_domains_and_entities: 'agent',
  query_entity_instances: 'agent',
  act_on_entity_instance: 'agent',
};

/**
 * Dynamic Per-Page Quick Action Chips (3-4 tailored prompts for EACH of the 15 studios)
 */
export const COPILOT_STUDIO_CHIPS: Record<StudioKey, string[]> = {
  trinity: [
    '帮我看看今天有哪些值得写的热点选题',
    '围绕当前选题写一篇公众号深度文章并套用文颜·青金石主题',
    '围绕当前选题生成一条 9:16 抖音短视频脚本与成片',
    '查看最近创作草稿并安排本周发布排期',
  ],
  omnicut: [
    '用 PySceneDetect 智能切分当前时间轴',
    '给全片添加推拉关键帧与青橙调色',
    '用 MLT C++ 内核导出 MP4',
    '导出达芬奇/Premiere .fcpxml',
  ],
  editorial: [
    '切换当前文章为文颜·橙心主题',
    '切换当前文章为文颜·青金石主题',
    '为本文生成对比柱状图与 SOP 图',
    '生成小红书 3:4 图文套卡',
  ],
  harvester: [
    '检索 AI 数据中心免版权 B-Roll 空镜',
    '探测 B站热榜视频可用画质格式',
    '提取当前素材音频 MP3 与字幕',
    '列出素材库并按标签整理素材',
  ],
  calendar: [
    '新建明日 20:00 的多端排期卡片',
    '把排期看板卡片移到已排期阶段',
    '查看并触发定时自动化规则',
  ],
  connectors: [
    '并发探活全部 16 个外部插件连接状态',
    '导出 n8n 与 Dify 集成配置',
    '查看 16 款外部工具混合路由状态',
  ],
  publisher: [
    '生成 4 组爆款标题并预测 CTR',
    '执行五平台广告法与字数合规校验',
    '打包五平台合规发布资源 .zip',
  ],
  radar: [
    '刷新抓取全网 16 平台实时热榜',
    '查看并管理对标账号 RSS 订阅源',
    '同步全部订阅源并提取纯净正文',
  ],
  aihot: [
    '筛选高分 AI 资讯动态并查看热点聚类',
    '编译今日 AI 科技动态精选日报',
    '查看 AI 资讯评分提示词模板库',
  ],
  replicator: [
    '构建当前选题的横纵证据档案',
    '拆解对标爆款长文钩子与叙事结构',
    '执行 5-gram 与去 AI 味原创度审计',
  ],
  extractor: [
    '探测 B站热门视频并无水印下载入库',
    '对当前视频素材执行去水印与去重处理',
    '提取当前视频字幕与分离音频',
  ],
  video: [
    '制作一期阿泽×知夏双人对话播客',
    '合成多轨短视频并叠加数字人画中画',
    '导出剪映专业版四轨可编辑草稿 .zip',
  ],
  autopilot: [
    '围绕当前选题执行多视角深度调研',
    '一键执行批量图文与视频自动生成流水线',
    '围绕当前选题产出图文图表并自动排入发布日历',
  ],
  agent: [
    '列出当前全部原子工具并检查运行状态',
    '围绕当前选题生成对比柱状图、A/B 标题并排入日历',
    '检测全部 16 款插件连接并导出 MCP 配置',
  ],
  settings: [
    '查看当前账号人设、品牌语态与系统配置',
    '查看全部评分与写作提示词模板',
    '检测全部 16 款外部工具连接健康度',
  ],
};

/**
 * Canonical 15-Studio x 67-Tool Human <-> AI 1:1 Parity Matrix Fallback
 */
export const CANONICAL_PARITY_MATRIX: ParityStudioRow[] = [
  {
    studio_key: 'trinity',
    studio_label: '工作台与全案生成',
    group_label: STUDIO_GROUP_LABEL_BY_KEY.trinity,
    manual_operations: [
      '今日热点速览、一句话快捷创作与最近草稿箱直达',
      '公众号深度文章生成与文颜/微信排版主题切换',
      '抖音 9:16 短视频与 8 镜脚本合成',
      'B站 16:9 分章节长视频与字幕工程生成',
    ],
    ai_tools: [
      'create_trinity_benchmark_campaign',
      'craft_wechat_masterpiece',
      'update_and_theme_wechat_article',
      'craft_douyin_short_video',
      'craft_bilibili_long_video',
      'run_flagship_trinity_campaign',
    ],
    coverage_pct: 100,
    sample_prompt: '把公众号长文切为文颜·青金石主题',
  },
  {
    studio_key: 'radar',
    studio_label: STUDIO_LABELS.radar,
    group_label: STUDIO_GROUP_LABEL_BY_KEY.radar,
    manual_operations: [
      '16 平台实时热搜刷新、关键词检索与一键写文章/做视频',
      '对标账号 RSS / GitHub / UP主订阅增删启停与同步',
      'Crawl4AI / Jina 网页纯净正文提取',
    ],
    ai_tools: [
      'crawl_platform_trends',
      'query_hot_trends',
      'manage_creator_subscription',
      'sync_creator_subscriptions',
      'extract_clean_webpage',
    ],
    coverage_pct: 100,
    sample_prompt: '刷新抓取全网 16 平台实时热榜',
  },
  {
    studio_key: 'aihot',
    studio_label: STUDIO_LABELS.aihot,
    group_label: STUDIO_GROUP_LABEL_BY_KEY.aihot,
    manual_operations: [
      '前沿 AI 科技动态双维度评分筛选与热点聚合',
      'AI 资讯日报 / 周报 / 月刊自动编译',
      '27 套评分与编译提示词模板检视与调优',
    ],
    ai_tools: [
      'rank_aihot_signals',
      'compile_aihot_periodical',
      'manage_studio_settings_and_prompts',
    ],
    coverage_pct: 100,
    sample_prompt: '筛选高分 AI 资讯动态并查看热点聚类',
  },
  {
    studio_key: 'harvester',
    studio_label: STUDIO_LABELS.harvester,
    group_label: STUDIO_GROUP_LABEL_BY_KEY.harvester,
    manual_operations: [
      '跨平台视频链接画质探测、单条与多链接批量无水印下载',
      '免版权 B-Roll 空镜检索与标准化入库',
      '智能高光镜头切分、音频与字幕提取、素材标签管理',
    ],
    ai_tools: [
      'probe_video_url',
      'harvest_video_ytdlp',
      'batch_harvest_videos',
      'search_broll_footage',
      'download_broll_clip',
      'slice_video_shots',
      'extract_video_audio_and_subs',
      'manage_material_library',
    ],
    coverage_pct: 100,
    sample_prompt: '检索 AI 数据中心免版权 B-Roll 空镜',
  },
  {
    studio_key: 'extractor',
    studio_label: STUDIO_LABELS.extractor,
    group_label: STUDIO_GROUP_LABEL_BY_KEY.extractor,
    manual_operations: [
      'B站热门视频直选与无水印提取',
      'FFmpeg 视频去水印、字幕提取、音频分离与 dHash 去重',
    ],
    ai_tools: ['dewatermark_media_asset', 'probe_video_url', 'harvest_video_ytdlp'],
    coverage_pct: 100,
    sample_prompt: '对当前视频素材执行去水印与去重处理',
  },
  {
    studio_key: 'replicator',
    studio_label: STUDIO_LABELS.replicator,
    group_label: STUDIO_GROUP_LABEL_BY_KEY.replicator,
    manual_operations: [
      '选题证据档案库建立',
      '对标爆款文章结构拆解与短视频分镜拆解',
      '四套人设改写与原创度检查',
    ],
    ai_tools: [
      'build_evidence_dossier',
      'disassemble_viral_article',
      'disassemble_viral_video',
      'rewrite_viral_clone',
      'audit_content_originality',
    ],
    coverage_pct: 100,
    sample_prompt: '拆解对标爆款长文钩子与叙事结构',
  },
  {
    studio_key: 'editorial',
    studio_label: STUDIO_LABELS.editorial,
    group_label: STUDIO_GROUP_LABEL_BY_KEY.editorial,
    manual_operations: [
      'AI 辅助写公众号深度文章与 HKR 质量评分',
      '14 套文颜 (@wenyan-md) / 微信排版主题实时切换与复制富文本',
      '对比柱状图、六维雷达图、SOP 流程图、金句海报生成',
      '小红书 3:4 配图套卡生成与多平台文案改写',
    ],
    ai_tools: [
      'list_and_inspect_articles',
      'write_deep_article',
      'update_and_theme_wechat_article',
      'render_wechat_inline_html',
      'evaluate_article_hkr',
      'adapt_five_platform_copy',
      'slice_xhs_social_cards',
      'render_comparison_bar_chart',
      'render_capability_radar_chart',
      'render_sop_flowchart',
      'render_golden_quote_poster',
    ],
    coverage_pct: 100,
    sample_prompt: '切换当前文章为文颜·橙心主题',
  },
  {
    studio_key: 'omnicut',
    studio_label: STUDIO_LABELS.omnicut,
    group_label: STUDIO_GROUP_LABEL_BY_KEY.omnicut,
    manual_operations: [
      '多轨时间轴视频剪辑与剪映草稿导入',
      'PySceneDetect 智能切镜与字幕配音编辑',
      '关键帧动效曲线、转场与电影感滤镜调色',
      '导出 MP4 成片与剪映/Premiere/达芬奇 6 种工程格式',
    ],
    ai_tools: [
      'inspect_omnicut_timeline',
      'import_to_omnicut_nle',
      'import_jianying_draft_to_omnicut',
      'auto_cut_omnicut_scenedetect',
      'ai_edit_omnicut_timeline',
      'render_omnicut_nle_master',
      'export_omnicut_interchange_format',
    ],
    coverage_pct: 100,
    sample_prompt: '用 PySceneDetect 智能切分当前时间轴',
  },
  {
    studio_key: 'video',
    studio_label: STUDIO_LABELS.video,
    group_label: STUDIO_GROUP_LABEL_BY_KEY.video,
    manual_operations: [
      '输入文案自动配音、短视频一键成片与多比例封面生成',
      '阿泽×知夏双人对话播客脚本与成片渲染',
      '数字人口播画中画叠加与剪映草稿导出',
    ],
    ai_tools: [
      'synthesize_neural_tts',
      'compose_short_video',
      'generate_multi_ratio_covers',
      'produce_dual_host_podcast',
      'overlay_digital_human_pip',
      'export_jianying_pro_draft',
    ],
    coverage_pct: 100,
    sample_prompt: '制作一期阿泽×知夏双人对话播客',
  },
  {
    studio_key: 'publisher',
    studio_label: STUDIO_LABELS.publisher,
    group_label: STUDIO_GROUP_LABEL_BY_KEY.publisher,
    manual_operations: [
      '4 组爆款标题生成与点击率评分预测',
      '公众号/抖音/视频号/B站/小红书格式与敏感词检查',
      '五平台发布资源包打包与一键发布任务派发',
    ],
    ai_tools: [
      'generate_ab_ctr_titles',
      'validate_five_platform_compliance',
      'package_omnimedia_publish_bundle',
      'dispatch_platform_publish_job',
    ],
    coverage_pct: 100,
    sample_prompt: '生成 4 组爆款标题并预测 CTR',
  },
  {
    studio_key: 'calendar',
    studio_label: STUDIO_LABELS.calendar,
    group_label: STUDIO_GROUP_LABEL_BY_KEY.calendar,
    manual_operations: [
      '新建多平台内容发布排期卡片',
      '五阶段排期看板流转 (待制作 -> 待审核 -> 待发布 -> 已发布)',
      '定时自动任务规则新建、启停与手动触发',
    ],
    ai_tools: [
      'schedule_content_calendar',
      'move_calendar_card_stage',
      'manage_cron_automation_rule',
    ],
    coverage_pct: 100,
    sample_prompt: '新建明日 20:00 的多端排期卡片',
  },
  {
    studio_key: 'agent',
    studio_label: STUDIO_LABELS.agent,
    group_label: STUDIO_GROUP_LABEL_BY_KEY.agent,
    manual_operations: [
      '1+6 多智能体协作任务调度',
      '上下文感知工具调用与技能库 (SKILL.md) 运行',
      '业务数据模型检视与 MCP 标准工具清单导出',
    ],
    ai_tools: [
      'run_full_autopilot_dag',
      'run_flagship_trinity_campaign',
      'export_ecosystem_blueprints',
    ],
    coverage_pct: 100,
    sample_prompt: '围绕当前选题生成对比柱状图、A/B 标题并排入日历',
  },
  {
    studio_key: 'autopilot',
    studio_label: STUDIO_LABELS.autopilot,
    group_label: STUDIO_GROUP_LABEL_BY_KEY.autopilot,
    manual_operations: [
      'STORM 多视角深度选题调研',
      '全自动批量生成图文、播客、视频与发布包流水线',
    ],
    ai_tools: ['run_storm_topic_research', 'run_full_autopilot_dag'],
    coverage_pct: 100,
    sample_prompt: '围绕当前选题执行多视角深度调研',
  },
  {
    studio_key: 'connectors',
    studio_label: STUDIO_LABELS.connectors,
    group_label: STUDIO_GROUP_LABEL_BY_KEY.connectors,
    manual_operations: [
      '连接 Dify、ComfyUI、CosyVoice 等 16 款外部工具与地址配置',
      '单插件与全量插件连接测试',
      '导出 n8n、Dify、MCP 与 Docker 集成配置',
    ],
    ai_tools: [
      'list_ecosystem_connectors',
      'configure_and_probe_connector',
      'invoke_ecosystem_connector',
      'export_ecosystem_blueprints',
    ],
    coverage_pct: 100,
    sample_prompt: '并发探活全部 16 个外部插件连接状态',
  },
  {
    studio_key: 'settings',
    studio_label: STUDIO_LABELS.settings,
    group_label: STUDIO_GROUP_LABEL_BY_KEY.settings,
    manual_operations: [
      '大模型 API、账号人设、默认配音与微信主题配置',
      '全站提示词模板检视与在线编辑',
    ],
    ai_tools: ['manage_studio_settings_and_prompts'],
    coverage_pct: 100,
    sample_prompt: '查看当前账号人设、品牌语态与系统配置',
  },
];

export function buildLiveUiContext(): AgentUiContext {
  const st = useStudioStore.getState();
  return {
    active_studio: st.activeStudio,
    active_topic: st.activeTopic || undefined,
    campaign_id: st.activeCampaignId ?? undefined,
    article_id: st.activeArticleId ?? undefined,
    nle_project_id: st.activeNleProjectId ?? undefined,
    video_project_id: st.activeVideoId ?? undefined,
    asset_id: st.activeAssetId ?? undefined,
    dossier_id: st.activeDossierId ?? undefined,
  };
}

function sanitizeLegacyJargon(text: string): string {
  return text.replace(
    /\u4e00\u6e90\u4e09\u7aef(?:\u521b\u4f5c|\u65d7\u8230\u5de5\u574a|\u6218\u5f79)?/g,
    '工作台与全案生成',
  );
}

export function normalizeParityRows(rawPayload: unknown): ParityStudioRow[] {
  const obj =
    rawPayload && typeof rawPayload === 'object'
      ? (rawPayload as Record<string, unknown>)
      : null;
  const rawList = Array.isArray(rawPayload)
    ? rawPayload
    : Array.isArray(obj?.studios)
      ? obj.studios
      : Array.isArray(obj?.matrix)
        ? obj.matrix
        : Array.isArray(obj?.rows)
          ? obj.rows
          : Array.isArray(obj?.items)
            ? obj.items
            : [];

  if (!rawList.length) return CANONICAL_PARITY_MATRIX;

  const byKey = new Map<StudioKey, ParityStudioRow>();
  for (const row of CANONICAL_PARITY_MATRIX) {
    byKey.set(row.studio_key, row);
  }

  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const key = resolveStudioKey(
      rec.studio_key || rec.studio || rec.view || rec.key || rec.id,
    );
    if (!key) continue;
    const fallback = byKey.get(key)!;

    const rawOps =
      rec.manual_operations ||
      rec.human_operations ||
      rec.ui_operations ||
      rec.manual_actions ||
      rec.operations;
    const manualOps: string[] =
      key === 'trinity'
        ? fallback.manual_operations
        : Array.isArray(rawOps)
          ? rawOps
              .map((op) => {
                if (typeof op === 'string') return sanitizeLegacyJargon(stripEmojis(op));
                if (op && typeof op === 'object') {
                  const o = op as Record<string, unknown>;
                  return sanitizeLegacyJargon(
                    stripEmojis(o.label || o.manual_action || o.operation || o.name || ''),
                  );
                }
                return '';
              })
              .filter(Boolean)
          : fallback.manual_operations;

    const rawTools =
      rec.ai_tools || rec.tools || rec.mapped_tools || rec.tool_names;
    const aiTools: string[] = Array.isArray(rawTools)
      ? rawTools
          .map((t) => {
            if (typeof t === 'string') return t.trim();
            if (t && typeof t === 'object') {
              return String((t as Record<string, unknown>).name || '').trim();
            }
            return '';
          })
          .filter(Boolean)
      : fallback.ai_tools;

    const prompt = sanitizeLegacyJargon(
      stripEmojis(
        rec.sample_prompt ||
          rec.example_prompt ||
          rec.try_prompt ||
          rec.quick_prompt ||
          fallback.sample_prompt,
      ),
    );

    byKey.set(key, {
      studio_key: key,
      studio_label:
        key === 'trinity'
          ? '工作台与全案生成'
          : STUDIO_LABELS[key] ||
            sanitizeLegacyJargon(
              stripEmojis(rec.studio_label || rec.label || rec.name || fallback.studio_label),
            ),
      group_label: STUDIO_GROUP_LABEL_BY_KEY[key] || fallback.group_label,
      manual_operations: manualOps.length > 0 ? manualOps : fallback.manual_operations,
      ai_tools: aiTools.length > 0 ? aiTools : fallback.ai_tools,
      coverage_pct: Number(rec.coverage_pct ?? 100),
      sample_prompt: prompt || fallback.sample_prompt,
    });
  }

  return CANONICAL_PARITY_MATRIX.map((c) => byKey.get(c.studio_key) || c);
}
