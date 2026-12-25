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
    label: '工作台',
    shortDesc: '今日热点速览、快捷新建创作、最近草稿箱与待发布进度',
    group: 'creation',
    compactCore: true,
    keywords: 'workbench trinity 工作台 首页 概览 草稿箱 热点 快捷新建',
  },
  {
    key: 'radar',
    label: '全网热榜',
    shortDesc: '抖音/B站/知乎/小红书实时热搜与对标账号订阅',
    group: 'discovery',
    compactCore: true,
    keywords: 'radar rss 全网热榜 热点 热搜 订阅 抖音 B站 知乎 小红书',
  },
  {
    key: 'aihot',
    label: 'AI 资讯',
    shortDesc: '前沿 AI 科技动态精选与日报周报',
    group: 'discovery',
    compactCore: true,
    keywords: 'aihot AI 资讯 科技 动态 日报 周报 精选 榜单',
  },
  {
    key: 'replicator',
    label: '爆款复制',
    shortDesc: '提取公众号、小红书、抖音、B站爆款基因，一键借骨换肉生成四平台高原创成品',
    group: 'discovery',
    compactCore: true,
    keywords: 'replicator 爆款复制 爆款拆解 小红书 公众号 抖音 B站 借骨换肉 图卡 原创度',
  },
  {
    key: 'harvester',
    label: '视频下载',
    shortDesc: '全平台视频链接解析下载与免版权空镜库',
    group: 'discovery',
    compactCore: true,
    keywords: 'harvester ytdlp broll 视频下载 链接解析 免版权 空镜 素材',
  },
  {
    key: 'extractor',
    label: '视频去水印',
    shortDesc: '视频去水印、字幕提取与音频分离',
    group: 'discovery',
    compactCore: false,
    keywords: 'extractor 视频去水印 字幕提取 音频分离 素材清理',
  },
  {
    key: 'editorial',
    label: '公众号写作',
    shortDesc: 'AI 辅助写稿、14 套微信排版主题与配图卡片',
    group: 'craft',
    compactCore: true,
    keywords: 'editorial 公众号写作 微信排版 写文章 主题 配图 小红书卡片',
  },
  {
    key: 'omnicut',
    label: '视频剪辑',
    shortDesc: '多轨时间轴视频剪辑、字幕配音与剪映草稿导出',
    group: 'craft',
    compactCore: true,
    keywords: 'omnicut nle 视频剪辑 时间轴 字幕 配音 剪映 多轨',
  },
  {
    key: 'video',
    label: '一键成片',
    shortDesc: '输入文案自动配音生成抖音短视频、B站长视频与播客',
    group: 'craft',
    compactCore: false,
    keywords: 'video podcast 一键成片 做视频 短视频 长视频 播客 自动配音',
  },
  {
    key: 'publisher',
    label: '一键发布',
    shortDesc: '公众号/抖音/视频号/B站/小红书格式检查与一键发布',
    group: 'distribution',
    compactCore: true,
    keywords: 'publisher 一键发布 格式检查 合规 标题 五平台 分发',
  },
  {
    key: 'calendar',
    label: '发布日历',
    shortDesc: '内容发布排期看板与定时自动任务',
    group: 'distribution',
    compactCore: false,
    keywords: 'calendar kanban cron 发布日历 排期 看板 定时任务',
  },
  {
    key: 'agent',
    label: 'AI 智能体',
    shortDesc: '多智能体协作、业务数据模型与全站工具库',
    group: 'distribution',
    compactCore: true,
    keywords: 'agent AI 智能体 协作 业务模型 工具库 技能 mcp',
  },
  {
    key: 'autopilot',
    label: '批量生成',
    shortDesc: '全自动批量图文与视频流水线',
    group: 'distribution',
    compactCore: false,
    keywords: 'autopilot 批量生成 自动 流水线 图文 视频',
  },
  {
    key: 'connectors',
    label: '插件中心',
    shortDesc: '连接 Dify、ComfyUI、CosyVoice 等 16 款外部工具',
    group: 'distribution',
    compactCore: false,
    keywords: 'connectors 插件中心 dify n8n comfyui cosyvoice postiz 外部工具',
  },
  {
    key: 'settings',
    label: '设置',
    shortDesc: '大模型 API、账号人设与桌面端配置',
    group: 'distribution',
    compactCore: true,
    keywords: 'settings 设置 大模型 API 账号人设 桌面端 配置',
  },
];

export const STUDIO_GROUPS: Array<{
  id: StudioNavItemMeta['group'];
  label: string;
}> = [
  { id: 'creation', label: '开始' },
  { id: 'discovery', label: '找选题与素材' },
  { id: 'craft', label: '写文章与剪视频' },
  { id: 'distribution', label: '发布与工具' },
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

export function resolveStudioHash(rawHash: string): StudioKey | null {
  const clean = (rawHash || '').replace(/^#/, '').trim().toLowerCase();
  if (!clean) return null;
  if (clean === 'workbench') return 'trinity';
  return isStudioKey(clean) ? clean : null;
}

function readInitialStudio(): StudioKey {
  if (typeof window === 'undefined') return 'trinity';
  return resolveStudioHash(window.location.hash || '') || 'trinity';
}

function readInitialDensity(_initialStudio: StudioKey): NavDensity {
  if (typeof window === 'undefined') return 'full';
  try {
    const saved = window.localStorage.getItem('omnimedia_nav_density_v6');
    if (saved === 'full' || saved === 'compact') return saved;
  } catch {
    // ignore storage errors
  }
  return 'full';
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

    if (typeof window !== 'undefined') {
      const currentRaw = (window.location.hash || '').replace(/^#/, '').trim().toLowerCase();
      const targetHash = view === 'trinity' ? '#workbench' : `#${view}`;
      const alreadyMatching =
        view === 'trinity'
          ? currentRaw === 'workbench' || currentRaw === 'trinity'
          : currentRaw === view;
      if (!alreadyMatching) {
        window.history.replaceState(null, '', targetHash);
      }
    }
  },

  setNavDensity: (density) => {
    set({ navDensity: density });
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem('omnimedia_nav_density_v6', density);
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
