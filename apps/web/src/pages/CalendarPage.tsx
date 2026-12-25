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
  Code,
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
  Calendar,
  Clock,
  GripVertical,
  MoreHorizontal,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, asList, fmtDate, normalizeArray } from '@/lib/api';
import { stripEmojis } from '@/lib/runtime';
import { useStudioStore } from '@/store/useStudioStore';

export type KanbanStageKey = 'backlog' | 'drafting' | 'review' | 'scheduled' | 'published';

const KANBAN_STAGES: Array<{ key: KanbanStageKey; label: string; dotColor: string }> = [
  { key: 'backlog', label: '选题池', dotColor: '#A1A1AA' },
  { key: 'drafting', label: '制作中', dotColor: '#52525B' },
  { key: 'review', label: '待审校', dotColor: '#D97706' },
  { key: 'scheduled', label: '已排期', dotColor: '#18181B' },
  { key: 'published', label: '已发布', dotColor: '#16A34A' },
];

const STAGE_LABEL_MAP: Record<KanbanStageKey, string> = {
  backlog: '选题池',
  drafting: '制作中',
  review: '待审校',
  scheduled: '已排期',
  published: '已发布',
};

const PLATFORM_LABELS: Record<string, string> = {
  wechat_mp: '公众号',
  wechat: '公众号',
  xiaohongshu: '小红书',
  douyin: '抖音',
  bilibili: 'B站',
  wechat_channels: '视频号',
};

const PRIORITY_LABELS: Record<string, string> = {
  urgent: '紧急',
  high: '高优',
  normal: '常规',
  medium: '常规',
  low: '低优',
};

const PIPELINE_PRESETS: Array<{ id: string; label: string }> = [
  { id: 'daily_aihot_brief', label: 'AI 情报早报自动编译与排期' },
  { id: 'flagship_trinity_auto', label: '一源三端热点对标全链路生成' },
  { id: 'trend_radar_editorial', label: '全网热榜采集与公众号深文出稿' },
  { id: 'podcast_jianying_daily', label: '双人播客合成与剪映草稿归档' },
];

const CRON_PRESETS: Array<{ expr: string; label: string }> = [
  { expr: '0 8 * * *', label: '每日 08:00' },
  { expr: '0 8,20 * * *', label: '每日 08:00 / 20:00' },
  { expr: '0 9 * * 1-5', label: '工作日 09:00' },
  { expr: '0 10 * * 1', label: '每周一 10:00' },
];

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

/* ---------------- Linear-Style Kanban Card Body ---------------- */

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
  const currentStage = normalizeStage(item.stage);
  const platforms = normalizeArray<string>(item.target_platforms ?? item.platforms);
  const dateText = String(item.scheduled_for || item.scheduled_at || item.calendar_date || '');
  const prioKey = String(item.priority || 'normal').toLowerCase();
  const articleId = Number(item.article_id || 0);
  const videoId = Number(item.video_project_id || 0);

  return (
    <div
      className="kanban-card"
      style={{
        border: isOverlay ? '1.5px solid #18181B' : '1px solid #E4E4E7',
        borderRadius: 7,
        padding: '10px 11px',
        background: '#FFFFFF',
        boxShadow: isOverlay
          ? '0 10px 24px rgba(15, 23, 42, 0.14)'
          : '0 1px 2px rgba(15, 23, 42, 0.03)',
      }}
    >
      <Flex direction="column" gap="2">
        {/* Top Meta Row: Grip + ID/Priority + Quick Stage Menu */}
        <Flex justify="between" align="center" gap="1">
          <Flex align="center" gap="1" {...(dragHandleProps || {})}>
            <GripVertical size={13} color="#A1A1AA" />
            <Text size="1" color="gray" className="studio-mono">
              #{String(item.id)}
            </Text>
            {(prioKey === 'high' || prioKey === 'urgent') && (
              <Badge
                size="1"
                variant="surface"
                color={prioKey === 'urgent' ? 'red' : 'gray'}
              >
                {PRIORITY_LABELS[prioKey] || '高优'}
              </Badge>
            )}
          </Flex>

          {!isOverlay && onMoveStage && onDelete && (
            <DropdownMenu.Root>
              <DropdownMenu.Trigger>
                <button
                  type="button"
                  aria-label="卡片操作"
                  onPointerDown={(e) => e.stopPropagation()}
                  style={{
                    appearance: 'none',
                    border: 'none',
                    background: 'transparent',
                    padding: '2px 4px',
                    borderRadius: 4,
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
                <DropdownMenu.Label>流转至阶段</DropdownMenu.Label>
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
                    打开关联图文 #{articleId}
                  </DropdownMenu.Item>
                )}
                {videoId > 0 && onJumpVideo && (
                  <DropdownMenu.Item onSelect={() => onJumpVideo(videoId)}>
                    <ArrowUpRight size={12} />
                    打开关联视频 #{videoId}
                  </DropdownMenu.Item>
                )}
                <DropdownMenu.Separator />
                <DropdownMenu.Item color="red" onSelect={() => onDelete(item)}>
                  <Trash2 size={12} />
                  删除排期卡片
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
            color: '#18181B',
            lineHeight: 1.45,
            wordBreak: 'break-word',
          }}
        >
          {stripEmojis(item.title)}
        </Text>

        {/* Notes snippet if present */}
        {item.notes && (
          <Text
            size="1"
            color="gray"
            style={{
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
              lineHeight: 1.4,
            }}
          >
            {stripEmojis(item.notes)}
          </Text>
        )}

        {/* Platform Badges & Date */}
        <Flex justify="between" align="center" wrap="wrap" gap="1" mt="1">
          <Flex gap="1" wrap="wrap">
            {platforms.slice(0, 3).map((p) => (
              <span
                key={p}
                style={{
                  fontSize: 10.5,
                  padding: '1px 5px',
                  borderRadius: 4,
                  background: '#F4F4F5',
                  color: '#52525B',
                }}
              >
                {PLATFORM_LABELS[p] || stripEmojis(p)}
              </span>
            ))}
            {platforms.length > 3 && (
              <span
                style={{
                  fontSize: 10.5,
                  padding: '1px 4px',
                  borderRadius: 4,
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

/* ---------------- Droppable Linear Kanban Column ---------------- */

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
        background: isOver ? '#F4F4F5' : '#F9F9FB',
        border: isOver ? '1px solid #18181B' : '1px solid #E4E4E7',
        borderRadius: 8,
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
              width: 7,
              height: 7,
              borderRadius: '50%',
              backgroundColor: stage.dotColor,
              flexShrink: 0,
            }}
          />
          <Text size="2" weight="bold" style={{ color: '#18181B' }}>
            {stage.label}
          </Text>
          <Badge size="1" variant="surface" color="gray" className="studio-mono">
            {items.length}
          </Badge>
        </Flex>

        <button
          type="button"
          title={`在「${stage.label}」新建卡片`}
          onClick={() => onOpenCreateForStage(stage.key)}
          style={{
            appearance: 'none',
            border: 'none',
            background: 'transparent',
            color: '#71717A',
            cursor: 'pointer',
            padding: 3,
            borderRadius: 4,
            display: 'inline-flex',
            alignItems: 'center',
          }}
        >
          <Plus size={13} />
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
                border: '1px dashed #E4E4E7',
                borderRadius: 6,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 11.5,
                color: '#A1A1AA',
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

  // Create Cron Rule Dialog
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
        toast.success(`已流转至「${STAGE_LABEL_MAP[targetStage]}」`);
      } catch (err) {
        setItems(snapshot);
        toast.error(`状态更新失败：${err instanceof Error ? err.message : String(err)}`);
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
      toast.success('已删除排期卡片');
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
      toast.error('请填写排期卡片标题');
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
      toast.success('已新建排期卡片');
      setCreateCardOpen(false);
      setCardTitle('');
      setCardNotes('');
      await Promise.all([loadAll(), refreshOverview()]);
    } catch (err) {
      toast.error(`创建失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setCardSaving(false);
    }
  };

  const handleCreateRule = async () => {
    if (!ruleName.trim() || !ruleCron.trim()) {
      toast.error('请填写规则名称与 5 字段 Cron 表达式');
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
      toast.success('已新增 Cron 定时规则');
      setCreateRuleOpen(false);
      setRuleName('');
      await loadAll();
    } catch (err) {
      toast.error(`创建规则失败：${err instanceof Error ? err.message : String(err)}`);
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
      toast.error(`更新规则状态失败：${err instanceof Error ? err.message : String(err)}`);
      await loadAll();
    }
  };

  const handleTriggerRuleOnce = async (rule: Record<string, any>) => {
    const rid = String(rule.id);
    setTriggeringRuleId(rid);
    try {
      await api.calendar.triggerRule(rule.id);
      toast.success(`已触发规则执行：${stripEmojis(rule.name)}`);
      await Promise.all([loadAll(), refreshOverview()]);
    } catch (err) {
      toast.error(`执行失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setTriggeringRuleId('');
    }
  };

  const handleDeleteRule = async (rule: Record<string, any>) => {
    try {
      await api.calendar.deleteRule(rule.id);
      toast.success('已删除定时规则');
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
    <section id="view-calendar" className="studio-page" aria-label="排期日历">
      {/* Studio Header */}
      <div className="studio-header">
        <div className="studio-header-main">
          <h1 className="studio-title">
            <Calendar size={18} strokeWidth={1.75} />
            <span>内容排期看板与 Cron 自动化总线</span>
          </h1>
          <p className="studio-subtitle">
            支持跨列拖拽流转的五阶段内容生产看板（选题池 → 制作中 → 待审校 → 已排期 → 已发布）与定时流水线规则。
          </p>
        </div>

        <Flex gap="2" align="center" wrap="wrap">
          <Button
            size="2"
            variant="outline"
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
            style={{ backgroundColor: '#18181B', color: '#FAFAFA', cursor: 'pointer' }}
          >
            <Plus size={14} />
            + 新建排期卡片
          </Button>
        </Flex>
      </div>

      {/* Filter Bar */}
      <Card size="2" style={{ border: '1px solid #E4E4E7' }}>
        <Flex justify="between" align="center" wrap="wrap" gap="3">
          <Flex gap="2" align="center" wrap="wrap">
            <TextField.Root
              size="2"
              placeholder="搜索排期标题或备注..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{ minWidth: 230 }}
            >
              <TextField.Slot>
                <Search size={13} />
              </TextField.Slot>
            </TextField.Root>

            <Select.Root value={platformFilter} onValueChange={setPlatformFilter}>
              <Select.Trigger />
              <Select.Content>
                <Select.Item value="all">全部目标平台</Select.Item>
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
              <Badge key={st.key} variant="surface" color="gray" size="1">
                {st.label} {itemsByStage[st.key].length}
              </Badge>
            ))}
          </Flex>
        </Flex>
      </Card>

      {/* 5-Column @dnd-kit Linear Kanban Board */}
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

      {/* Cron Automation Rules Table */}
      <Card size="2" style={{ border: '1px solid #E4E4E7' }}>
        <Flex justify="between" align="center" wrap="wrap" gap="2" mb="3">
          <Flex align="center" gap="2">
            <Clock size={16} />
            <Heading size="3">Cron 定时自动化规则 ({rules.length})</Heading>
          </Flex>

          <Button
            size="2"
            variant="outline"
            color="gray"
            type="button"
            onClick={() => setCreateRuleOpen(true)}
          >
            <Plus size={14} />
            + 新增定时规则
          </Button>
        </Flex>

        <Table.Root variant="surface" size="1">
          <Table.Header>
            <Table.Row>
              <Table.ColumnHeaderCell>规则名称</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell>Cron 表达式</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell>绑定流水线预设</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell>下次触发</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell>累计执行</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell>启用</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell>操作</Table.ColumnHeaderCell>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {rules.length === 0 ? (
              <Table.Row>
                <Table.Cell colSpan={7}>
                  <Text size="2" color="gray">
                    暂无定时触发规则，点击右上角「+ 新增定时规则」配置周期性自动化流水线。
                  </Text>
                </Table.Cell>
              </Table.Row>
            ) : (
              rules.map((rule) => {
                const rid = String(rule.id);
                const presetId = String(rule.pipeline_preset || rule.preset_id || 'daily_aihot_brief');
                const presetMeta = PIPELINE_PRESETS.find((p) => p.id === presetId);
                return (
                  <Table.Row key={rid}>
                    <Table.Cell>
                      <Text weight="medium" size="2">
                        {stripEmojis(rule.name)}
                      </Text>
                    </Table.Cell>
                    <Table.Cell>
                      <Code size="1" color="gray">
                        {String(rule.cron_expr || '')}
                      </Code>
                    </Table.Cell>
                    <Table.Cell>
                      <Badge variant="soft" color="gray" size="1">
                        {presetMeta ? presetMeta.label : stripEmojis(presetId)}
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
                        {rule.last_run_at ? ` (${fmtDate(rule.last_run_at)})` : ''}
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
                          {triggeringRuleId === rid ? '执行中...' : '立即执行一次'}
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
      {/* DIALOG 1: + 新建排期卡片                                                 */}
      {/* ======================================================================= */}
      <Dialog.Root open={createCardOpen} onOpenChange={setCreateCardOpen}>
        <Dialog.Content maxWidth="520px">
          <Dialog.Title>新建内容排期卡片</Dialog.Title>
          <Dialog.Description size="2" color="gray">
            登记选题计划、目标首发平台与计划发布时间，随时在看板五阶段间拖拽流转。
          </Dialog.Description>

          <Flex direction="column" gap="3" mt="3">
            <Flex direction="column" gap="1">
              <Text size="1" weight="medium" color="gray">
                排期标题
              </Text>
              <TextField.Root
                value={cardTitle}
                onChange={(e) => setCardTitle(e.target.value)}
                placeholder="输入选题或稿件标题..."
              />
            </Flex>

            <div className="studio-grid-3">
              <Flex direction="column" gap="1">
                <Text size="1" weight="medium" color="gray">
                  初始阶段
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
                  优先级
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
                  计划发布日期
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
                目标分发平台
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
                制作备注 (可选)
              </Text>
              <TextArea
                rows={3}
                value={cardNotes}
                onChange={(e) => setCardNotes(e.target.value)}
                placeholder="补充选题切入角、关键数据锚点或审校要求..."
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
                style={{ backgroundColor: '#18181B', color: '#FAFAFA', cursor: 'pointer' }}
              >
                {cardSaving ? '创建中...' : '创建排期卡片'}
              </Button>
            </Flex>
          </Flex>
        </Dialog.Content>
      </Dialog.Root>

      {/* ======================================================================= */}
      {/* DIALOG 2: + 新增定时规则                                                 */}
      {/* ======================================================================= */}
      <Dialog.Root open={createRuleOpen} onOpenChange={setCreateRuleOpen}>
        <Dialog.Content maxWidth="520px">
          <Dialog.Title>新增 Cron 定时自动化规则</Dialog.Title>
          <Dialog.Description size="2" color="gray">
            使用标准 5 字段 Crontab 表达式（分 时 日 月 周）自动触发内容采集与生成流水线。
          </Dialog.Description>

          <Flex direction="column" gap="3" mt="3">
            <Flex direction="column" gap="1">
              <Text size="1" weight="medium" color="gray">
                规则名称
              </Text>
              <TextField.Root
                value={ruleName}
                onChange={(e) => setRuleName(e.target.value)}
                placeholder="如：每日 08:00 AI 情报早报编译与日历锁档"
              />
            </Flex>

            <Flex direction="column" gap="1">
              <Text size="1" weight="medium" color="gray">
                Cron 表达式 (分 时 日 月 周)
              </Text>
              <TextField.Root
                className="studio-mono"
                value={ruleCron}
                onChange={(e) => setRuleCron(e.target.value)}
                placeholder="0 8 * * *"
              />
              <Flex gap="1" wrap="wrap" mt="1">
                {CRON_PRESETS.map((cp) => (
                  <Button
                    key={cp.expr}
                    size="1"
                    variant="soft"
                    color="gray"
                    type="button"
                    onClick={() => setRuleCron(cp.expr)}
                  >
                    {cp.label} ({cp.expr})
                  </Button>
                ))}
              </Flex>
            </Flex>

            <Flex direction="column" gap="1">
              <Text size="1" weight="medium" color="gray">
                绑定自动化流水线预设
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
              <Text size="2">创建后立即启用后台调度</Text>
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
                style={{ backgroundColor: '#18181B', color: '#FAFAFA', cursor: 'pointer' }}
              >
                {ruleSaving ? '保存中...' : '保存定时规则'}
              </Button>
            </Flex>
          </Flex>
        </Dialog.Content>
      </Dialog.Root>
    </section>
  );
}

export default CalendarPage;
