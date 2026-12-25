import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Button,
  Dialog,
  Flex,
  ScrollArea,
  Select,
  Text,
  TextField,
  Tooltip,
} from '@radix-ui/themes';
import {
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  AtSign,
  Bot,
  BrainCircuit,
  ChevronDown,
  ChevronRight,
  Columns2,
  Database,
  ExternalLink,
  FileText,
  Loader2,
  Lock,
  Minimize2,
  Package,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  buildLiveUiContext,
  COPILOT_STUDIO_CHIPS,
  resolveStudioKey,
  TOOL_TO_STUDIO_MAP,
} from './copilotCatalog';
import {
  CANONICAL_ONTOLOGY_DOMAINS,
  CANONICAL_ONTOLOGY_ENTITIES,
  getAutoPageEntityRef,
  HARNESS_DRIVER_LABELS,
  HARNESS_DRIVER_OPTIONS,
  HARNESS_PERMISSION_OPTIONS,
  loadEntityInstancesWithFallback,
  normalizeOntologyOverview,
  resolveEntityRefNavigation,
  syncActiveEntityRefToStore,
} from './ontologyHarnessCatalog';
import { STUDIO_ICONS } from '@/components/layout/studioIcons';
import { api, fmtDate } from '@/lib/api';
import { safeUrl, stripEmojis } from '@/lib/runtime';
import { STUDIO_LABELS, useStudioStore } from '@/store/useStudioStore';
import type {
  AgentUiEffects,
  OntologyDomainSpec,
  OntologyEntityInstance,
  OntologyEntitySpec,
  StudioKey,
} from '@/types/models';

export type CopilotEngineMode = 'react' | 'super';

interface CopilotToolTrace {
  step?: number;
  tool_name: string;
  display_name?: string;
  thought?: string;
  arguments?: Record<string, unknown>;
  result?: unknown;
  result_summary?: string;
  duration_ms?: number;
  ok?: boolean;
  blocked?: boolean;
  view?: string;
  traditional_view?: string;
  deliverables?: Array<Record<string, unknown>>;
}

interface ResolvedEntityPill {
  ref: string;
  entity_key?: string;
  instance_id?: string | number;
  title?: string;
  studio_view?: string;
}

interface CopilotChatTurn {
  id: string;
  role: 'user' | 'assistant';
  engine: CopilotEngineMode;
  content: string;
  created_at: string;
  duration_ms?: number;
  context_studio?: StudioKey;
  entity_refs?: string[];
  executed_driver?: string;
  requested_driver?: string;
  fallback_used?: boolean;
  permission_mode?: string;
  slash_command?: string;
  thinking_trace?: string[];
  plan_steps?: Array<Record<string, unknown>>;
  resolved_entities?: ResolvedEntityPill[];
  tool_traces?: CopilotToolTrace[];
  deliverables?: Array<Record<string, unknown>>;
  ui_effects?: AgentUiEffects | null;
}

const STRICT_EMOJI_RE = /(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}|\uFE0F|\u200D)+/gu;

function cleanInlineText(val: unknown): string {
  if (val === null || val === undefined) return '';
  return stripEmojis(String(val).replace(STRICT_EMOJI_RE, ''))
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function cleanMultilineText(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val)
    .split('\n')
    .map((ln) =>
      ln
        .replace(STRICT_EMOJI_RE, '')
        .replace(/[ \t]{2,}/g, ' ')
        .trimEnd(),
    )
    .join('\n')
    .trim();
}

const COMPACT_DRIVER_LABELS: Record<string, string> = {
  auto: 'Auto',
  claude_agent_sdk: 'Claude SDK',
  deepseek_harness: 'DeepSeek dsh',
  universal_openai_mcp: 'OpenAI+MCP',
  local_deterministic: 'Local',
};

const COMPACT_PERMISSION_LABELS: Record<string, string> = {
  auto_approve: '自动',
  workspace_write: '读写',
  read_only: '只读',
};

const EXTRA_FOURTH_STUDIO_CHIP: Partial<Record<StudioKey, string>> = {
  calendar: '将当前完稿资产自动排入本周黄金档日历',
  connectors: '生成标准 MCP 与 Claude SDK 进程内桥接配置',
  publisher: '一键派发五端合规发布作业单并同步日历状态',
  radar: '从最新热榜筛选高潜命题并直接建立一源三端战役',
  aihot: '将高分 AI 情报聚类转化为公众号深文选题立项',
  replicator: '用硬核实测人设反同质化改写当前拆解样本',
  extractor: '提取当前视频纯净人声音轨与时间轴双语字幕',
  video: '为当前视频工程批量渲染 16:9 / 9:16 / 3:4 三比例封面',
  autopilot: '检视最近一次全链路批处理产物并同步至分发中心',
  agent: '查询 6 大业务域实时实体实例并检查 1:1 工具对齐率',
  settings: '检视本地 SQLite WAL 数据表状态与混合模型路由策略',
};

const SCOPED_COPILOT_CSS = `
#ai-copilot-drawer.ai-copilot-drawer {
  position: sticky;
  top: 8px;
  height: calc(100vh - 16px);
  margin: 8px 8px 8px 0;
  border-radius: 14px;
  border: none;
  border-left: none;
  background: #FFFFFF;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04), 0 0 0 1px rgba(15, 23, 42, 0.06), 0 12px 28px -12px rgba(15, 23, 42, 0.06);
  overflow: hidden;
  flex-shrink: 0;
  z-index: 25;
  transition:
    width 220ms cubic-bezier(0.16, 1, 0.3, 1),
    margin 180ms cubic-bezier(0.16, 1, 0.3, 1),
    opacity 150ms ease,
    box-shadow 180ms ease;
}

#ai-copilot-drawer.ai-copilot-drawer.is-open.is-normal {
  width: 390px;
}

#ai-copilot-drawer.ai-copilot-drawer.is-open.is-wide {
  width: 520px;
}

#ai-copilot-drawer.ai-copilot-drawer.is-closed {
  width: 0 !important;
  margin: 0 !important;
  box-shadow: none !important;
  border: none !important;
  opacity: 0;
  pointer-events: none;
}

#ai-copilot-drawer .ai-copilot-inner {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: #FFFFFF;
  min-width: 0;
}

#ai-copilot-drawer.is-normal .ai-copilot-inner {
  min-width: 390px;
}

#ai-copilot-drawer.is-wide .ai-copilot-inner {
  min-width: 520px;
}

@media (max-width: 900px) {
  #ai-copilot-drawer.ai-copilot-drawer.is-open {
    position: fixed;
    right: 8px;
    top: 8px;
    bottom: 8px;
    margin: 0;
    width: min(420px, calc(100vw - 16px)) !important;
    height: calc(100vh - 16px);
    z-index: 45;
    box-shadow: 0 24px 48px -12px rgba(15, 23, 42, 0.2), 0 0 0 1px rgba(15, 23, 42, 0.08);
  }
  #ai-copilot-drawer .ai-copilot-inner {
    min-width: 0 !important;
  }
}

#ai-copilot-drawer .manus-header-icon-btn {
  appearance: none;
  border: none;
  background: transparent;
  width: 26px;
  height: 26px;
  border-radius: 7px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #71717A;
  cursor: pointer;
  padding: 0;
  transition: background-color 120ms ease, color 120ms ease;
}

#ai-copilot-drawer .manus-header-icon-btn:hover {
  background: #F4F4F5;
  color: #09090B;
}

#ai-copilot-drawer .manus-header-icon-btn.is-active {
  background: #F4F4F5;
  color: #09090B;
}

#ai-copilot-drawer .copilot-chip-btn {
  appearance: none;
  width: 100%;
  border: 1px solid rgba(15, 23, 42, 0.06);
  background: #FAFAFA;
  border-radius: 10px;
  padding: 9.5px 12px;
  font-family: inherit;
  font-size: 12.5px;
  line-height: 1.45;
  color: #27272A;
  cursor: pointer;
  text-align: left;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease, transform 140ms ease;
}

#ai-copilot-drawer .copilot-chip-btn:hover:not(:disabled) {
  background: #F4F4F5;
  border-color: rgba(15, 23, 42, 0.11);
  color: #09090B;
}

#ai-copilot-drawer .copilot-chip-btn .manus-prompt-arrow {
  color: #A1A1AA;
  flex-shrink: 0;
  transition: transform 140ms ease, color 140ms ease;
}

#ai-copilot-drawer .copilot-chip-btn:hover:not(:disabled) .manus-prompt-arrow {
  color: #09090B;
  transform: translateX(2px);
}

#ai-copilot-drawer .manus-trace-pill {
  background: #F8FAFC;
  border-radius: 8px;
  border: 1px solid rgba(15, 23, 42, 0.05);
  transition: background-color 130ms ease, border-color 130ms ease;
}

#ai-copilot-drawer .manus-trace-pill:hover {
  background: #F1F5F9;
  border-color: rgba(15, 23, 42, 0.09);
}

#ai-copilot-drawer .manus-artifact-card {
  border-radius: 10px;
  background: #F8FAFC;
  border: 1px solid rgba(15, 23, 42, 0.06);
  padding: 8px 10px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  transition: background-color 140ms ease, border-color 140ms ease, box-shadow 140ms ease;
}

#ai-copilot-drawer .manus-artifact-card:hover {
  background: #F1F5F9;
  border-color: rgba(15, 23, 42, 0.11);
  box-shadow: 0 2px 8px -2px rgba(15, 23, 42, 0.05);
}

#ai-copilot-drawer #copilot-composer-box {
  border-radius: 16px;
  background: #FFFFFF;
  box-shadow: 0 6px 24px -4px rgba(15, 23, 42, 0.08), 0 0 0 1px rgba(15, 23, 42, 0.08);
  padding: 8px 10px 8px 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  transition: box-shadow 160ms ease;
}

#ai-copilot-drawer #copilot-composer-box:focus-within {
  box-shadow: 0 8px 28px -4px rgba(15, 23, 42, 0.11), 0 0 0 1.5px rgba(9, 9, 11, 0.18);
}

#ai-copilot-drawer #copilot-prompt-input {
  width: 100%;
  outline: none;
  border: none;
  box-shadow: none;
  background: transparent;
  resize: none;
  font-family: inherit;
  font-size: 13px;
  line-height: 1.55;
  color: #09090B;
  padding: 2px 0;
  margin: 0;
  min-height: 40px;
  max-height: 136px;
  overflow-y: auto;
}

#ai-copilot-drawer #copilot-prompt-input::placeholder {
  color: #A1A1AA;
}

#ai-copilot-drawer .manus-ghost-pill {
  appearance: none;
  border: none;
  background: transparent;
  color: #71717A;
  border-radius: 999px;
  height: 22px;
  padding: 0 7px;
  font-size: 11px;
  font-family: var(--studio-font-mono);
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  cursor: pointer;
  transition: background-color 120ms ease, color 120ms ease;
}

#ai-copilot-drawer .manus-ghost-pill:hover:not(:disabled) {
  background: #F4F4F5;
  color: #09090B;
}

#ai-copilot-drawer .manus-ghost-pill.is-active {
  background: #09090B;
  color: #FFFFFF;
}

#ai-copilot-drawer .manus-micro-select {
  box-sizing: border-box !important;
  margin: 0 !important;
  height: 22px !important;
  padding: 0 7px !important;
  border-radius: 999px !important;
  background: #F4F4F5 !important;
  border: none !important;
  box-shadow: none !important;
  font-size: 11px !important;
  font-weight: 500 !important;
  color: #52525B !important;
  gap: 3px !important;
  cursor: pointer;
  transition: background-color 120ms ease, color 120ms ease;
}

#ai-copilot-drawer .manus-micro-select:hover {
  background: #E4E4E7 !important;
  color: #09090B !important;
}

#ai-copilot-drawer .manus-micro-select.is-readonly {
  background: #FEF3C7 !important;
  color: #B45309 !important;
}

#ai-copilot-drawer .manus-micro-select .rt-SelectIcon {
  width: 9px;
  height: 9px;
  opacity: 0.65;
}

#ai-copilot-drawer .manus-quick-strip {
  display: flex;
  align-items: center;
  gap: 5px;
  overflow-x: auto;
  scrollbar-width: none;
  padding-bottom: 6px;
}

#ai-copilot-drawer .manus-quick-strip::-webkit-scrollbar {
  display: none;
}

@keyframes manusSpin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

#ai-copilot-drawer .manus-spin {
  animation: manusSpin 0.9s linear infinite;
}
`;

/* ============================================================================
 * Pure-React Safe Editorial Markdown Renderer (Headings, Lists, Bold, Code, Tables, @Entity:ID)
 * ============================================================================ */

const INLINE_TOKEN_RE =
  /(`[^`\n]+`|\*\*[^*\n]+\*\*|\[[^\]]+\]\([^)\s]+\)|@[A-Z][A-Za-z0-9_]*:[A-Za-z0-9_-]+)/g;

function renderInlineMarkdown(
  text: string,
  onEntityClick?: (ref: string) => void,
  keyPrefix = 'inl',
): ReactNode[] {
  if (!text) return [];
  const parts = text.split(INLINE_TOKEN_RE);
  const nodes: ReactNode[] = [];

  parts.forEach((part, idx) => {
    if (!part) return;
    const key = `${keyPrefix}-${idx}`;

    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      nodes.push(
        <code
          key={key}
          className="studio-mono"
          style={{
            background: '#F4F4F5',
            color: '#09090B',
            padding: '1px 5px',
            borderRadius: 4,
            fontSize: '0.9em',
          }}
        >
          {part.slice(1, -1)}
        </code>,
      );
      return;
    }

    if (part.startsWith('**') && part.endsWith('**') && part.length >= 4) {
      nodes.push(
        <strong key={key} style={{ fontWeight: 600, color: '#09090B' }}>
          {renderInlineMarkdown(part.slice(2, -2), onEntityClick, `${key}-b`)}
        </strong>,
      );
      return;
    }

    if (part.startsWith('[') && part.includes('](') && part.endsWith(')')) {
      const sep = part.indexOf('](');
      const label = part.slice(1, sep);
      const rawUrl = part.slice(sep + 2, -1);
      const href = safeUrl(rawUrl);
      if (href !== '#') {
        nodes.push(
          <a
            key={key}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              color: '#09090B',
              textDecoration: 'underline',
              textUnderlineOffset: 2,
              fontWeight: 500,
            }}
          >
            {label}
          </a>,
        );
      } else {
        nodes.push(<Fragment key={key}>{label}</Fragment>);
      }
      return;
    }

    if (/^@[A-Z][A-Za-z0-9_]*:[A-Za-z0-9_-]+$/.test(part)) {
      nodes.push(
        <button
          key={key}
          type="button"
          onClick={() => onEntityClick?.(part)}
          className="studio-mono"
          style={{
            appearance: 'none',
            border: 'none',
            background: '#F4F4F5',
            color: '#09090B',
            borderRadius: 5,
            padding: '1px 5px',
            fontSize: '0.88em',
            fontWeight: 500,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            verticalAlign: 'baseline',
          }}
          title={`定位实例 ${part}`}
        >
          {part}
        </button>,
      );
      return;
    }

    nodes.push(<Fragment key={key}>{part}</Fragment>);
  });

  return nodes;
}

function splitMarkdownTableCells(row: string): string[] {
  const trimmed = row.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((c) => c.trim());
}

function EditorialMarkdown({
  content,
  onEntityClick,
}: {
  content: string;
  onEntityClick?: (ref: string) => void;
}) {
  const blocks = useMemo(() => {
    const cleaned = cleanMultilineText(content);
    if (!cleaned) return [];
    const lines = cleaned.split('\n');
    const out: ReactNode[] = [];
    let i = 0;

    while (i < lines.length) {
      const rawLine = lines[i];
      const trimmed = rawLine.trim();

      if (!trimmed) {
        i += 1;
        continue;
      }

      // 1. Fenced Code Block
      if (trimmed.startsWith('```')) {
        const codeLines: string[] = [];
        i += 1;
        while (i < lines.length && !lines[i].trim().startsWith('```')) {
          codeLines.push(lines[i]);
          i += 1;
        }
        if (i < lines.length) i += 1;
        out.push(
          <pre
            key={`code-${i}`}
            className="studio-mono"
            style={{
              margin: '4px 0',
              padding: '8px 10px',
              borderRadius: 8,
              background: '#F8FAFC',
              border: '1px solid rgba(15, 23, 42, 0.06)',
              fontSize: 11.5,
              lineHeight: 1.5,
              color: '#18181B',
              overflowX: 'auto',
            }}
          >
            <code>{codeLines.join('\n')}</code>
          </pre>,
        );
        continue;
      }

      // 2. Markdown Table Block
      if (
        trimmed.includes('|') &&
        i + 1 < lines.length &&
        /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1].trim())
      ) {
        const headers = splitMarkdownTableCells(trimmed);
        i += 2;
        const rows: string[][] = [];
        while (i < lines.length && lines[i].trim().includes('|')) {
          rows.push(splitMarkdownTableCells(lines[i]));
          i += 1;
        }
        out.push(
          <div
            key={`tbl-${i}`}
            style={{
              margin: '4px 0',
              borderRadius: 8,
              border: '1px solid rgba(15, 23, 42, 0.07)',
              overflowX: 'auto',
              background: '#FFFFFF',
            }}
          >
            <table
              style={{
                width: '100%',
                borderCollapse: 'collapse',
                fontSize: 11.5,
                lineHeight: 1.45,
              }}
            >
              <thead>
                <tr style={{ background: '#F8FAFC', borderBottom: '1px solid rgba(15, 23, 42, 0.06)' }}>
                  {headers.map((h, hIdx) => (
                    <th
                      key={`th-${hIdx}`}
                      style={{
                        padding: '5px 8px',
                        textAlign: 'left',
                        fontWeight: 600,
                        color: '#3F3F46',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {renderInlineMarkdown(h, onEntityClick, `th-${i}-${hIdx}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, rIdx) => (
                  <tr
                    key={`tr-${rIdx}`}
                    style={{
                      borderTop: rIdx === 0 ? 'none' : '1px solid rgba(15, 23, 42, 0.045)',
                    }}
                  >
                    {r.map((cell, cIdx) => (
                      <td
                        key={`td-${cIdx}`}
                        style={{
                          padding: '5px 8px',
                          color: '#27272A',
                          verticalAlign: 'top',
                        }}
                      >
                        {renderInlineMarkdown(cell, onEntityClick, `td-${i}-${rIdx}-${cIdx}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>,
        );
        continue;
      }

      // 3. Heading (# .. ####)
      const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        const headingText = headingMatch[2].replace(/\s+#+\s*$/, '').trim();
        out.push(
          <div
            key={`hd-${i}`}
            style={{
              fontSize: level <= 2 ? 14 : level === 3 ? 13.25 : 12.5,
              fontWeight: 650,
              letterSpacing: '-0.01em',
              color: '#09090B',
              lineHeight: 1.4,
              marginTop: out.length === 0 ? 0 : 6,
              marginBottom: 1,
            }}
          >
            {renderInlineMarkdown(headingText, onEntityClick, `hd-${i}`)}
          </div>,
        );
        i += 1;
        continue;
      }

      // 4. Horizontal Rule
      if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
        out.push(
          <div
            key={`hr-${i}`}
            style={{
              height: 1,
              background: 'rgba(15, 23, 42, 0.06)',
              margin: '4px 0',
            }}
          />,
        );
        i += 1;
        continue;
      }

      // 5. Standalone Markdown Image ![alt](url)
      const imgMatch = trimmed.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
      if (imgMatch) {
        const alt = cleanInlineText(imgMatch[1]);
        const src = safeUrl(imgMatch[2]);
        if (src !== '#') {
          out.push(
            <div key={`img-${i}`} style={{ margin: '4px 0' }}>
              <img
                src={src}
                alt={alt || '生成图表预览'}
                style={{
                  maxWidth: '100%',
                  height: 'auto',
                  borderRadius: 8,
                  border: '1px solid rgba(15, 23, 42, 0.07)',
                  display: 'block',
                }}
              />
            </div>,
          );
        }
        i += 1;
        continue;
      }

      // 6. Blockquote
      if (trimmed.startsWith('>')) {
        const quoteLines: string[] = [];
        while (i < lines.length && lines[i].trim().startsWith('>')) {
          quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
          i += 1;
        }
        out.push(
          <div
            key={`qt-${i}`}
            style={{
              borderLeft: '2px solid #D4D4D8',
              paddingLeft: 10,
              margin: '3px 0',
              color: '#52525B',
              fontSize: 12.5,
              lineHeight: 1.55,
            }}
          >
            {quoteLines.map((ql, qIdx) => (
              <div key={`ql-${qIdx}`}>
                {renderInlineMarkdown(ql, onEntityClick, `qt-${i}-${qIdx}`)}
              </div>
            ))}
          </div>,
        );
        continue;
      }

      // 7. Unordered List (- / * / •)
      if (/^\s*[-*•]\s+/.test(rawLine)) {
        const items: string[] = [];
        while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*[-*•]\s+/, '').trim());
          i += 1;
        }
        out.push(
          <div
            key={`ul-${i}`}
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
              margin: '2px 0',
            }}
          >
            {items.map((item, idx) => (
              <div
                key={`uli-${idx}`}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 8,
                  fontSize: 13,
                  lineHeight: 1.58,
                  color: '#27272A',
                }}
              >
                <span
                  style={{
                    width: 4.5,
                    height: 4.5,
                    borderRadius: '50%',
                    background: '#A1A1AA',
                    marginTop: 8,
                    flexShrink: 0,
                  }}
                />
                <span style={{ minWidth: 0, flex: 1 }}>
                  {renderInlineMarkdown(item, onEntityClick, `uli-${i}-${idx}`)}
                </span>
              </div>
            ))}
          </div>,
        );
        continue;
      }

      // 8. Ordered List (1. / 1))
      if (/^\s*\d+[.)]\s+/.test(rawLine)) {
        const items: Array<{ num: string; text: string }> = [];
        while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
          const m = lines[i].match(/^\s*(\d+)[.)]\s+(.+)$/);
          if (m) {
            items.push({ num: m[1], text: m[2].trim() });
          }
          i += 1;
        }
        out.push(
          <div
            key={`ol-${i}`}
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
              margin: '2px 0',
            }}
          >
            {items.map((item, idx) => (
              <div
                key={`oli-${idx}`}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 7,
                  fontSize: 13,
                  lineHeight: 1.58,
                  color: '#27272A',
                }}
              >
                <span
                  className="studio-mono"
                  style={{
                    fontSize: 11.5,
                    color: '#71717A',
                    fontWeight: 500,
                    minWidth: 16,
                    marginTop: 1.5,
                    flexShrink: 0,
                  }}
                >
                  {item.num}.
                </span>
                <span style={{ minWidth: 0, flex: 1 }}>
                  {renderInlineMarkdown(item.text, onEntityClick, `oli-${i}-${idx}`)}
                </span>
              </div>
            ))}
          </div>,
        );
        continue;
      }

      // 9. Standard Editorial Paragraph
      const paraLines: string[] = [];
      while (
        i < lines.length &&
        lines[i].trim() !== '' &&
        !lines[i].trim().startsWith('```') &&
        !lines[i].trim().startsWith('#') &&
        !lines[i].trim().startsWith('>') &&
        !/^(?:-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim()) &&
        !/^!\[([^\]]*)\]\(([^)]+)\)$/.test(lines[i].trim()) &&
        !/^\s*[-*•]\s+/.test(lines[i]) &&
        !/^\s*\d+[.)]\s+/.test(lines[i]) &&
        !(
          lines[i].trim().includes('|') &&
          i + 1 < lines.length &&
          /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1].trim())
        )
      ) {
        paraLines.push(lines[i].trim());
        i += 1;
      }

      if (paraLines.length > 0) {
        out.push(
          <p
            key={`p-${i}`}
            style={{
              margin: 0,
              fontSize: 13,
              lineHeight: 1.62,
              color: '#18181B',
              wordBreak: 'break-word',
            }}
          >
            {paraLines.map((pl, pIdx) => (
              <Fragment key={`pl-${pIdx}`}>
                {pIdx > 0 && <br />}
                {renderInlineMarkdown(pl, onEntityClick, `pl-${i}-${pIdx}`)}
              </Fragment>
            ))}
          </p>,
        );
      } else {
        i += 1;
      }
    }

    return out;
  }, [content, onEntityClick]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {blocks}
    </div>
  );
}

/* ============================================================================
 * Main Right-Side Conversational Agent Workspace (Manus / Claude / Cursor / v0)
 * ============================================================================ */

export function AiCopilotDrawer() {
  const copilotOpen = useStudioStore((s) => s.copilotOpen);
  const activeStudio = useStudioStore((s) => s.activeStudio);
  const activeTopic = useStudioStore((s) => s.activeTopic);
  const activeCampaignId = useStudioStore((s) => s.activeCampaignId);
  const activeArticleId = useStudioStore((s) => s.activeArticleId);
  const activeNleProjectId = useStudioStore((s) => s.activeNleProjectId);
  const activeVideoId = useStudioStore((s) => s.activeVideoId);
  const activeAssetId = useStudioStore((s) => s.activeAssetId);
  const activeDossierId = useStudioStore((s) => s.activeDossierId);
  const copilotQueuedPrompt = useStudioStore((s) => s.copilotQueuedPrompt);
  const copilotEntityRefs = useStudioStore((s) => s.copilotEntityRefs);
  const harnessDriver = useStudioStore((s) => s.harnessDriver);
  const harnessPermissionMode = useStudioStore((s) => s.harnessPermissionMode);

  const setCopilotOpen = useStudioStore((s) => s.setCopilotOpen);
  const setHarnessDriver = useStudioStore((s) => s.setHarnessDriver);
  const setHarnessPermissionMode = useStudioStore((s) => s.setHarnessPermissionMode);
  const addCopilotEntityRef = useStudioStore((s) => s.addCopilotEntityRef);
  const removeCopilotEntityRef = useStudioStore((s) => s.removeCopilotEntityRef);
  const clearCopilotEntityRefs = useStudioStore((s) => s.clearCopilotEntityRefs);
  const clearCopilotQueuedPrompt = useStudioStore((s) => s.clearCopilotQueuedPrompt);
  const navigateTo = useStudioStore((s) => s.navigateTo);
  const setActiveCampaignId = useStudioStore((s) => s.setActiveCampaignId);
  const setActiveArticleId = useStudioStore((s) => s.setActiveArticleId);
  const setActiveNleProjectId = useStudioStore((s) => s.setActiveNleProjectId);
  const setActiveVideoId = useStudioStore((s) => s.setActiveVideoId);
  const setActiveAssetId = useStudioStore((s) => s.setActiveAssetId);
  const setActiveDossier = useStudioStore((s) => s.setActiveDossier);
  const bumpSyncVersion = useStudioStore((s) => s.bumpSyncVersion);
  const refreshOverview = useStudioStore((s) => s.refreshOverview);

  const [isWide, setIsWide] = useState<boolean>(false);
  const [engine, setEngine] = useState<CopilotEngineMode>('react');
  const [sessionId, setSessionId] = useState<string>('');
  const [toolCount, setToolCount] = useState<number>(67);
  const [turns, setTurns] = useState<CopilotChatTurn[]>([]);
  const [input, setInput] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);
  const [includeAutoRef, setIncludeAutoRef] = useState<boolean>(true);
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>({});
  const [expandedThinking, setExpandedThinking] = useState<Record<string, boolean>>({});

  // @Entity:Instance 3-Level Picker Modal State (6 Domains -> 16 Entities -> Live Instances)
  const [pickerOpen, setPickerOpen] = useState<boolean>(false);
  const [ontDomains, setOntDomains] = useState<OntologyDomainSpec[]>(CANONICAL_ONTOLOGY_DOMAINS);
  const [ontEntities, setOntEntities] = useState<OntologyEntitySpec[]>(CANONICAL_ONTOLOGY_ENTITIES);
  const [pickerDomainKey, setPickerDomainKey] = useState<string>('campaign_research_domain');
  const [pickerEntityKey, setPickerEntityKey] = useState<string>('TrinityCampaign');
  const [pickerQuery, setPickerQuery] = useState<string>('');
  const [pickerInstances, setPickerInstances] = useState<OntologyEntityInstance[]>([]);
  const [pickerLoading, setPickerLoading] = useState<boolean>(false);

  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const lastHandledQueueIdRef = useRef<number>(0);

  useEffect(() => {
    void api.agent
      .tools({ include_schema: false })
      .then((res) => {
        const count = Number(res?.count ?? (Array.isArray(res?.tools) ? res.tools.length : 0));
        if (count >= 64) {
          setToolCount(count);
        }
      })
      .catch(() => null);

    void api.harness
      .architecture()
      .then((arch) => {
        if (arch?.active_driver && typeof arch.active_driver === 'string') {
          setHarnessDriver(arch.active_driver);
        }
        if (arch?.permission_mode && typeof arch.permission_mode === 'string') {
          setHarnessPermissionMode(arch.permission_mode);
        }
      })
      .catch(() => null);
  }, [setHarnessDriver, setHarnessPermissionMode]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [turns, busy]);

  // Auto-size borderless composer textarea smoothly up to 136px
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 40), 136)}px`;
  }, [input]);

  const ActiveStudioIcon = STUDIO_ICONS[activeStudio] || Bot;

  const promptCards = useMemo(() => {
    const base = [...(COPILOT_STUDIO_CHIPS[activeStudio] || COPILOT_STUDIO_CHIPS.trinity)];
    const extra = EXTRA_FOURTH_STUDIO_CHIP[activeStudio];
    if (base.length < 4 && extra && !base.includes(extra)) {
      base.push(extra);
    }
    return base.slice(0, 4);
  }, [activeStudio]);

  const autoPageRef = useMemo(
    () =>
      getAutoPageEntityRef({
        activeStudio,
        activeCampaignId,
        activeArticleId,
        activeNleProjectId,
        activeVideoId,
        activeAssetId,
        activeDossierId,
      }),
    [
      activeArticleId,
      activeAssetId,
      activeCampaignId,
      activeDossierId,
      activeNleProjectId,
      activeStudio,
      activeVideoId,
    ],
  );

  const effectiveEntityRefs = useMemo(() => {
    const set = new Set<string>();
    if (autoPageRef && includeAutoRef) {
      set.add(autoPageRef.ref);
    }
    for (const r of copilotEntityRefs) {
      if (r.trim()) set.add(r.trim());
    }
    return Array.from(set);
  }, [autoPageRef, copilotEntityRefs, includeAutoRef]);

  // Load 6-domain x 16-entity overview when picker opens
  useEffect(() => {
    if (!pickerOpen) return;
    void api.ontology
      .overview()
      .then((res) => {
        const norm = normalizeOntologyOverview(res);
        setOntDomains(norm.domains);
        setOntEntities(norm.entities);
      })
      .catch(() => null);
  }, [pickerOpen]);

  // Load live instances for the selected entity inside the @Entity:Instance picker
  useEffect(() => {
    if (!pickerOpen || !pickerEntityKey) return;
    let cancelled = false;
    setPickerLoading(true);
    void loadEntityInstancesWithFallback(pickerEntityKey, pickerQuery, 25)
      .then((rows) => {
        if (!cancelled) setPickerInstances(rows);
      })
      .finally(() => {
        if (!cancelled) setPickerLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [pickerEntityKey, pickerOpen, pickerQuery]);

  const domainEntitiesInPicker = useMemo(
    () => ontEntities.filter((e) => e.domain_key === pickerDomainKey),
    [ontEntities, pickerDomainKey],
  );

  const handleDriverChange = (nextDriver: string) => {
    setHarnessDriver(nextDriver);
    void api.harness
      .saveConfig({
        driver_id: nextDriver,
        permission_mode: harnessPermissionMode,
      })
      .catch(() => null);
  };

  const handlePermissionChange = (nextPerm: string) => {
    setHarnessPermissionMode(nextPerm);
    void api.harness
      .saveConfig({
        driver_id: harnessDriver,
        permission_mode: nextPerm,
      })
      .catch(() => null);
  };

  const handleAttachInstanceRef = (ref: string, insertIntoInput = false) => {
    addCopilotEntityRef(ref, false);
    syncActiveEntityRefToStore(ref);
    if (insertIntoInput) {
      setInput((prev) => (prev.includes(ref) ? prev : `${ref} ${prev}`.trimStart()));
    }
    toast.success(`已绑定实例引用 ${ref}`);
    setPickerOpen(false);
  };

  const handleJumpEntityRef = useCallback(
    (ref: string) => {
      const nav = resolveEntityRefNavigation(ref);
      if (!nav) return;
      syncActiveEntityRefToStore(ref);
      const idVal = nav.instanceId !== 'latest' ? nav.instanceId : undefined;
      navigateTo(nav.studio, {
        campaign_id: nav.entityKey === 'TrinityCampaign' ? idVal : undefined,
        article_id: nav.entityKey === 'EditorialArticle' ? idVal : undefined,
        project_id:
          nav.entityKey === 'OmniCutTimeline' || nav.entityKey === 'VideoProject'
            ? idVal
            : undefined,
        asset_id:
          nav.entityKey === 'MediaAsset' || nav.entityKey === 'BrollClip' ? idVal : undefined,
        dossier_id: nav.entityKey === 'TopicDossier' ? idVal : undefined,
      });
    },
    [navigateTo],
  );

  const syncEntityIdsFromResponse = useCallback(
    (res: Record<string, any>) => {
      const effects: AgentUiEffects | undefined =
        res?.ui_effects && typeof res.ui_effects === 'object' ? res.ui_effects : undefined;
      const entityIds = effects?.entity_ids || {};

      if (entityIds.campaign_id) setActiveCampaignId(entityIds.campaign_id);
      if (entityIds.article_id) setActiveArticleId(entityIds.article_id);
      if (entityIds.nle_project_id) setActiveNleProjectId(entityIds.nle_project_id);
      if (entityIds.video_project_id) setActiveVideoId(entityIds.video_project_id);
      if (entityIds.asset_id) setActiveAssetId(entityIds.asset_id);
      if (entityIds.dossier_id) setActiveDossier(entityIds.dossier_id);

      const resolvedEnts = Array.isArray(res?.resolved_entities) ? res.resolved_entities : [];
      for (const ent of resolvedEnts) {
        if (ent?.ref) syncActiveEntityRefToStore(String(ent.ref));
      }

      const delivs = Array.isArray(res?.deliverables) ? res.deliverables : [];
      for (const d of delivs) {
        if (!d || typeof d !== 'object') continue;
        if (d.campaign_id) setActiveCampaignId(d.campaign_id);
        if (d.article_id || (d.kind === 'article' && d.entity_id)) {
          setActiveArticleId(d.article_id || d.entity_id);
        }
        if (d.nle_project_id || (d.view === 'omnicut' && d.entity_id)) {
          setActiveNleProjectId(d.nle_project_id || d.entity_id);
        }
        if (d.video_project_id) setActiveVideoId(d.video_project_id);
        if (d.asset_id || (d.kind === 'asset' && d.entity_id)) {
          setActiveAssetId(d.asset_id || d.entity_id);
        }
        if (d.kind === 'dossier' && d.entity_id) {
          setActiveDossier(d.entity_id, cleanInlineText(d.label || ''));
        }
      }

      const rawTraces = Array.isArray(res?.tool_traces)
        ? res.tool_traces
        : Array.isArray(res?.tool_calls)
          ? res.tool_calls
          : [];
      for (const tr of rawTraces) {
        const r = tr?.result && typeof tr.result === 'object' ? tr.result : null;
        if (!r) continue;
        if (r.campaign_id) setActiveCampaignId(r.campaign_id);
        if (r.article_id || r.article?.id) setActiveArticleId(r.article_id || r.article.id);
        if (r.nle_project_id || r.project?.id) {
          const targetView = TOOL_TO_STUDIO_MAP[String(tr.tool_name || tr.name || '')];
          if (targetView === 'omnicut' || r.nle_project_id) {
            setActiveNleProjectId(r.nle_project_id || r.project?.id);
          }
        }
      }
    },
    [
      setActiveArticleId,
      setActiveAssetId,
      setActiveCampaignId,
      setActiveDossier,
      setActiveNleProjectId,
      setActiveVideoId,
    ],
  );

  const handleNavigateTarget = useCallback(
    (targetView: StudioKey, extra?: Record<string, any>) => {
      const st = useStudioStore.getState();
      if (extra?.campaign_id) setActiveCampaignId(extra.campaign_id);
      if (extra?.article_id) setActiveArticleId(extra.article_id);
      if (extra?.nle_project_id) setActiveNleProjectId(extra.nle_project_id);
      if (extra?.video_project_id) setActiveVideoId(extra.video_project_id);
      if (extra?.asset_id) setActiveAssetId(extra.asset_id);

      navigateTo(targetView, {
        topic: st.activeTopic || undefined,
        campaign_id: extra?.campaign_id ?? st.activeCampaignId ?? undefined,
        article_id: extra?.article_id ?? st.activeArticleId ?? undefined,
        project_id:
          targetView === 'omnicut'
            ? (extra?.nle_project_id ?? extra?.project_id ?? st.activeNleProjectId ?? undefined)
            : (extra?.video_project_id ?? extra?.project_id ?? st.activeVideoId ?? undefined),
        asset_id: extra?.asset_id ?? st.activeAssetId ?? undefined,
        dossier_id:
          extra?.kind === 'dossier' ? extra.entity_id : (st.activeDossierId ?? undefined),
      });
    },
    [
      navigateTo,
      setActiveArticleId,
      setActiveAssetId,
      setActiveCampaignId,
      setActiveNleProjectId,
      setActiveVideoId,
    ],
  );

  const executeCopilotPrompt = useCallback(
    async (
      rawPrompt?: string,
      overrideEngine?: CopilotEngineMode,
      overrideRefs?: string[],
    ) => {
      const text = cleanInlineText(rawPrompt ?? input);
      if (!text || busy) return;

      const activeEngine = overrideEngine ?? engine;
      if (overrideEngine && overrideEngine !== engine) {
        setEngine(overrideEngine);
      }
      if (rawPrompt === undefined) {
        setInput('');
      }

      const uiContext = buildLiveUiContext();
      const refsToSend =
        Array.isArray(overrideRefs) && overrideRefs.length > 0
          ? Array.from(new Set([...effectiveEntityRefs, ...overrideRefs]))
          : effectiveEntityRefs;

      const userTurn: CopilotChatTurn = {
        id: `u-${Date.now()}`,
        role: 'user',
        engine: activeEngine,
        content: text,
        created_at: new Date().toISOString(),
        context_studio: uiContext.active_studio,
        entity_refs: refsToSend,
      };
      setTurns((prev) => [...prev, userTurn]);
      setBusy(true);

      const t0 = performance.now();
      try {
        let res: Record<string, any>;
        if (activeEngine === 'super') {
          res = await api.agent.superMission({
            prompt: text,
            deliverables_profile: 'full_omnimedia',
            prefer_external_connectors: true,
            session_id: sessionId || undefined,
          });
        } else {
          try {
            res = await api.harness.run({
              prompt: text,
              session_id: sessionId || undefined,
              driver_id: harnessDriver,
              permission_mode: harnessPermissionMode,
              max_turns: 6,
              ui_context: uiContext as unknown as Record<string, unknown>,
              entity_refs: refsToSend,
              allow_fallback: true,
            });
          } catch {
            res = await api.agent.chat({
              prompt: text,
              session_id: sessionId || undefined,
              max_steps: 6,
              ui_context: uiContext as unknown as Record<string, unknown>,
              harness_driver: harnessDriver,
              permission_mode: harnessPermissionMode,
              entity_refs: refsToSend,
            });
          }
        }

        const elapsed = Math.round(Number(res?.duration_ms ?? performance.now() - t0));
        if (res?.session_id) {
          setSessionId(String(res.session_id));
        }

        let normalizedTraces: CopilotToolTrace[] = [];
        const rawToolList =
          Array.isArray(res?.tool_calls) && res.tool_calls.length > 0
            ? res.tool_calls
            : Array.isArray(res?.tool_traces) && res.tool_traces.length > 0
              ? res.tool_traces
              : [];

        if (rawToolList.length > 0) {
          normalizedTraces = rawToolList.map((tr: Record<string, any>, idx: number) => ({
            step: Number(tr.step || idx + 1),
            tool_name: String(tr.tool_name || tr.name || 'tool_call'),
            display_name: cleanInlineText(tr.display_name || tr.label || tr.tool_name || tr.name || ''),
            thought: cleanInlineText(tr.thought || ''),
            arguments:
              tr.arguments && typeof tr.arguments === 'object'
                ? tr.arguments
                : tr.args && typeof tr.args === 'object'
                  ? tr.args
                  : {},
            result: tr.result ?? tr.output ?? tr.error ?? tr.result_summary ?? null,
            result_summary: cleanInlineText(tr.result_summary || tr.error || ''),
            duration_ms: Number(tr.duration_ms ?? 0),
            ok: tr.ok !== false && !tr.blocked,
            blocked: Boolean(tr.blocked),
            view: tr.view || tr.traditional_view,
            traditional_view: tr.traditional_view,
            deliverables: Array.isArray(tr.deliverables) ? tr.deliverables : [],
          }));
        } else if (Array.isArray(res?.sub_agent_delegations)) {
          let stepSeq = 1;
          for (const deleg of res.sub_agent_delegations) {
            const called = Array.isArray(deleg?.tools_called) ? deleg.tools_called : [];
            const perToolMs = called.length
              ? Math.max(1, Math.round(Number(deleg?.duration_ms || 0) / called.length))
              : Number(deleg?.duration_ms || 0);
            for (const tName of called) {
              normalizedTraces.push({
                step: stepSeq++,
                tool_name: String(tName),
                display_name: `${cleanInlineText(deleg.sub_agent_name || deleg.sub_agent_id)} -> ${String(tName)}`,
                arguments: { sub_agent_id: deleg.sub_agent_id },
                result: {
                  sub_agent: cleanInlineText(deleg.sub_agent_name || deleg.sub_agent_id),
                  deliverables_count: Array.isArray(deleg.deliverables)
                    ? deleg.deliverables.length
                    : 0,
                },
                duration_ms: perToolMs,
                ok: deleg.ok !== false,
                deliverables: Array.isArray(deleg.deliverables) ? deleg.deliverables : [],
              });
            }
          }
        }

        const thinkingTrace: string[] = Array.isArray(res?.thinking_trace)
          ? res.thinking_trace.map((t: unknown) => cleanMultilineText(t)).filter(Boolean)
          : [];
        const planSteps: Array<Record<string, unknown>> = Array.isArray(res?.plan_steps)
          ? res.plan_steps
          : [];

        const resolvedEntities: ResolvedEntityPill[] = Array.isArray(res?.resolved_entities)
          ? res.resolved_entities.map((ent: Record<string, any>) => ({
              ref: String(ent.ref || `@${ent.entity_key}:${ent.instance_id}`),
              entity_key: String(ent.entity_key || ''),
              instance_id: ent.instance_id,
              title: cleanInlineText(ent.title || ''),
              studio_view: String(ent.studio_view || ''),
            }))
          : [];

        const review = res?.chief_editor_review;
        const replyBody =
          cleanMultilineText(
            res?.final_response ||
              res?.reply_markdown ||
              res?.summary_markdown ||
              (review
                ? `### 总编终审签发（评级 ${cleanInlineText(review.tier || 'S')} · ${review.overall_score ?? 95} 分）\n- **优选标题**：${cleanInlineText(review.winner_title || '')}\n- **审校意见**：${cleanInlineText(review.verdict || '')}`
                : ''),
          ) || `已完成 **${normalizedTraces.length}** 步工具调用并同步至工作台。`;

        const assistantTurn: CopilotChatTurn = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          engine: activeEngine,
          content: replyBody,
          created_at: new Date().toISOString(),
          duration_ms: elapsed,
          context_studio: uiContext.active_studio,
          executed_driver: String(
            res?.executed_driver || (activeEngine === 'super' ? 'super_agent_1_6' : harnessDriver),
          ),
          requested_driver: String(res?.requested_driver || harnessDriver),
          fallback_used: Boolean(res?.fallback_used),
          permission_mode: String(res?.permission_mode || harnessPermissionMode),
          slash_command: res?.slash_command
            ? String(
                typeof res.slash_command === 'string'
                  ? res.slash_command
                  : res.slash_command.command || res.slash_command.name || '',
              )
            : undefined,
          thinking_trace: thinkingTrace,
          plan_steps: planSteps,
          resolved_entities: resolvedEntities,
          tool_traces: normalizedTraces,
          deliverables: Array.isArray(res?.deliverables) ? res.deliverables : [],
          ui_effects:
            res?.ui_effects && typeof res.ui_effects === 'object' ? res.ui_effects : null,
        };
        setTurns((prev) => [...prev, assistantTurn]);

        syncEntityIdsFromResponse(res);
        bumpSyncVersion();
        void refreshOverview();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('omnimedia:copilot-sync', {
              detail: res,
            }),
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        toast.error(`OmniAgent 执行失败：${cleanInlineText(msg)}`);
        setTurns((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: 'assistant',
            engine: activeEngine,
            content: `执行异常：${cleanInlineText(msg)}`,
            created_at: new Date().toISOString(),
          },
        ]);
      } finally {
        setBusy(false);
      }
    },
    [
      bumpSyncVersion,
      busy,
      effectiveEntityRefs,
      engine,
      harnessDriver,
      harnessPermissionMode,
      input,
      refreshOverview,
      sessionId,
      syncEntityIdsFromResponse,
    ],
  );

  // Consume 1-click trial requests dispatched from AgentStudioPage (Parity Matrix / Ontology / Harness)
  useEffect(() => {
    if (!copilotQueuedPrompt) return;
    if (copilotQueuedPrompt.id === lastHandledQueueIdRef.current) return;
    lastHandledQueueIdRef.current = copilotQueuedPrompt.id;

    const { prompt, autoRun, engine: targetEngine, entityRefs } = copilotQueuedPrompt;
    clearCopilotQueuedPrompt();

    if (autoRun) {
      void executeCopilotPrompt(prompt, targetEngine, entityRefs);
    } else {
      if (targetEngine) setEngine(targetEngine);
      setInput(prompt);
    }
  }, [clearCopilotQueuedPrompt, copilotQueuedPrompt, executeCopilotPrompt]);

  const handleResetConversation = () => {
    setTurns([]);
    setSessionId('');
    setExpandedTraces({});
    setExpandedThinking({});
    clearCopilotEntityRefs();
    toast.message('已开启全新会话');
  };

  const resolveTraceStudio = (tr: CopilotToolTrace): StudioKey | null => {
    const direct = resolveStudioKey(tr.view || tr.traditional_view);
    if (direct) return direct;
    const fromDeliv =
      Array.isArray(tr.deliverables) && tr.deliverables[0]
        ? resolveStudioKey(tr.deliverables[0].view)
        : null;
    if (fromDeliv) return fromDeliv;
    return TOOL_TO_STUDIO_MAP[tr.tool_name] || null;
  };

  const handleToggleSlashCommand = (cmd: '/plan' | '/goal' | '/compact') => {
    if (busy) return;
    if (cmd === '/compact') {
      void executeCopilotPrompt('/compact 提炼压缩当前会话核心上下文与已交付资产状态');
      return;
    }
    setInput((prev) => {
      if (prev.startsWith(`${cmd} `) || prev === cmd) {
        return prev.slice(cmd.length).trimStart();
      }
      const stripped = prev.replace(/^\/(?:plan|goal)\s*/, '');
      return `${cmd} ${stripped}`;
    });
    textareaRef.current?.focus();
  };

  const isReadOnlyMode = harnessPermissionMode === 'read_only';
  const manualEntityRefs = useMemo(
    () => copilotEntityRefs.filter((r) => !autoPageRef || r !== autoPageRef.ref),
    [autoPageRef, copilotEntityRefs],
  );
  const canSend = !busy && input.trim().length > 0;

  return (
    <aside
      id="ai-copilot-drawer"
      className={`ai-copilot-drawer ${copilotOpen ? 'is-open' : 'is-closed'} ${isWide ? 'is-wide' : 'is-normal'}`}
      aria-label="OmniAgent 全局智能助手"
      aria-hidden={!copilotOpen}
    >
      <style>{SCOPED_COPILOT_CSS}</style>

      <div className="ai-copilot-inner">
        {/* 44px Ultra-Clean Minimalist Header */}
        <header
          style={{
            height: 44,
            padding: '0 10px 0 12px',
            borderBottom: '1px solid rgba(15, 23, 42, 0.05)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            flexShrink: 0,
            background: '#FFFFFF',
          }}
        >
          {/* Left: 22px #09090B badge + OmniAgent + subtle 67 Tools soft pill */}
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
                width: 22,
                height: 22,
                borderRadius: 6,
                background: '#09090B',
                color: '#FFFFFF',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Sparkles size={11.5} strokeWidth={2} />
            </span>

            <span
              style={{
                fontSize: 13.5,
                fontWeight: 600,
                letterSpacing: '-0.015em',
                color: '#09090B',
                whiteSpace: 'nowrap',
              }}
            >
              OmniAgent
            </span>

            <Tooltip content="查看原生原子工具与业务域本体中枢">
              <button
                id="btn-copilot-open-parity"
                type="button"
                onClick={() => navigateTo('agent', { tab: 'ontology' })}
                className="studio-mono"
                style={{
                  appearance: 'none',
                  border: 'none',
                  background: '#F4F4F5',
                  color: '#71717A',
                  fontSize: 10.5,
                  fontWeight: 500,
                  padding: '2px 7px',
                  borderRadius: 999,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  lineHeight: 1.4,
                }}
              >
                {toolCount} Tools
              </button>
            </Tooltip>
          </div>

          {/* Right: Compact Mode Toggle (直调 / 1+6 总控) + Expand/Shrink + New Session + Close */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 3,
              flexShrink: 0,
            }}
          >
            <div
              id="copilot-engine-selector"
              role="group"
              aria-label="编排引擎模式"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                background: '#F4F4F5',
                padding: 2,
                borderRadius: 999,
                marginRight: 3,
              }}
            >
              <button
                type="button"
                onClick={() => setEngine('react')}
                style={{
                  appearance: 'none',
                  border: 'none',
                  background: engine === 'react' ? '#FFFFFF' : 'transparent',
                  color: engine === 'react' ? '#09090B' : '#71717A',
                  boxShadow:
                    engine === 'react' ? '0 1px 2px rgba(15, 23, 42, 0.08)' : 'none',
                  fontSize: 11,
                  fontWeight: engine === 'react' ? 600 : 500,
                  padding: '2px 8px',
                  borderRadius: 999,
                  cursor: 'pointer',
                  lineHeight: 1.4,
                  whiteSpace: 'nowrap',
                  transition: 'all 120ms ease',
                }}
              >
                直调
              </button>
              <button
                type="button"
                onClick={() => setEngine('super')}
                style={{
                  appearance: 'none',
                  border: 'none',
                  background: engine === 'super' ? '#FFFFFF' : 'transparent',
                  color: engine === 'super' ? '#09090B' : '#71717A',
                  boxShadow:
                    engine === 'super' ? '0 1px 2px rgba(15, 23, 42, 0.08)' : 'none',
                  fontSize: 11,
                  fontWeight: engine === 'super' ? 600 : 500,
                  padding: '2px 8px',
                  borderRadius: 999,
                  cursor: 'pointer',
                  lineHeight: 1.4,
                  whiteSpace: 'nowrap',
                  transition: 'all 120ms ease',
                }}
              >
                1+6 总控
              </button>
            </div>

            <Tooltip content={isWide ? '标准侧栏 (390px)' : '宽屏双栏 (520px)'}>
              <button
                id="btn-copilot-expand"
                type="button"
                className={`manus-header-icon-btn ${isWide ? 'is-active' : ''}`}
                aria-label={isWide ? '切换标准侧栏' : '切换宽屏双栏'}
                onClick={() => setIsWide((v) => !v)}
              >
                {isWide ? (
                  <Minimize2 size={13} strokeWidth={1.8} />
                ) : (
                  <Columns2 size={13.5} strokeWidth={1.8} />
                )}
              </button>
            </Tooltip>

            <Tooltip content="新建会话">
              <button
                id="btn-copilot-reset"
                type="button"
                className="manus-header-icon-btn"
                aria-label="重置对话"
                onClick={handleResetConversation}
              >
                <RotateCcw size={13} strokeWidth={1.8} />
              </button>
            </Tooltip>

            <Tooltip content="收起助手 (⌘J)">
              <button
                id="btn-copilot-close"
                type="button"
                className="manus-header-icon-btn"
                aria-label="收起 AI 助手"
                onClick={() => setCopilotOpen(false)}
              >
                {copilotOpen ? (
                  <PanelRightClose size={14} strokeWidth={1.8} />
                ) : (
                  <PanelRightOpen size={14} strokeWidth={1.8} />
                )}
              </button>
            </Tooltip>
          </div>
        </header>

        {/* Borderless Conversational Canvas */}
        <ScrollArea
          type="auto"
          scrollbars="vertical"
          style={{ flex: 1, minHeight: 0, background: '#FFFFFF' }}
        >
          {turns.length === 0 ? (
            /* Manus / Claude Empty State */
            <div
              style={{
                padding: '32px 18px 20px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 22,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  textAlign: 'center',
                  gap: 9,
                  maxWidth: 320,
                }}
              >
                <div
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 10,
                    background: '#09090B',
                    color: '#FFFFFF',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    boxShadow: '0 6px 16px -4px rgba(9, 9, 11, 0.18)',
                    marginBottom: 2,
                  }}
                >
                  <Sparkles size={17} strokeWidth={1.85} />
                </div>

                <div
                  style={{
                    fontSize: 16,
                    fontWeight: 650,
                    letterSpacing: '-0.02em',
                    color: '#09090B',
                    lineHeight: 1.3,
                  }}
                >
                  交给我来办
                </div>

                <div
                  style={{
                    fontSize: 12.5,
                    lineHeight: 1.58,
                    color: '#71717A',
                  }}
                >
                  已连接当前工作台与 {toolCount} 项原生工具，支持抓素材、写公众号、剪五轨视频与排期发布
                </div>

                {/* Active Studio & @Entity:ID Soft Badge */}
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    justifyContent: 'center',
                    gap: 6,
                    marginTop: 4,
                    padding: '4px 10px',
                    borderRadius: 999,
                    background: '#F4F4F5',
                    fontSize: 11,
                    color: '#52525B',
                  }}
                >
                  <ActiveStudioIcon size={11.5} strokeWidth={1.8} color="#18181B" />
                  <span style={{ fontWeight: 500, color: '#18181B' }}>
                    {STUDIO_LABELS[activeStudio]}
                  </span>
                  {autoPageRef && includeAutoRef ? (
                    <>
                      <span style={{ color: '#A1A1AA' }}>·</span>
                      <span
                        className="studio-mono"
                        style={{ color: '#52525B', fontSize: 10.5 }}
                      >
                        {autoPageRef.ref}
                      </span>
                    </>
                  ) : null}
                  {activeTopic ? (
                    <>
                      <span style={{ color: '#A1A1AA' }}>·</span>
                      <span style={{ color: '#71717A' }}>
                        {cleanInlineText(activeTopic).slice(0, 12)}
                      </span>
                    </>
                  ) : null}
                </div>
              </div>

              {/* 4 Sleek Hoverable Prompt Cards Tailored to activeStudio */}
              <div
                style={{
                  width: '100%',
                  display: 'grid',
                  gridTemplateColumns: isWide
                    ? 'repeat(2, minmax(0, 1fr))'
                    : 'minmax(0, 1fr)',
                  gap: 7,
                }}
              >
                {promptCards.map((promptText) => (
                  <button
                    key={promptText}
                    type="button"
                    className="copilot-chip-btn"
                    disabled={busy}
                    onClick={() => void executeCopilotPrompt(promptText)}
                  >
                    <span style={{ minWidth: 0, flex: 1 }}>{promptText}</span>
                    <ArrowRight size={13} className="manus-prompt-arrow" />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            /* Conversational Transcript */
            <div
              style={{
                padding: '16px 14px 12px',
                display: 'flex',
                flexDirection: 'column',
                gap: 18,
              }}
            >
              {turns.map((turn) => {
                const isUser = turn.role === 'user';

                if (isUser) {
                  return (
                    <div
                      key={turn.id}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'flex-end',
                        gap: 4,
                      }}
                    >
                      {Array.isArray(turn.entity_refs) && turn.entity_refs.length > 0 && (
                        <div
                          style={{
                            display: 'flex',
                            flexWrap: 'wrap',
                            justifyContent: 'flex-end',
                            gap: 4,
                          }}
                        >
                          {turn.entity_refs.map((r) => (
                            <span
                              key={r}
                              className="studio-mono"
                              style={{
                                fontSize: 10,
                                color: '#71717A',
                                background: '#F4F4F5',
                                padding: '1px 6px',
                                borderRadius: 999,
                              }}
                            >
                              {r}
                            </span>
                          ))}
                        </div>
                      )}

                      <div
                        style={{
                          maxWidth: '86%',
                          background: '#F3F4F6',
                          color: '#09090B',
                          borderRadius: '16px 16px 4px 16px',
                          padding: '9px 13px',
                          fontSize: 13,
                          lineHeight: 1.55,
                          wordBreak: 'break-word',
                          whiteSpace: 'pre-wrap',
                        }}
                      >
                        {turn.content}
                      </div>
                    </div>
                  );
                }

                // Assistant Turn: Borderless Editorial Prose + Manus Execution Timeline + Claude Artifact Cards
                const traces = turn.tool_traces || [];
                const delivs = turn.deliverables || [];
                const thinkingList = turn.thinking_trace || [];
                const planSteps = turn.plan_steps || [];
                const resolvedEnts = turn.resolved_entities || [];
                const hasThinking = thinkingList.length > 0 || planSteps.length > 0;
                const thinkingOpen = Boolean(expandedThinking[turn.id]);
                const hasTimeline = hasThinking || traces.length > 0;

                const mutatedStudios = (turn.ui_effects?.mutated_studios || [])
                  .map((s) => resolveStudioKey(s))
                  .filter((s): s is StudioKey => Boolean(s));

                const driverPillText =
                  turn.engine === 'super'
                    ? '1+6 总控'
                    : turn.executed_driver
                      ? COMPACT_DRIVER_LABELS[turn.executed_driver] ||
                        HARNESS_DRIVER_LABELS[turn.executed_driver] ||
                        turn.executed_driver
                      : '';

                return (
                  <div
                    key={turn.id}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                      minWidth: 0,
                    }}
                  >
                    {/* Whisper-Clean Assistant Micro-Header & Resolved Entity Pills */}
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 6,
                        flexWrap: 'wrap',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 5,
                          flexWrap: 'wrap',
                          minWidth: 0,
                        }}
                      >
                        <span
                          style={{
                            width: 18,
                            height: 18,
                            borderRadius: 5,
                            background: '#09090B',
                            color: '#FFFFFF',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          <Sparkles size={10} strokeWidth={2} />
                        </span>

                        <span
                          style={{
                            fontSize: 12,
                            fontWeight: 600,
                            color: '#09090B',
                          }}
                        >
                          OmniAgent
                        </span>

                        {driverPillText ? (
                          <span
                            className="studio-mono"
                            style={{
                              fontSize: 10,
                              color: '#71717A',
                              background: '#F4F4F5',
                              padding: '1.5px 6px',
                              borderRadius: 999,
                            }}
                          >
                            {driverPillText}
                          </span>
                        ) : null}

                        {turn.slash_command ? (
                          <span
                            className="studio-mono"
                            style={{
                              fontSize: 10,
                              color: '#52525B',
                              background: '#F4F4F5',
                              padding: '1.5px 6px',
                              borderRadius: 999,
                            }}
                          >
                            {turn.slash_command.startsWith('/')
                              ? turn.slash_command
                              : `/${turn.slash_command}`}
                          </span>
                        ) : null}

                        {resolvedEnts.map((ent) => (
                          <button
                            key={ent.ref}
                            type="button"
                            onClick={() => handleJumpEntityRef(ent.ref)}
                            className="studio-mono"
                            style={{
                              appearance: 'none',
                              border: 'none',
                              background: '#F4F4F5',
                              borderRadius: 999,
                              padding: '1.5px 7px',
                              fontSize: 10,
                              color: '#18181B',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 3.5,
                            }}
                            title={ent.title ? `${ent.ref} · ${ent.title}` : ent.ref}
                          >
                            <Database size={9.5} color="#71717A" />
                            <span>{ent.ref}</span>
                          </button>
                        ))}
                      </div>

                      <span
                        className="studio-mono"
                        style={{
                          fontSize: 10.5,
                          color: '#A1A1AA',
                          flexShrink: 0,
                        }}
                      >
                        {typeof turn.duration_ms === 'number'
                          ? `${turn.duration_ms}ms`
                          : fmtDate(turn.created_at)}
                      </span>
                    </div>

                    {/* Manus-Style Connected Vertical Execution Timeline Rail */}
                    {hasTimeline && (
                      <div
                        style={{
                          marginLeft: 8,
                          paddingLeft: 16,
                          borderLeft: '1.5px solid #E4E4E7',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 6,
                        }}
                      >
                        {/* Timeline Node: Collapsible Thinking & Planning Chain */}
                        {hasThinking && (
                          <div style={{ position: 'relative' }}>
                            <span
                              style={{
                                position: 'absolute',
                                left: -20.25,
                                top: 9,
                                width: 7,
                                height: 7,
                                borderRadius: '50%',
                                background: '#FFFFFF',
                                border: '1.5px solid #A1A1AA',
                              }}
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedThinking((prev) => ({
                                  ...prev,
                                  [turn.id]: !prev[turn.id],
                                }))
                              }
                              style={{
                                appearance: 'none',
                                border: 'none',
                                background: thinkingOpen ? '#F8FAFC' : 'transparent',
                                borderRadius: 8,
                                padding: '4px 8px',
                                width: '100%',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 6,
                                cursor: 'pointer',
                                textAlign: 'left',
                              }}
                            >
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 6,
                                  fontSize: 11.5,
                                  fontWeight: 500,
                                  color: '#52525B',
                                }}
                              >
                                <BrainCircuit size={12} color="#71717A" />
                                <span>
                                  思考与规划 ({thinkingList.length + planSteps.length} 步)
                                </span>
                              </span>
                              {thinkingOpen ? (
                                <ChevronDown size={12} color="#71717A" />
                              ) : (
                                <ChevronRight size={12} color="#71717A" />
                              )}
                            </button>

                            {thinkingOpen && (
                              <div
                                style={{
                                  marginTop: 4,
                                  padding: '8px 10px',
                                  borderRadius: 8,
                                  background: '#FAFAFA',
                                  border: '1px solid rgba(15, 23, 42, 0.05)',
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: 5,
                                  fontSize: 11.5,
                                  color: '#52525B',
                                  lineHeight: 1.55,
                                }}
                              >
                                {thinkingList.map((line, tIdx) => (
                                  <div
                                    key={`th-${tIdx}`}
                                    style={{
                                      display: 'flex',
                                      alignItems: 'flex-start',
                                      gap: 6,
                                      whiteSpace: 'pre-wrap',
                                    }}
                                  >
                                    <span
                                      style={{
                                        width: 4,
                                        height: 4,
                                        borderRadius: '50%',
                                        background: '#A1A1AA',
                                        marginTop: 7,
                                        flexShrink: 0,
                                      }}
                                    />
                                    <span style={{ flex: 1, minWidth: 0 }}>{line}</span>
                                  </div>
                                ))}
                                {planSteps.map((ps, pIdx) => (
                                  <div
                                    key={`ps-${pIdx}`}
                                    className="studio-mono"
                                    style={{
                                      fontSize: 11,
                                      padding: '3px 7px',
                                      borderRadius: 6,
                                      background: '#FFFFFF',
                                      border: '1px solid rgba(15, 23, 42, 0.05)',
                                      color: '#18181B',
                                    }}
                                  >
                                    Step {Number(ps.step || pIdx + 1)}:{' '}
                                    {cleanInlineText(
                                      ps.title || ps.action || ps.tool_name || JSON.stringify(ps),
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Timeline Nodes: Compact Tool Call Pill Rows */}
                        {traces.map((tr, idx) => {
                          const traceKey = `${turn.id}-tr-${idx}`;
                          const expanded = Boolean(expandedTraces[traceKey]);
                          const targetStudio = resolveTraceStudio(tr);
                          const statusColor = tr.blocked
                            ? '#F59E0B'
                            : tr.ok === false
                              ? '#EF4444'
                              : '#10B981';

                          return (
                            <div key={traceKey} style={{ position: 'relative' }}>
                              <span
                                style={{
                                  position: 'absolute',
                                  left: -20.25,
                                  top: 10.5,
                                  width: 7,
                                  height: 7,
                                  borderRadius: '50%',
                                  background: statusColor,
                                  boxShadow: '0 0 0 2px #FFFFFF',
                                }}
                              />

                              <div className="copilot-trace-card manus-trace-pill">
                                <div
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: 8,
                                    padding: '5px 9px',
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
                                      padding: 0,
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 6,
                                      cursor: 'pointer',
                                      minWidth: 0,
                                      flex: 1,
                                      textAlign: 'left',
                                    }}
                                  >
                                    <span
                                      style={{
                                        width: 6,
                                        height: 6,
                                        borderRadius: '50%',
                                        background: statusColor,
                                        flexShrink: 0,
                                      }}
                                    />

                                    <span
                                      className="studio-mono"
                                      style={{
                                        fontSize: 11.5,
                                        color: '#18181B',
                                        fontWeight: 500,
                                        whiteSpace: 'nowrap',
                                        overflow: 'hidden',
                                        textOverflow: 'ellipsis',
                                      }}
                                      title={tr.tool_name}
                                    >
                                      {tr.blocked ? `[只读拦截] ${tr.tool_name}` : tr.tool_name}
                                    </span>

                                    <span
                                      className="studio-mono"
                                      style={{
                                        fontSize: 10.5,
                                        color: '#94A3B8',
                                        flexShrink: 0,
                                      }}
                                    >
                                      {tr.duration_ms ?? 0}ms
                                    </span>

                                    {expanded ? (
                                      <ChevronDown
                                        size={11}
                                        color="#94A3B8"
                                        style={{ flexShrink: 0 }}
                                      />
                                    ) : (
                                      <ChevronRight
                                        size={11}
                                        color="#94A3B8"
                                        style={{ flexShrink: 0 }}
                                      />
                                    )}
                                  </button>

                                  {targetStudio && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleNavigateTarget(
                                          targetStudio,
                                          tr.deliverables?.[0] ||
                                            (tr.result && typeof tr.result === 'object'
                                              ? (tr.result as Record<string, any>)
                                              : undefined),
                                        )
                                      }
                                      style={{
                                        appearance: 'none',
                                        border: 'none',
                                        background: 'transparent',
                                        padding: '1px 4px',
                                        borderRadius: 4,
                                        fontSize: 10.5,
                                        fontWeight: 500,
                                        color: '#52525B',
                                        cursor: 'pointer',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 2,
                                        flexShrink: 0,
                                      }}
                                      title={`打开对应工作台 (${STUDIO_LABELS[targetStudio]})`}
                                    >
                                      <span>查看</span>
                                      <ArrowUpRight size={10.5} />
                                    </button>
                                  )}
                                </div>

                                {expanded && (
                                  <div
                                    style={{
                                      margin: '0 6px 6px',
                                      padding: '7px 9px',
                                      borderRadius: 6,
                                      background: '#FFFFFF',
                                      border: '1px solid rgba(15, 23, 42, 0.06)',
                                      display: 'flex',
                                      flexDirection: 'column',
                                      gap: 6,
                                    }}
                                  >
                                    {tr.display_name ? (
                                      <div
                                        style={{
                                          display: 'flex',
                                          alignItems: 'center',
                                          gap: 5,
                                          fontSize: 11,
                                          color: '#71717A',
                                        }}
                                      >
                                        <Wrench size={10.5} color="#71717A" />
                                        <span>{tr.display_name}</span>
                                      </div>
                                    ) : null}

                                    <div>
                                      <div
                                        style={{
                                          fontSize: 10.5,
                                          fontWeight: 500,
                                          color: '#71717A',
                                          marginBottom: 3,
                                        }}
                                      >
                                        Args
                                      </div>
                                      <pre
                                        className="studio-mono"
                                        style={{
                                          margin: 0,
                                          padding: 6,
                                          borderRadius: 5,
                                          background: '#F8FAFC',
                                          fontSize: 10.5,
                                          color: '#27272A',
                                          maxHeight: 110,
                                          overflow: 'auto',
                                        }}
                                      >
                                        {JSON.stringify(tr.arguments || {}, null, 2)}
                                      </pre>
                                    </div>

                                    {tr.result !== null && tr.result !== undefined && (
                                      <div>
                                        <div
                                          style={{
                                            fontSize: 10.5,
                                            fontWeight: 500,
                                            color: '#71717A',
                                            marginBottom: 3,
                                          }}
                                        >
                                          Result
                                        </div>
                                        <pre
                                          className="studio-mono"
                                          style={{
                                            margin: 0,
                                            padding: 6,
                                            borderRadius: 5,
                                            background: '#F8FAFC',
                                            fontSize: 10.5,
                                            color: '#27272A',
                                            maxHeight: 130,
                                            overflow: 'auto',
                                          }}
                                        >
                                          {cleanMultilineText(
                                            typeof tr.result === 'string'
                                              ? tr.result
                                              : JSON.stringify(tr.result, null, 2),
                                          ).slice(0, 1400)}
                                        </pre>
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Clean Borderless Editorial Markdown Prose */}
                    <div style={{ paddingLeft: 2 }}>
                      <EditorialMarkdown
                        content={turn.content}
                        onEntityClick={handleJumpEntityRef}
                      />
                    </div>

                    {/* Claude Artifact Deliverable Cards */}
                    {delivs.length > 0 && (
                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns:
                            isWide && delivs.length > 1
                              ? 'repeat(2, minmax(0, 1fr))'
                              : 'minmax(0, 1fr)',
                          gap: 6,
                          marginTop: 2,
                        }}
                      >
                        {delivs.map((d, dIdx) => {
                          const viewKey = resolveStudioKey(d.view) || mutatedStudios[0] || null;
                          const DelivStudioIcon = viewKey
                            ? STUDIO_ICONS[viewKey] || FileText
                            : Package;
                          const fileHref = d.url ? safeUrl(d.url) : '';
                          const titleText =
                            cleanInlineText(d.label || d.title || d.kind || '') ||
                            `交付产物 #${dIdx + 1}`;
                          const studioBadgeText = viewKey
                            ? STUDIO_LABELS[viewKey]
                            : cleanInlineText(d.kind || '已落库产物');

                          return (
                            <div
                              key={`${turn.id}-d-${dIdx}`}
                              className="manus-artifact-card"
                            >
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: 9,
                                  minWidth: 0,
                                  flex: 1,
                                }}
                              >
                                <span
                                  style={{
                                    width: 28,
                                    height: 28,
                                    borderRadius: 7,
                                    background: '#FFFFFF',
                                    boxShadow:
                                      '0 1px 2px rgba(15, 23, 42, 0.05), 0 0 0 1px rgba(15, 23, 42, 0.06)',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    color: '#09090B',
                                    flexShrink: 0,
                                  }}
                                >
                                  <DelivStudioIcon size={13.5} strokeWidth={1.8} />
                                </span>

                                <div style={{ minWidth: 0, flex: 1 }}>
                                  <div
                                    style={{
                                      fontSize: 12,
                                      fontWeight: 600,
                                      color: '#09090B',
                                      whiteSpace: 'nowrap',
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                    }}
                                    title={titleText}
                                  >
                                    {titleText}
                                  </div>
                                  <div
                                    style={{
                                      fontSize: 10.5,
                                      color: '#71717A',
                                      marginTop: 1,
                                      whiteSpace: 'nowrap',
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                    }}
                                  >
                                    {studioBadgeText}
                                  </div>
                                </div>
                              </div>

                              <div
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 5,
                                  flexShrink: 0,
                                }}
                              >
                                {fileHref && fileHref !== '#' && (
                                  <a
                                    href={fileHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    style={{
                                      width: 24,
                                      height: 24,
                                      borderRadius: 6,
                                      background: '#FFFFFF',
                                      boxShadow: '0 0 0 1px rgba(15, 23, 42, 0.06)',
                                      color: '#52525B',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                    }}
                                    title="预览原始交付文件"
                                  >
                                    <ExternalLink size={11} />
                                  </a>
                                )}

                                {viewKey && (
                                  <button
                                    type="button"
                                    onClick={() => handleNavigateTarget(viewKey, d)}
                                    style={{
                                      appearance: 'none',
                                      border: 'none',
                                      background: '#FFFFFF',
                                      boxShadow:
                                        '0 1px 2px rgba(15, 23, 42, 0.05), 0 0 0 1px rgba(15, 23, 42, 0.07)',
                                      borderRadius: 6,
                                      padding: '3px 8px',
                                      fontSize: 11,
                                      fontWeight: 600,
                                      color: '#09090B',
                                      cursor: 'pointer',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 2.5,
                                    }}
                                  >
                                    <span>打开</span>
                                    <ArrowUpRight size={11} />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Whisper-Clean Mutated Studios Strip (when no explicit deliverables list) */}
                    {delivs.length === 0 && mutatedStudios.length > 0 && (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 5,
                          flexWrap: 'wrap',
                        }}
                      >
                        <span style={{ fontSize: 11, color: '#71717A' }}>已同步工作台:</span>
                        {mutatedStudios.map((ms) => (
                          <button
                            key={ms}
                            type="button"
                            onClick={() => handleNavigateTarget(ms, turn.ui_effects?.entity_ids)}
                            style={{
                              appearance: 'none',
                              border: 'none',
                              background: '#F4F4F5',
                              borderRadius: 999,
                              padding: '2px 8px',
                              fontSize: 11,
                              fontWeight: 500,
                              color: '#09090B',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 2.5,
                            }}
                          >
                            <span>{STUDIO_LABELS[ms]}</span>
                            <ArrowUpRight size={10.5} />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Borderless Live Execution Indicator */}
              {busy && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '4px 2px',
                    fontSize: 12,
                    color: '#71717A',
                  }}
                >
                  <Loader2 size={13} color="#09090B" className="manus-spin" />
                  <span>
                    {engine === 'super'
                      ? '1+6 总控正在协同子智能体生成交付物...'
                      : `正在通过 ${COMPACT_DRIVER_LABELS[harnessDriver] || harnessDriver} 思考与调度工具...`}
                  </span>
                </div>
              )}

              <div ref={scrollEndRef} />
            </div>
          )}
        </ScrollArea>

        {/* Signature Claude / v0 / Manus Floating Composer Area */}
        <div
          style={{
            padding: '4px 12px 12px',
            background: '#FFFFFF',
            flexShrink: 0,
          }}
        >
          {/* Single-line borderless quick-suggestion pill strip when chatting */}
          {turns.length > 0 && (
            <div className="manus-quick-strip">
              {promptCards.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={busy}
                  onClick={() => void executeCopilotPrompt(chip)}
                  style={{
                    appearance: 'none',
                    border: 'none',
                    background: '#F4F4F5',
                    borderRadius: 999,
                    padding: '3px 9px',
                    fontSize: 11,
                    color: '#52525B',
                    cursor: busy ? 'wait' : 'pointer',
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                  }}
                  title={chip}
                >
                  {chip}
                </button>
              ))}
            </div>
          )}

          {/* Floating Composer Pill Card */}
          <div id="copilot-composer-box">
            {/* Whisper-Thin Top Context & @Entity:ID Strip */}
            <div
              id="copilot-context-header"
              style={{
                display: 'flex',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 4,
              }}
            >
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '2px 7px',
                  borderRadius: 6,
                  background: '#F4F4F5',
                  fontSize: 10.5,
                  fontWeight: 500,
                  color: '#52525B',
                }}
              >
                <ActiveStudioIcon size={10.5} strokeWidth={1.8} color="#18181B" />
                <span>当前: {STUDIO_LABELS[activeStudio]}</span>
              </span>

              {autoPageRef && (
                <span
                  className="studio-mono"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 3,
                    padding: '2px 6px',
                    borderRadius: 6,
                    background: includeAutoRef ? '#F4F4F5' : 'transparent',
                    border: includeAutoRef
                      ? 'none'
                      : '1px dashed rgba(15, 23, 42, 0.14)',
                    fontSize: 10.5,
                    color: includeAutoRef ? '#09090B' : '#A1A1AA',
                  }}
                  title={`当前工作台活跃实例：${autoPageRef.label}`}
                >
                  <button
                    type="button"
                    onClick={() => handleJumpEntityRef(autoPageRef.ref)}
                    style={{
                      appearance: 'none',
                      border: 'none',
                      background: 'transparent',
                      padding: 0,
                      color: 'inherit',
                      fontFamily: 'inherit',
                      fontSize: 'inherit',
                      cursor: 'pointer',
                    }}
                  >
                    {autoPageRef.ref}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIncludeAutoRef((v) => !v)}
                    aria-label={includeAutoRef ? `解绑 ${autoPageRef.ref}` : `恢复 ${autoPageRef.ref}`}
                    style={{
                      appearance: 'none',
                      border: 'none',
                      background: 'transparent',
                      padding: 0,
                      color: '#A1A1AA',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                    }}
                  >
                    {includeAutoRef ? <X size={9.5} /> : <Plus size={9.5} />}
                  </button>
                </span>
              )}

              {manualEntityRefs.map((ref) => (
                <span
                  key={ref}
                  className="studio-mono"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 3.5,
                    padding: '2px 6px',
                    borderRadius: 6,
                    background: '#09090B',
                    color: '#FFFFFF',
                    fontSize: 10.5,
                  }}
                >
                  <button
                    type="button"
                    onClick={() => handleJumpEntityRef(ref)}
                    style={{
                      appearance: 'none',
                      border: 'none',
                      background: 'transparent',
                      padding: 0,
                      color: 'inherit',
                      fontFamily: 'inherit',
                      fontSize: 'inherit',
                      cursor: 'pointer',
                    }}
                    title="定位该实例所在工作台"
                  >
                    {ref}
                  </button>
                  <button
                    type="button"
                    onClick={() => removeCopilotEntityRef(ref)}
                    aria-label={`移除 ${ref}`}
                    style={{
                      appearance: 'none',
                      border: 'none',
                      background: 'transparent',
                      padding: 0,
                      color: '#A1A1AA',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                    }}
                  >
                    <X size={9.5} />
                  </button>
                </span>
              ))}

              <button
                id="btn-copilot-entity-picker"
                type="button"
                onClick={() => setPickerOpen(true)}
                style={{
                  appearance: 'none',
                  border: 'none',
                  background: 'transparent',
                  borderRadius: 6,
                  padding: '2px 6px',
                  fontSize: 10.5,
                  fontWeight: 500,
                  color: '#71717A',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 2,
                }}
                title="从 6 大业务域 · 16 核心实体中选择实时实例注入对话"
              >
                <Plus size={10} />
                <AtSign size={10} />
                <span>引用实例</span>
              </button>
            </div>

            {/* Borderless Auto-Sizing Prompt Input */}
            <textarea
              ref={textareaRef}
              id="copilot-prompt-input"
              rows={2}
              placeholder={`交给 OmniAgent 处理「${STUDIO_LABELS[activeStudio]}」任务，支持 @Entity:ID 与 /plan...`}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  if (canSend) {
                    void executeCopilotPrompt();
                  }
                }
              }}
            />

            {/* Sleek Bottom Micro-Toolbar Inside Composer */}
            <div
              id="copilot-slash-bar"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 6,
                paddingTop: 2,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 3,
                  flexWrap: 'wrap',
                  minWidth: 0,
                }}
              >
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleToggleSlashCommand('/plan')}
                  className={`manus-ghost-pill ${input.startsWith('/plan') ? 'is-active' : ''}`}
                  title="先拆解分步执行计划与依赖工具链，再按步骤推进"
                >
                  /plan
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleToggleSlashCommand('/goal')}
                  className={`manus-ghost-pill ${input.startsWith('/goal') ? 'is-active' : ''}`}
                  title="启动跨工坊多智能体端到端全矩阵交付战役"
                >
                  /goal
                </button>

                {turns.length > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleToggleSlashCommand('/compact')}
                    className="manus-ghost-pill"
                    title="压缩长对话历史并保留关键实体引用与资产锚点"
                  >
                    /compact
                  </button>
                )}

                {/* Compact Harness Driver Pill Selector */}
                <Select.Root
                  size="1"
                  value={harnessDriver}
                  onValueChange={handleDriverChange}
                >
                  <Select.Trigger
                    id="copilot-harness-driver-select"
                    variant="ghost"
                    color="gray"
                    radius="full"
                    className="manus-micro-select"
                    aria-label="选择通用 Agent Harness 驱动"
                  />
                  <Select.Content position="popper" sideOffset={6}>
                    {HARNESS_DRIVER_OPTIONS.map((drv) => (
                      <Select.Item key={drv.id} value={drv.id}>
                        {COMPACT_DRIVER_LABELS[drv.id] || drv.shortLabel}
                      </Select.Item>
                    ))}
                  </Select.Content>
                </Select.Root>

                {/* Compact Permission Guardrail Pill Selector */}
                <Select.Root
                  size="1"
                  value={harnessPermissionMode}
                  onValueChange={handlePermissionChange}
                >
                  <Select.Trigger
                    id="copilot-permission-select"
                    variant="ghost"
                    color="gray"
                    radius="full"
                    className={`manus-micro-select ${isReadOnlyMode ? 'is-readonly' : ''}`}
                    aria-label="权限安全档位"
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                      {isReadOnlyMode ? <Lock size={9.5} /> : null}
                      <span>{COMPACT_PERMISSION_LABELS[harnessPermissionMode] || '自动'}</span>
                    </span>
                  </Select.Trigger>
                  <Select.Content position="popper" sideOffset={6}>
                    {HARNESS_PERMISSION_OPTIONS.map((pm) => (
                      <Select.Item key={pm.id} value={pm.id}>
                        {COMPACT_PERMISSION_LABELS[pm.id] || pm.shortLabel}
                      </Select.Item>
                    ))}
                  </Select.Content>
                </Select.Root>
              </div>

              {/* Crisp Circular 28x28 #09090B Send Button */}
              <button
                id="btn-copilot-send"
                type="button"
                aria-label="发送指令"
                disabled={!canSend}
                onClick={() => void executeCopilotPrompt()}
                style={{
                  appearance: 'none',
                  border: 'none',
                  width: 28,
                  height: 28,
                  borderRadius: 999,
                  background: busy || canSend ? '#09090B' : '#E4E4E7',
                  color: busy || canSend ? '#FFFFFF' : '#A1A1AA',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: busy ? 'wait' : canSend ? 'pointer' : 'default',
                  flexShrink: 0,
                  transition: 'background-color 140ms ease, color 140ms ease, transform 120ms ease',
                }}
              >
                {busy ? (
                  <Loader2 size={13} className="manus-spin" />
                ) : (
                  <ArrowUp size={14} strokeWidth={2.25} />
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 3-Level Ontology Entity Instance Picker Modal (6 Domains -> 16 Entities -> Live Instances) */}
      <Dialog.Root open={pickerOpen} onOpenChange={setPickerOpen}>
        <Dialog.Content maxWidth="700px" style={{ borderRadius: 14 }}>
          <Dialog.Title style={{ fontSize: 16, fontWeight: 650, letterSpacing: '-0.015em' }}>
            引用业务域实时实例 (@Entity:ID)
          </Dialog.Title>
          <Dialog.Description size="2" color="gray">
            按「6 大业务域 → 16 核心实体 → 实时 SQLite 实例」锁定操作目标，OmniAgent 将自动绑定上下文与原子工具。
          </Dialog.Description>

          <Flex direction="column" gap="3" mt="3">
            {/* Level 1: 6 Business Domains */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {ontDomains.map((dom) => {
                const active = dom.domain_key === pickerDomainKey;
                return (
                  <button
                    key={dom.domain_key}
                    type="button"
                    onClick={() => {
                      setPickerDomainKey(dom.domain_key);
                      const firstEnt = ontEntities.find((e) => e.domain_key === dom.domain_key);
                      if (firstEnt) setPickerEntityKey(firstEnt.entity_key);
                    }}
                    style={{
                      appearance: 'none',
                      border: 'none',
                      background: active ? '#09090B' : '#F4F4F5',
                      color: active ? '#FFFFFF' : '#3F3F46',
                      borderRadius: 999,
                      padding: '5px 11px',
                      fontSize: 12,
                      fontWeight: active ? 600 : 500,
                      cursor: 'pointer',
                      transition: 'all 120ms ease',
                    }}
                  >
                    {cleanInlineText(dom.name)}
                  </button>
                );
              })}
            </div>

            {/* Level 2 + Level 3 Split: Entities in Domain (Left) + Live SQLite Instances (Right) */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '210px minmax(0, 1fr)',
                gap: 12,
                minHeight: 300,
              }}
            >
              <div
                style={{
                  borderRadius: 10,
                  padding: 8,
                  background: '#F8FAFC',
                  border: '1px solid rgba(15, 23, 42, 0.06)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 5,
                }}
              >
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    color: '#71717A',
                    padding: '2px 6px',
                  }}
                >
                  实体模型 ({domainEntitiesInPicker.length})
                </div>
                {domainEntitiesInPicker.map((ent) => {
                  const selected = ent.entity_key === pickerEntityKey;
                  return (
                    <button
                      key={ent.entity_key}
                      type="button"
                      onClick={() => setPickerEntityKey(ent.entity_key)}
                      style={{
                        appearance: 'none',
                        border: 'none',
                        background: selected ? '#FFFFFF' : 'transparent',
                        boxShadow: selected
                          ? '0 1px 3px rgba(15, 23, 42, 0.06), 0 0 0 1px rgba(15, 23, 42, 0.08)'
                          : 'none',
                        borderRadius: 8,
                        padding: '7px 9px',
                        textAlign: 'left',
                        cursor: 'pointer',
                      }}
                    >
                      <div
                        className="studio-mono"
                        style={{ fontSize: 11.5, fontWeight: 600, color: '#09090B' }}
                      >
                        {ent.entity_key}
                      </div>
                      <div style={{ fontSize: 11, color: '#71717A', marginTop: 1 }}>
                        {cleanInlineText(ent.display_name.replace(/\s*\([^)]*\)/, ''))}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div
                style={{
                  borderRadius: 10,
                  padding: 10,
                  background: '#FFFFFF',
                  border: '1px solid rgba(15, 23, 42, 0.07)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <Flex justify="between" align="center" gap="2">
                  <TextField.Root
                    size="1"
                    placeholder={`搜索 ${pickerEntityKey} 实例...`}
                    value={pickerQuery}
                    onChange={(e) => setPickerQuery(e.target.value)}
                    style={{ flex: 1 }}
                  >
                    <TextField.Slot>
                      <Search size={12} />
                    </TextField.Slot>
                  </TextField.Root>

                  <Button
                    size="1"
                    variant="soft"
                    color="gray"
                    type="button"
                    onClick={() => handleAttachInstanceRef(`@${pickerEntityKey}:latest`, true)}
                  >
                    <Plus size={11} />@{pickerEntityKey}:latest
                  </Button>
                </Flex>

                <ScrollArea type="auto" scrollbars="vertical" style={{ height: 240 }}>
                  <Flex direction="column" gap="2">
                    {pickerLoading ? (
                      <Text size="2" color="gray">
                        正在读取 SQLite 实时实例...
                      </Text>
                    ) : pickerInstances.length === 0 ? (
                      <Text size="2" color="gray">
                        暂无匹配实例，可直接引用 @{pickerEntityKey}:latest 或让 OmniAgent 新建。
                      </Text>
                    ) : (
                      pickerInstances.map((inst) => (
                        <div
                          key={inst.ref}
                          style={{
                            padding: '7px 10px',
                            borderRadius: 8,
                            background: '#F8FAFC',
                            border: '1px solid rgba(15, 23, 42, 0.05)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                          }}
                        >
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span
                                className="studio-mono"
                                style={{
                                  fontSize: 11,
                                  fontWeight: 600,
                                  color: '#09090B',
                                  background: '#FFFFFF',
                                  padding: '1px 6px',
                                  borderRadius: 5,
                                  boxShadow: '0 0 0 1px rgba(15, 23, 42, 0.06)',
                                }}
                              >
                                {inst.ref}
                              </span>
                              {inst.status ? (
                                <span
                                  style={{
                                    fontSize: 10.5,
                                    color: '#71717A',
                                    background: '#F4F4F5',
                                    padding: '1px 6px',
                                    borderRadius: 999,
                                  }}
                                >
                                  {cleanInlineText(inst.status)}
                                </span>
                              ) : null}
                            </div>
                            <div
                              style={{
                                fontSize: 12,
                                color: '#27272A',
                                fontWeight: 500,
                                marginTop: 3,
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }}
                            >
                              {cleanInlineText(inst.title)}
                            </div>
                          </div>

                          <Flex gap="1" style={{ flexShrink: 0 }}>
                            <Button
                              size="1"
                              variant="soft"
                              color="gray"
                              type="button"
                              onClick={() => handleAttachInstanceRef(inst.ref, false)}
                            >
                              绑定
                            </Button>
                            <Button
                              size="1"
                              type="button"
                              onClick={() => handleAttachInstanceRef(inst.ref, true)}
                              style={{
                                backgroundColor: '#09090B',
                                color: '#FFFFFF',
                                cursor: 'pointer',
                              }}
                            >
                              写入指令
                            </Button>
                          </Flex>
                        </div>
                      ))
                    )}
                  </Flex>
                </ScrollArea>
              </div>
            </div>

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
    </aside>
  );
}
