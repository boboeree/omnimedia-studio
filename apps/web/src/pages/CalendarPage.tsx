import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  Dialog,
  DropdownMenu,
  Flex,
  Heading,
  Select,
  Switch,
  Table,
  Text,
  TextArea,
  TextField,
} from '@radix-ui/themes';
import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Calendar,
  Clock,
  GripVertical,
  Image as ImageIcon,
  MoreHorizontal,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, asList, fmtDate, normalizeArray } from '@/lib/api';
import { safeUrl, stripEmojis } from '@/lib/runtime';
import { useStudioStore } from '@/store/useStudioStore';

export type KanbanStageKey = 'backlog' | 'drafting' | 'review' | 'scheduled' | 'published';

const KANBAN_STAGES: Array<{ key: KanbanStageKey; label: string; dotColor: string }> = [
  { key: 'backlog', label: '选题池', dotColor: '#94A3B8' },
  { key: 'drafting', label: '制作中', dotColor: '#3B82F6' },
  { key: 'review', label: '待审定稿', dotColor: '#F59E0B' },
  { key: 'scheduled', label: '已排期', dotColor: '#6366F1' },
  { key: 'published', label: '已发布', dotColor: '#10B981' },
];

const STAGE_LABEL_MAP: Record<KanbanStageKey, string> = {
  backlog: '选题池',
  drafting: '制作中',
  review: '待审定稿',
  scheduled: '已排期',
  published: '已发布',
};

const PLATFORM_LABELS: Record<string, { label: string; dot: string }> = {
  wechat_mp: { label: '公众号', dot: '#07C160' },
  wechat: { label: '公众号', dot: '#07C160' },
  xiaohongshu: { label: '小红书', dot: '#FF2442' },
  douyin: { label: '抖音', dot: '#0F172A' },
  bilibili: { label: 'B站', dot: '#00AEEC' },
  wechat_channels: { label: '视频号', dot: '#FA9D3B' },
};

const PRIORITY_LABELS: Record<string, string> = {
  urgent: '紧急',
  high: '高优',
  normal: '常规',
  medium: '常规',
  low: '低优',
};

const PIPELINE_PRESETS: Array<{ id: string; label: string }> = [
  { id: 'daily_aihot_brief', label: '每日科技早报自动整理与排期' },
  { id: 'flagship_trinity_auto', label: '热点选题一源三端全自动生成' },
  { id: 'trend_radar_editorial', label: '全网热榜抓取与公众号深文出稿' },
  { id: 'podcast_jianying_daily', label: '双人播客合成与剪映草稿归档' },
];

const PRESET_DISPLAY_MAP: Record<string, string> = {
  daily_aihot_brief: '每日科技早报自动整理与排期',
  daily_aihot_brief_pack: '每日科技早报图文与视频成片',
  dual_host_podcast_pack: '全网热榜双人播客合成与排期',
  flagship_trinity_auto: '热点选题一源三端全自动生成',
  trend_radar_editorial: '全网热榜抓取与公众号深文出稿',
  podcast_jianying_daily: '双人播客合成与剪映草稿归档',
  hot_trend_full_pack: '全网热榜爆款图文视频全套生成',
  trend_trinity_pack: '热榜追踪多平台同步出稿',
  sync_subscriptions: '对标账号动态同步与选题提醒',
  autopilot_daily: '每日定时批量创作流水线',
};

const SCHEDULE_PRESETS: Array<{ expr: string; label: string }> = [
  { expr: '0 8 * * *', label: '每天 08:00' },
  { expr: '0 8,20 * * *', label: '每天 08:00 与 20:00' },
  { expr: '0 9 * * 1-5', label: '工作日 09:00' },
  { expr: '0 19 * * 1-5', label: '工作日 19:00' },
  { expr: '0 10 * * 1', label: '每周一 10:00' },
];

function formatScheduleLabel(exprRaw: unknown): string {
  const expr = String(exprRaw || '').trim();
  const matched = SCHEDULE_PRESETS.find((p) => p.expr === expr);
  if (matched) return matched.label;
  const parts = expr.split(/\s+/);
  if (parts.length === 5) {
    const [min, hour, dom, mon, dow] = parts;
    if (dom === '*' && mon === '*' && /^\d+$/.test(hour) && /^\d+$/.test(min)) {
      const hh = hour.padStart(2, '0');
      const mm = min.padStart(2, '0');
      if (dow === '*') return `每天 ${hh}:${mm}`;
      if (dow === '1-5') return `工作日 ${hh}:${mm}`;
      if (dow === '1') return `每周一 ${hh}:${mm}`;
    }
  }
  return expr || '定时执行';
}

function sanitizeCreatorText(raw: unknown): string {
  return stripEmojis(raw)
    .replace(/由?一键全自动流水线\s*Run\s*#(\d+)/gi, (_m, id) =>
      String(raw || '').includes('由') ? `由批量流水线 #${id}` : `批量流水线 #${id}`,
    )
    .replace(/\bRun\s*#(\d+)/gi, '批量流水线 #$1')
    .replace(/\bAIHOT\s*情报/gi, 'AI 科技早报')
    .replace(/\bAIHOT\b/gi, 'AI 资讯')
    .replace(/\bCron\s*自动化总线/gi, '定时自动创作')
    .replace(/\bCron\b/gi, '定时')
    .trim();
}

const MEDIA_IMAGE_PATH_RE =
  /(?:https?:\/\/[^\s,，;；"')\]]+)?\/media\/[^\s,，;；"')\]]+\.(?:png|jpe?g|webp|svg)/gi;
const ANY_MEDIA_PATH_RE = /(?:https?:\/\/[^\s,，;；"')\]]+)?\/media\/[^\s,，;；"')\]]+/gi;

function parseCardMediaAndNotes(item: CalendarCardRecord): {
  mediaUrls: string[];
  cleanNote: string;
} {
  const foundUrls: string[] = [];

  const directCandidates = [item.cover_url, item.chart_url, item.image_url, item.thumbnail_url];
  for (const cand of directCandidates) {
    if (typeof cand === 'string' && cand.trim()) {
      const matches = cand.match(MEDIA_IMAGE_PATH_RE);
      if (matches) {
        foundUrls.push(...matches);
      } else if (/\.(?:png|jpe?g|webp|svg)$/i.test(cand.trim())) {
        foundUrls.push(cand.trim());
      }
    }
  }

  const rawNotes = String(item.notes || item.description || '');
  const noteImgMatches = rawNotes.match(MEDIA_IMAGE_PATH_RE);
  if (noteImgMatches) {
    foundUrls.push(...noteImgMatches);
  }

  if (item.metadata) {
    const metaStr =
      typeof item.metadata === 'string' ? item.metadata : JSON.stringify(item.metadata);
    const metaMatches = metaStr.match(MEDIA_IMAGE_PATH_RE);
    if (metaMatches) {
      foundUrls.push(...metaMatches);
    }
  }

  const uniqueUrls = Array.from(new Set(foundUrls.map((u) => u.trim()).filter(Boolean)));

  // Strip raw /media/... paths and redundant "已关联图表资产:" labels from note text
  let cleaned = rawNotes
    .replace(/已关联图表资产\s*[:：]?\s*/g, '')
    .replace(MEDIA_IMAGE_PATH_RE, '')
    .replace(ANY_MEDIA_PATH_RE, '');

  cleaned = sanitizeCreatorText(cleaned)
    .replace(/^[\s,，;；·|:-]+/, '')
    .replace(/[\s,，;；·|:-]+$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return {
    mediaUrls: uniqueUrls,
    cleanNote: cleaned,
  };
}

function normalizeStage(raw: unknown): KanbanStageKey {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'drafting' || s === 'review' || s === 'scheduled' || s === 'published') {
    return s;
  }
  return 'backlog';
}

interface CalendarCardRecord {
  id: number | string;
  title: string;
  stage: string;
  priority?: string;
  scheduled_for?: string;
  scheduled_at?: string;
  calendar_date?: string;
  target_platforms?: string[] | string;
  platforms?: string[] | string;
  article_id?: number | string;
  video_project_id?: number | string;
  notes?: string;
  [key: string]: unknown;
}

/* ---------------- Feishu / Linear Kanban Card Surface ---------------- */

function KanbanCardSurface({
  item,
  isOverlay = false,
  onMoveStage,
  onDelete,
  onJumpArticle,
  onJumpVideo,
  dragHandleProps,
}: {
  item: CalendarCardRecord;
  isOverlay?: boolean;
  onMoveStage?: (item: CalendarCardRecord, stage: KanbanStageKey) => void;
  onDelete?: (item: CalendarCardRecord) => void;
  onJumpArticle?: (articleId: number | string) => void;
  onJumpVideo?: (videoId: number | string) => void;
  dragHandleProps?: Record<string, unknown>;
}) {
  const [thumbFailed, setThumbFailed] = useState(false);

  const currentStage = normalizeStage(item.stage);
  const platforms = normalizeArray<string>(item.target_platforms ?? item.platforms);
  const dateText = String(item.scheduled_for || item.scheduled_at || item.calendar_date || '');
  const prioKey = String(item.priority || 'normal').toLowerCase();
  const articleId = Number(item.article_id || 0);
  const videoId = Number(item.video_project_id || 0);

  const { mediaUrls, cleanNote } = useMemo(() => parseCardMediaAndNotes(item), [item]);
  const primaryThumb = mediaUrls[0] || '';

  return (
    <div
      className="kanban-card"
      style={{
        border: isOverlay
          ? '1.5px solid #09090B'
          : '1px solid rgba(15, 23, 42, 0.07)',
        borderRadius: 12,
        padding: '11px 12px',
        background: '#FFFFFF',
        boxShadow: isOverlay
          ? '0 12px 28px rgba(15, 23, 42, 0.14)'
          : '0 1px 2px rgba(15, 23, 42, 0.025)',
      }}
    >
      <Flex direction="column" gap="2">
        {/* Top Meta Row: Grip + ID/Priority + Chart Badge + Quick Stage Menu */}
        <Flex justify="between" align="center" gap="1">
          <Flex align="center" gap="1" wrap="wrap" {...(dragHandleProps || {})}>
            <GripVertical size={13} color="#A1A1AA" />
            <Text size="1" color="gray" className="studio-mono">
              #{String(item.id)}
            </Text>
            {(prioKey === 'high' || prioKey === 'urgent') && (
              <Badge
                size="1"
                variant="soft"
                color={prioKey === 'urgent' ? 'red' : 'amber'}
              >
                {PRIORITY_LABELS[prioKey] || '高优'}
              </Badge>
            )}
            {mediaUrls.length > 0 && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                  padding: '1px 6px',
                  borderRadius: 999,
                  fontSize: 10.5,
                  fontWeight: 600,
                  background: '#ECFDF5',
                  color: '#047857',
                  border: '1px solid rgba(4, 120, 87, 0.14)',
                  whiteSpace: 'nowrap',
                }}
              >
                <ImageIcon size={10} />
                <span>已附数据配图</span>
              </span>
            )}
          </Flex>

          {!isOverlay && onMoveStage && onDelete && (
            <DropdownMenu.Root>
              <DropdownMenu.Trigger>
                <button
                  type="button"
                  aria-label="排期卡片操作"
                  onPointerDown={(e) => e.stopPropagation()}
                  style={{
                    appearance: 'none',
                    border: 'none',
                    background: 'transparent',
                    padding: '2px 4px',
                    borderRadius: 5,
                    color: '#71717A',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                  }}
                >
                  <MoreHorizontal size={14} />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Content size="1">
                <DropdownMenu.Label>移动至阶段</DropdownMenu.Label>
                {KANBAN_STAGES.map((st) => (
                  <DropdownMenu.Item
                    key={st.key}
                    disabled={st.key === currentStage}
                    onSelect={() => onMoveStage(item, st.key)}
                  >
                    <ArrowRight size={12} />
                    {st.label}
                  </DropdownMenu.Item>
                ))}
                {(articleId > 0 || videoId > 0) && <DropdownMenu.Separator />}
                {articleId > 0 && onJumpArticle && (
                  <DropdownMenu.Item onSelect={() => onJumpArticle(articleId)}>
                    <ArrowUpRight size={12} />
                    查看关联文章 #{articleId}
                  </DropdownMenu.Item>
                )}
                {videoId > 0 && onJumpVideo && (
                  <DropdownMenu.Item onSelect={() => onJumpVideo(videoId)}>
                    <ArrowUpRight size={12} />
                    查看关联视频 #{videoId}
                  </DropdownMenu.Item>
                )}
                <DropdownMenu.Separator />
                <DropdownMenu.Item color="red" onSelect={() => onDelete(item)}>
                  <Trash2 size={12} />
                  删除排期计划
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Root>
          )}
        </Flex>

        {/* Card Title */}
        <Text
          size="2"
          weight="medium"
          style={{
            color: '#09090B',
            lineHeight: 1.48,
            wordBreak: 'break-word',
          }}
        >
          {sanitizeCreatorText(item.title)}
        </Text>

        {/* Sleek 56px Rounded Cover / Chart Thumbnail Preview when /media/... image exists */}
        {primaryThumb ? (
          <div
            style={{
              height: 56,
              width: '100%',
              borderRadius: 8,
              overflow: 'hidden',
              border: '1px solid rgba(15, 23, 42, 0.07)',
              background: 'linear-gradient(135deg, #F8FAFC 0%, #F1F5F9 100%)',
              position: 'relative',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {!thumbFailed ? (
              <img
                src={safeUrl(primaryThumb)}
                alt="数据配图缩略图"
                loading="lazy"
                onError={() => setThumbFailed(true)}
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  display: 'block',
                }}
              />
            ) : (
              <Flex align="center" gap="1" style={{ color: '#64748B', fontSize: 11.5 }}>
                <BarChart3 size={14} />
                <span>数据图表配图预览</span>
              </Flex>
            )}
          </div>
        ) : null}

        {/* Clean Localized Notes Snippet (with raw /media/... paths stripped & Run #N localized) */}
        {cleanNote ? (
          <Text
            size="1"
            color="gray"
            style={{
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
              lineHeight: 1.45,
            }}
          >
            {cleanNote}
          </Text>
        ) : null}

        {/* Platform Badges & Date */}
        <Flex justify="between" align="center" wrap="wrap" gap="1" mt="1">
          <Flex gap="1" wrap="wrap">
            {platforms.slice(0, 3).map((p) => {
              const meta = PLATFORM_LABELS[p];
              return (
                <span
                  key={p}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    fontSize: 10.5,
                    padding: '1.5px 6px',
                    borderRadius: 5,
                    background: '#F4F4F5',
                    color: '#3F3F46',
                    fontWeight: 500,
                  }}
                >
                  {meta ? (
                    <span
                      style={{
                        width: 5,
                        height: 5,
                        borderRadius: '50%',
                        backgroundColor: meta.dot,
                      }}
                    />
                  ) : null}
                  <span>{meta ? meta.label : stripEmojis(p)}</span>
                </span>
              );
            })}
            {platforms.length > 3 && (
              <span
                style={{
                  fontSize: 10.5,
                  padding: '1.5px 5px',
                  borderRadius: 5,
                  background: '#F4F4F5',
                  color: '#71717A',
                }}
              >
                +{platforms.length - 3}
              </span>
            )}
          </Flex>

          {dateText && (
            <Text size="1" color="gray" className="studio-mono" style={{ fontSize: 10.5 }}>
              {dateText.length > 10 ? fmtDate(dateText) : dateText}
            </Text>
          )}
        </Flex>
      </Flex>
    </div>
  );
}

/* ---------------- Sortable Draggable Card Wrapper ---------------- */

function SortableKanbanCard({
  item,
  onMoveStage,
  onDelete,
  onJumpArticle,
  onJumpVideo,
}: {
  item: CalendarCardRecord;
  onMoveStage: (item: CalendarCardRecord, stage: KanbanStageKey) => void;
  onDelete: (item: CalendarCardRecord) => void;
  onJumpArticle: (articleId: number | string) => void;
  onJumpVideo: (videoId: number | string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: `card:${String(item.id)}`,
    data: {
      type: 'card',
      item,
      stage: normalizeStage(item.stage),
    },
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.38 : 1,
  };

  return (
    <div ref={setNodeRef} style={style} {...attributes} {...listeners}>
      <KanbanCardSurface
        item={item}
        onMoveStage={onMoveStage}
        onDelete={onDelete}
        onJumpArticle={onJumpArticle}
        onJumpVideo={onJumpVideo}
      />
    </div>
  );
}

/* ---------------- Droppable Feishu / Linear Kanban Column ---------------- */

function DroppableKanbanColumn({
  stage,
  items,
  onMoveStage,
  onDelete,
  onOpenCreateForStage,
  onJumpArticle,
  onJumpVideo,
}: {
  stage: { key: KanbanStageKey; label: string; dotColor: string };
  items: CalendarCardRecord[];
  onMoveStage: (item: CalendarCardRecord, stage: KanbanStageKey) => void;
  onDelete: (item: CalendarCardRecord) => void;
  onOpenCreateForStage: (stage: KanbanStageKey) => void;
  onJumpArticle: (articleId: number | string) => void;
  onJumpVideo: (videoId: number | string) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: `col:${stage.key}`,
    data: {
      type: 'column',
      stage: stage.key,
    },
  });

  const sortableIds = useMemo(() => items.map((i) => `card:${String(i.id)}`), [items]);

  return (
    <div
      ref={setNodeRef}
      className="kanban-column"
      style={{
        background: isOver ? '#F1F5F9' : '#F8FAFC',
        border: isOver ? '1px solid #09090B' : '1px solid rgba(15, 23, 42, 0.06)',
        borderRadius: 13,
        padding: 10,
        minHeight: 400,
        transition: 'border-color 120ms ease, background-color 120ms ease',
      }}
    >
      {/* Column Header */}
      <Flex justify="between" align="center" px="1" pb="1">
        <Flex align="center" gap="2">
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: '50%',
              backgroundColor: stage.dotColor,
              flexShrink: 0,
            }}
          />
          <Text size="2" weight="bold" style={{ color: '#09090B' }}>
            {stage.label}
          </Text>
          <Badge size="1" variant="surface" color="gray" className="studio-mono">
            {items.length}
          </Badge>
        </Flex>

        <button
          type="button"
          title={`在「${stage.label}」新建排期计划`}
          onClick={() => onOpenCreateForStage(stage.key)}
          style={{
            appearance: 'none',
            border: 'none',
            background: 'transparent',
            color: '#71717A',
            cursor: 'pointer',
            padding: 3,
            borderRadius: 5,
            display: 'inline-flex',
            alignItems: 'center',
          }}
        >
          <Plus size={14} />
        </button>
      </Flex>

      {/* Sortable Card List */}
      <SortableContext
        id={`sortable:${stage.key}`}
        items={sortableIds}
        strategy={verticalListSortingStrategy}
      >
        <Flex direction="column" gap="2" style={{ flex: 1 }}>
          {items.length === 0 ? (
            <div
              style={{
                flex: 1,
                minHeight: 96,
                border: '1px dashed rgba(15, 23, 42, 0.12)',
                borderRadius: 10,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 11.5,
                color: '#94A3B8',
              }}
            >
              拖拽卡片至此列
            </div>
          ) : (
            items.map((item) => (
              <SortableKanbanCard
                key={String(item.id)}
                item={item}
                onMoveStage={onMoveStage}
                onDelete={onDelete}
                onJumpArticle={onJumpArticle}
                onJumpVideo={onJumpVideo}
              />
            ))
          )}
        </Flex>
      </SortableContext>
    </div>
  );
}

/* ---------------- Main CalendarPage Component ---------------- */

export function CalendarPage() {
  const activeTopic = useStudioStore((s) => s.activeTopic);
  const syncVersion = useStudioStore((s) => s.syncVersion);
  const navigateTo = useStudioStore((s) => s.navigateTo);
  const setActiveArticleId = useStudioStore((s) => s.setActiveArticleId);
  const setActiveVideoId = useStudioStore((s) => s.setActiveVideoId);
  const refreshOverview = useStudioStore((s) => s.refreshOverview);

  const [items, setItems] = useState<CalendarCardRecord[]>([]);
  const [rules, setRules] = useState<Array<Record<string, any>>>([]);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [platformFilter, setPlatformFilter] = useState<string>('all');
  const [activeDragItem, setActiveDragItem] = useState<CalendarCardRecord | null>(null);

  // Create Calendar Card Dialog
  const [createCardOpen, setCreateCardOpen] = useState<boolean>(false);
  const [cardTitle, setCardTitle] = useState<string>(activeTopic || '');
  const [cardStage, setCardStage] = useState<KanbanStageKey>('backlog');
  const [cardPriority, setCardPriority] = useState<string>('normal');
  const [cardScheduledFor, setCardScheduledFor] = useState<string>('');
  const [cardPlatforms, setCardPlatforms] = useState<string[]>([
    'wechat_mp',
    'xiaohongshu',
    'douyin',
  ]);
  const [cardNotes, setCardNotes] = useState<string>('');
  const [cardSaving, setCardSaving] = useState<boolean>(false);

  // Create Scheduled Automation Rule Dialog
  const [createRuleOpen, setCreateRuleOpen] = useState<boolean>(false);
  const [ruleName, setRuleName] = useState<string>('');
  const [ruleCron, setRuleCron] = useState<string>('0 8 * * *');
  const [rulePreset, setRulePreset] = useState<string>('daily_aihot_brief');
  const [ruleEnabled, setRuleEnabled] = useState<boolean>(true);
  const [ruleSaving, setRuleSaving] = useState<boolean>(false);
  const [triggeringRuleId, setTriggeringRuleId] = useState<string>('');

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 6,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const loadAll = useCallback(async () => {
    const [iRes, rRes] = await Promise.all([
      api.calendar.items({ limit: 200 }).catch(() => null),
      api.calendar.rules().catch(() => null),
    ]);
    setItems(asList<CalendarCardRecord>(iRes));
    setRules(asList<Record<string, any>>(rRes));
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (syncVersion > 0) void loadAll();
  }, [loadAll, syncVersion]);

  const moveItemStageOptimistic = useCallback(
    async (item: CalendarCardRecord, targetStage: KanbanStageKey) => {
      const prevStage = normalizeStage(item.stage);
      if (prevStage === targetStage) return;

      const snapshot = items;
      setItems((prev) =>
        prev.map((it) =>
          String(it.id) === String(item.id) ? { ...it, stage: targetStage } : it,
        ),
      );

      try {
        await api.calendar.updateItem(item.id, { stage: targetStage });
        toast.success(`已移至「${STAGE_LABEL_MAP[targetStage]}」`);
      } catch (err) {
        setItems(snapshot);
        toast.error(`进度更新失败：${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [items],
  );

  const handleDragStart = (event: DragStartEvent) => {
    const rawId = String(event.active.id);
    if (!rawId.startsWith('card:')) return;
    const itemId = rawId.slice(5);
    const found = items.find((i) => String(i.id) === itemId) || null;
    setActiveDragItem(found);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveDragItem(null);
    const { active, over } = event;
    if (!over) return;

    const activeRaw = String(active.id);
    if (!activeRaw.startsWith('card:')) return;
    const activeItemId = activeRaw.slice(5);
    const draggedItem = items.find((i) => String(i.id) === activeItemId);
    if (!draggedItem) return;

    const overRaw = String(over.id);
    let targetStage: KanbanStageKey | null = null;

    if (overRaw.startsWith('col:')) {
      targetStage = normalizeStage(overRaw.slice(4));
    } else if (overRaw.startsWith('card:')) {
      const overItemId = overRaw.slice(5);
      const overItem = items.find((i) => String(i.id) === overItemId);
      if (overItem) {
        targetStage = normalizeStage(overItem.stage);
      }
    }

    if (targetStage && targetStage !== normalizeStage(draggedItem.stage)) {
      void moveItemStageOptimistic(draggedItem, targetStage);
    }
  };

  const handleDeleteCard = async (item: CalendarCardRecord) => {
    const snapshot = items;
    setItems((prev) => prev.filter((i) => String(i.id) !== String(item.id)));
    try {
      await api.calendar.deleteItem(item.id);
      toast.success('已删除排期计划');
      void refreshOverview();
    } catch (err) {
      setItems(snapshot);
      toast.error(`删除失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const openCreateModalForStage = (st: KanbanStageKey) => {
    setCardStage(st);
    if (!cardTitle && activeTopic) {
      setCardTitle(stripEmojis(activeTopic));
    }
    setCreateCardOpen(true);
  };

  const toggleCardPlatform = (platKey: string, checked: boolean) => {
    setCardPlatforms((prev) =>
      checked ? Array.from(new Set([...prev, platKey])) : prev.filter((p) => p !== platKey),
    );
  };

  const handleCreateCard = async () => {
    if (!cardTitle.trim()) {
      toast.error('请填写排期计划标题');
      return;
    }
    setCardSaving(true);
    try {
      await api.calendar.createItem({
        title: cardTitle.trim(),
        stage: cardStage,
        priority: cardPriority,
        scheduled_for: cardScheduledFor.trim(),
        target_platforms: cardPlatforms,
        notes: cardNotes.trim(),
      });
      toast.success('已新建排期计划');
      setCreateCardOpen(false);
      setCardTitle('');
      setCardNotes('');
      await Promise.all([loadAll(), refreshOverview()]);
    } catch (err) {
      toast.error(`新建失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setCardSaving(false);
    }
  };

  const handleCreateRule = async () => {
    if (!ruleName.trim() || !ruleCron.trim()) {
      toast.error('请填写定时规则名称与执行时间');
      return;
    }
    setRuleSaving(true);
    try {
      await api.calendar.createRule({
        name: ruleName.trim(),
        cron_expr: ruleCron.trim(),
        pipeline_preset: rulePreset,
        enabled: ruleEnabled,
      });
      toast.success('已新增定时自动创作规则');
      setCreateRuleOpen(false);
      setRuleName('');
      await loadAll();
    } catch (err) {
      toast.error(`保存定时规则失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setRuleSaving(false);
    }
  };

  const handleToggleRule = async (rule: Record<string, any>, checked: boolean) => {
    setRules((prev) =>
      prev.map((r) => (String(r.id) === String(rule.id) ? { ...r, enabled: checked } : r)),
    );
    try {
      await api.calendar.toggleRule(rule.id, checked);
      await loadAll();
    } catch (err) {
      toast.error(`更新规则开关失败：${err instanceof Error ? err.message : String(err)}`);
      await loadAll();
    }
  };

  const handleTriggerRuleOnce = async (rule: Record<string, any>) => {
    const rid = String(rule.id);
    setTriggeringRuleId(rid);
    try {
      await api.calendar.triggerRule(rule.id);
      toast.success(`已触发立即执行：${sanitizeCreatorText(rule.name)}`);
      await Promise.all([loadAll(), refreshOverview()]);
    } catch (err) {
      toast.error(`触发执行失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setTriggeringRuleId('');
    }
  };

  const handleDeleteRule = async (rule: Record<string, any>) => {
    try {
      await api.calendar.deleteRule(rule.id);
      toast.success('已删除定时创作规则');
      await loadAll();
    } catch (err) {
      toast.error(`删除规则失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((it) => {
      if (platformFilter !== 'all') {
        const plats = normalizeArray<string>(it.target_platforms ?? it.platforms);
        if (!plats.includes(platformFilter)) return false;
      }
      if (!q) return true;
      return `${it.title || ''} ${it.notes || ''}`.toLowerCase().includes(q);
    });
  }, [items, platformFilter, searchQuery]);

  const itemsByStage = useMemo(() => {
    const grouped: Record<KanbanStageKey, CalendarCardRecord[]> = {
      backlog: [],
      drafting: [],
      review: [],
      scheduled: [],
      published: [],
    };
    for (const it of filteredItems) {
      grouped[normalizeStage(it.stage)].push(it);
    }
    return grouped;
  }, [filteredItems]);

  return (
    <section id="view-calendar" className="studio-page" aria-label="发布日历">
      {/* Studio Header */}
      <div className="studio-header">
        <div className="studio-header-main">
          <h1 className="studio-title">
            <Calendar size={18} strokeWidth={1.75} />
            <span>发布日历与定时排期</span>
          </h1>
          <p className="studio-subtitle">
            拖拽卡片管理从「选题池 → 制作中 → 待审定稿 → 已排期 → 已发布」的完整创作进度，支持自动化定时任务
          </p>
        </div>

        <Flex gap="2" align="center" wrap="wrap">
          <Button
            size="2"
            variant="surface"
            color="gray"
            type="button"
            onClick={() => void loadAll()}
          >
            <RefreshCw size={13} />
            刷新
          </Button>
          <Button
            size="2"
            type="button"
            onClick={() => openCreateModalForStage('backlog')}
            style={{
              backgroundColor: '#09090B',
              color: '#FFFFFF',
              cursor: 'pointer',
              fontWeight: 550,
            }}
          >
            + 新建排期计划
          </Button>
        </Flex>
      </div>

      {/* Filter Bar */}
      <Card
        size="2"
        style={{
          background: '#FFFFFF',
          border: '1px solid rgba(15, 23, 42, 0.07)',
          borderRadius: 14,
        }}
      >
        <Flex justify="between" align="center" wrap="wrap" gap="3">
          <Flex gap="2" align="center" wrap="wrap">
            <TextField.Root
              size="2"
              placeholder="搜索排期选题或制作备注..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{ minWidth: 240 }}
            >
              <TextField.Slot>
                <Search size={13} />
              </TextField.Slot>
            </TextField.Root>

            <Select.Root value={platformFilter} onValueChange={setPlatformFilter}>
              <Select.Trigger />
              <Select.Content>
                <Select.Item value="all">全部发布平台</Select.Item>
                <Select.Item value="wechat_mp">微信公众号</Select.Item>
                <Select.Item value="xiaohongshu">小红书</Select.Item>
                <Select.Item value="douyin">抖音</Select.Item>
                <Select.Item value="bilibili">哔哩哔哩 B站</Select.Item>
                <Select.Item value="wechat_channels">微信视频号</Select.Item>
              </Select.Content>
            </Select.Root>
          </Flex>

          <Flex gap="2" align="center" wrap="wrap">
            {KANBAN_STAGES.map((st) => (
              <span
                key={st.key}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '3px 9px',
                  borderRadius: 999,
                  fontSize: 11.5,
                  background: '#F8FAFC',
                  border: '1px solid rgba(15, 23, 42, 0.06)',
                  color: '#3F3F46',
                  fontWeight: 500,
                }}
              >
                <span
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    backgroundColor: st.dotColor,
                  }}
                />
                <span>
                  {st.label} {itemsByStage[st.key].length}
                </span>
              </span>
            ))}
          </Flex>
        </Flex>
      </Card>

      {/* 5-Column @dnd-kit Kanban Board */}
      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
      >
        <div className="kanban-board-grid">
          {KANBAN_STAGES.map((stage) => (
            <DroppableKanbanColumn
              key={stage.key}
              stage={stage}
              items={itemsByStage[stage.key]}
              onMoveStage={(item, st) => void moveItemStageOptimistic(item, st)}
              onDelete={(item) => void handleDeleteCard(item)}
              onOpenCreateForStage={openCreateModalForStage}
              onJumpArticle={(aid) => {
                setActiveArticleId(aid);
                navigateTo('editorial', { article_id: aid });
              }}
              onJumpVideo={(vid) => {
                setActiveVideoId(vid);
                navigateTo('video', { project_id: vid });
              }}
            />
          ))}
        </div>

        <DragOverlay>
          {activeDragItem ? <KanbanCardSurface item={activeDragItem} isOverlay /> : null}
        </DragOverlay>
      </DndContext>

      {/* Bottom Scheduled Automation Rules Section */}
      <Card
        size="2"
        style={{
          background: '#FFFFFF',
          border: '1px solid rgba(15, 23, 42, 0.07)',
          borderRadius: 14,
        }}
      >
        <Flex justify="between" align="center" wrap="wrap" gap="2" mb="3">
          <div>
            <Flex align="center" gap="2">
              <Clock size={16} color="#09090B" />
              <Heading size="3" style={{ color: '#09090B' }}>
                定时自动创作规则
              </Heading>
              <Badge size="1" variant="surface" color="gray">
                {rules.length} 条
              </Badge>
            </Flex>
            <Text size="1" color="gray" style={{ display: 'block', marginTop: 3 }}>
              按设定时间自动抓取热榜、生成早报或提醒排期发布
            </Text>
          </div>

          <Button
            size="2"
            variant="outline"
            color="gray"
            type="button"
            onClick={() => setCreateRuleOpen(true)}
          >
            + 新增定时规则
          </Button>
        </Flex>

        <Table.Root variant="surface" size="1">
          <Table.Header>
            <Table.Row>
              <Table.ColumnHeaderCell>规则名称</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell>定时触发周期</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell>自动创作任务</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell>下次执行时间</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell>累计运行</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell>启用开关</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell>操作</Table.ColumnHeaderCell>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {rules.length === 0 ? (
              <Table.Row>
                <Table.Cell colSpan={7}>
                  <Text size="2" color="gray">
                    暂无定时自动创作规则，点击右上角「+ 新增定时规则」即可设定每日自动抓取热榜或生成早报。
                  </Text>
                </Table.Cell>
              </Table.Row>
            ) : (
              rules.map((rule) => {
                const rid = String(rule.id);
                const presetId = String(
                  rule.pipeline_preset || rule.preset_id || 'daily_aihot_brief',
                );
                const presetLabel =
                  PRESET_DISPLAY_MAP[presetId] ||
                  PIPELINE_PRESETS.find((p) => p.id === presetId)?.label ||
                  sanitizeCreatorText(presetId);

                return (
                  <Table.Row key={rid}>
                    <Table.Cell>
                      <Text weight="medium" size="2" style={{ color: '#09090B' }}>
                        {sanitizeCreatorText(rule.name)}
                      </Text>
                    </Table.Cell>
                    <Table.Cell>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          padding: '2px 8px',
                          borderRadius: 6,
                          fontSize: 12,
                          background: '#F4F4F5',
                          color: '#27272A',
                          fontWeight: 500,
                        }}
                      >
                        {formatScheduleLabel(rule.cron_expr)}
                      </span>
                    </Table.Cell>
                    <Table.Cell>
                      <Badge variant="soft" color="gray" size="1">
                        {presetLabel}
                      </Badge>
                    </Table.Cell>
                    <Table.Cell className="studio-mono">
                      <Text size="1" color="gray">
                        {rule.enabled && rule.next_run_at ? fmtDate(rule.next_run_at) : '—'}
                      </Text>
                    </Table.Cell>
                    <Table.Cell className="studio-mono">
                      <Text size="1" color="gray">
                        {rule.run_count ?? 0} 次
                        {rule.last_run_at ? `（${fmtDate(rule.last_run_at)}）` : ''}
                      </Text>
                    </Table.Cell>
                    <Table.Cell>
                      <Switch
                        size="1"
                        checked={Boolean(rule.enabled)}
                        onCheckedChange={(checked) => void handleToggleRule(rule, checked)}
                      />
                    </Table.Cell>
                    <Table.Cell>
                      <Flex gap="2" align="center">
                        <Button
                          size="1"
                          variant="surface"
                          color="gray"
                          type="button"
                          disabled={triggeringRuleId === rid}
                          onClick={() => void handleTriggerRuleOnce(rule)}
                        >
                          <Play size={12} />
                          {triggeringRuleId === rid ? '运行中...' : '立即运行一次'}
                        </Button>
                        <Button
                          size="1"
                          variant="ghost"
                          color="red"
                          type="button"
                          onClick={() => void handleDeleteRule(rule)}
                        >
                          <Trash2 size={12} />
                        </Button>
                      </Flex>
                    </Table.Cell>
                  </Table.Row>
                );
              })
            )}
          </Table.Body>
        </Table.Root>
      </Card>

      {/* ======================================================================= */}
      {/* DIALOG 1: + 新建排期计划                                                 */}
      {/* ======================================================================= */}
      <Dialog.Root open={createCardOpen} onOpenChange={setCreateCardOpen}>
        <Dialog.Content maxWidth="520px">
          <Dialog.Title>新建排期计划</Dialog.Title>
          <Dialog.Description size="2" color="gray">
            登记创作选题、拟发布平台与计划上线时间，随时在看板五阶段之间拖拽更新进度。
          </Dialog.Description>

          <Flex direction="column" gap="3" mt="3">
            <Flex direction="column" gap="1">
              <Text size="1" weight="medium" color="gray">
                作品或选题标题
              </Text>
              <TextField.Root
                value={cardTitle}
                onChange={(e) => setCardTitle(e.target.value)}
                placeholder="输入拟创作的文章或视频标题..."
              />
            </Flex>

            <div className="studio-grid-3">
              <Flex direction="column" gap="1">
                <Text size="1" weight="medium" color="gray">
                  当前进度阶段
                </Text>
                <Select.Root
                  value={cardStage}
                  onValueChange={(v) => setCardStage(v as KanbanStageKey)}
                >
                  <Select.Trigger />
                  <Select.Content>
                    {KANBAN_STAGES.map((st) => (
                      <Select.Item key={st.key} value={st.key}>
                        {st.label}
                      </Select.Item>
                    ))}
                  </Select.Content>
                </Select.Root>
              </Flex>

              <Flex direction="column" gap="1">
                <Text size="1" weight="medium" color="gray">
                  优先程度
                </Text>
                <Select.Root value={cardPriority} onValueChange={setCardPriority}>
                  <Select.Trigger />
                  <Select.Content>
                    <Select.Item value="urgent">紧急</Select.Item>
                    <Select.Item value="high">高优</Select.Item>
                    <Select.Item value="normal">常规</Select.Item>
                    <Select.Item value="low">低优</Select.Item>
                  </Select.Content>
                </Select.Root>
              </Flex>

              <Flex direction="column" gap="1">
                <Text size="1" weight="medium" color="gray">
                  计划发布时间
                </Text>
                <TextField.Root
                  type="datetime-local"
                  value={cardScheduledFor}
                  onChange={(e) => setCardScheduledFor(e.target.value)}
                />
              </Flex>
            </div>

            <Flex direction="column" gap="1">
              <Text size="1" weight="medium" color="gray">
                计划分发平台
              </Text>
              <Flex gap="3" wrap="wrap">
                {[
                  { key: 'wechat_mp', label: '微信公众号' },
                  { key: 'xiaohongshu', label: '小红书' },
                  { key: 'douyin', label: '抖音' },
                  { key: 'bilibili', label: '哔哩哔哩 B站' },
                  { key: 'wechat_channels', label: '微信视频号' },
                ].map((plat) => (
                  <Text as="label" size="2" key={plat.key}>
                    <Flex gap="1" align="center">
                      <Checkbox
                        checked={cardPlatforms.includes(plat.key)}
                        onCheckedChange={(c) => toggleCardPlatform(plat.key, Boolean(c))}
                      />
                      <span>{plat.label}</span>
                    </Flex>
                  </Text>
                ))}
              </Flex>
            </Flex>

            <Flex direction="column" gap="1">
              <Text size="1" weight="medium" color="gray">
                创作备注（选填）
              </Text>
              <TextArea
                rows={3}
                value={cardNotes}
                onChange={(e) => setCardNotes(e.target.value)}
                placeholder="记录核心切入点、参考素材或审稿提醒..."
              />
            </Flex>

            <Flex justify="end" gap="2" mt="2">
              <Dialog.Close>
                <Button variant="soft" color="gray" type="button">
                  取消
                </Button>
              </Dialog.Close>
              <Button
                type="button"
                disabled={cardSaving}
                onClick={() => void handleCreateCard()}
                style={{
                  backgroundColor: '#09090B',
                  color: '#FFFFFF',
                  cursor: 'pointer',
                  fontWeight: 550,
                }}
              >
                {cardSaving ? '正在保存...' : '保存排期计划'}
              </Button>
            </Flex>
          </Flex>
        </Dialog.Content>
      </Dialog.Root>

      {/* ======================================================================= */}
      {/* DIALOG 2: + 新增定时自动创作规则                                         */}
      {/* ======================================================================= */}
      <Dialog.Root open={createRuleOpen} onOpenChange={setCreateRuleOpen}>
        <Dialog.Content maxWidth="520px">
          <Dialog.Title>新增定时自动创作规则</Dialog.Title>
          <Dialog.Description size="2" color="gray">
            选择常见执行时段或自定义时间规则，到点自动抓取全网热榜、生成早报或进入排期日历。
          </Dialog.Description>

          <Flex direction="column" gap="3" mt="3">
            <Flex direction="column" gap="1">
              <Text size="1" weight="medium" color="gray">
                规则名称
              </Text>
              <TextField.Root
                value={ruleName}
                onChange={(e) => setRuleName(e.target.value)}
                placeholder="例如：每天早上 8 点自动生成科技早报并排期"
              />
            </Flex>

            <Flex direction="column" gap="1">
              <Text size="1" weight="medium" color="gray">
                执行时间规则（支持一键选择常用时段）
              </Text>
              <Flex gap="1" wrap="wrap" mb="1">
                {SCHEDULE_PRESETS.map((cp) => (
                  <Button
                    key={cp.expr}
                    size="1"
                    variant={ruleCron === cp.expr ? 'solid' : 'soft'}
                    color="gray"
                    highContrast={ruleCron === cp.expr}
                    type="button"
                    onClick={() => setRuleCron(cp.expr)}
                  >
                    {cp.label}
                  </Button>
                ))}
              </Flex>
              <TextField.Root
                className="studio-mono"
                value={ruleCron}
                onChange={(e) => setRuleCron(e.target.value)}
                placeholder="0 8 * * *"
              />
            </Flex>

            <Flex direction="column" gap="1">
              <Text size="1" weight="medium" color="gray">
                选择自动创作任务类型
              </Text>
              <Select.Root value={rulePreset} onValueChange={setRulePreset}>
                <Select.Trigger />
                <Select.Content>
                  {PIPELINE_PRESETS.map((pp) => (
                    <Select.Item key={pp.id} value={pp.id}>
                      {pp.label}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select.Root>
            </Flex>

            <Flex justify="between" align="center">
              <Text size="2">保存后立即开启自动运行</Text>
              <Switch checked={ruleEnabled} onCheckedChange={setRuleEnabled} />
            </Flex>

            <Flex justify="end" gap="2" mt="2">
              <Dialog.Close>
                <Button variant="soft" color="gray" type="button">
                  取消
                </Button>
              </Dialog.Close>
              <Button
                type="button"
                disabled={ruleSaving}
                onClick={() => void handleCreateRule()}
                style={{
                  backgroundColor: '#09090B',
                  color: '#FFFFFF',
                  cursor: 'pointer',
                  fontWeight: 550,
                }}
              >
                {ruleSaving ? '正在保存...' : '保存定时规则'}
              </Button>
            </Flex>
          </Flex>
        </Dialog.Content>
      </Dialog.Root>
    </section>
  );
}

export default CalendarPage;
