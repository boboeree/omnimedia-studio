import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  ArrowLeftRight,
  ArrowLeftToLine,
  ArrowRightToLine,
  Bookmark,
  Copy,
  Eye,
  EyeOff,
  Layers,
  Link2,
  Magnet,
  Maximize2,
  Music,
  Save,
  Scissors,
  Snowflake,
  Sparkles,
  Trash2,
  Type,
  Video,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { toast } from 'sonner';
import { safeUrl, stripEmojis } from '@/lib/runtime';
import { clamp, formatRulerTick } from './keyframeMath';
import type { NleRichClip, NleRichTrack } from './nleTypes';

export interface NleTimelineProps {
  tracks: NleRichTrack[];
  durationSec: number;
  playheadSec: number;
  pxPerSec: number;
  selectedClipId: string | null;
  saving?: boolean;
  onPlayheadChange: (sec: number) => void;
  onZoomChange: (pxPerSec: number) => void;
  onFitZoom: () => void;
  onSelectClip: (clip: NleRichClip) => void;
  onSplitAtPlayhead: () => void;
  onDeleteSelectedClip: () => void;
  onSaveTimeline: () => void;
  onToggleTrackMute: (trackId: string) => void;
  onMoveOrTrimClip: (clipId: string, nextStartSec: number, nextDurationSec: number) => void;
}

const TRACK_GUTTER_W = 84;
const TIMELINE_LEFT_PAD = 12;
const ZOOM_MIN = 8;
const ZOOM_MAX = 240;
const ZOOM_STEP_FACTOR = 1.28;
const TIMELINE_FPS = 30;
const TRACK_GAP_PX = 5;

interface TrackVisualSpec {
  microTag: string;
  fullName: string;
  height: number;
  Icon: LucideIcon;
  hasAudio: boolean;
  canHide: boolean;
  kind: 'video' | 'pip' | 'fx' | 'subtitle' | 'voice' | 'bgm';
}

const TRACK_SPECS: Record<string, TrackVisualSpec> = {
  V1: {
    microTag: '主轨',
    fullName: '主视频轨 V1',
    height: 42,
    Icon: Video,
    hasAudio: true,
    canHide: true,
    kind: 'video',
  },
  V2: {
    microTag: '画中画',
    fullName: '画中画轨 V2',
    height: 42,
    Icon: Video,
    hasAudio: true,
    canHide: true,
    kind: 'pip',
  },
  FX: {
    microTag: '花字',
    fullName: '花字特效轨 FX',
    height: 28,
    Icon: Sparkles,
    hasAudio: false,
    canHide: true,
    kind: 'fx',
  },
  T1: {
    microTag: '字幕',
    fullName: '字幕轨 T1',
    height: 28,
    Icon: Type,
    hasAudio: false,
    canHide: true,
    kind: 'subtitle',
  },
  A1: {
    microTag: '配音',
    fullName: '人声配音轨 A1',
    height: 34,
    Icon: Music,
    hasAudio: true,
    canHide: false,
    kind: 'voice',
  },
  A2: {
    microTag: '配乐',
    fullName: '背景配乐轨 A2',
    height: 34,
    Icon: Music,
    hasAudio: true,
    canHide: false,
    kind: 'bgm',
  },
};

const TRANSITION_LABELS_ZH: Record<string, string> = {
  fade: '柔和叠化',
  dissolve: '胶片溶解',
  wipeleft: '左划擦除',
  slideup: '竖屏上推',
  circleopen: '圆环展开',
};

function zoomToSliderValue(pxPerSec: number): number {
  const clamped = clamp(pxPerSec, ZOOM_MIN, ZOOM_MAX);
  return clamp(Math.log(clamped / ZOOM_MIN) / Math.log(ZOOM_MAX / ZOOM_MIN), 0, 1);
}

function sliderValueToZoom(sliderVal: number): number {
  const ratio = clamp(sliderVal, 0, 1);
  return clamp(Math.round(ZOOM_MIN * Math.pow(ZOOM_MAX / ZOOM_MIN, ratio)), ZOOM_MIN, ZOOM_MAX);
}

const TIMELINE_SCOPED_CSS = `
.nle-tl-root {
  --tl-panel: var(--oc-panel, #F9FAFB);
  --tl-surface: var(--oc-surface, #FFFFFF);
  --tl-border: var(--oc-border, #E5E7EB);
  --tl-fg: var(--oc-fg, #111827);
  --tl-muted: var(--oc-muted, #6B7280);
  --tl-primary: var(--oc-primary, #0EA5E9);

  --tl-icon-fg: #374151;
  --tl-btn-hover: rgba(17, 24, 39, 0.055);
  --tl-btn-active: rgba(17, 24, 39, 0.09);
  --tl-scene-pill-bg: #EFEFEF;
  --tl-scene-pill-border: rgba(17, 24, 39, 0.08);
  --tl-scene-pill-sep: rgba(17, 24, 39, 0.13);
  --tl-active-bg: #E0F2FE;
  --tl-active-border: #BAE6FD;
  --tl-active-fg: #0284C7;
  --tl-slider-track: #E5E7EB;
  --tl-slider-thumb-bg: #FFFFFF;
  --tl-slider-thumb-border: #7DD3FC;

  --tl-ruler-bg: var(--oc-panel, #F9FAFB);
  --tl-ruler-major: #6B7280;
  --tl-ruler-sub: #9CA3AF;
  --tl-ruler-tick: #D1D5DB;

  --tl-gutter-bg: var(--oc-surface, #FFFFFF);
  --tl-gutter-tag: #9CA3AF;
  --tl-gutter-icon: #9CA3AF;
  --tl-gutter-selected: rgba(14, 165, 233, 0.055);
  --tl-lane-guide: #E5E7EB;
  --tl-lane-selected: rgba(14, 165, 233, 0.025);

  --tl-video-bg: #EFF6FF;
  --tl-video-border: #BFDBFE;
  --tl-video-fg: #1E3A8A;
  --tl-video-dur: rgba(30, 58, 138, 0.68);
  --tl-video-cell: rgba(147, 197, 253, 0.42);
  --tl-video-header: rgba(239, 246, 255, 0.78);

  --tl-sub-bg: #FEF3C7;
  --tl-sub-border: #FCD34D;
  --tl-sub-fg: #92400E;
  --tl-sub-bar: #D97706;

  --tl-fx-bg: #F3E8FF;
  --tl-fx-border: #D8B4FE;
  --tl-fx-fg: #6B21A8;
  --tl-fx-bar: #9333EA;

  --tl-a1-bg: #ECFDF5;
  --tl-a1-border: #A7F3D0;
  --tl-a1-fg: #065F46;
  --tl-a1-wave: #10B981;
  --tl-a1-gain: rgba(16, 185, 129, 0.34);

  --tl-a2-bg: #ECFEFF;
  --tl-a2-border: #A5F3FC;
  --tl-a2-fg: #155E75;
  --tl-a2-wave: #06B6D4;
  --tl-a2-gain: rgba(6, 182, 212, 0.34);
  --tl-audio-tag-bg: rgba(255, 255, 255, 0.72);

  --tl-trans-bg: #FFFFFF;
  --tl-trans-border: #BAE6FD;
  --tl-trans-fg: #0284C7;
  --tl-tip-bg: #111827;
  --tl-tip-fg: #F9FAFB;

  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: var(--tl-panel) !important;
  border: 1px solid var(--tl-border) !important;
  border-radius: 10px !important;
  padding: 0 !important;
  gap: 0 !important;
  user-select: none;
  -webkit-user-select: none;
  overflow: hidden;
  outline: none;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
}

.oc-dark .nle-tl-root,
.dark .nle-tl-root {
  --tl-panel: var(--oc-panel, #18181B);
  --tl-surface: var(--oc-surface, #141417);
  --tl-border: var(--oc-border, #27272A);
  --tl-fg: var(--oc-fg, #F4F4F5);
  --tl-muted: var(--oc-muted, #A1A1AA);
  --tl-primary: var(--oc-primary, #0EA5E9);

  --tl-icon-fg: #D4D4D8;
  --tl-btn-hover: rgba(255, 255, 255, 0.075);
  --tl-btn-active: rgba(255, 255, 255, 0.12);
  --tl-scene-pill-bg: #27272A;
  --tl-scene-pill-border: rgba(255, 255, 255, 0.1);
  --tl-scene-pill-sep: rgba(255, 255, 255, 0.15);
  --tl-active-bg: rgba(14, 165, 233, 0.16);
  --tl-active-border: rgba(56, 189, 248, 0.36);
  --tl-active-fg: #38BDF8;
  --tl-slider-track: #27272A;
  --tl-slider-thumb-bg: #18181B;
  --tl-slider-thumb-border: #38BDF8;

  --tl-ruler-bg: var(--oc-panel, #18181B);
  --tl-ruler-major: #A1A1AA;
  --tl-ruler-sub: #71717A;
  --tl-ruler-tick: #3F3F46;

  --tl-gutter-bg: var(--oc-surface, #141417);
  --tl-gutter-tag: #71717A;
  --tl-gutter-icon: #71717A;
  --tl-gutter-selected: rgba(14, 165, 233, 0.09);
  --tl-lane-guide: #27272A;
  --tl-lane-selected: rgba(14, 165, 233, 0.05);

  --tl-video-bg: #172554;
  --tl-video-border: rgba(96, 165, 250, 0.36);
  --tl-video-fg: #DBEAFE;
  --tl-video-dur: rgba(191, 219, 254, 0.76);
  --tl-video-cell: rgba(96, 165, 250, 0.22);
  --tl-video-header: rgba(15, 23, 42, 0.62);

  --tl-sub-bg: rgba(120, 53, 15, 0.44);
  --tl-sub-border: rgba(251, 191, 36, 0.45);
  --tl-sub-fg: #FDE68A;
  --tl-sub-bar: #FBBF24;

  --tl-fx-bg: rgba(88, 28, 135, 0.44);
  --tl-fx-border: rgba(192, 132, 252, 0.45);
  --tl-fx-fg: #E9D5FF;
  --tl-fx-bar: #C084FC;

  --tl-a1-bg: rgba(6, 78, 59, 0.42);
  --tl-a1-border: rgba(52, 211, 153, 0.38);
  --tl-a1-fg: #D1FAE5;
  --tl-a1-wave: #10B981;
  --tl-a1-gain: rgba(16, 185, 129, 0.36);

  --tl-a2-bg: rgba(22, 78, 99, 0.42);
  --tl-a2-border: rgba(34, 211, 238, 0.38);
  --tl-a2-fg: #CFFAFE;
  --tl-a2-wave: #06B6D4;
  --tl-a2-gain: rgba(6, 182, 212, 0.36);
  --tl-audio-tag-bg: rgba(15, 23, 42, 0.56);

  --tl-trans-bg: #27272A;
  --tl-trans-border: #38BDF8;
  --tl-trans-fg: #38BDF8;
  --tl-tip-bg: #F4F4F5;
  --tl-tip-fg: #18181B;
}

.nle-tl-toolbar {
  position: relative;
  height: 38px;
  min-height: 38px;
  padding: 0 8px;
  background: var(--tl-surface);
  border-bottom: 1px solid var(--tl-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-shrink: 0;
  z-index: 40;
}

.nle-tl-tip-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.nle-tl-tip-wrap[data-tip]::after {
  content: attr(data-tip);
  position: absolute;
  top: calc(100% + 5px);
  left: 50%;
  transform: translateX(-50%) translateY(-2px);
  padding: 3px 7px;
  border-radius: 5px;
  background: var(--tl-tip-bg);
  color: var(--tl-tip-fg);
  font-size: 11px;
  font-weight: 500;
  line-height: 1.2;
  white-space: nowrap;
  box-shadow: 0 4px 10px rgba(15, 23, 42, 0.16);
  opacity: 0;
  pointer-events: none;
  transition: opacity 90ms ease, transform 90ms ease;
  z-index: 90;
}

.nle-tl-tip-wrap[data-tip-align="left"]::after {
  left: 0;
  transform: translateX(0) translateY(-2px);
}

.nle-tl-tip-wrap[data-tip-align="right"]::after {
  left: auto;
  right: 0;
  transform: translateX(0) translateY(-2px);
}

.nle-tl-tip-wrap[data-tip]:hover::after {
  opacity: 1;
  transform: translateX(-50%) translateY(0);
}

.nle-tl-tip-wrap[data-tip-align="left"]:hover::after,
.nle-tl-tip-wrap[data-tip-align="right"]:hover::after {
  transform: translateX(0) translateY(0);
}

.nle-tl-tool-btn {
  appearance: none;
  width: 28px;
  height: 28px;
  padding: 0;
  border-radius: 7px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--tl-icon-fg);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 110ms ease, border-color 110ms ease, color 110ms ease, opacity 110ms ease;
}

.nle-tl-tool-btn:hover:not(:disabled) {
  background: var(--tl-btn-hover);
  color: var(--tl-fg);
}

.nle-tl-tool-btn:active:not(:disabled) {
  background: var(--tl-btn-active);
}

.nle-tl-tool-btn.is-active {
  background: var(--tl-active-bg) !important;
  border-color: var(--tl-active-border) !important;
  color: var(--tl-active-fg) !important;
}

.nle-tl-tool-btn:disabled {
  opacity: 0.38;
  cursor: not-allowed;
}

.nle-tl-scene-pill {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  height: 26px;
  padding: 4px 12px;
  border-radius: 9999px;
  background: var(--tl-scene-pill-bg);
  border: 1px solid var(--tl-scene-pill-border);
  color: var(--tl-fg);
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  white-space: nowrap;
  pointer-events: auto;
}

@media (max-width: 820px) {
  .nle-tl-scene-pill {
    position: static;
    transform: none;
  }
}

.nle-tl-zoom-slider {
  -webkit-appearance: none;
  appearance: none;
  width: 100px;
  height: 4px;
  border-radius: 9999px;
  outline: none;
  cursor: pointer;
  margin: 0 2px;
}

.nle-tl-zoom-slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--tl-slider-thumb-bg);
  border: 1.5px solid var(--tl-slider-thumb-border);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.14);
  cursor: pointer;
  transition: transform 100ms ease, border-color 100ms ease;
}

.nle-tl-zoom-slider::-webkit-slider-thumb:hover {
  transform: scale(1.1);
  border-color: var(--tl-primary);
}

.nle-tl-zoom-slider::-moz-range-thumb {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--tl-slider-thumb-bg);
  border: 1.5px solid var(--tl-slider-thumb-border);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.14);
  cursor: pointer;
}

.nle-tl-scroll {
  flex: 1;
  overflow-x: auto;
  overflow-y: auto;
  background: var(--tl-panel);
  position: relative;
  scrollbar-width: thin;
  scrollbar-color: var(--tl-border) transparent;
}

.nle-tl-scroll::-webkit-scrollbar {
  height: 7px;
  width: 7px;
}

.nle-tl-scroll::-webkit-scrollbar-track {
  background: transparent;
}

.nle-tl-scroll::-webkit-scrollbar-thumb {
  background: var(--tl-border);
  border-radius: 9999px;
}

.nle-tl-scroll::-webkit-scrollbar-thumb:hover {
  background: var(--tl-muted);
}

.nle-tl-gutter-icon-btn {
  appearance: none;
  width: 17px;
  height: 17px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--tl-gutter-icon);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
  transition: color 110ms ease, background-color 110ms ease;
}

.nle-tl-gutter-icon-btn:hover {
  color: var(--tl-fg);
  background: var(--tl-btn-hover);
}

.nle-tl-gutter-icon-btn.is-off {
  color: #EF4444;
}

.nle-tl-gutter-type-icon {
  color: var(--tl-gutter-icon);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  transition: color 110ms ease;
}

.nle-tl-track-row:hover .nle-tl-gutter-type-icon {
  color: var(--tl-fg);
}

.nle-tl-clip-wrap {
  transition: filter 100ms ease;
}

.nle-tl-clip-wrap:hover {
  filter: brightness(0.985);
}

.oc-dark .nle-tl-clip-wrap:hover,
.dark .nle-tl-clip-wrap:hover {
  filter: brightness(1.07);
}

.nle-tl-clip-wrap:active {
  cursor: grabbing;
}
`;

interface RulerTickItem {
  key: string;
  sec: number;
  kind: 'major' | 'sublabel' | 'minor';
  label?: string;
}

/**
 * OpenCut Adaptive Frame-Subdivided Ruler Engine (30fps):
 * - Close zoom (`pxPerSec >= 145`): `00:00  |  10f  |  20f  |  00:01  |  10f  |  20f  |  00:02`
 * - Medium-close (`88 <= pxPerSec < 145`): `00:00  |  15f  |  00:01  |  15f  |  00:02`
 * - Standard (`48 <= pxPerSec < 88`): `00:00  |  |  00:01  |  |  00:02` (10f / 20f hairlines)
 * - Overview (`28 <= pxPerSec < 48`): `00:00  |  .5s / 1s hairlines  |  00:02`
 * - Macro (`15 <= pxPerSec < 28`): `00:00  |  |  |  |  00:05  |  |  |  |  00:10`
 * - Wide (`pxPerSec < 15`): `00:00  |  00:05 sub  |  00:10`
 */
function buildOpenCutRulerTicks(
  durationSec: number,
  pxPerSec: number,
  maxWidthPx: number,
): RulerTickItem[] {
  const maxRenderableSec = Math.max(
    durationSec + 5,
    (maxWidthPx - TIMELINE_LEFT_PAD - 8) / Math.max(1, pxPerSec),
  );
  const items: RulerTickItem[] = [];

  if (pxPerSec >= 145) {
    // Frame-level 5f ticks -> major MM:SS at 0f, sublabels at 10f & 20f, hairlines at 5f, 15f, 25f
    const stepFrames = 5;
    const maxFrames = Math.ceil(maxRenderableSec * TIMELINE_FPS);
    for (let f = 0; f <= maxFrames; f += stepFrames) {
      const sec = f / TIMELINE_FPS;
      if (TIMELINE_LEFT_PAD + sec * pxPerSec > maxWidthPx - 6) break;
      const frameInSec = f % TIMELINE_FPS;
      if (frameInSec === 0) {
        items.push({
          key: `f_${f}`,
          sec,
          kind: 'major',
          label: formatRulerTick(Math.round(sec)),
        });
      } else if (frameInSec === 10 || frameInSec === 20) {
        items.push({
          key: `f_${f}`,
          sec,
          kind: 'sublabel',
          label: `${frameInSec}f`,
        });
      } else {
        items.push({ key: `f_${f}`, sec, kind: 'minor' });
      }
    }
    return items;
  }

  if (pxPerSec >= 88) {
    // 5f ticks -> major MM:SS every 1s, sublabel 15f at half-second, hairlines at 5f/10f/20f/25f
    const stepFrames = 5;
    const maxFrames = Math.ceil(maxRenderableSec * TIMELINE_FPS);
    for (let f = 0; f <= maxFrames; f += stepFrames) {
      const sec = f / TIMELINE_FPS;
      if (TIMELINE_LEFT_PAD + sec * pxPerSec > maxWidthPx - 6) break;
      const frameInSec = f % TIMELINE_FPS;
      if (frameInSec === 0) {
        items.push({
          key: `f_${f}`,
          sec,
          kind: 'major',
          label: formatRulerTick(Math.round(sec)),
        });
      } else if (frameInSec === 15) {
        items.push({
          key: `f_${f}`,
          sec,
          kind: 'sublabel',
          label: '15f',
        });
      } else {
        items.push({ key: `f_${f}`, sec, kind: 'minor' });
      }
    }
    return items;
  }

  if (pxPerSec >= 52) {
    // 10f ticks -> major MM:SS every 1s, hairlines at 10f and 20f
    const stepFrames = 10;
    const maxFrames = Math.ceil(maxRenderableSec * TIMELINE_FPS);
    for (let f = 0; f <= maxFrames; f += stepFrames) {
      const sec = f / TIMELINE_FPS;
      if (TIMELINE_LEFT_PAD + sec * pxPerSec > maxWidthPx - 6) break;
      const frameInSec = f % TIMELINE_FPS;
      if (frameInSec === 0) {
        items.push({
          key: `f_${f}`,
          sec,
          kind: 'major',
          label: formatRulerTick(Math.round(sec)),
        });
      } else {
        items.push({ key: `f_${f}`, sec, kind: 'minor' });
      }
    }
    return items;
  }

  if (pxPerSec >= 30) {
    // 0.5s (15f) ticks -> major MM:SS every 2s, hairlines every 0.5s
    const totalHalfSecs = Math.ceil(maxRenderableSec * 2);
    for (let h = 0; h <= totalHalfSecs; h += 1) {
      const sec = h * 0.5;
      if (TIMELINE_LEFT_PAD + sec * pxPerSec > maxWidthPx - 6) break;
      if (h % 4 === 0) {
        items.push({
          key: `h_${h}`,
          sec,
          kind: 'major',
          label: formatRulerTick(Math.round(sec)),
        });
      } else if (h % 2 === 0 && pxPerSec >= 44) {
        items.push({
          key: `h_${h}`,
          sec,
          kind: 'sublabel',
          label: formatRulerTick(Math.round(sec)),
        });
      } else {
        items.push({ key: `h_${h}`, sec, kind: 'minor' });
      }
    }
    return items;
  }

  if (pxPerSec >= 15) {
    // Default overview (e.g. 22 px/s): major MM:SS every 5s, crisp 1s hairlines
    const maxWholeSec = Math.ceil(maxRenderableSec);
    for (let s = 0; s <= maxWholeSec; s += 1) {
      if (TIMELINE_LEFT_PAD + s * pxPerSec > maxWidthPx - 6) break;
      if (s % 5 === 0) {
        items.push({
          key: `s_${s}`,
          sec: s,
          kind: 'major',
          label: formatRulerTick(s),
        });
      } else {
        items.push({ key: `s_${s}`, sec: s, kind: 'minor' });
      }
    }
    return items;
  }

  // Wide macro zoom (8..14 px/s): major MM:SS every 10s, hairlines every 2s
  const maxStep = Math.ceil(maxRenderableSec / 2);
  for (let k = 0; k <= maxStep; k += 1) {
    const sec = k * 2;
    if (TIMELINE_LEFT_PAD + sec * pxPerSec > maxWidthPx - 6) break;
    if (sec % 10 === 0) {
      items.push({
        key: `w_${k}`,
        sec,
        kind: 'major',
        label: formatRulerTick(sec),
      });
    } else {
      items.push({ key: `w_${k}`, sec, kind: 'minor' });
    }
  }
  return items;
}

function stripTransitionTag(raw: string): string {
  return raw.replace(/^(?:\[[a-z0-9_ -]+\]\s*)+/i, '').trim();
}

function getCleanClipLabel(clip: NleRichClip, tid: string, fallbackTag: string): string {
  let raw = '';
  if (tid === 'T1') {
    raw = clip.text || clip.title || '';
  } else if (tid === 'FX') {
    raw = clip.headline || clip.title || clip.text || '';
  } else {
    raw = clip.title || clip.text || clip.headline || fallbackTag;
  }
  const cleaned = stripTransitionTag(stripEmojis(raw));
  return cleaned || fallbackTag;
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Generates high-density, zoom-adaptive 1.6px waveform bar amplitudes sampled across exact
 * pixel width (`barWidth = 1.6px`, `gap = 1.4px` => `3.0px` pitch) so audio tracks render
 * crisp OpenCut / CapCut transients without horizontal SVG stretching at any zoom level.
 */
function sampleHighDensityWaveform(
  peaks: number[],
  barCount: number,
  seedKey: string,
  isVoice: boolean,
  gain = 1,
): number[] {
  const count = Math.max(2, barCount);
  const baseSeed = hashSeed(seedKey);
  const hasPeaks = peaks.length > 0;
  const gainScale = clamp(gain > 0 ? 0.65 + 0.35 * Math.min(gain, 1.5) : 0.15, 0.15, 1.18);
  const out = new Array<number>(count);

  for (let i = 0; i < count; i += 1) {
    const pos = count > 1 ? i / (count - 1) : 0.5;

    let env: number;
    if (hasPeaks) {
      if (peaks.length === 1) {
        env = clamp(Number(peaks[0]) || 0.4, 0.08, 0.96);
      } else {
        const fIdx = pos * (peaks.length - 1);
        const lo = Math.floor(fIdx);
        const hi = Math.min(peaks.length - 1, lo + 1);
        const frac = fIdx - lo;
        const v0 = Number(peaks[lo]) || 0.18;
        const v1 = Number(peaks[hi]) || 0.18;
        env = v0 + (v1 - v0) * frac;
      }
    } else {
      const phrase = Math.abs(Math.sin(pos * Math.PI * (isVoice ? 6.5 : 10.0) + (baseSeed % 7)));
      env = 0.22 + 0.66 * Math.pow(phrase, 0.7);
    }

    let h = baseSeed ^ Math.imul(i + 31, 2654435761);
    h = Math.imul(h ^ (h >>> 15), 2246822519);
    const micro = ((h >>> 0) % 1000) / 1000;

    let shaped: number;
    if (isVoice) {
      const pauseGate = env < 0.16 && i % 5 === 0 ? 0.42 : 1.0;
      shaped = env * (0.56 + 0.48 * micro) * pauseGate * gainScale;
    } else {
      const beatPulse = 0.88 + 0.15 * Math.sin(i * 1.5708);
      shaped = env * (0.64 + 0.36 * micro) * beatPulse * gainScale;
    }

    const edgeFade =
      count >= 8
        ? i === 0 || i === count - 1
          ? 0.55
          : i === 1 || i === count - 2
            ? 0.8
            : 1.0
        : 1.0;

    out[i] = clamp(shaped * edgeFade, 0.08, 0.94);
  }

  return out;
}

function getUniqueKeyframeTimes(clip: NleRichClip): number[] {
  const raw = Array.isArray(clip.keyframes) ? clip.keyframes : [];
  if (raw.length === 0) {
    return clip.has_keyframes ? [clip.duration_sec * 0.5] : [];
  }
  const sorted = raw
    .map((k) => clamp(Number(k.t ?? k.time_sec ?? 0) || 0, 0, Math.max(0.05, clip.duration_sec)))
    .sort((a, b) => a - b);
  const deduped: number[] = [];
  for (const t of sorted) {
    if (deduped.length === 0 || Math.abs(t - deduped[deduped.length - 1]) > 0.035) {
      deduped.push(t);
    }
  }
  return deduped;
}

function ToolbarIconButton({
  tooltip,
  onClick,
  disabled = false,
  isActive = false,
  tipAlign = 'center',
  children,
}: {
  tooltip: string;
  onClick: () => void;
  disabled?: boolean;
  isActive?: boolean;
  tipAlign?: 'left' | 'center' | 'right';
  children: React.ReactNode;
}) {
  return (
    <span
      className="nle-tl-tip-wrap"
      data-tip={tooltip}
      data-tip-align={tipAlign === 'center' ? undefined : tipAlign}
      title={tooltip}
    >
      <button
        type="button"
        className={`nle-tl-tool-btn${isActive ? ' is-active' : ''}`}
        disabled={disabled}
        aria-label={tooltip}
        aria-pressed={isActive || undefined}
        title={tooltip}
        onClick={(e) => {
          e.stopPropagation();
          if (!disabled) onClick();
        }}
      >
        {children}
      </button>
    </span>
  );
}

export function NleTimeline({
  tracks,
  durationSec,
  playheadSec,
  pxPerSec,
  selectedClipId,
  saving,
  onPlayheadChange,
  onZoomChange,
  onFitZoom,
  onSelectClip,
  onSplitAtPlayhead,
  onDeleteSelectedClip,
  onSaveTimeline,
  onToggleTrackMute,
  onMoveOrTrimClip,
}: NleTimelineProps) {
  const scrollWrapRef = useRef<HTMLDivElement | null>(null);
  const laneAreaRef = useRef<HTMLDivElement | null>(null);
  const cleanupDragRef = useRef<(() => void) | null>(null);

  const [snapEnabled, setSnapEnabled] = useState<boolean>(true);
  const [rippleEnabled, setRippleEnabled] = useState<boolean>(false);
  const [linkTracksEnabled, setLinkTracksEnabled] = useState<boolean>(false);
  const [bookmarksSec, setBookmarksSec] = useState<number[]>([]);
  const [freezeClipIds, setFreezeClipIds] = useState<Record<string, boolean>>({});
  const [audioOnlyMutedTracks, setAudioOnlyMutedTracks] = useState<Record<string, boolean>>({});
  const [activeSnapSec, setActiveSnapSec] = useState<number | null>(null);
  const [viewportWidthPx, setViewportWidthPx] = useState<number>(960);

  useEffect(() => {
    return () => {
      if (cleanupDragRef.current) {
        cleanupDragRef.current();
        cleanupDragRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const el = scrollWrapRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const updateSize = () => {
      setViewportWidthPx(Math.max(480, el.clientWidth - TRACK_GUTTER_W));
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const selectedClipEntry = useMemo(() => {
    if (!selectedClipId) return null;
    for (const trk of tracks) {
      const found = trk.clips.find((c) => c.id === selectedClipId);
      if (found) {
        return { clip: found, trackId: trk.id };
      }
    }
    return null;
  }, [selectedClipId, tracks]);

  const selectedClip = selectedClipEntry?.clip ?? null;
  const selectedTrackId = selectedClipEntry?.trackId ?? null;

  const canTrimLeftToPlayhead = Boolean(
    selectedClip &&
      playheadSec > selectedClip.start_sec + 0.08 &&
      playheadSec < selectedClip.start_sec + selectedClip.duration_sec - 0.15,
  );

  const canTrimRightToPlayhead = Boolean(
    selectedClip &&
      playheadSec > selectedClip.start_sec + 0.15 &&
      playheadSec < selectedClip.start_sec + selectedClip.duration_sec - 0.08,
  );

  const handleTrimLeftAtPlayhead = useCallback(() => {
    if (!selectedClip) return;
    const clipEnd = selectedClip.start_sec + selectedClip.duration_sec;
    if (playheadSec <= selectedClip.start_sec + 0.08 || playheadSec >= clipEnd - 0.15) {
      toast.info('请将蓝色播放头移至选中片段内部后再裁剪左端点');
      return;
    }
    const nextStart = Math.round(playheadSec * 100) / 100;
    const nextDur = Math.max(0.15, Math.round((clipEnd - nextStart) * 100) / 100);
    onMoveOrTrimClip(selectedClip.id, rippleEnabled ? selectedClip.start_sec : nextStart, nextDur);
    toast.success('已裁剪片段左端点至播放头');
  }, [onMoveOrTrimClip, playheadSec, rippleEnabled, selectedClip]);

  const handleTrimRightAtPlayhead = useCallback(() => {
    if (!selectedClip) return;
    const clipEnd = selectedClip.start_sec + selectedClip.duration_sec;
    if (playheadSec <= selectedClip.start_sec + 0.15 || playheadSec >= clipEnd - 0.08) {
      toast.info('请将蓝色播放头移至选中片段内部后再裁剪右端点');
      return;
    }
    const nextDur = Math.max(0.15, Math.round((playheadSec - selectedClip.start_sec) * 100) / 100);
    onMoveOrTrimClip(selectedClip.id, selectedClip.start_sec, nextDur);
    toast.success('已裁剪片段右端点至播放头');
  }, [onMoveOrTrimClip, playheadSec, selectedClip]);

  const handleCopySelectedClip = useCallback(() => {
    if (!selectedClip) return;
    const label = getCleanClipLabel(
      selectedClip,
      String(selectedClip.track_id || 'V1').toUpperCase(),
      '片段',
    );
    const clipEnd = Math.min(
      durationSec,
      Math.round((selectedClip.start_sec + selectedClip.duration_sec) * 100) / 100,
    );
    onPlayheadChange(clipEnd);
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(label).catch(() => {});
    }
    toast.success(`已复制「${label}」，播放头已定位至片段尾部`);
  }, [durationSec, onPlayheadChange, selectedClip]);

  const handleToggleFreezeFrame = useCallback(() => {
    if (!selectedClip) {
      toast.info('请先在轨道上选中需要定格的视频片段');
      return;
    }
    const tid = String(selectedClip.track_id || '').toUpperCase();
    if (tid !== 'V1' && tid !== 'V2') {
      toast.info('定格帧仅适用于视频与画中画轨道片段');
      return;
    }
    setFreezeClipIds((prev) => {
      const nextVal = !prev[selectedClip.id];
      toast.success(nextVal ? '已为当前片段添加定格帧标记' : '已取消定格帧标记');
      return { ...prev, [selectedClip.id]: nextVal };
    });
  }, [selectedClip]);

  const currentBookmarkMatch = useMemo(() => {
    return bookmarksSec.find((t) => Math.abs(t - playheadSec) < 0.08) ?? null;
  }, [bookmarksSec, playheadSec]);

  const handleToggleBookmark = useCallback(() => {
    const rounded = Math.round(playheadSec * 100) / 100;
    setBookmarksSec((prev) => {
      const existing = prev.find((t) => Math.abs(t - rounded) < 0.08);
      if (existing !== undefined) {
        toast.success(`已移除 ${formatRulerTick(rounded)} 处的时间标记`);
        return prev.filter((t) => t !== existing);
      }
      toast.success(`已在 ${formatRulerTick(rounded)} 添加时间标记`);
      return [...prev, rounded].sort((a, b) => a - b);
    });
  }, [playheadSec]);

  const timelineWidthPx = useMemo(
    () => Math.max(viewportWidthPx, 760, Math.ceil(durationSec * pxPerSec) + 140),
    [durationSec, pxPerSec, viewportWidthPx],
  );

  const rulerTicks = useMemo(
    () => buildOpenCutRulerTicks(durationSec, pxPerSec, timelineWidthPx),
    [durationSec, pxPerSec, timelineWidthPx],
  );

  const snapPointsSec = useMemo(() => {
    const pts = new Set<number>([0, Math.round(playheadSec * 100) / 100]);
    bookmarksSec.forEach((b) => pts.add(Math.round(b * 100) / 100));
    tracks.forEach((trk) => {
      trk.clips.forEach((c) => {
        pts.add(Math.round(c.start_sec * 100) / 100);
        pts.add(Math.round((c.start_sec + c.duration_sec) * 100) / 100);
      });
    });
    return Array.from(pts);
  }, [bookmarksSec, playheadSec, tracks]);

  const clientXToTime = useCallback(
    (clientX: number) => {
      const el = laneAreaRef.current;
      if (!el) return playheadSec;
      const rect = el.getBoundingClientRect();
      const relX = clientX - rect.left - TRACK_GUTTER_W - TIMELINE_LEFT_PAD;
      return clamp(Math.round((relX / pxPerSec) * 100) / 100, 0, durationSec);
    },
    [durationSec, playheadSec, pxPerSec],
  );

  const handleStartScrub = useCallback(
    (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();

      if (cleanupDragRef.current) {
        cleanupDragRef.current();
      }

      onPlayheadChange(clientXToTime(e.clientX));

      const onMove = (ev: PointerEvent) => {
        onPlayheadChange(clientXToTime(ev.clientX));
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        cleanupDragRef.current = null;
      };
      cleanupDragRef.current = onUp;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [clientXToTime, onPlayheadChange],
  );

  const handleClipDragStart = useCallback(
    (
      e: React.PointerEvent,
      clip: NleRichClip,
      track: NleRichTrack,
      mode: 'move' | 'trim_left' | 'trim_right',
    ) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      onSelectClip(clip);

      if (cleanupDragRef.current) {
        cleanupDragRef.current();
      }

      const startX = e.clientX;
      const origStart = clip.start_sec;
      const origDur = clip.duration_sec;
      const origEnd = origStart + origDur;
      const snapTolSec = (rippleEnabled ? 11 : 7) / Math.max(8, pxPerSec);
      const isMainTrackMove = mode === 'move' && linkTracksEnabled && track.id.toUpperCase() === 'V1';
      const linkedPeers: Array<{ id: string; origStart: number; origDur: number }> = isMainTrackMove
        ? tracks
            .filter((t) => t.id.toUpperCase() !== 'V1' && t.id.toUpperCase() !== 'A2')
            .flatMap((t) =>
              t.clips
                .filter((c) => c.start_sec >= origStart - 0.03 && c.start_sec < origEnd - 0.05)
                .map((c) => ({ id: c.id, origStart: c.start_sec, origDur: c.duration_sec })),
            )
        : [];

      // Previous clip tail on same track for ripple magnetic abutment
      const prevTailSec = track.clips
        .filter((c) => c.id !== clip.id && c.start_sec + c.duration_sec <= origStart + 0.05)
        .reduce((acc, c) => Math.max(acc, c.start_sec + c.duration_sec), 0);

      const candidates = snapPointsSec.filter(
        (pt) => Math.abs(pt - origStart) > 0.005 && Math.abs(pt - origEnd) > 0.005,
      );
      if (!candidates.includes(0)) candidates.push(0);
      candidates.push(Math.round(playheadSec * 100) / 100);
      if (rippleEnabled && !candidates.includes(Math.round(prevTailSec * 100) / 100)) {
        candidates.push(Math.round(prevTailSec * 100) / 100);
      }

      const findSnap = (targetSec: number): { val: number; snapped: number | null } => {
        if (!snapEnabled && !rippleEnabled) return { val: targetSec, snapped: null };
        let bestPt: number | null = null;
        let bestDist = snapTolSec;
        for (const pt of candidates) {
          const d = Math.abs(targetSec - pt);
          if (d <= bestDist) {
            bestDist = d;
            bestPt = pt;
          }
        }
        return bestPt !== null
          ? { val: Math.round(bestPt * 100) / 100, snapped: bestPt }
          : { val: targetSec, snapped: null };
      };

      const onMove = (ev: PointerEvent) => {
        const dxPx = ev.clientX - startX;
        if (Math.abs(dxPx) < 1.5) return;
        const dxSec = dxPx / pxPerSec;

        if (mode === 'move') {
          let nextStart = Math.max(0, Math.round((origStart + dxSec) * 100) / 100);
          const leftSnap = findSnap(nextStart);
          if (leftSnap.snapped !== null) {
            nextStart = leftSnap.val;
            setActiveSnapSec(leftSnap.snapped);
          } else {
            const rightSnap = findSnap(nextStart + origDur);
            if (rightSnap.snapped !== null && rightSnap.val - origDur >= 0) {
              nextStart = Math.round((rightSnap.val - origDur) * 100) / 100;
              setActiveSnapSec(rightSnap.snapped);
            } else {
              setActiveSnapSec(null);
            }
          }
          onMoveOrTrimClip(clip.id, nextStart, origDur);
          if (linkedPeers.length > 0) {
            const appliedDelta = nextStart - origStart;
            linkedPeers.forEach((peer) => {
              const peerNext = Math.max(0, Math.round((peer.origStart + appliedDelta) * 100) / 100);
              onMoveOrTrimClip(peer.id, peerNext, peer.origDur);
            });
          }
        } else if (mode === 'trim_left') {
          let nextStart = clamp(
            Math.round((origStart + dxSec) * 100) / 100,
            0,
            Math.max(0, origEnd - 0.2),
          );
          const leftSnap = findSnap(nextStart);
          if (leftSnap.snapped !== null && leftSnap.val <= origEnd - 0.2) {
            nextStart = leftSnap.val;
            setActiveSnapSec(leftSnap.snapped);
          } else {
            setActiveSnapSec(null);
          }
          const nextDur = Math.max(0.2, Math.round((origEnd - nextStart) * 100) / 100);
          onMoveOrTrimClip(clip.id, nextStart, nextDur);
        } else {
          let nextEnd = Math.max(origStart + 0.2, Math.round((origEnd + dxSec) * 100) / 100);
          const rightSnap = findSnap(nextEnd);
          if (rightSnap.snapped !== null && rightSnap.val >= origStart + 0.2) {
            nextEnd = rightSnap.val;
            setActiveSnapSec(rightSnap.snapped);
          } else {
            setActiveSnapSec(null);
          }
          const nextDur = Math.max(0.2, Math.round((nextEnd - origStart) * 100) / 100);
          onMoveOrTrimClip(clip.id, origStart, nextDur);
        }
      };

      const onUp = () => {
        setActiveSnapSec(null);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        cleanupDragRef.current = null;
      };
      cleanupDragRef.current = onUp;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [
      linkTracksEnabled,
      onMoveOrTrimClip,
      onSelectClip,
      playheadSec,
      pxPerSec,
      rippleEnabled,
      snapEnabled,
      snapPointsSec,
      tracks,
    ],
  );

  const handleTimelineWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const factor = Math.exp(-e.deltaY * 0.0025);
        const nextZoom = clamp(Math.round(pxPerSec * factor), ZOOM_MIN, ZOOM_MAX);
        onZoomChange(nextZoom);
      }
    },
    [onZoomChange, pxPerSec],
  );

  const handleRootKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLElement>) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase() || '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        e.stopPropagation();
        onSplitAtPlayhead();
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedClipId) {
        e.preventDefault();
        e.stopPropagation();
        onDeleteSelectedClip();
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const step = 1 / TIMELINE_FPS;
        const next = clamp(
          Math.round((playheadSec + (e.key === 'ArrowRight' ? step : -step)) * 1000) / 1000,
          0,
          durationSec,
        );
        onPlayheadChange(next);
      }
    },
    [durationSec, onDeleteSelectedClip, onPlayheadChange, onSplitAtPlayhead, playheadSec, selectedClipId],
  );

  const clampedZoom = clamp(Math.round(pxPerSec), ZOOM_MIN, ZOOM_MAX);
  const sliderVal = zoomToSliderValue(clampedZoom);
  const sliderPct = Math.round(sliderVal * 1000) / 10;
  const playheadLeftPx = TRACK_GUTTER_W + TIMELINE_LEFT_PAD + playheadSec * pxPerSec;

  const stepZoom = useCallback(
    (direction: 'in' | 'out') => {
      const raw =
        direction === 'in'
          ? Math.max(clampedZoom + 2, Math.round(clampedZoom * ZOOM_STEP_FACTOR))
          : Math.min(clampedZoom - 2, Math.round(clampedZoom / ZOOM_STEP_FACTOR));
      onZoomChange(clamp(raw, ZOOM_MIN, ZOOM_MAX));
    },
    [clampedZoom, onZoomChange],
  );

  return (
    <section
      className="omnicut-timeline-area nle-tl-root"
      aria-label="时间轴轨道面板"
      tabIndex={-1}
      onKeyDown={handleRootKeyDown}
    >
      <style>{TIMELINE_SCOPED_CSS}</style>

      {/* 1. Exact OpenCut 38px Timeline Toolbar (timeline-toolbar.tsx + image.png 1:1) */}
      <div className="nle-tl-toolbar">
        {/* Left Icon Cluster (gap: 2px, crisp 15px stroke-1.65 28x28 ghost buttons) */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 2, minWidth: 0 }}>
          <ToolbarIconButton
            tooltip="分割片段 (Ctrl+B)"
            tipAlign="left"
            onClick={onSplitAtPlayhead}
          >
            <Scissors size={15} strokeWidth={1.65} />
          </ToolbarIconButton>

          <ToolbarIconButton
            tooltip="裁剪左端点"
            disabled={!canTrimLeftToPlayhead}
            onClick={handleTrimLeftAtPlayhead}
          >
            <ArrowLeftToLine size={15} strokeWidth={1.65} />
          </ToolbarIconButton>

          <ToolbarIconButton
            tooltip="裁剪右端点"
            disabled={!canTrimRightToPlayhead}
            onClick={handleTrimRightAtPlayhead}
          >
            <ArrowRightToLine size={15} strokeWidth={1.65} />
          </ToolbarIconButton>

          <ToolbarIconButton
            tooltip="主副轨联动"
            isActive={linkTracksEnabled}
            onClick={() => {
              setLinkTracksEnabled((v) => {
                const next = !v;
                toast.success(next ? '已开启主副轨联动' : '已关闭主副轨联动');
                return next;
              });
            }}
          >
            <Link2 size={15} strokeWidth={1.65} />
          </ToolbarIconButton>

          <ToolbarIconButton
            tooltip="复制片段"
            disabled={!selectedClip}
            onClick={handleCopySelectedClip}
          >
            <Copy size={15} strokeWidth={1.65} />
          </ToolbarIconButton>

          <ToolbarIconButton
            tooltip="定格帧"
            isActive={Boolean(selectedClip && freezeClipIds[selectedClip.id])}
            disabled={!selectedClip}
            onClick={handleToggleFreezeFrame}
          >
            <Snowflake size={15} strokeWidth={1.65} />
          </ToolbarIconButton>

          <ToolbarIconButton
            tooltip="删除选中片段 (Delete)"
            disabled={!selectedClipId}
            onClick={onDeleteSelectedClip}
          >
            <Trash2 size={15} strokeWidth={1.65} />
          </ToolbarIconButton>

          {/* 1px x 16px #E5E7EB Vertical Divider */}
          <div
            aria-hidden="true"
            style={{
              width: 1,
              height: 16,
              background: 'var(--tl-border)',
              margin: '0 4px',
              flexShrink: 0,
            }}
          />

          <ToolbarIconButton
            tooltip="添加时间标记"
            isActive={currentBookmarkMatch !== null}
            onClick={handleToggleBookmark}
          >
            <Bookmark size={15} strokeWidth={1.65} />
          </ToolbarIconButton>

          <ToolbarIconButton
            tooltip={saving ? '正在保存草稿...' : '保存草稿时间轴'}
            disabled={Boolean(saving)}
            onClick={onSaveTimeline}
          >
            <Save size={15} strokeWidth={1.65} />
          </ToolbarIconButton>
        </div>

        {/* Dead-Center Scene Pill (matching "Main scene [layers]" in image.png 1:1) */}
        <div
          className="nle-tl-scene-pill"
          title={`当前场景：主时间轴（共 ${tracks.length} 条轨道）`}
        >
          <span>主时间轴 · {tracks.length} 轨</span>
          <span
            aria-hidden="true"
            style={{
              width: 1,
              height: 13,
              background: 'var(--tl-scene-pill-sep)',
              flexShrink: 0,
            }}
          />
          <Layers size={13} strokeWidth={1.65} style={{ opacity: 0.85, flexShrink: 0 }} />
        </div>

        {/* Right Snap & Zoom Cluster (matching image.png 1:1) */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
          <ToolbarIconButton
            tooltip="自动磁吸对齐"
            isActive={snapEnabled}
            onClick={() => setSnapEnabled((v) => !v)}
          >
            <Magnet size={15} strokeWidth={1.65} />
          </ToolbarIconButton>

          <ToolbarIconButton
            tooltip="波纹自动贴合"
            isActive={rippleEnabled}
            onClick={() => {
              setRippleEnabled((v) => {
                const next = !v;
                toast.success(next ? '已开启波纹自动贴合' : '已关闭波纹自动贴合');
                return next;
              });
            }}
          >
            <ArrowLeftRight size={15} strokeWidth={1.65} />
          </ToolbarIconButton>

          {/* 1px x 16px #E5E7EB Vertical Divider */}
          <div
            aria-hidden="true"
            style={{
              width: 1,
              height: 16,
              background: 'var(--tl-border)',
              margin: '0 4px',
              flexShrink: 0,
            }}
          />

          <ToolbarIconButton
            tooltip="缩小时间轴"
            onClick={() => stepZoom('out')}
          >
            <ZoomOut size={15} strokeWidth={1.65} />
          </ToolbarIconButton>

          <input
            type="range"
            className="nle-tl-zoom-slider"
            min={0}
            max={1}
            step={0.005}
            value={sliderVal}
            aria-label="时间轴缩放比例"
            title="拖拽调节时间轴缩放"
            onChange={(e) => onZoomChange(sliderValueToZoom(Number(e.target.value)))}
            style={{
              background: `linear-gradient(90deg, var(--tl-primary) 0%, var(--tl-primary) ${sliderPct}%, var(--tl-slider-track) ${sliderPct}%, var(--tl-slider-track) 100%)`,
            }}
          />

          <ToolbarIconButton
            tooltip="放大时间轴"
            onClick={() => stepZoom('in')}
          >
            <ZoomIn size={15} strokeWidth={1.65} />
          </ToolbarIconButton>

          <ToolbarIconButton
            tooltip="适应全片"
            tipAlign="right"
            onClick={onFitZoom}
          >
            <Maximize2 size={14} strokeWidth={1.65} />
          </ToolbarIconButton>
        </div>
      </div>

      {/* 2 & 3 & 4. Scrollable OpenCut Frame-Subdivided Ruler + Whisper-Clean 84px Gutter + Track Lanes */}
      <div
        ref={scrollWrapRef}
        className="nle-tl-scroll"
        onWheel={handleTimelineWheel}
      >
        <div
          ref={laneAreaRef}
          style={{
            width: TRACK_GUTTER_W + timelineWidthPx,
            minWidth: '100%',
            minHeight: '100%',
            position: 'relative',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {/* 2. Exact OpenCut Frame-Subdivided Time Ruler (26px height) */}
          <div
            onPointerDown={handleStartScrub}
            role="slider"
            tabIndex={0}
            aria-label="时间轴刻度标尺"
            aria-valuemin={0}
            aria-valuemax={durationSec}
            aria-valuenow={Math.round(playheadSec * 100) / 100}
            style={{
              display: 'flex',
              height: 26,
              minHeight: 26,
              position: 'sticky',
              top: 0,
              zIndex: 24,
              background: 'var(--tl-ruler-bg)',
              borderBottom: '1px solid var(--tl-border)',
              cursor: 'ew-resize',
            }}
          >
            {/* Whisper-clean 84px top-left gutter corner */}
            <div
              onPointerDown={(e) => e.stopPropagation()}
              style={{
                width: TRACK_GUTTER_W,
                flexShrink: 0,
                position: 'sticky',
                left: 0,
                zIndex: 32,
                background: 'var(--tl-gutter-bg)',
                borderRight: '1px solid var(--tl-border)',
                cursor: 'default',
              }}
            />

            {/* Ruler Adaptive Ticks (MM:SS + 10f/20f/15f + 4px #D1D5DB hairlines) */}
            <div style={{ position: 'relative', flex: 1, height: '100%' }}>
              {rulerTicks.map((tick) => {
                const x = TIMELINE_LEFT_PAD + tick.sec * pxPerSec;
                const isZero = tick.sec < 0.001;

                if (tick.kind === 'major') {
                  return (
                    <span
                      key={tick.key}
                      className="studio-mono"
                      style={{
                        position: 'absolute',
                        left: x,
                        top: 6,
                        transform: isZero ? 'none' : 'translateX(-50%)',
                        fontSize: 10.5,
                        lineHeight: 1,
                        fontWeight: 500,
                        color: 'var(--tl-ruler-major)',
                        fontVariantNumeric: 'tabular-nums',
                        whiteSpace: 'nowrap',
                        pointerEvents: 'none',
                      }}
                    >
                      {tick.label}
                    </span>
                  );
                }

                if (tick.kind === 'sublabel') {
                  return (
                    <span
                      key={tick.key}
                      className="studio-mono"
                      style={{
                        position: 'absolute',
                        left: x,
                        top: 7,
                        transform: 'translateX(-50%)',
                        fontSize: 9.5,
                        lineHeight: 1,
                        color: 'var(--tl-ruler-sub)',
                        fontVariantNumeric: 'tabular-nums',
                        whiteSpace: 'nowrap',
                        pointerEvents: 'none',
                      }}
                    >
                      {tick.label}
                    </span>
                  );
                }

                return (
                  <div
                    key={tick.key}
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      left: x,
                      top: 9,
                      width: 1,
                      height: 4,
                      background: 'var(--tl-ruler-tick)',
                      pointerEvents: 'none',
                    }}
                  />
                );
              })}

              {/* Interactive OpenCut Sky-Blue Time Bookmark Markers */}
              {bookmarksSec.map((bSec) => {
                const bx = TIMELINE_LEFT_PAD + bSec * pxPerSec;
                return (
                  <button
                    key={bSec}
                    type="button"
                    title={`时间标记 ${formatRulerTick(bSec)}（点击跳转）`}
                    aria-label={`跳转至时间标记 ${formatRulerTick(bSec)}`}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onPlayheadChange(bSec);
                    }}
                    style={{
                      position: 'absolute',
                      left: bx,
                      bottom: 1,
                      transform: 'translateX(-50%)',
                      width: 10,
                      height: 11,
                      padding: 0,
                      border: 'none',
                      background: 'transparent',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      zIndex: 4,
                    }}
                  >
                    <svg width="8" height="10" viewBox="0 0 8 10" fill="none" aria-hidden="true">
                      <path
                        d="M1 0.5H7C7.28 0.5 7.5 0.72 7.5 1V9.1L4 7.1L0.5 9.1V1C0.5 0.72 0.72 0.5 1 0.5Z"
                        fill="#0EA5E9"
                      />
                    </svg>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3 & 4. Whisper-Clean 84px Left Track Gutter & OpenCut Dashed Drop-Guide Track Lanes */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: TRACK_GAP_PX,
              padding: '6px 0 10px',
              flex: 1,
              position: 'relative',
            }}
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                onPlayheadChange(clientXToTime(e.clientX));
              }
            }}
          >
            {tracks.map((track) => {
              const tid = track.id.toUpperCase();
              const spec: TrackVisualSpec = TRACK_SPECS[tid] || {
                microTag: stripEmojis(track.name || tid).slice(0, 3),
                fullName: stripEmojis(track.name || tid),
                height: 34,
                Icon: Video,
                hasAudio: true,
                canHide: true,
                kind: 'video',
              };
              const TrackTypeIcon = spec.Icon;
              const isVideoLike = spec.kind === 'video' || spec.kind === 'pip';
              const isPillOverlay = spec.kind === 'subtitle' || spec.kind === 'fx';
              const isAudio = spec.kind === 'voice' || spec.kind === 'bgm';
              const isTrackSelected = selectedTrackId === track.id;
              const isTrackHiddenOrMuted = Boolean(track.muted);
              const isTrackAudioMuted = isTrackHiddenOrMuted || Boolean(audioOnlyMutedTracks[track.id]);

              return (
                <div
                  key={track.id}
                  className="nle-tl-track-row"
                  style={{
                    display: 'flex',
                    height: spec.height,
                    minHeight: spec.height,
                    opacity: isTrackHiddenOrMuted ? 0.48 : 1,
                    transition: 'opacity 120ms ease',
                  }}
                >
                  {/* Whisper-Clean 84px Sticky Left Track Gutter */}
                  <div
                    style={{
                      width: TRACK_GUTTER_W,
                      flexShrink: 0,
                      position: 'sticky',
                      left: 0,
                      zIndex: 30,
                      background: isTrackSelected
                        ? 'linear-gradient(0deg, var(--tl-gutter-selected), var(--tl-gutter-selected)), var(--tl-gutter-bg)'
                        : 'var(--tl-gutter-bg)',
                      borderRight: '1px solid var(--tl-border)',
                      padding: '0 8px',
                      display: 'flex',
                      flexDirection: isVideoLike ? 'column' : 'row',
                      alignItems: isVideoLike ? 'stretch' : 'center',
                      justifyContent: isVideoLike ? 'center' : 'space-between',
                      gap: isVideoLike ? 2 : 3,
                    }}
                  >
                    <span
                      title={spec.fullName}
                      style={{
                        fontSize: 10.5,
                        fontWeight: 500,
                        lineHeight: 1.1,
                        color: 'var(--tl-gutter-tag)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {spec.microTag}
                    </span>

                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'flex-end',
                        gap: 3,
                        flexShrink: 0,
                      }}
                    >
                      {spec.hasAudio ? (
                        <button
                          type="button"
                          className={`nle-tl-gutter-icon-btn${isTrackAudioMuted ? ' is-off' : ''}`}
                          aria-label={isTrackAudioMuted ? `取消静音 ${spec.fullName}` : `静音 ${spec.fullName}`}
                          title={isTrackAudioMuted ? `取消静音 ${spec.microTag}` : `静音 ${spec.microTag}`}
                          onClick={() => {
                            if (isAudio) {
                              onToggleTrackMute(track.id);
                            } else {
                              setAudioOnlyMutedTracks((prev) => ({
                                ...prev,
                                [track.id]: !prev[track.id],
                              }));
                            }
                          }}
                        >
                          {isTrackAudioMuted ? (
                            <VolumeX size={13.5} strokeWidth={1.6} />
                          ) : (
                            <Volume2 size={13.5} strokeWidth={1.6} />
                          )}
                        </button>
                      ) : null}

                      {spec.canHide ? (
                        <button
                          type="button"
                          className={`nle-tl-gutter-icon-btn${isTrackHiddenOrMuted ? ' is-off' : ''}`}
                          aria-label={isTrackHiddenOrMuted ? `显示 ${spec.fullName}` : `隐藏 ${spec.fullName}`}
                          title={isTrackHiddenOrMuted ? `显示 ${spec.microTag}` : `隐藏 ${spec.microTag}`}
                          onClick={() => onToggleTrackMute(track.id)}
                        >
                          {isTrackHiddenOrMuted ? (
                            <EyeOff size={13.5} strokeWidth={1.6} />
                          ) : (
                            <Eye size={13.5} strokeWidth={1.6} />
                          )}
                        </button>
                      ) : null}

                      <span className="nle-tl-gutter-type-icon" title={spec.fullName}>
                        <TrackTypeIcon size={13.5} strokeWidth={1.6} />
                      </span>
                    </div>
                  </div>

                  {/* OpenCut Track Lane with Subtle Rounded 1px Dashed #E5E7EB Drop-Lane Guide */}
                  <div
                    onClick={(e) => {
                      if (e.target === e.currentTarget) {
                        onPlayheadChange(clientXToTime(e.clientX));
                      }
                    }}
                    style={{
                      position: 'relative',
                      flex: 1,
                      height: '100%',
                      background: isTrackSelected ? 'var(--tl-lane-selected)' : 'transparent',
                    }}
                  >
                    {/* Subtle Rounded 1px Dashed Drop-Lane Guide (matching image.png 1:1) */}
                    <div
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        left: TIMELINE_LEFT_PAD,
                        right: 10,
                        top: 0,
                        bottom: 0,
                        borderRadius: isVideoLike ? 7 : 6,
                        border: '1px dashed var(--tl-lane-guide)',
                        pointerEvents: 'none',
                      }}
                    />

                    {track.clips.map((clip, clipIdx) => {
                      const leftPx = TIMELINE_LEFT_PAD + clip.start_sec * pxPerSec;
                      const rawWidthPx = clip.duration_sec * pxPerSec;
                      const clipWidthPx = Math.max(8, Math.round((rawWidthPx - 1) * 10) / 10);
                      const isSelected = selectedClipId === clip.id;
                      const cleanLabel = getCleanClipLabel(clip, tid, spec.microTag);
                      const rawTransition = String(clip.transition_in || '').trim().toLowerCase();
                      const hasTransition = Boolean(rawTransition && rawTransition !== 'none');
                      const transitionNameZh =
                        TRANSITION_LABELS_ZH[rawTransition] || rawTransition;
                      const kfTimes = getUniqueKeyframeTimes(clip);
                      const isFrozen = Boolean(freezeClipIds[clip.id]);

                      const thumbHref =
                        clip.thumbnail_url && safeUrl(clip.thumbnail_url) !== '#'
                          ? safeUrl(clip.thumbnail_url)
                          : '';

                      const borderRadius = isVideoLike ? 7 : 6;
                      let surfaceBg = 'var(--tl-video-bg)';
                      let borderColor = 'var(--tl-video-border)';
                      let textColor = 'var(--tl-video-fg)';

                      if (spec.kind === 'subtitle') {
                        surfaceBg = 'var(--tl-sub-bg)';
                        borderColor = 'var(--tl-sub-border)';
                        textColor = 'var(--tl-sub-fg)';
                      } else if (spec.kind === 'fx') {
                        surfaceBg = 'var(--tl-fx-bg)';
                        borderColor = 'var(--tl-fx-border)';
                        textColor = 'var(--tl-fx-fg)';
                      } else if (spec.kind === 'voice') {
                        surfaceBg = 'var(--tl-a1-bg)';
                        borderColor = 'var(--tl-a1-border)';
                        textColor = 'var(--tl-a1-fg)';
                      } else if (spec.kind === 'bgm') {
                        surfaceBg = 'var(--tl-a2-bg)';
                        borderColor = 'var(--tl-a2-border)';
                        textColor = 'var(--tl-a2-fg)';
                      }

                      // High-density 1.6px SVG audio waveform sampling (barWidth=1.6, gap=1.4 => 3.0px pitch)
                      const innerWaveW = isAudio ? Math.max(6, Math.floor(clipWidthPx - 6)) : 0;
                      const waveBarCount = isAudio ? Math.max(2, Math.floor(innerWaveW / 3.0)) : 0;
                      const waveHeight = Math.max(16, spec.height - 6);
                      const clipGain = typeof clip.gain === 'number' ? clip.gain : 1;
                      const gainLineY = clamp(
                        waveHeight * (1 - 0.52 * clamp(clipGain, 0.1, 1.6)),
                        4,
                        waveHeight - 4,
                      );
                      const waveSamples = isAudio
                        ? sampleHighDensityWaveform(
                            Array.isArray(clip.waveform_peaks) ? clip.waveform_peaks : [],
                            waveBarCount,
                            `${tid}_${clip.id}`,
                            spec.kind === 'voice',
                            clipGain,
                          )
                        : [];
                      const waveColor =
                        spec.kind === 'voice' ? 'var(--tl-a1-wave)' : 'var(--tl-a2-wave)';
                      const gainStrokeColor =
                        spec.kind === 'voice' ? 'var(--tl-a1-gain)' : 'var(--tl-a2-gain)';

                      const handleW = clipWidthPx >= 24 ? 6 : 4;
                      const zOrder = isSelected
                        ? 16
                        : clip.duration_sec < 1.2
                          ? 6 + (clipIdx % 4)
                          : 2 + (clipIdx % 3);

                      return (
                        <div
                          key={clip.id}
                          role="button"
                          tabIndex={0}
                          className="nle-tl-clip-wrap"
                          title={`${cleanLabel} (${clip.duration_sec.toFixed(2)}s)`}
                          onPointerDown={(e) => handleClipDragStart(e, clip, track, 'move')}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectClip(clip);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onSelectClip(clip);
                            }
                          }}
                          style={{
                            position: 'absolute',
                            left: leftPx,
                            top: 0,
                            bottom: 0,
                            width: clipWidthPx,
                            zIndex: zOrder,
                            cursor: 'grab',
                            overflow: 'visible',
                            outline: 'none',
                          }}
                        >
                          {/* Inner Clip Card Surface */}
                          <div
                            style={{
                              position: 'absolute',
                              inset: 0,
                              borderRadius,
                              background: surfaceBg,
                              border: isSelected
                                ? '2px solid var(--tl-primary)'
                                : `1px solid ${borderColor}`,
                              boxShadow: isSelected
                                ? '0 0 0 2px rgba(14, 165, 233, 0.16), 0 2px 8px rgba(14, 165, 233, 0.14)'
                                : '0 1px 2px rgba(15, 23, 42, 0.04)',
                              overflow: 'hidden',
                            }}
                          >
                            {/* A. V1 / V2 Video Clips (42px height, #EFF6FF, 44px filmstrip cells, #1E3A8A 11.5px title, #0EA5E9 5.5px keyframe diamonds) */}
                            {isVideoLike ? (
                              <>
                                {thumbHref ? (
                                  <div
                                    aria-hidden="true"
                                    style={{
                                      position: 'absolute',
                                      inset: 0,
                                      backgroundImage: `url("${encodeURI(thumbHref)}")`,
                                      backgroundSize: '44px 100%',
                                      backgroundRepeat: 'repeat-x',
                                      backgroundPosition: 'left center',
                                      opacity: 0.26,
                                      pointerEvents: 'none',
                                    }}
                                  />
                                ) : null}

                                {/* Subtle 44px Filmstrip Frame Cells */}
                                <div
                                  aria-hidden="true"
                                  style={{
                                    position: 'absolute',
                                    inset: 0,
                                    backgroundImage:
                                      'repeating-linear-gradient(90deg, transparent 0px, transparent 43px, var(--tl-video-cell) 43px, var(--tl-video-cell) 44px)',
                                    pointerEvents: 'none',
                                  }}
                                />

                                {/* Clean #1E3A8A 11.5px Title & Duration Tag */}
                                {clipWidthPx >= 42 ? (
                                  <div
                                    style={{
                                      position: 'absolute',
                                      top: 3,
                                      left: isSelected ? handleW + 4 : 6,
                                      right: isSelected ? handleW + 4 : 6,
                                      height: 18,
                                      padding: thumbHref ? '0 5px' : '0 1px',
                                      borderRadius: 4,
                                      background: thumbHref ? 'var(--tl-video-header)' : 'transparent',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'space-between',
                                      gap: 5,
                                      pointerEvents: 'none',
                                    }}
                                  >
                                    <span
                                      style={{
                                        fontSize: 11.5,
                                        fontWeight: 500,
                                        color: textColor,
                                        whiteSpace: 'nowrap',
                                        overflow: 'hidden',
                                        textOverflow: 'ellipsis',
                                        minWidth: 0,
                                        lineHeight: 1.2,
                                      }}
                                    >
                                      {isFrozen ? `[定格] ${cleanLabel}` : cleanLabel}
                                    </span>

                                    {clipWidthPx >= 90 ? (
                                      <span
                                        className="studio-mono"
                                        style={{
                                          fontSize: 10,
                                          fontWeight: 500,
                                          color: 'var(--tl-video-dur)',
                                          fontVariantNumeric: 'tabular-nums',
                                          flexShrink: 0,
                                        }}
                                      >
                                        {clip.duration_sec.toFixed(1)}s
                                      </span>
                                    ) : null}
                                  </div>
                                ) : null}

                                {/* #0EA5E9 5.5px Keyframe Diamonds along bottom rail */}
                                {kfTimes.length > 0 && clipWidthPx >= 28 ? (
                                  <div
                                    aria-hidden="true"
                                    style={{
                                      position: 'absolute',
                                      left: 0,
                                      right: 0,
                                      bottom: 3,
                                      height: 9,
                                      pointerEvents: 'none',
                                    }}
                                  >
                                    {kfTimes.map((tSec, kIdx) => {
                                      const ratio = clamp(
                                        tSec / Math.max(0.1, clip.duration_sec),
                                        0,
                                        1,
                                      );
                                      const minPad = isSelected ? handleW + 5 : 6;
                                      const usableW = Math.max(0, clipWidthPx - minPad * 2);
                                      const xPx = minPad + ratio * usableW;
                                      return (
                                        <span
                                          key={kIdx}
                                          style={{
                                            position: 'absolute',
                                            left: xPx,
                                            top: '50%',
                                            width: 5.5,
                                            height: 5.5,
                                            background: '#0EA5E9',
                                            borderRadius: 0.8,
                                            boxShadow: '0 0 0 1px #FFFFFF',
                                            transform: 'translate(-50%, -50%) rotate(45deg)',
                                          }}
                                        />
                                      );
                                    })}
                                  </div>
                                ) : null}
                              </>
                            ) : null}

                            {/* B. T1 Subtitle (#FEF3C7) & FX (#F3E8FF) 28px Rounded-6px Clips with Smart Label Hiding (< 36px) */}
                            {isPillOverlay ? (
                              <div
                                style={{
                                  position: 'absolute',
                                  inset: 0,
                                  padding: isSelected ? `0 ${handleW + 4}px` : '0 7px',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: clipWidthPx >= 36 ? 'flex-start' : 'center',
                                  pointerEvents: 'none',
                                }}
                              >
                                {clipWidthPx >= 36 ? (
                                  <span
                                    style={{
                                      fontSize: 11,
                                      fontWeight: 500,
                                      color: textColor,
                                      whiteSpace: 'nowrap',
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      lineHeight: 1.15,
                                    }}
                                  >
                                    {cleanLabel}
                                  </span>
                                ) : (
                                  <span
                                    aria-hidden="true"
                                    style={{
                                      width: Math.max(4, Math.min(14, clipWidthPx - 8)),
                                      height: 2,
                                      borderRadius: 9999,
                                      background:
                                        spec.kind === 'subtitle'
                                          ? 'var(--tl-sub-bar)'
                                          : 'var(--tl-fx-bar)',
                                      opacity: 0.75,
                                    }}
                                  />
                                )}

                                {spec.kind === 'fx' && kfTimes.length > 0 && clipWidthPx >= 34
                                  ? kfTimes.slice(0, 4).map((tSec, kIdx) => {
                                      const ratio = clamp(
                                        tSec / Math.max(0.1, clip.duration_sec),
                                        0,
                                        1,
                                      );
                                      const pad = isSelected ? handleW + 5 : 6;
                                      const xPx = pad + ratio * Math.max(0, clipWidthPx - pad * 2);
                                      return (
                                        <span
                                          key={kIdx}
                                          aria-hidden="true"
                                          style={{
                                            position: 'absolute',
                                            left: xPx,
                                            bottom: 2,
                                            width: 4.5,
                                            height: 4.5,
                                            background: '#0EA5E9',
                                            borderRadius: 0.6,
                                            boxShadow: '0 0 0 0.8px #FFFFFF',
                                            transform: 'translateX(-50%) rotate(45deg)',
                                          }}
                                        />
                                      );
                                    })
                                  : null}
                              </div>
                            ) : null}

                            {/* C. A1 / A2 Audio Clips (34px height, #ECFDF5 / #ECFEFF, 1.6px SVG waveform bars + volume gain line) */}
                            {isAudio ? (
                              <>
                                <svg
                                  width={innerWaveW}
                                  height={waveHeight}
                                  viewBox={`0 0 ${innerWaveW} ${waveHeight}`}
                                  aria-hidden="true"
                                  style={{
                                    position: 'absolute',
                                    left: 3,
                                    bottom: 2,
                                    pointerEvents: 'none',
                                    display: 'block',
                                  }}
                                >
                                  {waveSamples.map((amp, idx) => {
                                    const barH = Math.max(2, amp * (waveHeight - 5));
                                    const y = (waveHeight + 3 - barH) / 2;
                                    return (
                                      <rect
                                        key={idx}
                                        x={idx * 3.0}
                                        y={y}
                                        width={1.6}
                                        height={barH}
                                        rx={0.75}
                                        fill={waveColor}
                                        fillOpacity={0.88}
                                      />
                                    );
                                  })}
                                  {/* Subtle Horizontal Volume Gain Line */}
                                  <line
                                    x1={0}
                                    y1={gainLineY}
                                    x2={innerWaveW}
                                    y2={gainLineY}
                                    stroke={gainStrokeColor}
                                    strokeWidth={1}
                                  />
                                </svg>

                                {clipWidthPx >= 64 ? (
                                  <div
                                    style={{
                                      position: 'absolute',
                                      top: 2,
                                      left: isSelected ? handleW + 4 : 6,
                                      maxWidth: Math.max(
                                        24,
                                        clipWidthPx - (isSelected ? handleW * 2 + 10 : 12),
                                      ),
                                      padding: '0 4px',
                                      height: 13,
                                      borderRadius: 3,
                                      background: 'var(--tl-audio-tag-bg)',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      pointerEvents: 'none',
                                    }}
                                  >
                                    <span
                                      style={{
                                        fontSize: 9.5,
                                        fontWeight: 600,
                                        color: textColor,
                                        whiteSpace: 'nowrap',
                                        overflow: 'hidden',
                                        textOverflow: 'ellipsis',
                                      }}
                                    >
                                      {cleanLabel}
                                    </span>
                                  </div>
                                ) : null}
                              </>
                            ) : null}

                            {/* OpenCut Selection Left & Right 6px #0EA5E9 Trim Handles with White Vertical Grip */}
                            {isSelected ? (
                              <>
                                <div
                                  onPointerDown={(e) =>
                                    handleClipDragStart(e, clip, track, 'trim_left')
                                  }
                                  title="拖拽裁剪左端点"
                                  style={{
                                    position: 'absolute',
                                    left: 0,
                                    top: 0,
                                    bottom: 0,
                                    width: handleW,
                                    background: 'var(--tl-primary)',
                                    cursor: 'ew-resize',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    zIndex: 6,
                                  }}
                                >
                                  <span
                                    aria-hidden="true"
                                    style={{
                                      width: 2,
                                      height: Math.min(8, Math.max(4, spec.height - 16)),
                                      borderRadius: 999,
                                      background: '#FFFFFF',
                                    }}
                                  />
                                </div>

                                <div
                                  onPointerDown={(e) =>
                                    handleClipDragStart(e, clip, track, 'trim_right')
                                  }
                                  title="拖拽裁剪右端点"
                                  style={{
                                    position: 'absolute',
                                    right: 0,
                                    top: 0,
                                    bottom: 0,
                                    width: handleW,
                                    background: 'var(--tl-primary)',
                                    cursor: 'ew-resize',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    zIndex: 6,
                                  }}
                                >
                                  <span
                                    aria-hidden="true"
                                    style={{
                                      width: 2,
                                      height: Math.min(8, Math.max(4, spec.height - 16)),
                                      borderRadius: 999,
                                      background: '#FFFFFF',
                                    }}
                                  />
                                </div>
                              </>
                            ) : clipWidthPx >= 24 ? (
                              <>
                                <div
                                  onPointerDown={(e) =>
                                    handleClipDragStart(e, clip, track, 'trim_left')
                                  }
                                  title="拖拽调整片段入点"
                                  style={{
                                    position: 'absolute',
                                    left: 0,
                                    top: 0,
                                    bottom: 0,
                                    width: 5,
                                    cursor: 'ew-resize',
                                    zIndex: 5,
                                  }}
                                />
                                <div
                                  onPointerDown={(e) =>
                                    handleClipDragStart(e, clip, track, 'trim_right')
                                  }
                                  title="拖拽调整片段出点"
                                  style={{
                                    position: 'absolute',
                                    right: 0,
                                    top: 0,
                                    bottom: 0,
                                    width: 5,
                                    cursor: 'ew-resize',
                                    zIndex: 5,
                                  }}
                                />
                              </>
                            ) : null}
                          </div>

                          {/* Sleek 15x15 #FFFFFF Bordered ⇄ Transition Chip on Cut Boundary */}
                          {hasTransition ? (
                            <div
                              title={`转场：${transitionNameZh}${
                                clip.transition_sec ? ` (${clip.transition_sec}s)` : ''
                              }`}
                              style={{
                                position: 'absolute',
                                left: -7.5,
                                top: '50%',
                                transform: 'translateY(-50%)',
                                width: 15,
                                height: 15,
                                borderRadius: 4,
                                background: 'var(--tl-trans-bg)',
                                border: '1px solid var(--tl-trans-border)',
                                color: 'var(--tl-trans-fg)',
                                boxShadow: '0 1px 3px rgba(15, 23, 42, 0.12)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                zIndex: 18,
                                pointerEvents: 'none',
                              }}
                            >
                              <ArrowLeftRight size={9.5} strokeWidth={2} />
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Magnetic Snap Guide Line during Active Clip Move/Trim */}
          {activeSnapSec !== null ? (
            <div
              aria-hidden="true"
              style={{
                position: 'absolute',
                left: TRACK_GUTTER_W + TIMELINE_LEFT_PAD + activeSnapSec * pxPerSec,
                top: 0,
                bottom: 0,
                width: 1,
                background: 'var(--tl-primary)',
                boxShadow: '0 0 6px rgba(14, 165, 233, 0.45)',
                zIndex: 25,
                pointerEvents: 'none',
              }}
            />
          ) : null}

          {/* Exact OpenCut Sky-Blue Playhead (1.5px #0EA5E9 line + 8x10px rounded-top pentagon head) */}
          <div
            onPointerDown={handleStartScrub}
            aria-label="时间轴播放头"
            title={`播放头 ${formatRulerTick(playheadSec)}`}
            style={{
              position: 'absolute',
              left: playheadLeftPx,
              top: 0,
              bottom: 0,
              width: 14,
              transform: 'translateX(-50%)',
              zIndex: 35,
              cursor: 'ew-resize',
            }}
          >
            {/* 1.5px Crisp #0EA5E9 Vertical Blue Line spanning from top of ruler through all tracks */}
            <div
              aria-hidden="true"
              style={{
                position: 'absolute',
                left: '50%',
                top: 3,
                bottom: 0,
                width: 1.5,
                transform: 'translateX(-50%)',
                background: 'var(--tl-primary)',
                pointerEvents: 'none',
              }}
            />

            {/* Sleek 8x10px #0EA5E9 Rounded-Top Pentagon Indicator at Ruler Top */}
            <svg
              width="8"
              height="10"
              viewBox="0 0 8 10"
              fill="none"
              aria-hidden="true"
              style={{
                position: 'absolute',
                top: 1,
                left: '50%',
                transform: 'translateX(-50%)',
                filter: 'drop-shadow(0 1px 1.5px rgba(14, 165, 233, 0.28))',
                pointerEvents: 'none',
              }}
            >
              <path
                d="M1.4 0H6.6C7.37 0 8 0.63 8 1.4V6.1L4 10L0 6.1V1.4C0 0.63 0.63 0 1.4 0Z"
                fill="var(--tl-primary)"
              />
            </svg>
          </div>
        </div>
      </div>
    </section>
  );
}
