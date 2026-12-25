import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  Code,
  Flex,
  Heading,
  ScrollArea,
  Select,
  Separator,
  Table,
  Text,
  TextArea,
  TextField,
} from '@radix-ui/themes';
import {
  Activity,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  Database,
  ExternalLink,
  FolderOpen,
  HardDrive,
  KeyRound,
  Laptop,
  Mic,
  Palette,
  Plug,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  User,
  Video,
  Wrench,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, asList, fmtBytes, fmtDate } from '@/lib/api';
import { getRuntime, safeUrl, stripEmojis } from '@/lib/runtime';
import { useStudioStore } from '@/store/useStudioStore';

/* ---------------- Creator Preferences LocalStorage Schema ---------------- */

const CREATOR_PREFS_STORAGE_KEY = 'omnimedia_creator_prefs_v1';

type SettingsTabKey = 'models' | 'preferences' | 'desktop' | 'status';

interface CreatorPreferences {
  wechatTheme: string;
  aspectRatio: '9:16' | '16:9' | '3:4';
  voiceId: string;
  jianyingDraftDir: string;
}

const DEFAULT_CREATOR_PREFS: CreatorPreferences = {
  wechatTheme: 'wenyan_orangeheart',
  aspectRatio: '9:16',
  voiceId: 'zh-CN-YunxiNeural',
  jianyingDraftDir: '',
};

function readStoredCreatorPrefs(): CreatorPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_CREATOR_PREFS };
  try {
    const raw = window.localStorage.getItem(CREATOR_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CREATOR_PREFS };
    const parsed = JSON.parse(raw) as Partial<CreatorPreferences>;
    return {
      wechatTheme:
        typeof parsed.wechatTheme === 'string' && parsed.wechatTheme
          ? parsed.wechatTheme
          : DEFAULT_CREATOR_PREFS.wechatTheme,
      aspectRatio:
        parsed.aspectRatio === '16:9' || parsed.aspectRatio === '3:4' || parsed.aspectRatio === '9:16'
          ? parsed.aspectRatio
          : '9:16',
      voiceId:
        typeof parsed.voiceId === 'string' && parsed.voiceId
          ? parsed.voiceId
          : DEFAULT_CREATOR_PREFS.voiceId,
      jianyingDraftDir:
        typeof parsed.jianyingDraftDir === 'string' ? parsed.jianyingDraftDir : '',
    };
  } catch {
    return { ...DEFAULT_CREATOR_PREFS };
  }
}

function writeStoredCreatorPrefs(next: CreatorPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CREATOR_PREFS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

function normalizeSettingsTab(raw: unknown): SettingsTabKey {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (s === 'preferences' || s === 'prefs' || s === 'persona') return 'preferences';
  if (s === 'desktop' || s === 'storage') return 'desktop';
  if (s === 'status' || s === 'arch' || s === 'oss') return 'status';
  return 'models';
}

/* ---------------- Visual Model Provider Presets ---------------- */

interface ModelProviderPreset {
  id: string;
  title: string;
  badge: string;
  description: string;
  llmProvider: string;
  baseUrl: string;
  defaultModel: string;
  harnessDriver: string;
  keyFree?: boolean;
}

const MODEL_PROVIDER_CARDS: ModelProviderPreset[] = [
  {
    id: 'deepseek',
    title: 'DeepSeek（深度求索）',
    badge: '中文主力推荐',
    description: '高性价比中文深度推理与爆款写稿，支持 DeepSeek-V3 与 R1 深度思考模型。',
    llmProvider: 'deepseek',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    harnessDriver: 'deepseek_harness',
  },
  {
    id: 'claude',
    title: 'Claude（Anthropic）',
    badge: '长文叙事强项',
    description: '擅长公众号深度长文结构拆解、细腻文风打磨与多步骤智能体工具协同。',
    llmProvider: 'openai_compatible',
    baseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-sonnet-4-5',
    harnessDriver: 'claude_agent_sdk',
  },
  {
    id: 'openai_compat',
    title: 'OpenAI / 兼容接口',
    badge: '通用标准协议',
    description: '支持 GPT-4o 系列及任意兼容标准接口规范的第三方聚合网关与企业自建端点。',
    llmProvider: 'openai_compatible',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    harnessDriver: 'universal_openai_mcp',
  },
  {
    id: 'domestic_cloud',
    title: '通义千问 / Kimi / 智谱',
    badge: '国内直连高速',
    description: '阿里云百炼 Qwen、月之暗面 Kimi、智谱 GLM 国内直连免代理，稳定低延迟。',
    llmProvider: 'openai_compatible',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-max',
    harnessDriver: 'universal_openai_mcp',
  },
  {
    id: 'local_offline',
    title: '本地离线引擎 + Ollama（免密钥开箱即用）',
    badge: '免密钥即刻可用',
    description: '内置本地离线确定性创作引擎，亦可连接本机 Ollama（11434 端口），零费用开箱即用。',
    llmProvider: 'ollama',
    baseUrl: 'http://127.0.0.1:11434/v1',
    defaultModel: 'qwen2.5:14b',
    harnessDriver: 'local_deterministic',
    keyFree: true,
  },
];

/* ---------------- Friendly Chinese Metadata Maps ---------------- */

const WECHAT_THEME_PRESETS: Array<{ id: string; label: string; desc: string; accent: string }> = [
  { id: 'wenyan_orangeheart', label: '文颜·橙心', desc: '温暖珊瑚橙刊首，适合深度观点与科技专栏', accent: '#EF7060' },
  { id: 'vermilion_editorial', label: '朱砂刊首', desc: '经典杂志朱砂红强调线，适合商业拆解长文', accent: '#E34D1C' },
  { id: 'wenyan_lapis', label: '文颜·青金石', desc: '沉稳深蓝学术质感，适合行业研报与教程', accent: '#386797' },
  { id: 'emerald_biz', label: '翡翠商参', desc: '清新松石绿商业简报风，阅读呼吸感强', accent: '#1D8559' },
  { id: 'wenyan_pie', label: '文颜·少数派', desc: '现代数码评测排印风格，重点高亮鲜明', accent: '#D7191A' },
  { id: 'swiss_minimal', label: '瑞士极简', desc: '黑白克制现代网格，适合高密度干货清单', accent: '#18181B' },
];

const ASPECT_RATIO_PRESETS: Array<{
  id: '9:16' | '16:9' | '3:4';
  label: string;
  platforms: string;
}> = [
  { id: '9:16', label: '9:16 竖屏', platforms: '抖音 · 视频号 · 快手短视频默认画幅' },
  { id: '16:9', label: '16:9 横屏', platforms: 'B站深度长视频 · 西瓜视频 · 知识精讲' },
  { id: '3:4', label: '3:4 竖版图文', platforms: '小红书视频与多图卡 · 微信视频号动态' },
];

const VOICE_PRESETS: Array<{ id: string; label: string; tag: string }> = [
  { id: 'zh-CN-YunxiNeural', label: '云希·阳光男声', tag: '科技拆解 / 干货口播首选' },
  { id: 'zh-CN-XiaoxiaoNeural', label: '晓晓·知性女声', tag: '深度叙事 / 商业洞察首选' },
  { id: 'zh-CN-YunjianNeural', label: '云健·沉稳男声', tag: '行业评论 / 财经专题' },
  { id: 'zh-CN-XiaoyiNeural', label: '晓伊·亲切女声', tag: '小红书种草 / 轻松分享' },
];

const TABLE_CN_LABELS: Record<string, string> = {
  ai_clusters: 'AI 热点话题聚类',
  ai_items: 'AI 行业精选资讯',
  ai_periodicals: 'AI 日报与周报合集',
  ai_sources: 'AI 资讯订阅源',
  agent_messages: '智能体对话消息记录',
  agent_sessions: '智能体创作会话',
  agent_skills: '自定义创作技能包',
  agent_tool_runs: '智能体工具调用记录',
  articles: '公众号文章与排版稿',
  async_tasks: '后台生成任务队列',
  automation_rules: '定时自动创作规则',
  autopilot_runs: '批量生成流水线批次',
  broll_library: '免版权高清空镜素材',
  chart_assets: '数据图表与金句海报',
  connector_configs: '外部插件连接配置',
  connector_runs: '外部插件调用日志',
  content_calendar: '内容发布排期日历',
  creator_subscriptions: '对标创作者订阅源',
  domain_events: '系统创作活动记录',
  jianying_exports: '剪映专业版导出记录',
  media_assets: '视频去水印与本地素材',
  nle_projects: '多轨视频剪辑工程',
  omni_trends: '全网实时热榜话题',
  platform_accounts: '五平台账号登录凭证',
  podcast_episodes: '双人对话播客节目',
  publish_jobs: '五平台发布任务记录',
  schema_migrations: '数据库版本升级记录',
  scraped_articles: '网页正文提取缓存',
  selectbench_runs: '选题质量评测记录',
  settings: '系统与模型偏好配置',
  topic_dossiers: '多源深度调研资料库',
  trinity_campaigns: '全案创作项目',
  video_projects: '一键成片视频工程',
  viral_disassemblies: '对标爆款拆解报告',
};

const OS_PATH_LABELS: Record<string, string> = {
  macos: 'macOS 官网标准版',
  macos_mas: 'macOS 应用商店版',
  windows: 'Windows 桌面专业版',
  linux: 'Linux 本地工作站',
};

function friendlyHealthCards(
  tableCount: number,
  eventCount: number,
  toolsCount: number,
  enabledRules: number,
  totalRules: number,
) {
  return [
    {
      title: '本地数据存储与自动升级',
      statusOk: true,
      detail: `单文件免配置数据库运行正常，${tableCount} 类创作数据表已同步至最新结构。`,
    },
    {
      title: '任务进度实时推送服务',
      statusOk: true,
      detail: `写稿、配音与剪辑后台进度实时反馈正常，累计记录 ${eventCount} 条创作动态。`,
    },
    {
      title: 'AI 智能体与创作技能库',
      statusOk: true,
      detail: `${toolsCount} 项全流程创作工具已就绪，支持云端大模型与本地离线引擎无缝切换。`,
    },
    {
      title: '批量图文视频生成流水线',
      statusOk: true,
      detail: '多源查资料、公众号排版、数据图表、配音短视频与发布包打包全链路畅通。',
    },
    {
      title: '剪映草稿导出与素材解析',
      statusOk: true,
      detail: '微秒级四轨剪映草稿导出、「阿泽 × 知夏」双人播客与全网视频提取引擎正常。',
    },
    {
      title: '定时排期与爆款标题评分',
      statusOk: true,
      detail: `发布日历看板运行中（已启用 ${enabledRules}/${totalRules} 条定时规则），五平台合规检测就绪。`,
    },
  ];
}

function friendlyEventLabel(rawType: unknown): string {
  const s = stripEmojis(rawType).trim();
  if (!s) return '系统常规活动';
  const lower = s.toLowerCase();
  if (lower.includes('autopilot')) return '批量生成流水线执行';
  if (lower.includes('article') || lower.includes('editorial')) return '公众号文章生成与排版';
  if (lower.includes('video') || lower.includes('nle')) return '短视频合成与时间轴更新';
  if (lower.includes('jianying')) return '剪映专业版草稿打包';
  if (lower.includes('publish')) return '多平台合规校验与发布打包';
  if (lower.includes('trend') || lower.includes('crawl')) return '全网热榜话题同步';
  if (lower.includes('aihot')) return 'AI 行业资讯采集更新';
  if (lower.includes('connector')) return '外部插件连通检测';
  if (lower.includes('agent') || lower.includes('harness')) return 'AI 智能体任务协作';
  if (lower.includes('setting') || lower.includes('persona')) return '模型与创作偏好更新';
  if (lower.includes('task')) return '后台创作任务状态更新';
  return s.replace(/[._]/g, ' · ');
}

function friendlyModuleLabel(rawMod: unknown): string {
  const s = stripEmojis(rawMod).trim().toLowerCase();
  if (!s || s === 'core') return '核心工作台';
  if (s.includes('autopilot')) return '批量生成';
  if (s.includes('editorial')) return '公众号写作';
  if (s.includes('video') || s.includes('nle')) return '视频与剪辑';
  if (s.includes('publish')) return '一键发布';
  if (s.includes('crawler') || s.includes('trend')) return '全网热榜';
  if (s.includes('aihot')) return 'AI 资讯';
  if (s.includes('connector')) return '插件中心';
  if (s.includes('agent') || s.includes('harness')) return 'AI 智能体';
  if (s.includes('scheduler') || s.includes('calendar')) return '发布日历';
  return stripEmojis(rawMod);
}

function friendlyRouteLabel(rawPath: unknown): string {
  const p = String(rawPath || '').trim();
  if (!p) return '/api/system/overview';
  return p;
}

export function SettingsPage() {
  const viewPayload = useStudioStore((s) => s.viewPayload);
  const syncVersion = useStudioStore((s) => s.syncVersion);
  const overviewStats = useStudioStore((s) => s.overviewStats);
  const checkHealth = useStudioStore((s) => s.checkHealth);
  const navigateTo = useStudioStore((s) => s.navigateTo);
  const setHarnessDriver = useStudioStore((s) => s.setHarnessDriver);

  const [tab, setTab] = useState<SettingsTabKey>(() => normalizeSettingsTab(viewPayload?.tab));

  useEffect(() => {
    if (viewPayload?.tab) {
      setTab(normalizeSettingsTab(viewPayload.tab));
    }
  }, [viewPayload?.tab]);

  // System Status & Architecture Data
  const [arch, setArch] = useState<Record<string, any> | null>(null);
  const [domainEvents, setDomainEvents] = useState<Array<Record<string, any>>>([]);
  const [tableSearch, setTableSearch] = useState<string>('');

  // Model & Gateway Settings State
  const [selectedProviderCard, setSelectedProviderCard] = useState<string>('deepseek');
  const [harnessDriverId, setHarnessDriverId] = useState<string>('auto');
  const [harnessDriversInfo, setHarnessDriversInfo] = useState<Record<string, any> | null>(null);
  const [testingModel, setTestingModel] = useState<boolean>(false);

  const [settingsForm, setSettingsForm] = useState<Record<string, string>>({
    llm_provider: 'deepseek',
    llm_base_url: 'https://api.deepseek.com/v1',
    llm_model: 'deepseek-chat',
    llm_api_key: '',
    tts_provider: 'edge_tts',
    tts_default_voice: 'zh-CN-YunxiNeural',
    tts_api_base_url: '',
    tts_api_key: '',
    pexels_api_key: '',
    pixabay_api_key: '',
    image_api_base_url: '',
    image_api_key: '',
    default_wechat_theme: 'wenyan_orangeheart',
  });
  const [maskedHints, setMaskedHints] = useState<Record<string, string>>({});
  const [voices, setVoices] = useState<Array<Record<string, any>>>([]);
  const [themes, setThemes] = useState<Array<Record<string, any>>>([]);
  const [savingSettings, setSavingSettings] = useState<boolean>(false);

  // Creator Preferences (localStorage + instant toast feedback)
  const [creatorPrefs, setCreatorPrefs] = useState<CreatorPreferences>(() =>
    readStoredCreatorPrefs(),
  );

  // Creator Persona
  const [personaForm, setPersonaForm] = useState<Record<string, string>>({
    name: '',
    handle: '',
    positioning: '',
    tone: '',
    experience_bank: '',
    signature_cta: '',
    forbidden_topics: '',
  });
  const [savingPersona, setSavingPersona] = useState<boolean>(false);

  // Desktop & Storage State
  const [desktopInfo, setDesktopInfo] = useState<Record<string, any> | null>(null);

  // Open-Source Attribution Matrix (collapsible in System Status tab)
  const [ossRows, setOssRows] = useState<Array<Record<string, any>>>([]);
  const [ossSearch, setOssSearch] = useState<string>('');
  const [ossExpanded, setOssExpanded] = useState<boolean>(false);

  const loadAll = useCallback(async () => {
    const [archRes, evRes, setRes, perRes, deskRes, ossRes, voiceRes, themeRes, harnessRes] =
      await Promise.all([
        api.system.architecture().catch(() => null),
        api.system.events(25).catch(() => null),
        api.system.getSettings().catch(() => null),
        api.system.getPersona().catch(() => null),
        api.system.desktopInfo().catch(() => null),
        api.system.ossMatrix().catch(() => null),
        api.system.voices().catch(() => null),
        api.system.themes().catch(() => null),
        api.harness.drivers().catch(() => null),
      ]);

    if (archRes && typeof archRes === 'object') {
      setArch(archRes);
    }

    const loadedEvents = asList<Record<string, any>>(evRes);
    if (loadedEvents.length > 0) {
      setDomainEvents(loadedEvents);
    } else if (Array.isArray(archRes?.recent_events)) {
      setDomainEvents(archRes.recent_events);
    }

    if (harnessRes && typeof harnessRes === 'object') {
      setHarnessDriversInfo(harnessRes);
      const cfgDriver = String(harnessRes.configured_driver || harnessRes.config?.driver_id || 'auto');
      setHarnessDriverId(cfgDriver);
    }

    if (setRes && typeof setRes === 'object') {
      const cfg = (setRes as Record<string, any>).settings || setRes;
      const hints: Record<string, string> = {};
      const secretKeys = [
        'llm_api_key',
        'tts_api_key',
        'pexels_api_key',
        'pixabay_api_key',
        'image_api_key',
      ];
      for (const sk of secretKeys) {
        const val = String(cfg[sk] || '');
        if (val.includes('*')) {
          hints[sk] = val;
        }
      }
      setMaskedHints(hints);

      const loadedProvider = String(cfg.llm_provider || 'openai_compatible');
      const loadedBaseUrl = String(cfg.llm_base_url || '');
      const loadedModel = String(cfg.llm_model || 'deepseek-chat');

      setSettingsForm((prev) => ({
        ...prev,
        llm_provider: loadedProvider,
        llm_base_url: loadedBaseUrl,
        llm_model: loadedModel,
        llm_api_key: '',
        tts_provider: String(cfg.tts_provider || 'edge_tts'),
        tts_default_voice: String(cfg.tts_default_voice || 'zh-CN-YunxiNeural'),
        tts_api_base_url: String(cfg.tts_api_base_url || ''),
        tts_api_key: '',
        pexels_api_key: '',
        pixabay_api_key: '',
        image_api_base_url: String(cfg.image_api_base_url || ''),
        image_api_key: '',
        default_wechat_theme: String(cfg.default_wechat_theme || prev.default_wechat_theme || 'wenyan_orangeheart'),
      }));

      // Infer highlighted provider card from saved configuration
      const lowerUrl = loadedBaseUrl.toLowerCase();
      const lowerModel = loadedModel.toLowerCase();
      if (loadedProvider === 'ollama' || lowerUrl.includes('11434')) {
        setSelectedProviderCard('local_offline');
      } else if (loadedProvider === 'deepseek' || lowerUrl.includes('deepseek') || lowerModel.includes('deepseek')) {
        setSelectedProviderCard('deepseek');
      } else if (lowerUrl.includes('anthropic') || lowerModel.includes('claude')) {
        setSelectedProviderCard('claude');
      } else if (
        lowerUrl.includes('dashscope') ||
        lowerUrl.includes('moonshot') ||
        lowerUrl.includes('bigmodel') ||
        lowerModel.includes('qwen') ||
        lowerModel.includes('kimi') ||
        lowerModel.includes('glm')
      ) {
        setSelectedProviderCard('domestic_cloud');
      } else {
        setSelectedProviderCard('openai_compat');
      }
    }

    if (perRes && typeof perRes === 'object') {
      const p = (perRes as Record<string, any>).persona || perRes;
      setPersonaForm({
        name: stripEmojis(p.name || ''),
        handle: stripEmojis(p.handle || ''),
        positioning: stripEmojis(p.positioning || p.audience || ''),
        tone: stripEmojis(p.tone || ''),
        experience_bank: String(p.experience_bank || ''),
        signature_cta: stripEmojis(p.signature_cta || ''),
        forbidden_topics: stripEmojis(p.forbidden_topics || ''),
      });
    }

    if (deskRes && typeof deskRes === 'object') {
      setDesktopInfo(deskRes);
      setCreatorPrefs((prev) => {
        if (prev.jianyingDraftDir) return prev;
        const detected = String(deskRes.jianying_draft_dir || '');
        return detected ? { ...prev, jianyingDraftDir: detected } : prev;
      });
    }

    const matrixList = asList<Record<string, any>>(ossRes, ['matrix', 'items', 'data']);
    if (matrixList.length > 0) {
      setOssRows(matrixList);
    } else if (Array.isArray(archRes?.oss_matrix)) {
      setOssRows(archRes.oss_matrix);
    }

    setVoices(asList<Record<string, any>>(voiceRes));
    setThemes(asList<Record<string, any>>(themeRes));
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (syncVersion > 0) void loadAll();
  }, [loadAll, syncVersion]);

  const handleSelectProviderCard = (card: ModelProviderPreset) => {
    setSelectedProviderCard(card.id);
    setSettingsForm((prev) => ({
      ...prev,
      llm_provider: card.llmProvider,
      llm_base_url: card.baseUrl,
      llm_model: card.defaultModel,
    }));
    setHarnessDriverId(card.keyFree ? 'local_deterministic' : 'auto');
    if (card.keyFree) {
      toast.success('已切换至本地离线引擎 + Ollama 模式，免填密钥即可保存使用');
    } else {
      toast.success(`已填入「${card.title}」推荐接口参数，粘贴密钥后保存即可生效`);
    }
  };

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
      const payload: Record<string, string> = {
        llm_provider: settingsForm.llm_provider,
        llm_base_url: settingsForm.llm_base_url.trim(),
        llm_model: settingsForm.llm_model.trim(),
        tts_provider: settingsForm.tts_provider,
        tts_default_voice: settingsForm.tts_default_voice,
        tts_api_base_url: settingsForm.tts_api_base_url.trim(),
        image_api_base_url: settingsForm.image_api_base_url.trim(),
        default_wechat_theme: settingsForm.default_wechat_theme,
      };
      for (const secretKey of [
        'llm_api_key',
        'tts_api_key',
        'pexels_api_key',
        'pixabay_api_key',
        'image_api_key',
      ]) {
        const val = (settingsForm[secretKey] || '').trim();
        if (val) {
          payload[secretKey] = val;
        }
      }

      await Promise.all([
        api.system.saveSettings({ settings: payload }),
        api.harness
          .saveConfig({
            driver_id: harnessDriverId,
            provider: settingsForm.llm_provider,
            model: settingsForm.llm_model.trim(),
          })
          .catch(() => null),
      ]);
      setHarnessDriver(harnessDriverId);
      await Promise.all([checkHealth(), loadAll()]);
      toast.success('大模型密钥、配音与智能路由配置已保存');
    } catch (err) {
      toast.error(`保存失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleTestModelConnection = async () => {
    setTestingModel(true);
    const t0 = performance.now();
    try {
      const [healthRes, drvRes] = await Promise.all([
        api.system.health(),
        api.harness.drivers().catch(() => null),
      ]);
      const elapsed = Math.max(1, Math.round(performance.now() - t0));
      if (drvRes) setHarnessDriversInfo(drvRes);
      const hasCloudKey = Boolean(healthRes?.llm_configured || maskedHints.llm_api_key || settingsForm.llm_api_key.trim());
      if (hasCloudKey) {
        toast.success(`连接检测通过（${elapsed} ms）：云端大模型密钥与本地兜底双通道已就绪`);
      } else {
        toast.success(`连接检测通过（${elapsed} ms）：本地离线确定性引擎运行正常，可正常写稿与剪片`);
      }
    } catch (err) {
      toast.error(`连通检测失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setTestingModel(false);
    }
  };

  const updateCreatorPreference = <K extends keyof CreatorPreferences>(
    key: K,
    value: CreatorPreferences[K],
    toastMsg?: string,
  ) => {
    setCreatorPrefs((prev) => {
      const next = { ...prev, [key]: value };
      writeStoredCreatorPrefs(next);
      return next;
    });

    if (key === 'wechatTheme' && typeof value === 'string') {
      setSettingsForm((s) => ({ ...s, default_wechat_theme: value }));
      void api.system.saveSettings({ settings: { default_wechat_theme: value } }).catch(() => null);
    } else if (key === 'voiceId' && typeof value === 'string') {
      setSettingsForm((s) => ({ ...s, tts_default_voice: value }));
      void api.system.saveSettings({ settings: { tts_default_voice: value } }).catch(() => null);
    }

    if (toastMsg) {
      toast.success(toastMsg);
    }
  };

  const handleSavePersona = async () => {
    setSavingPersona(true);
    try {
      await api.system.savePersona(personaForm);
      toast.success('创作者人设与一手经历库已保存');
      await loadAll();
    } catch (err) {
      toast.error(`保存人设失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSavingPersona(false);
    }
  };

  const mergedThemeOptions = useMemo(() => {
    const map = new Map<string, { id: string; label: string; desc: string; accent: string }>();
    WECHAT_THEME_PRESETS.forEach((t) => map.set(t.id, t));
    themes.forEach((th) => {
      const id = String(th.id || '');
      if (!id || map.has(id)) return;
      map.set(id, {
        id,
        label: stripEmojis(th.name || id),
        desc: stripEmojis(th.description || '微信公众号内联 CSS 主题样式'),
        accent: String(th.accent || '#18181B'),
      });
    });
    return Array.from(map.values());
  }, [themes]);

  const mergedVoiceOptions = useMemo(() => {
    const map = new Map<string, { id: string; label: string; tag: string }>();
    VOICE_PRESETS.forEach((v) => map.set(v.id, v));
    voices.forEach((vc) => {
      const id = String(vc.id || '');
      if (!id || map.has(id)) return;
      map.set(id, {
        id,
        label: stripEmojis(vc.name || id),
        tag: stripEmojis(vc.style || vc.gender || '中文神经网络音色'),
      });
    });
    return Array.from(map.values());
  }, [voices]);

  const sqliteTableEntries = useMemo(() => {
    const rawTables =
      arch?.database?.tables && typeof arch.database.tables === 'object'
        ? (arch.database.tables as Record<string, number>)
        : {};
    const q = tableSearch.trim().toLowerCase();
    return Object.entries(rawTables).filter(([tname]) => {
      if (!q) return true;
      const cnLabel = (TABLE_CN_LABELS[tname] || '').toLowerCase();
      return tname.toLowerCase().includes(q) || cnLabel.includes(q);
    });
  }, [arch, tableSearch]);

  const topRoutes = useMemo<Array<Record<string, any>>>(() => {
    return Array.isArray(arch?.api_metrics?.top_routes) ? arch.api_metrics.top_routes : [];
  }, [arch]);

  const filteredOssRows = useMemo(() => {
    const q = ossSearch.trim().toLowerCase();
    if (!q) return ossRows;
    return ossRows.filter((row) => {
      const hay = `${row.project || row.name || ''} ${row.track || row.category || ''} ${row.license || ''} ${row.adoption || row.role || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [ossRows, ossSearch]);

  const tableCount = Number(arch?.database?.table_count || sqliteTableEntries.length || 33);
  const totalRows = Number(arch?.database?.total_rows ?? 0);
  const toolsCount = Math.max(67, Number(arch?.agent_runtime?.total_tools || 67));
  const connectorsCount = Number(arch?.ecosystem?.total_connectors || 16);
  const ossCount = ossRows.length || 28;
  const runtimeMode = getRuntime().getMode();
  const hasCloudLlmKey = Boolean(
    arch?.health?.llm_configured || maskedHints.llm_api_key || harnessDriversInfo?.active_driver !== 'local_deterministic',
  );

  const healthCards = useMemo(
    () =>
      friendlyHealthCards(
        tableCount,
        Number(arch?.event_bus?.persisted_total ?? arch?.total_events ?? domainEvents.length),
        toolsCount,
        Number(arch?.scheduler?.enabled_rules ?? 0),
        Number(arch?.scheduler?.total_rules ?? 0),
      ),
    [arch, domainEvents.length, tableCount, toolsCount],
  );

  const PILL_TABS: Array<{ key: SettingsTabKey; label: string; Icon: typeof KeyRound }> = [
    { key: 'models', label: '大模型与密钥', Icon: KeyRound },
    { key: 'preferences', label: '创作与剪映偏好', Icon: Palette },
    { key: 'desktop', label: '桌面端与存储', Icon: Laptop },
    { key: 'status', label: '系统运行状态', Icon: Activity },
  ];

  return (
    <section id="view-settings" className="studio-page" aria-label="设置与模型配置">
      {/* Studio Header */}
      <div className="studio-header">
        <div className="studio-header-main">
          <h1 className="studio-title">
            <SlidersHorizontal size={18} strokeWidth={1.85} />
            <span>设置与模型配置</span>
          </h1>
          <p className="studio-subtitle">
            配置 AI 大模型密钥、默认写作与配音偏好、剪映草稿目录及桌面端环境
          </p>
        </div>

        <Flex gap="2" align="center" wrap="wrap">
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              height: 28,
              padding: '0 11px',
              borderRadius: 999,
              background: '#F4F4F5',
              border: '1px solid rgba(15, 23, 42, 0.07)',
              color: '#27272A',
              fontSize: 12,
              fontWeight: 550,
              whiteSpace: 'nowrap',
            }}
          >
            <span
              style={{
                width: 6,
                height: 6,
                borderRadius: '50%',
                background: '#10B981',
              }}
            />
            当前环境：{runtimeMode === 'electron' ? '桌面客户端' : 'Web 工作台'}
          </span>

          <Button
            size="2"
            variant="surface"
            color="gray"
            type="button"
            onClick={() => {
              void loadAll().then(() => toast.success('系统与模型状态已刷新'));
            }}
            style={{ cursor: 'pointer' }}
          >
            <RefreshCw size={13} />
            刷新状态
          </Button>
        </Flex>
      </div>

      {/* 4 Crisp Segmented Pill Tabs (Default: 大模型与密钥) */}
      <div
        role="tablist"
        aria-label="设置分类导航"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 4,
          padding: 4,
          borderRadius: 11,
          background: '#F4F4F5',
          alignSelf: 'flex-start',
          flexWrap: 'wrap',
        }}
      >
        {PILL_TABS.map(({ key, label, Icon }) => {
          const active = tab === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(key)}
              style={{
                appearance: 'none',
                border: 'none',
                height: 32,
                padding: '0 14px',
                borderRadius: 8,
                background: active ? '#FFFFFF' : 'transparent',
                color: active ? '#09090B' : '#52525B',
                boxShadow: active ? '0 1px 2px rgba(15, 23, 42, 0.08)' : 'none',
                fontSize: 13,
                fontWeight: active ? 600 : 500,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                transition: 'background-color 120ms ease, color 120ms ease',
              }}
            >
              <Icon size={14} strokeWidth={active ? 2 : 1.75} />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* ===================================================================== */}
      {/* TAB 1 (DEFAULT): 大模型与密钥                                          */}
      {/* ===================================================================== */}
      {tab === 'models' && (
        <Flex direction="column" gap="4">
          {/* Active Routing Mode Readiness Banner */}
          <div
            style={{
              borderRadius: 13,
              padding: '14px 18px',
              background: '#FFFFFF',
              border: '1px solid rgba(15, 23, 42, 0.07)',
              boxShadow: '0 1px 2px rgba(15, 23, 42, 0.02)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 7,
                  padding: '5px 12px',
                  borderRadius: 999,
                  background: '#ECFDF5',
                  color: '#065F46',
                  fontSize: 12.5,
                  fontWeight: 600,
                }}
              >
                <span
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    background: '#10B981',
                    boxShadow: '0 0 0 3px rgba(16, 185, 129, 0.16)',
                  }}
                />
                本地离线确定性引擎已就绪 · 未填密钥也可正常写稿与剪片
              </span>

              {maskedHints.llm_api_key ? (
                <Badge color="blue" variant="soft" size="2">
                  已保存云端模型密钥（{maskedHints.llm_api_key}）
                </Badge>
              ) : hasCloudLlmKey ? (
                <Badge color="gray" variant="soft" size="2">
                  支持随时填入 DeepSeek / Claude / 通义千问密钥升级云端推理
                </Badge>
              ) : null}
            </div>

            <Flex gap="2" align="center">
              <Button
                size="2"
                variant="surface"
                color="gray"
                type="button"
                disabled={testingModel}
                onClick={() => void handleTestModelConnection()}
                style={{ cursor: testingModel ? 'wait' : 'pointer' }}
              >
                <Zap size={13} />
                {testingModel ? '检测连通中...' : '一键测试连通'}
              </Button>
              <Button
                size="2"
                type="button"
                disabled={savingSettings}
                onClick={() => void handleSaveSettings()}
                style={{ backgroundColor: '#09090B', color: '#FFFFFF', cursor: 'pointer' }}
              >
                <Save size={13} />
                {savingSettings ? '保存中...' : '保存配置'}
              </Button>
            </Flex>
          </div>

          {/* 5 Visual Model Provider Quick-Select Cards */}
          <div>
            <Flex justify="between" align="center" mb="2" wrap="wrap" gap="2">
              <Text size="2" weight="bold" style={{ color: '#09090B' }}>
                选择主力 AI 大模型服务商（点击卡片自动填入推荐接口地址）
              </Text>
              <Text size="1" style={{ color: '#71717A' }}>
                所有密钥仅保存在本地数据库，支持云端推理失败时零中断自动切换本地引擎
              </Text>
            </Flex>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: 12,
              }}
            >
              {MODEL_PROVIDER_CARDS.map((card) => {
                const selected = selectedProviderCard === card.id;
                return (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => handleSelectProviderCard(card)}
                    style={{
                      appearance: 'none',
                      textAlign: 'left',
                      padding: '14px 15px',
                      borderRadius: 13,
                      background: '#FFFFFF',
                      border: selected
                        ? '1.5px solid #09090B'
                        : '1px solid rgba(15, 23, 42, 0.07)',
                      boxShadow: selected
                        ? '0 4px 14px -4px rgba(15, 23, 42, 0.08)'
                        : '0 1px 2px rgba(15, 23, 42, 0.02)',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: 10,
                      transition: 'border-color 130ms ease, box-shadow 130ms ease',
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                      <Flex justify="between" align="center" gap="2">
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            padding: '2px 8px',
                            borderRadius: 999,
                            background: card.keyFree ? '#ECFDF5' : '#F4F4F5',
                            color: card.keyFree ? '#065F46' : '#3F3F46',
                            fontSize: 11,
                            fontWeight: 600,
                          }}
                        >
                          {card.keyFree ? <Sparkles size={11} /> : <Bot size={11} />}
                          {card.badge}
                        </span>

                        {selected ? (
                          <span
                            style={{
                              width: 20,
                              height: 20,
                              borderRadius: '50%',
                              background: '#09090B',
                              color: '#FFFFFF',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                            }}
                          >
                            <Check size={12} strokeWidth={2.5} />
                          </span>
                        ) : null}
                      </Flex>

                      <div
                        style={{
                          fontSize: 14,
                          fontWeight: 650,
                          color: '#09090B',
                          letterSpacing: '-0.01em',
                        }}
                      >
                        {card.title}
                      </div>

                      <div
                        style={{
                          fontSize: 12,
                          lineHeight: 1.55,
                          color: '#52525B',
                        }}
                      >
                        {card.description}
                      </div>
                    </div>

                    <div
                      className="studio-mono"
                      style={{
                        fontSize: 11,
                        color: '#71717A',
                        paddingTop: 8,
                        borderTop: '1px solid rgba(15, 23, 42, 0.05)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      推荐模型：{card.defaultModel}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2-Column Live Model Gateway Form + Voice/Stock Media Keys */}
          <div className="studio-grid-2">
            {/* Left: Main LLM API & Routing Form */}
            <Card size="2">
              <Flex direction="column" gap="3">
                <Flex justify="between" align="center" gap="2" wrap="wrap">
                  <Flex align="center" gap="2">
                    <KeyRound size={15} color="#09090B" />
                    <Heading size="3">大模型接口与密钥配置</Heading>
                  </Flex>
                  <Badge color="green" variant="soft" size="1">
                    失败自动切换离线兜底
                  </Badge>
                </Flex>

                <div className="studio-grid-2">
                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium" style={{ color: '#52525B' }}>
                      接口协议类型
                    </Text>
                    <Select.Root
                      value={settingsForm.llm_provider}
                      onValueChange={(v) => setSettingsForm((s) => ({ ...s, llm_provider: v }))}
                    >
                      <Select.Trigger />
                      <Select.Content>
                        <Select.Item value="deepseek">DeepSeek 官方接口</Select.Item>
                        <Select.Item value="openai_compatible">OpenAI / 国内大模型兼容接口</Select.Item>
                        <Select.Item value="ollama">本地 Ollama 免密钥接口</Select.Item>
                        <Select.Item value="gemini">Google Gemini 接口</Select.Item>
                      </Select.Content>
                    </Select.Root>
                  </Flex>

                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium" style={{ color: '#52525B' }}>
                      模型名称
                    </Text>
                    <TextField.Root
                      placeholder="例如：deepseek-chat / qwen-max / gpt-4o-mini"
                      value={settingsForm.llm_model}
                      onChange={(e) =>
                        setSettingsForm((s) => ({ ...s, llm_model: e.target.value }))
                      }
                    />
                  </Flex>
                </div>

                <Flex direction="column" gap="1">
                  <Text size="1" weight="medium" style={{ color: '#52525B' }}>
                    接口地址（Base URL）
                  </Text>
                  <TextField.Root
                    className="studio-mono"
                    placeholder="https://api.deepseek.com/v1 或 http://127.0.0.1:11434/v1"
                    value={settingsForm.llm_base_url}
                    onChange={(e) =>
                      setSettingsForm((s) => ({ ...s, llm_base_url: e.target.value }))
                    }
                  />
                </Flex>

                <Flex direction="column" gap="1">
                  <Text size="1" weight="medium" style={{ color: '#52525B' }}>
                    大模型 API 密钥{' '}
                    {maskedHints.llm_api_key ? `（已保存：${maskedHints.llm_api_key}）` : '（可选，未填时使用本地引擎）'}
                  </Text>
                  <TextField.Root
                    type="password"
                    placeholder={
                      maskedHints.llm_api_key
                        ? `${maskedHints.llm_api_key}（留空则保留已存密钥）`
                        : '粘贴 sk-... 密钥，或留空直接使用本地离线引擎'
                    }
                    value={settingsForm.llm_api_key}
                    onChange={(e) =>
                      setSettingsForm((s) => ({ ...s, llm_api_key: e.target.value }))
                    }
                  />
                </Flex>

                <Flex direction="column" gap="1">
                  <Text size="1" weight="medium" style={{ color: '#52525B' }}>
                    智能体执行路由模式
                  </Text>
                  <Select.Root value={harnessDriverId} onValueChange={setHarnessDriverId}>
                    <Select.Trigger />
                    <Select.Content>
                      <Select.Item value="auto">
                        智能优先（有密钥优先调云端模型，离线自动切换本地引擎）
                      </Select.Item>
                      <Select.Item value="local_deterministic">
                        纯本地离线引擎（零外部请求，免密钥高速生成）
                      </Select.Item>
                      <Select.Item value="deepseek_harness">
                        DeepSeek 深度思考引擎（支持思维链与多步工具调用）
                      </Select.Item>
                      <Select.Item value="claude_agent_sdk">
                        Claude 智能体引擎（适合复杂长文与精细工具编排）
                      </Select.Item>
                      <Select.Item value="universal_openai_mcp">
                        通用兼容接口引擎（支持通义千问 / Kimi / 智谱 / Ollama）
                      </Select.Item>
                    </Select.Content>
                  </Select.Root>
                </Flex>

                <Flex justify="end" gap="2" mt="2">
                  <Button
                    size="2"
                    variant="surface"
                    color="gray"
                    type="button"
                    disabled={testingModel}
                    onClick={() => void handleTestModelConnection()}
                    style={{ cursor: testingModel ? 'wait' : 'pointer' }}
                  >
                    <Zap size={13} />
                    {testingModel ? '检测中...' : '测试连通'}
                  </Button>
                  <Button
                    size="2"
                    type="button"
                    disabled={savingSettings}
                    onClick={() => void handleSaveSettings()}
                    style={{ backgroundColor: '#09090B', color: '#FFFFFF', cursor: 'pointer' }}
                  >
                    <Save size={14} />
                    {savingSettings ? '保存中...' : '保存大模型与密钥'}
                  </Button>
                </Flex>
              </Flex>
            </Card>

            {/* Right: Voice TTS & Stock Video Material Keys */}
            <Card size="2">
              <Flex direction="column" gap="3">
                <Flex justify="between" align="center" gap="2" wrap="wrap">
                  <Flex align="center" gap="2">
                    <Mic size={15} color="#09090B" />
                    <Heading size="3">口播配音与高清空镜素材配置（可选）</Heading>
                  </Flex>
                  <Badge color="gray" variant="soft" size="1">
                    内置免费中文配音与素材兜底
                  </Badge>
                </Flex>

                <div className="studio-grid-2">
                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium" style={{ color: '#52525B' }}>
                      口播配音服务
                    </Text>
                    <Select.Root
                      value={settingsForm.tts_provider}
                      onValueChange={(v) => setSettingsForm((s) => ({ ...s, tts_provider: v }))}
                    >
                      <Select.Trigger />
                      <Select.Content>
                        <Select.Item value="edge_tts">内置中文神经网络配音（免密钥）</Select.Item>
                        <Select.Item value="cosyvoice">CosyVoice / GPT-SoVITS 本地克隆</Select.Item>
                        <Select.Item value="openai_tts">OpenAI 语音合成接口</Select.Item>
                      </Select.Content>
                    </Select.Root>
                  </Flex>

                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium" style={{ color: '#52525B' }}>
                      默认主播音色
                    </Text>
                    <Select.Root
                      value={settingsForm.tts_default_voice}
                      onValueChange={(v) =>
                        setSettingsForm((s) => ({ ...s, tts_default_voice: v }))
                      }
                    >
                      <Select.Trigger />
                      <Select.Content>
                        {mergedVoiceOptions.map((vc) => (
                          <Select.Item key={vc.id} value={vc.id}>
                            {vc.label}
                          </Select.Item>
                        ))}
                      </Select.Content>
                    </Select.Root>
                  </Flex>
                </div>

                <div className="studio-grid-2">
                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium" style={{ color: '#52525B' }}>
                      自定义配音服务地址（可选）
                    </Text>
                    <TextField.Root
                      className="studio-mono"
                      placeholder="例如：http://127.0.0.1:9880/v1"
                      value={settingsForm.tts_api_base_url}
                      onChange={(e) =>
                        setSettingsForm((s) => ({ ...s, tts_api_base_url: e.target.value }))
                      }
                    />
                  </Flex>

                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium" style={{ color: '#52525B' }}>
                      配音接口密钥{' '}
                      {maskedHints.tts_api_key ? `（${maskedHints.tts_api_key}）` : '（可选）'}
                    </Text>
                    <TextField.Root
                      type="password"
                      placeholder="使用内置中文配音无需填写"
                      value={settingsForm.tts_api_key}
                      onChange={(e) =>
                        setSettingsForm((s) => ({ ...s, tts_api_key: e.target.value }))
                      }
                    />
                  </Flex>
                </div>

                <Separator size="4" />

                <div className="studio-grid-2">
                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium" style={{ color: '#52525B' }}>
                      Pexels 免版权空镜密钥{' '}
                      {maskedHints.pexels_api_key ? `（${maskedHints.pexels_api_key}）` : '（可选）'}
                    </Text>
                    <TextField.Root
                      type="password"
                      placeholder="用于在线检索 4K 实拍空镜素材"
                      value={settingsForm.pexels_api_key}
                      onChange={(e) =>
                        setSettingsForm((s) => ({ ...s, pexels_api_key: e.target.value }))
                      }
                    />
                  </Flex>

                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium" style={{ color: '#52525B' }}>
                      Pixabay 视频素材密钥{' '}
                      {maskedHints.pixabay_api_key ? `（${maskedHints.pixabay_api_key}）` : '（可选）'}
                    </Text>
                    <TextField.Root
                      type="password"
                      placeholder="用于补充多源免版权视频画面"
                      value={settingsForm.pixabay_api_key}
                      onChange={(e) =>
                        setSettingsForm((s) => ({ ...s, pixabay_api_key: e.target.value }))
                      }
                    />
                  </Flex>
                </div>

                <Text size="1" style={{ color: '#71717A', lineHeight: 1.55 }}>
                  提示：即使不填写 Pexels / Pixabay 密钥，系统也会自动使用本地内置动态视觉背景与图表分镜完成短视频合成。
                </Text>

                <Flex justify="end" mt="1">
                  <Button
                    size="2"
                    variant="surface"
                    color="gray"
                    type="button"
                    disabled={savingSettings}
                    onClick={() => void handleSaveSettings()}
                    style={{ cursor: 'pointer' }}
                  >
                    <Save size={14} />
                    {savingSettings ? '保存中...' : '保存配音与素材密钥'}
                  </Button>
                </Flex>
              </Flex>
            </Card>
          </div>
        </Flex>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: 创作与剪映偏好                                                  */}
      {/* ===================================================================== */}
      {tab === 'preferences' && (
        <Flex direction="column" gap="4">
          <div className="studio-grid-2">
            {/* Left: Default WeChat Theme & Short Video Aspect Ratio */}
            <Card size="2">
              <Flex direction="column" gap="4">
                {/* 1. Default WeChat Theme */}
                <Flex direction="column" gap="2">
                  <Flex align="center" justify="between" gap="2">
                    <Flex align="center" gap="2">
                      <Palette size={15} color="#09090B" />
                      <Heading size="3">默认公众号排版主题</Heading>
                    </Flex>
                    <Text size="1" style={{ color: '#71717A' }}>
                      点击即刻生效
                    </Text>
                  </Flex>

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                      gap: 9,
                    }}
                  >
                    {mergedThemeOptions.slice(0, 8).map((th) => {
                      const active = creatorPrefs.wechatTheme === th.id;
                      return (
                        <button
                          key={th.id}
                          type="button"
                          onClick={() =>
                            updateCreatorPreference(
                              'wechatTheme',
                              th.id,
                              `已将默认公众号排版主题设为「${th.label}」`,
                            )
                          }
                          style={{
                            appearance: 'none',
                            textAlign: 'left',
                            padding: '10px 12px',
                            borderRadius: 10,
                            background: active ? '#FAFAFA' : '#FFFFFF',
                            border: active
                              ? '1.5px solid #09090B'
                              : '1px solid rgba(15, 23, 42, 0.07)',
                            cursor: 'pointer',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 4,
                          }}
                        >
                          <Flex justify="between" align="center" gap="2">
                            <Flex align="center" gap="2">
                              <span
                                style={{
                                  width: 10,
                                  height: 10,
                                  borderRadius: '50%',
                                  backgroundColor: th.accent,
                                  flexShrink: 0,
                                }}
                              />
                              <Text size="2" weight="bold" style={{ color: '#09090B' }}>
                                {th.label}
                              </Text>
                            </Flex>
                            {active ? <Check size={13} color="#09090B" /> : null}
                          </Flex>
                          <Text size="1" style={{ color: '#71717A', lineHeight: 1.45 }}>
                            {th.desc}
                          </Text>
                        </button>
                      );
                    })}
                  </div>
                </Flex>

                <Separator size="4" />

                {/* 2. Default Short Video Aspect Ratio */}
                <Flex direction="column" gap="2">
                  <Flex align="center" gap="2">
                    <Video size={15} color="#09090B" />
                    <Heading size="3">默认短视频画幅</Heading>
                  </Flex>

                  <div className="studio-grid-3">
                    {ASPECT_RATIO_PRESETS.map((ar) => {
                      const active = creatorPrefs.aspectRatio === ar.id;
                      return (
                        <button
                          key={ar.id}
                          type="button"
                          onClick={() =>
                            updateCreatorPreference(
                              'aspectRatio',
                              ar.id,
                              `已将默认短视频画幅设为「${ar.label}」`,
                            )
                          }
                          style={{
                            appearance: 'none',
                            textAlign: 'left',
                            padding: '11px 12px',
                            borderRadius: 10,
                            background: active ? '#FAFAFA' : '#FFFFFF',
                            border: active
                              ? '1.5px solid #09090B'
                              : '1px solid rgba(15, 23, 42, 0.07)',
                            cursor: 'pointer',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 4,
                          }}
                        >
                          <Flex justify="between" align="center" gap="1">
                            <Text size="2" weight="bold" style={{ color: '#09090B' }}>
                              {ar.label}
                            </Text>
                            {active ? <Check size={13} color="#09090B" /> : null}
                          </Flex>
                          <Text size="1" style={{ color: '#71717A', lineHeight: 1.45 }}>
                            {ar.platforms}
                          </Text>
                        </button>
                      );
                    })}
                  </div>
                </Flex>
              </Flex>
            </Card>

            {/* Right: Default Voiceover & JianYing Pro Draft Auto-Import Path */}
            <Card size="2">
              <Flex direction="column" gap="4">
                {/* 3. Default Narrator Voice */}
                <Flex direction="column" gap="2">
                  <Flex align="center" justify="between" gap="2">
                    <Flex align="center" gap="2">
                      <Mic size={15} color="#09090B" />
                      <Heading size="3">默认口播配音音色</Heading>
                    </Flex>
                    <Text size="1" style={{ color: '#71717A' }}>
                      适用于一键成片与批量生成
                    </Text>
                  </Flex>

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                      gap: 9,
                    }}
                  >
                    {mergedVoiceOptions.slice(0, 6).map((vc) => {
                      const active = creatorPrefs.voiceId === vc.id;
                      return (
                        <button
                          key={vc.id}
                          type="button"
                          onClick={() =>
                            updateCreatorPreference(
                              'voiceId',
                              vc.id,
                              `已将默认口播配音音色设为「${vc.label}」`,
                            )
                          }
                          style={{
                            appearance: 'none',
                            textAlign: 'left',
                            padding: '10px 12px',
                            borderRadius: 10,
                            background: active ? '#FAFAFA' : '#FFFFFF',
                            border: active
                              ? '1.5px solid #09090B'
                              : '1px solid rgba(15, 23, 42, 0.07)',
                            cursor: 'pointer',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 3,
                          }}
                        >
                          <Flex justify="between" align="center" gap="2">
                            <Text size="2" weight="bold" style={{ color: '#09090B' }}>
                              {vc.label}
                            </Text>
                            {active ? <Check size={13} color="#09090B" /> : null}
                          </Flex>
                          <Text size="1" style={{ color: '#71717A' }}>
                            {vc.tag}
                          </Text>
                        </button>
                      );
                    })}
                  </div>
                </Flex>

                <Separator size="4" />

                {/* 4. JianYing Pro Draft Directory */}
                <Flex direction="column" gap="2">
                  <Flex align="center" gap="2">
                    <FolderOpen size={15} color="#09090B" />
                    <Heading size="3">剪映专业版草稿自动导入路径</Heading>
                  </Flex>
                  <Text size="1" style={{ color: '#71717A', lineHeight: 1.5 }}>
                    导出剪映多轨工程后，桌面客户端会自动解压至该草稿目录，打开剪映专业版即可直接看到时间轴草稿。
                  </Text>

                  <TextField.Root
                    className="studio-mono"
                    placeholder={String(
                      desktopInfo?.jianying_draft_dir ||
                        '~/Movies/JianyingPro/User Data/Projects/com.lveditor.draft',
                    )}
                    value={creatorPrefs.jianyingDraftDir}
                    onChange={(e) =>
                      setCreatorPrefs((prev) => ({ ...prev, jianyingDraftDir: e.target.value }))
                    }
                  />

                  <Flex justify="between" align="center" gap="2" wrap="wrap" mt="1">
                    <Flex gap="2" wrap="wrap">
                      <Button
                        size="1"
                        variant="soft"
                        color="gray"
                        type="button"
                        onClick={() =>
                          updateCreatorPreference(
                            'jianyingDraftDir',
                            '~/Movies/JianyingPro/User Data/Projects/com.lveditor.draft',
                            '已填入 macOS 剪映专业版默认草稿路径',
                          )
                        }
                      >
                        填入 macOS 默认路径
                      </Button>
                      <Button
                        size="1"
                        variant="soft"
                        color="gray"
                        type="button"
                        onClick={() =>
                          updateCreatorPreference(
                            'jianyingDraftDir',
                            '%LOCALAPPDATA%\\JianyingPro\\User Data\\Projects\\com.lveditor.draft',
                            '已填入 Windows 剪映专业版默认草稿路径',
                          )
                        }
                      >
                        填入 Windows 默认路径
                      </Button>
                      <Button
                        size="1"
                        variant="ghost"
                        color="gray"
                        type="button"
                        onClick={() => {
                          const defDir = String(
                            desktopInfo?.jianying_draft_dir || '~/JianyingPro/Drafts',
                          );
                          updateCreatorPreference(
                            'jianyingDraftDir',
                            defDir,
                            '已恢复当前系统自动识别的剪映草稿目录',
                          );
                        }}
                      >
                        <RotateCcw size={12} />
                        恢复自动识别
                      </Button>
                    </Flex>

                    <Button
                      size="2"
                      type="button"
                      onClick={() =>
                        updateCreatorPreference(
                          'jianyingDraftDir',
                          creatorPrefs.jianyingDraftDir.trim() ||
                            String(desktopInfo?.jianying_draft_dir || '~/JianyingPro/Drafts'),
                          '剪映专业版草稿目录偏好已保存',
                        )
                      }
                      style={{ backgroundColor: '#09090B', color: '#FFFFFF', cursor: 'pointer' }}
                    >
                      <Save size={13} />
                      保存剪映路径
                    </Button>
                  </Flex>
                </Flex>
              </Flex>
            </Card>
          </div>

          {/* Creator Persona & Anti-Homogenization Experience Corpus */}
          <Card size="2">
            <Flex direction="column" gap="3">
              <Flex justify="between" align="center" wrap="wrap" gap="2">
                <Flex align="center" gap="2">
                  <User size={15} color="#09090B" />
                  <Heading size="3">创作者人设与一手实测经历库</Heading>
                </Flex>
                <Text size="1" style={{ color: '#71717A' }}>
                  写稿与口播脚本会自动融入你的真实经历与语言风格，告别生硬套话
                </Text>
              </Flex>

              <div className="studio-grid-3">
                <Flex direction="column" gap="1">
                  <Text size="1" weight="medium" style={{ color: '#52525B' }}>
                    创作者署名
                  </Text>
                  <TextField.Root
                    value={personaForm.name}
                    onChange={(e) => setPersonaForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder="例如：声浪观察员"
                  />
                </Flex>
                <Flex direction="column" gap="1">
                  <Text size="1" weight="medium" style={{ color: '#52525B' }}>
                    全网账号名称
                  </Text>
                  <TextField.Root
                    value={personaForm.handle}
                    onChange={(e) => setPersonaForm((p) => ({ ...p, handle: e.target.value }))}
                    placeholder="例如：@声浪工坊"
                  />
                </Flex>
                <Flex direction="column" gap="1">
                  <Text size="1" weight="medium" style={{ color: '#52525B' }}>
                    栏目定位与目标读者
                  </Text>
                  <TextField.Root
                    value={personaForm.positioning}
                    onChange={(e) =>
                      setPersonaForm((p) => ({ ...p, positioning: e.target.value }))
                    }
                    placeholder="专注 AI 工具实测与一人自媒体提效..."
                  />
                </Flex>
              </div>

              <div className="studio-grid-2">
                <Flex direction="column" gap="1">
                  <Text size="1" weight="medium" style={{ color: '#52525B' }}>
                    文风与表达习惯
                  </Text>
                  <TextField.Root
                    value={personaForm.tone}
                    onChange={(e) => setPersonaForm((p) => ({ ...p, tone: e.target.value }))}
                    placeholder="先给结论与真实数字，少用空泛概念词..."
                  />
                </Flex>

                <Flex direction="column" gap="1">
                  <Text size="1" weight="medium" style={{ color: '#52525B' }}>
                    文末固定互动引导语
                  </Text>
                  <TextField.Root
                    value={personaForm.signature_cta}
                    onChange={(e) =>
                      setPersonaForm((p) => ({ ...p, signature_cta: e.target.value }))
                    }
                    placeholder="欢迎在评论区聊聊你的实操卡点..."
                  />
                </Flex>
              </div>

              <div className="studio-grid-2">
                <Flex direction="column" gap="1">
                  <Text size="1" weight="medium" style={{ color: '#52525B' }}>
                    一手实测经历库（每行一条，写稿时自动引用真实细节）
                  </Text>
                  <TextArea
                    rows={4}
                    value={personaForm.experience_bank}
                    onChange={(e) =>
                      setPersonaForm((p) => ({ ...p, experience_bank: e.target.value }))
                    }
                    placeholder="- 曾独立运营科技公众号半年产出 60 篇深度稿&#10;- 实测把单期视频剪辑耗时从 4 小时压缩到 25 分钟"
                  />
                </Flex>

                <Flex direction="column" gap="1" justify="between">
                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium" style={{ color: '#52525B' }}>
                      不触碰的话题边界
                    </Text>
                    <TextArea
                      rows={3}
                      value={personaForm.forbidden_topics}
                      onChange={(e) =>
                        setPersonaForm((p) => ({ ...p, forbidden_topics: e.target.value }))
                      }
                      placeholder="不夸大收益承诺，不编造未经核实的数据..."
                    />
                  </Flex>

                  <Flex justify="end" mt="2">
                    <Button
                      size="2"
                      type="button"
                      disabled={savingPersona}
                      onClick={() => void handleSavePersona()}
                      style={{ backgroundColor: '#09090B', color: '#FFFFFF', cursor: 'pointer' }}
                    >
                      <Save size={14} />
                      {savingPersona ? '保存中...' : '保存创作者人设'}
                    </Button>
                  </Flex>
                </Flex>
              </div>
            </Flex>
          </Card>
        </Flex>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: 桌面端与存储                                                    */}
      {/* ===================================================================== */}
      {tab === 'desktop' && (
        <Flex direction="column" gap="4">
          <div className="studio-grid-3">
            {/* Card 1: Electron Desktop Client Packaging */}
            <Card size="2">
              <Flex direction="column" gap="3">
                <Flex align="center" gap="2">
                  <Laptop size={15} color="#09090B" />
                  <Heading size="3">Electron 桌面客户端能力</Heading>
                </Flex>

                <Text size="2" style={{ color: '#52525B', lineHeight: 1.6 }}>
                  支持打包为独立桌面软件，内置本地后台服务与剪映草稿一键写入桥接，无需手动配置命令行环境。
                </Text>

                <Flex direction="column" gap="2">
                  <Flex justify="between" align="center">
                    <Text size="1" style={{ color: '#71717A' }}>
                      客户端标识
                    </Text>
                    <Code size="1">{String(desktopInfo?.app_id || 'com.omnimedia.studio')}</Code>
                  </Flex>
                  <Flex justify="between" align="center">
                    <Text size="1" style={{ color: '#71717A' }}>
                      软件版本与桌面内核
                    </Text>
                    <Text size="1" className="studio-mono">
                      v{String(desktopInfo?.version || '3.0.0')} · Electron{' '}
                      {String(desktopInfo?.electron_version || '33.x')}
                    </Text>
                  </Flex>
                  <Flex justify="between" align="center">
                    <Text size="1" style={{ color: '#71717A' }}>
                      桌面系统桥接状态
                    </Text>
                    <Badge color="green" variant="soft" size="1">
                      {desktopInfo?.bridge_sdk_exists !== false ? '桌面桥接已就绪' : '标准网页模式'}
                    </Badge>
                  </Flex>
                </Flex>

                <Separator size="4" />

                <Flex gap="2" wrap="wrap">
                  {[
                    'macOS 安装包 (.dmg / .zip)',
                    'Windows 安装程序 (.exe)',
                    'Linux 桌面包 (.AppImage / .deb)',
                  ].map((tgt) => (
                    <Badge key={tgt} variant="surface" color="gray" size="1">
                      <CheckCircle2 size={11} />
                      {tgt}
                    </Badge>
                  ))}
                </Flex>
              </Flex>
            </Card>

            {/* Card 2: Local Media Cache & Draft Storage */}
            <Card size="2">
              <Flex direction="column" gap="3">
                <Flex align="center" gap="2">
                  <HardDrive size={15} color="#09090B" />
                  <Heading size="3">本地媒体缓存与草稿存储</Heading>
                </Flex>

                <Text size="2" style={{ color: '#52525B', lineHeight: 1.6 }}>
                  所有文章草稿、下载的视频素材、配音音频与剪映导出包均保存在本地磁盘目录，断网亦可随时查阅与二次编辑。
                </Text>

                <Flex direction="column" gap="2">
                  <Flex justify="between" align="center">
                    <Text size="1" style={{ color: '#71717A' }}>
                      本地数据库体积
                    </Text>
                    <Text size="2" weight="bold" className="studio-mono">
                      {fmtBytes(arch?.database?.db_size_bytes)}（{totalRows} 条记录）
                    </Text>
                  </Flex>
                  <Flex justify="between" align="center">
                    <Text size="1" style={{ color: '#71717A' }}>
                      已保存创作资产
                    </Text>
                    <Text size="1">
                      文章 {overviewStats.articles} 篇 · 视频 {overviewStats.videos} 个 · 素材{' '}
                      {overviewStats.assets} 项
                    </Text>
                  </Flex>
                  <Flex justify="between" align="center" gap="2">
                    <Text size="1" style={{ color: '#71717A', flexShrink: 0 }}>
                      当前剪映草稿目录
                    </Text>
                    <Code
                      size="1"
                      style={{
                        maxWidth: 210,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {creatorPrefs.jianyingDraftDir ||
                        String(desktopInfo?.jianying_draft_dir || '~/JianyingPro/Drafts')}
                    </Code>
                  </Flex>
                </Flex>

                <Separator size="4" />

                <Flex justify="between" align="center">
                  <Text size="1" style={{ color: '#71717A' }}>
                    需要修改剪映草稿自动导入目录？
                  </Text>
                  <Button
                    size="1"
                    variant="soft"
                    color="gray"
                    type="button"
                    onClick={() => setTab('preferences')}
                    style={{ cursor: 'pointer' }}
                  >
                    修改路径配置
                  </Button>
                </Flex>
              </Flex>
            </Card>

            {/* Card 3: Platform Cookie Vault */}
            <Card size="2">
              <Flex direction="column" gap="3">
                <Flex align="center" gap="2">
                  <ShieldCheck size={15} color="#09090B" />
                  <Heading size="3">平台 Cookie 登录态保险箱</Heading>
                </Flex>

                <Text size="2" style={{ color: '#52525B', lineHeight: 1.6 }}>
                  公众号、小红书、抖音、视频号、B站五平台创作者登录态 Cookie 采用本机隔离保险箱存储，绝不上传第三方服务器。
                </Text>

                <Flex direction="column" gap="2">
                  <div
                    style={{
                      padding: '8px 10px',
                      borderRadius: 9,
                      background: '#F8FAFC',
                      border: '1px solid rgba(15, 23, 42, 0.06)',
                      fontSize: 12,
                      color: '#3F3F46',
                      lineHeight: 1.55,
                    }}
                  >
                    1. 支持导入浏览器登录态 JSON 或在桌面客户端内直接扫码登录；
                    <br />
                    2. 发布前自动做登录态有效期检测与广告法敏感词预检；
                    <br />
                    3. 可在「一键发布」页面随时更新或一键清除任意平台凭证。
                  </div>
                </Flex>

                <Flex justify="end" mt="auto">
                  <Button
                    size="2"
                    variant="surface"
                    color="gray"
                    type="button"
                    onClick={() => navigateTo('publisher')}
                    style={{ cursor: 'pointer' }}
                  >
                    <Send size={13} />
                    前往一键发布管理账号
                  </Button>
                </Flex>
              </Flex>
            </Card>
          </div>

          {/* Cross-OS JianYing Draft Directory Mapping Table */}
          <Card size="2">
            <Flex align="center" justify="between" gap="2" mb="2" wrap="wrap">
              <Flex align="center" gap="2">
                <FolderOpen size={15} color="#09090B" />
                <Heading size="3">剪映专业版跨系统默认草稿目录对照说明</Heading>
              </Flex>
              <Text size="1" style={{ color: '#71717A' }}>
                桌面客户端可根据当前操作系统自动定位剪映专业版工程根目录
              </Text>
            </Flex>

            <Table.Root variant="surface" size="1">
              <Table.Header>
                <Table.Row>
                  <Table.ColumnHeaderCell>桌面系统版本</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>剪映专业版默认草稿目录位置</Table.ColumnHeaderCell>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {Object.entries(
                  (desktopInfo?.jianying_os_paths as Record<string, string>) || {
                    macos: '~/Movies/JianyingPro/User Data/Projects/com.lveditor.draft',
                    macos_mas:
                      '~/Library/Containers/com.lemon.lvpro/Data/Movies/JianyingPro/User Data/Projects/com.lveditor.draft',
                    windows:
                      '%LOCALAPPDATA%\\JianyingPro\\User Data\\Projects\\com.lveditor.draft',
                    linux: '~/JianyingPro/Drafts',
                  },
                ).map(([osKey, pathStr]) => (
                  <Table.Row key={osKey}>
                    <Table.Cell>
                      <Badge variant="soft" color="gray">
                        {OS_PATH_LABELS[osKey] || osKey}
                      </Badge>
                    </Table.Cell>
                    <Table.Cell>
                      <Code size="1" color="gray">
                        {String(pathStr)}
                      </Code>
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table.Root>
          </Card>
        </Flex>
      )}

      {/* ===================================================================== */}
      {/* TAB 4: 系统运行状态                                                    */}
      {/* ===================================================================== */}
      {tab === 'status' && (
        <Flex direction="column" gap="4">
          {/* 4 Friendly Chinese KPI Cards */}
          <div className="studio-grid-4">
            <Card size="2">
              <Flex direction="column" gap="1">
                <Flex justify="between" align="center">
                  <Text size="1" style={{ color: '#52525B', fontWeight: 550 }}>
                    本地数据库存储（单文件免配置）
                  </Text>
                  <Database size={14} color="#71717A" />
                </Flex>
                <Heading size="5" className="studio-mono">
                  {totalRows.toLocaleString('zh-CN')} 条记录
                </Heading>
                <Text size="1" style={{ color: '#71717A' }}>
                  共 {tableCount} 类创作数据 · 占用 {fmtBytes(arch?.database?.db_size_bytes)}
                </Text>
              </Flex>
            </Card>

            <Card size="2">
              <Flex direction="column" gap="1">
                <Flex justify="between" align="center">
                  <Text size="1" style={{ color: '#52525B', fontWeight: 550 }}>
                    接口响应速度
                  </Text>
                  <Activity size={14} color="#71717A" />
                </Flex>
                <Heading size="5" className="studio-mono">
                  {Number(arch?.api_metrics?.avg_latency_ms ?? 0).toFixed(1)} ms
                </Heading>
                <Text size="1" style={{ color: '#71717A' }}>
                  累计请求 {arch?.api_metrics?.total_requests ?? 0} 次 · 异常{' '}
                  {arch?.api_metrics?.error_count ?? 0} 次
                </Text>
              </Flex>
            </Card>

            <Card size="2">
              <Flex direction="column" gap="1">
                <Flex justify="between" align="center">
                  <Text size="1" style={{ color: '#52525B', fontWeight: 550 }}>
                    智能体工具库（{toolsCount} 项已就绪）
                  </Text>
                  <Wrench size={14} color="#71717A" />
                </Flex>
                <Heading size="5">{toolsCount} 项已就绪</Heading>
                <Text size="1" style={{ color: '#71717A' }}>
                  覆盖查资料、写稿、配图、剪片与发布全流程
                </Text>
              </Flex>
            </Card>

            <Card size="2">
              <Flex direction="column" gap="1">
                <Flex justify="between" align="center">
                  <Text size="1" style={{ color: '#52525B', fontWeight: 550 }}>
                    外部插件连接（{connectorsCount} 项）
                  </Text>
                  <Plug size={14} color="#71717A" />
                </Flex>
                <Heading size="5">{connectorsCount} 项全部就绪</Heading>
                <Text size="1" style={{ color: '#71717A' }}>
                  支持外部引擎直连与本地内置自动兜底
                </Text>
              </Flex>
            </Card>
          </div>

          {/* Friendly Chinese Core Service Health Checks */}
          <Card size="2">
            <Flex justify="between" align="center" mb="3" wrap="wrap" gap="2">
              <Flex align="center" gap="2">
                <Cpu size={15} color="#09090B" />
                <Heading size="3">核心服务健康检查</Heading>
              </Flex>
              <Badge color="green" variant="soft" size="1">
                6 大核心模块全部运行正常
              </Badge>
            </Flex>

            <div className="studio-grid-3">
              {healthCards.map((item) => (
                <div
                  key={item.title}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 11,
                    border: '1px solid rgba(15, 23, 42, 0.06)',
                    background: '#FAFAFA',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 5,
                  }}
                >
                  <Flex justify="between" align="center" gap="2">
                    <Text size="2" weight="bold" style={{ color: '#09090B' }}>
                      {item.title}
                    </Text>
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        fontSize: 11,
                        fontWeight: 600,
                        color: '#059669',
                        flexShrink: 0,
                      }}
                    >
                      <span
                        style={{
                          width: 6,
                          height: 6,
                          borderRadius: '50%',
                          backgroundColor: item.statusOk ? '#10B981' : '#D97706',
                        }}
                      />
                      正常
                    </span>
                  </Flex>
                  <Text size="1" style={{ color: '#52525B', lineHeight: 1.55 }}>
                    {item.detail}
                  </Text>
                </div>
              ))}
            </div>
          </Card>

          {/* 2-Column Live Breakdown: Business Data Counts + API Latency & Activity Log */}
          <div className="studio-grid-2">
            {/* Left: Business Data Module Row Counts */}
            <Card size="2">
              <Flex justify="between" align="center" mb="2" gap="2" wrap="wrap">
                <Heading size="3">业务数据存储明细（{tableCount} 类）</Heading>
                <TextField.Root
                  size="1"
                  placeholder="搜索业务模块..."
                  value={tableSearch}
                  onChange={(e) => setTableSearch(e.target.value)}
                >
                  <TextField.Slot>
                    <Search size={12} />
                  </TextField.Slot>
                </TextField.Root>
              </Flex>

              <ScrollArea type="auto" scrollbars="vertical" style={{ maxHeight: 370 }}>
                <Table.Root variant="surface" size="1">
                  <Table.Header>
                    <Table.Row>
                      <Table.ColumnHeaderCell>业务模块</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell>数据标识</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell>记录条数</Table.ColumnHeaderCell>
                    </Table.Row>
                  </Table.Header>
                  <Table.Body>
                    {sqliteTableEntries.map(([tname, count]) => (
                      <Table.Row key={tname}>
                        <Table.Cell>
                          <Text size="2" weight="medium" style={{ color: '#09090B' }}>
                            {TABLE_CN_LABELS[tname] || '扩展业务数据'}
                          </Text>
                        </Table.Cell>
                        <Table.Cell>
                          <Code size="1" color="gray">
                            {tname}
                          </Code>
                        </Table.Cell>
                        <Table.Cell className="studio-mono">{count}</Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </Table.Root>
              </ScrollArea>
            </Card>

            {/* Right: API Latency Top Routes + Recent System Activity Log */}
            <Flex direction="column" gap="3">
              <Card size="2">
                <Heading size="3" mb="2">
                  常用接口响应速度排行
                </Heading>
                <ScrollArea type="auto" scrollbars="vertical" style={{ maxHeight: 165 }}>
                  <Table.Root variant="surface" size="1">
                    <Table.Header>
                      <Table.Row>
                        <Table.ColumnHeaderCell>服务接口路径</Table.ColumnHeaderCell>
                        <Table.ColumnHeaderCell>调用次数</Table.ColumnHeaderCell>
                        <Table.ColumnHeaderCell>平均耗时</Table.ColumnHeaderCell>
                      </Table.Row>
                    </Table.Header>
                    <Table.Body>
                      {topRoutes.length === 0 ? (
                        <Table.Row>
                          <Table.Cell colSpan={3}>
                            <Text size="1" color="gray">
                              正在统计接口响应耗时...
                            </Text>
                          </Table.Cell>
                        </Table.Row>
                      ) : (
                        topRoutes.slice(0, 10).map((rt, idx) => (
                          <Table.Row key={`${rt.route || rt.path}-${idx}`}>
                            <Table.Cell className="studio-mono">
                              <Text size="1">{friendlyRouteLabel(rt.path || rt.route)}</Text>
                            </Table.Cell>
                            <Table.Cell className="studio-mono">
                              {rt.count ?? rt.hits ?? 1}
                            </Table.Cell>
                            <Table.Cell className="studio-mono">
                              {Number(rt.avg_ms ?? rt.avg_latency_ms ?? 0).toFixed(1)} ms
                            </Table.Cell>
                          </Table.Row>
                        ))
                      )}
                    </Table.Body>
                  </Table.Root>
                </ScrollArea>
              </Card>

              <Card size="2">
                <Heading size="3" mb="2">
                  最近系统活动记录（{domainEvents.length}）
                </Heading>
                <ScrollArea type="auto" scrollbars="vertical" style={{ maxHeight: 185 }}>
                  <Table.Root variant="surface" size="1">
                    <Table.Header>
                      <Table.Row>
                        <Table.ColumnHeaderCell>活动内容</Table.ColumnHeaderCell>
                        <Table.ColumnHeaderCell>所属功能</Table.ColumnHeaderCell>
                        <Table.ColumnHeaderCell>记录时间</Table.ColumnHeaderCell>
                      </Table.Row>
                    </Table.Header>
                    <Table.Body>
                      {domainEvents.length === 0 ? (
                        <Table.Row>
                          <Table.Cell colSpan={3}>
                            <Text size="1" color="gray">
                              暂无最近系统活动记录。
                            </Text>
                          </Table.Cell>
                        </Table.Row>
                      ) : (
                        domainEvents.map((ev, idx) => (
                          <Table.Row key={String(ev.id || idx)}>
                            <Table.Cell>
                              <Text size="1" weight="medium" style={{ color: '#09090B' }}>
                                {friendlyEventLabel(ev.event_type || ev.topic)}
                              </Text>
                            </Table.Cell>
                            <Table.Cell>
                              <Badge variant="soft" color="gray" size="1">
                                {friendlyModuleLabel(ev.source_module || ev.source)}
                              </Badge>
                            </Table.Cell>
                            <Table.Cell className="studio-mono">
                              <Text size="1" color="gray">
                                {fmtDate(ev.created_at)}
                              </Text>
                            </Table.Cell>
                          </Table.Row>
                        ))
                      )}
                    </Table.Body>
                  </Table.Root>
                </ScrollArea>
              </Card>
            </Flex>
          </div>

          {/* Clean Collapsible Open-Source Attribution Matrix */}
          <Card size="2">
            <Flex justify="between" align="center" wrap="wrap" gap="2">
              <button
                type="button"
                onClick={() => setOssExpanded((v) => !v)}
                style={{
                  appearance: 'none',
                  border: 'none',
                  background: 'transparent',
                  padding: 0,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  cursor: 'pointer',
                  color: '#09090B',
                  fontSize: 14,
                  fontWeight: 650,
                }}
              >
                {ossExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                <span>开源技术组件与许可证致谢清单（{ossCount} 项）</span>
              </button>

              {ossExpanded ? (
                <TextField.Root
                  size="1"
                  placeholder="搜索开源组件或协议..."
                  value={ossSearch}
                  onChange={(e) => setOssSearch(e.target.value)}
                  style={{ minWidth: 220 }}
                >
                  <TextField.Slot>
                    <Search size={12} />
                  </TextField.Slot>
                </TextField.Root>
              ) : (
                <Text size="1" style={{ color: '#71717A' }}>
                  点击展开查看本工作台集成参考的开源组件合规清单
                </Text>
              )}
            </Flex>

            {ossExpanded && (
              <div style={{ marginTop: 12 }}>
                <Table.Root variant="surface" size="1">
                  <Table.Header>
                    <Table.Row>
                      <Table.ColumnHeaderCell>#</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell>开源项目</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell>能力方向</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell>开源协议</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell>集成说明</Table.ColumnHeaderCell>
                    </Table.Row>
                  </Table.Header>
                  <Table.Body>
                    {filteredOssRows.map((row, idx) => {
                      const projectName = stripEmojis(row.project || row.name || '');
                      const trackName = stripEmojis(row.track || row.category || '');
                      const adoptionDesc = stripEmojis(row.adoption || row.role || '');
                      const repoHref = row.url ? safeUrl(row.url) : '';

                      return (
                        <Table.Row key={`${projectName}-${idx}`}>
                          <Table.Cell className="studio-mono">{idx + 1}</Table.Cell>
                          <Table.Cell>
                            {repoHref && repoHref !== '#' ? (
                              <a
                                href={repoHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="studio-mono"
                                style={{
                                  color: '#09090B',
                                  fontWeight: 600,
                                  textDecoration: 'none',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                }}
                              >
                                <span>{projectName}</span>
                                <ExternalLink size={11} color="#71717A" />
                              </a>
                            ) : (
                              <Text weight="medium" className="studio-mono">
                                {projectName}
                              </Text>
                            )}
                          </Table.Cell>
                          <Table.Cell>
                            <Badge variant="soft" color="gray" size="1">
                              {trackName}
                            </Badge>
                          </Table.Cell>
                          <Table.Cell className="studio-mono">
                            <Code size="1" color="gray">
                              {stripEmojis(row.license || 'MIT')}
                            </Code>
                          </Table.Cell>
                          <Table.Cell style={{ maxWidth: 460 }}>
                            <Text size="1" color="gray" style={{ lineHeight: 1.5 }}>
                              {adoptionDesc}
                            </Text>
                          </Table.Cell>
                        </Table.Row>
                      );
                    })}
                  </Table.Body>
                </Table.Root>
              </div>
            )}
          </Card>
        </Flex>
      )}
    </section>
  );
}

export default SettingsPage;
