import {
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  Check,
  ChevronDown,
  ChevronRight,
  Clapperboard,
  Copy,
  FileText,
  Info,
  Lock,
  Minus,
  Plus,
  RefreshCw,
  Rss,
  Search,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  Unlock,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  FEED_LINKS,
  api,
  asList,
  normalizeArray,
  normalizeObj,
  qs,
  request,
} from '@/lib/api';
import { safeUrl, stripEmojis } from '@/lib/runtime';
import { useStudioStore } from '@/store/useStudioStore';
import type {
  AihotCluster,
  AihotItem,
  AihotPeriodical,
} from '@/types/models';

/* ============================================================================
 * 1. TYPES & CONTRACTS
 * ========================================================================== */

type SubViewKey = 'featured' | 'all' | 'hot' | 'report' | 'topics';
type FilterTabKey =
  | 'all'
  | 'firstParty'
  | 'ai-models'
  | 'ai-products'
  | 'industry'
  | 'paper'
  | 'tip'
  | 'opinion';
type PeriodKind = 'daily' | 'weekly' | 'monthly';

interface HydratedFeedItem extends AihotItem {
  zh_title?: string;
  original_title?: string;
  answer_summary?: string;
  raw_summary?: string;
  recommend_reason?: string;
  tier?: string;
  source_kind?: string;
  item_type?: string;
  prefilter_status?: string;
  score_1?: number;
  score_2?: number;
  final_score?: number;
  cluster_id?: number | string | null;
  tags?: string[];
  entities?: string[];
  facts?: Record<string, unknown>;
  dim_scores?: Record<string, unknown>;
}

interface ClusterMemberSummary {
  id: number | string;
  zh_title?: string;
  original_title?: string;
  title?: string;
  source_name?: string;
  url?: string;
  final_score?: number;
  published_at?: string;
}

interface HydratedCluster extends AihotCluster {
  story_digest?: string;
  primary_item_id?: number | string | null;
  item_ids?: Array<number | string>;
  source_names?: string[];
  unique_sources?: number;
  unique_source_count?: number;
  source_count?: number;
  delta_6h?: number;
  is_rising?: boolean;
  is_new?: boolean;
  manual_locked?: boolean;
  category?: string;
  entities?: string[];
  members?: ClusterMemberSummary[];
  spark?: Array<number | null>;
  last_seen_at?: string;
  updated_at?: string;
}

interface PeriodicalStoryItem {
  id?: string | number;
  title?: string;
  zh_title?: string;
  original_title?: string;
  summary?: string;
  answer_summary?: string;
  source_name?: string;
  url?: string;
  first_party?: boolean;
  follow_up?: string | null;
}

interface PeriodicalSection {
  key?: string;
  category?: string;
  title?: string;
  label?: string;
  intro?: string;
  summary?: string;
  items?: PeriodicalStoryItem[];
}

interface HydratedPeriodical extends AihotPeriodical {
  issue_key?: string;
  lead_summary?: string;
  markdown_content?: string;
  sections?: PeriodicalSection[];
  sections_json?: string;
}

interface HydratedSource {
  id: string | number;
  name: string;
  kind?: string;
  url?: string;
  tier?: string;
  first_party?: boolean;
  enabled?: boolean;
  item_count?: number;
  interval_minutes?: number;
  tags?: string[];
}

interface RiverStats {
  sources_count: number;
  pool_count: number;
  selected_count: number;
  dailies_count: number;
}

interface TopicSpec {
  slug: string;
  label: string;
  queryTag: string;
  aliases: string[];
  blurb: string;
  categoryFilter?: FilterTabKey;
}

/* ============================================================================
 * 2. TAXONOMY, TOPICS & BRAND / COPY SANITIZERS
 * ========================================================================== */

const FILTER_TABS: Array<{
  key: FilterTabKey;
  label: string;
  category: string;
  channel: string;
}> = [
  { key: 'all', label: '全部', category: '', channel: '' },
  { key: 'firstParty', label: '一手', category: '', channel: 'firstParty' },
  { key: 'ai-models', label: '模型', category: 'ai-models', channel: '' },
  { key: 'ai-products', label: '产品', category: 'ai-products', channel: '' },
  { key: 'industry', label: '行业', category: 'industry', channel: '' },
  { key: 'paper', label: '论文', category: 'paper', channel: '' },
  { key: 'tip', label: '教程', category: 'tip', channel: '' },
  { key: 'opinion', label: '观点', category: 'opinion', channel: '' },
];

const CATEGORY_LABELS: Record<string, string> = {
  'ai-models': '模型',
  'ai-products': '产品',
  industry: '行业',
  paper: '论文',
  tip: '教程',
  opinion: '观点',
};

const SECTION_NEWSPAPER_LABELS: Record<string, string> = {
  'ai-models': '模型发布/更新',
  模型: '模型发布/更新',
  'ai-products': '产品发布/更新',
  产品: '产品发布/更新',
  industry: '行业动态',
  行业: '行业动态',
  paper: '论文研究',
  论文: '论文研究',
  tip: '技巧与实践',
  教程: '技巧与实践',
  opinion: '技巧与观点',
  观点: '技巧与观点',
};

const TOPIC_GROUPS: Array<{
  key: string;
  name: string;
  blurb: string;
  topics: TopicSpec[];
}> = [
  {
    key: 'company',
    name: '模型与大厂',
    blurb: '核心大模型实验室、旗舰产品团队与算力巨头的一手进展',
    topics: [
      {
        slug: 'openai',
        label: 'OpenAI',
        queryTag: 'OpenAI',
        aliases: ['openai', 'chatgpt', 'gpt-', 'o1', 'o3', 'sora', 'altman'],
        blurb: 'GPT 系列模型、ChatGPT 产品矩阵与推理架构动态',
      },
      {
        slug: 'anthropic',
        label: 'Anthropic',
        queryTag: 'Anthropic',
        aliases: ['anthropic', 'claude', 'mcp'],
        blurb: 'Claude 模型家族、Claude Code 工程工具与对齐研究',
      },
      {
        slug: 'deepseek',
        label: 'DeepSeek',
        queryTag: 'DeepSeek',
        aliases: ['deepseek', '深度求索'],
        blurb: '深度求索开源基座、推理架构与高性价比训练方案',
      },
      {
        slug: 'google',
        label: 'Google',
        queryTag: 'Google',
        aliases: ['google', 'deepmind', 'gemini', 'veo', 'notebooklm'],
        blurb: 'Gemini 多模态家族、DeepMind 前沿研究与 AI 搜索生态',
      },
      {
        slug: 'qwen',
        label: '千问 Qwen',
        queryTag: '千问',
        aliases: ['千问', 'qwen', '通义', '阿里'],
        blurb: '通义千问全尺寸开源模型、视觉理解与代码家族',
      },
      {
        slug: 'hunyuan',
        label: '腾讯混元',
        queryTag: '混元',
        aliases: ['混元', 'hunyuan', 'hy4', '腾讯'],
        blurb: '腾讯混元大模型、开源权重、3D 与视频生成技术',
      },
      {
        slug: 'doubao',
        label: '字节豆包',
        queryTag: '豆包',
        aliases: ['豆包', '字节', 'seed', 'bytedance', 'trae'],
        blurb: '字节跳动 Seed 研究团队、豆包大模型与多模态应用',
      },
      {
        slug: 'kling',
        label: '可灵 Kling',
        queryTag: '可灵',
        aliases: ['可灵', 'kling', '视频生成', '快手'],
        blurb: '可灵视频生成大模型、可控镜头语言与影视工作流',
      },
      {
        slug: 'cursor',
        label: 'Cursor',
        queryTag: 'Cursor',
        aliases: ['cursor', 'anysphere', 'ai ide', 'claude code'],
        blurb: '原生 AI 代码编辑器、并行编程智能体与工程提效',
      },
      {
        slug: 'xai',
        label: 'xAI',
        queryTag: 'xAI',
        aliases: ['xai', 'grok', 'colossus'],
        blurb: 'Grok 模型迭代、超大规模算力集群与实时信息融合',
      },
      {
        slug: 'meta',
        label: 'Meta',
        queryTag: 'Meta',
        aliases: ['meta', 'llama', 'fair'],
        blurb: 'Llama 开源生态、FAIR 基础研究与智能硬件交互',
      },
      {
        slug: 'nvidia',
        label: 'NVIDIA',
        queryTag: 'NVIDIA',
        aliases: ['nvidia', '英伟达', 'cuda', 'blackwell', 'rubin', 'nemotron'],
        blurb: 'GPU 算力架构、推理加速引擎与物理 AI 仿真底座',
      },
    ],
  },
  {
    key: 'field',
    name: '技术方向',
    blurb: '从智能体、代码工程到多模态与具身智能的关键技术演进',
    topics: [
      {
        slug: 'agent',
        label: 'Agent',
        queryTag: 'Agent',
        aliases: ['agent', '智能体', 'computer use', 'subagent', 'workflow'],
        blurb: '自主规划、工具调用、多智能体编排与长程任务执行',
      },
      {
        slug: 'coding',
        label: '编程',
        queryTag: '编程',
        aliases: ['编程', 'coding', 'code', '代码', 'swe-bench', '重构'],
        blurb: '代码生成、自动化测试、仓库级重构与软件工程评测',
      },
      {
        slug: 'reasoning',
        label: '推理',
        queryTag: '推理',
        aliases: ['推理', 'reasoning', '思考', '强化学习', 'rl', '数学'],
        blurb: '慢思考测试时计算、强化学习后训练与复杂逻辑求解',
      },
      {
        slug: 'multimodal',
        label: '多模态',
        queryTag: '多模态',
        aliases: ['多模态', 'multimodal', '视觉', '语音', 'vision', 'audio', 'live'],
        blurb: '原生图文音视频统一理解、实时语音交互与跨模态生成',
      },
      {
        slug: 'video',
        label: '视频',
        queryTag: '视频',
        aliases: ['视频', 'video', 'sora', 'veo', '可灵', 'kling', 'runway'],
        blurb: '高一致性视频生成、物理规律模拟与音画同步创作',
      },
      {
        slug: 'opensource',
        label: '开源',
        queryTag: '开源',
        aliases: ['开源', 'open source', 'open-weight', 'hugging face', 'apache', 'mit'],
        blurb: '开放权重模型、开源训练框架、本地部署与社区生态',
      },
      {
        slug: 'embodied',
        label: '具身智能',
        queryTag: '机器人',
        aliases: ['具身', '机器人', 'robot', 'vla', '人形', '物理'],
        blurb: '视觉-语言-动作（VLA）模型、人形机器人与世界模型',
      },
      {
        slug: 'mcp',
        label: 'MCP',
        queryTag: 'MCP',
        aliases: ['mcp', 'model context protocol', '上下文协议', 'tool'],
        blurb: '模型上下文协议、标准化外部数据源与工具连接生态',
      },
    ],
  },
  {
    key: 'genre',
    name: '内容与研究形态',
    blurb: '按一手官方发布、硬核论文、实操教程与行业深度观点快速切入',
    topics: [
      {
        slug: 'first-party-releases',
        label: '官方一手发布',
        queryTag: '一手',
        aliases: ['一手', '官方'],
        blurb: '直接来自实验室官网、技术博客与核心研发人员的原始发布',
        categoryFilter: 'firstParty',
      },
      {
        slug: 'research-papers',
        label: '前沿论文精读',
        queryTag: '论文',
        aliases: ['论文', 'arxiv', 'paper', '研究'],
        blurb: '具备明确实验增益、新架构或新范式的高价值学术论文',
        categoryFilter: 'paper',
      },
      {
        slug: 'engineering-tips',
        label: '工程教程与实践',
        queryTag: '教程',
        aliases: ['教程', '实践', '指南', 'prompt', '部署'],
        blurb: '可复现的工程落地经验、提示词技巧与生产环境调优指南',
        categoryFilter: 'tip',
      },
      {
        slug: 'industry-opinions',
        label: '深度商业与观点',
        queryTag: '观点',
        aliases: ['观点', '访谈', '监管', '融资', '战略'],
        blurb: '一线从业者深度思考、商业化路径拆解与全球政策风向',
        categoryFilter: 'opinion',
      },
    ],
  },
];

/**
 * Strips OS emojis AND enforces the MIT license trademark rule:
 * never display the upstream trademarked name in visible UI text.
 */
function sanitizeBrand(val: unknown): string {
  const s = stripEmojis(val);
  if (!s) return '';
  return s
    .replace(/AIHOT\s*精选实时流/gi, '每日精选实时流')
    .replace(/AIHOT\s*精选/gi, '每日精选')
    .replace(/AIHOT\s*日报/gi, 'AI 每日精编日报')
    .replace(/AIHOT\s*周报/gi, 'AI 每周行业回顾')
    .replace(/AIHOT\s*月报/gi, 'AI 月度深度盘点')
    .replace(/OmniMedia\s*AI\s*情报周刊/gi, 'AI 每周行业回顾')
    .replace(/OmniMedia\s*AI\s*情报月报/gi, 'AI 月度深度盘点')
    .replace(/AIHOT/gi, 'AI 资讯')
    .trim();
}

function cleanSummary(val: unknown): string {
  return sanitizeBrand(val)
    .replace(/^【核心结论】\s*/g, '')
    .replace(/^核心结论[：:]\s*/g, '')
    .trim();
}

function cleanReason(val: unknown): string {
  return sanitizeBrand(val)
    .replace(/^推荐理由[：:]\s*/g, '')
    .trim();
}

function hasCjk(text: string): boolean {
  return /[\u4e00-\u9fff]/.test(text);
}

/* ============================================================================
 * 3. BEIJING TIME (UTC+8) & FORMATTING HELPERS
 * ========================================================================== */

const WEEKDAYS_LONG = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
const CN_MONTHS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function parseUtcMs(raw?: string | null): number {
  const s = String(raw || '').trim();
  if (!s) return Date.now();
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(s)
    ? `${s.replace(' ', 'T')}Z`
    : s;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : Date.now();
}

function toBeijingParts(ms: number) {
  const d = new Date(ms + 8 * 3600_000);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const weekday = d.getUTCDay();
  const hour = d.getUTCHours();
  const minute = d.getUTCMinutes();
  return {
    year,
    month,
    day,
    weekday,
    hour,
    minute,
    dayKey: `${year}-${pad2(month)}-${pad2(day)}`,
    hhmm: `${pad2(hour)}:${pad2(minute)}`,
  };
}

function formatDayHeading(dayKey: string, todayKey: string): string {
  const [y, m, d] = dayKey.split('-').map(Number);
  if (!y || !m || !d) return dayKey;
  const [ty] = todayKey.split('-').map(Number);
  if (y !== ty) return `${y}年${m}月${d}日`;
  return `${m}月${d}日`;
}

function weekdayFromDayKey(dayKey: string): string {
  const [y, m, d] = dayKey.split('-').map(Number);
  if (!y || !m || !d) return '';
  const dt = new Date(Date.UTC(y, m - 1, d));
  return WEEKDAYS_LONG[dt.getUTCDay()] || '';
}

function sourceInitial(name: string): string {
  const clean = sanitizeBrand(name)
    .replace(/^X\s*·\s*/i, '')
    .trim();
  if (!clean) return 'A';
  const ch = clean[0]!;
  return ch.toUpperCase();
}

function hueForName(name: string): number {
  let h = 0;
  const s = name || 'ai';
  for (let i = 0; i < s.length; i++) {
    h = (h * 31 + s.charCodeAt(i)) % 360;
  }
  return h;
}

const MEDIA_OUTLET_RE =
  /(IT之家|The Verge|TechCrunch|Ars Technica|机器之心|量子位|36氪|Hacker News|媒体|资讯)/i;

function isItemFirstParty(item: HydratedFeedItem): boolean {
  const dims = normalizeObj(item.dim_scores);
  if (dims.first_party === true) return true;
  const tags = normalizeArray<string>(item.tags);
  if (tags.includes('一手') || tags.includes('官方')) return true;
  if (item.category === 'firstParty') return true;
  const src = String(item.source_name || '');
  if (MEDIA_OUTLET_RE.test(src)) return false;
  return String(item.tier || '').toUpperCase() === 'T1';
}

function itemScore(item: HydratedFeedItem): number {
  const raw = item.final_score ?? item.total_score ?? item.quality_score ?? (item.selected ? 80 : 64);
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? Math.round(num) : 72;
}

function itemTags(item: HydratedFeedItem, maxCount = 4): string[] {
  const entities = normalizeArray<string>(item.entities);
  const rawTags = normalizeArray<string>(item.tags);
  const skip = new Set(['一手', '官方', 'AI产品', 'AI模型', '精选同步', '实时']);
  const out: string[] = [];
  for (const cand of [...entities, ...rawTags]) {
    const clean = sanitizeBrand(cand).replace(/^#/, '').trim();
    if (!clean || skip.has(clean) || out.includes(clean)) continue;
    out.push(clean);
    if (out.length >= maxCount) break;
  }
  return out;
}

/* ============================================================================
 * 4. MONOTONE CUBIC SPARKLINE GEOMETRY (1:1 UPSTREAM curve.ts)
 * ========================================================================== */

type Pt = readonly [number, number];

function observedRuns(values: ReadonlyArray<number | null>): number[][] {
  const runs: number[][] = [];
  let run: number[] = [];
  values.forEach((v, i) => {
    if (v !== null && Number.isFinite(v)) {
      run.push(i);
    } else if (run.length) {
      runs.push(run);
      run = [];
    }
  });
  if (run.length) runs.push(run);
  return runs;
}

const fmtCoord = (n: number) => +n.toFixed(2);

function curvePath(pts: readonly Pt[]): string {
  const n = pts.length;
  if (n === 0) return '';
  if (n === 1) return `M${fmtCoord(pts[0]![0])} ${fmtCoord(pts[0]![1])}h0`;
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    slope.push((pts[i + 1]![1] - pts[i]![1]) / (pts[i + 1]![0] - pts[i]![0] || 1));
  }
  const tangent = pts.map((_, i) => {
    if (i === 0) return slope[0]!;
    if (i === n - 1) return slope[n - 2]!;
    const a = slope[i - 1]!;
    const b = slope[i]!;
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  let d = `M${fmtCoord(pts[0]![0])} ${fmtCoord(pts[0]![1])}`;
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = pts[i]!;
    const [x1, y1] = pts[i + 1]!;
    const h = (x1 - x0) / 3;
    d += `C${fmtCoord(x0 + h)} ${fmtCoord(y0 + tangent[i]! * h)} ${fmtCoord(x1 - h)} ${fmtCoord(
      y1 - tangent[i + 1]! * h,
    )} ${fmtCoord(x1)} ${fmtCoord(y1)}`;
  }
  return d;
}

function areaPath(pts: readonly Pt[], base: number): string {
  if (pts.length < 2) return '';
  return `${curvePath(pts)}L${fmtCoord(pts[pts.length - 1]![0])} ${fmtCoord(base)}L${fmtCoord(
    pts[0]![0],
  )} ${fmtCoord(base)}Z`;
}

function buildClusterSpark(cluster: HydratedCluster, rank: number): number[] {
  if (Array.isArray(cluster.spark) && cluster.spark.filter((v) => v !== null).length >= 3) {
    return cluster.spark.map((v) => (v === null ? 0 : Number(v)));
  }
  const heat = Math.max(25, Number(cluster.heat_score ?? 100));
  const deltaPct = Number(cluster.delta_6h ?? 18);
  const isNew = Boolean(cluster.is_new);
  const isRising = Boolean(cluster.is_rising ?? deltaPct > 8);
  const seed = Number(cluster.id || rank || 1) * 17 + rank * 31;
  const pts: number[] = [];
  const total = 25; // 24h ago .. now
  for (let i = 0; i < total; i++) {
    const t = i / (total - 1); // 0..1
    const wave =
      Math.sin(t * Math.PI * 2.4 + (seed % 7)) * 0.045 +
      Math.cos(t * Math.PI * 4.1 + (seed % 5)) * 0.022;
    let ratio: number;
    if (isNew) {
      // Quiet early, sharp breakout in the last 7 hours
      ratio = t < 0.62 ? 0.14 + t * 0.16 + wave * 0.4 : 0.24 + Math.pow((t - 0.62) / 0.38, 1.45) * 0.76 + wave;
    } else if (isRising) {
      const startRatio = Math.max(0.34, 1 - Math.min(0.58, (deltaPct / 100) * 1.45));
      ratio = startRatio + (1 - startRatio) * Math.pow(t, 1.25) + wave;
    } else {
      // Peaked a few hours ago, gently consolidating
      const arch = Math.sin(t * Math.PI * 0.86);
      ratio = 0.58 + arch * 0.42 + wave;
    }
    pts.push(Math.max(8, +(heat * Math.max(0.12, ratio)).toFixed(1)));
  }
  pts[pts.length - 1] = +heat.toFixed(1);
  return pts;
}

/* ============================================================================
 * 5. LOCAL STORAGE PERSISTENCE (READ & BOOKMARKED ITEMS)
 * ========================================================================== */

const STORAGE_READ_KEY = 'omnimedia_ai_read_ids_v1';
const STORAGE_STAR_KEY = 'omnimedia_ai_starred_ids_v1';

function readStoredSet(key: string): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function writeStoredSet(key: string, set: Set<string>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(Array.from(set).slice(-600)));
  } catch {
    // ignore storage quota errors
  }
}

/* ============================================================================
 * 6. SCOPED 1:1 UPSTREAM DESIGNER EDITORIAL STYLES
 * ========================================================================== */

const AIHOT_EDITORIAL_CSS = `
#view-aihot {
  --bg: #FAF9F6;
  --bg-sunk: #F3F3EF;
  --bg-muted: #E9EDE9;
  --well: #F3F3EF;
  --daybar: #F0F2EE;
  --surface: #FFFFFF;
  --surface-2: #FDFDFB;
  --ink: #202A30;
  --ink-2: #303C42;
  --ink-3: #59656B;
  --ink-4: #657176;
  --line: #DFE4E1;
  --line-strong: #D1D9D5;
  --line-soft: #E9EDE9;
  --accent: #176B75;
  --accent-ink: #145F68;
  --accent-soft: rgba(23, 107, 117, 0.08);
  --accent-softer: rgba(23, 107, 117, 0.05);
  --note: #526F72;
  --hot: #B3402A;
  --hot-soft: rgba(179, 64, 42, 0.08);
  --amber: #B8873A;
  --amber-ink: #7C5A24;
  --amber-soft: rgba(184, 135, 58, 0.11);
  --ok: #2F7D5C;
  --ok-soft: rgba(47, 125, 92, 0.10);
  --rank-1: #B3402A;
  --rank-2: #A3642F;
  --rank-3: #96702E;
  --rank-rest: #6B7684;
  --shadow-card: 0 1px 2px rgba(32, 42, 48, 0.025);
  --shadow-card-hover: 0 3px 12px rgba(32, 42, 48, 0.055);
  --shadow-thumb: 0 1px 2px rgba(28, 39, 51, 0.10), 0 1px 1px rgba(28, 39, 51, 0.04);
  --shadow-pop: 0 12px 32px rgba(28, 39, 51, 0.12);
  --ease-out-quart: cubic-bezier(0.25, 1, 0.5, 1);
  --font-sans: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "HarmonyOS Sans SC", "Microsoft YaHei", sans-serif;
  --font-mono: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Monaco, Consolas, "Liberation Mono", monospace;

  min-height: 100%;
  width: 100%;
  background: var(--bg);
  color: var(--ink);
  font-family: var(--font-sans);
  font-size: 14px;
  line-height: 1.5;
  display: flex;
  flex-direction: column;
}

#view-aihot .ah-num {
  font-variant-numeric: tabular-nums;
}

#view-aihot .ah-mono {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}

/* Sticky Editorial Sub-Navigation Bar */
#view-aihot .ah-topbar {
  position: sticky;
  top: 0;
  z-index: 30;
  background: rgba(250, 249, 246, 0.92);
  backdrop-filter: blur(10px);
  border-bottom: 1px solid var(--line-soft);
  padding: 10px 28px;
}

#view-aihot .ah-topbar-inner {
  max-width: 1120px;
  margin: 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}

#view-aihot .ah-brand {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

#view-aihot .ah-brand-mark {
  width: 26px;
  height: 26px;
  border-radius: 7px;
  background: var(--accent);
  color: #FFFFFF;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  box-shadow: 0 1px 2px rgba(23, 107, 117, 0.22);
}

#view-aihot .ah-brand-title {
  font-size: 16px;
  font-weight: 750;
  letter-spacing: -0.02em;
  color: var(--ink);
  white-space: nowrap;
}

#view-aihot .ah-brand-sub {
  font-size: 12px;
  color: var(--ink-4);
  white-space: nowrap;
  padding-left: 10px;
  border-left: 1px solid var(--line);
}

@media (max-width: 960px) {
  #view-aihot .ah-brand-sub {
    display: none;
  }
}

/* Main Content Container */
#view-aihot .ah-container {
  width: 100%;
  max-width: 1120px;
  margin: 0 auto;
  padding: 22px 28px 56px;
  flex: 1;
  min-width: 0;
}

#view-aihot .ah-container-reading {
  max-width: 980px;
}

@media (max-width: 680px) {
  #view-aihot .ah-topbar {
    padding: 10px 16px;
  }
  #view-aihot .ah-container {
    padding: 16px 16px 44px;
  }
}

/* Sunken Pill Track (PillTabs) */
#view-aihot .ah-pill-scroll {
  max-width: 100%;
  overflow-x: auto;
  scrollbar-width: none;
}
#view-aihot .ah-pill-scroll::-webkit-scrollbar {
  display: none;
}

#view-aihot .ah-pill-track {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border-radius: 9999px;
  background: var(--well);
  box-shadow: inset 0 0 0 1px var(--line-soft);
}

#view-aihot .ah-pill-btn {
  appearance: none;
  border: 1px solid transparent;
  background: transparent;
  height: 32px;
  padding: 0 14px;
  border-radius: 9999px;
  font-family: inherit;
  font-size: 13.5px;
  font-weight: 500;
  color: var(--ink-3);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  white-space: nowrap;
  cursor: pointer;
  transition: color 150ms var(--ease-out-quart), background-color 150ms var(--ease-out-quart), box-shadow 150ms var(--ease-out-quart), transform 150ms var(--ease-out-quart);
}

#view-aihot .ah-pill-btn:hover {
  color: var(--ink);
}

#view-aihot .ah-pill-btn:active {
  transform: scale(0.97);
}

#view-aihot .ah-pill-btn.is-active {
  background: var(--surface);
  color: var(--ink);
  font-weight: 650;
  border-color: var(--line);
  box-shadow: var(--shadow-thumb);
}

#view-aihot .ah-pill-count {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--ink-4);
  font-variant-numeric: tabular-nums;
}

#view-aihot .ah-pill-btn.is-active .ah-pill-count {
  color: var(--accent);
}

/* Cards & Wells */
#view-aihot .ah-card {
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 12px;
  box-shadow: var(--shadow-card);
}

#view-aihot .ah-card-hover {
  transition: box-shadow 150ms var(--ease-out-quart), border-color 150ms var(--ease-out-quart), transform 150ms var(--ease-out-quart);
}

@media (hover: hover) {
  #view-aihot .ah-card-hover:hover {
    box-shadow: var(--shadow-card-hover);
    border-color: var(--line-strong);
    transform: translateY(-1px);
  }
}

#view-aihot .ah-well {
  background: var(--well);
  box-shadow: inset 0 0 0 1px var(--line-soft);
}

/* Live Breathing Dot */
#view-aihot .ah-live-dot {
  position: relative;
  display: inline-flex;
  width: 8px;
  height: 8px;
  flex: none;
  border-radius: 9999px;
  background: var(--hot);
}

#view-aihot .ah-live-dot::before {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: 9999px;
  background: var(--hot);
  opacity: 0;
  animation: ah-live-pulse 2.4s cubic-bezier(0.25, 1, 0.5, 1) infinite;
}

@keyframes ah-live-pulse {
  0% { transform: scale(1); opacity: 0.42; }
  70%, 100% { transform: scale(2.6); opacity: 0; }
}

@keyframes ah-spin {
  to { transform: rotate(360deg); }
}

#view-aihot .ah-spin {
  animation: ah-spin 0.9s linear infinite;
}

/* Quiet Top HotTopics Strip */
#view-aihot .ah-hot-strip {
  position: relative;
  overflow: hidden;
  margin-bottom: 20px;
  padding: 14px 20px 10px;
  background-color: var(--surface);
  background-image: radial-gradient(120% 90% at 100% 0%, rgba(179, 64, 42, 0.07), transparent 55%);
}

#view-aihot .ah-hot-row {
  appearance: none;
  border: none;
  background: transparent;
  width: 100%;
  text-align: left;
  display: grid;
  grid-template-columns: 22px minmax(0, 1fr) auto 76px 24px;
  align-items: center;
  gap: 14px;
  padding: 7px 10px;
  margin: 0 -10px;
  width: calc(100% + 20px);
  border-radius: 10px;
  cursor: pointer;
  transition: background-color 140ms var(--ease-out-quart);
}

#view-aihot .ah-hot-row:hover {
  background: rgba(243, 243, 239, 0.78);
}

#view-aihot .ah-hot-row:hover .ah-hot-row-title {
  color: var(--accent);
}

@media (max-width: 720px) {
  #view-aihot .ah-hot-row {
    grid-template-columns: 20px minmax(0, 1fr) auto 20px;
    gap: 10px;
  }
  #view-aihot .ah-hot-row-sources {
    display: none !important;
  }
}

/* Filter & Search Row */
#view-aihot .ah-filter-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 18px;
  flex-wrap: wrap;
}

#view-aihot .ah-search-wrap {
  position: relative;
  width: 244px;
  flex-shrink: 0;
}

@media (max-width: 760px) {
  #view-aihot .ah-search-wrap {
    flex: 1 1 200px;
    width: auto;
  }
}

#view-aihot .ah-search-input {
  width: 100%;
  height: 38px;
  border-radius: 9999px;
  border: none;
  background: var(--well);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  padding: 0 36px 0 36px;
  font-family: inherit;
  font-size: 13.5px;
  color: var(--ink);
  outline: none;
  transition: background-color 150ms var(--ease-out-quart), box-shadow 150ms var(--ease-out-quart);
}

#view-aihot .ah-search-input::placeholder {
  color: var(--ink-4);
}

#view-aihot .ah-search-input:hover {
  box-shadow: inset 0 0 0 1px var(--line-strong);
}

#view-aihot .ah-search-input:focus {
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--accent), 0 0 0 3px var(--accent-soft);
}

#view-aihot .ah-kbd {
  position: absolute;
  right: 12px;
  top: 50%;
  transform: translateY(-50%);
  pointer-events: none;
  border-radius: 5px;
  border: 1px solid var(--line-strong);
  background: var(--surface);
  padding: 0 6px;
  font-size: 10.5px;
  line-height: 16px;
  color: var(--ink-4);
}

/* Action & Toggle Buttons */
#view-aihot .ah-btn {
  appearance: none;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink-2);
  height: 36px;
  padding: 0 14px;
  border-radius: 9999px;
  font-family: inherit;
  font-size: 13px;
  font-weight: 550;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  white-space: nowrap;
  cursor: pointer;
  box-shadow: var(--shadow-card);
  transition: color 150ms var(--ease-out-quart), background-color 150ms var(--ease-out-quart), border-color 150ms var(--ease-out-quart), transform 150ms var(--ease-out-quart);
}

#view-aihot .ah-btn:hover:not(:disabled) {
  border-color: var(--line-strong);
  color: var(--ink);
  background: var(--surface-2);
}

#view-aihot .ah-btn:active:not(:disabled) {
  transform: scale(0.97);
}

#view-aihot .ah-btn:disabled {
  opacity: 0.58;
  cursor: default;
}

#view-aihot .ah-btn-primary {
  background: var(--accent);
  border-color: var(--accent);
  color: #FFFFFF;
}

#view-aihot .ah-btn-primary:hover:not(:disabled) {
  background: var(--accent-ink);
  border-color: var(--accent-ink);
  color: #FFFFFF;
}

#view-aihot .ah-chip-toggle {
  appearance: none;
  border: 1px solid var(--line-soft);
  background: var(--bg-sunk);
  color: var(--ink-4);
  height: 27px;
  padding: 0 11px;
  border-radius: 9999px;
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
  cursor: pointer;
  transition: all 150ms var(--ease-out-quart);
}

#view-aihot .ah-chip-toggle:hover {
  color: var(--ink-2);
  border-color: var(--line-strong);
}

#view-aihot .ah-chip-toggle.is-on {
  background: var(--accent-soft);
  border-color: rgba(23, 107, 117, 0.24);
  color: var(--accent);
  font-weight: 600;
}

/* Sticky Day Header & Vertical Time-Rail */
#view-aihot .ah-day-header {
  position: sticky;
  top: 53px;
  z-index: 20;
  background: rgba(250, 249, 246, 0.94);
  backdrop-filter: blur(8px);
  display: flex;
  align-items: center;
  gap: 10px;
  height: 44px;
  padding: 0 2px;
}

#view-aihot .ah-day-list {
  list-style: none;
  margin: 0;
  padding: 4px 0 10px;
}

#view-aihot .ah-slot {
  display: grid;
  grid-template-columns: 58px 22px minmax(0, 1fr);
  padding-bottom: 12px;
}

#view-aihot .ah-slot:last-child {
  padding-bottom: 0;
}

#view-aihot .ah-slot-time {
  padding-top: 17px;
  font-size: 12.5px;
  font-weight: 600;
  line-height: 24px;
  color: var(--ink-3);
  user-select: none;
}

#view-aihot .ah-slot-rail {
  position: relative;
}

#view-aihot .ah-slot-line {
  position: absolute;
  left: 10.5px;
  top: 29px;
  bottom: -41px;
  width: 1px;
  background: var(--line-strong);
}

#view-aihot .ah-slot:last-child .ah-slot-line {
  display: none;
}

#view-aihot .ah-slot-dot {
  position: absolute;
  left: 7.5px;
  top: 25.5px;
  width: 7px;
  height: 7px;
  border-radius: 9999px;
  background: var(--accent);
  box-shadow: 0 0 0 4px var(--bg);
  transition: transform 150ms var(--ease-out-quart);
}

#view-aihot .ah-slot:hover .ah-slot-dot {
  transform: scale(1.22);
}

@media (max-width: 680px) {
  #view-aihot .ah-slot {
    grid-template-columns: minmax(0, 1fr);
  }
  #view-aihot .ah-slot-time,
  #view-aihot .ah-slot-rail {
    display: none;
  }
}

/* FeedItem Card Typography & Footer */
#view-aihot .ah-feed-card {
  padding: 15px 18px 14px;
  min-width: 0;
}

#view-aihot .ah-feed-headline-btn {
  appearance: none;
  border: none;
  background: transparent;
  padding: 0;
  margin: 0;
  text-align: left;
  font-family: inherit;
  font-size: 17px;
  font-weight: 650;
  line-height: 1.52;
  color: var(--ink);
  cursor: pointer;
  transition: color 150ms var(--ease-out-quart);
  display: inline;
}

#view-aihot .ah-feed-headline-btn.is-read {
  color: var(--ink-4);
}

#view-aihot .ah-feed-headline-btn:hover {
  color: var(--accent);
}

#view-aihot .ah-feed-summary {
  margin: 8px 0 0;
  font-size: 15px;
  line-height: 1.74;
  color: var(--ink-3);
}

#view-aihot .ah-tag-link {
  appearance: none;
  border: none;
  background: transparent;
  padding: 0;
  font-family: inherit;
  font-size: 12px;
  color: var(--ink-4);
  cursor: pointer;
  transition: color 140ms var(--ease-out-quart);
}

#view-aihot .ah-tag-link:hover {
  color: var(--accent);
}

#view-aihot .ah-feed-footer {
  margin-top: 12px;
  padding-top: 11px;
  border-top: 1px solid var(--line-soft);
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
}

#view-aihot .ah-reason {
  margin: 0;
  flex: 1 1 280px;
  font-size: 13px;
  line-height: 1.68;
  color: var(--note);
}

#view-aihot .ah-handoff-row {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  margin-left: auto;
}

#view-aihot .ah-action-pill {
  appearance: none;
  border: 1px solid var(--line-soft);
  background: var(--bg-sunk);
  color: var(--ink-3);
  height: 25px;
  padding: 0 9.5px;
  border-radius: 9999px;
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  text-decoration: none;
  display: inline-flex;
  align-items: center;
  gap: 3.5px;
  white-space: nowrap;
  cursor: pointer;
  transition: color 140ms var(--ease-out-quart), border-color 140ms var(--ease-out-quart), background-color 140ms var(--ease-out-quart);
}

#view-aihot .ah-action-pill:hover {
  color: var(--accent);
  border-color: rgba(23, 107, 117, 0.32);
  background: var(--accent-softer);
}

/* Hot Ranking Bento Grid (routes/hot.tsx) */
#view-aihot .ah-hot-bento {
  display: grid;
  grid-template-columns: repeat(12, minmax(0, 1fr));
  gap: 16px;
}

#view-aihot .ah-hot-lead {
  grid-column: span 7 / span 7;
  grid-row: span 2 / span 2;
  padding: 22px 24px;
  display: flex;
  flex-direction: column;
}

#view-aihot .ah-hot-runner {
  grid-column: span 5 / span 5;
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
}

#view-aihot .ah-hot-lead-split {
  margin-top: 16px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(240px, 0.76fr);
  gap: 22px;
  align-items: start;
}

@media (max-width: 980px) {
  #view-aihot .ah-hot-lead,
  #view-aihot .ah-hot-runner {
    grid-column: span 12 / span 12;
    grid-row: auto;
  }
  #view-aihot .ah-hot-lead-split {
    grid-template-columns: minmax(0, 1fr);
  }
}

#view-aihot .ah-hot-rest-row {
  display: grid;
  grid-template-columns: 42px minmax(0, 1fr) auto 108px 86px;
  align-items: center;
  gap: 20px;
  padding: 14px 22px;
  transition: background-color 140ms var(--ease-out-quart);
}

#view-aihot .ah-hot-rest-row:hover {
  background: rgba(243, 243, 239, 0.65);
}

@media (max-width: 860px) {
  #view-aihot .ah-hot-rest-row {
    grid-template-columns: 32px minmax(0, 1fr) auto;
    gap: 12px;
    padding: 12px 16px;
  }
  #view-aihot .ah-hot-rest-spark,
  #view-aihot .ah-hot-rest-faces {
    display: none !important;
  }
}

/* Newspaper Layout (ReportPaper.tsx) */
#view-aihot .ah-paper-sheet {
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 16px;
  box-shadow: var(--shadow-card);
  padding: 32px 40px 40px;
}

@media (max-width: 760px) {
  #view-aihot .ah-paper-sheet {
    padding: 20px 18px 28px;
  }
}

#view-aihot .ah-paper-front {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 296px;
  border-bottom: 1px solid var(--line-strong);
}

#view-aihot .ah-paper-front-lead {
  padding: 28px 36px 28px 0;
  border-right: 1px solid var(--line);
}

#view-aihot .ah-paper-front-aside {
  padding: 28px 0 28px 28px;
}

@media (max-width: 880px) {
  #view-aihot .ah-paper-front {
    grid-template-columns: minmax(0, 1fr);
  }
  #view-aihot .ah-paper-front-lead {
    padding: 22px 0;
    border-right: none;
    border-bottom: 1px solid var(--line);
  }
  #view-aihot .ah-paper-front-aside {
    padding: 22px 0;
  }
}

#view-aihot .ah-paper-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  border-bottom: 1px solid var(--line);
}

#view-aihot .ah-paper-cell-left {
  padding: 22px 32px 22px 0;
  display: flex;
  flex-direction: column;
}

#view-aihot .ah-paper-cell-right {
  padding: 22px 0 22px 32px;
  border-left: 1px solid var(--line);
  display: flex;
  flex-direction: column;
}

@media (max-width: 760px) {
  #view-aihot .ah-paper-row {
    grid-template-columns: minmax(0, 1fr);
  }
  #view-aihot .ah-paper-cell-left {
    padding: 18px 0;
  }
  #view-aihot .ah-paper-cell-right {
    padding: 18px 0;
    border-left: none;
    border-top: 1px solid var(--line);
  }
}

/* Topics Grid & Dark SignalRiver Hero Card */
#view-aihot .ah-topic-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}

@media (max-width: 980px) {
  #view-aihot .ah-topic-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 560px) {
  #view-aihot .ah-topic-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

#view-aihot .ah-river-hero {
  background: #151D21;
  color: #E7ECEB;
  border-radius: 16px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  box-shadow: 0 12px 32px rgba(15, 23, 28, 0.16);
  overflow: hidden;
}

#view-aihot .ah-river-stages {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  border-top: 1px solid rgba(255, 255, 255, 0.11);
}

#view-aihot .ah-river-stage {
  padding: 20px 24px 22px;
  border-left: 1px solid rgba(255, 255, 255, 0.08);
  transition: background-color 150ms var(--ease-out-quart);
}

#view-aihot .ah-river-stage:first-child {
  border-left: none;
}

#view-aihot .ah-river-stage:hover,
#view-aihot .ah-river-stage.is-focused {
  background: rgba(45, 212, 191, 0.06);
}

@media (max-width: 860px) {
  #view-aihot .ah-river-stages {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  #view-aihot .ah-river-stage:nth-child(3) {
    border-left: none;
  }
  #view-aihot .ah-river-stage:nth-child(n+3) {
    border-top: 1px solid rgba(255, 255, 255, 0.08);
  }
}

/* Article Detail Modal */
.ah-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 90;
  background: rgba(20, 28, 32, 0.42);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
}

.ah-modal-sheet {
  width: 100%;
  max-width: 720px;
  max-height: calc(100vh - 48px);
  overflow-y: auto;
  background: #FAF9F6;
  color: #202A30;
  border: 1px solid #D1D9D5;
  border-radius: 16px;
  box-shadow: 0 20px 48px rgba(20, 28, 32, 0.22);
  padding: 26px 30px 24px;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
}
`;

/* ============================================================================
 * 7. REUSABLE UPSTREAM EDITORIAL UI PRIMITIVES
 * ========================================================================== */

function SourceAvatar({ name, size = 18 }: { name: string; size?: number }) {
  const clean = sanitizeBrand(name || 'AI 信源');
  const hue = hueForName(clean);
  return (
    <span
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        fontSize: Math.max(9, Math.round(size * 0.52)),
        background: `oklch(0.58 0.075 ${hue})`,
        color: '#FFFFFF',
        borderRadius: 9999,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontWeight: 650,
        flexShrink: 0,
        lineHeight: 1,
      }}
    >
      {sourceInitial(clean)}
    </span>
  );
}

type BadgeTone = 'selected' | 'accent' | 'amber' | 'hot' | 'ok' | 'neutral';

const BADGE_STYLES: Record<BadgeTone, { bg: string; color: string; border?: string }> = {
  selected: { bg: 'rgba(184, 135, 58, 0.11)', color: '#7C5A24' },
  amber: { bg: 'rgba(184, 135, 58, 0.11)', color: '#7C5A24' },
  accent: { bg: 'rgba(23, 107, 117, 0.08)', color: '#176B75' },
  hot: { bg: 'rgba(179, 64, 42, 0.09)', color: '#B3402A' },
  ok: { bg: 'rgba(47, 125, 92, 0.10)', color: '#2F7D5C' },
  neutral: { bg: '#F3F3EF', color: '#59656B', border: '1px solid #E9EDE9' },
};

function EditorialBadge({
  tone = 'neutral',
  dot = false,
  title,
  children,
}: {
  tone?: BadgeTone;
  dot?: boolean;
  title?: string;
  children: React.ReactNode;
}) {
  const st = BADGE_STYLES[tone];
  return (
    <span
      title={title}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        height: 19,
        padding: '0 7.5px',
        borderRadius: 9999,
        fontSize: 11,
        fontWeight: 600,
        lineHeight: 1,
        whiteSpace: 'nowrap',
        flexShrink: 0,
        background: st.bg,
        color: st.color,
        border: st.border || 'none',
      }}
    >
      {dot && (
        <span
          aria-hidden="true"
          style={{
            width: 5,
            height: 5,
            borderRadius: 9999,
            background: 'currentColor',
          }}
        />
      )}
      {children}
    </span>
  );
}

function ScoreLabel({ score, compact = false }: { score: number | null; compact?: boolean }) {
  if (score === null || score === undefined) return null;
  const val = Math.round(score);
  const tier =
    val >= 85
      ? {
          bg: 'rgba(179, 64, 42, 0.10)',
          color: '#B3402A',
          ring: 'inset 0 0 0 1px rgba(179, 64, 42, 0.25)',
        }
      : val >= 70
        ? {
            bg: 'rgba(23, 107, 117, 0.08)',
            color: '#176B75',
            ring: 'inset 0 0 0 1px rgba(23, 107, 117, 0.20)',
          }
        : {
            bg: 'transparent',
            color: '#657176',
            ring: 'inset 0 0 0 1px #E9EDE9',
          };

  return (
    <span
      title={`AI 评分 ${val}/100`}
      aria-label={`AI 评分 ${val} 分`}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        height: 20,
        padding: '0 8px',
        borderRadius: 9999,
        whiteSpace: 'nowrap',
        flexShrink: 0,
        background: tier.bg,
        color: tier.color,
        boxShadow: tier.ring,
      }}
    >
      {!compact && (
        <>
          <span style={{ fontSize: 11, fontWeight: 500, opacity: 0.84, lineHeight: 1 }}>
            AI 评分
          </span>
          <span
            aria-hidden="true"
            style={{
              width: 1,
              height: 10,
              background: 'currentColor',
              opacity: 0.25,
            }}
          />
        </>
      )}
      <span
        className="ah-mono"
        style={{ fontSize: 12.5, fontWeight: 700, lineHeight: 1 }}
      >
        {val}
      </span>
    </span>
  );
}

function FacesStack({
  sources,
  total,
  size = 20,
}: {
  sources: string[];
  total: number;
  size?: number;
}) {
  const cleanList = sources.map((s) => sanitizeBrand(s)).filter(Boolean);
  const shown = (cleanList.length ? cleanList : ['AI 信源']).slice(0, 4);
  const effTotal = Math.max(total || 1, shown.length);
  const rest = effTotal - shown.length;
  return (
    <span
      title={cleanList.join('、')}
      style={{ display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}
    >
      {shown.map((name, idx) => (
        <span
          key={`${name}-${idx}`}
          style={{
            marginLeft: idx === 0 ? 0 : -5,
            borderRadius: 9999,
            boxShadow: '0 0 0 2px #FFFFFF',
            display: 'inline-flex',
          }}
        >
          <SourceAvatar name={name} size={size} />
        </span>
      ))}
      {rest > 0 && (
        <span
          className="ah-num"
          style={{
            marginLeft: -5,
            height: size,
            minWidth: size,
            padding: '0 5px',
            borderRadius: 9999,
            background: '#F3F3EF',
            color: '#59656B',
            fontSize: 10.5,
            fontWeight: 600,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 0 0 2px #FFFFFF',
          }}
        >
          +{rest}
        </span>
      )}
    </span>
  );
}

function SparklineSvg({
  values,
  width = 104,
  height = 28,
  color = '#176B75',
  style,
}: {
  values: Array<number | null>;
  width?: number | string;
  height?: number | string;
  color?: string;
  style?: React.CSSProperties;
}) {
  const rawId = useId();
  const gradId = `ahspark-${rawId.replace(/[^\w-]/g, '')}`;
  const W = 100;
  const H = 100;
  const seen = values.filter((v): v is number => v !== null && Number.isFinite(v));
  if (seen.length < 3) {
    return <span style={{ display: 'block', width, height, ...style }} aria-hidden="true" />;
  }
  const max = Math.max(...seen) || 1;
  const x = (i: number) => (i / Math.max(1, values.length - 1)) * W;
  const y = (v: number) => 8 + (1 - v / max) * (H - 14);
  const runs = observedRuns(values).map((run) => run.map((i): Pt => [x(i), y(values[i]!)]));
  const end = runs[runs.length - 1]!.at(-1)!;
  const dot = `M${end[0]} ${end[1]}h0`;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      role="img"
      aria-label="近 24 小时热度走势"
      style={{
        display: 'block',
        width,
        height,
        overflow: 'visible',
        color,
        ...style,
      }}
    >
      <defs>
        <linearGradient id={gradId} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="currentColor" stopOpacity="0.22" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      {runs.map((pts, idx) => (
        <path key={`a-${idx}`} d={areaPath(pts, H)} fill={`url(#${gradId})`} />
      ))}
      {runs.map((pts, idx) => (
        <path
          key={`l-${idx}`}
          d={curvePath(pts)}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      ))}
      <path
        d={dot}
        stroke="currentColor"
        strokeOpacity="0.2"
        strokeWidth="11"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
      <path
        d={dot}
        stroke="#FFFFFF"
        strokeWidth="6.5"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
      <path
        d={dot}
        stroke="currentColor"
        strokeWidth="4.5"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/* ============================================================================
 * 8. FEED ITEM CARD (1:1 FeedItem.tsx + Creator Handoff Pills)
 * ========================================================================== */

interface FeedCardProps {
  item: HydratedFeedItem;
  hhmm: string;
  showCategoryLine: boolean;
  isRead: boolean;
  isStarred: boolean;
  onOpenDetail: (item: HydratedFeedItem) => void;
  onToggleStar: (id: string) => void;
  onPickTag: (tag: string) => void;
  onPickCategory: (cat: FilterTabKey) => void;
  onHandoff: (target: 'replicator' | 'editorial' | 'video', item: HydratedFeedItem) => void;
}

const FeedCard = memo(function FeedCard({
  item,
  hhmm,
  showCategoryLine,
  isRead,
  isStarred,
  onOpenDetail,
  onToggleStar,
  onPickTag,
  onPickCategory,
  onHandoff,
}: FeedCardProps) {
  const idStr = String(item.id);
  const sourceName = sanitizeBrand(item.source_name || 'AI 信源');
  const displayTitle = sanitizeBrand(
    item.zh_title || item.title || item.original_title || '未命名动态',
  );
  const summary = cleanSummary(item.answer_summary || item.summary || item.raw_summary || '');
  const reason = cleanReason(item.recommend_reason || item.reason || '');
  const firstParty = isItemFirstParty(item);
  const score = itemScore(item);
  const tags = itemTags(item, 4);
  const catKey = String(item.category || '') as FilterTabKey;
  const catLabel = CATEGORY_LABELS[catKey] || '';

  return (
    <li className="ah-slot">
      <time className="ah-mono ah-slot-time">{hhmm}</time>
      <span aria-hidden="true" className="ah-slot-rail">
        <span className="ah-slot-line" />
        <span className="ah-slot-dot" />
      </span>

      <article className="ah-card ah-card-hover ah-feed-card" data-item-id={idStr}>
        {/* Header Row */}
        <header
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 7,
            minHeight: 20,
            flexWrap: 'wrap',
          }}
        >
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              minWidth: 0,
              color: '#657176',
              fontSize: 12.5,
            }}
          >
            <SourceAvatar name={sourceName} size={18} />
            <span
              style={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                maxWidth: 240,
              }}
            >
              {sourceName}
            </span>
          </span>

          {Boolean(item.selected) && (
            <EditorialBadge tone="selected" dot>
              精选
            </EditorialBadge>
          )}

          {firstParty && <EditorialBadge tone="accent">一手</EditorialBadge>}

          {tags.slice(0, 3).map((tg) => (
            <button
              key={tg}
              type="button"
              className="ah-tag-link"
              onClick={() => onPickTag(tg)}
              title={`筛选 #${tg}`}
            >
              #{tg}
            </button>
          ))}

          <span
            style={{
              marginLeft: 'auto',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              flexShrink: 0,
            }}
          >
            <ScoreLabel score={score} />
            <button
              type="button"
              aria-pressed={isStarred}
              aria-label={isStarred ? '取消收藏' : '收藏'}
              title={isStarred ? '取消收藏' : '收藏'}
              onClick={() => onToggleStar(idStr)}
              style={{
                appearance: 'none',
                border: 'none',
                background: 'transparent',
                width: 26,
                height: 26,
                borderRadius: 8,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: isStarred ? '#176B75' : '#657176',
                cursor: 'pointer',
              }}
            >
              <Bookmark
                size={15}
                fill={isStarred ? 'currentColor' : 'none'}
                strokeWidth={1.9}
              />
            </button>
          </span>
        </header>

        {/* Headline */}
        <h3 style={{ margin: '8px 0 0' }}>
          <button
            type="button"
            className={`ah-feed-headline-btn ${isRead ? 'is-read' : ''}`}
            onClick={() => onOpenDetail(item)}
          >
            {displayTitle}
          </button>
        </h3>

        {/* Summary */}
        {summary && <p className="ah-feed-summary">{summary}</p>}

        {/* Category & Tag Strip in /all Mode */}
        {showCategoryLine && (catLabel || tags.length > 0) && (
          <div
            style={{
              marginTop: 8,
              display: 'flex',
              flexWrap: 'wrap',
              gap: '4px 10px',
              alignItems: 'center',
            }}
          >
            {catLabel && (
              <button
                type="button"
                className="ah-tag-link"
                style={{ fontWeight: 550, color: '#59656B' }}
                onClick={() => onPickCategory(catKey)}
              >
                {catLabel}
              </button>
            )}
            {tags.map((tg) => (
              <button
                key={`all-${tg}`}
                type="button"
                className="ah-tag-link"
                onClick={() => onPickTag(tg)}
              >
                #{tg}
              </button>
            ))}
          </div>
        )}

        {/* Footer: Recommendation Note + Creator Handoff Actions */}
        <footer className="ah-feed-footer">
          {reason ? (
            <p className="ah-reason">推荐理由：{reason}</p>
          ) : (
            <p className="ah-reason" style={{ color: '#657176' }}>
              收录来源：{sourceName}
              {catLabel ? ` · ${catLabel}` : ''}
            </p>
          )}

          <div className="ah-handoff-row">
            {item.url && (
              <a
                href={safeUrl(item.url)}
                target="_blank"
                rel="noopener noreferrer"
                className="ah-action-pill"
              >
                原文 <ArrowUpRight size={12} />
              </a>
            )}
            <button
              type="button"
              className="ah-action-pill"
              onClick={() => onHandoff('replicator', item)}
            >
              爆款复制
            </button>
            <button
              type="button"
              className="ah-action-pill"
              onClick={() => onHandoff('editorial', item)}
            >
              写公众号
            </button>
            <button
              type="button"
              className="ah-action-pill"
              onClick={() => onHandoff('video', item)}
            >
              做短视频
            </button>
          </div>
        </footer>
      </article>
    </li>
  );
});

/* ============================================================================
 * 9. ANIMATED DARK SIGNAL RIVER CANVAS (1:1 SignalRiver.canvas.ts PORT)
 * ========================================================================== */

const RIVER_STAGES = [0, 0.25, 0.5, 0.75, 1] as const;

function smoothStep(u: number): number {
  const t = Math.max(0, Math.min(1, u));
  return t * t * (3 - 2 * t);
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function SignalRiverCanvas({
  sources,
  focusStage,
}: {
  sources: HydratedSource[];
  focusStage: number | null;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const focusRef = useRef<number | null>(focusStage);

  useEffect(() => {
    focusRef.current = focusStage;
  }, [focusStage]);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    const tooltip = tooltipRef.current;
    if (!wrap || !canvas || !tooltip) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const layer = document.createElement('canvas');
    const lctx = layer.getContext('2d');
    if (!lctx) return;

    const STEP = 3;
    const cleanSources =
      sources.length > 0
        ? sources.map((s) => ({
            name: sanitizeBrand(s.name),
            kind: s.kind || 'rss',
            firstParty: Boolean(s.first_party),
          }))
        : [
            { name: 'OpenAI News', kind: 'rss', firstParty: true },
            { name: 'Anthropic Research', kind: 'rss', firstParty: true },
            { name: 'Google DeepMind', kind: 'rss', firstParty: true },
            { name: 'Hugging Face Blog', kind: 'rss', firstParty: true },
            { name: '机器之心', kind: 'web_list', firstParty: false },
            { name: '量子位 QbitAI', kind: 'web_list', firstParty: false },
          ];

    interface Strand {
      ys: Float32Array;
      end: number;
      bundle: number;
      pass: boolean;
      sourceName: string;
      sourceKind: string;
    }

    interface Bundle {
      y: number;
      n: number;
      kept: boolean;
      half: number;
    }

    interface RiverLayout {
      w: number;
      h: number;
      strands: Strand[];
      bundles: Bundle[];
      x1: number;
      x2: number;
      gate: number;
      xo: number;
      out: number;
      paper: { x: number; y: number; w: number; h: number };
    }

    let L: RiverLayout | null = null;
    let dpr = 1;
    let frameId = 0;
    let lastNow = 0;
    let spawnDebt = 0;
    let flashAt = -Infinity;
    let disposed = false;
    let hover: { s: number | null; bundle: number | null; paper: boolean } | null = null;
    let pulses: Array<{ s: number; x: number; v: number }> = [];
    let passing: number[] = [];

    const drawPaper = (target: CanvasRenderingContext2D, lay: RiverLayout, glow: number) => {
      const p = lay.paper;
      target.save();
      if (glow > 0) {
        target.shadowColor = `rgba(45, 212, 191, ${0.65 * glow})`;
        target.shadowBlur = 20 * glow;
      }
      target.beginPath();
      if (target.roundRect) target.roundRect(p.x, p.y, p.w, p.h, 5);
      else target.rect(p.x, p.y, p.w, p.h);
      target.fillStyle = '#1E292E';
      target.fill();
      target.shadowBlur = 0;
      target.lineWidth = 1;
      target.strokeStyle =
        glow > 0
          ? `rgba(45, 212, 191, ${0.4 + 0.6 * glow})`
          : 'rgba(255, 255, 255, 0.22)';
      target.stroke();
      target.restore();

      const ix = p.x + p.w * 0.17;
      const iw = p.w * 0.66;
      target.fillStyle = '#2DD4BF';
      target.fillRect(ix, p.y + p.h * 0.14, iw * 0.44, Math.max(2, p.w * 0.065));
      target.fillStyle =
        glow > 0 ? `rgba(45, 212, 191, ${0.6 + 0.4 * glow})` : 'rgba(231, 236, 235, 0.85)';
      target.fillRect(ix, p.y + p.h * 0.3, iw * 0.9, Math.max(2, p.w * 0.075));
      target.fillStyle = 'rgba(231, 236, 235, 0.36)';
      for (let r = 0; r < 4; r++) {
        const yy = p.y + p.h * (0.48 + r * 0.115);
        target.fillRect(ix, yy, iw * 0.45, 1);
        target.fillRect(ix + iw * 0.55, yy, iw * 0.45, 1);
      }
    };

    const traceStrand = (
      target: CanvasRenderingContext2D,
      s: Strand,
      from: number,
      to: number,
    ) => {
      const a = Math.max(0, Math.floor(from / STEP));
      const b = Math.min(s.ys.length - 1, Math.ceil(to / STEP));
      target.beginPath();
      target.moveTo(Math.max(from, 0), s.ys[a]!);
      for (let c = a + 1; c <= b; c++) {
        target.lineTo(Math.min(c * STEP, to), s.ys[c]!);
      }
    };

    const buildLayout = () => {
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      if (w < 20 || h < 20) return;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      layer.width = Math.round(w * dpr);
      layer.height = Math.round(h * dpr);

      const rand = seededRand(20261225 + cleanSources.length);
      const n = Math.max(44, Math.min(130, Math.round(w / 8)));
      const B = w >= 860 ? 9 : 7;
      const K = B >= 9 ? 3 : 2;
      const kept = new Set(
        Array.from({ length: K }, (_, k) => Math.round(((k + 0.5) * B) / K - 0.5)),
      );
      const pad = Math.max(14, h * 0.08);
      const x1 = w * RIVER_STAGES[1];
      const x2 = w * RIVER_STAGES[2];
      const gate = w * 0.625;
      const xo = w * 0.8;
      const out = h * 0.46;
      const pw = Math.max(28, Math.min(44, w * 0.042));
      const ph = pw * 1.32;
      const paper = { x: w * 0.885 - pw / 2, y: out - ph / 2, w: pw, h: ph };

      const weights = Array.from({ length: B }, () => 0.48 + Math.pow(rand(), 1.5) * 1.8);
      const totalW = weights.reduce((acc, v) => acc + v, 0);
      const sizes = weights.map((x) => Math.max(2, Math.round((x / totalW) * n)));
      let diff = n - sizes.reduce((acc, v) => acc + v, 0);
      for (let idx = 0; diff !== 0; idx = (idx + 1) % B) {
        if (diff > 0) {
          sizes[idx]!++;
          diff--;
        } else if (sizes[idx]! > 2) {
          sizes[idx]!--;
          diff++;
        }
      }

      const spacing = Math.max(0.85, Math.min(1.6, (h * 0.08) / Math.max(...sizes)));
      const bundles: Bundle[] = sizes.map((sz, j) => ({
        y: h * 0.14 + ((j + 0.5) / B) * h * 0.72,
        n: sz,
        kept: kept.has(j),
        half: (sz * spacing) / 2,
      }));

      const cols = Math.ceil(w / STEP) + 1;
      const strands: Strand[] = [];
      let i = 0;
      sizes.forEach((sz, j) => {
        const b = bundles[j]!;
        const mean = pad + ((i + sz / 2) / n) * (h - 2 * pad);
        for (let r = 0; r < sz; r++, i++) {
          const y0 =
            pad +
            ((i + 0.5) / n) * (h - 2 * pad) +
            (rand() - 0.5) * ((h - 2 * pad) / n) * 0.8;
          const amp = 2 + rand() * 5;
          const freq = (Math.PI * 2) / (72 + rand() * 135);
          const phase = rand() * Math.PI * 2;
          const off = (r - (sz - 1) / 2) * spacing;
          const yA = y0 + (mean - y0) * 0.25 + amp * 0.4 * Math.sin(freq * x1 + phase);
          const ys = new Float32Array(cols);
          for (let c = 0; c < cols; c++) {
            const x = c * STEP;
            if (x <= x1) {
              const u = x / x1;
              ys[c] =
                y0 +
                (mean - y0) * 0.25 * smoothStep(u) +
                amp * (1 - 0.6 * u) * Math.sin(freq * x + phase);
            } else if (x <= x2) {
              ys[c] = yA + (b.y + off - yA) * smoothStep((x - x1) / (x2 - x1));
            } else if (!b.kept || x <= gate) {
              ys[c] = b.y + off;
            } else if (x <= xo) {
              ys[c] =
                b.y +
                off +
                (out + off * 0.48 - b.y - off) * smoothStep((x - gate) / (xo - gate));
            } else {
              ys[c] = out + off * 0.48;
            }
          }
          const src = cleanSources[i % cleanSources.length]!;
          strands.push({
            ys,
            end: b.kept ? paper.x : gate + w * 0.048,
            bundle: j,
            pass: b.kept,
            sourceName: src.name,
            sourceKind: src.kind,
          });
        }
      });

      L = { w, h, strands, bundles, x1, x2, gate, xo, out, paper };
      passing = strands.flatMap((s, idx) => (s.pass ? [idx] : []));
      pulses = [];

      // Paint static base layer
      lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      lctx.clearRect(0, 0, w, h);
      lctx.lineWidth = 1;
      lctx.lineJoin = 'round';
      for (const s of strands) {
        const isKept = bundles[s.bundle]!.kept;
        traceStrand(lctx, s, 0, Math.min(s.end, gate));
        lctx.strokeStyle = 'rgba(226, 234, 233, 0.20)';
        lctx.stroke();

        traceStrand(lctx, s, gate, s.end);
        if (isKept) {
          lctx.strokeStyle = 'rgba(45, 212, 191, 0.58)';
        } else {
          const g = lctx.createLinearGradient(gate, 0, s.end, 0);
          g.addColorStop(0, 'rgba(226, 234, 233, 0.20)');
          g.addColorStop(1, 'rgba(226, 234, 233, 0)');
          lctx.strokeStyle = g;
        }
        lctx.stroke();
      }

      // Converged selection stream into daily paper
      lctx.beginPath();
      lctx.moveTo(xo, out);
      lctx.lineTo(paper.x, out);
      lctx.lineWidth = 1.9;
      lctx.strokeStyle = 'rgba(45, 212, 191, 0.96)';
      lctx.stroke();

      // Selection gate vertical line & gap ticks
      const top = h * 0.06;
      const bottom = h * 0.94;
      const gaps = bundles
        .filter((b) => b.kept)
        .map((b) => [b.y - b.half - 7, b.y + b.half + 7] as const);
      lctx.lineWidth = 1;
      lctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      lctx.beginPath();
      let curY = top;
      for (const [ga, gb] of gaps) {
        lctx.moveTo(gate, curY);
        lctx.lineTo(gate, ga);
        curY = gb;
      }
      lctx.moveTo(gate, curY);
      lctx.lineTo(gate, bottom);
      lctx.stroke();

      for (const [ga, gb] of gaps) {
        for (const yy of [ga, gb]) {
          lctx.beginPath();
          lctx.moveTo(gate - 4, yy);
          lctx.lineTo(gate + 4, yy);
          lctx.stroke();
        }
      }

      drawPaper(lctx, L, 0);

      // Soft left-edge fade-in
      lctx.save();
      lctx.globalCompositeOperation = 'destination-out';
      const fade = lctx.createLinearGradient(0, 0, Math.min(56, w * 0.06), 0);
      fade.addColorStop(0, 'rgba(0,0,0,1)');
      fade.addColorStop(1, 'rgba(0,0,0,0)');
      lctx.fillStyle = fade;
      lctx.fillRect(0, 0, Math.min(56, w * 0.06), h);
      lctx.restore();
    };

    const renderFrame = (now: number) => {
      if (!L) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(layer, 0, 0);
      ctx.setTransform(dpr, 0, dpr === 0 ? 1 : 0, dpr, 0, 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      if (hover && (hover.s !== null || hover.bundle !== null)) {
        const lit =
          hover.bundle !== null
            ? L.strands.filter((s) => s.bundle === hover!.bundle)
            : [L.strands[hover.s!]!];
        ctx.lineWidth = lit.length > 1 ? 1.15 : 1.65;
        for (const s of lit) {
          const isKept = L.bundles[s.bundle]!.kept;
          traceStrand(ctx, s, 0, Math.min(s.end, L.gate));
          ctx.strokeStyle =
            lit.length > 1 ? 'rgba(231, 236, 235, 0.52)' : 'rgba(255, 255, 255, 0.92)';
          ctx.stroke();
          traceStrand(ctx, s, L.gate, s.end);
          ctx.strokeStyle = isKept
            ? '#2DD4BF'
            : lit.length > 1
              ? 'rgba(231, 236, 235, 0.35)'
              : 'rgba(231, 236, 235, 0.65)';
          ctx.stroke();
        }
      }

      const trail = Math.max(26, Math.min(58, L.w * 0.045));
      ctx.lineWidth = 1.9;
      for (const p of pulses) {
        const s = L.strands[p.s]!;
        const head = Math.min(p.x, s.end);
        if (head <= 0) continue;
        const tail = Math.max(0, head - trail);
        let rgb = '231, 236, 235';
        let alpha = 0.85;
        if (head >= L.gate) {
          if (s.pass) {
            rgb = '45, 212, 191';
            alpha = 1;
          } else {
            alpha *= Math.max(0, 1 - (head - L.gate) / Math.max(1, s.end - L.gate));
          }
        }
        if (alpha <= 0.01) continue;
        const g = ctx.createLinearGradient(tail, 0, head, 0);
        g.addColorStop(0, `rgba(${rgb}, 0)`);
        g.addColorStop(1, `rgba(${rgb}, ${alpha})`);
        traceStrand(ctx, s, tail, head);
        ctx.strokeStyle = g;
        ctx.stroke();
      }

      const flashProgress = (now - flashAt) / 900;
      if (flashProgress >= 0 && flashProgress < 1) {
        drawPaper(ctx, L, 1 - flashProgress);
      }

      const fx = focusRef.current;
      if (fx !== null && fx >= 0 && fx < 4) {
        for (let k = 0; k < 4; k++) {
          if (k === fx) continue;
          ctx.fillStyle = 'rgba(21, 29, 33, 0.56)';
          ctx.fillRect(
            L.w * RIVER_STAGES[k]!,
            0,
            L.w * (RIVER_STAGES[k + 1]! - RIVER_STAGES[k]!),
            L.h,
          );
        }
      }
    };

    const tick = (now: number) => {
      frameId = 0;
      if (disposed || !L) return;
      const dt = Math.min(0.05, lastNow ? (now - lastNow) / 1000 : 0.016);
      lastNow = now;
      spawnDebt += dt * (L.w >= 860 ? 7.2 : 4.8);
      while (spawnDebt >= 1 && pulses.length < 75) {
        spawnDebt -= 1;
        const sIdx =
          passing.length > 0 && Math.random() < 0.16
            ? passing[Math.floor(Math.random() * passing.length)]!
            : Math.floor(Math.random() * L.strands.length);
        pulses.push({
          s: sIdx,
          x: -Math.random() * 28,
          v: L.w * (0.125 + Math.random() * 0.06),
        });
      }
      const nextPulses: typeof pulses = [];
      for (const p of pulses) {
        p.x += p.v * dt;
        const s = L.strands[p.s]!;
        if (p.x < s.end) {
          nextPulses.push(p);
        } else if (s.pass) {
          flashAt = now;
        }
      }
      pulses = nextPulses;
      renderFrame(now);
      if (!disposed && !document.hidden) {
        frameId = requestAnimationFrame(tick);
      }
    };

    const showTip = (x: number, y: number, head: string, sub: string) => {
      const [hEl, sEl] = tooltip.children as unknown as [HTMLElement, HTMLElement];
      if (hEl) hEl.textContent = head;
      if (sEl) sEl.textContent = sub;
      tooltip.hidden = false;
      const tw = tooltip.offsetWidth || 180;
      const left = Math.min(Math.max(10, x + 14), wrap.clientWidth - tw - 10);
      const top = Math.max(10, y - 46);
      tooltip.style.transform = `translate(${left}px, ${top}px)`;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!L) return;
      const rect = wrap.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const p = L.paper;
      if (x >= p.x - 8 && x <= p.x + p.w + 8 && y >= p.y - 8 && y <= p.y + p.h + 8) {
        hover = { s: null, bundle: null, paper: true };
        showTip(x, y, 'AI 每日精编日报', '每天 08:00 自动成刊');
        return;
      }
      const colIdx = Math.round(x / STEP);
      let best = -1;
      let dist = 8;
      L.strands.forEach((s, idx) => {
        if (x > s.end + 2) return;
        const d = Math.abs(s.ys[Math.min(colIdx, s.ys.length - 1)]! - y);
        if (d < dist) {
          dist = d;
          best = idx;
        }
      });
      if (best < 0) {
        hover = null;
        tooltip.hidden = true;
        return;
      }
      const s = L.strands[best]!;
      const b = L.bundles[s.bundle]!;
      if (x < L.x2) {
        hover = { s: best, bundle: null, paper: false };
        const kindLabel =
          s.sourceKind === 'json_api'
            ? 'JSON 接口'
            : s.sourceKind === 'web_list'
              ? '网页列表'
              : 'RSS 订阅源';
        showTip(x, y, s.sourceName, kindLabel);
      } else {
        hover = { s: null, bundle: s.bundle, paper: false };
        if (x < L.gate) {
          showTip(x, y, '同一件事归并', `${b.n} 个来源的报道聚成一束`);
        } else if (b.kept) {
          showTip(x, y, '通过精选闸门', '高信息增量，双评过线入选');
        } else {
          showTip(x, y, '未进入精选', '信息单薄、重复转发或公关营销');
        }
      }
    };

    const onPointerLeave = () => {
      hover = null;
      tooltip.hidden = true;
    };

    buildLayout();
    renderFrame(performance.now());
    frameId = requestAnimationFrame(tick);

    const ro = new ResizeObserver(() => {
      buildLayout();
      renderFrame(performance.now());
    });
    ro.observe(wrap);
    wrap.addEventListener('pointermove', onPointerMove);
    wrap.addEventListener('pointerleave', onPointerLeave);

    return () => {
      disposed = true;
      if (frameId) cancelAnimationFrame(frameId);
      ro.disconnect();
      wrap.removeEventListener('pointermove', onPointerMove);
      wrap.removeEventListener('pointerleave', onPointerLeave);
    };
  }, [sources]);

  return (
    <div
      ref={wrapRef}
      style={{
        position: 'relative',
        width: '100%',
        height: 248,
        cursor: 'crosshair',
      }}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
      />
      <div
        ref={tooltipRef}
        hidden
        style={{
          pointerEvents: 'none',
          position: 'absolute',
          left: 0,
          top: 0,
          zIndex: 10,
          maxWidth: 240,
          borderRadius: 8,
          background: '#202B30',
          border: '1px solid rgba(255, 255, 255, 0.14)',
          boxShadow: '0 10px 26px rgba(0, 0, 0, 0.4)',
          padding: '6px 10px',
        }}
      >
        <div style={{ fontSize: 12.5, fontWeight: 650, color: '#FFFFFF' }} />
        <div style={{ fontSize: 11.5, color: '#9FB0B5', marginTop: 1 }} />
      </div>
    </div>
  );
}

/* ============================================================================
 * 10. PERIODICAL NEWSPAPER PARSER & MASTHEAD HELPERS (1:1 ReportPaper.tsx)
 * ========================================================================== */

interface ParsedNewspaper {
  kind: PeriodKind;
  issueKey: string;
  issueNumber: number;
  datelineLeft: string;
  datelineCenter: string;
  datelineRight: string;
  nameplateSuffix: string;
  windowNote: string;
  eyeFigure: string;
  eyeTop: string;
  eyeBottom: string;
  leadStory: PeriodicalStoryItem;
  highlights: PeriodicalStoryItem[];
  sections: Array<{ id: string; label: string; intro: string; items: PeriodicalStoryItem[] }>;
  totalEvents: number;
  sourcesCount: number;
  firstPartyCount: number;
  readingMinutes: number;
}

function parseMarkdownSectionsFallback(md: string): PeriodicalSection[] {
  const lines = String(md || '').split('\n');
  const sections: PeriodicalSection[] = [];
  let curSec: PeriodicalSection | null = null;
  let curItem: PeriodicalStoryItem | null = null;

  const flushItem = () => {
    if (curSec && curItem && curItem.title) {
      curSec.items = curSec.items || [];
      curSec.items.push(curItem);
    }
    curItem = null;
  };

  for (const rawLine of lines) {
    const ln = rawLine.trim();
    if (ln.startsWith('## ')) {
      flushItem();
      if (curSec && curSec.items?.length) sections.push(curSec);
      curSec = { label: sanitizeBrand(ln.slice(3)), items: [] };
    } else if (ln.startsWith('### ')) {
      flushItem();
      if (!curSec) curSec = { label: '重点动态', items: [] };
      const cleanT = sanitizeBrand(ln.slice(4).replace(/^\d+\.\s*/, ''));
      curItem = { title: cleanT, summary: '', source_name: 'AI 信源' };
    } else if (curItem) {
      if (ln.startsWith('- 来源：') || ln.startsWith('- 信源：')) {
        const srcBody = ln.replace(/^- (?:来源|信源)：/, '');
        const urlMatch = srcBody.match(/\((https?:\/\/[^)\s]+)\)/);
        const srcName = sanitizeBrand(srcBody.split('（')[0]?.split('(')[0] || 'AI 信源');
        curItem.source_name = srcName;
        if (urlMatch?.[1]) curItem.url = urlMatch[1];
        curItem.first_party = !MEDIA_OUTLET_RE.test(srcName);
      } else if (ln && !ln.startsWith('#') && !ln.startsWith('>')) {
        curItem.summary = curItem.summary ? `${curItem.summary} ${cleanSummary(ln)}` : cleanSummary(ln);
      }
    }
  }
  flushItem();
  if (curSec && curSec.items?.length) sections.push(curSec);
  return sections;
}

function buildParsedNewspaper(
  periodical: HydratedPeriodical,
  issueNumber: number,
): ParsedNewspaper {
  const kind = (
    ['daily', 'weekly', 'monthly'].includes(String(periodical.period_type))
      ? periodical.period_type
      : 'daily'
  ) as PeriodKind;
  const today = toBeijingParts(Date.now()).dayKey;
  const rawKey = String(periodical.issue_key || today).trim();

  // Parse raw sections from JSON or markdown fallback
  let rawSections: PeriodicalSection[] = [];
  if (Array.isArray(periodical.sections) && periodical.sections.length > 0) {
    rawSections = periodical.sections;
  } else if (typeof periodical.sections_json === 'string' && periodical.sections_json.trim()) {
    try {
      const parsed = JSON.parse(periodical.sections_json);
      if (Array.isArray(parsed)) rawSections = parsed;
    } catch {
      rawSections = [];
    }
  }
  if (rawSections.length === 0 && (periodical.markdown_content || periodical.markdown)) {
    rawSections = parseMarkdownSectionsFallback(
      String(periodical.markdown_content || periodical.markdown || ''),
    );
  }

  const normalizedSections: Array<{
    id: string;
    label: string;
    intro: string;
    items: PeriodicalStoryItem[];
  }> = [];

  const allStories: PeriodicalStoryItem[] = [];
  const sourceSet = new Set<string>();
  let firstPartyCount = 0;
  let totalChars = 0;

  rawSections.forEach((sec, sIdx) => {
    const rawLabel = sanitizeBrand(sec.label || sec.title || sec.category || '行业动态');
    const prettyLabel = SECTION_NEWSPAPER_LABELS[rawLabel] || rawLabel;
    const secItems = Array.isArray(sec.items) ? sec.items : [];
    const cleanItems: PeriodicalStoryItem[] = [];

    for (const rawIt of secItems) {
      const stTitle = sanitizeBrand(rawIt.zh_title || rawIt.title || rawIt.original_title || '');
      if (!stTitle) continue;
      const stSummary = cleanSummary(rawIt.answer_summary || rawIt.summary || '');
      const stSource = sanitizeBrand(rawIt.source_name || 'AI 信源');
      const fp =
        typeof rawIt.first_party === 'boolean'
          ? rawIt.first_party
          : !MEDIA_OUTLET_RE.test(stSource);
      const story: PeriodicalStoryItem = {
        id: rawIt.id,
        title: stTitle,
        summary: stSummary,
        source_name: stSource,
        url: rawIt.url || '',
        first_party: fp,
        follow_up: rawIt.follow_up ?? null,
      };
      cleanItems.push(story);
      allStories.push(story);
      sourceSet.add(stSource);
      if (fp) firstPartyCount += 1;
      totalChars += stTitle.length + stSummary.length;
    }

    if (cleanItems.length > 0) {
      normalizedSections.push({
        id: `ah-paper-sec-${sIdx + 1}`,
        label: prettyLabel,
        intro: cleanSummary(sec.intro || sec.summary || ''),
        items: cleanItems,
      });
    }
  });

  // Determine lead story & deduplicate lead story from inside sections when multiple items exist
  const rawPerTitle = sanitizeBrand(periodical.title || '');
  const isGenericIssueTitle =
    /^(AI\s*(日报|周报|周刊|月报|每日|每周|月度)|OmniMedia)/i.test(rawPerTitle) ||
    rawPerTitle.includes('·');
  const firstStory = allStories[0];
  const leadStory: PeriodicalStoryItem = {
    id: firstStory?.id,
    title: !isGenericIssueTitle && rawPerTitle ? rawPerTitle : firstStory?.title || rawPerTitle || '本期重点 AI 动态汇总',
    summary: cleanSummary(periodical.lead_summary || firstStory?.summary || ''),
    source_name: firstStory?.source_name || '官方精选信源',
    url: firstStory?.url || '',
    first_party: firstStory?.first_party ?? true,
  };

  const highlights = allStories
    .filter((st) => st.title !== leadStory.title)
    .slice(0, 3);

  // Masthead date marks
  let datelineLeft = `${today.replace(/-/g, '年').replace(/年(\d+)$/, '月$1日')}`;
  let eyeFigure = '25';
  let eyeTop = '2026 · 12月';
  let eyeBottom = '星期五';
  let windowNote = '收录前一日 08:00 — 当日 08:00 值得关注的 AI 动态';

  if (kind === 'daily' && /^\d{4}-\d{2}-\d{2}$/.test(rawKey)) {
    const [y, m, d] = rawKey.split('-').map(Number);
    const wd = weekdayFromDayKey(rawKey);
    datelineLeft = `${y}年${m}月${d}日 · ${wd}`;
    eyeFigure = pad2(d || 1);
    eyeTop = `${y} · ${m}月`;
    eyeBottom = wd;
    windowNote = `收录 ${m}月${Math.max(1, (d || 2) - 1)}日 08:00 — ${m}月${d}日 08:00（北京时间）`;
  } else if (kind === 'weekly') {
    const wm = rawKey.match(/^(\d{4})-W(\d{1,2})$/i);
    const y = wm ? Number(wm[1]) : 2026;
    const w = wm ? Number(wm[2]) : 51;
    datelineLeft = `${y}年第 ${w} 周 · 周度精选综述`;
    eyeFigure = `W${pad2(w)}`;
    eyeTop = `${y} 年`;
    eyeBottom = `第 ${w} 周`;
    windowNote = '汇编自本周每日精选高分一手发布与关键事件进展';
  } else if (kind === 'monthly') {
    const mm = rawKey.match(/^(\d{4})-(\d{1,2})/);
    const y = mm ? Number(mm[1]) : 2026;
    const m = mm ? Number(mm[2]) : 12;
    datelineLeft = `${y}年${m}月 · 月度深度盘点`;
    eyeFigure = pad2(m);
    eyeTop = `${y} 年`;
    eyeBottom = `${CN_MONTHS[m] || m}月刊`;
    windowNote = '复盘本月主线技术突破、旗舰模型迭代与产业格局变化';
  }

  const datelineCenter =
    kind === 'daily'
      ? '值得关注的 AI 动态 · 每日要闻'
      : kind === 'weekly'
        ? '值得关注的 AI 动态 · 每周综述'
        : '值得关注的 AI 动态 · 每月盘点';

  const datelineRight =
    kind === 'daily'
      ? '北京时间 08:00 出刊'
      : kind === 'weekly'
        ? '每周一 10:00 出刊'
        : '每月 1 日 10:30 出刊';

  const nameplateSuffix =
    kind === 'daily'
      ? '每日精编日报'
      : kind === 'weekly'
        ? '每周行业回顾'
        : '月度深度盘点';

  const totalEvents = Math.max(allStories.length, Number(periodical.item_count || 1));
  const readingMinutes = Math.max(2, Math.round(totalChars / 420));

  return {
    kind,
    issueKey: rawKey,
    issueNumber: Math.max(1, issueNumber),
    datelineLeft,
    datelineCenter,
    datelineRight,
    nameplateSuffix,
    windowNote,
    eyeFigure,
    eyeTop,
    eyeBottom,
    leadStory,
    highlights,
    sections: normalizedSections,
    totalEvents,
    sourcesCount: Math.max(1, sourceSet.size),
    firstPartyCount,
    readingMinutes,
  };
}

/* ============================================================================
 * 11. MAIN PAGE COMPONENT: AihotPage
 * ========================================================================== */

export function AihotPage() {
  const syncVersion = useStudioStore((s) => s.syncVersion);
  const viewPayload = useStudioStore((s) => s.viewPayload);
  const setActiveTopic = useStudioStore((s) => s.setActiveTopic);
  const navigateTo = useStudioStore((s) => s.navigateTo);
  const refreshOverview = useStudioStore((s) => s.refreshOverview);

  // 5 Editorial Sub-Views
  const [subView, setSubView] = useState<SubViewKey>('featured');

  // Feed filter states (shared across 精选 & 全部 AI 动态)
  const [filterTab, setFilterTab] = useState<FilterTabKey>('all');
  const [activeTag, setActiveTag] = useState<string>('');
  const [activeTopicSpec, setActiveTopicSpec] = useState<TopicSpec | null>(null);
  const [searchInput, setSearchInput] = useState<string>('');
  const [debouncedQuery, setDebouncedQuery] = useState<string>('');
  const [unreadOnly, setUnreadOnly] = useState<boolean>(false);
  const [starredOnly, setStarredOnly] = useState<boolean>(false);
  const [collapsedDays, setCollapsedDays] = useState<string[]>([]);
  const [visibleLimit, setVisibleLimit] = useState<number>(60);

  // Data pools
  const [feedItems, setFeedItems] = useState<HydratedFeedItem[]>([]);
  const [allPoolCache, setAllPoolCache] = useState<HydratedFeedItem[]>([]);
  const [clusters, setClusters] = useState<HydratedCluster[]>([]);
  const [periodicals, setPeriodicals] = useState<HydratedPeriodical[]>([]);
  const [sources, setSources] = useState<HydratedSource[]>([]);
  const [riverStats, setRiverStats] = useState<RiverStats>({
    sources_count: 18,
    pool_count: 269,
    selected_count: 109,
    dailies_count: 2,
  });

  // Hot view states
  const [expandedClusterIds, setExpandedClusterIds] = useState<Set<string>>(() => new Set());

  // Report view states
  const [reportKind, setReportKind] = useState<PeriodKind>('daily');
  const [selectedPeriodicalId, setSelectedPeriodicalId] = useState<string>('');

  // Topics & SignalRiver states
  const [riverFocusStage, setRiverFocusStage] = useState<number | null>(null);
  const [newSrcName, setNewSrcName] = useState('');
  const [newSrcUrl, setNewSrcUrl] = useState('');
  const [newSrcKind, setNewSrcKind] = useState('rss');
  const [newSrcTier, setNewSrcTier] = useState('T2');
  const [newSrcFirstParty, setNewSrcFirstParty] = useState(false);

  // Read / Starred browser persistence + Article Detail Modal
  const [readSet, setReadSet] = useState<Set<string>>(() => readStoredSet(STORAGE_READ_KEY));
  const [starSet, setStarSet] = useState<Set<string>>(() => readStoredSet(STORAGE_STAR_KEY));
  const [detailItem, setDetailItem] = useState<HydratedFeedItem | null>(null);

  // Loading & busy states
  const [feedLoading, setFeedLoading] = useState<boolean>(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [copiedFeedKey, setCopiedFeedKey] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);

  // Support incoming viewPayload navigation
  useEffect(() => {
    if (!viewPayload) return;
    if (viewPayload.tab === 'hot') setSubView('hot');
    else if (viewPayload.tab === 'report' || viewPayload.tab === 'periodicals') setSubView('report');
    else if (viewPayload.tab === 'all') setSubView('all');
    else if (viewPayload.tab === 'topics') setSubView('topics');
  }, [viewPayload]);

  // Debounce search box input
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 180);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // "/" keyboard shortcut to focus search box (1:1 Filters.tsx useSlashFocus)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        (subView === 'featured' || subView === 'all') &&
        !(
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLTextAreaElement ||
          e.target instanceof HTMLSelectElement ||
          (e.target as HTMLElement | null)?.isContentEditable
        )
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'Escape' && detailItem) {
        setDetailItem(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [subView, detailItem]);

  // Reset pagination batch on filter/subview change
  useEffect(() => {
    setVisibleLimit(60);
  }, [subView, filterTab, activeTag, activeTopicSpec, debouncedQuery, unreadOnly, starredOnly]);

  // Fetch Overview + Feed Items (with graceful fallback to api.aihot.items)
  const loadOverviewAndFeed = useCallback(
    async (signal?: AbortSignal) => {
      const mode = subView === 'all' ? 'all' : 'selected';
      const tabMeta = FILTER_TABS.find((t) => t.key === filterTab) || FILTER_TABS[0]!;
      const limit = mode === 'all' ? 280 : 140;

      // When a TopicSpec with aliases is active in /all, fetch the full /all pool and filter with alias union
      const useClientTopicAliases = mode === 'all' && Boolean(activeTopicSpec);

      setFeedLoading(true);
      try {
        const queryString = qs({
          mode,
          category: useClientTopicAliases ? '' : tabMeta.category || undefined,
          channel: useClientTopicAliases ? '' : tabMeta.channel || undefined,
          tag: !useClientTopicAliases && activeTag ? activeTag : undefined,
          q: debouncedQuery || undefined,
          limit,
        });
        const ov = await request<Record<string, unknown>>(`/api/aihot/overview${queryString}`, {
          signal,
        });
        if (signal?.aborted) return;

        const loadedItems = asList<HydratedFeedItem>(ov, ['items']);
        setFeedItems(loadedItems);
        if (
          mode === 'all' &&
          !tabMeta.category &&
          !tabMeta.channel &&
          !activeTag &&
          !debouncedQuery
        ) {
          setAllPoolCache(loadedItems);
        }

        const ovHot = asList<HydratedCluster>(ov.hot_topics, ['hot_topics', 'clusters', 'items']);
        if (ovHot.length > 0) {
          setClusters((prev) => (prev.some((c) => c.members?.length) ? prev : ovHot));
        }

        const ovPeriods = asList<HydratedPeriodical>(ov.periodicals, ['periodicals', 'items']);
        if (ovPeriods.length > 0) {
          setPeriodicals(ovPeriods);
        }

        if (ov.river_stats && typeof ov.river_stats === 'object') {
          const rs = ov.river_stats as Record<string, unknown>;
          setRiverStats({
            sources_count: Number(rs.sources_count || 18),
            pool_count: Number(rs.pool_count || loadedItems.length || 269),
            selected_count: Number(rs.selected_count || 109),
            dailies_count: Number(rs.dailies_count || 1),
          });
        }
      } catch (err) {
        if ((err as Error)?.name === 'AbortError' || signal?.aborted) return;
        // Fallback to individual endpoints
        try {
          const fallbackItems = await api.aihot.items({
            selected_only: mode === 'selected' || undefined,
            category: tabMeta.category || undefined,
            channel: tabMeta.channel || undefined,
            q: debouncedQuery || activeTag || undefined,
            ordering: 'timeline',
            limit,
          });
          if (!signal?.aborted) {
            setFeedItems(asList<HydratedFeedItem>(fallbackItems));
          }
        } catch {
          // ignore offline error
        }
      } finally {
        if (!signal?.aborted) setFeedLoading(false);
      }
    },
    [subView, filterTab, activeTag, activeTopicSpec, debouncedQuery],
  );

  // Load rich clusters (with member articles), periodicals, full pool cache (for live topic counts), and sources
  const loadSupportingData = useCallback(async () => {
    const [clRes, perRes, srcRes, allRes] = await Promise.all([
      api.aihot.clusters({ limit: 12 }).catch(() => null),
      api.aihot.periodicals('').catch(() => null),
      api.aihot.sources().catch(() => null),
      request<Record<string, unknown>>('/api/aihot/overview?mode=all&limit=300').catch(() => null),
    ]);

    if (clRes) {
      const clList = asList<HydratedCluster>(clRes, ['clusters', 'items']);
      if (clList.length > 0) setClusters(clList);
    }
    if (perRes) {
      const pList = asList<HydratedPeriodical>(perRes, ['periodicals', 'items']);
      if (pList.length > 0) setPeriodicals(pList);
    }
    if (srcRes) {
      setSources(asList<HydratedSource>(srcRes, ['sources', 'items']));
    }
    if (allRes) {
      const pool = asList<HydratedFeedItem>(allRes, ['items']);
      if (pool.length > 0) setAllPoolCache(pool);
      if (allRes.river_stats && typeof allRes.river_stats === 'object') {
        const rs = allRes.river_stats as Record<string, unknown>;
        setRiverStats({
          sources_count: Number(rs.sources_count || 18),
          pool_count: Number(rs.pool_count || pool.length),
          selected_count: Number(rs.selected_count || 109),
          dailies_count: Number(rs.dailies_count || 1),
        });
      }
    }
  }, []);

  useEffect(() => {
    if (subView === 'featured' || subView === 'all') {
      const controller = new AbortController();
      void loadOverviewAndFeed(controller.signal);
      return () => controller.abort();
    }
    return undefined;
  }, [subView, loadOverviewAndFeed]);

  useEffect(() => {
    void loadSupportingData();
  }, [loadSupportingData]);

  useEffect(() => {
    if (syncVersion > 0) {
      void loadOverviewAndFeed();
      void loadSupportingData();
    }
  }, [syncVersion, loadOverviewAndFeed, loadSupportingData]);

  // Select best periodical whenever kind or periodicals list updates (prefer pure Chinese issues)
  const issuesOfKind = useMemo(() => {
    const matching = periodicals.filter(
      (p) => String(p.period_type || 'daily').toLowerCase() === reportKind,
    );
    return [...matching].sort((a, b) => {
      const aZh = hasCjk(String(a.lead_summary || '')) && !/^OmniMedia/i.test(String(a.title || '')) ? 1 : 0;
      const bZh = hasCjk(String(b.lead_summary || '')) && !/^OmniMedia/i.test(String(b.title || '')) ? 1 : 0;
      if (bZh !== aZh) return bZh - aZh;
      return Number(b.id || 0) - Number(a.id || 0);
    });
  }, [periodicals, reportKind]);

  useEffect(() => {
    if (issuesOfKind.length === 0) {
      setSelectedPeriodicalId('');
      return;
    }
    const exists = issuesOfKind.some((p) => String(p.id) === selectedPeriodicalId);
    if (!exists) {
      setSelectedPeriodicalId(String(issuesOfKind[0]!.id));
    }
  }, [issuesOfKind, selectedPeriodicalId]);

  const activePeriodical = useMemo(() => {
    if (issuesOfKind.length === 0) return null;
    return (
      issuesOfKind.find((p) => String(p.id) === selectedPeriodicalId) || issuesOfKind[0] || null
    );
  }, [issuesOfKind, selectedPeriodicalId]);

  const parsedNewspaper = useMemo(() => {
    if (!activePeriodical) return null;
    const idx = issuesOfKind.findIndex((p) => String(p.id) === String(activePeriodical.id));
    const issueNo = Math.max(1, issuesOfKind.length - (idx >= 0 ? idx : 0));
    return buildParsedNewspaper(activePeriodical, issueNo);
  }, [activePeriodical, issuesOfKind]);

  // Handlers for read & star state
  const markItemRead = useCallback((id: string) => {
    setReadSet((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      writeStoredSet(STORAGE_READ_KEY, next);
      return next;
    });
  }, []);

  const toggleItemStar = useCallback((id: string) => {
    setStarSet((prev) => {
      const next = new Set(prev);
      const added = !next.has(id);
      if (added) next.add(id);
      else next.delete(id);
      writeStoredSet(STORAGE_STAR_KEY, next);
      toast.success(added ? '已加入本地收藏' : '已移出本地收藏');
      return next;
    });
  }, []);

  const handleOpenDetail = useCallback(
    (item: HydratedFeedItem) => {
      markItemRead(String(item.id));
      setDetailItem(item);
    },
    [markItemRead],
  );

  // Creator Handoff Actions
  const handleCreatorHandoff = useCallback(
    (
      target: 'replicator' | 'editorial' | 'video',
      payload: { id?: string | number; title: string; url?: string },
    ) => {
      const cleanTitle = sanitizeBrand(payload.title);
      setActiveTopic(cleanTitle, {
        source: 'aihot',
        id: payload.id,
        url: payload.url,
        title: cleanTitle,
      });
      navigateTo(target, {
        topic: cleanTitle,
        aihot_item_id: payload.id,
        benchmark_url: payload.url,
      });
    },
    [navigateTo, setActiveTopic],
  );

  // Filter & Topic jump helpers
  const handleSelectFilterTab = useCallback((nextTab: FilterTabKey) => {
    setFilterTab(nextTab);
    setActiveTopicSpec(null);
  }, []);

  const handlePickTag = useCallback((tag: string) => {
    const clean = sanitizeBrand(tag).replace(/^#/, '').trim();
    if (!clean) return;
    setActiveTopicSpec(null);
    setActiveTag((prev) => (prev === clean ? '' : clean));
  }, []);

  const handleJumpToTopic = useCallback((topic: TopicSpec) => {
    if (topic.categoryFilter) {
      setFilterTab(topic.categoryFilter);
      setActiveTag('');
      setActiveTopicSpec(null);
    } else {
      setFilterTab('all');
      setActiveTag(topic.queryTag);
      setActiveTopicSpec(topic);
    }
    setSearchInput('');
    setDebouncedQuery('');
    setSubView('all');
  }, []);

  // Backend mutations
  const handleIngest = async () => {
    setBusyKey('ingest');
    try {
      await api.aihot.ingest({ use_llm: true, compile_daily: false });
      await Promise.all([loadOverviewAndFeed(), loadSupportingData(), refreshOverview()]);
      toast.success('已同步最新精选动态、热点事件簇与期刊');
    } catch (err) {
      toast.error(`同步失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleRebuildClusters = async () => {
    setBusyKey('clusters');
    try {
      await api.aihot.rebuildClusters();
      await loadSupportingData();
      toast.success('已重新计算 48 小时热点事件聚簇');
    } catch (err) {
      toast.error(`重算聚簇失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleClusterLock = async (cl: HydratedCluster) => {
    const nextLocked = !Boolean(cl.manual_locked || cl.locked);
    try {
      await api.aihot.lockCluster(cl.id, nextLocked);
      await loadSupportingData();
      toast.success(nextLocked ? '已锁定该热点事件归属' : '已解除热点事件锁定');
    } catch (err) {
      toast.error(`操作失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleCompilePeriodical = async (ptype: PeriodKind) => {
    setBusyKey(`compile-${ptype}`);
    try {
      const res = await api.aihot.compilePeriodical({ period_type: ptype });
      const created = (res?.periodical || res) as HydratedPeriodical | undefined;
      await loadSupportingData();
      if (created?.id) setSelectedPeriodicalId(String(created.id));
      toast.success(
        `已重新编刊：${ptype === 'daily' ? 'AI 每日精编日报' : ptype === 'weekly' ? 'AI 每周行业回顾' : 'AI 月度深度盘点'}`,
      );
    } catch (err) {
      toast.error(`编刊失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handlePeriodicalToArticle = async (p: HydratedPeriodical) => {
    setBusyKey('to-article');
    try {
      const res = await api.aihot.periodicalToArticle(p.id);
      const art = res?.article || res;
      toast.success('已转为公众号排版稿');
      navigateTo('editorial', {
        article_id: art?.id,
        topic: sanitizeBrand(p.title),
      });
    } catch (err) {
      toast.error(`转公众号排版稿失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handlePeriodicalToVideo = async (p: HydratedPeriodical) => {
    setBusyKey('to-video');
    try {
      const res = await api.aihot.periodicalToVideo(p.id);
      const proj = res?.project || res?.video || res;
      toast.success('已生成早报短视频分镜工程');
      navigateTo('video', {
        project_id: proj?.id,
        topic: sanitizeBrand(p.title),
      });
    } catch (err) {
      toast.error(`生成早报短视频失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddSource = async (e: FormEvent) => {
    e.preventDefault();
    if (!newSrcName.trim() || !newSrcUrl.trim()) {
      toast.error('请填写信源名称与订阅地址');
      return;
    }
    setBusyKey('add-source');
    try {
      await api.aihot.addSource({
        name: sanitizeBrand(newSrcName.trim()),
        url: newSrcUrl.trim(),
        kind: newSrcKind,
        tier: newSrcTier,
        first_party: newSrcFirstParty,
        tags: newSrcFirstParty ? ['官方', '一手'] : ['自定义'],
        enabled: true,
      });
      setNewSrcName('');
      setNewSrcUrl('');
      await loadSupportingData();
      toast.success('已添加自定义信源');
    } catch (err) {
      toast.error(`添加信源失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleSource = async (src: HydratedSource) => {
    try {
      await api.aihot.updateSource(src.id, { enabled: !src.enabled });
      await loadSupportingData();
      toast.success(!src.enabled ? `已启用信源 ${sanitizeBrand(src.name)}` : `已暂停信源 ${sanitizeBrand(src.name)}`);
    } catch (err) {
      toast.error(`更新信源失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleDeleteSource = async (src: HydratedSource) => {
    try {
      await api.aihot.deleteSource(src.id);
      await loadSupportingData();
      toast.success(`已移除信源 ${sanitizeBrand(src.name)}`);
    } catch (err) {
      toast.error(`删除信源失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleCopyFeedLink = async (key: string, relPath: string) => {
    const fullUrl =
      typeof window !== 'undefined' ? `${window.location.origin}${relPath}` : relPath;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedFeedKey(key);
      toast.success('订阅链接已复制到剪贴板');
      window.setTimeout(() => setCopiedFeedKey((k) => (k === key ? null : k)), 1800);
    } catch {
      window.open(relPath, '_blank', 'noopener');
    }
  };

  // Filtered & Beijing-date-grouped feed items
  const filteredFeedItems = useMemo(() => {
    let list = feedItems;

    // Topic alias union filter when a TopicSpec is active in /all
    if (subView === 'all' && activeTopicSpec) {
      const lowered = activeTopicSpec.aliases.map((a) => a.toLowerCase());
      list = list.filter((it) => {
        const hay = [
          it.zh_title,
          it.title,
          it.original_title,
          it.answer_summary,
          it.summary,
          it.source_name,
          ...(it.tags || []),
          ...(it.entities || []),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return lowered.some((kw) => hay.includes(kw));
      });
    }

    if (unreadOnly) {
      list = list.filter((it) => !readSet.has(String(it.id)));
    }
    if (starredOnly) {
      list = list.filter((it) => starSet.has(String(it.id)));
    }
    return list;
  }, [feedItems, subView, activeTopicSpec, unreadOnly, starredOnly, readSet, starSet]);

  const todayKey = useMemo(() => toBeijingParts(Date.now()).dayKey, []);

  const dayGroups = useMemo(() => {
    const sliced = filteredFeedItems.slice(0, visibleLimit);
    const groups: Array<{
      dayKey: string;
      totalInDay: number;
      entries: Array<{ item: HydratedFeedItem; hhmm: string }>;
    }> = [];
    const dayTotals = new Map<string, number>();

    for (const it of filteredFeedItems) {
      const dk = toBeijingParts(parseUtcMs(it.published_at)).dayKey;
      dayTotals.set(dk, (dayTotals.get(dk) || 0) + 1);
    }

    const indexByDay = new Map<string, number>();
    for (const it of sliced) {
      const parts = toBeijingParts(parseUtcMs(it.published_at));
      const existingIdx = indexByDay.get(parts.dayKey);
      if (existingIdx !== undefined) {
        groups[existingIdx]!.entries.push({ item: it, hhmm: parts.hhmm });
      } else {
        indexByDay.set(parts.dayKey, groups.length);
        groups.push({
          dayKey: parts.dayKey,
          totalInDay: dayTotals.get(parts.dayKey) || 1,
          entries: [{ item: it, hhmm: parts.hhmm }],
        });
      }
    }
    return groups;
  }, [filteredFeedItems, visibleLimit]);

  const toggleDayCollapse = useCallback((dayKey: string) => {
    setCollapsedDays((prev) =>
      prev.includes(dayKey) ? prev.filter((d) => d !== dayKey) : [...prev, dayKey],
    );
  }, []);

  // Compute live Topic Directory stats against allPoolCache (or feedItems fallback)
  const topicStatsMap = useMemo(() => {
    const pool = allPoolCache.length > 0 ? allPoolCache : feedItems;
    const map = new Map<string, { count: number; latestTitle: string }>();
    for (const grp of TOPIC_GROUPS) {
      for (const tp of grp.topics) {
        let matches: HydratedFeedItem[];
        if (tp.categoryFilter === 'firstParty') {
          matches = pool.filter((it) => isItemFirstParty(it));
        } else if (tp.categoryFilter) {
          matches = pool.filter((it) => it.category === tp.categoryFilter);
        } else {
          const aliases = tp.aliases.map((a) => a.toLowerCase());
          matches = pool.filter((it) => {
            const hay = [
              it.zh_title,
              it.title,
              it.original_title,
              it.answer_summary,
              it.source_name,
              ...(it.tags || []),
              ...(it.entities || []),
            ]
              .filter(Boolean)
              .join(' ')
              .toLowerCase();
            return aliases.some((kw) => hay.includes(kw));
          });
        }
        const first = matches[0];
        map.set(tp.slug, {
          count: matches.length,
          latestTitle: first
            ? sanitizeBrand(first.zh_title || first.title || first.original_title || '')
            : '',
        });
      }
    }
    return map;
  }, [allPoolCache, feedItems]);

  // Sibling items for Article Detail Modal
  const detailSiblings = useMemo(() => {
    if (!detailItem) return [];
    const pool = allPoolCache.length > 0 ? allPoolCache : feedItems;
    if (detailItem.cluster_id) {
      return pool
        .filter(
          (it) =>
            String(it.cluster_id) === String(detailItem.cluster_id) &&
            String(it.id) !== String(detailItem.id),
        )
        .slice(0, 4);
    }
    const ents = normalizeArray<string>(detailItem.entities);
    if (ents.length === 0) return [];
    const primaryEnt = ents[0]!;
    return pool
      .filter(
        (it) =>
          String(it.id) !== String(detailItem.id) &&
          normalizeArray<string>(it.entities).includes(primaryEnt),
      )
      .slice(0, 3);
  }, [detailItem, allPoolCache, feedItems]);

  // Helper to get cluster member articles (from cluster.members or matching pool items)
  const getClusterArticles = useCallback(
    (cl: HydratedCluster): ClusterMemberSummary[] => {
      if (Array.isArray(cl.members) && cl.members.length > 0) {
        return cl.members;
      }
      if (Array.isArray(cl.items) && cl.items.length > 0) {
        return cl.items as unknown as ClusterMemberSummary[];
      }
      const pool = allPoolCache.length > 0 ? allPoolCache : feedItems;
      const byClusterId = pool.filter((it) => String(it.cluster_id) === String(cl.id));
      if (byClusterId.length > 0) return byClusterId.slice(0, 5);
      const kw = sanitizeBrand(cl.title).slice(0, 6);
      if (!kw) return [];
      return pool
        .filter((it) => sanitizeBrand(it.zh_title || it.title).includes(kw))
        .slice(0, 4);
    },
    [allPoolCache, feedItems],
  );

  const toggleClusterExpand = useCallback((id: string) => {
    setExpandedClusterIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // Top-level sub-view tabs
  const navTabs: Array<{ key: SubViewKey; label: string; count?: number | null }> = [
    { key: 'featured', label: '精选', count: riverStats.selected_count },
    { key: 'all', label: '全部 AI 动态', count: riverStats.pool_count },
    { key: 'hot', label: '热点榜', count: clusters.length ? Math.min(10, clusters.length) : 10 },
    { key: 'report', label: 'AI 日报', count: null },
    { key: 'topics', label: '主题与信源河', count: null },
  ];

  // Shared Toggle Chips for DayHeader / Feed Top
  const feedToggleControls = (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <button
        type="button"
        className={`ah-chip-toggle ${unreadOnly ? 'is-on' : ''}`}
        onClick={() => setUnreadOnly((v) => !v)}
      >
        {unreadOnly && <Check size={12} strokeWidth={2.4} />}
        只看未读
      </button>
      <button
        type="button"
        className={`ah-chip-toggle ${starredOnly ? 'is-on' : ''}`}
        onClick={() => setStarredOnly((v) => !v)}
      >
        <Bookmark size={11.5} fill={starredOnly ? 'currentColor' : 'none'} />
        只看收藏{starSet.size > 0 ? ` (${starSet.size})` : ''}
      </button>
    </span>
  );

  return (
    <section id="view-aihot" aria-label="AI 资讯">
      <style>{AIHOT_EDITORIAL_CSS}</style>

      {/* ==================== TOP EDITORIAL BAR (5 SUB-VIEWS) ==================== */}
      <header className="ah-topbar">
        <div className="ah-topbar-inner">
          <div className="ah-brand">
            <span className="ah-brand-mark" aria-hidden="true">
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
                <circle cx="8" cy="8" r="5.6" stroke="currentColor" strokeWidth="1.8" />
                <circle cx="8" cy="8" r="2.1" fill="currentColor" />
              </svg>
            </span>
            <span className="ah-brand-title">AI 资讯</span>
            <span className="ah-brand-sub">值得关注的 AI 动态 · 每日 08:00 出刊</span>
          </div>

          <div className="ah-pill-scroll">
            <nav className="ah-pill-track" aria-label="AI 资讯视图切换">
              {navTabs.map((t) => {
                const active = subView === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    className={`ah-pill-btn ${active ? 'is-active' : ''}`}
                    onClick={() => setSubView(t.key)}
                  >
                    <span>{t.label}</span>
                    {t.count !== null && t.count !== undefined && (
                      <span className="ah-pill-count">{t.count}</span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <a
              href={FEED_LINKS.selectedRss}
              target="_blank"
              rel="noopener noreferrer"
              className="ah-action-pill"
              title="精选 RSS 订阅源"
            >
              <Rss size={12} />
              精选 RSS
            </a>
            <a
              href={FEED_LINKS.llmsTxt}
              target="_blank"
              rel="noopener noreferrer"
              className="ah-action-pill ah-mono"
              title="Agent 可读 llms.txt 索引"
            >
              llms.txt
            </a>
          </div>
        </div>
      </header>

      {/* ==================== SUB-VIEW 1 & 2: 精选 & 全部 AI 动态 ==================== */}
      {(subView === 'featured' || subView === 'all') && (
        <div className="ah-container">
          {/* Quiet Top 当前热点 Card (on 精选 default view) */}
          {subView === 'featured' && clusters.length > 0 && (
            <section
              aria-labelledby="ah-hot-strip-heading"
              className="ah-card ah-hot-strip"
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 6,
                }}
              >
                <h2
                  id="ah-hot-strip-heading"
                  style={{
                    margin: 0,
                    fontSize: 14,
                    fontWeight: 650,
                    color: '#202A30',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <span className="ah-live-dot" aria-hidden="true" />
                  当前热点
                </h2>
                <button
                  type="button"
                  onClick={() => setSubView('hot')}
                  style={{
                    appearance: 'none',
                    border: 'none',
                    background: 'transparent',
                    padding: '2px 0',
                    fontFamily: 'inherit',
                    fontSize: 12.5,
                    color: '#59656B',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    cursor: 'pointer',
                  }}
                >
                  完整榜单 <ArrowRight size={13} />
                </button>
              </div>

              <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {clusters.slice(0, 5).map((cl, idx) => {
                  const rank = idx + 1;
                  const rankColor =
                    rank === 1
                      ? '#B3402A'
                      : rank === 2
                        ? '#A3642F'
                        : rank === 3
                          ? '#96702E'
                          : '#6B7684';
                  const srcNames = normalizeArray<string>(cl.source_names)
                    .map((s) => sanitizeBrand(s))
                    .filter(Boolean);
                  const uniqCount = Math.max(
                    Number(cl.unique_sources || cl.unique_source_count || srcNames.length || 1),
                    1,
                  );
                  const leadSrc = srcNames[0] || '权威信源';
                  const heatVal = Math.round(Number(cl.heat_score ?? 90));

                  return (
                    <li key={String(cl.id)}>
                      <button
                        type="button"
                        className="ah-hot-row"
                        onClick={() => {
                          setExpandedClusterIds(new Set([String(cl.id)]));
                          setSubView('hot');
                        }}
                      >
                        <span
                          className="ah-num"
                          style={{
                            textAlign: 'center',
                            fontSize: rank <= 3 ? 15 : 14,
                            fontWeight: rank <= 3 ? 900 : 700,
                            color: rankColor,
                            lineHeight: 1,
                          }}
                        >
                          {rank}
                        </span>

                        <span
                          className="ah-hot-row-title"
                          style={{
                            fontSize: 14.5,
                            fontWeight: 600,
                            color: '#202A30',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            transition: 'color 140ms ease',
                          }}
                        >
                          {sanitizeBrand(cl.title)}
                        </span>

                        <span
                          className="ah-hot-row-sources"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 8,
                            justifyContent: 'flex-end',
                          }}
                        >
                          <FacesStack sources={srcNames} total={uniqCount} size={20} />
                          <span
                            style={{
                              fontSize: 12,
                              color: '#657176',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {uniqCount > 1 ? `${leadSrc} 等 ${uniqCount} 个来源` : `${leadSrc} 报道`}
                          </span>
                        </span>

                        <span
                          style={{
                            textAlign: 'right',
                            fontSize: 12.5,
                            color: '#657176',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          <span
                            className="ah-mono"
                            style={{ fontSize: 13.5, fontWeight: 650, color: '#303C42' }}
                          >
                            {heatVal}
                          </span>{' '}
                          热度
                        </span>

                        <span
                          style={{
                            display: 'inline-flex',
                            justifyContent: 'center',
                            width: 24,
                          }}
                        >
                          {cl.is_new ? (
                            <span
                              style={{
                                borderRadius: 9999,
                                background: 'rgba(23, 107, 117, 0.08)',
                                color: '#176B75',
                                fontSize: 10.5,
                                fontWeight: 650,
                                padding: '1px 6px',
                                lineHeight: '15px',
                              }}
                            >
                              新
                            </span>
                          ) : cl.is_rising || Number(cl.delta_6h ?? 0) > 5 ? (
                            <TrendingUp size={14} strokeWidth={2.2} color="#B3402A" />
                          ) : (
                            <Minus size={14} strokeWidth={2.2} color="#657176" />
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </section>
          )}

          {/* Heading line for 全部 AI 动态 or Active Tag */}
          {(subView === 'all' || activeTag || activeTopicSpec) && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                marginBottom: 14,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                <h1
                  style={{
                    margin: 0,
                    fontSize: 22,
                    fontWeight: 700,
                    color: '#202A30',
                    letterSpacing: '-0.015em',
                  }}
                >
                  {activeTopicSpec
                    ? `# ${activeTopicSpec.label}`
                    : activeTag
                      ? `# ${activeTag}`
                      : '全部 AI 动态'}
                </h1>
                {(activeTag || activeTopicSpec) && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTag('');
                      setActiveTopicSpec(null);
                    }}
                    className="ah-chip-toggle is-on"
                    title="清除主题/标签筛选"
                  >
                    清除筛选 <X size={12} />
                  </button>
                )}
              </div>
              <span style={{ fontSize: 12.5, color: '#657176' }}>
                {activeTopicSpec
                  ? activeTopicSpec.blurb
                  : subView === 'all'
                    ? '按北京时间实时汇总全部信源动态，支持按分类、一手发布与实体标签检索'
                    : `当前筛选共 ${filteredFeedItems.length} 条精选动态`}
              </span>
            </div>
          )}

          {/* Filter Row (1:1 Filters.tsx: Sunken Category Pill Track + "/" Search Box + 立即同步) */}
          <div className="ah-filter-bar">
            <div className="ah-pill-scroll">
              <div className="ah-pill-track" role="tablist" aria-label="内容分类筛选">
                {FILTER_TABS.map((ft) => {
                  const on = filterTab === ft.key && !activeTopicSpec;
                  return (
                    <button
                      key={ft.key}
                      type="button"
                      role="tab"
                      aria-selected={on}
                      className={`ah-pill-btn ${on ? 'is-active' : ''}`}
                      onClick={() => handleSelectFilterTab(ft.key)}
                    >
                      {ft.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                marginLeft: 'auto',
                flexWrap: 'wrap',
              }}
            >
              <div className="ah-search-wrap">
                <Search
                  size={15}
                  color="#657176"
                  style={{
                    position: 'absolute',
                    left: 13,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    pointerEvents: 'none',
                  }}
                />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="搜索标题、摘要…"
                  aria-label="搜索标题和摘要"
                  className="ah-search-input"
                />
                {searchInput ? (
                  <button
                    type="button"
                    aria-label="清空搜索"
                    onClick={() => {
                      setSearchInput('');
                      setDebouncedQuery('');
                      searchInputRef.current?.focus();
                    }}
                    style={{
                      appearance: 'none',
                      border: 'none',
                      background: 'transparent',
                      position: 'absolute',
                      right: 9,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      width: 22,
                      height: 22,
                      borderRadius: 9999,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#657176',
                      cursor: 'pointer',
                    }}
                  >
                    <X size={13} />
                  </button>
                ) : (
                  <kbd className="ah-mono ah-kbd">/</kbd>
                )}
              </div>

              <button
                type="button"
                className="ah-btn"
                disabled={busyKey === 'ingest'}
                onClick={() => void handleIngest()}
              >
                <RefreshCw
                  size={13.5}
                  className={busyKey === 'ingest' ? 'ah-spin' : undefined}
                />
                {busyKey === 'ingest' ? '同步中…' : '立即同步'}
              </button>
            </div>
          </div>

          {/* Date-Grouped Vertical Time-Rail & Card Feed (1:1 Timeline.tsx) */}
          <div
            style={{
              opacity: feedLoading ? 0.62 : 1,
              transition: 'opacity 150ms ease',
            }}
          >
            {dayGroups.length === 0 ? (
              <div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'flex-end',
                    marginBottom: 10,
                  }}
                >
                  {feedToggleControls}
                </div>
                <div
                  className="ah-card"
                  style={{
                    padding: '48px 24px',
                    textAlign: 'center',
                  }}
                >
                  <div style={{ fontSize: 16, fontWeight: 650, color: '#202A30' }}>
                    {feedLoading
                      ? '正在加载最新 AI 动态…'
                      : starredOnly
                        ? '还没有收藏的内容'
                        : unreadOnly
                          ? '这批动态都已经读过了'
                          : '当前筛选条件下暂无匹配内容'}
                  </div>
                  <p style={{ margin: '8px auto 0', maxWidth: 420, fontSize: 13.5, color: '#657176' }}>
                    {starredOnly
                      ? '点击任意卡片右上角的书签图标即可将高价值选题保存在本机。'
                      : unreadOnly
                        ? '关闭右上角「只看未读」即可查看全部已收录动态。'
                        : '试试切换到其他分类，或前往「全部 AI 动态」检索更多实时流。'}
                  </p>
                  {(filterTab !== 'all' || activeTag || activeTopicSpec || searchInput || unreadOnly || starredOnly) && (
                    <button
                      type="button"
                      className="ah-btn"
                      style={{ marginTop: 16 }}
                      onClick={() => {
                        setFilterTab('all');
                        setActiveTag('');
                        setActiveTopicSpec(null);
                        setSearchInput('');
                        setDebouncedQuery('');
                        setUnreadOnly(false);
                        setStarredOnly(false);
                      }}
                    >
                      重置全部筛选条件
                    </button>
                  )}
                </div>
              </div>
            ) : (
              dayGroups.map((group, gIdx) => {
                const isCollapsed = collapsedDays.includes(group.dayKey);
                const dateTitle = formatDayHeading(group.dayKey, todayKey);
                const weekday = weekdayFromDayKey(group.dayKey);
                const isToday = group.dayKey === todayKey;

                return (
                  <section
                    key={group.dayKey}
                    aria-label={group.dayKey}
                    style={{ marginBottom: 6 }}
                  >
                    {/* Sticky Day Header */}
                    <div className="ah-day-header">
                      <button
                        type="button"
                        onClick={() => toggleDayCollapse(group.dayKey)}
                        aria-expanded={!isCollapsed}
                        style={{
                          appearance: 'none',
                          border: 'none',
                          background: 'transparent',
                          padding: 0,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 7,
                          cursor: 'pointer',
                          color: '#202A30',
                          fontFamily: 'inherit',
                        }}
                      >
                        <span style={{ fontSize: 18, fontWeight: 650, lineHeight: '24px' }}>
                          {dateTitle}
                        </span>
                        {isToday && (
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 600,
                              color: '#176B75',
                              background: 'rgba(23, 107, 117, 0.08)',
                              padding: '1px 7px',
                              borderRadius: 9999,
                            }}
                          >
                            今天
                          </span>
                        )}
                        <span
                          style={{
                            width: 22,
                            height: 22,
                            borderRadius: 9999,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: '#657176',
                          }}
                        >
                          <ChevronDown
                            size={15}
                            style={{
                              transform: isCollapsed ? 'rotate(-90deg)' : 'none',
                              transition: 'transform 220ms cubic-bezier(0.25, 1, 0.5, 1)',
                            }}
                          />
                        </span>
                      </button>

                      <span className="ah-num" style={{ fontSize: 13, color: '#657176' }}>
                        {weekday} · {group.totalInDay} 条
                      </span>

                      {gIdx === 0 && (
                        <span style={{ marginLeft: 'auto' }}>{feedToggleControls}</span>
                      )}
                    </div>

                    {/* Day Cards List */}
                    {!isCollapsed && (
                      <ol className="ah-day-list">
                        {group.entries.map(({ item, hhmm }) => (
                          <FeedCard
                            key={String(item.id)}
                            item={item}
                            hhmm={hhmm}
                            showCategoryLine={subView === 'all'}
                            isRead={readSet.has(String(item.id))}
                            isStarred={starSet.has(String(item.id))}
                            onOpenDetail={handleOpenDetail}
                            onToggleStar={toggleItemStar}
                            onPickTag={handlePickTag}
                            onPickCategory={handleSelectFilterTab}
                            onHandoff={(target, it) =>
                              handleCreatorHandoff(target, {
                                id: it.id,
                                title: it.zh_title || it.title || it.original_title || '',
                                url: it.url,
                              })
                            }
                          />
                        ))}
                      </ol>
                    )}
                  </section>
                );
              })
            )}

            {/* Paged Footer */}
            {filteredFeedItems.length > 0 && (
              <div
                style={{
                  minHeight: 72,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {visibleLimit < filteredFeedItems.length ? (
                  <button
                    type="button"
                    className="ah-btn"
                    onClick={() => setVisibleLimit((n) => n + 60)}
                  >
                    加载更多（剩余 {filteredFeedItems.length - visibleLimit} 条）
                  </button>
                ) : (
                  <span style={{ fontSize: 12.5, color: '#657176' }}>
                    已经到底了 · 共展示 {filteredFeedItems.length} 条动态
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== SUB-VIEW 3: 热点榜 (1:1 routes/hot.tsx) ==================== */}
      {subView === 'hot' && (
        <div className="ah-container">
          <header
            style={{
              display: 'flex',
              alignItems: 'flex-end',
              justifyContent: 'space-between',
              gap: 16,
              paddingBottom: 20,
              flexWrap: 'wrap',
            }}
          >
            <div>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 12,
                  fontWeight: 650,
                  letterSpacing: '0.08em',
                  color: '#B3402A',
                }}
              >
                <span className="ah-live-dot" aria-hidden="true" />
                实时热度
              </div>
              <h1
                style={{
                  margin: '6px 0 0',
                  fontSize: 27,
                  fontWeight: 750,
                  lineHeight: 1.26,
                  letterSpacing: '-0.015em',
                  color: '#202A30',
                }}
              >
                AI 热点榜
              </h1>
              <p style={{ margin: '6px 0 0', fontSize: 13.5, color: '#59656B' }}>
                过去 48 小时，AI 圈讨论最多的 {Math.min(10, clusters.length) || 10} 件事 · 按独立信源讨论热度排序
              </p>
            </div>

            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <button
                type="button"
                className="ah-btn"
                disabled={busyKey === 'clusters'}
                onClick={() => void handleRebuildClusters()}
              >
                <RefreshCw
                  size={13.5}
                  className={busyKey === 'clusters' ? 'ah-spin' : undefined}
                />
                重算热度聚簇
              </button>
            </div>
          </header>

          {clusters.length === 0 ? (
            <div className="ah-card" style={{ padding: '48px 24px', textAlign: 'center' }}>
              <div style={{ fontSize: 16, fontWeight: 650, color: '#202A30' }}>
                暂时没有热点事件簇
              </div>
              <p style={{ margin: '8px 0 0', fontSize: 13.5, color: '#657176' }}>
                点击右上角「重算热度聚簇」即可聚合过去 48 小时多方共同讨论的事件。
              </p>
            </div>
          ) : (
            <>
              {(() => {
                const top10 = clusters.slice(0, 10);
                const lead = top10[0]!;
                const runners = top10.slice(1, 3);
                const others = top10.slice(3);

                const leadSpark = buildClusterSpark(lead, 1);
                const leadPeak = Math.round(Math.max(...leadSpark));
                const leadSrcs = normalizeArray<string>(lead.source_names)
                  .map((s) => sanitizeBrand(s))
                  .filter(Boolean);
                const leadUniq = Math.max(
                  Number(lead.unique_sources || lead.unique_source_count || leadSrcs.length || 1),
                  1,
                );
                const leadDelta = Math.round(Number(lead.delta_6h ?? 28));
                const leadMembers = getClusterArticles(lead);
                const leadExpanded = expandedClusterIds.has(String(lead.id));
                const leadLocked = Boolean(lead.manual_locked || lead.locked);
                const leadDigest = cleanSummary(lead.story_digest || lead.summary || '');

                return (
                  <>
                    {/* Top 3 Bento: NO.01 Hero Lead + NO.02 & NO.03 Runners */}
                    <section aria-label="热度前三" className="ah-hot-bento">
                      {/* NO.01 HERO LEAD CARD */}
                      <article className="ah-card ah-card-hover ah-hot-lead">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span
                            className="ah-mono"
                            style={{
                              fontSize: 12.5,
                              fontWeight: 800,
                              letterSpacing: '0.16em',
                              color: '#B3402A',
                            }}
                          >
                            NO.01
                          </span>
                          <EditorialBadge tone="hot">爆</EditorialBadge>
                          {lead.is_new && <EditorialBadge tone="accent">新</EditorialBadge>}
                          {lead.is_rising && <EditorialBadge tone="amber">发酵中</EditorialBadge>}

                          <span
                            style={{
                              marginLeft: 'auto',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 6,
                            }}
                          >
                            <span
                              className="ah-num"
                              style={{
                                height: 22,
                                padding: '0 9px',
                                borderRadius: 9999,
                                background: 'rgba(179, 64, 42, 0.08)',
                                color: '#B3402A',
                                fontSize: 11.5,
                                fontWeight: 600,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 3,
                              }}
                            >
                              <TrendingUp size={12} /> +{leadDelta}%
                            </span>
                            <button
                              type="button"
                              title={leadLocked ? '解锁事件簇' : '锁定事件簇'}
                              onClick={() => void handleToggleClusterLock(lead)}
                              style={{
                                appearance: 'none',
                                border: 'none',
                                background: 'transparent',
                                color: leadLocked ? '#176B75' : '#657176',
                                cursor: 'pointer',
                                padding: 4,
                                display: 'inline-flex',
                              }}
                            >
                              {leadLocked ? <Lock size={13} /> : <Unlock size={13} />}
                            </button>
                          </span>
                        </div>

                        {/* 2-Column Split: Event Headline/Digest + 24-Hour Sparkline Panel */}
                        <div className="ah-hot-lead-split">
                          <div style={{ minWidth: 0 }}>
                            <h2
                              style={{
                                margin: 0,
                                fontSize: 22,
                                fontWeight: 750,
                                lineHeight: 1.38,
                                letterSpacing: '-0.01em',
                                color: '#202A30',
                              }}
                            >
                              <button
                                type="button"
                                onClick={() => toggleClusterExpand(String(lead.id))}
                                style={{
                                  appearance: 'none',
                                  border: 'none',
                                  background: 'transparent',
                                  padding: 0,
                                  textAlign: 'left',
                                  font: 'inherit',
                                  color: 'inherit',
                                  cursor: 'pointer',
                                }}
                              >
                                {sanitizeBrand(lead.title)}
                              </button>
                            </h2>
                            {leadDigest && (
                              <p
                                style={{
                                  margin: '12px 0 0',
                                  fontSize: 14.5,
                                  lineHeight: 1.76,
                                  color: '#59656B',
                                }}
                              >
                                {leadDigest}
                              </p>
                            )}
                          </div>

                          {/* 24-Hour Smooth Area/Line Sparkline Panel */}
                          <div
                            style={{
                              borderRadius: 14,
                              background: 'rgba(23, 107, 117, 0.05)',
                              boxShadow: 'inset 0 0 0 1px #E9EDE9',
                              padding: '14px 16px 12px',
                              display: 'flex',
                              flexDirection: 'column',
                              minHeight: 158,
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'baseline',
                                justifyContent: 'space-between',
                                fontSize: 11.5,
                                color: '#657176',
                              }}
                            >
                              <span style={{ fontWeight: 650, color: '#59656B' }}>24 小时热度</span>
                              <span>
                                峰值{' '}
                                <span className="ah-mono" style={{ color: '#303C42', fontWeight: 650 }}>
                                  {leadPeak}
                                </span>{' '}
                                · 当前
                              </span>
                            </div>

                            <div style={{ flex: 1, marginTop: 12, minHeight: 82 }}>
                              <SparklineSvg
                                values={leadSpark}
                                width="100%"
                                height={84}
                                color="#176B75"
                              />
                            </div>

                            <div
                              style={{
                                marginTop: 8,
                                display: 'flex',
                                justifyContent: 'space-between',
                                fontSize: 11,
                                color: '#657176',
                              }}
                            >
                              <span>24 小时前</span>
                              <span>现在</span>
                            </div>
                          </div>
                        </div>

                        {/* Latest Progress + Participant Faces + Large Mono Heat Index */}
                        <div
                          style={{
                            marginTop: 'auto',
                            paddingTop: 18,
                            display: 'flex',
                            alignItems: 'flex-end',
                            justifyContent: 'space-between',
                            gap: 16,
                            flexWrap: 'wrap',
                          }}
                        >
                          <div style={{ minWidth: 0, flex: '1 1 260px' }}>
                            <p
                              style={{
                                margin: '0 0 10px',
                                fontSize: 13,
                                lineHeight: 1.65,
                                color: '#303C42',
                              }}
                            >
                              <span
                                style={{
                                  marginRight: 8,
                                  fontSize: 12,
                                  fontWeight: 650,
                                  color: '#176B75',
                                }}
                              >
                                最新进展
                              </span>
                              {leadMembers[0]
                                ? sanitizeBrand(
                                    leadMembers[0].zh_title ||
                                      leadMembers[0].title ||
                                      leadMembers[0].original_title ||
                                      lead.title,
                                  )
                                : `${leadSrcs.slice(0, 2).join('、') || '核心信源'} 持续跟进事件核心细节`}
                            </p>
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 10,
                                flexWrap: 'wrap',
                              }}
                            >
                              <FacesStack sources={leadSrcs} total={leadUniq} size={24} />
                              <span style={{ fontSize: 12.5, color: '#657176' }}>
                                <span style={{ color: '#59656B' }}>
                                  {leadSrcs.slice(0, 2).join('、') || '权威媒体'}
                                </span>
                                {leadUniq > 2 ? ` 等 ${leadUniq} 个来源` : ' 共同报道'}
                              </span>
                            </div>
                          </div>

                          <div style={{ textAlign: 'right', flexShrink: 0 }}>
                            <div
                              className="ah-mono"
                              style={{
                                fontSize: 34,
                                fontWeight: 700,
                                lineHeight: 1,
                                letterSpacing: '-0.03em',
                                color: '#202A30',
                              }}
                            >
                              {Math.round(Number(lead.heat_score ?? 140))}
                            </div>
                            <div style={{ marginTop: 4, fontSize: 11.5, color: '#657176' }}>
                              热度指数
                            </div>
                          </div>
                        </div>

                        {/* Creator Handoff Strip for Lead Hot Event */}
                        <div
                          style={{
                            marginTop: 16,
                            paddingTop: 13,
                            borderTop: '1px solid #E9EDE9',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            flexWrap: 'wrap',
                          }}
                        >
                          <button
                            type="button"
                            className="ah-action-pill"
                            onClick={() => toggleClusterExpand(String(lead.id))}
                          >
                            {leadExpanded ? '收起同源报道' : `查看 ${Math.max(leadMembers.length, 1)} 篇聚合报道`}
                            <ChevronDown
                              size={12}
                              style={{
                                transform: leadExpanded ? 'rotate(180deg)' : 'none',
                                transition: 'transform 180ms ease',
                              }}
                            />
                          </button>

                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="ah-action-pill"
                              style={{
                                background: 'rgba(23, 107, 117, 0.09)',
                                color: '#176B75',
                                borderColor: 'rgba(23, 107, 117, 0.25)',
                                fontWeight: 600,
                              }}
                              onClick={() =>
                                handleCreatorHandoff('editorial', {
                                  id: lead.primary_item_id ?? lead.id,
                                  title: lead.title,
                                  url: leadMembers[0]?.url,
                                })
                              }
                            >
                              围绕该热点写深文
                            </button>
                            <button
                              type="button"
                              className="ah-action-pill"
                              onClick={() =>
                                handleCreatorHandoff('replicator', {
                                  id: lead.primary_item_id ?? lead.id,
                                  title: lead.title,
                                  url: leadMembers[0]?.url,
                                })
                              }
                            >
                              一键爆款复制
                            </button>
                            <button
                              type="button"
                              className="ah-action-pill"
                              onClick={() =>
                                handleCreatorHandoff('video', {
                                  id: lead.primary_item_id ?? lead.id,
                                  title: lead.title,
                                  url: leadMembers[0]?.url,
                                })
                              }
                            >
                              做短视频
                            </button>
                          </div>
                        </div>

                        {leadExpanded && leadMembers.length > 0 && (
                          <ul
                            style={{
                              listStyle: 'none',
                              margin: '12px 0 0',
                              padding: '10px 14px',
                              borderRadius: 10,
                              background: '#FAF9F6',
                              border: '1px solid #E9EDE9',
                            }}
                          >
                            {leadMembers.map((m) => (
                              <li
                                key={String(m.id)}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: 10,
                                  padding: '6px 0',
                                  fontSize: 13,
                                }}
                              >
                                <span style={{ color: '#303C42', fontWeight: 550 }}>
                                  {sanitizeBrand(m.zh_title || m.title || m.original_title)}
                                  <span style={{ marginLeft: 8, fontSize: 12, color: '#657176', fontWeight: 400 }}>
                                    {sanitizeBrand(m.source_name || '精选信源')}
                                  </span>
                                </span>
                                {m.url && (
                                  <a
                                    href={safeUrl(m.url)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="ah-action-pill"
                                  >
                                    原文 <ArrowUpRight size={11} />
                                  </a>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}
                      </article>

                      {/* NO.02 & NO.03 RUNNER CARDS */}
                      {runners.map((rc, rIdx) => {
                        const rank = rIdx + 2;
                        const rColor = rank === 2 ? '#A3642F' : '#96702E';
                        const rSpark = buildClusterSpark(rc, rank);
                        const rSrcs = normalizeArray<string>(rc.source_names)
                          .map((s) => sanitizeBrand(s))
                          .filter(Boolean);
                        const rUniq = Math.max(
                          Number(rc.unique_sources || rc.unique_source_count || rSrcs.length || 1),
                          1,
                        );
                        const rDelta = Math.round(Number(rc.delta_6h ?? 22));
                        const rMembers = getClusterArticles(rc);
                        const rExpanded = expandedClusterIds.has(String(rc.id));

                        return (
                          <article
                            key={String(rc.id)}
                            className="ah-card ah-card-hover ah-hot-runner"
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <span
                                className="ah-mono"
                                style={{
                                  fontSize: 12,
                                  fontWeight: 800,
                                  letterSpacing: '0.16em',
                                  color: rColor,
                                }}
                              >
                                NO.{pad2(rank)}
                              </span>
                              {rc.is_new && <EditorialBadge tone="accent">新</EditorialBadge>}
                              {rc.is_rising && <EditorialBadge tone="amber">发酵中</EditorialBadge>}
                              <span
                                className="ah-num"
                                style={{
                                  marginLeft: 'auto',
                                  height: 21,
                                  padding: '0 8px',
                                  borderRadius: 9999,
                                  background: rc.is_new
                                    ? 'rgba(23, 107, 117, 0.08)'
                                    : 'rgba(179, 64, 42, 0.08)',
                                  color: rc.is_new ? '#176B75' : '#B3402A',
                                  fontSize: 11.5,
                                  fontWeight: 600,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                }}
                              >
                                {rc.is_new ? '新上榜' : `↑ ${rDelta}%`}
                              </span>
                            </div>

                            <h2
                              style={{
                                margin: '10px 0 0',
                                fontSize: 16.5,
                                fontWeight: 650,
                                lineHeight: 1.48,
                                color: '#202A30',
                              }}
                            >
                              <button
                                type="button"
                                onClick={() => toggleClusterExpand(String(rc.id))}
                                style={{
                                  appearance: 'none',
                                  border: 'none',
                                  background: 'transparent',
                                  padding: 0,
                                  textAlign: 'left',
                                  font: 'inherit',
                                  color: 'inherit',
                                  cursor: 'pointer',
                                }}
                              >
                                {sanitizeBrand(rc.title)}
                              </button>
                            </h2>

                            {(rc.story_digest || rc.summary) && (
                              <p
                                style={{
                                  margin: '6px 0 0',
                                  fontSize: 13,
                                  lineHeight: 1.68,
                                  color: '#59656B',
                                  display: '-webkit-box',
                                  WebkitLineClamp: 2,
                                  WebkitBoxOrient: 'vertical',
                                  overflow: 'hidden',
                                }}
                              >
                                {cleanSummary(rc.story_digest || rc.summary)}
                              </p>
                            )}

                            <div
                              style={{
                                marginTop: 'auto',
                                paddingTop: 14,
                                display: 'flex',
                                alignItems: 'flex-end',
                                justifyContent: 'space-between',
                                gap: 12,
                              }}
                            >
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                                <FacesStack sources={rSrcs} total={rUniq} size={20} />
                                <span className="ah-num" style={{ fontSize: 12, color: '#657176' }}>
                                  {rUniq} 个来源
                                </span>
                              </div>

                              <div style={{ display: 'inline-flex', alignItems: 'flex-end', gap: 12 }}>
                                <SparklineSvg values={rSpark} width={92} height={28} />
                                <span
                                  className="ah-mono"
                                  style={{
                                    fontSize: 23,
                                    fontWeight: 700,
                                    lineHeight: 1,
                                    color: '#202A30',
                                  }}
                                >
                                  {Math.round(Number(rc.heat_score ?? 110))}
                                </span>
                              </div>
                            </div>

                            <div
                              style={{
                                marginTop: 12,
                                paddingTop: 10,
                                borderTop: '1px solid #E9EDE9',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 6,
                              }}
                            >
                              <button
                                type="button"
                                className="ah-tag-link"
                                onClick={() => toggleClusterExpand(String(rc.id))}
                              >
                                {rExpanded ? '收起报道' : `展开报道 (${Math.max(rMembers.length, 1)})`}
                              </button>
                              <span style={{ display: 'inline-flex', gap: 6 }}>
                                <button
                                  type="button"
                                  className="ah-action-pill"
                                  onClick={() =>
                                    handleCreatorHandoff('editorial', {
                                      id: rc.primary_item_id ?? rc.id,
                                      title: rc.title,
                                      url: rMembers[0]?.url,
                                    })
                                  }
                                >
                                  写深文
                                </button>
                                <button
                                  type="button"
                                  className="ah-action-pill"
                                  onClick={() =>
                                    handleCreatorHandoff('replicator', {
                                      id: rc.primary_item_id ?? rc.id,
                                      title: rc.title,
                                      url: rMembers[0]?.url,
                                    })
                                  }
                                >
                                  爆款复制
                                </button>
                              </span>
                            </div>

                            {rExpanded && rMembers.length > 0 && (
                              <ul
                                style={{
                                  listStyle: 'none',
                                  margin: '10px 0 0',
                                  padding: '8px 12px',
                                  borderRadius: 9,
                                  background: '#FAF9F6',
                                  border: '1px solid #E9EDE9',
                                }}
                              >
                                {rMembers.map((m) => (
                                  <li
                                    key={String(m.id)}
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'space-between',
                                      gap: 8,
                                      padding: '4px 0',
                                      fontSize: 12.5,
                                    }}
                                  >
                                    <span style={{ color: '#303C42' }}>
                                      {sanitizeBrand(m.zh_title || m.title || m.original_title)}
                                    </span>
                                    {m.url && (
                                      <a
                                        href={safeUrl(m.url)}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        style={{ color: '#176B75', flexShrink: 0 }}
                                      >
                                        <ArrowUpRight size={13} />
                                      </a>
                                    )}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </article>
                        );
                      })}
                    </section>

                    {/* NO.04 .. NO.10 Ranked Rows */}
                    {others.length > 0 && (
                      <section aria-label="其余热点" style={{ marginTop: 28 }}>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'baseline',
                            justifyContent: 'space-between',
                            marginBottom: 12,
                            padding: '0 4px',
                          }}
                        >
                          <h2 style={{ margin: 0, fontSize: 15, fontWeight: 650, color: '#202A30' }}>
                            继续看{' '}
                            <span className="ah-num" style={{ fontWeight: 400, color: '#657176' }}>
                              No.04–{pad2(others.length + 3)}
                            </span>
                          </h2>
                          <span style={{ fontSize: 12, color: '#657176' }}>
                            参与者 · 24 小时走势 · 热度指数
                          </span>
                        </div>

                        <ol
                          className="ah-card"
                          style={{
                            listStyle: 'none',
                            margin: 0,
                            padding: 0,
                            overflow: 'hidden',
                          }}
                        >
                          {others.map((oc, oIdx) => {
                            const rank = oIdx + 4;
                            const oSpark = buildClusterSpark(oc, rank);
                            const oSrcs = normalizeArray<string>(oc.source_names)
                              .map((s) => sanitizeBrand(s))
                              .filter(Boolean);
                            const oUniq = Math.max(
                              Number(
                                oc.unique_sources || oc.unique_source_count || oSrcs.length || 1,
                              ),
                              1,
                            );
                            const oDelta = Math.round(Number(oc.delta_6h ?? 12));
                            const oExpanded = expandedClusterIds.has(String(oc.id));
                            const oMembers = getClusterArticles(oc);

                            return (
                              <li
                                key={String(oc.id)}
                                style={{
                                  borderTop: oIdx === 0 ? 'none' : '1px solid #E9EDE9',
                                }}
                              >
                                <div className="ah-hot-rest-row">
                                  <span
                                    className="ah-mono"
                                    style={{
                                      fontSize: 16.5,
                                      fontWeight: 650,
                                      color: '#6B7684',
                                    }}
                                  >
                                    {pad2(rank)}
                                  </span>

                                  <div style={{ minWidth: 0 }}>
                                    <div
                                      style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: 8,
                                        flexWrap: 'wrap',
                                      }}
                                    >
                                      <button
                                        type="button"
                                        onClick={() => toggleClusterExpand(String(oc.id))}
                                        style={{
                                          appearance: 'none',
                                          border: 'none',
                                          background: 'transparent',
                                          padding: 0,
                                          textAlign: 'left',
                                          fontFamily: 'inherit',
                                          fontSize: 15,
                                          fontWeight: 650,
                                          lineHeight: 1.5,
                                          color: '#202A30',
                                          cursor: 'pointer',
                                        }}
                                      >
                                        {sanitizeBrand(oc.title)}
                                      </button>
                                      {oc.is_new && <EditorialBadge tone="accent">新</EditorialBadge>}
                                      {oc.is_rising && (
                                        <EditorialBadge tone="amber">发酵中</EditorialBadge>
                                      )}
                                    </div>
                                    {(oc.story_digest || oc.summary) && (
                                      <p
                                        style={{
                                          margin: '3px 0 0',
                                          fontSize: 13,
                                          color: '#657176',
                                          overflow: 'hidden',
                                          textOverflow: 'ellipsis',
                                          whiteSpace: 'nowrap',
                                        }}
                                      >
                                        {cleanSummary(oc.story_digest || oc.summary)}
                                      </p>
                                    )}
                                  </div>

                                  <div
                                    className="ah-hot-rest-faces"
                                    style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}
                                  >
                                    <FacesStack sources={oSrcs} total={oUniq} size={20} />
                                  </div>

                                  <div className="ah-hot-rest-spark">
                                    <SparklineSvg values={oSpark} width={104} height={26} />
                                  </div>

                                  <div
                                    style={{
                                      display: 'flex',
                                      flexDirection: 'column',
                                      alignItems: 'flex-end',
                                      gap: 3,
                                    }}
                                  >
                                    <span
                                      className="ah-mono"
                                      style={{ fontSize: 18, fontWeight: 650, color: '#202A30' }}
                                    >
                                      {Math.round(Number(oc.heat_score ?? 75))}
                                    </span>
                                    <span
                                      className="ah-num"
                                      style={{
                                        fontSize: 11,
                                        color: oc.is_rising ? '#B3402A' : '#657176',
                                        fontWeight: 550,
                                      }}
                                    >
                                      {oc.is_new
                                        ? '新上榜'
                                        : oc.is_rising
                                          ? `↑ ${oDelta}%`
                                          : '持平'}
                                    </span>
                                  </div>
                                </div>

                                {oExpanded && (
                                  <div
                                    style={{
                                      padding: '10px 22px 14px 64px',
                                      background: '#FAF9F6',
                                      borderTop: '1px solid #E9EDE9',
                                    }}
                                  >
                                    {oMembers.length > 0 && (
                                      <ul
                                        style={{
                                          listStyle: 'none',
                                          margin: '0 0 10px',
                                          padding: 0,
                                        }}
                                      >
                                        {oMembers.map((m) => (
                                          <li
                                            key={String(m.id)}
                                            style={{
                                              display: 'flex',
                                              alignItems: 'center',
                                              justifyContent: 'space-between',
                                              gap: 10,
                                              padding: '5px 0',
                                              fontSize: 13,
                                              color: '#303C42',
                                            }}
                                          >
                                            <span>
                                              {sanitizeBrand(
                                                m.zh_title || m.title || m.original_title,
                                              )}
                                              <span
                                                style={{
                                                  marginLeft: 8,
                                                  fontSize: 12,
                                                  color: '#657176',
                                                }}
                                              >
                                                {sanitizeBrand(m.source_name || '信源')}
                                              </span>
                                            </span>
                                            {m.url && (
                                              <a
                                                href={safeUrl(m.url)}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="ah-action-pill"
                                              >
                                                原文 <ArrowUpRight size={11} />
                                              </a>
                                            )}
                                          </li>
                                        ))}
                                      </ul>
                                    )}
                                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                                      <button
                                        type="button"
                                        className="ah-action-pill"
                                        onClick={() =>
                                          handleCreatorHandoff('editorial', {
                                            id: oc.primary_item_id ?? oc.id,
                                            title: oc.title,
                                            url: oMembers[0]?.url,
                                          })
                                        }
                                      >
                                        围绕该热点写深文
                                      </button>
                                      <button
                                        type="button"
                                        className="ah-action-pill"
                                        onClick={() =>
                                          handleCreatorHandoff('replicator', {
                                            id: oc.primary_item_id ?? oc.id,
                                            title: oc.title,
                                            url: oMembers[0]?.url,
                                          })
                                        }
                                      >
                                        一键爆款复制
                                      </button>
                                      <button
                                        type="button"
                                        className="ah-action-pill"
                                        onClick={() =>
                                          handleCreatorHandoff('video', {
                                            id: oc.primary_item_id ?? oc.id,
                                            title: oc.title,
                                            url: oMembers[0]?.url,
                                          })
                                        }
                                      >
                                        做短视频
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </li>
                            );
                          })}
                        </ol>
                      </section>
                    )}
                  </>
                );
              })()}

              {/* Method Disclosure (1:1 routes/hot.tsx) */}
              <details
                style={{
                  marginTop: 28,
                  fontSize: 12.5,
                  color: '#657176',
                }}
              >
                <summary
                  style={{
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    userSelect: 'none',
                  }}
                >
                  <Info size={14} />
                  热度是怎么算的？
                </summary>
                <div
                  style={{
                    marginTop: 10,
                    paddingLeft: 20,
                    maxWidth: 740,
                    lineHeight: 1.78,
                    color: '#59656B',
                  }}
                >
                  热度按事件计算而非单篇文章：过去 48 小时内，每个独立机构或核心账号重复发文只计一次，越近的讨论权重越高，每过 24 小时衰减减半。点击任意事件标题可展开各方同源报道并一键进入深度写稿或爆款拆解。
                </div>
              </details>
            </>
          )}
        </div>
      )}

      {/* ==================== SUB-VIEW 4: AI 日报 (1:1 ReportPaper.tsx Newspaper) ==================== */}
      {subView === 'report' && (
        <div className="ah-container ah-container-reading">
          {/* Periodical Kind Switcher + Issue Picker + Creator Handoff Bar */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              marginBottom: 22,
              flexWrap: 'wrap',
            }}
          >
            <div className="ah-pill-scroll">
              <div className="ah-pill-track" role="tablist" aria-label="刊物周期切换">
                {(
                  [
                    { key: 'daily', label: '日报（每天 08:00）' },
                    { key: 'weekly', label: '周报（每周一 10:00）' },
                    { key: 'monthly', label: '月报（每月 1 日 10:30）' },
                  ] as const
                ).map((pk) => {
                  const on = reportKind === pk.key;
                  return (
                    <button
                      key={pk.key}
                      type="button"
                      role="tab"
                      aria-selected={on}
                      className={`ah-pill-btn ${on ? 'is-active' : ''}`}
                      onClick={() => setReportKind(pk.key)}
                    >
                      {pk.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              {issuesOfKind.length > 0 && (
                <select
                  aria-label="选择期号"
                  value={selectedPeriodicalId}
                  onChange={(e) => setSelectedPeriodicalId(e.target.value)}
                  className="ah-mono"
                  style={{
                    height: 36,
                    padding: '0 12px',
                    borderRadius: 9999,
                    border: '1px solid #DFE4E1',
                    background: '#FFFFFF',
                    color: '#202A30',
                    fontSize: 12.5,
                    cursor: 'pointer',
                  }}
                >
                  {issuesOfKind.map((iss, idx) => (
                    <option key={String(iss.id)} value={String(iss.id)}>
                      {iss.issue_key || `第 ${issuesOfKind.length - idx} 期`}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                className="ah-btn"
                disabled={busyKey === `compile-${reportKind}`}
                onClick={() => void handleCompilePeriodical(reportKind)}
              >
                <RefreshCw
                  size={13}
                  className={busyKey === `compile-${reportKind}` ? 'ah-spin' : undefined}
                />
                重新编刊
              </button>

              {activePeriodical && (
                <>
                  <button
                    type="button"
                    className="ah-btn"
                    disabled={busyKey === 'to-article'}
                    onClick={() => void handlePeriodicalToArticle(activePeriodical)}
                  >
                    <FileText size={13.5} />
                    一键转为公众号排版稿
                  </button>
                  <button
                    type="button"
                    className="ah-btn ah-btn-primary"
                    disabled={busyKey === 'to-video'}
                    onClick={() => void handlePeriodicalToVideo(activePeriodical)}
                  >
                    <Clapperboard size={13.5} />
                    一键生成早报短视频
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Authentic Newspaper Masthead & Two-Column Broadsheet */}
          {!parsedNewspaper || !activePeriodical ? (
            <div className="ah-card" style={{ padding: '52px 24px', textAlign: 'center' }}>
              <div style={{ fontSize: 16, fontWeight: 650, color: '#202A30' }}>
                当前周期暂无已出刊内容
              </div>
              <p style={{ margin: '8px 0 18px', fontSize: 13.5, color: '#657176' }}>
                点击下方按钮即可根据已入选的高分精选动态自动汇编成刊。
              </p>
              <button
                type="button"
                className="ah-btn ah-btn-primary"
                disabled={busyKey !== null}
                onClick={() => void handleCompilePeriodical(reportKind)}
              >
                立即编译本期{reportKind === 'daily' ? '日报' : reportKind === 'weekly' ? '周报' : '月报'}
              </button>
            </div>
          ) : (
            <article className="ah-paper-sheet">
              {/* 1. Newspaper Masthead (报头 + 报眼) */}
              <header>
                {/* Top Dateline */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    fontSize: 12,
                    color: '#657176',
                    flexWrap: 'wrap',
                  }}
                >
                  <span className="ah-num">{parsedNewspaper.datelineLeft}</span>
                  <span style={{ letterSpacing: '0.26em' }}>
                    {parsedNewspaper.datelineCenter}
                  </span>
                  <span>{parsedNewspaper.datelineRight}</span>
                </div>

                {/* Nameplate + 报眼 Date Box */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'stretch',
                    justifyContent: 'space-between',
                    gap: 24,
                    padding: '24px 0 26px',
                    flexWrap: 'wrap',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'center',
                      minWidth: 0,
                    }}
                  >
                    <h1
                      id="ah-report-top"
                      style={{
                        margin: 0,
                        fontSize: 'clamp(30px, 4vw, 44px)',
                        fontWeight: 900,
                        lineHeight: 1.12,
                        letterSpacing: '-0.03em',
                        color: '#202A30',
                      }}
                    >
                      <span style={{ color: '#176B75', marginRight: 6 }}>AI</span>
                      {parsedNewspaper.nameplateSuffix}
                    </h1>
                    <p
                      style={{
                        margin: '12px 0 0',
                        fontSize: 11.5,
                        letterSpacing: '0.32em',
                        color: '#657176',
                      }}
                    >
                      声浪工坊 · 每日高信噪比情报编审部
                    </p>
                    <p
                      className="ah-num"
                      style={{ margin: '6px 0 0', fontSize: 12, color: '#657176' }}
                    >
                      {parsedNewspaper.windowNote}
                    </p>
                  </div>

                  {/* Sunken #F3F3EF 报眼 Box */}
                  <div
                    className="ah-well"
                    style={{
                      borderRadius: 14,
                      padding: '14px 22px',
                      minWidth: 138,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      textAlign: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <span
                      className="ah-num"
                      style={{
                        fontSize: 11,
                        letterSpacing: '0.2em',
                        color: '#657176',
                      }}
                    >
                      第 {parsedNewspaper.issueNumber} 期
                    </span>
                    <span
                      className="ah-num"
                      style={{
                        marginTop: 6,
                        fontSize: 44,
                        fontWeight: 900,
                        lineHeight: 0.96,
                        letterSpacing: '-0.04em',
                        color: '#202A30',
                      }}
                    >
                      {parsedNewspaper.eyeFigure}
                    </span>
                    <span style={{ marginTop: 6, fontSize: 12, color: '#303C42', fontWeight: 550 }}>
                      {parsedNewspaper.eyeTop}
                    </span>
                    <span style={{ fontSize: 11.5, color: '#657176' }}>
                      {parsedNewspaper.eyeBottom}
                    </span>
                  </div>
                </div>

                {/* Double Hairline Metrics Band */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'baseline',
                    gap: '8px 32px',
                    flexWrap: 'wrap',
                    padding: '12px 0',
                    borderTop: '1px solid #D1D9D5',
                    borderBottom: '1px solid #D1D9D5',
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 6 }}>
                    <span
                      className="ah-num"
                      style={{ fontSize: 22, fontWeight: 750, color: '#202A30' }}
                    >
                      {parsedNewspaper.totalEvents}
                    </span>
                    <span style={{ fontSize: 12, color: '#657176' }}>件大事</span>
                  </span>

                  <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 6 }}>
                    <span
                      className="ah-num"
                      style={{ fontSize: 22, fontWeight: 750, color: '#202A30' }}
                    >
                      {parsedNewspaper.sourcesCount}
                    </span>
                    <span style={{ fontSize: 12, color: '#657176' }}>个来源</span>
                  </span>

                  <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 6 }}>
                    <span
                      className="ah-num"
                      style={{ fontSize: 22, fontWeight: 750, color: '#202A30' }}
                    >
                      {parsedNewspaper.firstPartyCount}
                    </span>
                    <span style={{ fontSize: 12, color: '#657176' }}>件一手发布</span>
                  </span>

                  <span
                    className="ah-num"
                    style={{ marginLeft: 'auto', fontSize: 12, color: '#657176' }}
                  >
                    约 {parsedNewspaper.readingMinutes} 分钟读完
                  </span>
                </div>
              </header>

              {/* 2. Front Page: 头版头条 + 今日看点 & 本期版面 */}
              <section aria-label="头版" className="ah-paper-front">
                <div className="ah-paper-front-lead">
                  <div
                    style={{
                      fontSize: 11.5,
                      fontWeight: 700,
                      letterSpacing: '0.2em',
                      color: '#176B75',
                    }}
                  >
                    {parsedNewspaper.kind === 'daily' ? '头版头条' : '本期导读与头条'}
                  </div>

                  <h2
                    style={{
                      margin: '12px 0 0',
                      fontSize: 'clamp(24px, 2.8vw, 32px)',
                      fontWeight: 850,
                      lineHeight: 1.28,
                      letterSpacing: '-0.025em',
                      color: '#202A30',
                    }}
                  >
                    {parsedNewspaper.leadStory.title}
                  </h2>

                  {parsedNewspaper.leadStory.summary && (
                    <p
                      style={{
                        margin: '18px 0 0',
                        fontSize: 16.5,
                        lineHeight: 1.88,
                        color: '#303C42',
                      }}
                    >
                      {parsedNewspaper.leadStory.summary}
                    </p>
                  )}

                  <div
                    style={{
                      marginTop: 20,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      flexWrap: 'wrap',
                      fontSize: 12.5,
                      color: '#59656B',
                    }}
                  >
                    <SourceAvatar
                      name={parsedNewspaper.leadStory.source_name || '官方信源'}
                      size={18}
                    />
                    <span>{parsedNewspaper.leadStory.source_name || '官方信源'}</span>
                    {parsedNewspaper.leadStory.first_party && (
                      <EditorialBadge tone="accent">一手</EditorialBadge>
                    )}

                    <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 6 }}>
                      {parsedNewspaper.leadStory.url && (
                        <a
                          href={safeUrl(parsedNewspaper.leadStory.url)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="ah-action-pill"
                        >
                          原文 <ArrowUpRight size={12} />
                        </a>
                      )}
                      <button
                        type="button"
                        className="ah-action-pill"
                        onClick={() =>
                          handleCreatorHandoff('editorial', {
                            id: parsedNewspaper.leadStory.id,
                            title: parsedNewspaper.leadStory.title || '',
                            url: parsedNewspaper.leadStory.url,
                          })
                        }
                      >
                        写这篇
                      </button>
                    </span>
                  </div>
                </div>

                {/* Front Page Right Aside: 今日看点 + 本期版面 */}
                <aside className="ah-paper-front-aside">
                  {parsedNewspaper.highlights.length > 0 && (
                    <div>
                      <div
                        style={{
                          fontSize: 11.5,
                          fontWeight: 700,
                          letterSpacing: '0.2em',
                          color: '#657176',
                        }}
                      >
                        {parsedNewspaper.kind === 'daily'
                          ? '今日看点'
                          : parsedNewspaper.kind === 'weekly'
                            ? '本周看点'
                            : '本月看点'}
                      </div>
                      <ol style={{ listStyle: 'none', margin: '8px 0 0', padding: 0 }}>
                        {parsedNewspaper.highlights.map((hl, hIdx) => (
                          <li
                            key={`${hl.title}-${hIdx}`}
                            style={{
                              display: 'flex',
                              gap: 12,
                              padding: '12px 0',
                              borderBottom: '1px solid #DFE4E1',
                            }}
                          >
                            <span
                              className="ah-num"
                              style={{
                                width: 20,
                                flexShrink: 0,
                                fontSize: 22,
                                fontWeight: 900,
                                lineHeight: 1,
                                color: '#176B75',
                              }}
                            >
                              {hIdx + 1}
                            </span>
                            <div style={{ minWidth: 0 }}>
                              <div
                                style={{
                                  fontSize: 14,
                                  fontWeight: 650,
                                  lineHeight: 1.5,
                                  color: '#202A30',
                                }}
                              >
                                {hl.title}
                              </div>
                              <div style={{ marginTop: 4, fontSize: 11.5, color: '#657176' }}>
                                {hl.source_name}
                              </div>
                            </div>
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}

                  {parsedNewspaper.sections.length > 0 && (
                    <nav
                      aria-label="本期版面"
                      style={{ marginTop: parsedNewspaper.highlights.length > 0 ? 22 : 0 }}
                    >
                      <div
                        style={{
                          fontSize: 11.5,
                          fontWeight: 700,
                          letterSpacing: '0.2em',
                          color: '#657176',
                        }}
                      >
                        本期版面
                      </div>
                      <ol style={{ listStyle: 'none', margin: '10px 0 0', padding: 0 }}>
                        {parsedNewspaper.sections.map((sec, sIdx) => (
                          <li key={sec.id}>
                            <a
                              href={`#${sec.id}`}
                              onClick={(e) => {
                                e.preventDefault();
                                document
                                  .getElementById(sec.id)
                                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                              }}
                              style={{
                                display: 'flex',
                                alignItems: 'baseline',
                                gap: 8,
                                padding: '5px 0',
                                fontSize: 13.5,
                                color: '#303C42',
                                textDecoration: 'none',
                              }}
                            >
                              <span
                                className="ah-num"
                                style={{
                                  width: 24,
                                  fontWeight: 700,
                                  color: '#202A30',
                                }}
                              >
                                {pad2(sIdx + 1)}
                              </span>
                              <span style={{ flex: 1 }}>{sec.label}</span>
                              <span className="ah-num" style={{ fontSize: 12, color: '#657176' }}>
                                {sec.items.length} 件
                              </span>
                            </a>
                          </li>
                        ))}
                      </ol>
                    </nav>
                  )}
                </aside>
              </section>

              {/* 3. Two-Column Hairline Newspaper Sections */}
              {parsedNewspaper.sections.map((sec, sIdx) => {
                const pairs: PeriodicalStoryItem[][] = [];
                for (let i = 0; i < sec.items.length; i += 2) {
                  pairs.push(sec.items.slice(i, i + 2));
                }

                return (
                  <section
                    key={sec.id}
                    id={sec.id}
                    style={{ paddingTop: 38, scrollMarginTop: 72 }}
                  >
                    <header
                      style={{
                        display: 'flex',
                        alignItems: 'baseline',
                        gap: 12,
                        paddingBottom: 10,
                        borderBottom: '1px solid #D1D9D5',
                      }}
                    >
                      <span
                        className="ah-num"
                        style={{
                          fontSize: 26,
                          fontWeight: 900,
                          lineHeight: 1,
                          color: '#176B75',
                        }}
                      >
                        {pad2(sIdx + 1)}
                      </span>
                      <h2
                        style={{
                          margin: 0,
                          fontSize: 22,
                          fontWeight: 850,
                          letterSpacing: '-0.02em',
                          color: '#202A30',
                        }}
                      >
                        {sec.label}
                      </h2>
                    </header>

                    {sec.intro && (
                      <p
                        style={{
                          margin: 0,
                          padding: '14px 0',
                          borderBottom: '1px solid #DFE4E1',
                          fontSize: 15,
                          lineHeight: 1.85,
                          color: '#303C42',
                        }}
                      >
                        <span style={{ marginRight: 8, fontWeight: 650, color: '#176B75' }}>
                          本版导读
                        </span>
                        {sec.intro}
                      </p>
                    )}

                    <div>
                      {pairs.map((pair, pIdx) => (
                        <div key={`${sec.id}-r-${pIdx}`} className="ah-paper-row">
                          {pair.map((st, cIdx) => (
                            <article
                              key={`${sec.id}-c-${pIdx}-${cIdx}`}
                              className={
                                cIdx === 0 ? 'ah-paper-cell-left' : 'ah-paper-cell-right'
                              }
                            >
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: 6,
                                  fontSize: 12,
                                  color: '#59656B',
                                }}
                              >
                                <SourceAvatar name={st.source_name || 'AI 信源'} size={16} />
                                <span>{st.source_name || 'AI 信源'}</span>
                                {st.first_party && (
                                  <EditorialBadge tone="accent">一手</EditorialBadge>
                                )}
                                {st.follow_up && (
                                  <EditorialBadge tone="neutral">跟进</EditorialBadge>
                                )}
                              </div>

                              <h3
                                style={{
                                  margin: '10px 0 0',
                                  fontSize: 18,
                                  fontWeight: 700,
                                  lineHeight: 1.5,
                                  color: '#202A30',
                                }}
                              >
                                {st.title}
                              </h3>

                              {st.summary && (
                                <p
                                  style={{
                                    margin: '8px 0 0',
                                    fontSize: 15,
                                    lineHeight: 1.82,
                                    color: '#303C42',
                                    display: '-webkit-box',
                                    WebkitLineClamp: 4,
                                    WebkitBoxOrient: 'vertical',
                                    overflow: 'hidden',
                                  }}
                                >
                                  {st.summary}
                                </p>
                              )}

                              <div
                                style={{
                                  marginTop: 'auto',
                                  paddingTop: 14,
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: 8,
                                }}
                              >
                                {st.url && (
                                  <a
                                    href={safeUrl(st.url)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="ah-action-pill"
                                  >
                                    原文 <ArrowUpRight size={11.5} />
                                  </a>
                                )}
                                <button
                                  type="button"
                                  className="ah-action-pill"
                                  onClick={() =>
                                    handleCreatorHandoff('editorial', {
                                      id: st.id,
                                      title: st.title || '',
                                      url: st.url,
                                    })
                                  }
                                >
                                  写这篇
                                </button>
                                <button
                                  type="button"
                                  className="ah-action-pill"
                                  onClick={() =>
                                    handleCreatorHandoff('video', {
                                      id: st.id,
                                      title: st.title || '',
                                      url: st.url,
                                    })
                                  }
                                >
                                  做短视频
                                </button>
                              </div>
                            </article>
                          ))}
                        </div>
                      ))}
                    </div>
                  </section>
                );
              })}

              {/* Neighbouring Issues & Colophon Footer */}
              {issuesOfKind.length > 1 && (
                <nav
                  aria-label="往期切换"
                  style={{
                    marginTop: 40,
                    padding: '16px 0',
                    borderTop: '1px solid #D1D9D5',
                    borderBottom: '1px solid #D1D9D5',
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: 16,
                  }}
                >
                  {(() => {
                    const curIdx = issuesOfKind.findIndex(
                      (p) => String(p.id) === String(activePeriodical.id),
                    );
                    const older = curIdx >= 0 ? issuesOfKind[curIdx + 1] : undefined;
                    const newer = curIdx > 0 ? issuesOfKind[curIdx - 1] : undefined;
                    return (
                      <>
                        <div>
                          {older && (
                            <button
                              type="button"
                              className="ah-btn"
                              onClick={() => setSelectedPeriodicalId(String(older.id))}
                            >
                              <ArrowLeft size={13} /> 上一期 · {older.issue_key}
                            </button>
                          )}
                        </div>
                        <div>
                          {newer && (
                            <button
                              type="button"
                              className="ah-btn"
                              onClick={() => setSelectedPeriodicalId(String(newer.id))}
                            >
                              下一期 · {newer.issue_key} <ArrowRight size={13} />
                            </button>
                          )}
                        </div>
                      </>
                    );
                  })()}
                </nav>
              )}

              <footer style={{ paddingTop: 30, textAlign: 'center' }}>
                <div
                  style={{
                    fontSize: 13,
                    fontWeight: 650,
                    letterSpacing: '0.55em',
                    color: '#657176',
                  }}
                >
                  （本期完）
                </div>
                <p style={{ margin: '10px 0 0', fontSize: 12, color: '#657176' }}>
                  AI {parsedNewspaper.nameplateSuffix}根据公开一手信源与技术报道自动精编，每条均附原始出处
                </p>
              </footer>
            </article>
          )}
        </div>
      )}

      {/* ==================== SUB-VIEW 5: 主题与信源河 (topics.tsx + SignalRiver + Sources) ==================== */}
      {subView === 'topics' && (
        <div className="ah-container">
          {/* 1. Dark Editorial 信源河 Hero Card (shots-light.png bottom-right!) */}
          <section className="ah-river-hero" aria-label="信源河工作原理">
            <div
              style={{
                padding: '28px 32px 10px',
                display: 'flex',
                alignItems: 'flex-end',
                justifyContent: 'space-between',
                gap: 20,
                flexWrap: 'wrap',
              }}
            >
              <div>
                <div
                  style={{
                    fontSize: 11.5,
                    fontWeight: 700,
                    letterSpacing: '0.18em',
                    color: '#2DD4BF',
                  }}
                >
                  信源河 · 自动精选与成刊引擎
                </div>
                <h1
                  style={{
                    margin: '10px 0 0',
                    fontSize: 'clamp(24px, 3vw, 34px)',
                    fontWeight: 850,
                    lineHeight: 1.24,
                    letterSpacing: '-0.025em',
                    color: '#F1F5F4',
                  }}
                >
                  AI 圈每天都有新动静，
                  <br />
                  <span style={{ color: '#2DD4BF' }}>值得看的，只有几条。</span>
                </h1>
              </div>

              <p
                style={{
                  margin: 0,
                  maxWidth: 380,
                  fontSize: 13.5,
                  lineHeight: 1.75,
                  color: '#A5B4B8',
                }}
              >
                替你 24 小时盯紧 {riverStats.sources_count} 个核心实验室与前沿技术源：去重归并、两次独立评分、剔除公关噪音，只把真正有信息量的动态送进你的选题台。
              </p>
            </div>

            {/* Animated SignalRiver Canvas */}
            <SignalRiverCanvas sources={sources} focusStage={riverFocusStage} />

            {/* 4 Numbered Bottom Stage Columns */}
            <ol
              className="ah-river-stages"
              style={{ listStyle: 'none', margin: 0, padding: 0 }}
            >
              {[
                {
                  no: '01',
                  title: '采集',
                  num: riverStats.sources_count,
                  unit: '个信源',
                  desc: '官方博客、研究机构、技术媒体与核心开发者订阅源持续轮询。',
                },
                {
                  no: '02',
                  title: '收录',
                  num: riverStats.pool_count,
                  unit: '条动态',
                  desc: '抓到的报道全部入库，同一件事归并成簇并实时计算 48 小时热度。',
                },
                {
                  no: '03',
                  title: '精选',
                  num: riverStats.selected_count,
                  unit: '条精选',
                  desc: '双重评分筛除营销稿与重复转发，生成纯中文标题、摘要与推荐理由。',
                },
                {
                  no: '04',
                  title: '成刊',
                  num: riverStats.dailies_count,
                  unit: '期日报',
                  desc: '每日 08:00 自动汇编成报，支持 RSS、llms.txt 与一键转公众号/短视频。',
                },
              ].map((st, idx) => (
                <li
                  key={st.no}
                  className={`ah-river-stage ${riverFocusStage === idx ? 'is-focused' : ''}`}
                  onPointerEnter={() => setRiverFocusStage(idx)}
                  onPointerLeave={() => setRiverFocusStage(null)}
                >
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                    <span
                      className="ah-mono"
                      style={{
                        fontSize: 12,
                        fontWeight: 700,
                        letterSpacing: '0.12em',
                        color: '#2DD4BF',
                      }}
                    >
                      {st.no}
                    </span>
                    <span style={{ fontSize: 15, fontWeight: 700, color: '#F1F5F4' }}>
                      {st.title}
                    </span>
                  </div>
                  <div
                    style={{
                      marginTop: 10,
                      display: 'flex',
                      alignItems: 'baseline',
                      gap: 5,
                    }}
                  >
                    <span
                      className="ah-num"
                      style={{
                        fontSize: 28,
                        fontWeight: 850,
                        lineHeight: 1,
                        letterSpacing: '-0.03em',
                        color: '#FFFFFF',
                      }}
                    >
                      {st.num}
                    </span>
                    <span style={{ fontSize: 12.5, color: '#9FB0B5' }}>{st.unit}</span>
                  </div>
                  <p
                    style={{
                      margin: '10px 0 0',
                      fontSize: 12.5,
                      lineHeight: 1.7,
                      color: '#9FB0B5',
                    }}
                  >
                    {st.desc}
                  </p>
                </li>
              ))}
            </ol>
          </section>

          {/* 2. Interactive Topic Directory (3 Clean Grouped Rows) */}
          <section style={{ marginTop: 36 }} aria-label="按主题浏览 AI 动态">
            <header style={{ marginBottom: 8 }}>
              <h2 style={{ margin: 0, fontSize: 22, fontWeight: 750, color: '#202A30' }}>
                按主题看 AI
              </h2>
              <p style={{ margin: '5px 0 0', fontSize: 13.5, color: '#59656B' }}>
                按模型与大厂、技术方向、内容与研究形态整理 24 个核心主题，点击任意卡片直达该方向的全部实时动态。
              </p>
            </header>

            {TOPIC_GROUPS.map((grp) => (
              <div key={grp.key} style={{ paddingTop: 22 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'baseline',
                    gap: 10,
                    marginBottom: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  <h3 style={{ margin: 0, fontSize: 15.5, fontWeight: 700, color: '#202A30' }}>
                    {grp.name}
                  </h3>
                  <span style={{ fontSize: 12.5, color: '#657176' }}>{grp.blurb}</span>
                </div>

                <div className="ah-topic-grid">
                  {grp.topics.map((tp) => {
                    const st = topicStatsMap.get(tp.slug);
                    const count = st?.count ?? 0;
                    const previewLine = st?.latestTitle || tp.blurb;

                    return (
                      <button
                        key={tp.slug}
                        type="button"
                        onClick={() => handleJumpToTopic(tp)}
                        className="ah-card ah-card-hover"
                        style={{
                          appearance: 'none',
                          textAlign: 'left',
                          padding: '15px 17px',
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'space-between',
                          cursor: 'pointer',
                          minHeight: 112,
                        }}
                      >
                        <div>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 8,
                            }}
                          >
                            <SourceAvatar name={tp.label} size={22} />
                            <span
                              style={{
                                fontSize: 15,
                                fontWeight: 700,
                                color: '#202A30',
                              }}
                            >
                              {tp.label}
                            </span>
                            <ChevronRight
                              size={14}
                              color="#657176"
                              style={{ marginLeft: 'auto' }}
                            />
                          </div>
                          <p
                            style={{
                              margin: '8px 0 0',
                              fontSize: 12.5,
                              lineHeight: 1.6,
                              color: '#59656B',
                              display: '-webkit-box',
                              WebkitLineClamp: 2,
                              WebkitBoxOrient: 'vertical',
                              overflow: 'hidden',
                            }}
                          >
                            {previewLine}
                          </p>
                        </div>

                        <div
                          style={{
                            marginTop: 10,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            fontSize: 11.5,
                            color: '#657176',
                          }}
                        >
                          <span>点击查看动态流</span>
                          <span className="ah-num">
                            收录{' '}
                            <strong style={{ color: '#303C42' }}>{count}</strong> 条
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </section>

          {/* 3. 信源管理与 RSS / Agent 订阅 Panel */}
          <section style={{ marginTop: 38 }} aria-label="信源管理与订阅">
            <div className="ah-card" style={{ padding: '22px 24px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: 16,
                  flexWrap: 'wrap',
                  paddingBottom: 18,
                  borderBottom: '1px solid #E9EDE9',
                }}
              >
                <div>
                  <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#202A30' }}>
                    信源管理与 RSS / Agent 订阅
                  </h2>
                  <p style={{ margin: '4px 0 0', fontSize: 13, color: '#59656B' }}>
                    管理 T1 官方一手源与 T2 权威媒体订阅源；同一份精选数据同时提供标准 RSS 与 Agent 可读的 llms.txt。
                  </p>
                </div>

                {/* 1-Click RSS & llms.txt Links */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  {[
                    { key: 'selected', label: '精选 RSS', href: FEED_LINKS.selectedRss },
                    { key: 'daily', label: '日报 RSS', href: FEED_LINKS.dailyRss },
                    { key: 'llms', label: 'llms.txt', href: FEED_LINKS.llmsTxt },
                  ].map((fd) => (
                    <span key={fd.key} style={{ display: 'inline-flex', gap: 4 }}>
                      <a
                        href={fd.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="ah-btn"
                        style={{ height: 32, padding: '0 12px', fontSize: 12.5, textDecoration: 'none' }}
                      >
                        <Rss size={12.5} />
                        {fd.label}
                        <ArrowUpRight size={12} />
                      </a>
                      <button
                        type="button"
                        className="ah-btn"
                        title={`复制 ${fd.label} 地址`}
                        style={{ height: 32, width: 32, padding: 0 }}
                        onClick={() => void handleCopyFeedLink(fd.key, fd.href)}
                      >
                        {copiedFeedKey === fd.key ? (
                          <Check size={13} color="#2F7D5C" />
                        ) : (
                          <Copy size={12.5} />
                        )}
                      </button>
                    </span>
                  ))}
                </div>
              </div>

              {/* Add Custom RSS / JSON Source Form */}
              <form
                onSubmit={(e) => void handleAddSource(e)}
                style={{
                  marginTop: 18,
                  padding: '14px 16px',
                  borderRadius: 12,
                  background: '#F3F3EF',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  flexWrap: 'wrap',
                }}
              >
                <input
                  type="text"
                  value={newSrcName}
                  onChange={(e) => setNewSrcName(e.target.value)}
                  placeholder="信源名称（如 Anthropic Blog）"
                  style={{
                    flex: '1 1 170px',
                    height: 34,
                    borderRadius: 8,
                    border: '1px solid #DFE4E1',
                    background: '#FFFFFF',
                    padding: '0 11px',
                    fontSize: 13,
                    color: '#202A30',
                  }}
                />
                <input
                  type="url"
                  value={newSrcUrl}
                  onChange={(e) => setNewSrcUrl(e.target.value)}
                  placeholder="RSS / Atom / JSON 接口 URL"
                  style={{
                    flex: '2 1 240px',
                    height: 34,
                    borderRadius: 8,
                    border: '1px solid #DFE4E1',
                    background: '#FFFFFF',
                    padding: '0 11px',
                    fontSize: 13,
                    color: '#202A30',
                  }}
                />
                <select
                  value={newSrcKind}
                  onChange={(e) => setNewSrcKind(e.target.value)}
                  style={{
                    height: 34,
                    borderRadius: 8,
                    border: '1px solid #DFE4E1',
                    background: '#FFFFFF',
                    padding: '0 10px',
                    fontSize: 12.5,
                    color: '#202A30',
                  }}
                >
                  <option value="rss">RSS / Atom</option>
                  <option value="json_api">JSON 接口</option>
                  <option value="web_list">网页列表</option>
                </select>
                <select
                  value={newSrcTier}
                  onChange={(e) => setNewSrcTier(e.target.value)}
                  style={{
                    height: 34,
                    borderRadius: 8,
                    border: '1px solid #DFE4E1',
                    background: '#FFFFFF',
                    padding: '0 10px',
                    fontSize: 12.5,
                    color: '#202A30',
                  }}
                >
                  <option value="T1">T1 核心信源</option>
                  <option value="T2">T2 媒体与社区</option>
                </select>
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    fontSize: 12.5,
                    color: '#303C42',
                    cursor: 'pointer',
                    userSelect: 'none',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={newSrcFirstParty}
                    onChange={(e) => setNewSrcFirstParty(e.target.checked)}
                  />
                  官方一手
                </label>
                <button
                  type="button"
                  onClick={(e) => void handleAddSource(e as unknown as FormEvent)}
                  disabled={busyKey === 'add-source'}
                  className="ah-btn ah-btn-primary"
                  style={{ height: 34 }}
                >
                  <Plus size={14} />
                  添加信源
                </button>
              </form>

              {/* Active T1 / T2 Sources Roster */}
              <div
                style={{
                  marginTop: 18,
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))',
                  gap: 10,
                }}
              >
                {sources.map((src) => {
                  const cleanName = sanitizeBrand(src.name);
                  const isFp =
                    Boolean(src.first_party) ||
                    (String(src.tier).toUpperCase() === 'T1' &&
                      !MEDIA_OUTLET_RE.test(cleanName));

                  return (
                    <div
                      key={String(src.id)}
                      style={{
                        padding: '11px 14px',
                        borderRadius: 10,
                        border: '1px solid #E9EDE9',
                        background: src.enabled !== false ? '#FFFFFF' : '#FAF9F6',
                        opacity: src.enabled !== false ? 1 : 0.62,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <SourceAvatar name={cleanName} size={18} />
                          <span
                            style={{
                              fontSize: 13.5,
                              fontWeight: 650,
                              color: '#202A30',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {cleanName}
                          </span>
                          <span
                            className="ah-mono"
                            style={{
                              fontSize: 10.5,
                              fontWeight: 650,
                              color: '#59656B',
                              background: '#F3F3EF',
                              padding: '1px 6px',
                              borderRadius: 5,
                            }}
                          >
                            {src.tier || 'T2'}
                          </span>
                          {isFp ? (
                            <EditorialBadge tone="accent">一手</EditorialBadge>
                          ) : (
                            <EditorialBadge tone="neutral">媒体</EditorialBadge>
                          )}
                        </div>
                        <div
                          className="ah-mono"
                          style={{
                            marginTop: 4,
                            fontSize: 11,
                            color: '#657176',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {(src.kind || 'rss').toUpperCase()}
                          {src.url ? ` · ${sanitizeBrand(src.url)}` : ''}
                        </div>
                      </div>

                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <button
                          type="button"
                          className={`ah-chip-toggle ${src.enabled !== false ? 'is-on' : ''}`}
                          style={{ height: 24, padding: '0 8px', fontSize: 11 }}
                          onClick={() => void handleToggleSource(src)}
                        >
                          {src.enabled !== false ? '启用中' : '已暂停'}
                        </button>
                        <button
                          type="button"
                          aria-label={`删除信源 ${cleanName}`}
                          title="移除信源"
                          onClick={() => void handleDeleteSource(src)}
                          style={{
                            appearance: 'none',
                            border: 'none',
                            background: 'transparent',
                            color: '#657176',
                            cursor: 'pointer',
                            padding: 4,
                            display: 'inline-flex',
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        </div>
      )}

      {/* ==================== ARTICLE DETAIL DRAWER / MODAL ==================== */}
      {detailItem && (
        <div
          className="ah-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="动态详情"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDetailItem(null);
          }}
        >
          <div className="ah-modal-sheet">
            {(() => {
              const dTitle = sanitizeBrand(
                detailItem.zh_title || detailItem.title || detailItem.original_title || '',
              );
              const origTitle = sanitizeBrand(detailItem.original_title || '');
              const showOrigTitle =
                Boolean(origTitle) && origTitle.toLowerCase() !== dTitle.toLowerCase();
              const dSource = sanitizeBrand(detailItem.source_name || 'AI 信源');
              const dSummary = cleanSummary(
                detailItem.answer_summary || detailItem.summary || detailItem.raw_summary || '',
              );
              const dReason = cleanReason(
                detailItem.recommend_reason || detailItem.reason || '',
              );
              const dScore = itemScore(detailItem);
              const dFirstParty = isItemFirstParty(detailItem);
              const dParts = toBeijingParts(parseUtcMs(detailItem.published_at));
              const dTags = itemTags(detailItem, 6);
              const facts = normalizeObj(detailItem.facts);
              const dims = normalizeObj(detailItem.dim_scores);
              const avgDims = normalizeObj(dims.avg);
              const sig = dims.significance ?? avgDims.significance;
              const nov = dims.novelty ?? avgDims.novelty;
              const cred = dims.credibility ?? avgDims.credibility;
              const starred = starSet.has(String(detailItem.id));

              return (
                <>
                  {/* Modal Top Meta Row */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      flexWrap: 'wrap',
                    }}
                  >
                    <SourceAvatar name={dSource} size={20} />
                    <span style={{ fontSize: 13, fontWeight: 600, color: '#303C42' }}>
                      {dSource}
                    </span>
                    <span className="ah-mono" style={{ fontSize: 12, color: '#657176' }}>
                      · {dParts.dayKey} {dParts.hhmm}
                    </span>
                    {Boolean(detailItem.selected) && (
                      <EditorialBadge tone="selected" dot>
                        精选
                      </EditorialBadge>
                    )}
                    {dFirstParty && <EditorialBadge tone="accent">一手</EditorialBadge>}

                    <span
                      style={{
                        marginLeft: 'auto',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 8,
                      }}
                    >
                      <ScoreLabel score={dScore} />
                      <button
                        type="button"
                        onClick={() => toggleItemStar(String(detailItem.id))}
                        aria-label={starred ? '取消收藏' : '收藏'}
                        style={{
                          appearance: 'none',
                          border: '1px solid #DFE4E1',
                          background: '#FFFFFF',
                          width: 30,
                          height: 30,
                          borderRadius: 9999,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: starred ? '#176B75' : '#657176',
                          cursor: 'pointer',
                        }}
                      >
                        <Bookmark size={14} fill={starred ? 'currentColor' : 'none'} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDetailItem(null)}
                        aria-label="关闭详情"
                        style={{
                          appearance: 'none',
                          border: '1px solid #DFE4E1',
                          background: '#FFFFFF',
                          width: 30,
                          height: 30,
                          borderRadius: 9999,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: '#59656B',
                          cursor: 'pointer',
                        }}
                      >
                        <X size={15} />
                      </button>
                    </span>
                  </div>

                  {/* Chinese Headline & Optional Original English Title */}
                  <h2
                    style={{
                      margin: '16px 0 0',
                      fontSize: 22,
                      fontWeight: 750,
                      lineHeight: 1.42,
                      color: '#202A30',
                    }}
                  >
                    {dTitle}
                  </h2>
                  {showOrigTitle && (
                    <p
                      style={{
                        margin: '6px 0 0',
                        fontSize: 13,
                        lineHeight: 1.55,
                        color: '#657176',
                      }}
                    >
                      原文标题：{origTitle}
                    </p>
                  )}

                  {/* Full Summary */}
                  {dSummary && (
                    <p
                      style={{
                        margin: '16px 0 0',
                        fontSize: 16,
                        lineHeight: 1.85,
                        color: '#303C42',
                      }}
                    >
                      {dSummary}
                    </p>
                  )}

                  {/* Recommendation Reason Well */}
                  {dReason && (
                    <div
                      style={{
                        marginTop: 16,
                        padding: '12px 16px',
                        borderRadius: 12,
                        background: '#F3F3EF',
                        border: '1px solid #E9EDE9',
                        fontSize: 13.5,
                        lineHeight: 1.72,
                        color: '#526F72',
                      }}
                    >
                      <strong style={{ fontWeight: 650 }}>推荐理由：</strong>
                      {dReason}
                    </div>
                  )}

                  {/* Verified Facts & Multi-Dimensional Score Strip */}
                  {(facts.who || sig !== undefined || dTags.length > 0) && (
                    <div
                      style={{
                        marginTop: 16,
                        padding: '12px 16px',
                        borderRadius: 12,
                        background: '#FFFFFF',
                        border: '1px solid #DFE4E1',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                      }}
                    >
                      {Boolean(facts.who || facts.did_what) && (
                        <div style={{ fontSize: 12.5, color: '#59656B' }}>
                          <span style={{ fontWeight: 650, color: '#202A30', marginRight: 6 }}>
                            核验事实抽取：
                          </span>
                          {sanitizeBrand(facts.who || '')}{' '}
                          {sanitizeBrand(facts.did_what || '')}{' '}
                          {Array.isArray(facts.metrics) && facts.metrics.length > 0
                            ? `· 关键指标：${facts.metrics.map(sanitizeBrand).join('、')}`
                            : ''}
                        </div>
                      )}

                      {(sig !== undefined || nov !== undefined || cred !== undefined) && (
                        <div
                          className="ah-mono"
                          style={{
                            display: 'flex',
                            gap: 16,
                            flexWrap: 'wrap',
                            fontSize: 12,
                            color: '#59656B',
                          }}
                        >
                          {sig !== undefined && <span>重要性 {Math.round(Number(sig))}</span>}
                          {nov !== undefined && <span>信息增量 {Math.round(Number(nov))}</span>}
                          {cred !== undefined && <span>信源可信度 {Math.round(Number(cred))}</span>}
                        </div>
                      )}

                      {dTags.length > 0 && (
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {dTags.map((tg) => (
                            <button
                              key={`det-${tg}`}
                              type="button"
                              onClick={() => {
                                setDetailItem(null);
                                handlePickTag(tg);
                                setSubView('all');
                              }}
                              style={{
                                appearance: 'none',
                                border: '1px solid #E9EDE9',
                                background: '#F3F3EF',
                                color: '#59656B',
                                borderRadius: 9999,
                                height: 24,
                                padding: '0 10px',
                                fontSize: 12,
                                cursor: 'pointer',
                              }}
                            >
                              #{tg}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Related Multi-Source Cluster Siblings */}
                  {detailSiblings.length > 0 && (
                    <div style={{ marginTop: 18 }}>
                      <div style={{ fontSize: 12.5, fontWeight: 650, color: '#657176' }}>
                        相关报道与同主题进展
                      </div>
                      <ul
                        style={{
                          listStyle: 'none',
                          margin: '8px 0 0',
                          padding: 0,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 6,
                        }}
                      >
                        {detailSiblings.map((sib) => (
                          <li key={String(sib.id)}>
                            <button
                              type="button"
                              onClick={() => handleOpenDetail(sib)}
                              style={{
                                appearance: 'none',
                                border: '1px solid #E9EDE9',
                                background: '#FFFFFF',
                                borderRadius: 10,
                                width: '100%',
                                textAlign: 'left',
                                padding: '9px 12px',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 10,
                              }}
                            >
                              <span style={{ fontSize: 13.5, fontWeight: 550, color: '#202A30' }}>
                                {sanitizeBrand(sib.zh_title || sib.title || sib.original_title)}
                              </span>
                              <span style={{ fontSize: 12, color: '#657176', flexShrink: 0 }}>
                                {sanitizeBrand(sib.source_name || 'AI 信源')}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Modal Bottom Action Bar */}
                  <div
                    style={{
                      marginTop: 22,
                      paddingTop: 16,
                      borderTop: '1px solid #DFE4E1',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      flexWrap: 'wrap',
                    }}
                  >
                    {detailItem.url ? (
                      <a
                        href={safeUrl(detailItem.url)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="ah-btn"
                        style={{ textDecoration: 'none' }}
                      >
                        阅读原文 <ArrowUpRight size={14} />
                      </a>
                    ) : (
                      <span />
                    )}

                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="ah-btn"
                        onClick={() => {
                          const target = detailItem;
                          setDetailItem(null);
                          handleCreatorHandoff('replicator', {
                            id: target.id,
                            title: dTitle,
                            url: target.url,
                          });
                        }}
                      >
                        <Sparkles size={13.5} />
                        爆款复制
                      </button>
                      <button
                        type="button"
                        className="ah-btn"
                        onClick={() => {
                          const target = detailItem;
                          setDetailItem(null);
                          handleCreatorHandoff('editorial', {
                            id: target.id,
                            title: dTitle,
                            url: target.url,
                          });
                        }}
                      >
                        <FileText size={13.5} />
                        写公众号
                      </button>
                      <button
                        type="button"
                        className="ah-btn ah-btn-primary"
                        onClick={() => {
                          const target = detailItem;
                          setDetailItem(null);
                          handleCreatorHandoff('video', {
                            id: target.id,
                            title: dTitle,
                            url: target.url,
                          });
                        }}
                      >
                        <Clapperboard size={13.5} />
                        做短视频
                      </button>
                    </div>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}
    </section>
  );
}

export default AihotPage;
