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
  Card,
  Code,
  Dialog,
  Flex,
  Heading,
  ScrollArea,
  SegmentedControl,
  Select,
  Separator,
  Switch,
  Table,
  Tabs,
  Text,
  TextArea,
  TextField,
} from '@radix-ui/themes';
import {
  Activity,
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
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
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

/* ---------------- Super Agent 1+6 Canonical Roster Fallback & Custom Flow Nodes ---------------- */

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
    bound_tools: ['rank_aihot_signals', 'query_hot_trends', 'crawl_platform_trends', 'extract_clean_webpage'],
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
    bound_tools: ['probe_video_url', 'harvest_video_ytdlp', 'search_broll_footage', 'slice_video_shots'],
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
    bound_tools: ['create_trinity_benchmark_campaign', 'run_storm_topic_research', 'disassemble_viral_article', 'audit_content_originality'],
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
    bound_tools: ['craft_wechat_masterpiece', 'write_deep_article', 'render_wechat_inline_html', 'render_comparison_bar_chart', 'slice_xhs_social_cards'],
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
    bound_tools: ['import_to_omnicut_nle', 'craft_douyin_short_video', 'craft_bilibili_long_video', 'produce_dual_host_podcast', 'export_jianying_pro_draft'],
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
    bound_tools: ['generate_ab_ctr_titles', 'validate_five_platform_compliance', 'package_omnimedia_publish_bundle', 'schedule_content_calendar'],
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
  const borderColor = isRunning
    ? '#18181B'
    : isCompleted
      ? '#16A34A'
      : data.selected
        ? '#52525B'
        : '#D4D4D8';

  return (
    <div
      style={{
        width: 248,
        background: '#FFFFFF',
        border: `1.5px solid ${borderColor}`,
        borderRadius: 10,
        padding: '12px 14px',
        boxShadow: isRunning
          ? '0 0 0 3px rgba(24, 24, 27, 0.08), 0 4px 14px rgba(15, 23, 42, 0.06)'
          : '0 2px 8px rgba(15, 23, 42, 0.04)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
          <div
            style={{
              width: 30,
              height: 30,
              borderRadius: 7,
              background: '#18181B',
              color: '#FAFAFA',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Network size={15} strokeWidth={1.8} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontSize: 13,
                fontWeight: 600,
                color: '#18181B',
                lineHeight: 1.25,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {data.title}
            </div>
            <div style={{ fontSize: 11, color: '#71717A', marginTop: 2 }}>{data.subtitle}</div>
          </div>
        </div>
        <span
          style={{
            width: 7,
            height: 7,
            borderRadius: '50%',
            background: isCompleted ? '#16A34A' : isRunning ? '#18181B' : '#A1A1AA',
            flexShrink: 0,
          }}
        />
      </div>

      <div
        style={{
          marginTop: 10,
          paddingTop: 8,
          borderTop: '1px solid #F4F4F5',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: 11,
          color: '#52525B',
        }}
      >
        <span style={{ fontFamily: 'var(--studio-font-mono)' }}>1+6 DAG Supervisor</span>
        <span
          style={{
            padding: '1px 6px',
            borderRadius: 4,
            background: isCompleted ? '#DCFCE7' : '#F4F4F5',
            color: isCompleted ? '#15803D' : '#3F3F46',
            fontWeight: 500,
          }}
        >
          {isRunning ? '调度中' : isCompleted ? '已签发' : data.engineBadge || 'Ready'}
        </span>
      </div>

      <Handle
        type="source"
        position={Position.Right}
        style={{
          width: 8,
          height: 8,
          background: '#18181B',
          border: '2px solid #FFFFFF',
        }}
      />
    </div>
  );
}

function SpecialistFlowNode({ data }: NodeProps<SuperFlowNode>) {
  const IconComp = SPECIALIST_ICONS[data.agentId] || Cpu;
  const isRunning = data.state === 'running';
  const isCompleted = data.state === 'completed';
  const borderColor = isRunning
    ? '#18181B'
    : isCompleted
      ? '#16A34A'
      : data.selected
        ? '#52525B'
        : '#E4E4E7';

  return (
    <div
      style={{
        width: 238,
        background: '#FFFFFF',
        border: `1px solid ${borderColor}`,
        borderRadius: 10,
        padding: '10px 12px',
        boxShadow: isRunning
          ? '0 0 0 3px rgba(24, 24, 27, 0.07)'
          : isCompleted
            ? '0 0 0 2px rgba(22, 163, 74, 0.12)'
            : '0 1px 4px rgba(15, 23, 42, 0.03)',
      }}
    >
      <Handle
        type="target"
        position={Position.Left}
        style={{
          width: 7,
          height: 7,
          background: isCompleted ? '#16A34A' : '#71717A',
          border: '2px solid #FFFFFF',
        }}
      />

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <div
            style={{
              width: 28,
              height: 28,
              borderRadius: 6,
              background: '#F4F4F5',
              border: '1px solid #E4E4E7',
              color: '#18181B',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <IconComp size={14} strokeWidth={1.75} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600, color: '#18181B', lineHeight: 1.2 }}>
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
                maxWidth: 150,
              }}
            >
              {data.subtitle}
            </div>
          </div>
        </div>

        <span
          style={{
            width: 6,
            height: 6,
            borderRadius: '50%',
            background: isCompleted ? '#16A34A' : isRunning ? '#18181B' : '#D4D4D8',
            flexShrink: 0,
          }}
        />
      </div>

      <div
        style={{
          marginTop: 8,
          display: 'flex',
          flexWrap: 'wrap',
          gap: 4,
        }}
      >
        {(data.connectorLabels || []).slice(0, 2).map((lbl) => (
          <span
            key={lbl}
            style={{
              fontSize: 10,
              padding: '1px 5px',
              borderRadius: 4,
              background: '#FAFAFA',
              border: '1px solid #E4E4E7',
              color: '#52525B',
              whiteSpace: 'nowrap',
            }}
          >
            {lbl}
          </span>
        ))}
        <span
          style={{
            fontSize: 10,
            padding: '1px 5px',
            borderRadius: 4,
            background: '#F4F4F5',
            color: '#3F3F46',
            fontFamily: 'var(--studio-font-mono)',
          }}
        >
          {data.toolCount} tools
        </span>
      </div>

      {(isRunning || isCompleted) && (
        <div
          style={{
            marginTop: 7,
            paddingTop: 6,
            borderTop: '1px solid #F4F4F5',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: 10.5,
            color: isCompleted ? '#15803D' : '#18181B',
            fontFamily: 'var(--studio-font-mono)',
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
          background: '#A1A1AA',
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
  all: '全部分类',
  signal_ingestion: '情报与热点',
  media_harvesting: '素材与B-Roll',
  research_replication: '调研与拆解',
  editorial_visuals: '图文与图表',
  av_nle_production: '播客视频与剪映',
  scheduling_distribution: '标题排期与分发',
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
              borderRadius: 6,
              border: '1px solid #E4E4E7',
              background: '#FAFAFA',
              fontSize: 12,
            }}
          >
            <CheckCircle2 size={13} color="#16A34A" />
            <span style={{ color: '#18181B', fontWeight: 500 }}>{label}</span>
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
                  border: '1px solid #D4D4D8',
                  background: '#FFFFFF',
                  borderRadius: 4,
                  padding: '2px 6px',
                  fontSize: 11,
                  color: '#18181B',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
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
  const navigateTo = useStudioStore((s) => s.navigateTo);
  const setActiveArticleId = useStudioStore((s) => s.setActiveArticleId);
  const setActiveVideoId = useStudioStore((s) => s.setActiveVideoId);
  const setActiveDossier = useStudioStore((s) => s.setActiveDossier);
  const refreshOverview = useStudioStore((s) => s.refreshOverview);

  const [tab, setTab] = useState<string>(
    typeof viewPayload?.tab === 'string' ? viewPayload.tab : 'super',
  );

  // Architecture summary & shared catalogs
  const [summary, setSummary] = useState<Record<string, any> | null>(null);
  const [rosterPayload, setRosterPayload] = useState<Record<string, any> | null>(null);
  const [allTools, setAllTools] = useState<Array<Record<string, any>>>([]);
  const [skills, setSkills] = useState<Array<Record<string, any>>>([]);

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

  // Tab 2: ReAct Chat & Session Sidebar
  const [sessions, setSessions] = useState<Array<Record<string, any>>>([]);
  const [activeSessionId, setActiveSessionId] = useState<string>('');
  const [chatMessages, setChatMessages] = useState<Array<Record<string, any>>>([]);
  const [chatInput, setChatInput] = useState<string>('');
  const [chatSkill, setChatSkill] = useState<string>('none');
  const [chatMaxSteps, setChatMaxSteps] = useState<string>('5');
  const [chatBusy, setChatBusy] = useState<boolean>(false);
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>({});

  // Tab 3: Atomic Tool Registry (48 Tools), Direct Invoke Modal & MCP Manifest Modal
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
    const [sumRes, rosRes, toolsRes, skillsRes, sessRes] = await Promise.all([
      api.agent.summary().catch(() => null),
      api.agent.superRoster().catch(() => null),
      api.agent.tools({ include_schema: true }).catch(() => null),
      api.agent.skills({ include_instructions: false }).catch(() => null),
      api.agent.sessions(30).catch(() => null),
    ]);
    if (sumRes && typeof sumRes === 'object') setSummary(sumRes);
    if (rosRes && typeof rosRes === 'object') setRosterPayload(rosRes);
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

  /* ---------------- Super Agent 1+6 React Flow Nodes & Edges ---------------- */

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
    const raw = Array.isArray(rosterPayload?.mission_profiles) ? rosterPayload.mission_profiles : [];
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
        name: '全矩阵旗舰战役 (6 大专职子 Agent 全员协同)',
        sub_agents: CANONICAL_SPECIALISTS.map((s) => s.id),
      },
      {
        id: 'flagship_trinity',
        name: '一源三端精品战役 (对标立项 + 公众号 + 抖音 9:16 + B站 16:9)',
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
      position: { x: 24, y: 162 },
      data: {
        agentId: 'omni_super_agent',
        title: 'OmniSuperAgent 总控总编',
        subtitle: 'Chief Media Officer Supervisor',
        engineBadge: engineMode.includes('live_llm') ? 'Live LLM' : 'Planner',
        toolCount: allTools.length || Number(rosterPayload?.total_tools || 48),
        connectorLabels: ['16 OSS Giants'],
        state: supState,
        selected: selectedAgentId === 'omni_super_agent',
      },
    };

    // 2 balanced columns of 3 specialist nodes (Upstream Intelligence/Research -> Downstream Production/Matrix)
    const positions: Array<{ x: number; y: number }> = [
      { x: 356, y: 20 },
      { x: 356, y: 162 },
      { x: 356, y: 304 },
      { x: 676, y: 20 },
      { x: 676, y: 162 },
      { x: 676, y: 304 },
    ];

    const subNodes: SuperFlowNode[] = specialists.slice(0, 6).map((sp, idx) => {
      const deleg = delegationByAgentId.get(sp.id);
      let nodeState: NodeRunState = 'idle';
      if (missionBusy && activeProfileAgentIds.has(sp.id)) {
        nodeState = 'running';
      } else if (deleg) {
        nodeState = 'completed';
      }
      const pos = positions[idx] || { x: 360 + (idx % 2) * 310, y: 30 + Math.floor(idx / 2) * 140 };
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
          deliverableCount: deleg && Array.isArray(deleg.deliverables) ? deleg.deliverables.length : undefined,
          selected: selectedAgentId === sp.id,
        },
      };
    });

    return [supNode, ...subNodes];
  }, [
    activeProfileAgentIds,
    allTools.length,
    delegationByAgentId,
    missionBusy,
    missionResult,
    rosterPayload,
    selectedAgentId,
    specialists,
    summary,
  ]);

  const flowEdges = useMemo<Edge[]>(() => {
    const edges: Edge[] = [];
    // Direct hierarchical dispatch edges from OmniSuperAgent to all 6 Specialist Sub-Agents
    specialists.slice(0, 6).forEach((sp) => {
      const isCompleted = delegationByAgentId.has(sp.id);
      const isRunning = missionBusy && activeProfileAgentIds.has(sp.id);
      const stroke = isCompleted ? '#16A34A' : isRunning ? '#18181B' : '#CBD5E1';
      edges.push({
        id: `sup-to-${sp.id}`,
        source: 'omni_super_agent',
        target: sp.id,
        type: 'smoothstep',
        animated: isRunning,
        style: {
          stroke,
          strokeWidth: isCompleted || isRunning ? 1.75 : 1.2,
        },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: stroke,
          width: 14,
          height: 14,
        },
      });
    });

    // Subtle pipeline handoff edges from Stage 1-3 column to Stage 4-6 column
    const pipelinePairs: Array<[string, string]> = [
      ['signal_scout', 'editorial_director'],
      ['footage_harvester', 'av_nle_producer'],
      ['viral_strategist', 'growth_publisher'],
    ];
    for (const [src, tgt] of pipelinePairs) {
      const bothDone = delegationByAgentId.has(src) && delegationByAgentId.has(tgt);
      edges.push({
        id: `pipe-${src}-${tgt}`,
        source: src,
        target: tgt,
        type: 'smoothstep',
        animated: missionBusy && activeProfileAgentIds.has(src) && activeProfileAgentIds.has(tgt),
        style: {
          stroke: bothDone ? '#16A34A' : '#E4E4E7',
          strokeWidth: 1.1,
          strokeDasharray: bothDone ? undefined : '4 4',
        },
      });
    }
    return edges;
  }, [activeProfileAgentIds, delegationByAgentId, missionBusy, specialists]);

  const selectedInspectorMeta = useMemo(() => {
    if (selectedAgentId === 'omni_super_agent') {
      return {
        title: 'OmniSuperAgent 总控总编',
        role: 'Chief Media Officer & Hierarchical Multi-Agent Supervisor',
        description: cleanText(
          rosterPayload?.supervisor?.description ||
            '统一调度 6 大专职子智能体、原子生产工具注册表与 16 个旗舰开源引擎接入点，完成跨模态拆解、路由执行与终审签发。',
        ),
        tools: specialists.flatMap((s) => s.bound_tools).slice(0, 12),
        connectors: ['Dify', 'n8n', 'MCP', 'Stanford STORM', 'ComfyUI', 'pyJianYingDraft', 'Postiz'],
      };
    }
    const found = specialists.find((s) => s.id === selectedAgentId) || specialists[0];
    return {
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

  const toolCountLabel = allTools.length || 48;

  return (
    <section id="view-agent" className="studio-page" aria-label="Agent 编排">
      {/* Studio Header */}
      <div className="studio-header">
        <div className="studio-header-main">
          <h1 className="studio-title">
            <Bot size={18} strokeWidth={1.75} />
            <span>Agent 编排与原子工具工作室</span>
          </h1>
          <p className="studio-subtitle">
            1+6 分层多智能体拓扑调度、ReAct 工具调用对话、原子能力直调测试与 SKILL.md 双模技能运行时。
          </p>
        </div>
        <Flex gap="2" align="center" wrap="wrap">
          <Badge variant="surface" color="gray" className="studio-mono">
            Engine:{' '}
            {summary?.llm_configured ? `Live LLM (${summary.llm_model || 'OpenAI'})` : 'Smart Planner'}
          </Badge>
          <Badge variant="surface" color="gray" className="studio-mono">
            Tools {toolCountLabel}
          </Badge>
          <Badge variant="surface" color="gray" className="studio-mono">
            Skills {skills.length}
          </Badge>
          <Button
            size="1"
            variant="outline"
            color="gray"
            type="button"
            onClick={() => void loadWorkspaceData()}
          >
            <RefreshCw size={12} />
            刷新
          </Button>
        </Flex>
      </div>

      {/* 4 Crisp Dify-Grade Tabs */}
      <Tabs.Root value={tab} onValueChange={setTab}>
        <Tabs.List size="2">
          <Tabs.Trigger value="super">总控编排 (Super Agent 1+6 拓扑)</Tabs.Trigger>
          <Tabs.Trigger value="chat">对话执行 (ReAct Chat)</Tabs.Trigger>
          <Tabs.Trigger value="tools">原子工具注册表 ({toolCountLabel} Tools)</Tabs.Trigger>
          <Tabs.Trigger value="skills">Skill 技能库 (SKILL.md)</Tabs.Trigger>
        </Tabs.List>

        {/* ===================================================================== */}
        {/* TAB 1: 总控编排 (Super Agent 1+6 拓扑)                                */}
        {/* ===================================================================== */}
        <Tabs.Content value="super" style={{ paddingTop: 16 }}>
          <Flex direction="column" gap="4">
            {/* Interactive React Flow 1+6 Canvas + Node Inspector */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(0, 1fr) 310px',
                gap: 14,
                alignItems: 'stretch',
              }}
            >
              <div
                className="agent-flow-surface"
                style={{
                  height: 465,
                  border: '1px solid #E4E4E7',
                  borderRadius: 10,
                  background: '#FAFAFA',
                }}
              >
                <ReactFlow
                  nodes={flowNodes}
                  edges={flowEdges}
                  nodeTypes={SUPER_NODE_TYPES}
                  onNodeClick={(_, node) => setSelectedAgentId(node.id)}
                  fitView
                  fitViewOptions={{ padding: 0.16 }}
                  proOptions={{ hideAttribution: true }}
                >
                  <Background gap={18} size={1} color="#E4E4E7" />
                  <Controls showInteractive={false} />
                </ReactFlow>
              </div>

              {/* Right Node Inspector Card */}
              <Card size="2" style={{ border: '1px solid #E4E4E7' }}>
                <Flex direction="column" gap="3" style={{ height: '100%' }}>
                  <Flex justify="between" align="center">
                    <Badge variant="soft" color="gray">
                      节点检视器
                    </Badge>
                    <Text size="1" color="gray" className="studio-mono">
                      {selectedAgentId}
                    </Text>
                  </Flex>
                  <div>
                    <Heading size="3" style={{ color: '#18181B' }}>
                      {selectedInspectorMeta.title}
                    </Heading>
                    <Text size="1" color="gray" className="studio-mono">
                      {selectedInspectorMeta.role}
                    </Text>
                  </div>
                  <Text size="2" color="gray" style={{ lineHeight: 1.55 }}>
                    {selectedInspectorMeta.description}
                  </Text>

                  <Separator size="4" />

                  <div>
                    <Text size="1" weight="medium" color="gray">
                      联动开源引擎接入点
                    </Text>
                    <Flex gap="1" wrap="wrap" mt="1">
                      {selectedInspectorMeta.connectors.map((c) => (
                        <Badge key={c} variant="surface" color="gray" size="1">
                          {c}
                        </Badge>
                      ))}
                    </Flex>
                  </div>

                  <div>
                    <Text size="1" weight="medium" color="gray">
                      授权原子工具 ({selectedInspectorMeta.tools.length})
                    </Text>
                    <ScrollArea
                      type="auto"
                      scrollbars="vertical"
                      style={{ maxHeight: 135, marginTop: 6 }}
                    >
                      <Flex gap="1" wrap="wrap">
                        {selectedInspectorMeta.tools.map((t) => (
                          <Code key={t} size="1" color="gray">
                            {t}
                          </Code>
                        ))}
                      </Flex>
                    </ScrollArea>
                  </div>
                </Flex>
              </Card>
            </div>

            {/* Mission Command Bar + Preset Pills */}
            <Card size="2" style={{ border: '1px solid #E4E4E7' }}>
              <Flex direction="column" gap="3">
                <Flex justify="between" align="center" wrap="wrap" gap="3">
                  <Flex align="center" gap="3" wrap="wrap">
                    <Text size="2" weight="medium">
                      战役编组预设
                    </Text>
                    <Select.Root value={missionProfile} onValueChange={setMissionProfile}>
                      <Select.Trigger style={{ minWidth: 260 }} />
                      <Select.Content>
                        {missionProfiles.map((mp) => (
                          <Select.Item key={mp.id} value={mp.id}>
                            {mp.name}
                          </Select.Item>
                        ))}
                      </Select.Content>
                    </Select.Root>
                  </Flex>

                  <Flex align="center" gap="2">
                    <Switch
                      size="1"
                      checked={preferExternal}
                      onCheckedChange={setPreferExternal}
                    />
                    <Text size="1" color="gray">
                      优先路由已配置的外部开源接入点 (Auto-Hybrid)
                    </Text>
                  </Flex>
                </Flex>

                {/* Quick Mission Preset Pills */}
                <Flex gap="2" wrap="wrap">
                  {missionPresets.map((preset, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setMissionPrompt(preset)}
                      style={{
                        appearance: 'none',
                        border: '1px solid #E4E4E7',
                        background: missionPrompt === preset ? '#F4F4F5' : '#FFFFFF',
                        borderRadius: 999,
                        padding: '4px 11px',
                        fontSize: 11.5,
                        color: '#3F3F46',
                        cursor: 'pointer',
                        maxWidth: '100%',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                      title={preset}
                    >
                      {preset.length > 44 ? `${preset.slice(0, 44)}...` : preset}
                    </button>
                  ))}
                </Flex>

                {/* Prompt Input + #18181B 执行总控战役 Button */}
                <Flex gap="2" align="center" wrap="wrap">
                  <TextField.Root
                    style={{ flex: 1, minWidth: 280 }}
                    size="2"
                    placeholder="输入跨模态总控创作指令，总编将自动委派 6 大专职子智能体协同交付..."
                    value={missionPrompt}
                    onChange={(e) => setMissionPrompt(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !missionBusy) void handleRunSuperMission();
                    }}
                  />
                  <Button
                    size="2"
                    type="button"
                    disabled={missionBusy}
                    onClick={() => void handleRunSuperMission()}
                    style={{
                      backgroundColor: '#18181B',
                      color: '#FAFAFA',
                      cursor: missionBusy ? 'wait' : 'pointer',
                    }}
                  >
                    <Play size={14} />
                    {missionBusy ? '总控协同执行中...' : '执行总控战役'}
                  </Button>
                </Flex>
              </Flex>
            </Card>

            {/* Mission Output: Chief Editor Sign-Off Card + Delegation Trace Table + Clickable Deliverables */}
            {missionResult && (
              <Flex direction="column" gap="3">
                {/* Chief Editor Sign-off Card */}
                {missionResult.chief_editor_review && (
                  <Card size="2" style={{ border: '1px solid #E4E4E7', background: '#FAFAFA' }}>
                    <Flex direction="column" gap="2">
                      <Flex justify="between" align="center" wrap="wrap" gap="2">
                        <Flex align="center" gap="2">
                          <CheckCircle2 size={16} color="#16A34A" />
                          <Heading size="3">总编终审签发单</Heading>
                          <Badge variant="surface" color="gray" className="studio-mono">
                            评级 {cleanText(missionResult.chief_editor_review.tier || 'S')} ·{' '}
                            {missionResult.chief_editor_review.overall_score} 分
                          </Badge>
                        </Flex>
                        <Text size="1" color="gray" className="studio-mono">
                          会话 {missionResult.session_id} · 总耗时 {missionResult.duration_ms} ms
                        </Text>
                      </Flex>

                      <Text size="2" weight="medium" style={{ color: '#18181B' }}>
                        优选主标题：{cleanText(missionResult.chief_editor_review.winner_title)}
                        {missionResult.chief_editor_review.winner_ctr_score
                          ? ` (CTR 预测 ${missionResult.chief_editor_review.winner_ctr_score} 分)`
                          : ''}
                      </Text>
                      <Text size="2" color="gray">
                        {cleanText(missionResult.chief_editor_review.verdict)}
                      </Text>
                    </Flex>
                  </Card>
                )}

                {/* Clickable Deliverable Results */}
                {Array.isArray(missionResult.deliverables) &&
                  missionResult.deliverables.length > 0 && (
                    <Card size="2" style={{ border: '1px solid #E4E4E7' }}>
                      <Heading size="2" mb="2">
                        可跳转与下载交付资产 ({missionResult.deliverables.length})
                      </Heading>
                      <DeliverableActions
                        deliverables={missionResult.deliverables}
                        onNavigate={handleDeliverableNavigate}
                      />
                    </Card>
                  )}

                {/* Delegation Trace Table */}
                {Array.isArray(missionResult.sub_agent_delegations) &&
                  missionResult.sub_agent_delegations.length > 0 && (
                    <Card size="2" style={{ border: '1px solid #E4E4E7' }}>
                      <Heading size="2" mb="2">
                        专职子智能体委派与执行轨迹
                      </Heading>
                      <Table.Root variant="surface" size="1">
                        <Table.Header>
                          <Table.Row>
                            <Table.ColumnHeaderCell>#</Table.ColumnHeaderCell>
                            <Table.ColumnHeaderCell>专职子智能体</Table.ColumnHeaderCell>
                            <Table.ColumnHeaderCell>调用原子工具链</Table.ColumnHeaderCell>
                            <Table.ColumnHeaderCell>混合接入点路由</Table.ColumnHeaderCell>
                            <Table.ColumnHeaderCell>耗时</Table.ColumnHeaderCell>
                            <Table.ColumnHeaderCell>状态</Table.ColumnHeaderCell>
                          </Table.Row>
                        </Table.Header>
                        <Table.Body>
                          {missionResult.sub_agent_delegations.map((d: Record<string, any>) => (
                            <Table.Row key={String(d.sub_agent_id || d.order)}>
                              <Table.Cell className="studio-mono">{d.order}</Table.Cell>
                              <Table.Cell>
                                <Text weight="medium" size="2">
                                  {SHORT_NAME_OVERRIDES[String(d.sub_agent_id)] ||
                                    cleanText(d.sub_agent_name)}
                                </Text>
                              </Table.Cell>
                              <Table.Cell className="studio-mono">
                                {(Array.isArray(d.tools_called) ? d.tools_called : []).join(' -> ')}
                              </Table.Cell>
                              <Table.Cell>
                                <Flex gap="1" wrap="wrap">
                                  {(Array.isArray(d.connector_routings)
                                    ? d.connector_routings
                                    : []
                                  ).map((r: Record<string, any>, rIdx: number) => (
                                    <Badge
                                      key={rIdx}
                                      size="1"
                                      variant="soft"
                                      color={r.routed_via === 'remote_endpoint' ? 'green' : 'gray'}
                                    >
                                      {cleanText(r.name)} (
                                      {r.routed_via === 'remote_endpoint' ? '远程' : '内置'})
                                    </Badge>
                                  ))}
                                </Flex>
                              </Table.Cell>
                              <Table.Cell className="studio-mono">{d.duration_ms} ms</Table.Cell>
                              <Table.Cell>
                                <Badge
                                  size="1"
                                  variant="soft"
                                  color={d.ok ? 'green' : 'gray'}
                                >
                                  {d.ok ? '已交付' : '部分完成'}
                                </Badge>
                              </Table.Cell>
                            </Table.Row>
                          ))}
                        </Table.Body>
                      </Table.Root>
                    </Card>
                  )}
              </Flex>
            )}
          </Flex>
        </Tabs.Content>

        {/* ===================================================================== */}
        {/* TAB 2: 对话执行 (ReAct Chat)                                          */}
        {/* ===================================================================== */}
        <Tabs.Content value="chat" style={{ paddingTop: 16 }}>
          <div className="studio-split-sidebar">
            {/* Session Sidebar */}
            <Card size="2" style={{ border: '1px solid #E4E4E7' }}>
              <Flex direction="column" gap="3">
                <Flex justify="between" align="center">
                  <Heading size="2">对话会话 ({sessions.length})</Heading>
                  <Button
                    size="1"
                    variant="outline"
                    color="gray"
                    type="button"
                    onClick={() => void handleCreateSession()}
                  >
                    <Plus size={12} />
                    新建会话
                  </Button>
                </Flex>

                <Flex direction="column" gap="1">
                  <Text size="1" color="gray">
                    绑定技能 SOP (可选)
                  </Text>
                  <Select.Root value={chatSkill} onValueChange={setChatSkill}>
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
                </Flex>

                <Flex direction="column" gap="1">
                  <Text size="1" color="gray">
                    最大 ReAct 步数
                  </Text>
                  <Select.Root value={chatMaxSteps} onValueChange={setChatMaxSteps}>
                    <Select.Trigger />
                    <Select.Content>
                      <Select.Item value="3">3 步 (快速交付)</Select.Item>
                      <Select.Item value="5">5 步 (标准多步编排)</Select.Item>
                      <Select.Item value="7">7 步 (深度全链路)</Select.Item>
                    </Select.Content>
                  </Select.Root>
                </Flex>

                <Separator size="4" />

                <ScrollArea type="auto" scrollbars="vertical" style={{ maxHeight: 420 }}>
                  <Flex direction="column" gap="2">
                    {sessions.length === 0 ? (
                      <Text size="2" color="gray">
                        暂无历史会话，发送首条指令将自动创建持久化会话。
                      </Text>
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
                              borderRadius: 6,
                              border: `1px solid ${active ? '#18181B' : '#E4E4E7'}`,
                              background: active ? '#F4F4F5' : '#FFFFFF',
                              cursor: 'pointer',
                            }}
                          >
                            <div
                              style={{
                                fontSize: 12.5,
                                fontWeight: active ? 600 : 500,
                                color: '#18181B',
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }}
                            >
                              {cleanText(sess.title || sid)}
                            </div>
                            <div
                              style={{
                                marginTop: 4,
                                display: 'flex',
                                justifyContent: 'space-between',
                                fontSize: 11,
                                color: '#71717A',
                                fontFamily: 'var(--studio-font-mono)',
                              }}
                            >
                              <span>{sess.tool_call_count ?? 0} calls</span>
                              <span>{fmtDate(sess.updated_at || sess.created_at)}</span>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </Flex>
                </ScrollArea>
              </Flex>
            </Card>

            {/* Right Conversational ReAct Stage */}
            <Card size="2" style={{ border: '1px solid #E4E4E7' }}>
              <Flex direction="column" gap="3">
                <Flex justify="between" align="center" wrap="wrap" gap="2">
                  <Flex align="center" gap="2">
                    <MessageSquare size={15} />
                    <Heading size="3">ReAct 工具调用对话流</Heading>
                  </Flex>
                  {activeSessionId && (
                    <Code size="1" color="gray">
                      {activeSessionId}
                    </Code>
                  )}
                </Flex>

                {/* Quick Starter Pills */}
                <Flex gap="2" wrap="wrap">
                  {chatQuickPrompts.map((qp, idx) => (
                    <button
                      key={idx}
                      type="button"
                      disabled={chatBusy}
                      onClick={() => void handleSendChat(qp)}
                      style={{
                        appearance: 'none',
                        border: '1px solid #E4E4E7',
                        background: '#FAFAFA',
                        borderRadius: 999,
                        padding: '3px 10px',
                        fontSize: 11.5,
                        color: '#3F3F46',
                        cursor: 'pointer',
                      }}
                    >
                      {qp.length > 38 ? `${qp.slice(0, 38)}...` : qp}
                    </button>
                  ))}
                </Flex>

                {/* Conversation Transcript + Expandable Tool Call Trace Cards */}
                <ScrollArea
                  type="auto"
                  scrollbars="vertical"
                  style={{
                    height: 430,
                    border: '1px solid #E4E4E7',
                    borderRadius: 8,
                    padding: 12,
                    background: '#FAFAFA',
                  }}
                >
                  <Flex direction="column" gap="3">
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
                              padding: '10px 12px',
                              borderRadius: 8,
                              border: '1px solid #E4E4E7',
                              background: isUser ? '#F4F4F5' : '#FFFFFF',
                            }}
                          >
                            <Flex justify="between" align="center" mb="1">
                              <Badge
                                size="1"
                                variant={isUser ? 'solid' : 'surface'}
                                color="gray"
                              >
                                {isUser ? '创作者指令' : 'ReAct Agent'}
                              </Badge>
                              {msg.created_at && (
                                <Text size="1" color="gray" className="studio-mono">
                                  {fmtDate(msg.created_at)}
                                </Text>
                              )}
                            </Flex>

                            {/* Expandable Step-by-Step Tool Call Trace Cards */}
                            {traces.length > 0 && (
                              <Flex direction="column" gap="2" my="2">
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
                                        border: '1px solid #E4E4E7',
                                        borderRadius: 6,
                                        background: '#FAFAFA',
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
                                          padding: '7px 10px',
                                          display: 'flex',
                                          alignItems: 'center',
                                          justifyContent: 'space-between',
                                          gap: 8,
                                          cursor: 'pointer',
                                          textAlign: 'left',
                                        }}
                                      >
                                        <Flex align="center" gap="2" wrap="wrap">
                                          {isExpanded ? (
                                            <ChevronDown size={13} />
                                          ) : (
                                            <ChevronRight size={13} />
                                          )}
                                          <span
                                            style={{
                                              width: 6,
                                              height: 6,
                                              borderRadius: '50%',
                                              background:
                                                tr.ok === false ? '#DC2626' : '#16A34A',
                                            }}
                                          />
                                          <Text size="1" weight="medium">
                                            Step {tr.step || tIdx + 1} ·{' '}
                                            {cleanText(tr.display_name || tr.label || tr.tool_name)}
                                          </Text>
                                          <Code size="1" color="gray">
                                            {String(tr.tool_name || '')}
                                          </Code>
                                        </Flex>
                                        <Text size="1" color="gray" className="studio-mono">
                                          {tr.duration_ms ?? 0} ms
                                        </Text>
                                      </button>

                                      {isExpanded && (
                                        <div
                                          style={{
                                            padding: '8px 10px',
                                            borderTop: '1px solid #E4E4E7',
                                            background: '#FFFFFF',
                                            fontSize: 12,
                                          }}
                                        >
                                          {tr.thought && (
                                            <Text size="1" color="gray" as="div" mb="2">
                                              规划依据：{cleanText(tr.thought)}
                                            </Text>
                                          )}
                                          <Text size="1" weight="medium" color="gray" as="div">
                                            调用参数 (JSON Arguments)
                                          </Text>
                                          <pre
                                            className="studio-mono"
                                            style={{
                                              margin: '4px 0 8px',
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
                              </Flex>
                            )}

                            {/* Message Body */}
                            <pre
                              style={{
                                margin: 0,
                                whiteSpace: 'pre-wrap',
                                wordBreak: 'break-word',
                                fontFamily: 'inherit',
                                fontSize: 13,
                                lineHeight: 1.6,
                                color: '#18181B',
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
                  </Flex>
                </ScrollArea>

                {/* Chat Input Row */}
                <Flex gap="2" align="center">
                  <TextField.Root
                    style={{ flex: 1 }}
                    size="2"
                    placeholder="输入自然语言指令，例如：围绕本地大模型部署生成对比图、A/B 标题并排入日历..."
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !chatBusy) void handleSendChat();
                    }}
                  />
                  <Button
                    size="2"
                    type="button"
                    disabled={chatBusy}
                    onClick={() => void handleSendChat()}
                    style={{
                      backgroundColor: '#18181B',
                      color: '#FAFAFA',
                      cursor: chatBusy ? 'wait' : 'pointer',
                    }}
                  >
                    <Send size={14} />
                    {chatBusy ? '执行中...' : '发送指令'}
                  </Button>
                </Flex>
              </Flex>
            </Card>
          </div>
        </Tabs.Content>

        {/* ===================================================================== */}
        {/* TAB 3: 原子工具注册表 (48 Tools)                                       */}
        {/* ===================================================================== */}
        <Tabs.Content value="tools" style={{ paddingTop: 16 }}>
          <Flex direction="column" gap="3">
            <Card size="2" style={{ border: '1px solid #E4E4E7' }}>
              <Flex justify="between" align="center" wrap="wrap" gap="3">
                <SegmentedControl.Root
                  value={toolCategory}
                  onValueChange={setToolCategory}
                  size="1"
                >
                  {Object.entries(TOOL_CATEGORY_LABELS).map(([k, label]) => (
                    <SegmentedControl.Item key={k} value={k}>
                      {label}
                    </SegmentedControl.Item>
                  ))}
                </SegmentedControl.Root>

                <Flex gap="2" align="center" wrap="wrap">
                  <TextField.Root
                    size="2"
                    placeholder="检索工具名 / 描述 / 模块..."
                    value={toolSearch}
                    onChange={(e) => setToolSearch(e.target.value)}
                    style={{ minWidth: 220 }}
                  >
                    <TextField.Slot>
                      <Search size={13} />
                    </TextField.Slot>
                  </TextField.Root>
                  <Button
                    size="2"
                    variant="outline"
                    color="gray"
                    type="button"
                    onClick={() => void handleOpenMcpManifest()}
                  >
                    <FileCode2 size={14} />
                    导出 OpenAI / MCP Manifest
                  </Button>
                </Flex>
              </Flex>
            </Card>

            <Card size="2" style={{ border: '1px solid #E4E4E7' }}>
              <Table.Root variant="surface" size="1">
                <Table.Header>
                  <Table.Row>
                    <Table.ColumnHeaderCell>工具标识与名称</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>领域分类</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>所属模块</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>能力契约说明</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>操作</Table.ColumnHeaderCell>
                  </Table.Row>
                </Table.Header>
                <Table.Body>
                  {filteredTools.map((tool) => {
                    const targetStudio = resolveStudioView(tool.traditional_view);
                    return (
                      <Table.Row key={String(tool.name)}>
                        <Table.Cell>
                          <Flex direction="column" gap="1">
                            <Flex align="center" gap="1">
                              <Wrench size={12} />
                              <Code size="1" color="gray">
                                {String(tool.name)}
                              </Code>
                            </Flex>
                            <Text size="1" weight="medium">
                              {cleanText(tool.display_name || tool.name)}
                            </Text>
                          </Flex>
                        </Table.Cell>
                        <Table.Cell>
                          <Badge variant="soft" color="gray" size="1">
                            {cleanText(
                              tool.category_label ||
                                TOOL_CATEGORY_LABELS[String(tool.category)] ||
                                tool.category,
                            )}
                          </Badge>
                        </Table.Cell>
                        <Table.Cell className="studio-mono">
                          <Text size="1" color="gray">
                            {String(tool.package_name || 'core')}
                          </Text>
                        </Table.Cell>
                        <Table.Cell style={{ maxWidth: 420 }}>
                          <Text size="1" color="gray">
                            {cleanText(tool.description)}
                          </Text>
                        </Table.Cell>
                        <Table.Cell>
                          <Flex gap="2" wrap="nowrap">
                            <Button
                              size="1"
                              variant="surface"
                              color="gray"
                              type="button"
                              onClick={() => openToolInvokeModal(tool)}
                            >
                              <Terminal size={12} />
                              传统直调测试
                            </Button>
                            {targetStudio && (
                              <Button
                                size="1"
                                variant="outline"
                                color="gray"
                                type="button"
                                onClick={() =>
                                  navigateTo(targetStudio, {
                                    topic: activeTopic || undefined,
                                  })
                                }
                              >
                                <ArrowUpRight size={12} />
                                跳转传统视图
                              </Button>
                            )}
                          </Flex>
                        </Table.Cell>
                      </Table.Row>
                    );
                  })}
                </Table.Body>
              </Table.Root>
            </Card>
          </Flex>
        </Tabs.Content>

        {/* ===================================================================== */}
        {/* TAB 4: Skill 技能库 (SKILL.md)                                         */}
        {/* ===================================================================== */}
        <Tabs.Content value="skills" style={{ paddingTop: 16 }}>
          <Flex direction="column" gap="3">
            <Card size="2" style={{ border: '1px solid #E4E4E7' }}>
              <Flex justify="between" align="center" wrap="wrap" gap="3">
                <SegmentedControl.Root
                  value={skillSourceFilter}
                  onValueChange={setSkillSourceFilter}
                  size="1"
                >
                  <SegmentedControl.Item value="all">
                    全部技能 ({skills.length})
                  </SegmentedControl.Item>
                  <SegmentedControl.Item value="creator_builtin">
                    内置创作技能
                  </SegmentedControl.Item>
                  <SegmentedControl.Item value="khazix_industry">
                    khazix-skills 方法论
                  </SegmentedControl.Item>
                  <SegmentedControl.Item value="user_custom">
                    自定义 SKILL.md
                  </SegmentedControl.Item>
                </SegmentedControl.Root>

                <Button
                  size="2"
                  type="button"
                  onClick={() => setCreateSkillOpen(true)}
                  style={{ backgroundColor: '#18181B', color: '#FAFAFA', cursor: 'pointer' }}
                >
                  <Plus size={14} />
                  新建 SKILL.md 技能
                </Button>
              </Flex>
            </Card>

            <div className="studio-grid-2">
              {filteredSkills.map((sk) => {
                const sourceLabel =
                  sk.source_type === 'khazix_industry'
                    ? 'khazix-skills'
                    : sk.source_type === 'user_custom'
                      ? '自定义 SKILL.md'
                      : '内置创作技能';
                const boundTools = Array.isArray(sk.bound_tools) ? sk.bound_tools : [];

                return (
                  <Card key={String(sk.name)} size="2" style={{ border: '1px solid #E4E4E7' }}>
                    <Flex direction="column" gap="3">
                      <Flex justify="between" align="start" gap="2">
                        <div>
                          <Heading size="3">{cleanText(sk.display_name || sk.name)}</Heading>
                          <Code size="1" color="gray">
                            {String(sk.name)}
                          </Code>
                        </div>
                        <Flex gap="1" align="center">
                          <Badge variant="surface" color="gray" size="1">
                            {sourceLabel}
                          </Badge>
                          {sk.source_type === 'user_custom' && (
                            <Button
                              size="1"
                              variant="ghost"
                              color="red"
                              type="button"
                              onClick={() => void handleDeleteSkill(String(sk.name))}
                            >
                              <Trash2 size={12} />
                            </Button>
                          )}
                        </Flex>
                      </Flex>

                      <Text size="2" color="gray" style={{ lineHeight: 1.55 }}>
                        {cleanText(sk.description)}
                      </Text>

                      <Flex gap="1" wrap="wrap">
                        {boundTools.slice(0, 5).map((bt: string) => (
                          <Badge key={bt} variant="soft" color="gray" size="1" className="studio-mono">
                            {bt}
                          </Badge>
                        ))}
                        {boundTools.length > 5 && (
                          <Badge variant="soft" color="gray" size="1">
                            +{boundTools.length - 5}
                          </Badge>
                        )}
                      </Flex>

                      <Separator size="4" />

                      <Flex justify="between" align="center" wrap="wrap" gap="2">
                        <Button
                          size="1"
                          variant="ghost"
                          color="gray"
                          type="button"
                          onClick={() => void handleInspectSkill(sk)}
                        >
                          <FileCode2 size={12} />
                          查看 SKILL.md
                        </Button>

                        <Flex gap="2">
                          <Button
                            size="1"
                            variant="outline"
                            color="gray"
                            type="button"
                            onClick={() => openRunSkillModal(sk, 'traditional')}
                          >
                            <Layers size={12} />
                            传统流水线模式
                          </Button>
                          <Button
                            size="1"
                            type="button"
                            onClick={() => openRunSkillModal(sk, 'agent')}
                            style={{
                              backgroundColor: '#18181B',
                              color: '#FAFAFA',
                              cursor: 'pointer',
                            }}
                          >
                            <Sparkles size={12} />
                            Agent 智能模式
                          </Button>
                        </Flex>
                      </Flex>
                    </Flex>
                  </Card>
                );
              })}
            </div>
          </Flex>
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
                  style={{ backgroundColor: '#18181B', color: '#FAFAFA', cursor: 'pointer' }}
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
                  style={{ backgroundColor: '#18181B', color: '#FAFAFA', cursor: 'pointer' }}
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
                style={{ backgroundColor: '#18181B', color: '#FAFAFA', cursor: 'pointer' }}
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
                style={{ backgroundColor: '#18181B', color: '#FAFAFA', cursor: 'pointer' }}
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
