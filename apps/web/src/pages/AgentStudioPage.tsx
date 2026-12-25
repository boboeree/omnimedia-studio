import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
  type NodeTypes,
} from '@xyflow/react';
import {
  Badge,
  Box,
  Button,
  Code,
  Dialog,
  Flex,
  ScrollArea,
  SegmentedControl,
  Select,
  Switch,
  Tabs,
  Text,
  TextArea,
  TextField,
} from '@radix-ui/themes';
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clapperboard,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  FileCode2,
  FileText,
  Layers,
  MessageSquare,
  Network,
  PanelRightOpen,
  Play,
  Plus,
  Radar,
  RefreshCw,
  Search,
  Send,
  Share2,
  Sparkles,
  Terminal,
  Trash2,
  Video,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { DomainOntologyTab } from '@/components/agent/DomainOntologyTab';
import { UniversalHarnessTab } from '@/components/agent/UniversalHarnessTab';
import {
  buildLiveUiContext,
  normalizeParityRows,
} from '@/components/copilot/copilotCatalog';
import { STUDIO_ICONS } from '@/components/layout/studioIcons';
import { api, asList, copyPlainText, fmtDate, normalizeArray } from '@/lib/api';
import { safeUrl, stripEmojis } from '@/lib/runtime';
import { isStudioKey, STUDIO_LABELS, useStudioStore } from '@/store/useStudioStore';
import type { StudioKey } from '@/types/models';

/* ---------------- Emoji-Free Sanitizers & View Resolver ---------------- */

function cleanText(val: unknown): string {
  return stripEmojis(val);
}

function cleanMultiline(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val)
    .split('\n')
    .map((line) =>
      line
        .replace(/(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}|\uFE0F|\u200D)+/gu, '')
        .replace(/[ \t]{2,}/g, ' ')
        .trimEnd(),
    )
    .join('\n')
    .trim();
}

const LEGACY_VIEW_MAP: Record<string, StudioKey> = {
  trinity: 'trinity',
  flagship_trinity: 'trinity',
  omnicut: 'omnicut',
  nle: 'omnicut',
  autopilot: 'autopilot',
  agent: 'agent',
  calendar: 'calendar',
  scheduler: 'calendar',
  radar: 'radar',
  trend_radar: 'radar',
  subscriptions: 'radar',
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
  publish_matrix: 'publisher',
  connectors: 'connectors',
  ecosystem: 'connectors',
  settings: 'settings',
  system: 'settings',
};

function resolveStudioView(raw: unknown): StudioKey | null {
  const key = String(raw ?? '').trim().toLowerCase();
  if (!key) return null;
  if (isStudioKey(key)) return key;
  return LEGACY_VIEW_MAP[key] || null;
}

function downloadJsonFile(filename: string, payload: unknown) {
  if (typeof document === 'undefined') return;
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2);
  const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/* ---------------- Super Agent 1+6 Canonical Roster & Dify-Grade Custom Flow Nodes ---------------- */

interface SpecialistAgentMeta {
  id: string;
  short_name: string;
  name: string;
  role: string;
  category: string;
  description: string;
  bound_tools: string[];
  giant_labels: string[];
  deliverable_types: string[];
}

const CANONICAL_SPECIALISTS: SpecialistAgentMeta[] = [
  {
    id: 'signal_scout',
    short_name: '情报猎手',
    name: '情报与趋势猎手 Agent',
    role: 'Chief Intelligence & Trend Scout',
    category: 'signal_ingestion',
    description: '监控 AIHOT 情报源、多平台热榜、RSSHub 订阅池与纯净网页抽取，锁定选题切口。',
    bound_tools: [
      'rank_aihot_signals',
      'query_hot_trends',
      'crawl_platform_trends',
      'extract_clean_webpage',
    ],
    giant_labels: ['RSSHub / WeWe-RSS', 'MediaCrawler', 'Crawl4AI / Jina'],
    deliverable_types: ['高分情报清单', '全网热点样本', '去噪网页正文'],
  },
  {
    id: 'footage_harvester',
    short_name: '素材捕手',
    name: '素材与空镜捕手 Agent',
    role: 'Video & B-Roll Harvester',
    category: 'media_harvesting',
    description: '调度 yt-dlp 提取器、无水印流解析、ComfyUI 视觉流与免版权 B-Roll 智能分镜切分。',
    bound_tools: [
      'probe_video_url',
      'harvest_video_ytdlp',
      'search_broll_footage',
      'slice_video_shots',
    ],
    giant_labels: ['yt-dlp', 'Douyin Download API', 'ComfyUI'],
    deliverable_types: ['无水印 H.264 视频', '免版权 B-Roll', '智能分镜切片'],
  },
  {
    id: 'viral_strategist',
    short_name: '反同质化总编',
    name: '爆款拆解与反同质化总编 Agent',
    role: 'STORM Researcher & Strategist',
    category: 'research_replication',
    description: '驱动 Stanford STORM 三视角交叉质询，拆解对标爆款钩子与骨架，执行原创度审计。',
    bound_tools: [
      'create_trinity_benchmark_campaign',
      'run_storm_topic_research',
      'disassemble_viral_article',
      'audit_content_originality',
    ],
    giant_labels: ['Stanford STORM', 'GPT-Researcher', 'Ollama / vLLM'],
    deliverable_types: ['对标立项单', 'STORM 证据池', '原创度审计报告'],
  },
  {
    id: 'editorial_director',
    short_name: '图文主编',
    name: '深度图文与数据图表主编 Agent',
    role: 'Editorial & Data Chart Director',
    category: 'editorial_visuals',
    description: '融合去 AI 味专栏写作与微信内联 CSS 排版，产出公众号深度长文、对比图表与小红书 3:4 套卡。',
    bound_tools: [
      'craft_wechat_masterpiece',
      'write_deep_article',
      'render_wechat_inline_html',
      'render_comparison_bar_chart',
      'slice_xhs_social_cards',
    ],
    giant_labels: ['doocs/md', 'khazix-writer', 'Pillow CJK Charts'],
    deliverable_types: ['公众号内联图文', '量化数据图表', '小红书 3:4 套卡'],
  },
  {
    id: 'av_nle_producer',
    short_name: '播客剪映制片人',
    name: '音视频·双人播客·剪映制片人 Agent',
    role: 'OmniCut NLE, Podcast & JianYing Producer',
    category: 'av_nle_production',
    description: '合成抖音 9:16 短视频、B站 16:9 分章节长视频、阿泽×知夏双人播客与剪映专业版多轨草稿。',
    bound_tools: [
      'import_to_omnicut_nle',
      'craft_douyin_short_video',
      'craft_bilibili_long_video',
      'produce_dual_host_podcast',
      'export_jianying_pro_draft',
    ],
    giant_labels: ['MoneyPrinterTurbo', 'CosyVoice', 'MuseTalk', 'pyJianYingDraft'],
    deliverable_types: ['OmniCut 时间轴工程', '双人播客音视频', '剪映 .zip 草稿'],
  },
  {
    id: 'growth_publisher',
    short_name: '矩阵运营官',
    name: '矩阵增长与排期运营官 Agent',
    role: 'CTR Title, Compliance & Matrix Scheduler',
    category: 'scheduling_distribution',
    description: '执行四原型 A/B 标题五维 CTR 评分优选、五平台合规校验打包与内容日历排期协同。',
    bound_tools: [
      'generate_ab_ctr_titles',
      'validate_five_platform_compliance',
      'package_omnimedia_publish_bundle',
      'schedule_content_calendar',
    ],
    giant_labels: ['Postiz', 'social-auto-upload', 'Dify', 'n8n', 'MCP'],
    deliverable_types: ['A/B 冠军标题', '五端合规发布包', '日历排期卡片'],
  },
];

const SHORT_NAME_OVERRIDES: Record<string, string> = {
  signal_scout: '情报猎手',
  footage_harvester: '素材捕手',
  viral_strategist: '反同质化总编',
  editorial_director: '图文主编',
  av_nle_producer: '播客剪映制片人',
  growth_publisher: '矩阵运营官',
};

const SPECIALIST_ICONS: Record<string, LucideIcon> = {
  signal_scout: Radar,
  footage_harvester: Video,
  viral_strategist: BookOpen,
  editorial_director: FileText,
  av_nle_producer: Clapperboard,
  growth_publisher: Share2,
};

const SPECIALIST_ACCENT_META: Record<string, { dot: string; tag: string }> = {
  omni_super_agent: { dot: '#6366F1', tag: 'COORDINATOR' },
  signal_scout: { dot: '#0EA5E9', tag: 'SIGNAL' },
  footage_harvester: { dot: '#8B5CF6', tag: 'HARVEST' },
  viral_strategist: { dot: '#F59E0B', tag: 'RESEARCH' },
  editorial_director: { dot: '#10B981', tag: 'EDITORIAL' },
  av_nle_producer: { dot: '#F43F5E', tag: 'AV · NLE' },
  growth_publisher: { dot: '#14B8A6', tag: 'MATRIX' },
};

type NodeRunState = 'idle' | 'running' | 'completed';

type SuperFlowNodeData = {
  agentId: string;
  title: string;
  subtitle: string;
  engineBadge?: string;
  toolCount: number;
  connectorLabels: string[];
  state: NodeRunState;
  durationMs?: number;
  deliverableCount?: number;
  selected?: boolean;
  [key: string]: unknown;
};

type SuperFlowNode = Node<SuperFlowNodeData, 'supervisor' | 'specialist'>;

function SupervisorFlowNode({ data }: NodeProps<SuperFlowNode>) {
  const isRunning = data.state === 'running';
  const isCompleted = data.state === 'completed';

  const boxShadow = isRunning
    ? '0 8px 24px -4px rgba(99, 102, 241, 0.22), 0 0 0 1.5px #6366F1'
    : isCompleted
      ? '0 8px 22px -4px rgba(16, 185, 129, 0.18), 0 0 0 1.5px #10B981'
      : data.selected
        ? '0 8px 24px -4px rgba(15, 23, 42, 0.13), 0 0 0 1.5px #09090B'
        : '0 4px 14px -2px rgba(15, 23, 42, 0.07), 0 0 0 1px rgba(15, 23, 42, 0.08)';

  return (
    <div
      style={{
        width: 220,
        background: '#FFFFFF',
        borderRadius: 12,
        padding: '11px 13px',
        boxShadow,
        transition: 'box-shadow 140ms ease',
      }}
    >
      {/* Top Indigo Accent Indicator Row */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 8,
        }}
      >
        <span
          className="studio-mono"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            fontSize: 10,
            fontWeight: 600,
            letterSpacing: '0.04em',
            color: '#6366F1',
          }}
        >
          <span
            style={{
              width: 6.5,
              height: 6.5,
              borderRadius: '50%',
              background: isCompleted ? '#10B981' : '#6366F1',
              boxShadow: isRunning ? '0 0 0 3px rgba(99, 102, 241, 0.22)' : 'none',
            }}
          />
          COORDINATOR
        </span>
        <span
          className="studio-mono"
          style={{
            fontSize: 10,
            fontWeight: 600,
            padding: '1.5px 6px',
            borderRadius: 999,
            background: isCompleted ? '#ECFDF5' : isRunning ? '#EEF2FF' : '#F4F4F5',
            color: isCompleted ? '#047857' : isRunning ? '#4F46E5' : '#3F3F46',
            whiteSpace: 'nowrap',
          }}
        >
          {isRunning ? '调度中' : isCompleted ? '已签发' : data.engineBadge || 'Ready'}
        </span>
      </div>

      {/* Main Identity */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
        <div
          style={{
            width: 30,
            height: 30,
            borderRadius: 8,
            background: '#09090B',
            color: '#FFFFFF',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <Network size={14.5} strokeWidth={1.85} />
        </div>
        <div style={{ minWidth: 0 }}>
          <div
            style={{
              fontSize: 13,
              fontWeight: 650,
              color: '#09090B',
              lineHeight: 1.25,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {data.title}
          </div>
          <div
            style={{
              fontSize: 10.5,
              color: '#71717A',
              marginTop: 2,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {data.subtitle}
          </div>
        </div>
      </div>

      {/* Bottom Tool Count Pill Strip */}
      <div
        className="studio-mono"
        style={{
          marginTop: 10,
          paddingTop: 7,
          borderTop: '1px solid #F1F5F9',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: 10.5,
          color: '#64748B',
        }}
      >
        <span>1+6 DAG</span>
        <span
          style={{
            padding: '1.5px 6px',
            borderRadius: 6,
            background: '#F8FAFC',
            border: '1px solid rgba(15, 23, 42, 0.06)',
            color: '#09090B',
            fontWeight: 550,
          }}
        >
          {data.toolCount} Tools
        </span>
      </div>

      <Handle
        type="source"
        position={Position.Right}
        style={{
          width: 8,
          height: 8,
          background: '#6366F1',
          border: '2px solid #FFFFFF',
        }}
      />
    </div>
  );
}

function SpecialistFlowNode({ data }: NodeProps<SuperFlowNode>) {
  const IconComp = SPECIALIST_ICONS[data.agentId] || Cpu;
  const accent = SPECIALIST_ACCENT_META[data.agentId] || { dot: '#10B981', tag: 'AGENT' };
  const isRunning = data.state === 'running';
  const isCompleted = data.state === 'completed';

  const boxShadow = isRunning
    ? '0 8px 22px -4px rgba(99, 102, 241, 0.2), 0 0 0 1.5px #6366F1'
    : isCompleted
      ? '0 6px 18px -4px rgba(16, 185, 129, 0.16), 0 0 0 1.5px #10B981'
      : data.selected
        ? '0 8px 22px -4px rgba(15, 23, 42, 0.12), 0 0 0 1.5px #09090B'
        : '0 4px 14px -2px rgba(15, 23, 42, 0.07), 0 0 0 1px rgba(15, 23, 42, 0.08)';

  return (
    <div
      style={{
        width: 220,
        background: '#FFFFFF',
        borderRadius: 12,
        padding: '10px 12px',
        boxShadow,
        transition: 'box-shadow 140ms ease',
      }}
    >
      <Handle
        type="target"
        position={Position.Left}
        style={{
          width: 7,
          height: 7,
          background: isCompleted ? '#10B981' : accent.dot,
          border: '2px solid #FFFFFF',
        }}
      />

      {/* Top Subtle Role Micro-Dot + Tool Count Pill */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 7,
          gap: 6,
        }}
      >
        <span
          className="studio-mono"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            fontSize: 9.5,
            fontWeight: 600,
            letterSpacing: '0.04em',
            color: '#64748B',
          }}
        >
          <span
            style={{
              width: 6,
              height: 6,
              borderRadius: '50%',
              background: isCompleted ? '#10B981' : accent.dot,
              flexShrink: 0,
            }}
          />
          {accent.tag}
        </span>

        <span
          className="studio-mono"
          style={{
            fontSize: 10,
            fontWeight: 550,
            padding: '1px 6px',
            borderRadius: 999,
            background: '#F8FAFC',
            border: '1px solid rgba(15, 23, 42, 0.06)',
            color: '#3F3F46',
            whiteSpace: 'nowrap',
          }}
        >
          {data.toolCount} tools
        </span>
      </div>

      {/* Role Icon & Crisp Title */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
        <div
          style={{
            width: 28,
            height: 28,
            borderRadius: 8,
            background: '#F4F4F5',
            color: '#09090B',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <IconComp size={14} strokeWidth={1.8} />
        </div>
        <div style={{ minWidth: 0 }}>
          <div
            style={{
              fontSize: 12.5,
              fontWeight: 650,
              color: '#09090B',
              lineHeight: 1.2,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {data.title}
          </div>
          <div
            style={{
              fontSize: 10.5,
              color: '#71717A',
              marginTop: 2,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {(data.connectorLabels || []).slice(0, 2).join(' · ') || data.subtitle}
          </div>
        </div>
      </div>

      {(isRunning || isCompleted) && (
        <div
          className="studio-mono"
          style={{
            marginTop: 8,
            paddingTop: 6,
            borderTop: '1px solid #F1F5F9',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: 10,
            color: isCompleted ? '#047857' : '#4F46E5',
          }}
        >
          <span>{isRunning ? '协同执行中...' : '已完成交付'}</span>
          {isCompleted && (
            <span>
              {typeof data.durationMs === 'number' ? `${Math.round(data.durationMs)}ms` : ''}
              {data.deliverableCount ? ` · ${data.deliverableCount}项` : ''}
            </span>
          )}
        </div>
      )}

      <Handle
        type="source"
        position={Position.Right}
        style={{
          width: 7,
          height: 7,
          background: '#94A3B8',
          border: '2px solid #FFFFFF',
        }}
      />
    </div>
  );
}

const SUPER_NODE_TYPES: NodeTypes = {
  supervisor: SupervisorFlowNode,
  specialist: SpecialistFlowNode,
};

const TOOL_CATEGORY_LABELS: Record<string, string> = {
  all: '全部工具',
  signal_ingestion: '情报热点',
  media_harvesting: '素材空镜',
  research_replication: '调研拆解',
  editorial_visuals: '图文图表',
  av_nle_production: '音视频剪辑',
  scheduling_distribution: '排期分发',
};

const DEFAULT_MISSION_PRESETS = [
  '围绕「AI一人自媒体工作流」调动总控Agent完成情报取证、深度专栏、对比柱状图、三比例封面、A/B标题优选与五端日历排期',
  '围绕「开源大模型推理成本下降」执行图文矩阵战役：STORM深研、公众号内联HTML排版、小红书3:4套卡与五端合规发布包',
  '围绕「独立创作者多智能体内容流水线」出产阿泽×知夏双人播客、视频封面、剪映专业版草稿与矩阵排期',
  '检索科技算力B-Roll视觉空镜，围绕「本地AI工作站实战」完成数据对比图、五端定制文案与日历锁档',
];

const DEFAULT_CHAT_PROMPTS = [
  '围绕AI一人自媒体工作流生成一组A/B标题、一张对比柱状图并排入内容日历',
  '围绕国产开源大模型最新应用做深度调研，撰写一篇公众号深度长文并渲染内联排版',
  '围绕创作者如何用Agent提效制作一套小红书3:4图文套卡、SOP流程图与金句海报',
  '围绕AI播客与内容工程趋势生成一期阿泽×知夏双人播客并导出剪映专业版草稿',
];

/* ---------------- Deliverable Pill / Card Renderer ---------------- */

function DeliverableActions({
  deliverables,
  onNavigate,
}: {
  deliverables: Array<Record<string, any>>;
  onNavigate: (view: StudioKey, deliv: Record<string, any>) => void;
}) {
  if (!deliverables.length) return null;
  return (
    <Flex gap="2" wrap="wrap">
      {deliverables.map((d, idx) => {
        const targetView = resolveStudioView(d.view);
        const label = cleanText(d.label || d.kind || `交付物 #${idx + 1}`);
        const mediaHref = d.url ? safeUrl(d.url) : '';
        return (
          <div
            key={`${d.kind || 'deliv'}-${idx}`}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              padding: '5px 10px',
              borderRadius: 8,
              border: '1px solid rgba(15, 23, 42, 0.08)',
              background: '#F8FAFC',
              fontSize: 12,
            }}
          >
            <CheckCircle2 size={13} color="#10B981" />
            <span style={{ color: '#09090B', fontWeight: 550 }}>{label}</span>
            {mediaHref && mediaHref !== '#' && (
              <a
                href={mediaHref}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                  color: '#52525B',
                  textDecoration: 'none',
                  fontSize: 11.5,
                  whiteSpace: 'nowrap',
                }}
              >
                <span>打开文件</span>
                <ExternalLink size={11} />
              </a>
            )}
            {targetView && (
              <button
                type="button"
                onClick={() => onNavigate(targetView, d)}
                style={{
                  appearance: 'none',
                  border: '1px solid rgba(15, 23, 42, 0.1)',
                  background: '#FFFFFF',
                  borderRadius: 6,
                  padding: '2px 7px',
                  fontSize: 11,
                  fontWeight: 500,
                  color: '#09090B',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                  whiteSpace: 'nowrap',
                }}
              >
                <span>{STUDIO_LABELS[targetView]}</span>
                <ArrowUpRight size={11} />
              </button>
            )}
          </div>
        );
      })}
    </Flex>
  );
}

/* ---------------- Main AgentStudioPage Component ---------------- */

export function AgentStudioPage() {
  const activeTopic = useStudioStore((s) => s.activeTopic);
  const viewPayload = useStudioStore((s) => s.viewPayload);
  const syncVersion = useStudioStore((s) => s.syncVersion);
  const navigateTo = useStudioStore((s) => s.navigateTo);
  const setActiveArticleId = useStudioStore((s) => s.setActiveArticleId);
  const setActiveVideoId = useStudioStore((s) => s.setActiveVideoId);
  const setActiveDossier = useStudioStore((s) => s.setActiveDossier);
  const bumpSyncVersion = useStudioStore((s) => s.bumpSyncVersion);
  const queueCopilotPrompt = useStudioStore((s) => s.queueCopilotPrompt);
  const setCopilotOpen = useStudioStore((s) => s.setCopilotOpen);
  const refreshOverview = useStudioStore((s) => s.refreshOverview);

  const [tab, setTab] = useState<string>(
    typeof viewPayload?.tab === 'string' ? viewPayload.tab : 'super',
  );

  // Architecture summary & shared catalogs
  const [summary, setSummary] = useState<Record<string, any> | null>(null);
  const [rosterPayload, setRosterPayload] = useState<Record<string, any> | null>(null);
  const [allTools, setAllTools] = useState<Array<Record<string, any>>>([]);
  const [skills, setSkills] = useState<Array<Record<string, any>>>([]);
  const [parityPayload, setParityPayload] = useState<Record<string, any> | null>(null);
  const [parityGroupFilter, setParityGroupFilter] = useState<string>('all');
  const [paritySearch, setParitySearch] = useState<string>('');

  // Tab 1: Super Agent 1+6 Topology & Mission Execution
  const [missionPrompt, setMissionPrompt] = useState<string>(
    activeTopic
      ? `围绕「${cleanText(activeTopic)}」调动总控Agent完成情报取证、深度专栏、对比柱状图、A/B标题优选与五端日历排期`
      : DEFAULT_MISSION_PRESETS[0],
  );
  const [missionProfile, setMissionProfile] = useState<string>('full_omnimedia');
  const [preferExternal, setPreferExternal] = useState<boolean>(true);
  const [missionBusy, setMissionBusy] = useState<boolean>(false);
  const [missionResult, setMissionResult] = useState<Record<string, any> | null>(null);
  const [selectedAgentId, setSelectedAgentId] = useState<string>('omni_super_agent');
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(true);

  // Tab 2: ReAct Chat & Session Sidebar
  const [sessions, setSessions] = useState<Array<Record<string, any>>>([]);
  const [activeSessionId, setActiveSessionId] = useState<string>('');
  const [chatMessages, setChatMessages] = useState<Array<Record<string, any>>>([]);
  const [chatInput, setChatInput] = useState<string>('');
  const [chatSkill, setChatSkill] = useState<string>('none');
  const [chatMaxSteps, setChatMaxSteps] = useState<string>('5');
  const [chatBusy, setChatBusy] = useState<boolean>(false);
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>({});

  // Tab 3: Atomic Tool Registry (67 Tools), Direct Invoke Modal & MCP Manifest Modal
  const [toolCategory, setToolCategory] = useState<string>('all');
  const [toolSearch, setToolSearch] = useState<string>('');
  const [invokeDialogOpen, setInvokeDialogOpen] = useState<boolean>(false);
  const [activeTool, setActiveTool] = useState<Record<string, any> | null>(null);
  const [toolArgsJson, setToolArgsJson] = useState<string>('{}');
  const [toolInvokeBusy, setToolInvokeBusy] = useState<boolean>(false);
  const [toolInvokeResult, setToolInvokeResult] = useState<Record<string, any> | null>(null);

  const [manifestOpen, setManifestOpen] = useState<boolean>(false);
  const [manifestFormat, setManifestFormat] = useState<string>('mcp');
  const [manifestData, setManifestData] = useState<Record<string, any> | null>(null);
  const [manifestBusy, setManifestBusy] = useState<boolean>(false);

  // Tab 4: SKILL.md Library, Custom Skill Creator & Dual-Mode Runner
  const [skillSourceFilter, setSkillSourceFilter] = useState<string>('all');
  const [createSkillOpen, setCreateSkillOpen] = useState<boolean>(false);
  const [newSkillName, setNewSkillName] = useState<string>('');
  const [newSkillDisplay, setNewSkillDisplay] = useState<string>('');
  const [newSkillCategory, setNewSkillCategory] = useState<string>('editorial_visuals');
  const [newSkillDesc, setNewSkillDesc] = useState<string>('');
  const [newSkillTools, setNewSkillTools] = useState<string>(
    'run_storm_topic_research, write_deep_article, render_comparison_bar_chart, generate_ab_ctr_titles',
  );
  const [newSkillMd, setNewSkillMd] = useState<string>(
    '---\nname: deep_tech_brief\ndisplay_name: 深度技术拆解与图表工作流\ncategory: editorial_visuals\n---\n\n# 深度技术拆解 SOP\n1. 执行 STORM 多视角证据采集\n2. 撰写结构化公众号深度主稿\n3. 渲染量化对比图表与优选 A/B 标题',
  );
  const [saveSkillBusy, setSaveSkillBusy] = useState<boolean>(false);

  const [inspectSkillOpen, setInspectSkillOpen] = useState<boolean>(false);
  const [inspectedSkill, setInspectedSkill] = useState<Record<string, any> | null>(null);

  const [runSkillOpen, setRunSkillOpen] = useState<boolean>(false);
  const [runningSkillTarget, setRunningSkillTarget] = useState<Record<string, any> | null>(null);
  const [skillRunTopic, setSkillRunTopic] = useState<string>(
    activeTopic || 'AI 一人自媒体高信噪比内容流水线',
  );
  const [skillRunPlatform, setSkillRunPlatform] = useState<string>('wechat_mp');
  const [skillRunMode, setSkillRunMode] = useState<'traditional' | 'agent'>('traditional');
  const [skillRunBusy, setSkillRunBusy] = useState<boolean>(false);
  const [skillRunResult, setSkillRunResult] = useState<Record<string, any> | null>(null);

  useEffect(() => {
    if (typeof viewPayload?.tab === 'string' && viewPayload.tab) {
      setTab(viewPayload.tab);
    }
    if (typeof viewPayload?.topic === 'string' && viewPayload.topic.trim()) {
      const cleaned = cleanText(viewPayload.topic);
      setMissionPrompt(
        `围绕「${cleaned}」调动总控Agent完成情报取证、深度专栏、对比柱状图、A/B标题优选与五端日历排期`,
      );
      setSkillRunTopic(cleaned);
    }
  }, [viewPayload]);

  const loadWorkspaceData = useCallback(async () => {
    const [sumRes, rosRes, toolsRes, skillsRes, sessRes, parityRes] = await Promise.all([
      api.agent.summary().catch(() => null),
      api.agent.superRoster().catch(() => null),
      api.agent.tools({ include_schema: true }).catch(() => null),
      api.agent.skills({ include_instructions: false }).catch(() => null),
      api.agent.sessions(30).catch(() => null),
      api.agent.parityMatrix().catch(() => null),
    ]);
    if (sumRes && typeof sumRes === 'object') setSummary(sumRes);
    if (rosRes && typeof rosRes === 'object') setRosterPayload(rosRes);
    if (parityRes && typeof parityRes === 'object') setParityPayload(parityRes);
    setAllTools(asList<Record<string, any>>(toolsRes));
    setSkills(asList<Record<string, any>>(skillsRes));
    const loadedSessions = asList<Record<string, any>>(sessRes);
    setSessions(loadedSessions);
    return loadedSessions;
  }, []);

  const loadSessionDetail = useCallback(async (sid: string) => {
    if (!sid) return;
    setActiveSessionId(sid);
    try {
      const res = await api.agent.getSession(sid);
      const sess = res?.session || res;
      const rawMsgs = Array.isArray(sess?.messages) ? sess.messages : [];
      const hydrated = rawMsgs.map((m: Record<string, any>) => ({
        ...m,
        tool_traces:
          Array.isArray(m.tool_traces) && m.tool_traces.length > 0
            ? m.tool_traces
            : normalizeArray<Record<string, any>>(m.tool_traces_json),
        deliverables:
          Array.isArray(m.deliverables) && m.deliverables.length > 0
            ? m.deliverables
            : normalizeArray<Record<string, any>>(m.deliverables_json),
      }));
      setChatMessages(hydrated);
    } catch (err) {
      toast.error(`加载会话失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }, []);

  useEffect(() => {
    void loadWorkspaceData().then((loadedSessions) => {
      if (loadedSessions.length > 0 && !activeSessionId) {
        const firstId = String(loadedSessions[0].session_id || loadedSessions[0].id || '');
        if (firstId) void loadSessionDetail(firstId);
      }
    });
  }, [loadWorkspaceData, loadSessionDetail]);

  useEffect(() => {
    if (syncVersion > 0) void loadWorkspaceData();
  }, [loadWorkspaceData, syncVersion]);

  const handleDeliverableNavigate = useCallback(
    (targetView: StudioKey, deliv: Record<string, any>) => {
      if (deliv.article_id || (deliv.kind === 'article' && deliv.entity_id)) {
        setActiveArticleId(deliv.article_id || deliv.entity_id);
      }
      if (deliv.video_project_id) {
        setActiveVideoId(deliv.video_project_id);
      }
      if (deliv.kind === 'dossier' && deliv.entity_id) {
        setActiveDossier(deliv.entity_id, cleanText(deliv.label || ''));
      }
      navigateTo(targetView, {
        article_id: deliv.article_id || undefined,
        project_id: deliv.nle_project_id || deliv.video_project_id || undefined,
        campaign_id: deliv.campaign_id || undefined,
        dossier_id: deliv.kind === 'dossier' ? deliv.entity_id : undefined,
      });
    },
    [navigateTo, setActiveArticleId, setActiveDossier, setActiveVideoId],
  );

  /* ---------------- Super Agent 1+6 React Flow Nodes & Smooth Bezier Edges ---------------- */

  const specialists = useMemo<SpecialistAgentMeta[]>(() => {
    const remoteList = Array.isArray(rosterPayload?.sub_agents) ? rosterPayload.sub_agents : [];
    if (!remoteList.length) return CANONICAL_SPECIALISTS;
    return remoteList.map((ag: Record<string, any>, idx: number) => {
      const id = String(ag.id || CANONICAL_SPECIALISTS[idx]?.id || `specialist_${idx}`);
      const giantLabels = Array.isArray(ag.giant_labels)
        ? ag.giant_labels.map((g: unknown) =>
            cleanText(g).replace(/\(\d+k\+?\s*\u2605?\)/gi, '').trim(),
          )
        : CANONICAL_SPECIALISTS[idx]?.giant_labels || [];
      return {
        id,
        short_name: SHORT_NAME_OVERRIDES[id] || cleanText(ag.short_name || ag.name || id),
        name: cleanText(ag.display_name || ag.name || id),
        role: cleanText(ag.role || ''),
        category: String(ag.category || 'core'),
        description: cleanText(ag.description || ''),
        bound_tools: Array.isArray(ag.bound_tools) ? ag.bound_tools.map(String) : [],
        giant_labels: giantLabels,
        deliverable_types: Array.isArray(ag.deliverable_types)
          ? ag.deliverable_types.map((d: unknown) => cleanText(d))
          : [],
      };
    });
  }, [rosterPayload]);

  const missionProfiles = useMemo<Array<{ id: string; name: string; sub_agents: string[] }>>(() => {
    const raw = Array.isArray(rosterPayload?.mission_profiles)
      ? rosterPayload.mission_profiles
      : [];
    if (raw.length > 0) {
      return raw.map((p: Record<string, any>) => ({
        id: String(p.id),
        name: cleanText(p.name || p.id),
        sub_agents: Array.isArray(p.sub_agents) ? p.sub_agents.map(String) : [],
      }));
    }
    return [
      {
        id: 'full_omnimedia',
        name: '全矩阵旗舰战役 (6 大子智能体全员协同)',
        sub_agents: CANONICAL_SPECIALISTS.map((s) => s.id),
      },
      {
        id: 'flagship_trinity',
        name: '一源三端精品战役 (立项 + 公众号 + 抖音 + B站)',
        sub_agents: ['viral_strategist', 'editorial_director', 'av_nle_producer', 'growth_publisher'],
      },
      {
        id: 'editorial_and_charts',
        name: '深度图文 + 数据图表 + 小红书 3:4 套卡战役',
        sub_agents: ['signal_scout', 'viral_strategist', 'editorial_director', 'growth_publisher'],
      },
      {
        id: 'podcast_and_jianying',
        name: '双人播客 + 空镜素材 + 剪映多轨草稿战役',
        sub_agents: ['footage_harvester', 'viral_strategist', 'av_nle_producer', 'growth_publisher'],
      },
      {
        id: 'matrix_growth_pack',
        name: '热点速攻 + A/B 标题预测 + 五端合规排期',
        sub_agents: ['signal_scout', 'editorial_director', 'growth_publisher'],
      },
    ];
  }, [rosterPayload]);

  const activeProfileAgentIds = useMemo(() => {
    const found = missionProfiles.find((p) => p.id === missionProfile);
    return new Set<string>(found?.sub_agents || CANONICAL_SPECIALISTS.map((s) => s.id));
  }, [missionProfile, missionProfiles]);

  const delegationByAgentId = useMemo(() => {
    const map = new Map<string, Record<string, any>>();
    const list = Array.isArray(missionResult?.sub_agent_delegations)
      ? missionResult.sub_agent_delegations
      : [];
    for (const item of list) {
      if (item && item.sub_agent_id) {
        map.set(String(item.sub_agent_id), item);
      }
    }
    return map;
  }, [missionResult]);

  const toolCountLabel = Math.max(
    allTools.length,
    Number(parityPayload?.total_tools || summary?.tools_count || rosterPayload?.total_tools || 67),
  );

  const flowNodes = useMemo<SuperFlowNode[]>(() => {
    const supState: NodeRunState = missionBusy
      ? 'running'
      : missionResult
        ? 'completed'
        : 'idle';
    const engineMode = String(
      rosterPayload?.supervisor?.engine_mode || summary?.active_agent_engine || 'Supervisor',
    );

    const supNode: SuperFlowNode = {
      id: 'omni_super_agent',
      type: 'supervisor',
      position: { x: 24, y: 172 },
      data: {
        agentId: 'omni_super_agent',
        title: 'OmniSuperAgent 总控',
        subtitle: 'Chief Media Supervisor',
        engineBadge: engineMode.includes('live_llm') ? 'Live LLM' : 'Planner',
        toolCount: toolCountLabel,
        connectorLabels: ['16 OSS Giants'],
        state: supState,
        selected: selectedAgentId === 'omni_super_agent',
      },
    };

    const positions: Array<{ x: number; y: number }> = [
      { x: 298, y: 48 },
      { x: 298, y: 178 },
      { x: 298, y: 308 },
      { x: 572, y: 48 },
      { x: 572, y: 178 },
      { x: 572, y: 308 },
    ];

    const subNodes: SuperFlowNode[] = specialists.slice(0, 6).map((sp, idx) => {
      const deleg = delegationByAgentId.get(sp.id);
      let nodeState: NodeRunState = 'idle';
      if (missionBusy && activeProfileAgentIds.has(sp.id)) {
        nodeState = 'running';
      } else if (deleg) {
        nodeState = 'completed';
      }
      const pos =
        positions[idx] || { x: 300 + (idx % 2) * 274, y: 48 + Math.floor(idx / 2) * 130 };
      return {
        id: sp.id,
        type: 'specialist',
        position: pos,
        data: {
          agentId: sp.id,
          title: sp.short_name,
          subtitle: sp.name,
          toolCount: sp.bound_tools.length,
          connectorLabels: sp.giant_labels,
          state: nodeState,
          durationMs: deleg ? Number(deleg.duration_ms || 0) : undefined,
          deliverableCount:
            deleg && Array.isArray(deleg.deliverables) ? deleg.deliverables.length : undefined,
          selected: selectedAgentId === sp.id,
        },
      };
    });

    return [supNode, ...subNodes];
  }, [
    activeProfileAgentIds,
    delegationByAgentId,
    missionBusy,
    missionResult,
    rosterPayload,
    selectedAgentId,
    specialists,
    summary,
    toolCountLabel,
  ]);

  const flowEdges = useMemo<Edge[]>(() => {
    const edges: Edge[] = [];
    // Smooth Animated Bezier Dispatch Edges from OmniSuperAgent to 6 Specialist Sub-Agents
    specialists.slice(0, 6).forEach((sp) => {
      const isCompleted = delegationByAgentId.has(sp.id);
      const isRunning = missionBusy && activeProfileAgentIds.has(sp.id);
      const inActiveProfile = activeProfileAgentIds.has(sp.id);
      const isSelected =
        selectedAgentId === 'omni_super_agent' || selectedAgentId === sp.id;
      const stroke = isCompleted
        ? '#10B981'
        : isRunning
          ? '#6366F1'
          : isSelected
            ? '#6366F1'
            : '#94A3B8';
      edges.push({
        id: `sup-to-${sp.id}`,
        source: 'omni_super_agent',
        target: sp.id,
        type: 'default',
        animated: isRunning || inActiveProfile,
        style: {
          stroke,
          strokeWidth: isCompleted || isRunning || isSelected ? 1.65 : 1.2,
          opacity: inActiveProfile ? 0.95 : 0.45,
        },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: stroke,
          width: 13,
          height: 13,
        },
      });
    });

    // Smooth Bezier Handoff Edges between Stage 1-3 and Stage 4-6
    const pipelinePairs: Array<[string, string]> = [
      ['signal_scout', 'editorial_director'],
      ['footage_harvester', 'av_nle_producer'],
      ['viral_strategist', 'growth_publisher'],
    ];
    for (const [src, tgt] of pipelinePairs) {
      const bothDone = delegationByAgentId.has(src) && delegationByAgentId.has(tgt);
      const bothActive = activeProfileAgentIds.has(src) && activeProfileAgentIds.has(tgt);
      edges.push({
        id: `pipe-${src}-${tgt}`,
        source: src,
        target: tgt,
        type: 'default',
        animated: missionBusy && bothActive,
        style: {
          stroke: bothDone ? '#10B981' : '#CBD5E1',
          strokeWidth: 1.15,
          strokeDasharray: bothDone ? undefined : '4 4',
        },
      });
    }
    return edges;
  }, [activeProfileAgentIds, delegationByAgentId, missionBusy, selectedAgentId, specialists]);

  const selectedInspectorMeta = useMemo(() => {
    if (selectedAgentId === 'omni_super_agent') {
      return {
        id: 'omni_super_agent',
        dot: '#6366F1',
        shortTitle: 'OmniSuperAgent 总控',
        title: 'OmniSuperAgent 总控总编',
        role: 'Chief Media Officer & Multi-Agent Supervisor',
        description: cleanText(
          rosterPayload?.supervisor?.description ||
            '统一调度 6 大专职子智能体、67 项原子生产工具与 16 个旗舰开源引擎接入点，完成跨模态拆解、路由执行与终审签发。',
        ),
        tools: specialists.flatMap((s) => s.bound_tools).slice(0, 14),
        connectors: ['Dify', 'n8n', 'MCP', 'Stanford STORM', 'ComfyUI', 'pyJianYingDraft', 'Postiz'],
      };
    }
    const found = specialists.find((s) => s.id === selectedAgentId) || specialists[0];
    const accent = SPECIALIST_ACCENT_META[found.id] || { dot: '#10B981', tag: 'AGENT' };
    return {
      id: found.id,
      dot: accent.dot,
      shortTitle: found.short_name,
      title: `${found.short_name} · ${found.name}`,
      role: found.role,
      description: found.description,
      tools: found.bound_tools,
      connectors: found.giant_labels,
    };
  }, [rosterPayload, selectedAgentId, specialists]);

  /* ---------------- Handlers: Super Mission, ReAct Chat, Tool Invoke, Skill CRUD/Run ---------------- */

  const handleRunSuperMission = async () => {
    const cleanPrompt = missionPrompt.trim();
    if (!cleanPrompt) {
      toast.error('请填写总控战役指令');
      return;
    }
    setMissionBusy(true);
    try {
      const res = await api.agent.superMission({
        prompt: cleanPrompt,
        deliverables_profile: missionProfile,
        prefer_external_connectors: preferExternal,
      });
      setMissionResult(res);
      toast.success(
        `总控战役已完成：协同 ${(res?.sub_agent_delegations || []).length} 个子智能体，产出 ${(res?.deliverables || []).length} 项资产`,
      );
      bumpSyncVersion();
      await Promise.all([loadWorkspaceData(), refreshOverview()]);
    } catch (err) {
      toast.error(`总控战役执行失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setMissionBusy(false);
    }
  };

  const handleCreateSession = async () => {
    try {
      const created = await api.agent.createSession({
        title: activeTopic ? `创作会话：${cleanText(activeTopic).slice(0, 20)}` : '新 ReAct 创作会话',
        mode: 'agent',
        skill_name: chatSkill === 'none' ? '' : chatSkill,
      });
      const sid = String(created?.session_id || created?.id || '');
      const updatedList = await loadWorkspaceData();
      if (sid) {
        setActiveSessionId(sid);
        setChatMessages([]);
      } else if (updatedList.length > 0) {
        void loadSessionDetail(String(updatedList[0].session_id || updatedList[0].id));
      }
      toast.success('已创建新会话');
    } catch (err) {
      toast.error(`创建会话失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleSendChat = async (overridePrompt?: string) => {
    const text = (overridePrompt ?? chatInput).trim();
    if (!text) return;
    setChatBusy(true);
    if (!overridePrompt) setChatInput('');

    const optimisticUserMsg = {
      id: `local-user-${Date.now()}`,
      role: 'user',
      content: text,
      created_at: new Date().toISOString(),
    };
    setChatMessages((prev) => [...prev, optimisticUserMsg]);

    try {
      const res = await api.agent.chat({
        prompt: text,
        session_id: activeSessionId || undefined,
        skill_name: chatSkill === 'none' ? undefined : chatSkill,
        max_steps: Number(chatMaxSteps) || 5,
        ui_context: buildLiveUiContext() as unknown as Record<string, unknown>,
      });
      const sid = String(res?.session_id || activeSessionId || '');
      if (sid) {
        await loadSessionDetail(sid);
      } else {
        setChatMessages((prev) => [
          ...prev,
          {
            id: `local-assistant-${Date.now()}`,
            role: 'assistant',
            content: String(res?.reply_markdown || ''),
            tool_traces: Array.isArray(res?.tool_traces) ? res.tool_traces : [],
            deliverables: Array.isArray(res?.deliverables) ? res.deliverables : [],
          },
        ]);
      }
      bumpSyncVersion();
      await Promise.all([loadWorkspaceData(), refreshOverview()]);
    } catch (err) {
      toast.error(`ReAct 执行失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setChatBusy(false);
    }
  };

  const openToolInvokeModal = (tool: Record<string, any>) => {
    setActiveTool(tool);
    const defaults =
      tool.default_arguments && typeof tool.default_arguments === 'object'
        ? tool.default_arguments
        : {};
    setToolArgsJson(JSON.stringify(defaults, null, 2));
    setToolInvokeResult(null);
    setInvokeDialogOpen(true);
  };

  const handleInvokeToolDirect = async () => {
    if (!activeTool) return;
    let parsedArgs: Record<string, unknown> = {};
    if (toolArgsJson.trim()) {
      try {
        const loaded = JSON.parse(toolArgsJson);
        if (loaded && typeof loaded === 'object' && !Array.isArray(loaded)) {
          parsedArgs = loaded as Record<string, unknown>;
        } else {
          toast.error('参数必须是 JSON 对象');
          return;
        }
      } catch (err) {
        toast.error(`JSON 格式错误：${err instanceof Error ? err.message : String(err)}`);
        return;
      }
    }
    setToolInvokeBusy(true);
    try {
      const res = await api.agent.invokeTool(String(activeTool.name), {
        arguments: parsedArgs,
        mode: 'traditional',
      });
      setToolInvokeResult(res);
      if (res?.ok === false) {
        toast.error(`工具返回错误：${cleanText(res.error || '执行异常')}`);
      } else {
        toast.success(`直调完成 (${res?.duration_ms ?? 0} ms)`);
        bumpSyncVersion();
      }
      void refreshOverview();
    } catch (err) {
      toast.error(`调用失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setToolInvokeBusy(false);
    }
  };

  const handleOpenMcpManifest = async () => {
    setManifestOpen(true);
    if (manifestData) return;
    setManifestBusy(true);
    try {
      const res = await api.agent.mcpManifest();
      setManifestData(res);
    } catch (err) {
      toast.error(`获取 Manifest 失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setManifestBusy(false);
    }
  };

  const handleSaveCustomSkill = async () => {
    if (!newSkillName.trim() && !newSkillMd.trim()) {
      toast.error('请填写技能标识 name 或完整 SKILL.md 内容');
      return;
    }
    setSaveSkillBusy(true);
    try {
      const boundTools = newSkillTools
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      await api.agent.saveSkill({
        name: newSkillName.trim() || 'custom_creator_skill',
        display_name: newSkillDisplay.trim(),
        category: newSkillCategory,
        description: newSkillDesc.trim(),
        bound_tools: boundTools,
        skill_md: newSkillMd.trim(),
      });
      toast.success('已保存自定义 SKILL.md 技能');
      setCreateSkillOpen(false);
      setNewSkillName('');
      setNewSkillDisplay('');
      setNewSkillDesc('');
      await loadWorkspaceData();
    } catch (err) {
      toast.error(`保存技能失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSaveSkillBusy(false);
    }
  };

  const handleInspectSkill = async (skill: Record<string, any>) => {
    setInspectSkillOpen(true);
    setInspectedSkill(skill);
    try {
      const full = await api.agent.getSkill(String(skill.name));
      setInspectedSkill(full?.skill || full);
    } catch {
      // keep card metadata if detail fetch fails
    }
  };

  const openRunSkillModal = (skill: Record<string, any>, initialMode: 'traditional' | 'agent') => {
    setRunningSkillTarget(skill);
    setSkillRunMode(initialMode);
    setSkillRunResult(null);
    setRunSkillOpen(true);
  };

  const handleExecuteSkill = async () => {
    if (!runningSkillTarget) return;
    setSkillRunBusy(true);
    try {
      const res = await api.agent.executeSkill(String(runningSkillTarget.name), {
        inputs: {
          topic: skillRunTopic.trim() || 'AI 一人自媒体工作流',
          platform: skillRunPlatform,
        },
        mode: skillRunMode,
      });
      setSkillRunResult(res);
      toast.success(
        `${skillRunMode === 'agent' ? 'Agent 智能模式' : '传统流水线模式'}执行完成`,
      );
      bumpSyncVersion();
      await Promise.all([loadWorkspaceData(), refreshOverview()]);
    } catch (err) {
      toast.error(`技能执行失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSkillRunBusy(false);
    }
  };

  const handleDeleteSkill = async (skillName: string) => {
    try {
      await api.agent.deleteSkill(skillName);
      toast.success(`已删除自定义技能 ${skillName}`);
      await loadWorkspaceData();
    } catch (err) {
      toast.error(`删除失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  /* ---------------- Filtered Lists ---------------- */

  const filteredTools = useMemo(() => {
    const q = toolSearch.trim().toLowerCase();
    return allTools.filter((t) => {
      if (toolCategory !== 'all' && t.category !== toolCategory) return false;
      if (!q) return true;
      const hay = `${t.name || ''} ${t.display_name || ''} ${t.description || ''} ${t.package_name || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [allTools, toolCategory, toolSearch]);

  const filteredSkills = useMemo(() => {
    return skills.filter((sk) => {
      if (skillSourceFilter === 'all') return true;
      return sk.source_type === skillSourceFilter;
    });
  }, [skillSourceFilter, skills]);

  const missionPresets = useMemo<string[]>(() => {
    const raw = Array.isArray(rosterPayload?.mission_presets)
      ? rosterPayload.mission_presets
      : DEFAULT_MISSION_PRESETS;
    return raw.map((p: unknown) => cleanText(p)).filter(Boolean);
  }, [rosterPayload]);

  const chatQuickPrompts = useMemo<string[]>(() => {
    const raw = Array.isArray(summary?.quick_prompts)
      ? summary.quick_prompts
      : DEFAULT_CHAT_PROMPTS;
    return raw.map((p: unknown) => cleanText(p)).filter(Boolean);
  }, [summary]);

  const parityRows = useMemo(() => normalizeParityRows(parityPayload), [parityPayload]);

  const filteredParityRows = useMemo(() => {
    const q = paritySearch.trim().toLowerCase();
    return parityRows.filter((row) => {
      if (parityGroupFilter !== 'all' && row.group_label !== parityGroupFilter) {
        return false;
      }
      if (!q) return true;
      const hay = [
        row.studio_key,
        row.studio_label,
        row.group_label,
        row.sample_prompt,
        ...row.manual_operations,
        ...row.ai_tools,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [parityGroupFilter, parityRows, paritySearch]);

  const parityTotalStudios = Number(parityPayload?.total_studios || parityRows.length || 15);
  const parityCoveragePct = Number(parityPayload?.coverage_pct ?? 100);

  return (
    <section id="view-agent" className="studio-page" aria-label="Agent 编排">
      {/* Scoped Precision Styles for Sleek Segmented Pill Tabs & Zero-Wrap Grids */}
      <style>{`
        .dify-pill-tabs.rt-TabsList {
          background: #F4F4F5 !important;
          padding: 4px !important;
          border-radius: 10px !important;
          box-shadow: none !important;
          display: inline-flex !important;
          align-items: center !important;
          gap: 2px !important;
          flex-wrap: nowrap !important;
          overflow-x: auto !important;
          max-width: 100% !important;
          height: auto !important;
          scrollbar-width: none !important;
        }
        .dify-pill-tabs.rt-TabsList::-webkit-scrollbar {
          display: none;
        }
        .dify-pill-tabs .rt-TabsTrigger {
          height: 30px !important;
          padding: 0 11px !important;
          border-radius: 7px !important;
          font-size: 12.5px !important;
          font-weight: 500 !important;
          color: #52525B !important;
          white-space: nowrap !important;
          flex-shrink: 0 !important;
          transition: background-color 140ms ease, color 140ms ease, box-shadow 140ms ease !important;
        }
        .dify-pill-tabs .rt-TabsTrigger::before {
          display: none !important;
        }
        .dify-pill-tabs .rt-TabsTrigger:hover {
          color: #09090B !important;
        }
        .dify-pill-tabs .rt-TabsTrigger[data-state='active'] {
          background: #FFFFFF !important;
          color: #09090B !important;
          font-weight: 600 !important;
          box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08), 0 0 0 1px rgba(15, 23, 42, 0.04) !important;
        }
        .dify-pill-tabs .rt-TabsTriggerInner,
        .dify-pill-tabs .rt-TabsTriggerInnerHidden {
          padding: 0 !important;
          background: transparent !important;
        }
        .dify-preset-scroll::-webkit-scrollbar {
          display: none;
        }
        .agent-chat-split {
          display: grid;
          grid-template-columns: 280px minmax(0, 1fr);
          gap: 16px;
          align-items: start;
          min-width: 0;
        }
        @media (max-width: 1120px) {
          .agent-chat-split {
            grid-template-columns: minmax(0, 1fr);
          }
        }
      `}</style>

      <Tabs.Root value={tab} onValueChange={setTab}>
        {/* Clean Compact Studio Header + Sleek Segmented Pill Navigation Bar */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
            paddingBottom: 10,
            borderBottom: '1px solid rgba(15, 23, 42, 0.06)',
            minWidth: 0,
          }}
        >
          {/* Left: Single-Row Crisp Title + Status Micro-Pill */}
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 10,
              flexShrink: 0,
              minWidth: 0,
            }}
          >
            <span
              style={{
                width: 28,
                height: 28,
                borderRadius: 8,
                background: '#09090B',
                color: '#FFFFFF',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Bot size={15} strokeWidth={1.85} />
            </span>
            <h1
              className="studio-title"
              style={{
                margin: 0,
                fontSize: 18,
                fontWeight: 650,
                letterSpacing: '-0.02em',
                color: '#09090B',
                whiteSpace: 'nowrap',
              }}
            >
              智能体与本体中枢
            </h1>
            <span
              className="studio-mono"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                fontSize: 11,
                fontWeight: 500,
                padding: '2.5px 8px',
                borderRadius: 999,
                background: '#F4F4F5',
                color: '#52525B',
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
              {summary?.llm_configured
                ? `Live · ${summary.llm_model || 'LLM'}`
                : 'Planner Online'}
            </span>
            <button
              type="button"
              onClick={() => void loadWorkspaceData()}
              title="刷新智能体与工具注册表"
              style={{
                appearance: 'none',
                border: '1px solid rgba(15, 23, 42, 0.08)',
                background: '#FFFFFF',
                borderRadius: 7,
                width: 26,
                height: 26,
                color: '#52525B',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <RefreshCw size={12} />
            </button>
          </div>

          {/* Right / Below: Single Sleek Segmented Pill Navigation Bar */}
          <Tabs.List size="2" className="dify-pill-tabs">
            <Tabs.Trigger
              value="super"
              aria-label="编排画布 (1+6) · 总控编排 Super Agent 1+6 拓扑"
            >
              编排画布 (1+6)
            </Tabs.Trigger>
            <Tabs.Trigger
              value="ontology"
              aria-label="业务域与实体本体 · 6 域 16 实体"
            >
              业务域与实体本体
            </Tabs.Trigger>
            <Tabs.Trigger
              value="harness"
              aria-label="通用 Agent Harness 底座"
            >
              通用 Agent Harness
            </Tabs.Trigger>
            <Tabs.Trigger
              value="parity"
              aria-label="1:1 能力矩阵 · 1:1 能力覆盖矩阵"
            >
              1:1 能力矩阵
            </Tabs.Trigger>
            <Tabs.Trigger
              value="tools"
              aria-label={`原子工具 (${toolCountLabel}) · 原子工具注册表`}
            >
              原子工具 ({toolCountLabel})
            </Tabs.Trigger>
            <Tabs.Trigger
              value="skills"
              aria-label="技能库 (SKILL) · Skill 技能库 SKILL.md"
            >
              技能库 (SKILL)
            </Tabs.Trigger>
            <Tabs.Trigger
              value="chat"
              aria-label="会话日志 · 对话执行 ReAct Chat"
            >
              会话日志
            </Tabs.Trigger>
          </Tabs.List>
        </div>

        {/* ===================================================================== */}
        {/* TAB 1: Dify Studio 1.0 Expansive Dot-Matrix Canvas (value="super")    */}
        {/* ===================================================================== */}
        <Tabs.Content value="super" style={{ paddingTop: 14 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
            {/* Expansive 500px Dify Studio / Coze Studio Dot-Matrix Canvas */}
            <div
              className="agent-flow-surface"
              style={{
                position: 'relative',
                width: '100%',
                height: 500,
                background: '#F8FAFC',
                borderRadius: 14,
                border: '1px solid rgba(15, 23, 42, 0.07)',
                overflow: 'hidden',
              }}
            >
              {/* Floating Frosted-Glass Top-Left HUD Bar */}
              <div
                style={{
                  position: 'absolute',
                  top: 14,
                  left: 14,
                  zIndex: 10,
                  background: 'rgba(255, 255, 255, 0.9)',
                  backdropFilter: 'blur(12px)',
                  WebkitBackdropFilter: 'blur(12px)',
                  borderRadius: 10,
                  padding: '6px 12px',
                  boxShadow:
                    '0 2px 10px rgba(15, 23, 42, 0.06), 0 0 0 1px rgba(15, 23, 42, 0.06)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                <span
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    background: missionBusy ? '#6366F1' : '#10B981',
                    boxShadow: missionBusy
                      ? '0 0 0 3px rgba(99, 102, 241, 0.2)'
                      : '0 0 0 3px rgba(16, 185, 129, 0.16)',
                    flexShrink: 0,
                  }}
                />
                <span
                  style={{
                    fontSize: 12,
                    fontWeight: 600,
                    color: '#09090B',
                    whiteSpace: 'nowrap',
                  }}
                >
                  OmniSuperAgent · 1 总控 + 6 专职子智能体 · {toolCountLabel} Tools
                </span>
              </div>

              {/* Re-open Inspector Pill when collapsed */}
              {!inspectorOpen && (
                <button
                  type="button"
                  onClick={() => setInspectorOpen(true)}
                  style={{
                    position: 'absolute',
                    top: 14,
                    right: 14,
                    zIndex: 10,
                    appearance: 'none',
                    border: 'none',
                    background: 'rgba(255, 255, 255, 0.92)',
                    backdropFilter: 'blur(12px)',
                    WebkitBackdropFilter: 'blur(12px)',
                    borderRadius: 10,
                    padding: '6px 11px',
                    boxShadow:
                      '0 2px 10px rgba(15, 23, 42, 0.06), 0 0 0 1px rgba(15, 23, 42, 0.07)',
                    fontSize: 12,
                    fontWeight: 550,
                    color: '#09090B',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    whiteSpace: 'nowrap',
                  }}
                >
                  <PanelRightOpen size={13} color="#52525B" />
                  <span>检视: {selectedInspectorMeta.shortTitle}</span>
                </button>
              )}

              {/* Floating Right Slide-In Node Inspector inside Canvas */}
              {inspectorOpen && (
                <div
                  style={{
                    position: 'absolute',
                    top: 14,
                    right: 14,
                    width: 290,
                    maxHeight: 'calc(100% - 28px)',
                    zIndex: 10,
                    background: 'rgba(255, 255, 255, 0.93)',
                    backdropFilter: 'blur(14px)',
                    WebkitBackdropFilter: 'blur(14px)',
                    borderRadius: 12,
                    padding: '13px 14px',
                    boxShadow:
                      '0 10px 28px -6px rgba(15, 23, 42, 0.1), 0 0 0 1px rgba(15, 23, 42, 0.07)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                    overflowY: 'auto',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        fontSize: 11,
                        fontWeight: 600,
                        color: '#52525B',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      <span
                        style={{
                          width: 6.5,
                          height: 6.5,
                          borderRadius: '50%',
                          background: selectedInspectorMeta.dot,
                        }}
                      />
                      节点检视器
                    </span>

                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <span
                        className="studio-mono"
                        style={{ fontSize: 10.5, color: '#71717A', whiteSpace: 'nowrap' }}
                      >
                        {selectedAgentId}
                      </span>
                      <button
                        type="button"
                        onClick={() => setInspectorOpen(false)}
                        title="收起检视器"
                        style={{
                          appearance: 'none',
                          border: 'none',
                          background: '#F4F4F5',
                          borderRadius: 6,
                          width: 22,
                          height: 22,
                          color: '#52525B',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <X size={12} />
                      </button>
                    </div>
                  </div>

                  <div>
                    <div
                      style={{
                        fontSize: 14,
                        fontWeight: 650,
                        color: '#09090B',
                        lineHeight: 1.3,
                        wordBreak: 'keep-all',
                      }}
                    >
                      {selectedInspectorMeta.title}
                    </div>
                    <div
                      className="studio-mono"
                      style={{
                        fontSize: 10.5,
                        color: '#64748B',
                        marginTop: 2,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {selectedInspectorMeta.role}
                    </div>
                  </div>

                  <div
                    style={{
                      fontSize: 12,
                      color: '#52525B',
                      lineHeight: 1.5,
                      wordBreak: 'keep-all',
                    }}
                  >
                    {selectedInspectorMeta.description}
                  </div>

                  {/* OSS Engine Connectors */}
                  <div
                    style={{
                      paddingTop: 9,
                      borderTop: '1px solid rgba(15, 23, 42, 0.06)',
                    }}
                  >
                    <div
                      style={{
                        fontSize: 11,
                        fontWeight: 600,
                        color: '#64748B',
                        marginBottom: 5,
                      }}
                    >
                      联动开源引擎
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                      {selectedInspectorMeta.connectors.map((c) => (
                        <span
                          key={c}
                          style={{
                            fontSize: 10.5,
                            fontWeight: 500,
                            padding: '2px 7px',
                            borderRadius: 6,
                            background: '#F4F4F5',
                            color: '#3F3F46',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {c}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Bound Atomic Tools */}
                  <div>
                    <div
                      style={{
                        fontSize: 11,
                        fontWeight: 600,
                        color: '#64748B',
                        marginBottom: 5,
                      }}
                    >
                      授权原子工具 ({selectedInspectorMeta.tools.length})
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: 4,
                        maxHeight: 148,
                        overflowY: 'auto',
                      }}
                    >
                      {selectedInspectorMeta.tools.map((t) => {
                        const matched = allTools.find((item) => String(item.name) === t);
                        return (
                          <button
                            key={t}
                            type="button"
                            onClick={() => {
                              if (matched) {
                                openToolInvokeModal(matched);
                              } else {
                                queueCopilotPrompt(`请调用工具 ${t} 执行当前选题任务`, true);
                              }
                            }}
                            className="studio-mono"
                            title="点击直调测试该工具"
                            style={{
                              appearance: 'none',
                              border: '1px solid rgba(15, 23, 42, 0.07)',
                              background: '#F8FAFC',
                              borderRadius: 5,
                              padding: '2px 6px',
                              fontSize: 10.5,
                              color: '#09090B',
                              cursor: 'pointer',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {t}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              <ReactFlow
                nodes={flowNodes}
                edges={flowEdges}
                nodeTypes={SUPER_NODE_TYPES}
                onNodeClick={(_, node) => {
                  setSelectedAgentId(node.id);
                  setInspectorOpen(true);
                }}
                fitView
                fitViewOptions={{ padding: 0.15 }}
                proOptions={{ hideAttribution: true }}
              >
                <Background gap={18} size={1.2} color="#CBD5E1" />
                <Controls
                  showInteractive={false}
                  position="bottom-left"
                  style={{
                    margin: 14,
                    borderRadius: 10,
                    overflow: 'hidden',
                    border: '1px solid rgba(15, 23, 42, 0.08)',
                    boxShadow: '0 2px 10px rgba(15, 23, 42, 0.06)',
                  }}
                />
              </ReactFlow>
            </div>

            {/* Floating Frosted-Glass Bottom Command Launcher Bar */}
            <div
              style={{
                background: 'rgba(255, 255, 255, 0.94)',
                backdropFilter: 'blur(12px)',
                WebkitBackdropFilter: 'blur(12px)',
                borderRadius: 14,
                padding: '14px 16px',
                boxShadow:
                  '0 6px 24px -6px rgba(15, 23, 42, 0.07), 0 0 0 1px rgba(15, 23, 42, 0.07)',
                display: 'flex',
                flexDirection: 'column',
                gap: 11,
                minWidth: 0,
              }}
            >
              {/* Top Strip: Profile Selector + Horizontal Preset Pills + Auto-Hybrid Switch */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  flexWrap: 'wrap',
                  minWidth: 0,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    minWidth: 0,
                    flex: 1,
                  }}
                >
                  <Select.Root size="1" value={missionProfile} onValueChange={setMissionProfile}>
                    <Select.Trigger style={{ minWidth: 210, flexShrink: 0 }} />
                    <Select.Content>
                      {missionProfiles.map((mp) => (
                        <Select.Item key={mp.id} value={mp.id}>
                          {mp.name}
                        </Select.Item>
                      ))}
                    </Select.Content>
                  </Select.Root>

                  {/* Single-Row Scrollable Mission Preset Capsules */}
                  <div
                    className="dify-preset-scroll"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      overflowX: 'auto',
                      minWidth: 0,
                      scrollbarWidth: 'none',
                    }}
                  >
                    {missionPresets.map((preset, idx) => {
                      const active = missionPrompt === preset;
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setMissionPrompt(preset)}
                          title={preset}
                          style={{
                            appearance: 'none',
                            border: active
                              ? '1px solid rgba(15, 23, 42, 0.16)'
                              : '1px solid transparent',
                            background: active ? '#E4E4E7' : '#F4F4F5',
                            borderRadius: 999,
                            padding: '3.5px 10px',
                            fontSize: 11.5,
                            fontWeight: active ? 550 : 450,
                            color: '#18181B',
                            cursor: 'pointer',
                            whiteSpace: 'nowrap',
                            flexShrink: 0,
                          }}
                        >
                          {preset.length > 28 ? `${preset.slice(0, 28)}...` : preset}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 11.5,
                    color: '#52525B',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                  }}
                >
                  <Switch
                    size="1"
                    checked={preferExternal}
                    onCheckedChange={setPreferExternal}
                  />
                  <span>Auto-Hybrid 混合路由</span>
                </label>
              </div>

              {/* Main Mission Input + #09090B 启动总控战役 Button */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <input
                  type="text"
                  placeholder="输入跨模态总控创作指令，OmniSuperAgent 将自动委派 6 大专职子智能体协同交付..."
                  value={missionPrompt}
                  onChange={(e) => setMissionPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !missionBusy) void handleRunSuperMission();
                  }}
                  style={{
                    flex: 1,
                    minWidth: 240,
                    height: 38,
                    padding: '0 13px',
                    borderRadius: 10,
                    border: '1px solid rgba(15, 23, 42, 0.08)',
                    background: '#F8FAFC',
                    fontSize: 13,
                    color: '#09090B',
                    outline: 'none',
                  }}
                />
                <button
                  type="button"
                  disabled={missionBusy}
                  onClick={() => void handleRunSuperMission()}
                  style={{
                    appearance: 'none',
                    border: 'none',
                    background: '#09090B',
                    color: '#FFFFFF',
                    borderRadius: 10,
                    height: 38,
                    padding: '0 18px',
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: missionBusy ? 'wait' : 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 7,
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                    opacity: missionBusy ? 0.75 : 1,
                  }}
                >
                  <Play size={13.5} fill="currentColor" />
                  <span>{missionBusy ? '总控协同执行中...' : '启动总控战役'}</span>
                </button>
              </div>
            </div>

            {/* Mission Output: Chief Editor Sign-Off + Clickable Deliverables + Delegation Trace */}
            {missionResult && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {missionResult.chief_editor_review && (
                  <div
                    style={{
                      background: '#FFFFFF',
                      borderRadius: 14,
                      padding: 16,
                      boxShadow:
                        '0 1px 3px rgba(15, 23, 42, 0.04), 0 0 0 1px rgba(15, 23, 42, 0.07)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 8,
                      }}
                    >
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                        <CheckCircle2 size={16} color="#10B981" />
                        <span style={{ fontSize: 14.5, fontWeight: 650, color: '#09090B' }}>
                          总编终审签发单
                        </span>
                        <span
                          className="studio-mono"
                          style={{
                            fontSize: 11,
                            fontWeight: 600,
                            padding: '2px 8px',
                            borderRadius: 999,
                            background: '#ECFDF5',
                            color: '#047857',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          评级 {cleanText(missionResult.chief_editor_review.tier || 'S')} ·{' '}
                          {missionResult.chief_editor_review.overall_score} 分
                        </span>
                      </div>
                      <span className="studio-mono" style={{ fontSize: 11, color: '#71717A' }}>
                        会话 {missionResult.session_id} · 总耗时 {missionResult.duration_ms} ms
                      </span>
                    </div>

                    <div style={{ fontSize: 13.5, fontWeight: 600, color: '#09090B' }}>
                      优选主标题：{cleanText(missionResult.chief_editor_review.winner_title)}
                      {missionResult.chief_editor_review.winner_ctr_score
                        ? ` (CTR 预测 ${missionResult.chief_editor_review.winner_ctr_score} 分)`
                        : ''}
                    </div>
                    <div style={{ fontSize: 12.5, color: '#52525B', lineHeight: 1.55 }}>
                      {cleanText(missionResult.chief_editor_review.verdict)}
                    </div>
                  </div>
                )}

                {Array.isArray(missionResult.deliverables) &&
                  missionResult.deliverables.length > 0 && (
                    <div
                      style={{
                        background: '#FFFFFF',
                        borderRadius: 14,
                        padding: 16,
                        boxShadow:
                          '0 1px 3px rgba(15, 23, 42, 0.04), 0 0 0 1px rgba(15, 23, 42, 0.07)',
                      }}
                    >
                      <div
                        style={{
                          fontSize: 13.5,
                          fontWeight: 650,
                          color: '#09090B',
                          marginBottom: 10,
                        }}
                      >
                        已落库交付资产 ({missionResult.deliverables.length})
                      </div>
                      <DeliverableActions
                        deliverables={missionResult.deliverables}
                        onNavigate={handleDeliverableNavigate}
                      />
                    </div>
                  )}

                {Array.isArray(missionResult.sub_agent_delegations) &&
                  missionResult.sub_agent_delegations.length > 0 && (
                    <div
                      style={{
                        background: '#FFFFFF',
                        borderRadius: 14,
                        padding: 16,
                        boxShadow:
                          '0 1px 3px rgba(15, 23, 42, 0.04), 0 0 0 1px rgba(15, 23, 42, 0.07)',
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          fontSize: 13.5,
                          fontWeight: 650,
                          color: '#09090B',
                          marginBottom: 10,
                        }}
                      >
                        专职子智能体委派轨迹
                      </div>
                      <div style={{ overflowX: 'auto' }}>
                        <table
                          style={{
                            width: '100%',
                            borderCollapse: 'collapse',
                            fontSize: 12,
                            textAlign: 'left',
                          }}
                        >
                          <thead>
                            <tr
                              style={{
                                background: '#F8FAFC',
                                borderBottom: '1px solid rgba(15, 23, 42, 0.06)',
                              }}
                            >
                              <th style={{ padding: '8px 10px', whiteSpace: 'nowrap', color: '#64748B' }}>
                                #
                              </th>
                              <th style={{ padding: '8px 10px', whiteSpace: 'nowrap', color: '#64748B' }}>
                                专职子智能体
                              </th>
                              <th style={{ padding: '8px 10px', whiteSpace: 'nowrap', color: '#64748B' }}>
                                调用原子工具链
                              </th>
                              <th style={{ padding: '8px 10px', whiteSpace: 'nowrap', color: '#64748B' }}>
                                混合接入点路由
                              </th>
                              <th style={{ padding: '8px 10px', whiteSpace: 'nowrap', color: '#64748B' }}>
                                耗时
                              </th>
                              <th style={{ padding: '8px 10px', whiteSpace: 'nowrap', color: '#64748B' }}>
                                状态
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {missionResult.sub_agent_delegations.map(
                              (d: Record<string, any>, idx: number) => (
                                <tr
                                  key={String(d.sub_agent_id || d.order || idx)}
                                  style={{
                                    borderBottom:
                                      idx < missionResult.sub_agent_delegations.length - 1
                                        ? '1px solid rgba(15, 23, 42, 0.045)'
                                        : 'none',
                                  }}
                                >
                                  <td
                                    className="studio-mono"
                                    style={{ padding: '9px 10px', whiteSpace: 'nowrap' }}
                                  >
                                    {d.order}
                                  </td>
                                  <td
                                    style={{
                                      padding: '9px 10px',
                                      fontWeight: 600,
                                      color: '#09090B',
                                      whiteSpace: 'nowrap',
                                    }}
                                  >
                                    {SHORT_NAME_OVERRIDES[String(d.sub_agent_id)] ||
                                      cleanText(d.sub_agent_name)}
                                  </td>
                                  <td
                                    className="studio-mono"
                                    style={{ padding: '9px 10px', color: '#3F3F46', minWidth: 200 }}
                                  >
                                    {(Array.isArray(d.tools_called) ? d.tools_called : []).join(
                                      ' -> ',
                                    )}
                                  </td>
                                  <td style={{ padding: '9px 10px' }}>
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                                      {(Array.isArray(d.connector_routings)
                                        ? d.connector_routings
                                        : []
                                      ).map((r: Record<string, any>, rIdx: number) => (
                                        <span
                                          key={rIdx}
                                          style={{
                                            fontSize: 10.5,
                                            padding: '1.5px 6px',
                                            borderRadius: 999,
                                            background:
                                              r.routed_via === 'remote_endpoint'
                                                ? '#ECFDF5'
                                                : '#F4F4F5',
                                            color:
                                              r.routed_via === 'remote_endpoint'
                                                ? '#047857'
                                                : '#52525B',
                                            whiteSpace: 'nowrap',
                                          }}
                                        >
                                          {cleanText(r.name)} (
                                          {r.routed_via === 'remote_endpoint' ? '远程' : '内置'})
                                        </span>
                                      ))}
                                    </div>
                                  </td>
                                  <td
                                    className="studio-mono"
                                    style={{
                                      padding: '9px 10px',
                                      color: '#64748B',
                                      whiteSpace: 'nowrap',
                                    }}
                                  >
                                    {d.duration_ms} ms
                                  </td>
                                  <td style={{ padding: '9px 10px', whiteSpace: 'nowrap' }}>
                                    <span
                                      style={{
                                        fontSize: 11,
                                        fontWeight: 600,
                                        padding: '2px 7px',
                                        borderRadius: 999,
                                        background: d.ok ? '#ECFDF5' : '#F4F4F5',
                                        color: d.ok ? '#047857' : '#52525B',
                                      }}
                                    >
                                      {d.ok ? '已交付' : '部分完成'}
                                    </span>
                                  </td>
                                </tr>
                              ),
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
              </div>
            )}
          </div>
        </Tabs.Content>

        {/* ===================================================================== */}
        {/* TAB 2: 业务域与实体本体 (value="ontology")                            */}
        {/* ===================================================================== */}
        <Tabs.Content value="ontology" style={{ paddingTop: 14 }}>
          <DomainOntologyTab />
        </Tabs.Content>

        {/* ===================================================================== */}
        {/* TAB 3: 通用 Agent Harness (value="harness")                           */}
        {/* ===================================================================== */}
        <Tabs.Content value="harness" style={{ paddingTop: 14 }}>
          <UniversalHarnessTab />
        </Tabs.Content>

        {/* ===================================================================== */}
        {/* TAB 4: 1:1 能力矩阵 — Responsive Bento Card Grid (value="parity")      */}
        {/* ===================================================================== */}
        <Tabs.Content value="parity" style={{ paddingTop: 14 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
            {/* Compact Single-Row Filter & Search Bar */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 12,
                minWidth: 0,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 2,
                    padding: 3,
                    borderRadius: 10,
                    background: '#F4F4F5',
                    overflowX: 'auto',
                    maxWidth: '100%',
                  }}
                >
                  {[
                    { key: 'all', label: `全部工坊 (${parityRows.length})` },
                    { key: '创作与编排', label: '创作与编排' },
                    { key: '发现与素材', label: '发现与素材' },
                    { key: '精修工坊', label: '精修工坊' },
                    { key: '分发与系统', label: '分发与系统' },
                  ].map((g) => {
                    const active = parityGroupFilter === g.key;
                    return (
                      <button
                        key={g.key}
                        type="button"
                        onClick={() => setParityGroupFilter(g.key)}
                        style={{
                          appearance: 'none',
                          border: 'none',
                          borderRadius: 7,
                          padding: '5px 11px',
                          fontSize: 12,
                          fontWeight: active ? 600 : 500,
                          background: active ? '#FFFFFF' : 'transparent',
                          color: active ? '#09090B' : '#52525B',
                          boxShadow: active
                            ? '0 1px 3px rgba(15, 23, 42, 0.08), 0 0 0 1px rgba(15, 23, 42, 0.04)'
                            : 'none',
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {g.label}
                      </button>
                    );
                  })}
                </div>

                <span
                  className="studio-mono"
                  style={{
                    fontSize: 11.5,
                    fontWeight: 600,
                    padding: '3.5px 9px',
                    borderRadius: 999,
                    background: '#ECFDF5',
                    color: '#047857',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {parityTotalStudios}/15 工坊 · {parityCoveragePct}% 1:1 已对齐
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
                  <Search
                    size={13}
                    color="#71717A"
                    style={{ position: 'absolute', left: 10, pointerEvents: 'none' }}
                  />
                  <input
                    type="text"
                    placeholder="检索工坊、人工操作或原子工具..."
                    value={paritySearch}
                    onChange={(e) => setParitySearch(e.target.value)}
                    style={{
                      height: 31,
                      width: 230,
                      padding: '0 10px 0 30px',
                      borderRadius: 8,
                      border: '1px solid rgba(15, 23, 42, 0.09)',
                      background: '#FFFFFF',
                      fontSize: 12.5,
                      color: '#09090B',
                      outline: 'none',
                    }}
                  />
                </div>

                <button
                  type="button"
                  onClick={() => setCopilotOpen(true)}
                  style={{
                    appearance: 'none',
                    border: 'none',
                    background: '#09090B',
                    color: '#FFFFFF',
                    borderRadius: 8,
                    height: 31,
                    padding: '0 12px',
                    fontSize: 12,
                    fontWeight: 550,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    whiteSpace: 'nowrap',
                  }}
                >
                  <Bot size={13} />
                  <span>唤出 AI 助手</span>
                </button>
              </div>
            </div>

            {/* 15-Studio Responsive Bento Card Grid (Zero Vertical Character Squeezing!) */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
                gap: 14,
                minWidth: 0,
              }}
            >
              {filteredParityRows.map((row) => {
                const RowIcon = STUDIO_ICONS[row.studio_key] || Bot;
                return (
                  <div
                    key={row.studio_key}
                    style={{
                      background: '#FFFFFF',
                      borderRadius: 14,
                      padding: 16,
                      boxShadow:
                        '0 1px 3px rgba(15, 23, 42, 0.04), 0 0 0 1px rgba(15, 23, 42, 0.07)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 13,
                      minWidth: 0,
                    }}
                  >
                    {/* Top Row: 32x32 #F4F4F5 Squircle Icon + Studio Title (NEVER wrapped) + Group Tag + 100% 已对齐 Pill */}
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          minWidth: 0,
                        }}
                      >
                        <span
                          style={{
                            width: 32,
                            height: 32,
                            borderRadius: 9,
                            background: '#F4F4F5',
                            color: '#09090B',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          <RowIcon size={15.5} strokeWidth={1.8} />
                        </span>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 7,
                            minWidth: 0,
                          }}
                        >
                          <span
                            style={{
                              fontSize: 14.5,
                              fontWeight: 600,
                              color: '#09090B',
                              whiteSpace: 'nowrap',
                              letterSpacing: '-0.01em',
                            }}
                          >
                            {row.studio_label}
                          </span>
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 500,
                              padding: '1.5px 6px',
                              borderRadius: 5,
                              background: '#F4F4F5',
                              color: '#64748B',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {row.group_label}
                          </span>
                        </div>
                      </div>

                      <span
                        className="studio-mono"
                        style={{
                          fontSize: 11,
                          fontWeight: 600,
                          padding: '2.5px 8px',
                          borderRadius: 999,
                          background: '#ECFDF5',
                          color: '#047857',
                          whiteSpace: 'nowrap',
                          flexShrink: 0,
                        }}
                      >
                        {row.coverage_pct}% 已对齐
                      </span>
                    </div>

                    {/* Middle Part 1: Clean Bulleted List of Human UI Operations */}
                    <ul
                      style={{
                        margin: 0,
                        padding: 0,
                        listStyle: 'none',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 5,
                      }}
                    >
                      {row.manual_operations.map((op, opIdx) => (
                        <li
                          key={opIdx}
                          style={{
                            display: 'flex',
                            alignItems: 'flex-start',
                            gap: 7,
                            fontSize: 12.5,
                            color: '#52525B',
                            lineHeight: 1.48,
                            wordBreak: 'keep-all',
                          }}
                        >
                          <span
                            style={{
                              width: 5,
                              height: 5,
                              borderRadius: '50%',
                              background: '#10B981',
                              marginTop: 7,
                              flexShrink: 0,
                            }}
                          />
                          <span>{op}</span>
                        </li>
                      ))}
                    </ul>

                    {/* Middle Part 2: Sleek Wrap-Grid of 1:1 Bound AI Atomic Tool Chips */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                      {row.ai_tools.map((tName) => {
                        const matchedTool = allTools.find((t) => String(t.name) === tName);
                        return (
                          <button
                            key={tName}
                            type="button"
                            onClick={() => {
                              if (matchedTool) {
                                openToolInvokeModal(matchedTool);
                              } else {
                                queueCopilotPrompt(
                                  `请调用工具 ${tName}：${row.sample_prompt}`,
                                  true,
                                );
                              }
                            }}
                            title={
                              matchedTool
                                ? `${cleanText(matchedTool.display_name || tName)} (点击直调测试)`
                                : `点击在右侧 AI 助手中调用 ${tName}`
                            }
                            className="studio-mono"
                            style={{
                              appearance: 'none',
                              border: '1px solid rgba(15, 23, 42, 0.07)',
                              background: '#F8FAFC',
                              borderRadius: 6,
                              padding: '2.5px 7px',
                              fontSize: 11,
                              color: '#09090B',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              whiteSpace: 'nowrap',
                            }}
                          >
                            <Wrench size={10} color="#64748B" />
                            <span>{tName}</span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Bottom Footer: 1-Click Trial in AI Copilot + Open Studio Link */}
                    <div
                      style={{
                        marginTop: 'auto',
                        paddingTop: 11,
                        borderTop: '1px solid rgba(15, 23, 42, 0.05)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => queueCopilotPrompt(row.sample_prompt, true)}
                        title={`试运行指令：${row.sample_prompt}`}
                        style={{
                          appearance: 'none',
                          border: 'none',
                          background: '#F4F4F5',
                          color: '#09090B',
                          borderRadius: 8,
                          height: 28,
                          padding: '0 10px',
                          fontSize: 12,
                          fontWeight: 550,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        <Sparkles size={11.5} color="#09090B" />
                        <span>在 AI 助手中试运行</span>
                        <ArrowRight size={11.5} />
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          navigateTo(row.studio_key, {
                            topic: activeTopic || undefined,
                          })
                        }
                        style={{
                          appearance: 'none',
                          border: 'none',
                          background: 'transparent',
                          color: '#52525B',
                          padding: '4px 6px',
                          fontSize: 12,
                          fontWeight: 500,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 3,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        <span>打开工作台</span>
                        <ArrowUpRight size={12.5} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </Tabs.Content>

        {/* ===================================================================== */}
        {/* TAB 5: 原子工具注册表 (value="tools")                                  */}
        {/* ===================================================================== */}
        <Tabs.Content value="tools" style={{ paddingTop: 14 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
            {/* Sleek Single-Row Category Filter & Search Bar */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 12,
              }}
            >
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 2,
                  padding: 3,
                  borderRadius: 10,
                  background: '#F4F4F5',
                  overflowX: 'auto',
                  maxWidth: '100%',
                }}
              >
                {Object.entries(TOOL_CATEGORY_LABELS).map(([k, label]) => {
                  const active = toolCategory === k;
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setToolCategory(k)}
                      style={{
                        appearance: 'none',
                        border: 'none',
                        borderRadius: 7,
                        padding: '5px 10px',
                        fontSize: 12,
                        fontWeight: active ? 600 : 500,
                        background: active ? '#FFFFFF' : 'transparent',
                        color: active ? '#09090B' : '#52525B',
                        boxShadow: active
                          ? '0 1px 3px rgba(15, 23, 42, 0.08), 0 0 0 1px rgba(15, 23, 42, 0.04)'
                          : 'none',
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
                  <Search
                    size={13}
                    color="#71717A"
                    style={{ position: 'absolute', left: 10, pointerEvents: 'none' }}
                  />
                  <input
                    type="text"
                    placeholder="检索工具名 / 描述 / 模块..."
                    value={toolSearch}
                    onChange={(e) => setToolSearch(e.target.value)}
                    style={{
                      height: 31,
                      width: 220,
                      padding: '0 10px 0 30px',
                      borderRadius: 8,
                      border: '1px solid rgba(15, 23, 42, 0.09)',
                      background: '#FFFFFF',
                      fontSize: 12.5,
                      color: '#09090B',
                      outline: 'none',
                    }}
                  />
                </div>

                <button
                  type="button"
                  onClick={() => void handleOpenMcpManifest()}
                  style={{
                    appearance: 'none',
                    border: '1px solid rgba(15, 23, 42, 0.09)',
                    background: '#FFFFFF',
                    color: '#09090B',
                    borderRadius: 8,
                    height: 31,
                    padding: '0 12px',
                    fontSize: 12,
                    fontWeight: 550,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    whiteSpace: 'nowrap',
                  }}
                >
                  <FileCode2 size={13} color="#52525B" />
                  <span>导出 OpenAI / MCP Manifest</span>
                </button>
              </div>
            </div>

            {/* Clean Borderless Tool Registry Table */}
            <div
              style={{
                background: '#FFFFFF',
                borderRadius: 14,
                padding: '6px 0',
                boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04), 0 0 0 1px rgba(15, 23, 42, 0.07)',
                overflow: 'hidden',
              }}
            >
              <div style={{ overflowX: 'auto' }}>
                <table
                  style={{
                    width: '100%',
                    borderCollapse: 'collapse',
                    fontSize: 12.5,
                    textAlign: 'left',
                  }}
                >
                  <thead>
                    <tr
                      style={{
                        background: '#F8FAFC',
                        borderBottom: '1px solid rgba(15, 23, 42, 0.06)',
                      }}
                    >
                      <th
                        style={{
                          padding: '9px 14px',
                          fontSize: 11.5,
                          fontWeight: 600,
                          color: '#64748B',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        工具标识与名称 ({filteredTools.length})
                      </th>
                      <th
                        style={{
                          padding: '9px 12px',
                          fontSize: 11.5,
                          fontWeight: 600,
                          color: '#64748B',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        领域分类
                      </th>
                      <th
                        style={{
                          padding: '9px 12px',
                          fontSize: 11.5,
                          fontWeight: 600,
                          color: '#64748B',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        所属模块
                      </th>
                      <th
                        style={{
                          padding: '9px 12px',
                          fontSize: 11.5,
                          fontWeight: 600,
                          color: '#64748B',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        能力契约说明
                      </th>
                      <th
                        style={{
                          padding: '9px 14px',
                          fontSize: 11.5,
                          fontWeight: 600,
                          color: '#64748B',
                          whiteSpace: 'nowrap',
                          textAlign: 'right',
                        }}
                      >
                        操作
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTools.map((tool, idx) => {
                      const targetStudio = resolveStudioView(tool.traditional_view);
                      return (
                        <tr
                          key={String(tool.name)}
                          style={{
                            borderBottom:
                              idx < filteredTools.length - 1
                                ? '1px solid rgba(15, 23, 42, 0.045)'
                                : 'none',
                          }}
                        >
                          <td style={{ padding: '10px 14px', whiteSpace: 'nowrap' }}>
                            <div
                              className="studio-mono"
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 5,
                                fontSize: 11.5,
                                fontWeight: 600,
                                color: '#09090B',
                              }}
                            >
                              <Wrench size={11} color="#64748B" />
                              {String(tool.name)}
                            </div>
                            <div
                              style={{
                                fontSize: 12,
                                color: '#52525B',
                                marginTop: 2,
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {cleanText(tool.display_name || tool.name)}
                            </div>
                          </td>

                          <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>
                            <span
                              style={{
                                fontSize: 11,
                                fontWeight: 500,
                                padding: '2px 7px',
                                borderRadius: 6,
                                background: '#F4F4F5',
                                color: '#3F3F46',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {cleanText(
                                tool.category_label ||
                                  TOOL_CATEGORY_LABELS[String(tool.category)] ||
                                  tool.category,
                              )}
                            </span>
                          </td>

                          <td
                            className="studio-mono"
                            style={{
                              padding: '10px 12px',
                              fontSize: 11.5,
                              color: '#64748B',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {String(tool.package_name || 'core')}
                          </td>

                          <td
                            style={{
                              padding: '10px 12px',
                              minWidth: 240,
                              maxWidth: 420,
                              fontSize: 12,
                              color: '#52525B',
                              lineHeight: 1.5,
                              wordBreak: 'keep-all',
                            }}
                          >
                            {cleanText(tool.description)}
                          </td>

                          <td
                            style={{
                              padding: '10px 14px',
                              whiteSpace: 'nowrap',
                              textAlign: 'right',
                            }}
                          >
                            <div
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 6,
                                whiteSpace: 'nowrap',
                              }}
                            >
                              <button
                                type="button"
                                onClick={() => openToolInvokeModal(tool)}
                                style={{
                                  appearance: 'none',
                                  border: '1px solid rgba(15, 23, 42, 0.08)',
                                  background: '#F4F4F5',
                                  color: '#09090B',
                                  borderRadius: 7,
                                  height: 27,
                                  padding: '0 9px',
                                  fontSize: 11.5,
                                  fontWeight: 550,
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                <Terminal size={11} />
                                直调测试
                              </button>

                              {targetStudio && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    navigateTo(targetStudio, {
                                      topic: activeTopic || undefined,
                                    })
                                  }
                                  style={{
                                    appearance: 'none',
                                    border: '1px solid rgba(15, 23, 42, 0.08)',
                                    background: '#FFFFFF',
                                    color: '#52525B',
                                    borderRadius: 7,
                                    height: 27,
                                    padding: '0 8px',
                                    fontSize: 11.5,
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 3,
                                    whiteSpace: 'nowrap',
                                  }}
                                >
                                  <span>工坊</span>
                                  <ArrowUpRight size={11} />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </Tabs.Content>

        {/* ===================================================================== */}
        {/* TAB 6: 技能库 (SKILL.md) (value="skills")                             */}
        {/* ===================================================================== */}
        <Tabs.Content value="skills" style={{ paddingTop: 14 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 12,
              }}
            >
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 2,
                  padding: 3,
                  borderRadius: 10,
                  background: '#F4F4F5',
                  overflowX: 'auto',
                  maxWidth: '100%',
                }}
              >
                {[
                  { key: 'all', label: `全部技能 (${skills.length})` },
                  { key: 'creator_builtin', label: '内置创作技能' },
                  { key: 'khazix_industry', label: 'khazix-skills 方法论' },
                  { key: 'user_custom', label: '自定义 SKILL.md' },
                ].map((item) => {
                  const active = skillSourceFilter === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setSkillSourceFilter(item.key)}
                      style={{
                        appearance: 'none',
                        border: 'none',
                        borderRadius: 7,
                        padding: '5px 11px',
                        fontSize: 12,
                        fontWeight: active ? 600 : 500,
                        background: active ? '#FFFFFF' : 'transparent',
                        color: active ? '#09090B' : '#52525B',
                        boxShadow: active
                          ? '0 1px 3px rgba(15, 23, 42, 0.08), 0 0 0 1px rgba(15, 23, 42, 0.04)'
                          : 'none',
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setCreateSkillOpen(true)}
                style={{
                  appearance: 'none',
                  border: 'none',
                  background: '#09090B',
                  color: '#FFFFFF',
                  borderRadius: 8,
                  height: 32,
                  padding: '0 13px',
                  fontSize: 12.5,
                  fontWeight: 550,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  whiteSpace: 'nowrap',
                }}
              >
                <Plus size={13.5} />
                <span>新建 SKILL.md 技能</span>
              </button>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
                gap: 14,
                minWidth: 0,
              }}
            >
              {filteredSkills.map((sk) => {
                const sourceLabel =
                  sk.source_type === 'khazix_industry'
                    ? 'khazix-skills'
                    : sk.source_type === 'user_custom'
                      ? '自定义 SKILL.md'
                      : '内置创作技能';
                const boundTools = Array.isArray(sk.bound_tools) ? sk.bound_tools : [];

                return (
                  <div
                    key={String(sk.name)}
                    style={{
                      background: '#FFFFFF',
                      borderRadius: 14,
                      padding: 16,
                      boxShadow:
                        '0 1px 3px rgba(15, 23, 42, 0.04), 0 0 0 1px rgba(15, 23, 42, 0.07)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 11,
                      minWidth: 0,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        justifyContent: 'space-between',
                        gap: 8,
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: 14.5,
                            fontWeight: 650,
                            color: '#09090B',
                            wordBreak: 'keep-all',
                          }}
                        >
                          {cleanText(sk.display_name || sk.name)}
                        </div>
                        <div
                          className="studio-mono"
                          style={{ fontSize: 11, color: '#71717A', marginTop: 2 }}
                        >
                          {String(sk.name)}
                        </div>
                      </div>

                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 500,
                            padding: '2px 7px',
                            borderRadius: 999,
                            background: '#F4F4F5',
                            color: '#52525B',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {sourceLabel}
                        </span>
                        {sk.source_type === 'user_custom' && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteSkill(String(sk.name))}
                            title="删除自定义技能"
                            style={{
                              appearance: 'none',
                              border: 'none',
                              background: '#FEF2F2',
                              color: '#DC2626',
                              borderRadius: 6,
                              width: 24,
                              height: 24,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                    </div>

                    <div
                      style={{
                        fontSize: 12.5,
                        color: '#52525B',
                        lineHeight: 1.55,
                        wordBreak: 'keep-all',
                      }}
                    >
                      {cleanText(sk.description)}
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                      {boundTools.slice(0, 5).map((bt: string) => (
                        <span
                          key={bt}
                          className="studio-mono"
                          style={{
                            fontSize: 10.5,
                            padding: '2px 6px',
                            borderRadius: 5,
                            background: '#F8FAFC',
                            border: '1px solid rgba(15, 23, 42, 0.06)',
                            color: '#3F3F46',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {bt}
                        </span>
                      ))}
                      {boundTools.length > 5 && (
                        <span
                          className="studio-mono"
                          style={{
                            fontSize: 10.5,
                            padding: '2px 6px',
                            borderRadius: 5,
                            background: '#F4F4F5',
                            color: '#64748B',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          +{boundTools.length - 5}
                        </span>
                      )}
                    </div>

                    <div
                      style={{
                        marginTop: 'auto',
                        paddingTop: 11,
                        borderTop: '1px solid rgba(15, 23, 42, 0.05)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 8,
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => void handleInspectSkill(sk)}
                        style={{
                          appearance: 'none',
                          border: 'none',
                          background: 'transparent',
                          color: '#52525B',
                          padding: '4px 6px',
                          fontSize: 12,
                          fontWeight: 500,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        <FileCode2 size={12} />
                        查看 SKILL.md
                      </button>

                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <button
                          type="button"
                          onClick={() => openRunSkillModal(sk, 'traditional')}
                          style={{
                            appearance: 'none',
                            border: '1px solid rgba(15, 23, 42, 0.09)',
                            background: '#FFFFFF',
                            color: '#18181B',
                            borderRadius: 7,
                            height: 28,
                            padding: '0 9px',
                            fontSize: 11.5,
                            fontWeight: 500,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            whiteSpace: 'nowrap',
                          }}
                        >
                          <Layers size={11.5} />
                          流水线运行
                        </button>
                        <button
                          type="button"
                          onClick={() => openRunSkillModal(sk, 'agent')}
                          style={{
                            appearance: 'none',
                            border: 'none',
                            background: '#09090B',
                            color: '#FFFFFF',
                            borderRadius: 7,
                            height: 28,
                            padding: '0 10px',
                            fontSize: 11.5,
                            fontWeight: 550,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            whiteSpace: 'nowrap',
                          }}
                        >
                          <Sparkles size={11.5} />
                          Agent 运行
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </Tabs.Content>

        {/* ===================================================================== */}
        {/* TAB 7: 会话日志 (ReAct Chat) (value="chat")                           */}
        {/* ===================================================================== */}
        <Tabs.Content value="chat" style={{ paddingTop: 14 }}>
          <div className="agent-chat-split">
            {/* Left: Session Sidebar */}
            <div
              style={{
                background: '#FFFFFF',
                borderRadius: 14,
                padding: 15,
                boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04), 0 0 0 1px rgba(15, 23, 42, 0.07)',
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
                minWidth: 0,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <span
                  style={{ fontSize: 13.5, fontWeight: 650, color: '#09090B', whiteSpace: 'nowrap' }}
                >
                  会话历史 ({sessions.length})
                </span>
                <button
                  type="button"
                  onClick={() => void handleCreateSession()}
                  style={{
                    appearance: 'none',
                    border: '1px solid rgba(15, 23, 42, 0.09)',
                    background: '#F8FAFC',
                    color: '#09090B',
                    borderRadius: 7,
                    height: 27,
                    padding: '0 9px',
                    fontSize: 11.5,
                    fontWeight: 550,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    whiteSpace: 'nowrap',
                  }}
                >
                  <Plus size={12} />
                  新建会话
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <span style={{ fontSize: 11, fontWeight: 500, color: '#64748B' }}>
                  绑定技能 SOP (可选)
                </span>
                <Select.Root size="1" value={chatSkill} onValueChange={setChatSkill}>
                  <Select.Trigger />
                  <Select.Content>
                    <Select.Item value="none">自由规划 (全工具池)</Select.Item>
                    {skills.map((sk) => (
                      <Select.Item key={String(sk.name)} value={String(sk.name)}>
                        {cleanText(sk.display_name || sk.name)}
                      </Select.Item>
                    ))}
                  </Select.Content>
                </Select.Root>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <span style={{ fontSize: 11, fontWeight: 500, color: '#64748B' }}>
                  最大 ReAct 步数
                </span>
                <Select.Root size="1" value={chatMaxSteps} onValueChange={setChatMaxSteps}>
                  <Select.Trigger />
                  <Select.Content>
                    <Select.Item value="3">3 步 (快速交付)</Select.Item>
                    <Select.Item value="5">5 步 (标准多步编排)</Select.Item>
                    <Select.Item value="7">7 步 (深度全链路)</Select.Item>
                  </Select.Content>
                </Select.Root>
              </div>

              <div
                style={{
                  borderTop: '1px solid rgba(15, 23, 42, 0.06)',
                  paddingTop: 10,
                  maxHeight: 380,
                  overflowY: 'auto',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                {sessions.length === 0 ? (
                  <span style={{ fontSize: 12, color: '#71717A' }}>
                    暂无历史会话，发送首条指令将自动创建持久化会话。
                  </span>
                ) : (
                  sessions.map((sess) => {
                    const sid = String(sess.session_id || sess.id);
                    const active = sid === activeSessionId;
                    return (
                      <button
                        key={sid}
                        type="button"
                        onClick={() => void loadSessionDetail(sid)}
                        style={{
                          appearance: 'none',
                          textAlign: 'left',
                          width: '100%',
                          padding: '8px 10px',
                          borderRadius: 9,
                          border: active
                            ? '1px solid rgba(15, 23, 42, 0.14)'
                            : '1px solid transparent',
                          background: active ? '#F4F4F5' : 'transparent',
                          cursor: 'pointer',
                        }}
                      >
                        <div
                          style={{
                            fontSize: 12.5,
                            fontWeight: active ? 600 : 500,
                            color: '#09090B',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {cleanText(sess.title || sid)}
                        </div>
                        <div
                          className="studio-mono"
                          style={{
                            marginTop: 3,
                            display: 'flex',
                            justifyContent: 'space-between',
                            fontSize: 10.5,
                            color: '#71717A',
                          }}
                        >
                          <span>{sess.tool_call_count ?? 0} calls</span>
                          <span>{fmtDate(sess.updated_at || sess.created_at)}</span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right: Conversational ReAct Stage */}
            <div
              style={{
                background: '#FFFFFF',
                borderRadius: 14,
                padding: 16,
                boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04), 0 0 0 1px rgba(15, 23, 42, 0.07)',
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
                minWidth: 0,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 8,
                }}
              >
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                  <MessageSquare size={15} color="#09090B" />
                  <span style={{ fontSize: 14, fontWeight: 650, color: '#09090B' }}>
                    ReAct 工具调用会话流
                  </span>
                </div>
                {activeSessionId && (
                  <span
                    className="studio-mono"
                    style={{
                      fontSize: 11,
                      padding: '2px 8px',
                      borderRadius: 6,
                      background: '#F4F4F5',
                      color: '#52525B',
                    }}
                  >
                    {activeSessionId}
                  </span>
                )}
              </div>

              {/* Quick Starter Pills */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {chatQuickPrompts.map((qp, idx) => (
                  <button
                    key={idx}
                    type="button"
                    disabled={chatBusy}
                    onClick={() => void handleSendChat(qp)}
                    style={{
                      appearance: 'none',
                      border: 'none',
                      background: '#F4F4F5',
                      borderRadius: 999,
                      padding: '3.5px 11px',
                      fontSize: 11.5,
                      color: '#3F3F46',
                      cursor: 'pointer',
                    }}
                  >
                    {qp.length > 36 ? `${qp.slice(0, 36)}...` : qp}
                  </button>
                ))}
              </div>

              {/* Transcript Stream */}
              <ScrollArea
                type="auto"
                scrollbars="vertical"
                style={{
                  height: 410,
                  borderRadius: 11,
                  border: '1px solid rgba(15, 23, 42, 0.06)',
                  padding: 14,
                  background: '#F8FAFC',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {chatMessages.length === 0 ? (
                    <Box py="6" style={{ textAlign: 'center' }}>
                      <Text size="2" color="gray">
                        输入创作需求，ReAct 引擎将自动规划并逐步调用原子工具，实时落库图文、图表、播客与排期资产。
                      </Text>
                    </Box>
                  ) : (
                    chatMessages.map((msg, mIdx) => {
                      const isUser = msg.role === 'user';
                      const traces = Array.isArray(msg.tool_traces) ? msg.tool_traces : [];
                      const delivs = Array.isArray(msg.deliverables) ? msg.deliverables : [];

                      return (
                        <div
                          key={String(msg.id || mIdx)}
                          style={{
                            alignSelf: isUser ? 'flex-end' : 'stretch',
                            maxWidth: isUser ? '82%' : '100%',
                            padding: isUser ? '9px 13px' : '12px 14px',
                            borderRadius: isUser ? '14px 14px 4px 14px' : 12,
                            background: isUser ? '#09090B' : '#FFFFFF',
                            color: isUser ? '#FFFFFF' : '#09090B',
                            boxShadow: isUser
                              ? 'none'
                              : '0 1px 3px rgba(15, 23, 42, 0.04), 0 0 0 1px rgba(15, 23, 42, 0.06)',
                          }}
                        >
                          {!isUser && (
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                marginBottom: 8,
                              }}
                            >
                              <span
                                style={{
                                  fontSize: 11,
                                  fontWeight: 600,
                                  color: '#52525B',
                                }}
                              >
                                OmniAgent · ReAct
                              </span>
                              {msg.created_at && (
                                <span
                                  className="studio-mono"
                                  style={{ fontSize: 10.5, color: '#94A3B8' }}
                                >
                                  {fmtDate(msg.created_at)}
                                </span>
                              )}
                            </div>
                          )}

                          {/* Connected Execution Timeline for Tool Traces */}
                          {traces.length > 0 && (
                            <div
                              style={{
                                margin: '4px 0 10px',
                                paddingLeft: 12,
                                borderLeft: '1.5px solid #E4E4E7',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 6,
                              }}
                            >
                              {traces.map((tr: Record<string, any>, tIdx: number) => {
                                const traceKey = `${msg.id || mIdx}-${tIdx}`;
                                const isExpanded = Boolean(expandedTraces[traceKey]);
                                const stepDelivs = Array.isArray(tr.deliverables)
                                  ? tr.deliverables
                                  : [];
                                return (
                                  <div
                                    key={traceKey}
                                    style={{
                                      borderRadius: 8,
                                      background: '#F8FAFC',
                                      border: '1px solid rgba(15, 23, 42, 0.06)',
                                      overflow: 'hidden',
                                    }}
                                  >
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedTraces((prev) => ({
                                          ...prev,
                                          [traceKey]: !prev[traceKey],
                                        }))
                                      }
                                      style={{
                                        appearance: 'none',
                                        border: 'none',
                                        background: 'transparent',
                                        width: '100%',
                                        padding: '6px 10px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        gap: 8,
                                        cursor: 'pointer',
                                        textAlign: 'left',
                                      }}
                                    >
                                      <div
                                        style={{
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: 6,
                                          flexWrap: 'wrap',
                                        }}
                                      >
                                        {isExpanded ? (
                                          <ChevronDown size={12.5} />
                                        ) : (
                                          <ChevronRight size={12.5} />
                                        )}
                                        <span
                                          style={{
                                            width: 6,
                                            height: 6,
                                            borderRadius: '50%',
                                            background:
                                              tr.ok === false ? '#DC2626' : '#10B981',
                                          }}
                                        />
                                        <span style={{ fontSize: 12, fontWeight: 550 }}>
                                          {cleanText(tr.display_name || tr.label || tr.tool_name)}
                                        </span>
                                        <span
                                          className="studio-mono"
                                          style={{ fontSize: 11, color: '#64748B' }}
                                        >
                                          {String(tr.tool_name || '')}
                                        </span>
                                      </div>
                                      <span
                                        className="studio-mono"
                                        style={{
                                          fontSize: 11,
                                          color: '#71717A',
                                          whiteSpace: 'nowrap',
                                        }}
                                      >
                                        {tr.duration_ms ?? 0} ms
                                      </span>
                                    </button>

                                    {isExpanded && (
                                      <div
                                        style={{
                                          padding: '8px 10px',
                                          borderTop: '1px solid rgba(15, 23, 42, 0.06)',
                                          background: '#FFFFFF',
                                          fontSize: 12,
                                        }}
                                      >
                                        {tr.thought && (
                                          <div
                                            style={{
                                              fontSize: 11.5,
                                              color: '#64748B',
                                              marginBottom: 6,
                                            }}
                                          >
                                            规划依据：{cleanText(tr.thought)}
                                          </div>
                                        )}
                                        <pre
                                          className="studio-mono"
                                          style={{
                                            margin: '0 0 8px',
                                            padding: 8,
                                            borderRadius: 6,
                                            background: '#F4F4F5',
                                            fontSize: 11,
                                            overflowX: 'auto',
                                          }}
                                        >
                                          {JSON.stringify(tr.arguments || {}, null, 2)}
                                        </pre>
                                        {stepDelivs.length > 0 && (
                                          <DeliverableActions
                                            deliverables={stepDelivs}
                                            onNavigate={handleDeliverableNavigate}
                                          />
                                        )}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          <pre
                            style={{
                              margin: 0,
                              whiteSpace: 'pre-wrap',
                              wordBreak: 'break-word',
                              fontFamily: 'inherit',
                              fontSize: 13,
                              lineHeight: 1.6,
                              color: isUser ? '#FFFFFF' : '#09090B',
                            }}
                          >
                            {cleanMultiline(msg.content)}
                          </pre>

                          {delivs.length > 0 && (
                            <Box mt="2">
                              <DeliverableActions
                                deliverables={delivs}
                                onNavigate={handleDeliverableNavigate}
                              />
                            </Box>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </ScrollArea>

              {/* Chat Composer Row */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input
                  type="text"
                  placeholder="输入自然语言指令，例如：围绕本地大模型部署生成对比图、A/B 标题并排入日历..."
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !chatBusy) void handleSendChat();
                  }}
                  style={{
                    flex: 1,
                    height: 36,
                    padding: '0 12px',
                    borderRadius: 10,
                    border: '1px solid rgba(15, 23, 42, 0.09)',
                    background: '#F8FAFC',
                    fontSize: 13,
                    color: '#09090B',
                    outline: 'none',
                  }}
                />
                <button
                  type="button"
                  disabled={chatBusy}
                  onClick={() => void handleSendChat()}
                  style={{
                    appearance: 'none',
                    border: 'none',
                    background: '#09090B',
                    color: '#FFFFFF',
                    borderRadius: 10,
                    height: 36,
                    padding: '0 15px',
                    fontSize: 12.5,
                    fontWeight: 550,
                    cursor: chatBusy ? 'wait' : 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    whiteSpace: 'nowrap',
                  }}
                >
                  <Send size={13} />
                  <span>{chatBusy ? '执行中...' : '发送指令'}</span>
                </button>
              </div>
            </div>
          </div>
        </Tabs.Content>
      </Tabs.Root>

      {/* ======================================================================= */}
      {/* DIALOG 1: 传统直调测试 (Direct Tool Invocation Modal)                     */}
      {/* ======================================================================= */}
      <Dialog.Root open={invokeDialogOpen} onOpenChange={setInvokeDialogOpen}>
        <Dialog.Content maxWidth="640px">
          <Dialog.Title>
            传统直调测试：{cleanText(activeTool?.display_name || activeTool?.name || '')}
          </Dialog.Title>
          <Dialog.Description size="2" color="gray">
            绕过 LLM 推理层，以确定性参数直接调用底层 Python 能力处理器并记录审计日志。
          </Dialog.Description>

          {activeTool && (
            <Flex direction="column" gap="3" mt="3">
              <Flex justify="between" align="center" wrap="wrap" gap="2">
                <Code size="2">{String(activeTool.name)}</Code>
                <Badge variant="surface" color="gray" className="studio-mono">
                  {String(activeTool.traditional_api || '')}
                </Badge>
              </Flex>

              <Flex direction="column" gap="1">
                <Text size="1" weight="medium" color="gray">
                  请求参数 JSON (arguments)
                </Text>
                <TextArea
                  rows={7}
                  className="studio-mono"
                  value={toolArgsJson}
                  onChange={(e) => setToolArgsJson(e.target.value)}
                />
              </Flex>

              {toolInvokeResult && (
                <Flex direction="column" gap="2">
                  <Flex justify="between" align="center">
                    <Badge
                      color={toolInvokeResult.ok === false ? 'red' : 'green'}
                      variant="soft"
                    >
                      {toolInvokeResult.ok === false ? '执行失败' : '执行成功'} ·{' '}
                      {toolInvokeResult.duration_ms ?? 0} ms
                    </Badge>
                    <Button
                      size="1"
                      variant="ghost"
                      color="gray"
                      type="button"
                      onClick={() => {
                        void copyPlainText(JSON.stringify(toolInvokeResult.result, null, 2));
                        toast.success('已复制返回 JSON');
                      }}
                    >
                      <Copy size={12} />
                      复制结果
                    </Button>
                  </Flex>

                  {Array.isArray(toolInvokeResult.deliverables) &&
                    toolInvokeResult.deliverables.length > 0 && (
                      <DeliverableActions
                        deliverables={toolInvokeResult.deliverables}
                        onNavigate={(v, d) => {
                          setInvokeDialogOpen(false);
                          handleDeliverableNavigate(v, d);
                        }}
                      />
                    )}

                  <TextArea
                    rows={8}
                    readOnly
                    className="studio-mono"
                    value={cleanMultiline(JSON.stringify(toolInvokeResult.result, null, 2))}
                  />
                </Flex>
              )}

              <Flex justify="end" gap="2" mt="2">
                <Dialog.Close>
                  <Button variant="soft" color="gray" type="button">
                    关闭
                  </Button>
                </Dialog.Close>
                <Button
                  type="button"
                  disabled={toolInvokeBusy}
                  onClick={() => void handleInvokeToolDirect()}
                  style={{ backgroundColor: '#09090B', color: '#FFFFFF', cursor: 'pointer' }}
                >
                  <Play size={13} />
                  {toolInvokeBusy ? '调用中...' : '执行传统直调'}
                </Button>
              </Flex>
            </Flex>
          )}
        </Dialog.Content>
      </Dialog.Root>

      {/* ======================================================================= */}
      {/* DIALOG 2: 导出 OpenAI / MCP Manifest                                    */}
      {/* ======================================================================= */}
      <Dialog.Root open={manifestOpen} onOpenChange={setManifestOpen}>
        <Dialog.Content maxWidth="680px">
          <Dialog.Title>导出 OpenAI Function-Calling / MCP 标准协议清单</Dialog.Title>
          <Dialog.Description size="2" color="gray">
            供 Claude Desktop、Cursor、Dify、AnythingLLM 或外部 OpenAI 兼容 Agent 挂载全站原子工具与技能。
          </Dialog.Description>

          <Flex direction="column" gap="3" mt="3">
            <Flex justify="between" align="center" wrap="wrap" gap="2">
              <SegmentedControl.Root
                value={manifestFormat}
                onValueChange={setManifestFormat}
                size="1"
              >
                <SegmentedControl.Item value="mcp">
                  MCP Protocol Manifest ({manifestData?.toolCount ?? toolCountLabel} Tools)
                </SegmentedControl.Item>
                <SegmentedControl.Item value="openai">
                  OpenAI Function-Calling Schema
                </SegmentedControl.Item>
              </SegmentedControl.Root>

              <Flex gap="2">
                <Button
                  size="1"
                  variant="outline"
                  color="gray"
                  type="button"
                  disabled={!manifestData}
                  onClick={() => {
                    const target =
                      manifestFormat === 'openai'
                        ? manifestData?.openaiTools || []
                        : manifestData || {};
                    void copyPlainText(JSON.stringify(target, null, 2));
                    toast.success('已复制协议 JSON');
                  }}
                >
                  <Copy size={12} />
                  复制 JSON
                </Button>
                <Button
                  size="1"
                  type="button"
                  disabled={!manifestData}
                  onClick={() => {
                    const target =
                      manifestFormat === 'openai'
                        ? manifestData?.openaiTools || []
                        : manifestData || {};
                    const fname =
                      manifestFormat === 'openai'
                        ? 'omnimedia_openai_tools.json'
                        : 'omnimedia_mcp_manifest.json';
                    downloadJsonFile(fname, target);
                  }}
                  style={{ backgroundColor: '#09090B', color: '#FFFFFF', cursor: 'pointer' }}
                >
                  <Download size={12} />
                  下载 .json
                </Button>
              </Flex>
            </Flex>

            <TextArea
              rows={14}
              readOnly
              className="studio-mono"
              value={
                manifestBusy
                  ? '正在生成协议清单...'
                  : cleanMultiline(
                      JSON.stringify(
                        manifestFormat === 'openai'
                          ? manifestData?.openaiTools || []
                          : manifestData || {},
                        null,
                        2,
                      ),
                    )
              }
            />

            <Flex justify="end">
              <Dialog.Close>
                <Button variant="soft" color="gray" type="button">
                  关闭
                </Button>
              </Dialog.Close>
            </Flex>
          </Flex>
        </Dialog.Content>
      </Dialog.Root>

      {/* ======================================================================= */}
      {/* DIALOG 3: 新建自定义 SKILL.md 技能                                      */}
      {/* ======================================================================= */}
      <Dialog.Root open={createSkillOpen} onOpenChange={setCreateSkillOpen}>
        <Dialog.Content maxWidth="640px">
          <Dialog.Title>创建自定义 SKILL.md 组合技能</Dialog.Title>
          <Dialog.Description size="2" color="gray">
            绑定多个已注册原子工具并编写 Markdown SOP 指引，保存后可同时在传统流水线与 Agent 模式下执行。
          </Dialog.Description>

          <Flex direction="column" gap="3" mt="3">
            <div className="studio-grid-2">
              <Flex direction="column" gap="1">
                <Text size="1" weight="medium" color="gray">
                  技能标识 (slug)
                </Text>
                <TextField.Root
                  placeholder="如：tech_weekly_pack"
                  value={newSkillName}
                  onChange={(e) => setNewSkillName(e.target.value)}
                />
              </Flex>
              <Flex direction="column" gap="1">
                <Text size="1" weight="medium" color="gray">
                  展示名称
                </Text>
                <TextField.Root
                  placeholder="如：科技周报图文图表一体包"
                  value={newSkillDisplay}
                  onChange={(e) => setNewSkillDisplay(e.target.value)}
                />
              </Flex>
            </div>

            <div className="studio-grid-2">
              <Flex direction="column" gap="1">
                <Text size="1" weight="medium" color="gray">
                  所属分类
                </Text>
                <Select.Root value={newSkillCategory} onValueChange={setNewSkillCategory}>
                  <Select.Trigger />
                  <Select.Content>
                    {Object.entries(TOOL_CATEGORY_LABELS)
                      .filter(([k]) => k !== 'all')
                      .map(([k, lbl]) => (
                        <Select.Item key={k} value={k}>
                          {lbl}
                        </Select.Item>
                      ))}
                  </Select.Content>
                </Select.Root>
              </Flex>
              <Flex direction="column" gap="1">
                <Text size="1" weight="medium" color="gray">
                  一句话描述
                </Text>
                <TextField.Root
                  placeholder="简要说明交付目标与步骤..."
                  value={newSkillDesc}
                  onChange={(e) => setNewSkillDesc(e.target.value)}
                />
              </Flex>
            </div>

            <Flex direction="column" gap="1">
              <Text size="1" weight="medium" color="gray">
                绑定原子工具链 (逗号分隔，按顺序串联流水线)
              </Text>
              <TextField.Root
                className="studio-mono"
                value={newSkillTools}
                onChange={(e) => setNewSkillTools(e.target.value)}
              />
            </Flex>

            <Flex direction="column" gap="1">
              <Text size="1" weight="medium" color="gray">
                SKILL.md 文档内容 (支持 YAML Frontmatter + Markdown SOP)
              </Text>
              <TextArea
                rows={8}
                className="studio-mono"
                value={newSkillMd}
                onChange={(e) => setNewSkillMd(e.target.value)}
              />
            </Flex>

            <Flex justify="end" gap="2">
              <Dialog.Close>
                <Button variant="soft" color="gray" type="button">
                  取消
                </Button>
              </Dialog.Close>
              <Button
                type="button"
                disabled={saveSkillBusy}
                onClick={() => void handleSaveCustomSkill()}
                style={{ backgroundColor: '#09090B', color: '#FFFFFF', cursor: 'pointer' }}
              >
                {saveSkillBusy ? '保存中...' : '保存 SKILL.md'}
              </Button>
            </Flex>
          </Flex>
        </Dialog.Content>
      </Dialog.Root>

      {/* ======================================================================= */}
      {/* DIALOG 4: 查看 SKILL.md 详情                                            */}
      {/* ======================================================================= */}
      <Dialog.Root open={inspectSkillOpen} onOpenChange={setInspectSkillOpen}>
        <Dialog.Content maxWidth="640px">
          <Dialog.Title>
            SKILL.md 规范：{cleanText(inspectedSkill?.display_name || inspectedSkill?.name || '')}
          </Dialog.Title>
          <Dialog.Description size="2" color="gray">
            路径：{String(inspectedSkill?.file_path || inspectedSkill?.name || '')}
          </Dialog.Description>

          {inspectedSkill && (
            <Flex direction="column" gap="3" mt="3">
              <Flex gap="1" wrap="wrap">
                {(Array.isArray(inspectedSkill.bound_tools)
                  ? inspectedSkill.bound_tools
                  : []
                ).map((t: string) => (
                  <Code key={t} size="1">
                    {t}
                  </Code>
                ))}
              </Flex>
              <TextArea
                rows={13}
                readOnly
                className="studio-mono"
                value={cleanMultiline(
                  inspectedSkill.instructions_md ||
                    inspectedSkill.instructions_preview ||
                    inspectedSkill.description ||
                    '',
                )}
              />
              <Flex justify="end">
                <Dialog.Close>
                  <Button variant="soft" color="gray" type="button">
                    关闭
                  </Button>
                </Dialog.Close>
              </Flex>
            </Flex>
          )}
        </Dialog.Content>
      </Dialog.Root>

      {/* ======================================================================= */}
      {/* DIALOG 5: 双模执行 Skill (传统流水线模式 / Agent 智能模式)               */}
      {/* ======================================================================= */}
      <Dialog.Root open={runSkillOpen} onOpenChange={setRunSkillOpen}>
        <Dialog.Content maxWidth="660px">
          <Dialog.Title>
            运行技能：{cleanText(runningSkillTarget?.display_name || runningSkillTarget?.name || '')}
          </Dialog.Title>
          <Dialog.Description size="2" color="gray">
            支持在「传统流水线模式（确定性顺序逐步串联）」与「Agent 智能模式（ReAct 动态规划）」间无缝切换。
          </Dialog.Description>

          <Flex direction="column" gap="3" mt="3">
            <Flex justify="between" align="center" wrap="wrap" gap="2">
              <Text size="2" weight="medium">
                执行引擎模式
              </Text>
              <SegmentedControl.Root
                value={skillRunMode}
                onValueChange={(v) => setSkillRunMode(v as 'traditional' | 'agent')}
                size="1"
              >
                <SegmentedControl.Item value="traditional">传统流水线模式</SegmentedControl.Item>
                <SegmentedControl.Item value="agent">Agent 智能模式</SegmentedControl.Item>
              </SegmentedControl.Root>
            </Flex>

            <div className="studio-grid-2">
              <Flex direction="column" gap="1">
                <Text size="1" weight="medium" color="gray">
                  目标主题 / 输入命题
                </Text>
                <TextField.Root
                  value={skillRunTopic}
                  onChange={(e) => setSkillRunTopic(e.target.value)}
                  placeholder="输入创作主题..."
                />
              </Flex>
              <Flex direction="column" gap="1">
                <Text size="1" weight="medium" color="gray">
                  首发目标平台
                </Text>
                <Select.Root value={skillRunPlatform} onValueChange={setSkillRunPlatform}>
                  <Select.Trigger />
                  <Select.Content>
                    <Select.Item value="wechat_mp">微信公众号</Select.Item>
                    <Select.Item value="xiaohongshu">小红书</Select.Item>
                    <Select.Item value="douyin">抖音</Select.Item>
                    <Select.Item value="bilibili">哔哩哔哩 B站</Select.Item>
                    <Select.Item value="wechat_channels">微信视频号</Select.Item>
                  </Select.Content>
                </Select.Root>
              </Flex>
            </div>

            {skillRunResult && (
              <Flex direction="column" gap="2">
                <Flex justify="between" align="center">
                  <Badge color="green" variant="soft">
                    执行完成 · {skillRunResult.duration_ms ?? 0} ms
                  </Badge>
                  <Text size="1" color="gray" className="studio-mono">
                    {Array.isArray(skillRunResult.tool_traces)
                      ? `${skillRunResult.tool_traces.length} 步工具`
                      : ''}
                  </Text>
                </Flex>

                {Array.isArray(skillRunResult.deliverables) &&
                  skillRunResult.deliverables.length > 0 && (
                    <DeliverableActions
                      deliverables={skillRunResult.deliverables}
                      onNavigate={(v, d) => {
                        setRunSkillOpen(false);
                        handleDeliverableNavigate(v, d);
                      }}
                    />
                  )}

                <TextArea
                  rows={8}
                  readOnly
                  value={cleanMultiline(
                    skillRunResult.reply_markdown ||
                      skillRunResult.summary_markdown ||
                      JSON.stringify(skillRunResult, null, 2),
                  )}
                />
              </Flex>
            )}

            <Flex justify="end" gap="2">
              <Dialog.Close>
                <Button variant="soft" color="gray" type="button">
                  关闭
                </Button>
              </Dialog.Close>
              <Button
                type="button"
                disabled={skillRunBusy}
                onClick={() => void handleExecuteSkill()}
                style={{ backgroundColor: '#09090B', color: '#FFFFFF', cursor: 'pointer' }}
              >
                <Activity size={13} />
                {skillRunBusy
                  ? '正在执行技能...'
                  : skillRunMode === 'agent'
                    ? '以 Agent 智能模式运行'
                    : '以传统流水线模式运行'}
              </Button>
            </Flex>
          </Flex>
        </Dialog.Content>
      </Dialog.Root>
    </section>
  );
}

export default AgentStudioPage;
