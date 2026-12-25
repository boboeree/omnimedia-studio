import { useMemo, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  ArrowUpDown,
  Captions,
  Check,
  ChevronsRight,
  CloudUpload,
  Film,
  Folder,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  List,
  Music,
  Palette,
  Plus,
  Scissors,
  Search,
  Settings,
  SlidersHorizontal,
  Smile,
  Sparkles,
  Type,
  Upload,
  Wand2,
} from 'lucide-react';
import { fmtDuration } from '@/lib/api';
import { safeUrl, stripEmojis } from '@/lib/runtime';
import type { HarvesterItem } from '@/types/models';
import type {
  NleColorGradeSpec,
  NleFxTemplateSpec,
  NleMotionPresetSpec,
  NleTransitionSpec,
} from './nleTypes';

export interface NleCaptionPresetSpec {
  id: string;
  name: string;
  tag: string;
  sampleText: string;
  sampleHighlight: string;
  textColor: string;
  highlightColor: string;
  bgColor: string;
  yPct: number;
}

export const CAPCUT_CAPTION_PRESETS: NleCaptionPresetSpec[] = [
  {
    id: 'viral_yellow_stroke',
    name: '抖音爆款黄白字',
    tag: '短视频高完播',
    sampleText: '先把真实账本摊开',
    sampleHighlight: '真实账本',
    textColor: '#FFFFFF',
    highlightColor: '#FFE033',
    bgColor: 'rgba(15, 23, 42, 0.36)',
    yPct: 0.72,
  },
  {
    id: 'cinema_minimal_bar',
    name: '电影感底栏字幕',
    tag: '纪录叙事质感',
    sampleText: '一套素材适配三端发布',
    sampleHighlight: '三端发布',
    textColor: '#F8FAFC',
    highlightColor: '#38BDF8',
    bgColor: 'rgba(15, 23, 42, 0.84)',
    yPct: 0.78,
  },
  {
    id: 'bilingual_tech_cyan',
    name: '双语科技字幕',
    tag: '硬核测评风',
    sampleText: '交付效率提升 4.0倍',
    sampleHighlight: '4.0倍',
    textColor: '#F1F5F9',
    highlightColor: '#0EA5E9',
    bgColor: 'rgba(15, 23, 42, 0.76)',
    yPct: 0.74,
  },
  {
    id: 'variety_pop_title',
    name: '综艺重点花字',
    tag: '金句情绪强化',
    sampleText: '黄金3秒直接立住结论',
    sampleHighlight: '黄金3秒',
    textColor: '#FFFBEB',
    highlightColor: '#F59E0B',
    bgColor: 'rgba(28, 25, 23, 0.82)',
    yPct: 0.7,
  },
];

const TEXT_TITLE_TEMPLATES: NleFxTemplateSpec[] = [
  {
    id: 'title_douyin_hook',
    name: '抖音爆款开场大标题',
    fx_type: 'headline_card',
    headline: '3分钟看懂核心避坑指南',
    sub_text: '实测对比 · 建议收藏反复看',
    accent_color: '#F59E0B',
    bg_color: '#111827',
    y_pct: 0.22,
    default_duration_sec: 3.5,
  },
  {
    id: 'title_knowledge_clean',
    name: '知识科普清爽标题卡',
    fx_type: 'headline_card',
    headline: '第一部分：为什么传统流程慢',
    sub_text: '拆解真实耗时与提效关键点',
    accent_color: '#0EA5E9',
    bg_color: '#0F172A',
    y_pct: 0.2,
    default_duration_sec: 3.8,
  },
  {
    id: 'title_warning_red',
    name: '高能警示避坑红字卡',
    fx_type: 'headline_card',
    headline: '千万别踩这3个常见误区',
    sub_text: '新手自媒体最容易踩坑环节',
    accent_color: '#EF4444',
    bg_color: '#18181B',
    y_pct: 0.24,
    default_duration_sec: 3.2,
  },
  {
    id: 'title_cinema_chapter',
    name: '电影感章节序幕标题',
    fx_type: 'chapter_banner',
    headline: '终章：一套闭环工作流落地',
    sub_text: '可复制的日更创作SOP',
    accent_color: '#10B981',
    bg_color: '#111827',
    y_pct: 0.18,
    default_duration_sec: 4.0,
  },
];

const STICKER_BADGE_TEMPLATES: NleFxTemplateSpec[] = [
  {
    id: 'sticker_follow_cta',
    name: '点赞关注三连引导贴片',
    fx_type: 'cta_badge',
    headline: '觉得有用记得点赞+收藏',
    sub_text: '下期更新完整实操模板',
    accent_color: '#F43F5E',
    bg_color: '#18181B',
    y_pct: 0.78,
    default_duration_sec: 3.2,
  },
  {
    id: 'sticker_verified_stamp',
    name: '实测亲测有效认证角标',
    fx_type: 'metric_badge',
    headline: '亲测有效 · 零套话干货',
    sub_text: '真实样本核验通过',
    accent_color: '#10B981',
    bg_color: '#0F172A',
    y_pct: 0.16,
    default_duration_sec: 3.6,
  },
];

const FALLBACK_STOCK_MEDIA: HarvesterItem[] = [
  {
    id: 'stock_ai_cluster',
    title: '科技机房冷光推轨空镜',
    platform: '4K 空镜',
    duration_sec: 4.8,
  },
  {
    id: 'stock_desk_workflow',
    title: '极简桌面剪辑工作台特写',
    platform: '实拍',
    duration_sec: 5.4,
  },
  {
    id: 'stock_data_matrix',
    title: '五维效率对比动态图表',
    platform: '图表',
    duration_sec: 6.0,
  },
  {
    id: 'stock_city_timelapse',
    title: '城市CBD夜景车流延时',
    platform: '延时',
    duration_sec: 4.2,
  },
];

const MEDIA_PREVIEW_BACKDROPS = [
  'linear-gradient(135deg, #1E3A5F 0%, #2B5278 52%, #102033 100%)',
  'linear-gradient(135deg, #312E81 0%, #4338CA 52%, #1E1B4B 100%)',
  'linear-gradient(135deg, #115E59 0%, #0F766E 52%, #083344 100%)',
  'linear-gradient(135deg, #3F3F46 0%, #52525B 52%, #18181B 100%)',
];

const LUT_PREVIEW_BACKDROPS: Record<string, { sky: string; glow: string; label: string }> = {
  clean_broadcast: {
    sky: 'linear-gradient(145deg, #2B4562 0%, #47688A 50%, #1B2838 100%)',
    glow: 'radial-gradient(circle at 68% 34%, rgba(255,255,255,0.36), transparent 58%)',
    label: '原片直出',
  },
  cinema_teal_orange: {
    sky: 'linear-gradient(145deg, #0E3A47 0%, #1C5968 46%, #59311A 100%)',
    glow: 'radial-gradient(circle at 72% 36%, rgba(249,146,56,0.56), transparent 60%)',
    label: '青橙电影滤镜',
  },
  docu_crisp: {
    sky: 'linear-gradient(145deg, #232A34 0%, #3E4A5B 50%, #14181F 100%)',
    glow: 'radial-gradient(circle at 66% 32%, rgba(226,232,240,0.32), transparent 56%)',
    label: '硬核纪录高反差',
  },
  warm_magazine: {
    sky: 'linear-gradient(145deg, #473323 0%, #755036 50%, #291E16 100%)',
    glow: 'radial-gradient(circle at 70% 35%, rgba(253,200,126,0.48), transparent 58%)',
    label: '暖调胶片质感',
  },
  cyber_cool: {
    sky: 'linear-gradient(145deg, #10304A 0%, #1D557A 50%, #0C1F30 100%)',
    glow: 'radial-gradient(circle at 68% 34%, rgba(56,189,248,0.45), transparent 58%)',
    label: '极客冰川冷青',
  },
};

function isUsableRealThumbnail(url: string, platform?: string): boolean {
  if (!url) return false;
  if (url.startsWith('blob:') || url.startsWith('data:image/')) return true;
  if (!/\.(png|jpe?g|webp)(\?.*)?$/i.test(url)) return false;
  if (String(platform || '').toLowerCase() === 'procedural') return false;
  if (/audio_broll_|broll_procedural_|shot_\d+_card/i.test(url)) return false;
  return true;
}

function formatPlatformTag(raw?: string): string {
  const clean = stripEmojis(raw || '').trim().toLowerCase();
  if (!clean || clean === 'asset') return '素材';
  if (clean === 'local' || clean.includes('本地')) return '本地';
  if (clean.includes('bili')) return 'B站';
  if (clean.includes('douyin') || clean.includes('tiktok')) return '抖音';
  if (clean.includes('wiki') || clean.includes('pexels') || clean.includes('pixabay')) return '空镜';
  if (clean === 'procedural') return '合成';
  return stripEmojis(raw || '素材').slice(0, 5);
}

export interface NleResourceBinProps {
  libraryItems: HarvesterItem[];
  motionPresets: NleMotionPresetSpec[];
  fxTemplates: NleFxTemplateSpec[];
  transitions: NleTransitionSpec[];
  colorGrades: NleColorGradeSpec[];
  activeColorGrade: string;
  selectedTransition?: string;
  aspectRatio?: string;
  capabilityBadges?: string[];
  busyOp?: string;
  onInsertMediaClip: (item: HarvesterItem, targetTrack: 'V1' | 'V2') => void;
  onApplyMotionPreset: (presetId: string) => void;
  onInsertFxTemplate: (tpl: NleFxTemplateSpec) => void;
  onInsertSubtitleCue: () => void;
  onApplyCaptionPreset?: (preset: NleCaptionPresetSpec) => void;
  onApplyTransition: (transitionId: string) => void;
  onSelectColorGrade: (gradeId: string) => void;
  onChangeAspectRatio?: (ratio: string) => void;
  onAiCopilotOperation?: (
    op: 'auto_scene_cut' | 'auto_keyframes' | 'auto_transitions' | 'cinema_teal_orange',
  ) => void;
  onImportLocalFiles?: (items: HarvesterItem[]) => void;
}

type OpenCutAssetTabId =
  | 'media'
  | 'text'
  | 'stickers'
  | 'effects'
  | 'transitions'
  | 'captions'
  | 'adjustment'
  | 'settings';

const OPENCUT_RAIL_TABS: Array<{ id: OpenCutAssetTabId; label: string; Icon: LucideIcon }> = [
  { id: 'media', label: '素材库', Icon: Folder },
  { id: 'text', label: '文字标题', Icon: Type },
  { id: 'stickers', label: '贴纸花字', Icon: Smile },
  { id: 'effects', label: '画面动效', Icon: Wand2 },
  { id: 'transitions', label: '转场过渡', Icon: ChevronsRight },
  { id: 'captions', label: '智能字幕', Icon: Captions },
  { id: 'adjustment', label: '滤镜调色', Icon: SlidersHorizontal },
  { id: 'settings', label: '工程与画布', Icon: Settings },
];

type SortKey = 'default' | 'name' | 'duration';

export function NleResourceBin({
  libraryItems,
  motionPresets,
  fxTemplates,
  transitions,
  colorGrades,
  activeColorGrade,
  selectedTransition,
  aspectRatio = '9:16',
  capabilityBadges = [],
  busyOp = '',
  onInsertMediaClip,
  onApplyMotionPreset,
  onInsertFxTemplate,
  onInsertSubtitleCue,
  onApplyCaptionPreset,
  onApplyTransition,
  onSelectColorGrade,
  onChangeAspectRatio,
  onAiCopilotOperation,
  onImportLocalFiles,
}: NleResourceBinProps) {
  const [tab, setTab] = useState<OpenCutAssetTabId>('media');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [sortKey, setSortKey] = useState<SortKey>('default');
  const [showSortMenu, setShowSortMenu] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const [localImported, setLocalImported] = useState<HarvesterItem[]>([]);
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, boolean>>({});
  const [activeCaptionId, setActiveCaptionId] = useState<string>(CAPCUT_CAPTION_PRESETS[0].id);
  const [railTooltip, setRailTooltip] = useState<{
    label: string;
    top: number;
    left: number;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeTabMeta = useMemo(
    () => OPENCUT_RAIL_TABS.find((t) => t.id === tab) || OPENCUT_RAIL_TABS[0],
    [tab],
  );

  const handleFilesSelected = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const added: HarvesterItem[] = [];
    Array.from(fileList).forEach((file, idx) => {
      const blobUrl = URL.createObjectURL(file);
      const isImg = file.type.startsWith('image/');
      const isAud = file.type.startsWith('audio/');
      const cleanName = stripEmojis(file.name.replace(/\.[^.]+$/, '')) || `本地素材 ${idx + 1}`;
      added.push({
        id: `local_${Date.now()}_${idx}`,
        title: cleanName,
        platform: isAud ? '本地音频' : isImg ? '本地图片' : '本地视频',
        file_url: blobUrl,
        thumbnail_url: isImg ? blobUrl : '',
        duration_sec: isImg ? 4.0 : 5.0,
      });
    });
    if (added.length > 0) {
      setLocalImported((prev) => [...added, ...prev]);
      onImportLocalFiles?.(added);
      onInsertMediaClip(added[0], 'V1');
    }
  };

  const effectiveMedia = useMemo(() => {
    const base = libraryItems.length > 0 ? libraryItems : FALLBACK_STOCK_MEDIA;
    const combined = [...localImported, ...base];
    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? combined.filter((item) =>
          `${item.title || ''} ${item.platform || ''}`.toLowerCase().includes(q),
        )
      : combined;

    if (sortKey === 'name') {
      return [...filtered].sort((a, b) =>
        String(a.title || '').localeCompare(String(b.title || ''), 'zh-CN'),
      );
    }
    if (sortKey === 'duration') {
      return [...filtered].sort(
        (a, b) => Number(b.duration_sec || 0) - Number(a.duration_sec || 0),
      );
    }
    return filtered;
  }, [libraryItems, localImported, searchQuery, sortKey]);

  const allStickerTemplates = useMemo(
    () => [...fxTemplates, ...STICKER_BADGE_TEMPLATES],
    [fxTemplates],
  );

  const handlePickCaptionPreset = (preset: NleCaptionPresetSpec) => {
    setActiveCaptionId(preset.id);
    if (onApplyCaptionPreset) {
      onApplyCaptionPreset(preset);
    } else {
      onInsertSubtitleCue();
    }
  };

  return (
    <aside
      className="oc-panel oc-assets-panel"
      aria-label="素材与效果面板"
      style={{
        display: 'flex',
        flexDirection: 'row',
        height: '100%',
        minHeight: 0,
        borderRadius: 10,
        border: '1px solid var(--oc-border, #E5E7EB)',
        background: 'var(--oc-panel, #F8FAFC)',
        color: 'var(--oc-fg, #111827)',
        overflow: 'hidden',
        userSelect: 'none',
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="video/*,image/*,audio/*"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          handleFilesSelected(e.target.files);
          e.currentTarget.value = '';
        }}
      />

      {/* Left 40px OpenCut Icon-Only Vertical Strip */}
      <nav
        aria-label="素材面板分类"
        onMouseLeave={() => setRailTooltip(null)}
        style={{
          width: 40,
          flexShrink: 0,
          borderRight: '1px solid var(--oc-border, #E5E7EB)',
          background: 'var(--oc-panel, #F8FAFC)',
          padding: '6px 4px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 4,
        }}
      >
        {OPENCUT_RAIL_TABS.map(({ id, label, Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              aria-label={label}
              aria-pressed={active}
              onClick={() => setTab(id)}
              onMouseEnter={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                setRailTooltip({
                  label,
                  top: rect.top + rect.height / 2,
                  left: rect.right,
                });
              }}
              onFocus={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                setRailTooltip({
                  label,
                  top: rect.top + rect.height / 2,
                  left: rect.right,
                });
              }}
              onBlur={() => setRailTooltip(null)}
              className={`oc-rail-icon-btn ${active ? 'is-active' : ''}`}
              style={{
                appearance: 'none',
                width: 30,
                height: 30,
                borderRadius: 7,
                border: active
                  ? '1px solid var(--oc-secondary-border, #BAE6FD)'
                  : '1px solid transparent',
                background: active ? 'var(--oc-secondary, #E0F2FE)' : 'transparent',
                color: active
                  ? 'var(--oc-secondary-fg, #0284C7)'
                  : 'var(--oc-muted, #6B7280)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                padding: 0,
                flexShrink: 0,
                transition: 'background 120ms ease, color 120ms ease, border-color 120ms ease',
              }}
            >
              <Icon size={16} strokeWidth={1.65} />
            </button>
          );
        })}
      </nav>

      {/* Instant Right-Side Floating Chinese Tooltip (Portal-safe fixed positioning) */}
      {railTooltip ? (
        <div
          role="tooltip"
          style={{
            position: 'fixed',
            top: railTooltip.top,
            left: railTooltip.left + 8,
            transform: 'translateY(-50%)',
            zIndex: 9999,
            background: 'var(--oc-surface, #FFFFFF)',
            color: 'var(--oc-fg, #111827)',
            border: '1px solid var(--oc-border, #E5E7EB)',
            borderRadius: 7,
            padding: '5px 9px',
            fontSize: 12,
            fontWeight: 500,
            lineHeight: 1,
            boxShadow: '0 4px 14px rgba(15, 23, 42, 0.1)',
            pointerEvents: 'none',
            whiteSpace: 'nowrap',
          }}
        >
          {railTooltip.label}
        </div>
      ) : null}

      {/* Right 252px OpenCut Drawer */}
      <div
        style={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          background: 'var(--oc-panel, #F8FAFC)',
          overflow: 'hidden',
        }}
      >
        {/* Top 38px OpenCut Panel Header */}
        <div
          style={{
            height: 38,
            flexShrink: 0,
            padding: '0 8px 0 12px',
            borderBottom: '1px solid var(--oc-border, #E5E7EB)',
            background: 'var(--oc-surface, #FFFFFF)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 6,
            position: 'relative',
          }}
        >
          <span
            style={{
              fontSize: 12.5,
              fontWeight: 500,
              color: 'var(--oc-muted, #6B7280)',
              letterSpacing: '0.01em',
            }}
          >
            {activeTabMeta.label}
          </span>

          {tab === 'media' ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
              <button
                type="button"
                title={viewMode === 'grid' ? '切换为列表视图' : '切换为网格视图'}
                aria-label={viewMode === 'grid' ? '切换为列表视图' : '切换为网格视图'}
                onClick={() => setViewMode((m) => (m === 'grid' ? 'list' : 'grid'))}
                className="oc-ghost-icon-btn"
                style={{
                  appearance: 'none',
                  width: 26,
                  height: 26,
                  borderRadius: 6,
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--oc-fg-secondary, #374151)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  padding: 0,
                }}
              >
                {viewMode === 'grid' ? (
                  <List size={14.5} strokeWidth={1.7} />
                ) : (
                  <LayoutGrid size={14.5} strokeWidth={1.7} />
                )}
              </button>

              <div style={{ position: 'relative' }}>
                <button
                  type="button"
                  title="素材排序方式"
                  aria-label="素材排序方式"
                  onClick={() => setShowSortMenu((v) => !v)}
                  className="oc-ghost-icon-btn"
                  style={{
                    appearance: 'none',
                    width: 26,
                    height: 26,
                    borderRadius: 6,
                    border: 'none',
                    background: showSortMenu ? 'var(--oc-hover, #F1F5F9)' : 'transparent',
                    color: 'var(--oc-fg-secondary, #374151)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  <ArrowUpDown size={14} strokeWidth={1.7} />
                </button>

                {showSortMenu ? (
                  <div
                    style={{
                      position: 'absolute',
                      top: 30,
                      right: 0,
                      zIndex: 50,
                      width: 124,
                      background: 'var(--oc-surface, #FFFFFF)',
                      border: '1px solid var(--oc-border, #E5E7EB)',
                      borderRadius: 8,
                      boxShadow: '0 8px 24px rgba(15, 23, 42, 0.1)',
                      padding: 4,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 2,
                    }}
                  >
                    {(
                      [
                        { id: 'default', label: '默认导入顺序' },
                        { id: 'name', label: '按名称排序' },
                        { id: 'duration', label: '按时长排序' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setSortKey(opt.id);
                          setShowSortMenu(false);
                        }}
                        style={{
                          appearance: 'none',
                          border: 'none',
                          borderRadius: 5,
                          background:
                            sortKey === opt.id ? 'var(--oc-secondary, #E0F2FE)' : 'transparent',
                          color:
                            sortKey === opt.id
                              ? 'var(--oc-secondary-fg, #0284C7)'
                              : 'var(--oc-fg, #111827)',
                          fontSize: 11.5,
                          fontWeight: sortKey === opt.id ? 600 : 400,
                          padding: '5px 8px',
                          textAlign: 'left',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                        }}
                      >
                        <span>{opt.label}</span>
                        {sortKey === opt.id ? <Check size={11} /> : null}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="oc-import-pill-btn"
                style={{
                  appearance: 'none',
                  height: 26,
                  padding: '0 9px',
                  borderRadius: 7,
                  border: '1px solid var(--oc-border, #E5E7EB)',
                  background: 'var(--oc-surface, #FFFFFF)',
                  color: 'var(--oc-fg, #111827)',
                  fontSize: 12,
                  fontWeight: 500,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  cursor: 'pointer',
                  boxShadow: '0 1px 2px rgba(15, 23, 42, 0.03)',
                }}
              >
                <CloudUpload size={13.5} strokeWidth={1.75} />
                <span>导入素材</span>
              </button>
            </div>
          ) : tab === 'captions' ? (
            <button
              type="button"
              onClick={onInsertSubtitleCue}
              style={{
                appearance: 'none',
                height: 25,
                padding: '0 8px',
                borderRadius: 7,
                border: '1px solid var(--oc-secondary-border, #BAE6FD)',
                background: 'var(--oc-secondary, #E0F2FE)',
                color: 'var(--oc-secondary-fg, #0284C7)',
                fontSize: 11.5,
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                cursor: 'pointer',
              }}
            >
              <Plus size={12} strokeWidth={2.2} />
              新增字幕
            </button>
          ) : null}
        </div>

        {/* 1. MEDIA TAB: OpenCut Dropzone Card + 2-Column Visual Media Grid */}
        {tab === 'media' ? (
          <div
            className="oc-thin-scroll"
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragOver(false);
              handleFilesSelected(e.dataTransfer.files);
            }}
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: '9px 9px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            {/* Compact OpenCut Dropzone Card matching image.png */}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              style={{
                appearance: 'none',
                width: '100%',
                borderRadius: 10,
                padding: '14px 10px',
                border: isDragOver
                  ? '1.5px dashed var(--oc-primary, #0EA5E9)'
                  : '1px solid transparent',
                background: isDragOver
                  ? 'var(--oc-secondary, #E0F2FE)'
                  : 'var(--oc-subtle, #F1F3F5)',
                color: 'var(--oc-fg, #111827)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 7,
                cursor: 'pointer',
                textAlign: 'center',
                transition: 'background 140ms ease, border-color 140ms ease',
              }}
            >
              <Upload
                size={21}
                strokeWidth={1.65}
                style={{ color: 'var(--oc-fg, #111827)' }}
              />
              <span
                style={{
                  fontSize: 11.5,
                  color: 'var(--oc-muted, #6B7280)',
                  lineHeight: 1.35,
                }}
              >
                点击导入或从下方素材库添加音视频
              </span>
            </button>

            {/* Compact Search + One-Click Smart Scene Cut Row */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <div
                style={{
                  flex: 1,
                  minWidth: 0,
                  height: 27,
                  borderRadius: 7,
                  background: 'var(--oc-surface, #FFFFFF)',
                  border: '1px solid var(--oc-border, #E5E7EB)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '0 8px',
                }}
              >
                <Search
                  size={12}
                  style={{ color: 'var(--oc-muted-light, #9CA3AF)', flexShrink: 0 }}
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="搜索视频、空镜、音频素材"
                  aria-label="搜索素材"
                  style={{
                    width: '100%',
                    border: 'none',
                    outline: 'none',
                    background: 'transparent',
                    color: 'var(--oc-fg, #111827)',
                    fontSize: 11.5,
                  }}
                />
              </div>

              {onAiCopilotOperation ? (
                <button
                  type="button"
                  disabled={busyOp !== ''}
                  title="自动识别画面切换点并切分主轨镜头"
                  onClick={() => onAiCopilotOperation('auto_scene_cut')}
                  style={{
                    appearance: 'none',
                    height: 27,
                    padding: '0 8px',
                    borderRadius: 7,
                    border: '1px solid var(--oc-border, #E5E7EB)',
                    background: 'var(--oc-surface, #FFFFFF)',
                    color: 'var(--oc-fg-secondary, #374151)',
                    fontSize: 11,
                    fontWeight: 500,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 3.5,
                    cursor: busyOp ? 'not-allowed' : 'pointer',
                    flexShrink: 0,
                    whiteSpace: 'nowrap',
                  }}
                >
                  <Scissors size={11.5} style={{ color: 'var(--oc-primary, #0EA5E9)' }} />
                  智能切镜
                </button>
              ) : null}
            </div>

            {/* 2-Column Visual Media Grid or Compact List */}
            <div
              style={
                viewMode === 'grid'
                  ? {
                      display: 'grid',
                      gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                      gap: 8,
                    }
                  : {
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                    }
              }
            >
              {effectiveMedia.map((item, idx) => {
                const raw = item as unknown as Record<string, unknown>;
                const keyId = `${String(item.id)}_${idx}`;
                const thumbCandidate = String(
                  raw.cover_url || item.thumbnail_url || item.file_url || '',
                );
                const showImg =
                  !brokenThumbs[keyId] &&
                  isUsableRealThumbnail(thumbCandidate, item.platform);
                const fallbackGrad =
                  MEDIA_PREVIEW_BACKDROPS[idx % MEDIA_PREVIEW_BACKDROPS.length];
                const durLabel = fmtDuration(Number(item.duration_sec || 4));
                const badgeLabel = formatPlatformTag(item.platform);
                const isAudio = String(item.platform || '').includes('音频');
                const isImage = String(item.platform || '').includes('图片');

                if (viewMode === 'list') {
                  return (
                    <div
                      key={keyId}
                      onClick={() => onInsertMediaClip(item, 'V1')}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onInsertMediaClip(item, 'V1');
                        }
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        padding: '5px 7px',
                        borderRadius: 8,
                        background: 'var(--oc-surface, #FFFFFF)',
                        border: '1px solid var(--oc-border, #E5E7EB)',
                        cursor: 'pointer',
                      }}
                    >
                      <div
                        style={{
                          width: 46,
                          height: 30,
                          borderRadius: 5,
                          background: fallbackGrad,
                          flexShrink: 0,
                          overflow: 'hidden',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        {showImg ? (
                          <img
                            src={safeUrl(thumbCandidate)}
                            alt=""
                            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                          />
                        ) : isAudio ? (
                          <Music size={12} color="#FFFFFF" />
                        ) : isImage ? (
                          <ImageIcon size={12} color="#FFFFFF" />
                        ) : (
                          <Film size={12} color="#FFFFFF" />
                        )}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: 11.5,
                            fontWeight: 500,
                            color: 'var(--oc-fg, #111827)',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {stripEmojis(item.title || `镜头 #${item.id}`)}
                        </div>
                        <div style={{ fontSize: 10, color: 'var(--oc-muted, #6B7280)' }}>
                          {badgeLabel} · {durLabel}
                        </div>
                      </div>
                      <button
                        type="button"
                        title="添加到主轨道"
                        onClick={(e) => {
                          e.stopPropagation();
                          onInsertMediaClip(item, 'V1');
                        }}
                        style={{
                          appearance: 'none',
                          width: 22,
                          height: 22,
                          borderRadius: '50%',
                          border: 'none',
                          background: 'var(--oc-primary, #0EA5E9)',
                          color: '#FFFFFF',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                          flexShrink: 0,
                          padding: 0,
                        }}
                      >
                        <Plus size={12.5} strokeWidth={2.5} />
                      </button>
                    </div>
                  );
                }

                return (
                  <div
                    key={keyId}
                    className="oc-media-card"
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                      minWidth: 0,
                    }}
                  >
                    <div
                      onClick={() => onInsertMediaClip(item, 'V1')}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onInsertMediaClip(item, 'V1');
                        }
                      }}
                      aria-label={`添加素材 ${stripEmojis(item.title || '')} 到主轨`}
                      style={{
                        position: 'relative',
                        aspectRatio: '16 / 10',
                        borderRadius: 8,
                        overflow: 'hidden',
                        background: fallbackGrad,
                        border: '1px solid var(--oc-border, #E5E7EB)',
                        cursor: 'pointer',
                      }}
                    >
                      {showImg ? (
                        <img
                          src={safeUrl(thumbCandidate)}
                          alt=""
                          loading="lazy"
                          onError={() =>
                            setBrokenThumbs((prev) => ({ ...prev, [keyId]: true }))
                          }
                          style={{
                            width: '100%',
                            height: '100%',
                            objectFit: 'cover',
                            display: 'block',
                          }}
                        />
                      ) : (
                        <div
                          style={{
                            position: 'absolute',
                            inset: 0,
                            background: fallbackGrad,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <div
                            style={{
                              position: 'absolute',
                              inset: 0,
                              background:
                                'radial-gradient(circle at 70% 28%, rgba(255,255,255,0.22), transparent 60%)',
                            }}
                          />
                          <div
                            style={{
                              width: 26,
                              height: 26,
                              borderRadius: '50%',
                              background: 'rgba(15, 23, 42, 0.36)',
                              border: '1px solid rgba(255, 255, 255, 0.24)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            {isAudio ? (
                              <Music size={12} color="#FFFFFF" />
                            ) : isImage ? (
                              <ImageIcon size={12} color="#FFFFFF" />
                            ) : (
                              <Film size={12} color="#FFFFFF" />
                            )}
                          </div>
                        </div>
                      )}

                      {/* Top-left subtle source badge */}
                      <span
                        style={{
                          position: 'absolute',
                          top: 5,
                          left: 5,
                          padding: '1.5px 5px',
                          borderRadius: 4,
                          background: 'rgba(15, 23, 42, 0.62)',
                          color: '#F8FAFC',
                          fontSize: 9.5,
                          fontWeight: 500,
                          lineHeight: 1.25,
                        }}
                      >
                        {badgeLabel}
                      </span>

                      {/* Hover 画中画 quick button */}
                      <button
                        type="button"
                        className="oc-media-pip-btn"
                        title="作为画中画添加到副轨"
                        onClick={(e) => {
                          e.stopPropagation();
                          onInsertMediaClip(item, 'V2');
                        }}
                        style={{
                          appearance: 'none',
                          position: 'absolute',
                          left: 5,
                          bottom: 5,
                          height: 19,
                          padding: '0 5px',
                          borderRadius: 4,
                          background: 'rgba(255, 255, 255, 0.92)',
                          border: '1px solid rgba(14, 165, 233, 0.45)',
                          color: '#0284C7',
                          fontSize: 9.5,
                          fontWeight: 600,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 2,
                          cursor: 'pointer',
                        }}
                      >
                        <Layers size={9} />
                        画中画
                      </button>

                      {/* Bottom-right duration pill matching OpenCut assets.tsx */}
                      <span
                        className="oc-media-dur-pill studio-mono"
                        style={{
                          position: 'absolute',
                          right: 5,
                          bottom: 5,
                          padding: '1.5px 5px',
                          borderRadius: 4,
                          background: 'rgba(0, 0, 0, 0.72)',
                          color: '#FFFFFF',
                          fontSize: 10,
                          fontVariantNumeric: 'tabular-nums',
                          lineHeight: 1.3,
                        }}
                      >
                        {durLabel}
                      </span>

                      {/* Hover + Sky-Blue Circle CTA */}
                      <button
                        type="button"
                        className="oc-media-plus-btn"
                        title="添加到主视频轨"
                        aria-label="添加到主视频轨"
                        onClick={(e) => {
                          e.stopPropagation();
                          onInsertMediaClip(item, 'V1');
                        }}
                        style={{
                          appearance: 'none',
                          position: 'absolute',
                          top: 5,
                          right: 5,
                          width: 21,
                          height: 21,
                          borderRadius: '50%',
                          border: 'none',
                          background: '#0EA5E9',
                          color: '#FFFFFF',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                          boxShadow: '0 2px 6px rgba(14, 165, 233, 0.45)',
                          padding: 0,
                        }}
                      >
                        <Plus size={12.5} strokeWidth={2.6} />
                      </button>
                    </div>

                    <span
                      title={stripEmojis(item.title || '')}
                      style={{
                        fontSize: 11.5,
                        color: 'var(--oc-fg-secondary, #374151)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        lineHeight: 1.3,
                        padding: '0 1px',
                      }}
                    >
                      {stripEmojis(item.title || `镜头 #${item.id}`)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* 2. TEXT TITLES TAB (文字标题) */}
        {tab === 'text' ? (
          <div
            className="oc-thin-scroll"
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: '9px 9px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <button
              type="button"
              onClick={() => onInsertFxTemplate(TEXT_TITLE_TEMPLATES[0])}
              style={{
                appearance: 'none',
                width: '100%',
                height: 32,
                borderRadius: 8,
                border: '1px solid var(--oc-secondary-border, #BAE6FD)',
                background: 'var(--oc-secondary, #E0F2FE)',
                color: 'var(--oc-secondary-fg, #0284C7)',
                fontSize: 12,
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 5,
                cursor: 'pointer',
              }}
            >
              <Plus size={13} strokeWidth={2.3} />
              在当前时间点添加默认标题
            </button>

            {TEXT_TITLE_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => onInsertFxTemplate(tpl)}
                style={{
                  appearance: 'none',
                  textAlign: 'left',
                  padding: 0,
                  borderRadius: 8,
                  overflow: 'hidden',
                  background: 'var(--oc-surface, #FFFFFF)',
                  border: '1px solid var(--oc-border, #E5E7EB)',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                }}
              >
                <div
                  style={{
                    height: 52,
                    background: tpl.bg_color || '#111827',
                    padding: '0 10px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                    <span
                      style={{
                        width: 3.5,
                        height: 24,
                        borderRadius: 99,
                        background: tpl.accent_color || '#0EA5E9',
                        flexShrink: 0,
                      }}
                    />
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: 12,
                          fontWeight: 700,
                          color: '#FFFFFF',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {tpl.headline}
                      </div>
                      <div
                        style={{
                          fontSize: 10,
                          color: '#CBD5E1',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {tpl.sub_text}
                      </div>
                    </div>
                  </div>
                  <span
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: '50%',
                      background: '#0EA5E9',
                      color: '#FFFFFF',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <Plus size={12} strokeWidth={2.5} />
                  </span>
                </div>
                <div
                  style={{
                    padding: '5px 9px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <span
                    style={{
                      fontSize: 11.5,
                      fontWeight: 500,
                      color: 'var(--oc-fg, #111827)',
                    }}
                  >
                    {tpl.name}
                  </span>
                  <span style={{ fontSize: 10.5, color: 'var(--oc-muted, #6B7280)' }}>
                    {tpl.default_duration_sec}s
                  </span>
                </div>
              </button>
            ))}
          </div>
        ) : null}

        {/* 3. STICKERS & CALLOUTS TAB (贴纸花字) */}
        {tab === 'stickers' ? (
          <div
            className="oc-thin-scroll"
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: '9px 9px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: 7,
            }}
          >
            <div
              style={{
                fontSize: 11,
                color: 'var(--oc-muted, #6B7280)',
                padding: '0 2px',
              }}
            >
              点击即可插入到花字贴片轨（支持关键帧动画）
            </div>

            {allStickerTemplates.map((tpl) => (
              <div
                key={tpl.id}
                onClick={() => onInsertFxTemplate(tpl)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onInsertFxTemplate(tpl);
                  }
                }}
                style={{
                  padding: '8px 10px',
                  borderRadius: 8,
                  background: 'var(--oc-surface, #FFFFFF)',
                  border: '1px solid var(--oc-border, #E5E7EB)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  cursor: 'pointer',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  <span
                    style={{
                      width: 4,
                      height: 28,
                      borderRadius: 99,
                      background: tpl.accent_color || '#0EA5E9',
                      flexShrink: 0,
                    }}
                  />
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        color: 'var(--oc-fg, #111827)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {stripEmojis(tpl.name)}
                    </div>
                    <div
                      style={{
                        fontSize: 10.5,
                        color: 'var(--oc-muted, #6B7280)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {stripEmojis(tpl.headline || '')}
                    </div>
                  </div>
                </div>
                <span
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: '50%',
                    background: 'var(--oc-secondary, #E0F2FE)',
                    border: '1px solid var(--oc-secondary-border, #BAE6FD)',
                    color: 'var(--oc-secondary-fg, #0284C7)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <Plus size={12} strokeWidth={2.4} />
                </span>
              </div>
            ))}
          </div>
        ) : null}

        {/* 4. MOTION EFFECTS TAB (画面动效) */}
        {tab === 'effects' ? (
          <div
            className="oc-thin-scroll"
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: '9px 9px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: 9,
            }}
          >
            {onAiCopilotOperation ? (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                <button
                  type="button"
                  disabled={busyOp !== ''}
                  onClick={() => onAiCopilotOperation('auto_scene_cut')}
                  style={{
                    appearance: 'none',
                    padding: '7px 8px',
                    borderRadius: 8,
                    border: '1px solid var(--oc-border, #E5E7EB)',
                    background: 'var(--oc-surface, #FFFFFF)',
                    color: 'var(--oc-fg, #111827)',
                    fontSize: 11.5,
                    fontWeight: 500,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 4,
                    cursor: busyOp ? 'not-allowed' : 'pointer',
                  }}
                >
                  <Scissors size={12} style={{ color: '#0EA5E9' }} />
                  一键智能切镜头
                </button>
                <button
                  type="button"
                  disabled={busyOp !== ''}
                  onClick={() => onAiCopilotOperation('auto_keyframes')}
                  style={{
                    appearance: 'none',
                    padding: '7px 8px',
                    borderRadius: 8,
                    border: '1px solid var(--oc-secondary-border, #BAE6FD)',
                    background: 'var(--oc-secondary, #E0F2FE)',
                    color: 'var(--oc-secondary-fg, #0284C7)',
                    fontSize: 11.5,
                    fontWeight: 600,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 4,
                    cursor: busyOp ? 'not-allowed' : 'pointer',
                  }}
                >
                  <Sparkles size={12} />
                  全片自动运镜
                </button>
              </div>
            ) : null}

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '0 2px',
              }}
            >
              <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--oc-fg, #111827)' }}>
                关键帧运镜预设
              </span>
              <span style={{ fontSize: 10.5, color: 'var(--oc-muted, #6B7280)' }}>
                点击应用至选中片段
              </span>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                gap: 8,
              }}
            >
              {motionPresets.map((preset) => {
                const cnTitle = stripEmojis(preset.name).replace(/\s*\([^)]*\)/g, '');
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onApplyMotionPreset(preset.id)}
                    style={{
                      appearance: 'none',
                      textAlign: 'left',
                      padding: 0,
                      borderRadius: 8,
                      overflow: 'hidden',
                      background: 'var(--oc-surface, #FFFFFF)',
                      border: '1px solid var(--oc-border, #E5E7EB)',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                    }}
                  >
                    <div
                      style={{
                        height: 52,
                        background: 'var(--oc-subtle, #F1F3F5)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <div
                        style={{
                          width: 38,
                          height: 24,
                          borderRadius: 5,
                          border: '1.5px dashed #0EA5E9',
                          background: 'rgba(14, 165, 233, 0.1)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Wand2 size={12.5} color="#0284C7" />
                      </div>
                    </div>
                    <div style={{ padding: '6px 8px' }}>
                      <div
                        style={{
                          fontSize: 11.5,
                          fontWeight: 600,
                          color: 'var(--oc-fg, #111827)',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {cnTitle}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* 5. TRANSITIONS TAB (转场过渡) */}
        {tab === 'transitions' ? (
          <div
            className="oc-thin-scroll"
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: '9px 9px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            {onAiCopilotOperation ? (
              <button
                type="button"
                disabled={busyOp !== ''}
                onClick={() => onAiCopilotOperation('auto_transitions')}
                style={{
                  appearance: 'none',
                  width: '100%',
                  height: 30,
                  borderRadius: 8,
                  border: '1px solid var(--oc-secondary-border, #BAE6FD)',
                  background: 'var(--oc-secondary, #E0F2FE)',
                  color: 'var(--oc-secondary-fg, #0284C7)',
                  fontSize: 11.5,
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 5,
                  cursor: busyOp ? 'not-allowed' : 'pointer',
                }}
              >
                <ChevronsRight size={13} />
                一键为全片切点匹配自然转场
              </button>
            ) : null}

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                gap: 8,
              }}
            >
              {transitions.map((tr) => {
                const active = (selectedTransition || 'none') === tr.id;
                const shortName = stripEmojis(tr.name).replace(/\s*\([^)]*\)/g, '');
                return (
                  <button
                    key={tr.id}
                    type="button"
                    onClick={() => onApplyTransition(tr.id)}
                    style={{
                      appearance: 'none',
                      textAlign: 'left',
                      padding: 0,
                      borderRadius: 8,
                      overflow: 'hidden',
                      background: 'var(--oc-surface, #FFFFFF)',
                      border: active
                        ? '1.5px solid var(--oc-primary, #0EA5E9)'
                        : '1px solid var(--oc-border, #E5E7EB)',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                    }}
                  >
                    <div
                      style={{
                        position: 'relative',
                        aspectRatio: '16 / 10',
                        background: 'var(--oc-subtle, #F1F3F5)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        overflow: 'hidden',
                      }}
                    >
                      <div style={{ position: 'absolute', inset: 0, display: 'flex' }}>
                        <div
                          style={{
                            flex: 1,
                            background: 'linear-gradient(135deg, #DBEAFE 0%, #BFDBFE 100%)',
                          }}
                        />
                        <div
                          style={{
                            flex: 1,
                            background: 'linear-gradient(135deg, #E0F2FE 0%, #BAE6FD 100%)',
                          }}
                        />
                      </div>

                      <svg
                        width="34"
                        height="22"
                        viewBox="0 0 36 24"
                        aria-hidden="true"
                        style={{ position: 'relative' }}
                      >
                        {tr.id === 'circleopen' ? (
                          <circle
                            cx="18"
                            cy="12"
                            r="7"
                            fill="rgba(14, 165, 233, 0.16)"
                            stroke="#0284C7"
                            strokeWidth="1.6"
                          />
                        ) : tr.id === 'slideup' ? (
                          <path
                            d="M12 16 L18 8 L24 16 M18 8 V19"
                            fill="none"
                            stroke="#0284C7"
                            strokeWidth="1.7"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        ) : tr.id === 'wipeleft' ? (
                          <path
                            d="M23 7 L14 12 L23 17 M12 6 V18"
                            fill="none"
                            stroke="#0284C7"
                            strokeWidth="1.7"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        ) : tr.id === 'none' ? (
                          <line
                            x1="18"
                            y1="4"
                            x2="18"
                            y2="20"
                            stroke="#475569"
                            strokeWidth="1.7"
                          />
                        ) : (
                          <path
                            d="M10 6 L26 18 V6 L10 18 Z"
                            fill="rgba(14, 165, 233, 0.18)"
                            stroke="#0284C7"
                            strokeWidth="1.5"
                            strokeLinejoin="round"
                          />
                        )}
                      </svg>

                      {tr.default_sec ? (
                        <span
                          className="studio-mono"
                          style={{
                            position: 'absolute',
                            right: 5,
                            bottom: 4,
                            fontSize: 9.5,
                            color: '#0F172A',
                            background: 'rgba(255, 255, 255, 0.85)',
                            padding: '1px 4px',
                            borderRadius: 4,
                          }}
                        >
                          {Number(tr.default_sec).toFixed(2)}s
                        </span>
                      ) : null}

                      {active ? (
                        <span
                          style={{
                            position: 'absolute',
                            top: 5,
                            right: 5,
                            width: 16,
                            height: 16,
                            borderRadius: '50%',
                            background: '#0EA5E9',
                            color: '#FFFFFF',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <Check size={10} strokeWidth={2.8} />
                        </span>
                      ) : null}
                    </div>

                    <div style={{ padding: '5px 8px 6px' }}>
                      <div
                        style={{
                          fontSize: 11.5,
                          fontWeight: active ? 600 : 500,
                          color: active
                            ? 'var(--oc-secondary-fg, #0284C7)'
                            : 'var(--oc-fg, #111827)',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {shortName}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* 6. SMART CAPTIONS TAB (智能字幕) */}
        {tab === 'captions' ? (
          <div
            className="oc-thin-scroll"
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: '9px 9px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            {CAPCUT_CAPTION_PRESETS.map((preset) => {
              const isSelected = activeCaptionId === preset.id;
              const parts = preset.sampleText.split(preset.sampleHighlight);
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handlePickCaptionPreset(preset)}
                  style={{
                    appearance: 'none',
                    textAlign: 'left',
                    padding: 0,
                    borderRadius: 8,
                    overflow: 'hidden',
                    background: 'var(--oc-surface, #FFFFFF)',
                    border: isSelected
                      ? '1.5px solid var(--oc-primary, #0EA5E9)'
                      : '1px solid var(--oc-border, #E5E7EB)',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                  }}
                >
                  <div
                    style={{
                      height: 50,
                      background: 'linear-gradient(135deg, #1E293B 0%, #0F172A 100%)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      position: 'relative',
                      padding: '0 10px',
                    }}
                  >
                    <span
                      style={{
                        padding: '3px 9px',
                        borderRadius: 5,
                        background: preset.bgColor,
                        color: preset.textColor,
                        fontSize: 12.5,
                        fontWeight: 700,
                        textShadow: '0 1px 3px rgba(0,0,0,0.8)',
                      }}
                    >
                      {parts[0]}
                      <span style={{ color: preset.highlightColor }}>
                        {preset.sampleHighlight}
                      </span>
                      {parts[1] || ''}
                    </span>
                  </div>

                  <div
                    style={{
                      padding: '6px 9px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <span
                      style={{
                        fontSize: 11.5,
                        fontWeight: 600,
                        color: isSelected
                          ? 'var(--oc-secondary-fg, #0284C7)'
                          : 'var(--oc-fg, #111827)',
                      }}
                    >
                      {preset.name}
                    </span>
                    <span style={{ fontSize: 10.5, color: 'var(--oc-muted, #6B7280)' }}>
                      {preset.tag}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        ) : null}

        {/* 7. COLOR GRADING & FILTERS TAB (滤镜调色) */}
        {tab === 'adjustment' ? (
          <div
            className="oc-thin-scroll"
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: '9px 9px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            {onAiCopilotOperation ? (
              <button
                type="button"
                disabled={busyOp !== ''}
                onClick={() => onAiCopilotOperation('cinema_teal_orange')}
                style={{
                  appearance: 'none',
                  width: '100%',
                  height: 30,
                  borderRadius: 8,
                  border: '1px solid var(--oc-secondary-border, #BAE6FD)',
                  background: 'var(--oc-secondary, #E0F2FE)',
                  color: 'var(--oc-secondary-fg, #0284C7)',
                  fontSize: 11.5,
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 5,
                  cursor: busyOp ? 'not-allowed' : 'pointer',
                }}
              >
                <Palette size={12.5} />
                一键套用电影感青橙调色
              </button>
            ) : null}

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                gap: 8,
              }}
            >
              {colorGrades.map((lut) => {
                const isSelected = activeColorGrade === lut.id;
                const presetVisual = LUT_PREVIEW_BACKDROPS[lut.id] || {
                  sky: 'linear-gradient(145deg, #25384E 0%, #3E5875 50%, #16202C 100%)',
                  glow: 'radial-gradient(circle at 68% 35%, rgba(56,189,248,0.34), transparent 58%)',
                  label: stripEmojis(lut.name).replace(/\s*\([^)]*\)/g, '').slice(0, 7),
                };
                const swatches = Array.isArray(lut.swatch)
                  ? lut.swatch
                  : ['#0F172A', '#0EA5E9', '#F8FAFC'];

                return (
                  <button
                    key={lut.id}
                    type="button"
                    onClick={() => onSelectColorGrade(lut.id)}
                    style={{
                      appearance: 'none',
                      textAlign: 'left',
                      padding: 0,
                      borderRadius: 8,
                      overflow: 'hidden',
                      background: 'var(--oc-surface, #FFFFFF)',
                      border: isSelected
                        ? '1.5px solid var(--oc-primary, #0EA5E9)'
                        : '1px solid var(--oc-border, #E5E7EB)',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                    }}
                  >
                    <div
                      style={{
                        position: 'relative',
                        aspectRatio: '16 / 10',
                        background: presetVisual.sky,
                        filter: lut.canvas_css_filter || 'none',
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          position: 'absolute',
                          inset: 0,
                          background: presetVisual.glow,
                        }}
                      />
                      <div
                        style={{
                          position: 'absolute',
                          left: 6,
                          bottom: 5,
                          display: 'flex',
                          gap: 3,
                        }}
                      >
                        {swatches.slice(0, 3).map((hex, i) => (
                          <span
                            key={i}
                            style={{
                              width: 8,
                              height: 8,
                              borderRadius: '50%',
                              background: hex,
                              border: '1px solid rgba(255,255,255,0.55)',
                            }}
                          />
                        ))}
                      </div>

                      {isSelected ? (
                        <span
                          style={{
                            position: 'absolute',
                            top: 5,
                            right: 5,
                            width: 17,
                            height: 17,
                            borderRadius: '50%',
                            background: '#0EA5E9',
                            color: '#FFFFFF',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <Check size={10.5} strokeWidth={2.8} />
                        </span>
                      ) : null}
                    </div>

                    <div style={{ padding: '5px 8px 6px' }}>
                      <div
                        style={{
                          fontSize: 11.5,
                          fontWeight: isSelected ? 600 : 500,
                          color: isSelected
                            ? 'var(--oc-secondary-fg, #0284C7)'
                            : 'var(--oc-fg, #111827)',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {presetVisual.label}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* 8. PROJECT & CANVAS SETTINGS TAB (工程与画布) */}
        {tab === 'settings' ? (
          <div
            className="oc-thin-scroll"
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: '10px 10px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div
              style={{
                padding: '9px 10px',
                borderRadius: 8,
                background: 'var(--oc-surface, #FFFFFF)',
                border: '1px solid var(--oc-border, #E5E7EB)',
                display: 'flex',
                flexDirection: 'column',
                gap: 7,
              }}
            >
              <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--oc-fg, #111827)' }}>
                成片画布比例
              </span>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                {[
                  { id: '9:16', title: '9:16 竖屏', sub: '抖音 / 小红书 / 视频号' },
                  { id: '16:9', title: '16:9 横屏', sub: 'B站 / 西瓜 / 公众号' },
                ].map((opt) => {
                  const active = aspectRatio === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChangeAspectRatio?.(opt.id)}
                      style={{
                        appearance: 'none',
                        textAlign: 'left',
                        padding: '7px 8px',
                        borderRadius: 7,
                        border: active
                          ? '1.5px solid var(--oc-primary, #0EA5E9)'
                          : '1px solid var(--oc-border, #E5E7EB)',
                        background: active
                          ? 'var(--oc-secondary, #E0F2FE)'
                          : 'var(--oc-panel, #F8FAFC)',
                        cursor: 'pointer',
                      }}
                    >
                      <div
                        style={{
                          fontSize: 12,
                          fontWeight: 600,
                          color: active
                            ? 'var(--oc-secondary-fg, #0284C7)'
                            : 'var(--oc-fg, #111827)',
                        }}
                      >
                        {opt.title}
                      </div>
                      <div style={{ fontSize: 10, color: 'var(--oc-muted, #6B7280)', marginTop: 2 }}>
                        {opt.sub}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div
              style={{
                padding: '9px 10px',
                borderRadius: 8,
                background: 'var(--oc-surface, #FFFFFF)',
                border: '1px solid var(--oc-border, #E5E7EB)',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--oc-fg, #111827)' }}>
                渲染规格与快捷键
              </span>
              <div style={{ fontSize: 11, color: 'var(--oc-muted, #6B7280)', lineHeight: 1.6 }}>
                <div>帧率规格：30fps 广播级流畅合成</div>
                <div>空格键：播放 / 暂停实时预览</div>
                <div>Ctrl + Z：二十步历史操作撤销</div>
              </div>
            </div>

            {capabilityBadges.length > 0 ? (
              <div
                style={{
                  padding: '9px 10px',
                  borderRadius: 8,
                  background: 'var(--oc-surface, #FFFFFF)',
                  border: '1px solid var(--oc-border, #E5E7EB)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--oc-fg, #111827)' }}>
                  已就绪底层剪辑内核
                </span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  {capabilityBadges.map((b) => (
                    <span
                      key={b}
                      className="studio-mono"
                      style={{
                        fontSize: 10,
                        padding: '2px 6px',
                        borderRadius: 5,
                        background: 'var(--oc-subtle, #F1F3F5)',
                        color: 'var(--oc-fg-secondary, #374151)',
                      }}
                    >
                      {b}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </aside>
  );
}
