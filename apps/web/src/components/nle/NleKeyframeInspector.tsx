import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, RotateCcw, Trash2, Volume2, X } from 'lucide-react';
import { stripEmojis } from '@/lib/runtime';
import {
  DEFAULT_BEZIER_BY_EASING,
  clamp,
  evaluateClipTransformAt,
  evaluateEasing,
  getBaseTransform,
} from './keyframeMath';
import type {
  NleAnimatableProperty,
  NleEasingMode,
  NleRichClip,
  NleRichKeyframe,
} from './nleTypes';

export interface NleKeyframeInspectorProps {
  clip: NleRichClip | null;
  playheadSec: number;
  onUpdateClip: (clipId: string, updater: (prev: NleRichClip) => NleRichClip) => void;
  onAddKeyframe: (
    clipId: string,
    prop: NleAnimatableProperty,
    relTimeSec: number,
    value: number,
    easing: NleEasingMode,
  ) => void;
  onDeleteKeyframe: (clipId: string, keyframeId: string) => void;
  onSeekTo: (timeSec: number) => void;
  onDeselectClip?: () => void;
}

type InspectorTabId = 'transform' | 'keyframes' | 'content_audio';

const EASING_OPTIONS: Array<{ id: NleEasingMode; label: string }> = [
  { id: 'linear', label: '线性' },
  { id: 'ease_out', label: '渐出' },
  { id: 'ease_in_out', label: '缓入缓出' },
  { id: 'spring_overshoot', label: '弹性' },
];

const PROP_OPTIONS: Array<{
  id: NleAnimatableProperty;
  label: string;
  shortTag: string;
}> = [
  { id: 'scale', label: '缩放比例', shortTag: '缩放' },
  { id: 'x', label: '水平位置 X', shortTag: '位置X' },
  { id: 'y', label: '垂直位置 Y', shortTag: '位置Y' },
  { id: 'rotation', label: '旋转角度', shortTag: '旋转' },
  { id: 'opacity', label: '不透明度', shortTag: '透明' },
];

const TRACK_BADGE_LABELS: Record<string, string> = {
  V1: '主轨',
  V2: '画中画',
  FX: '花字',
  T1: '字幕',
  A1: '配音',
  A2: '配乐',
};

const EASING_CN_LABELS: Record<string, string> = {
  linear: '线性',
  ease_in: '渐入',
  ease_out: '渐出',
  ease_in_out: '缓入缓出',
  cubic_bezier: '曲线',
  spring_overshoot: '弹性',
};

/**
 * OpenCut's exact `Settings05Icon` rounded-square dual-sliders empty-state SVG from `image.png`.
 */
function OpenCutEmptySlidersIcon() {
  return (
    <svg
      width="42"
      height="42"
      viewBox="0 0 42 42"
      fill="none"
      aria-hidden="true"
      style={{ color: 'var(--oc-muted-light, #9CA3AF)' }}
    >
      <rect
        x="5"
        y="5"
        width="32"
        height="32"
        rx="8.5"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <line
        x1="12"
        y1="16.5"
        x2="17.5"
        y2="16.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <line
        x1="23.5"
        y1="16.5"
        x2="30"
        y2="16.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="20.5" cy="16.5" r="2.6" stroke="currentColor" strokeWidth="1.5" />

      <line
        x1="12"
        y1="25.5"
        x2="21.5"
        y2="25.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <line
        x1="27.5"
        y1="25.5"
        x2="30"
        y2="25.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="24.5" cy="25.5" r="2.6" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

/**
 * OpenCut `keyframe-toggle.tsx` inline sky-blue diamond button (`◆`).
 */
function KeyframeDiamondToggle({
  hasAtPlayhead,
  hasAnyForProp,
  label,
  onToggle,
}: {
  hasAtPlayhead: boolean;
  hasAnyForProp: boolean;
  label: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={hasAtPlayhead}
      title={hasAtPlayhead ? `移除当前时间点「${label}」关键帧` : `在当前时间点打「${label}」关键帧`}
      onClick={onToggle}
      style={{
        appearance: 'none',
        width: 20,
        height: 20,
        borderRadius: 5,
        border: 'none',
        background: hasAtPlayhead ? 'var(--oc-secondary, #E0F2FE)' : 'transparent',
        color:
          hasAtPlayhead || hasAnyForProp
            ? 'var(--oc-primary, #0EA5E9)'
            : 'var(--oc-muted-light, #9CA3AF)',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer',
        padding: 0,
        flexShrink: 0,
      }}
    >
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
        <path
          d="M6 1.35L10.65 6L6 10.65L1.35 6L6 1.35Z"
          fill={
            hasAtPlayhead
              ? '#0EA5E9'
              : hasAnyForProp
                ? 'rgba(14, 165, 233, 0.2)'
                : 'none'
          }
          stroke="currentColor"
          strokeWidth="1.35"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

/**
 * OpenCut `number-field.tsx` + `property-param-field.tsx`:
 * Whisper-clean `#FFFFFF` `1px solid #E5E7EB` rounded-`7px` scrubbable numeric input with reset & keyframe diamond.
 */
function OpenCutParamField({
  label,
  scrubTag,
  value,
  defaultValue,
  min,
  max,
  step,
  suffix = '',
  decimals = 0,
  scrubSensitivity = 0.5,
  onChange,
  keyframeState,
}: {
  label: string;
  scrubTag: string;
  value: number;
  defaultValue: number;
  min: number;
  max: number;
  step: number;
  suffix?: string;
  decimals?: number;
  scrubSensitivity?: number;
  onChange: (nextVal: number) => void;
  keyframeState?: {
    hasAtPlayhead: boolean;
    hasAnyForProp: boolean;
    onToggle: () => void;
  };
}) {
  const formatted = useMemo(
    () => (decimals > 0 ? value.toFixed(decimals) : String(Math.round(value))),
    [decimals, value],
  );
  const [draft, setDraft] = useState<string>(formatted);
  const [focused, setFocused] = useState<boolean>(false);
  const dragStartRef = useRef<{ startX: number; startVal: number } | null>(null);

  useEffect(() => {
    if (!focused) {
      setDraft(formatted);
    }
  }, [focused, formatted]);

  const commitValue = (raw: number) => {
    const snapped = Math.round(raw / step) * step;
    const clamped = clamp(Number(snapped.toFixed(Math.max(decimals, 2))), min, max);
    onChange(clamped);
  };

  const handleScrubPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    dragStartRef.current = { startX: e.clientX, startVal: value };

    const onMove = (ev: PointerEvent) => {
      if (!dragStartRef.current) return;
      const dx = ev.clientX - dragStartRef.current.startX;
      commitValue(dragStartRef.current.startVal + dx * step * scrubSensitivity);
    };

    const onUp = () => {
      dragStartRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const isModified = Math.abs(value - defaultValue) > step * 0.4;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          height: 18,
          gap: 4,
        }}
      >
        <span
          style={{
            fontSize: 11.5,
            fontWeight: 500,
            color: 'var(--oc-muted, #6B7280)',
            whiteSpace: 'nowrap',
          }}
        >
          {label}
        </span>
        {keyframeState ? (
          <KeyframeDiamondToggle
            hasAtPlayhead={keyframeState.hasAtPlayhead}
            hasAnyForProp={keyframeState.hasAnyForProp}
            label={label}
            onToggle={keyframeState.onToggle}
          />
        ) : null}
      </div>

      <div
        style={{
          height: 29,
          borderRadius: 7,
          background: 'var(--oc-input-bg, #FFFFFF)',
          border: focused
            ? '1px solid var(--oc-primary, #0EA5E9)'
            : '1px solid var(--oc-border, #E5E7EB)',
          display: 'flex',
          alignItems: 'center',
          paddingRight: 5,
          transition: 'border-color 120ms ease',
        }}
      >
        <button
          type="button"
          title="按住左右拖动可丝滑微调数值"
          onPointerDown={handleScrubPointerDown}
          style={{
            appearance: 'none',
            border: 'none',
            background: 'transparent',
            color: 'var(--oc-muted-light, #9CA3AF)',
            fontSize: 10.5,
            fontWeight: 600,
            padding: '0 5px 0 8px',
            cursor: 'ew-resize',
            userSelect: 'none',
            flexShrink: 0,
            lineHeight: 1,
          }}
        >
          {scrubTag}
        </button>

        <input
          type="text"
          inputMode="decimal"
          aria-label={label}
          value={focused ? draft : formatted}
          onFocus={(e) => {
            setFocused(true);
            setDraft(formatted);
            e.currentTarget.select();
          }}
          onChange={(e) => {
            setDraft(e.target.value);
            const parsed = Number.parseFloat(e.target.value);
            if (!Number.isNaN(parsed)) {
              commitValue(parsed);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === 'Escape') {
              e.currentTarget.blur();
            }
          }}
          onBlur={() => {
            setFocused(false);
            const parsed = Number.parseFloat(draft);
            if (!Number.isNaN(parsed)) {
              commitValue(parsed);
            } else {
              setDraft(formatted);
            }
          }}
          className="studio-mono"
          style={{
            flex: 1,
            minWidth: 0,
            border: 'none',
            outline: 'none',
            background: 'transparent',
            color: 'var(--oc-fg, #111827)',
            fontSize: 12,
            fontWeight: 500,
            fontVariantNumeric: 'tabular-nums',
            padding: '0 2px',
          }}
        />

        {suffix ? (
          <span
            style={{
              fontSize: 11,
              color: 'var(--oc-muted-light, #9CA3AF)',
              marginRight: isModified ? 3 : 2,
              flexShrink: 0,
            }}
          >
            {suffix}
          </span>
        ) : null}

        {isModified ? (
          <button
            type="button"
            title={`恢复默认值 (${defaultValue}${suffix})`}
            aria-label={`重置${label}`}
            onClick={() => onChange(defaultValue)}
            style={{
              appearance: 'none',
              width: 18,
              height: 18,
              borderRadius: 4,
              border: 'none',
              background: 'transparent',
              color: 'var(--oc-muted-light, #9CA3AF)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              padding: 0,
              flexShrink: 0,
            }}
          >
            <RotateCcw size={10.5} strokeWidth={1.9} />
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function NleKeyframeInspector({
  clip,
  playheadSec,
  onUpdateClip,
  onAddKeyframe,
  onDeleteKeyframe,
  onSeekTo,
  onDeselectClip,
}: NleKeyframeInspectorProps) {
  const [activeTab, setActiveTab] = useState<InspectorTabId>('transform');
  const [kfProp, setKfProp] = useState<NleAnimatableProperty>('scale');
  const [easing, setEasing] = useState<NleEasingMode>('ease_in_out');
  const [localDeselected, setLocalDeselected] = useState<boolean>(false);

  // Automatically exit local deselected state whenever a clip is newly clicked on the timeline
  useEffect(() => {
    if (clip?.id) {
      setLocalDeselected(false);
      if (clip.track_id === 'A1' || clip.track_id === 'A2') {
        setActiveTab('content_audio');
      } else {
        setActiveTab((prev) => (prev === 'content_audio' && clip.track_id === 'V1' ? 'transform' : prev));
      }
    }
  }, [clip?.id, clip?.track_id]);

  const relPlayhead = useMemo(() => {
    if (!clip) return 0;
    return clamp(
      Math.round((playheadSec - clip.start_sec) * 100) / 100,
      0,
      clip.duration_sec,
    );
  }, [clip, playheadSec]);

  const liveTf = useMemo(() => {
    if (!clip) {
      return { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };
    }
    const inRange =
      playheadSec >= clip.start_sec && playheadSec <= clip.start_sec + clip.duration_sec;
    return inRange ? evaluateClipTransformAt(clip, relPlayhead) : getBaseTransform(clip);
  }, [clip, playheadSec, relPlayhead]);

  // Build SVG polyline points for the light-mode OpenCut Cubic-Bezier / Spring Curve Card
  const curveSvgData = useMemo(() => {
    const padX = 16;
    const padY = 14;
    const plotW = 208;
    const plotH = 66;
    const mapX = (x: number) => padX + x * plotW;
    const mapY = (y: number) => padY + (1 - y) * plotH;

    const pts: string[] = [];
    const steps = 44;
    for (let i = 0; i <= steps; i += 1) {
      const p = i / steps;
      const val = evaluateEasing(p, easing);
      pts.push(`${mapX(p).toFixed(1)},${mapY(val).toFixed(1)}`);
    }

    const bez = DEFAULT_BEZIER_BY_EASING[easing] || DEFAULT_BEZIER_BY_EASING.ease_in_out;
    return {
      polyline: pts.join(' '),
      p0: { x: mapX(0), y: mapY(0) },
      p1: { x: mapX(bez[0]), y: mapY(clamp(bez[1], -0.2, 1.32)) },
      p2: { x: mapX(bez[2]), y: mapY(clamp(bez[3], -0.2, 1.32)) },
      p3: { x: mapX(1), y: mapY(1) },
      padX,
      padY,
      plotW,
      plotH,
    };
  }, [easing]);

  // ---------------- EMPTY STATE (ported from OpenCut empty-view.tsx & image.png) ----------------
  if (!clip || localDeselected) {
    return (
      <aside
        className="oc-panel oc-properties-panel"
        aria-label="属性检查器"
        style={{
          height: '100%',
          minHeight: 0,
          borderRadius: 10,
          border: '1px solid var(--oc-border, #E5E7EB)',
          background: 'var(--oc-panel, #F8FAFC)',
          color: 'var(--oc-fg, #111827)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px 20px',
          textAlign: 'center',
          gap: 12,
          overflow: 'hidden',
          userSelect: 'none',
        }}
      >
        <OpenCutEmptySlidersIcon />

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'center' }}>
          <div
            style={{
              fontSize: 15,
              fontWeight: 600,
              color: 'var(--oc-fg, #111827)',
              letterSpacing: '-0.01em',
            }}
          >
            暂未选中片段
          </div>
          <p
            style={{
              margin: 0,
              maxWidth: 212,
              fontSize: 12.5,
              lineHeight: 1.55,
              color: 'var(--oc-muted, #6B7280)',
            }}
          >
            点击下方时间轴上的视频、字幕或音频片段即可调整属性与关键帧
          </p>
        </div>

        {clip && localDeselected ? (
          <button
            type="button"
            onClick={() => setLocalDeselected(false)}
            style={{
              appearance: 'none',
              marginTop: 4,
              height: 27,
              padding: '0 11px',
              borderRadius: 7,
              border: '1px solid var(--oc-border, #E5E7EB)',
              background: 'var(--oc-surface, #FFFFFF)',
              color: 'var(--oc-fg-secondary, #374151)',
              fontSize: 11.5,
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            继续编辑：{stripEmojis(clip.title).slice(0, 12)}
          </button>
        ) : null}
      </aside>
    );
  }

  // ---------------- SELECTED CLIP INSPECTOR ----------------
  const clipKeyframes: NleRichKeyframe[] = Array.isArray(clip.keyframes) ? clip.keyframes : [];
  const isV2 = clip.track_id === 'V2';
  const defaultScalePct = isV2 ? 42 : 100;
  const defaultPosX = isV2 ? 24 : 0;
  const defaultPosY = isV2 ? -22 : 0;

  const patchTransform = (key: NleAnimatableProperty, nextVal: number) => {
    onUpdateClip(clip.id, (prev) => {
      const base = getBaseTransform(prev);
      const updatedTf = { ...base, [key]: nextVal };
      return {
        ...prev,
        transform: updatedTf,
      };
    });
  };

  const getKeyframeStateForProp = (prop: NleAnimatableProperty, liveVal: number) => {
    const matching = clipKeyframes.filter((k) => k.property === prop);
    const atNow = matching.find((k) => Math.abs(k.t - relPlayhead) < 0.06);
    return {
      hasAtPlayhead: Boolean(atNow),
      hasAnyForProp: matching.length > 0,
      onToggle: () => {
        setKfProp(prop);
        if (atNow) {
          onDeleteKeyframe(clip.id, atNow.id);
        } else {
          onAddKeyframe(clip.id, prop, relPlayhead, liveVal, easing);
        }
      },
    };
  };

  const trackLabel = TRACK_BADGE_LABELS[clip.track_id] || clip.track_id;

  const renderBezierCurveCard = () => (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 7,
      }}
    >
      {/* 4 Chinese Easing Mode Pills (线性 / 渐出 / 缓入缓出 / 弹性) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
          gap: 3,
          padding: 2.5,
          borderRadius: 7,
          background: 'var(--oc-subtle, #F1F3F5)',
        }}
      >
        {EASING_OPTIONS.map((opt) => {
          const active = easing === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => setEasing(opt.id)}
              style={{
                appearance: 'none',
                height: 23,
                borderRadius: 5.5,
                border: 'none',
                background: active ? 'var(--oc-surface, #FFFFFF)' : 'transparent',
                color: active
                  ? 'var(--oc-fg, #111827)'
                  : 'var(--oc-muted, #6B7280)',
                fontSize: 11,
                fontWeight: active ? 600 : 500,
                boxShadow: active ? '0 1px 2px rgba(15, 23, 42, 0.07)' : 'none',
                cursor: 'pointer',
                padding: 0,
              }}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {/* Whisper-Clean Light-Mode #FFFFFF Bezier Curve Card */}
      <div
        style={{
          borderRadius: 8,
          background: 'var(--oc-surface, #FFFFFF)',
          border: '1px solid var(--oc-border, #E5E7EB)',
          padding: '5px 6px',
        }}
      >
        <svg
          viewBox="0 0 240 94"
          width="100%"
          height="82"
          role="img"
          aria-label="关键帧缓动曲线预览"
        >
          <rect
            x={curveSvgData.padX}
            y={curveSvgData.padY}
            width={curveSvgData.plotW}
            height={curveSvgData.plotH}
            fill="none"
            stroke="var(--oc-border, #E5E7EB)"
            strokeDasharray="3 3"
          />
          <line
            x1={curveSvgData.p0.x}
            y1={curveSvgData.p0.y}
            x2={curveSvgData.p3.x}
            y2={curveSvgData.p3.y}
            stroke="var(--oc-border, #E5E7EB)"
            strokeWidth="1"
          />
          <line
            x1={curveSvgData.p0.x}
            y1={curveSvgData.p0.y}
            x2={curveSvgData.p1.x}
            y2={curveSvgData.p1.y}
            stroke="rgba(14, 165, 233, 0.45)"
            strokeWidth="1.2"
          />
          <line
            x1={curveSvgData.p3.x}
            y1={curveSvgData.p3.y}
            x2={curveSvgData.p2.x}
            y2={curveSvgData.p2.y}
            stroke="rgba(14, 165, 233, 0.45)"
            strokeWidth="1.2"
          />
          <polyline
            fill="none"
            stroke="#0EA5E9"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={curveSvgData.polyline}
          />
          <circle cx={curveSvgData.p1.x} cy={curveSvgData.p1.y} r="3.2" fill="#38BDF8" />
          <circle cx={curveSvgData.p2.x} cy={curveSvgData.p2.y} r="3.2" fill="#38BDF8" />
          <circle
            cx={curveSvgData.p0.x}
            cy={curveSvgData.p0.y}
            r="3.2"
            fill="#FFFFFF"
            stroke="#0284C7"
            strokeWidth="1.5"
          />
          <circle
            cx={curveSvgData.p3.x}
            cy={curveSvgData.p3.y}
            r="3.2"
            fill="#FFFFFF"
            stroke="#0284C7"
            strokeWidth="1.5"
          />
        </svg>
      </div>
    </div>
  );

  return (
    <aside
      className="oc-panel oc-properties-panel"
      aria-label="片段属性与关键帧检查器"
      style={{
        height: '100%',
        minHeight: 0,
        borderRadius: 10,
        border: '1px solid var(--oc-border, #E5E7EB)',
        background: 'var(--oc-panel, #F8FAFC)',
        color: 'var(--oc-fg, #111827)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        userSelect: 'none',
      }}
    >
      {/* Top 38px Selected Clip Header with Deselect X Button */}
      <div
        style={{
          height: 38,
          flexShrink: 0,
          padding: '0 8px 0 11px',
          borderBottom: '1px solid var(--oc-border, #E5E7EB)',
          background: 'var(--oc-surface, #FFFFFF)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
          <span
            style={{
              padding: '2px 6px',
              borderRadius: 5,
              background: 'var(--oc-secondary, #E0F2FE)',
              border: '1px solid var(--oc-secondary-border, #BAE6FD)',
              color: 'var(--oc-secondary-fg, #0284C7)',
              fontSize: 10.5,
              fontWeight: 600,
              lineHeight: 1.2,
              flexShrink: 0,
            }}
          >
            {trackLabel}
          </span>
          <span
            title={stripEmojis(clip.title)}
            style={{
              fontSize: 12.5,
              fontWeight: 600,
              color: 'var(--oc-fg, #111827)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {stripEmojis(clip.title)}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
          <span
            className="studio-mono"
            style={{
              fontSize: 10.5,
              color: 'var(--oc-muted, #6B7280)',
              background: 'var(--oc-subtle, #F1F3F5)',
              padding: '2px 6px',
              borderRadius: 5,
            }}
          >
            {clipKeyframes.length} 帧
          </span>
          <button
            type="button"
            title="取消选中片段"
            aria-label="取消选中片段"
            onClick={() => {
              setLocalDeselected(true);
              onDeselectClip?.();
            }}
            className="oc-ghost-icon-btn"
            style={{
              appearance: 'none',
              width: 24,
              height: 24,
              borderRadius: 6,
              border: 'none',
              background: 'transparent',
              color: 'var(--oc-muted, #6B7280)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              padding: 0,
            }}
          >
            <X size={13.5} strokeWidth={1.8} />
          </button>
        </div>
      </div>

      {/* OpenCut Light-Mode Segmented Tabs: 画面 | 动画关键帧 | 花字与音频 */}
      <div style={{ padding: '8px 10px 4px', flexShrink: 0 }}>
        <div
          role="tablist"
          aria-label="属性分组"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
            gap: 3,
            padding: 2.5,
            borderRadius: 8,
            background: 'var(--oc-subtle, #F1F3F5)',
          }}
        >
          {(
            [
              { id: 'transform', label: '画面' },
              { id: 'keyframes', label: '动画关键帧' },
              { id: 'content_audio', label: '花字与音频' },
            ] as const
          ).map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(t.id)}
                style={{
                  appearance: 'none',
                  height: 25,
                  borderRadius: 6,
                  border: 'none',
                  background: active ? 'var(--oc-surface, #FFFFFF)' : 'transparent',
                  color: active ? 'var(--oc-fg, #111827)' : 'var(--oc-muted, #6B7280)',
                  fontSize: 11.5,
                  fontWeight: active ? 600 : 500,
                  boxShadow: active ? '0 1px 2px rgba(15, 23, 42, 0.06)' : 'none',
                  cursor: 'pointer',
                  padding: 0,
                }}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable Inspector Body */}
      <div
        className="oc-thin-scroll"
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '6px 10px 12px',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        {/* TAB 1: 画面 (Timing + Scrubbable Transform Fields + Inline #0EA5E9 Keyframe Diamonds + Bezier Easing) */}
        {activeTab === 'transform' ? (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <OpenCutParamField
                label="入点时间"
                scrubTag="起点"
                value={clip.start_sec}
                defaultValue={0}
                min={0}
                max={3600}
                step={0.1}
                decimals={2}
                suffix="s"
                onChange={(v) =>
                  onUpdateClip(clip.id, (prev) => ({
                    ...prev,
                    start_sec: v,
                    end_sec: Math.round((v + prev.duration_sec) * 100) / 100,
                  }))
                }
              />
              <OpenCutParamField
                label="持续时长"
                scrubTag="时长"
                value={clip.duration_sec}
                defaultValue={3.2}
                min={0.2}
                max={600}
                step={0.1}
                decimals={2}
                suffix="s"
                onChange={(v) =>
                  onUpdateClip(clip.id, (prev) => ({
                    ...prev,
                    duration_sec: v,
                    end_sec: Math.round((prev.start_sec + v) * 100) / 100,
                  }))
                }
              />
            </div>

            <div
              style={{
                height: 1,
                background: 'var(--oc-border, #E5E7EB)',
                margin: '1px 0',
              }}
            />

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <OpenCutParamField
                label="缩放"
                scrubTag="S"
                value={Math.round(liveTf.scale * 100)}
                defaultValue={defaultScalePct}
                min={15}
                max={250}
                step={1}
                suffix="%"
                onChange={(v) => patchTransform('scale', v / 100)}
                keyframeState={getKeyframeStateForProp('scale', liveTf.scale)}
              />
              <OpenCutParamField
                label="不透明度"
                scrubTag="O"
                value={Math.round(liveTf.opacity * 100)}
                defaultValue={100}
                min={0}
                max={100}
                step={1}
                suffix="%"
                onChange={(v) => patchTransform('opacity', v / 100)}
                keyframeState={getKeyframeStateForProp('opacity', liveTf.opacity)}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <OpenCutParamField
                label="位置 X"
                scrubTag="X"
                value={Math.round(liveTf.x * 100)}
                defaultValue={defaultPosX}
                min={-100}
                max={100}
                step={1}
                onChange={(v) => patchTransform('x', v / 100)}
                keyframeState={getKeyframeStateForProp('x', liveTf.x)}
              />
              <OpenCutParamField
                label="位置 Y"
                scrubTag="Y"
                value={Math.round(liveTf.y * 100)}
                defaultValue={defaultPosY}
                min={-100}
                max={100}
                step={1}
                onChange={(v) => patchTransform('y', v / 100)}
                keyframeState={getKeyframeStateForProp('y', liveTf.y)}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <OpenCutParamField
                label="旋转"
                scrubTag="R"
                value={Math.round(liveTf.rotation)}
                defaultValue={0}
                min={-180}
                max={180}
                step={1}
                suffix="°"
                onChange={(v) => patchTransform('rotation', v)}
                keyframeState={getKeyframeStateForProp('rotation', liveTf.rotation)}
              />
              <OpenCutParamField
                label="播放倍速"
                scrubTag="速"
                value={Number((clip.speed || 1).toFixed(2))}
                defaultValue={1}
                min={0.25}
                max={3.0}
                step={0.05}
                decimals={2}
                suffix="x"
                onChange={(v) =>
                  onUpdateClip(clip.id, (prev) => ({
                    ...prev,
                    speed: v,
                  }))
                }
              />
            </div>

            <div
              style={{
                height: 1,
                background: 'var(--oc-border, #E5E7EB)',
                margin: '1px 0',
              }}
            />

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span
                style={{
                  fontSize: 11.5,
                  fontWeight: 600,
                  color: 'var(--oc-fg-secondary, #374151)',
                }}
              >
                关键帧过渡曲线
              </span>
              <span
                className="studio-mono"
                style={{ fontSize: 10.5, color: 'var(--oc-muted, #6B7280)' }}
              >
                当前 +{relPlayhead.toFixed(2)}s
              </span>
            </div>

            {renderBezierCurveCard()}
          </>
        ) : null}

        {/* TAB 2: 动画关键帧 (Property Keyframe Authoring + Light Bezier Card + Keyframe List) */}
        {activeTab === 'keyframes' ? (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <select
                aria-label="选择关键帧动画属性"
                value={kfProp}
                onChange={(e) => setKfProp(e.target.value as NleAnimatableProperty)}
                style={{
                  flex: 1,
                  height: 29,
                  borderRadius: 7,
                  border: '1px solid var(--oc-border, #E5E7EB)',
                  background: 'var(--oc-input-bg, #FFFFFF)',
                  color: 'var(--oc-fg, #111827)',
                  fontSize: 12,
                  padding: '0 8px',
                  outline: 'none',
                }}
              >
                {PROP_OPTIONS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() =>
                  onAddKeyframe(clip.id, kfProp, relPlayhead, liveTf[kfProp], easing)
                }
                style={{
                  appearance: 'none',
                  height: 29,
                  padding: '0 10px',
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
                  flexShrink: 0,
                  whiteSpace: 'nowrap',
                }}
              >
                <Plus size={12} strokeWidth={2.3} />
                打关键帧
              </button>
            </div>

            {renderBezierCurveCard()}

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginTop: 2,
              }}
            >
              <span
                style={{
                  fontSize: 11.5,
                  fontWeight: 600,
                  color: 'var(--oc-fg-secondary, #374151)',
                }}
              >
                已添加关键帧 ({clipKeyframes.length})
              </span>
              <span style={{ fontSize: 10.5, color: 'var(--oc-muted, #6B7280)' }}>
                点击可跳转至该帧
              </span>
            </div>

            {clipKeyframes.length === 0 ? (
              <div
                style={{
                  padding: '14px 10px',
                  borderRadius: 8,
                  background: 'var(--oc-surface, #FFFFFF)',
                  border: '1px dashed var(--oc-border, #E5E7EB)',
                  textAlign: 'center',
                  fontSize: 11.5,
                  color: 'var(--oc-muted, #6B7280)',
                }}
              >
                当前片段暂无关键帧，移动播放头后点击上方「打关键帧」即可创建平滑运镜
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {clipKeyframes.map((kf) => {
                  const propCn =
                    PROP_OPTIONS.find((p) => p.id === kf.property)?.shortTag || kf.property;
                  const easingCn = EASING_CN_LABELS[String(kf.easing)] || String(kf.easing);
                  return (
                    <div
                      key={kf.id}
                      style={{
                        padding: '5px 8px',
                        borderRadius: 7,
                        background: 'var(--oc-surface, #FFFFFF)',
                        border: '1px solid var(--oc-border, #E5E7EB)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 6,
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => onSeekTo(clip.start_sec + kf.t)}
                        className="studio-mono"
                        style={{
                          appearance: 'none',
                          border: 'none',
                          background: 'transparent',
                          color: 'var(--oc-fg, #111827)',
                          fontSize: 11,
                          padding: 0,
                          cursor: 'pointer',
                          textAlign: 'left',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          minWidth: 0,
                        }}
                      >
                        <svg width="9" height="9" viewBox="0 0 12 12" aria-hidden="true">
                          <path d="M6 1L11 6L6 11L1 6L6 1Z" fill="#0EA5E9" />
                        </svg>
                        <span>
                          {propCn} +{kf.t.toFixed(2)}s = {Number(kf.value).toFixed(2)} ({easingCn})
                        </span>
                      </button>

                      <button
                        type="button"
                        title="删除此关键帧"
                        aria-label="删除关键帧"
                        onClick={() => onDeleteKeyframe(clip.id, kf.id)}
                        style={{
                          appearance: 'none',
                          width: 20,
                          height: 20,
                          borderRadius: 5,
                          border: 'none',
                          background: 'transparent',
                          color: 'var(--oc-muted-light, #9CA3AF)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                          padding: 0,
                          flexShrink: 0,
                        }}
                      >
                        <Trash2 size={11.5} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        ) : null}

        {/* TAB 3: 花字与音频 (Subtitle/Title Copywriting, Highlight Keywords, Color Swatches & Audio Gain) */}
        {activeTab === 'content_audio' ? (
          <>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <label
                htmlFor="oc-clip-text-input"
                style={{
                  fontSize: 11.5,
                  fontWeight: 500,
                  color: 'var(--oc-muted, #6B7280)',
                }}
              >
                {clip.track_id === 'T1'
                  ? '字幕文本内容'
                  : clip.track_id === 'FX'
                    ? '花字 / 标题主文案'
                    : '片段备注标题'}
              </label>
              <textarea
                id="oc-clip-text-input"
                rows={2}
                value={stripEmojis(clip.headline || clip.text || clip.title || '')}
                onChange={(e) => {
                  const txt = e.target.value;
                  onUpdateClip(clip.id, (prev) => ({
                    ...prev,
                    title: txt,
                    text: txt,
                    headline: txt,
                  }));
                }}
                style={{
                  width: '100%',
                  borderRadius: 7,
                  border: '1px solid var(--oc-border, #E5E7EB)',
                  background: 'var(--oc-input-bg, #FFFFFF)',
                  color: 'var(--oc-fg, #111827)',
                  fontSize: 12,
                  lineHeight: 1.45,
                  padding: '6px 8px',
                  outline: 'none',
                  resize: 'vertical',
                  fontFamily: 'inherit',
                }}
              />
            </div>

            {clip.track_id === 'FX' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <label
                  htmlFor="oc-clip-subtext-input"
                  style={{
                    fontSize: 11.5,
                    fontWeight: 500,
                    color: 'var(--oc-muted, #6B7280)',
                  }}
                >
                  副标题小字说明
                </label>
                <input
                  id="oc-clip-subtext-input"
                  type="text"
                  value={stripEmojis(clip.sub_text || '')}
                  onChange={(e) => {
                    const sub = e.target.value;
                    onUpdateClip(clip.id, (prev) => ({
                      ...prev,
                      sub_text: sub,
                    }));
                  }}
                  style={{
                    height: 29,
                    borderRadius: 7,
                    border: '1px solid var(--oc-border, #E5E7EB)',
                    background: 'var(--oc-input-bg, #FFFFFF)',
                    color: 'var(--oc-fg, #111827)',
                    fontSize: 12,
                    padding: '0 8px',
                    outline: 'none',
                  }}
                />
              </div>
            ) : null}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span
                style={{
                  fontSize: 11.5,
                  fontWeight: 500,
                  color: 'var(--oc-muted, #6B7280)',
                }}
              >
                花字高亮配色
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                {[
                  { hex: '#FFE033', name: '抖音爆款黄' },
                  { hex: '#0EA5E9', name: '清爽科技蓝' },
                  { hex: '#10B981', name: '护眼翡翠绿' },
                  { hex: '#F43F5E', name: '醒目热榜红' },
                  { hex: '#F97316', name: '活力暖阳橙' },
                  { hex: '#FFFFFF', name: '纯净电影白' },
                ].map((sw) => {
                  const currentColor = clip.highlight_color || clip.accent_color || '#FFE033';
                  const selected = currentColor.toUpperCase() === sw.hex;
                  return (
                    <button
                      key={sw.hex}
                      type="button"
                      title={sw.name}
                      aria-label={sw.name}
                      onClick={() =>
                        onUpdateClip(clip.id, (prev) => ({
                          ...prev,
                          highlight_color: sw.hex,
                          accent_color: sw.hex,
                          highlighted_keywords:
                            prev.highlighted_keywords && prev.highlighted_keywords.length > 0
                              ? prev.highlighted_keywords
                              : [stripEmojis(prev.text || prev.title).slice(0, 4)],
                        }))
                      }
                      style={{
                        appearance: 'none',
                        width: 22,
                        height: 22,
                        borderRadius: '50%',
                        background: sw.hex,
                        border: selected
                          ? '2px solid var(--oc-primary, #0EA5E9)'
                          : '1px solid var(--oc-border-strong, #D1D5DB)',
                        boxShadow: selected ? '0 0 0 2px rgba(14, 165, 233, 0.22)' : 'none',
                        cursor: 'pointer',
                        padding: 0,
                      }}
                    />
                  );
                })}
              </div>
            </div>

            <div
              style={{
                height: 1,
                background: 'var(--oc-border, #E5E7EB)',
                margin: '2px 0',
              }}
            />

            {/* Audio Volume Gain Section */}
            <div
              style={{
                padding: '9px 10px',
                borderRadius: 8,
                background: 'var(--oc-surface, #FFFFFF)',
                border: '1px solid var(--oc-border, #E5E7EB)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span
                  style={{
                    fontSize: 11.5,
                    fontWeight: 600,
                    color: 'var(--oc-fg, #111827)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                  }}
                >
                  <Volume2 size={13} style={{ color: '#0EA5E9' }} />
                  音量增益
                </span>
                <span
                  className="studio-mono"
                  style={{
                    fontSize: 11.5,
                    fontWeight: 600,
                    color: 'var(--oc-secondary-fg, #0284C7)',
                  }}
                >
                  {Math.round(Number(clip.gain ?? 1) * 100)}%
                </span>
              </div>

              <input
                type="range"
                aria-label="音量增益百分比"
                min={0}
                max={200}
                step={5}
                value={Math.round(Number(clip.gain ?? 1) * 100)}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  onUpdateClip(clip.id, (prev) => ({ ...prev, gain: val / 100 }));
                }}
                style={{
                  width: '100%',
                  accentColor: '#0EA5E9',
                  cursor: 'pointer',
                }}
              />

              <div style={{ display: 'flex', gap: 5 }}>
                {[
                  { pct: 18, label: '背景配乐 18%' },
                  { pct: 100, label: '标准人声 100%' },
                  { pct: 135, label: '人声增强 135%' },
                ].map((preset) => (
                  <button
                    key={preset.pct}
                    type="button"
                    onClick={() =>
                      onUpdateClip(clip.id, (prev) => ({ ...prev, gain: preset.pct / 100 }))
                    }
                    style={{
                      appearance: 'none',
                      flex: 1,
                      height: 24,
                      borderRadius: 6,
                      border: '1px solid var(--oc-border, #E5E7EB)',
                      background: 'var(--oc-panel, #F8FAFC)',
                      color: 'var(--oc-fg-secondary, #374151)',
                      fontSize: 10.5,
                      fontWeight: 500,
                      cursor: 'pointer',
                      padding: 0,
                    }}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          </>
        ) : null}
      </div>
    </aside>
  );
}
