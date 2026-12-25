import { create } from 'zustand';
import { api } from '@/lib/api';
import { stripEmojis } from '@/lib/runtime';
import type {
  CopilotQueuedPrompt,
  ExecutionMode,
  NavDensity,
  OverviewStats,
  StudioKey,
  SystemHealth,
  TopicMeta,
  ViewNavigationPayload,
} from '@/types/models';

export interface StudioNavItemMeta {
  key: StudioKey;
  label: string;
  shortDesc: string;
  group: 'creation' | 'discovery' | 'craft' | 'distribution';
  compactCore: boolean;
  keywords: string;
}

export const STUDIO_REGISTRY: StudioNavItemMeta[] = [
  {
    key: 'trinity',
    label: '一源三端创作',
    shortDesc: '对标热点立项，同步生成公众号深文、抖音 9:16 短视频与 B站 16:9 长视频',
    group: 'creation',
    compactCore: true,
    keywords: 'trinity 一源三端 创作 公众号 抖音 B站 对标 立项',
  },
  {
    key: 'omnicut',
    label: '时间轴剪辑',
    shortDesc: 'OmniCut 五轨关键帧非线性剪辑台、转场调色与剪映草稿直出',
    group: 'creation',
    compactCore: true,
    keywords: 'omnicut nle 剪辑 时间轴 关键帧 剪映 多轨',
  },
  {
    key: 'autopilot',
    label: '批量工作流',
    shortDesc: '五阶段全链路流水线自动生成图文、成片、播客与多端发布包',
    group: 'creation',
    compactCore: false,
    keywords: 'autopilot 批量 工作流 自动 流水线',
  },
  {
    key: 'agent',
    label: 'Agent 编排',
    shortDesc: '多智能体 DAG 节点画布、ReAct 工具调用对话、Tool 与 Skill 注册表',
    group: 'creation',
    compactCore: true,
    keywords: 'agent reactflow dify 智能体 编排 工具 skill mcp',
  },
  {
    key: 'calendar',
    label: '排期日历',
    shortDesc: '五阶段拖拽内容排期看板与 Cron 定时触发规则',
    group: 'creation',
    compactCore: true,
    keywords: 'calendar kanban cron 排期 日历 看板 定时',
  },
  {
    key: 'radar',
    label: '热点与订阅',
    shortDesc: '16 平台实时热榜、创作者 RSS 订阅池与纯净正文抽取',
    group: 'discovery',
    compactCore: true,
    keywords: 'radar rss 热榜 热点 订阅 纯净阅读 抓取',
  },
  {
    key: 'aihot',
    label: 'AI 情报流',
    shortDesc: '双维度评分精选流、热点聚类、日周月刊编译与评测榜单',
    group: 'discovery',
    compactCore: false,
    keywords: 'aihot 情报 日报 周报 聚类 selectbench 榜单',
  },
  {
    key: 'harvester',
    label: '视频素材库',
    shortDesc: '多平台无水印视频解析下载、B-Roll 检索与智能镜头切片',
    group: 'discovery',
    compactCore: false,
    keywords: 'harvester ytdlp broll 视频下载 素材 镜头切片',
  },
  {
    key: 'replicator',
    label: '爆款拆解',
    shortDesc: '选题档案库、爆款视频分镜/长文结构拆解、改写克隆与原创度审计',
    group: 'discovery',
    compactCore: false,
    keywords: 'replicator 爆款 拆解 档案 原创度 克隆',
  },
  {
    key: 'extractor',
    label: '去水印精修',
    shortDesc: '素材提取、B站热门直选、FFmpeg 去水印精修与 dHash 去重校验',
    group: 'discovery',
    compactCore: false,
    keywords: 'extractor 去水印 去重 dhash bilibili 素材精修',
  },
  {
    key: 'editorial',
    label: '公众号排版',
    shortDesc: '375px 公众号实时预览、多套内联主题、数据图表与小红书 3:4 卡片切片',
    group: 'craft',
    compactCore: false,
    keywords: 'editorial 公众号 排版 375px 主题 图表 小红书卡片 hkr',
  },
  {
    key: 'video',
    label: '视频与播客',
    shortDesc: 'AI 视频制片、数字人画中画 PiP、阿泽×知夏双人播客与剪映工程导出',
    group: 'craft',
    compactCore: false,
    keywords: 'video podcast 播客 视频 数字人 pip 阿泽 知夏 剪映',
  },
  {
    key: 'publisher',
    label: '多端分发',
    shortDesc: '五平台规范校验、敏感词合规修复、标题 A/B 点击率评分与发布包导出',
    group: 'distribution',
    compactCore: false,
    keywords: 'publisher 合规 分发 发布 标题 ab ctr 五平台 cookie',
  },
  {
    key: 'connectors',
    label: '开源接入点',
    shortDesc: '16 个旗舰开源引擎连接器（Dify / n8n / ComfyUI / CosyVoice / Postiz）',
    group: 'distribution',
    compactCore: false,
    keywords: 'connectors dify n8n comfyui cosyvoice postiz 开源 接入点',
  },
  {
    key: 'settings',
    label: '系统设置',
    shortDesc: 'LLM 模型路由配置、创作者人设经历库、架构监控与桌面端运行环境',
    group: 'distribution',
    compactCore: true,
    keywords: 'settings 设置 模型 人设 架构 桌面端 electron',
  },
];

export const STUDIO_GROUPS: Array<{
  id: StudioNavItemMeta['group'];
  label: string;
}> = [
  { id: 'creation', label: '创作与编排' },
  { id: 'discovery', label: '发现与素材' },
  { id: 'craft', label: '精修工坊' },
  { id: 'distribution', label: '分发与系统' },
];

export const STUDIO_LABELS: Record<StudioKey, string> = STUDIO_REGISTRY.reduce(
  (acc, item) => {
    acc[item.key] = item.label;
    return acc;
  },
  {} as Record<StudioKey, string>,
);

export const COMPACT_STUDIO_KEYS = new Set<StudioKey>(
  STUDIO_REGISTRY.filter((i) => i.compactCore).map((i) => i.key),
);

const VALID_STUDIOS = new Set<string>(STUDIO_REGISTRY.map((i) => i.key));

export function isStudioKey(val: unknown): val is StudioKey {
  return typeof val === 'string' && VALID_STUDIOS.has(val);
}

function readInitialStudio(): StudioKey {
  if (typeof window === 'undefined') return 'trinity';
  const raw = (window.location.hash || '').replace(/^#/, '').trim();
  return isStudioKey(raw) ? raw : 'trinity';
}

function readInitialDensity(initialStudio: StudioKey): NavDensity {
  if (!COMPACT_STUDIO_KEYS.has(initialStudio)) return 'full';
  if (typeof window === 'undefined') return 'compact';
  try {
    const saved = window.localStorage.getItem('omnimedia_nav_density');
    if (saved === 'full' || saved === 'compact') return saved;
    const legacy = window.localStorage.getItem('omnimedia_nav_mode');
    if (legacy === 'pro') return 'full';
  } catch {
    // ignore storage errors
  }
  return 'compact';
}

const DEFAULT_OVERVIEW: OverviewStats = {
  ai_selected: 0,
  ai_total: 0,
  trends: 0,
  dossiers: 0,
  assets: 0,
  articles: 0,
  videos: 0,
  jobs: 0,
  autopilot_runs: 0,
  calendar_items: 0,
  subscriptions: 0,
};

export interface StudioStoreState {
  activeStudio: StudioKey;
  activeView: StudioKey;
  lastTraditionalStudio: StudioKey;
  navDensity: NavDensity;
  executionMode: ExecutionMode;
  activeTopic: string;
  activeTopicMeta: TopicMeta | null;
  activeCampaignId: string | number | null;
  activeNleProjectId: string | number | null;
  activeDossierId: string | number | null;
  activeDossierTitle: string;
  activeArticleId: string | number | null;
  activeVideoId: string | number | null;
  activeAssetId: string | number | null;
  viewPayload: ViewNavigationPayload | null;
  overviewStats: OverviewStats;
  health: SystemHealth | null;
  healthOnline: boolean;
  cmdOpen: boolean;
  mobileSidebarOpen: boolean;
  copilotOpen: boolean;
  copilotQueuedPrompt: CopilotQueuedPrompt | null;
  copilotEntityRefs: string[];
  harnessDriver: string;
  harnessPermissionMode: string;
  syncVersion: number;

  navigateTo: (view: StudioKey, payload?: ViewNavigationPayload | null) => void;
  setNavDensity: (density: NavDensity) => void;
  toggleNavDensity: () => NavDensity;
  setExecutionMode: (mode: ExecutionMode) => void;
  setActiveTopic: (topic: string, meta?: TopicMeta | null) => void;
  setActiveCampaignId: (id: string | number | null) => void;
  setActiveNleProjectId: (id: string | number | null) => void;
  setActiveDossier: (id: string | number | null, title?: string) => void;
  setActiveArticleId: (id: string | number | null) => void;
  setActiveVideoId: (id: string | number | null) => void;
  setActiveAssetId: (id: string | number | null) => void;
  setCmdOpen: (open: boolean) => void;
  setMobileSidebarOpen: (open: boolean) => void;
  setCopilotOpen: (open: boolean) => void;
  toggleCopilot: () => boolean;
  setHarnessDriver: (driverId: string) => void;
  setHarnessPermissionMode: (mode: string) => void;
  addCopilotEntityRef: (ref: string, openDrawer?: boolean) => void;
  removeCopilotEntityRef: (ref: string) => void;
  clearCopilotEntityRefs: () => void;
  queueCopilotPrompt: (
    prompt: string,
    autoRun?: boolean,
    engine?: 'react' | 'super',
    entityRefs?: string[],
  ) => void;
  clearCopilotQueuedPrompt: () => void;
  bumpSyncVersion: () => void;
  refreshOverview: () => Promise<void>;
  checkHealth: () => Promise<void>;
}

const initialStudio = readInitialStudio();
const initialDensity = readInitialDensity(initialStudio);

export const useStudioStore = create<StudioStoreState>((set, get) => ({
  activeStudio: initialStudio,
  activeView: initialStudio,
  lastTraditionalStudio: initialStudio === 'agent' ? 'trinity' : initialStudio,
  navDensity: initialDensity,
  executionMode: initialStudio === 'agent' ? 'agent' : 'traditional',
  activeTopic: '',
  activeTopicMeta: null,
  activeCampaignId: 1,
  activeNleProjectId: 1,
  activeDossierId: null,
  activeDossierTitle: '',
  activeArticleId: null,
  activeVideoId: null,
  activeAssetId: null,
  viewPayload: null,
  overviewStats: { ...DEFAULT_OVERVIEW },
  health: null,
  healthOnline: true,
  cmdOpen: false,
  mobileSidebarOpen: false,
  copilotOpen: true,
  copilotQueuedPrompt: null,
  copilotEntityRefs: [],
  harnessDriver: 'auto',
  harnessPermissionMode: 'auto_approve',
  syncVersion: 0,

  navigateTo: (view, payload = null) => {
    if (!isStudioKey(view)) return;
    const state = get();
    const nextDensity: NavDensity =
      !COMPACT_STUDIO_KEYS.has(view) && state.navDensity === 'compact'
        ? 'full'
        : state.navDensity;
    const nextMode: ExecutionMode = view === 'agent' ? 'agent' : 'traditional';
    const nextLastTraditional =
      view !== 'agent' ? view : state.lastTraditionalStudio || 'trinity';
    const nextTopic =
      payload && typeof payload.topic === 'string' && payload.topic.trim()
        ? stripEmojis(payload.topic)
        : state.activeTopic;

    const nextCampaignId =
      payload?.campaign_id !== undefined ? payload.campaign_id : state.activeCampaignId;
    const nextArticleId =
      payload?.article_id !== undefined ? payload.article_id : state.activeArticleId;
    const nextNleProjectId =
      view === 'omnicut' && payload?.project_id !== undefined
        ? payload.project_id
        : state.activeNleProjectId;
    const nextVideoId =
      view === 'video' && payload?.project_id !== undefined
        ? payload.project_id
        : state.activeVideoId;
    const nextAssetId =
      payload?.asset_id !== undefined ? payload.asset_id : state.activeAssetId;
    const nextDossierId =
      payload?.dossier_id !== undefined ? payload.dossier_id : state.activeDossierId;

    set({
      activeStudio: view,
      activeView: view,
      lastTraditionalStudio: nextLastTraditional,
      navDensity: nextDensity,
      executionMode: nextMode,
      activeTopic: nextTopic,
      activeCampaignId: nextCampaignId,
      activeArticleId: nextArticleId,
      activeNleProjectId: nextNleProjectId,
      activeVideoId: nextVideoId,
      activeAssetId: nextAssetId,
      activeDossierId: nextDossierId,
      viewPayload: payload,
      mobileSidebarOpen: false,
    });

    if (typeof window !== 'undefined' && window.location.hash !== `#${view}`) {
      window.history.replaceState(null, '', `#${view}`);
    }
  },

  setNavDensity: (density) => {
    set({ navDensity: density });
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem('omnimedia_nav_density', density);
        window.localStorage.setItem('omnimedia_nav_mode', density === 'full' ? 'pro' : 'lite');
      } catch {
        // ignore
      }
    }
  },

  toggleNavDensity: () => {
    const next: NavDensity = get().navDensity === 'compact' ? 'full' : 'compact';
    get().setNavDensity(next);
    return next;
  },

  setExecutionMode: (mode) => {
    const state = get();
    if (mode === 'agent') {
      state.navigateTo('agent', {
        tab: 'super',
        topic: state.activeTopic || undefined,
      });
    } else {
      state.navigateTo(state.lastTraditionalStudio || 'trinity');
    }
  },

  setActiveTopic: (topic, meta = null) => {
    set({
      activeTopic: stripEmojis(topic),
      activeTopicMeta: meta,
    });
  },

  setActiveCampaignId: (id) => set({ activeCampaignId: id }),
  setActiveNleProjectId: (id) => set({ activeNleProjectId: id }),

  setActiveDossier: (id, title = '') => {
    set({
      activeDossierId: id,
      activeDossierTitle: stripEmojis(title),
    });
  },

  setActiveArticleId: (id) => set({ activeArticleId: id }),
  setActiveVideoId: (id) => set({ activeVideoId: id }),
  setActiveAssetId: (id) => set({ activeAssetId: id }),
  setCmdOpen: (open) => set({ cmdOpen: open }),
  setMobileSidebarOpen: (open) => set({ mobileSidebarOpen: open }),

  setCopilotOpen: (open) => set({ copilotOpen: open }),

  toggleCopilot: () => {
    const next = !get().copilotOpen;
    set({ copilotOpen: next });
    return next;
  },

  setHarnessDriver: (driverId) => set({ harnessDriver: driverId || 'auto' }),

  setHarnessPermissionMode: (mode) => set({ harnessPermissionMode: mode || 'auto_approve' }),

  addCopilotEntityRef: (ref, openDrawer = true) => {
    const cleanRef = String(ref || '').trim();
    if (!cleanRef) return;
    const normalized = cleanRef.startsWith('@') ? cleanRef : `@${cleanRef}`;
    set((s) => ({
      copilotOpen: openDrawer ? true : s.copilotOpen,
      copilotEntityRefs: s.copilotEntityRefs.includes(normalized)
        ? s.copilotEntityRefs
        : [...s.copilotEntityRefs, normalized],
    }));
  },

  removeCopilotEntityRef: (ref) => {
    const cleanRef = String(ref || '').trim();
    set((s) => ({
      copilotEntityRefs: s.copilotEntityRefs.filter((r) => r !== cleanRef),
    }));
  },

  clearCopilotEntityRefs: () => set({ copilotEntityRefs: [] }),

  queueCopilotPrompt: (prompt, autoRun = true, engine, entityRefs) => {
    const clean = stripEmojis(prompt);
    if (!clean) return;
    set((s) => {
      const mergedRefs =
        Array.isArray(entityRefs) && entityRefs.length > 0
          ? Array.from(
              new Set([
                ...s.copilotEntityRefs,
                ...entityRefs.map((r) => (r.startsWith('@') ? r : `@${r}`)),
              ]),
            )
          : s.copilotEntityRefs;
      return {
        copilotOpen: true,
        copilotEntityRefs: mergedRefs,
        copilotQueuedPrompt: {
          id: Date.now(),
          prompt: clean,
          autoRun,
          engine,
          entityRefs: mergedRefs,
        },
      };
    });
  },

  clearCopilotQueuedPrompt: () => set({ copilotQueuedPrompt: null }),

  bumpSyncVersion: () => set((s) => ({ syncVersion: s.syncVersion + 1 })),

  refreshOverview: async () => {
    try {
      const ov = await api.system.overview();
      if (ov && typeof ov === 'object') {
        const merged: OverviewStats = {
          ai_selected: Number(ov.ai_selected ?? ov.ai_items_selected ?? 0),
          ai_total: Number(ov.ai_total ?? ov.ai_items_total ?? 0),
          trends: Number(ov.trends ?? ov.omni_trends ?? 0),
          dossiers: Number(ov.dossiers ?? ov.topic_dossiers ?? 0),
          assets: Number(ov.assets ?? ov.media_assets ?? 0),
          articles: Number(ov.articles ?? 0),
          videos: Number(ov.videos ?? ov.video_projects ?? 0),
          jobs: Number(ov.jobs ?? ov.publish_jobs ?? 0),
          autopilot_runs: Number(ov.autopilot_runs ?? 0),
          calendar_items: Number(ov.calendar_items ?? ov.content_calendar ?? 0),
          subscriptions: Number(ov.subscriptions ?? ov.creator_subscriptions ?? 0),
        };
        set({ overviewStats: merged });
      }
    } catch {
      // keep existing stats when offline
    }
  },

  checkHealth: async () => {
    try {
      const h = await api.system.health();
      set({
        health: h,
        healthOnline: Boolean(h && (h.status === 'ok' || h.ok !== false)),
      });
    } catch {
      set({ healthOnline: false });
    }
  },
}));
