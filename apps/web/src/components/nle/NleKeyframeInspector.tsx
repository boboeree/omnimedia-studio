import { useMemo, useState } from 'react';
import {
  Badge,
  Button,
  Flex,
  SegmentedControl,
  Select,
  Separator,
  Slider,
  Text,
  TextField,
} from '@radix-ui/themes';
import { Plus, Sliders, Trash2 } from 'lucide-react';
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
}

const EASING_OPTIONS: Array<{ id: NleEasingMode; label: string }> = [
  { id: 'linear', label: 'Linear' },
  { id: 'ease_out', label: 'EaseOut' },
  { id: 'ease_in_out', label: 'EaseInOut' },
  { id: 'spring_overshoot', label: 'Spring' },
];

const PROP_OPTIONS: Array<{ id: NleAnimatableProperty; label: string }> = [
  { id: 'scale', label: 'Scale (缩放)' },
  { id: 'x', label: 'Pos X (水平位移)' },
  { id: 'y', label: 'Pos Y (垂直位移)' },
  { id: 'rotation', label: 'Rotation (旋转°)' },
  { id: 'opacity', label: 'Opacity (不透明度)' },
];

export function NleKeyframeInspector({
  clip,
  playheadSec,
  onUpdateClip,
  onAddKeyframe,
  onDeleteKeyframe,
  onSeekTo,
}: NleKeyframeInspectorProps) {
  const [kfProp, setKfProp] = useState<NleAnimatableProperty>('scale');
  const [easing, setEasing] = useState<NleEasingMode>('ease_in_out');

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

  // Build SVG polyline points for the selected Cubic-Bezier / Spring Easing Curve
  const curveSvgData = useMemo(() => {
    const padX = 18;
    const padY = 18;
    const plotW = 204;
    const plotH = 74;
    const mapX = (x: number) => padX + x * plotW;
    const mapY = (y: number) => padY + (1 - y) * plotH;

    const pts: string[] = [];
    const steps = 42;
    for (let i = 0; i <= steps; i += 1) {
      const p = i / steps;
      const val = evaluateEasing(p, easing);
      pts.push(`${mapX(p).toFixed(1)},${mapY(val).toFixed(1)}`);
    }

    const bez = DEFAULT_BEZIER_BY_EASING[easing] || DEFAULT_BEZIER_BY_EASING.ease_in_out;
    return {
      polyline: pts.join(' '),
      p0: { x: mapX(0), y: mapY(0) },
      p1: { x: mapX(bez[0]), y: mapY(clamp(bez[1], -0.2, 1.35)) },
      p2: { x: mapX(bez[2]), y: mapY(clamp(bez[3], -0.2, 1.35)) },
      p3: { x: mapX(1), y: mapY(1) },
      padX,
      padY,
      plotW,
      plotH,
    };
  }, [easing]);

  if (!clip) {
    return (
      <div
        className="omnicut-pane"
        style={{
          background: '#111317',
          borderLeft: '1px solid rgba(255, 255, 255, 0.07)',
          maxHeight: 420,
        }}
      >
        <Flex direction="column" gap="2">
          <Flex align="center" gap="2">
            <Sliders size={14} color="#60A5FA" />
            <Text size="2" weight="bold">
              属性与关键帧曲线检查器
            </Text>
          </Flex>
          <Text size="1" color="gray" style={{ lineHeight: 1.55 }}>
            在下方五轨时间轴点击任意片段，可精确编辑起点、时长、位移、缩放、旋转、不透明度与三次贝塞尔关键帧曲线。
          </Text>
        </Flex>
      </div>
    );
  }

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

  const currentPropValue = liveTf[kfProp];
  const clipKeyframes: NleRichKeyframe[] = Array.isArray(clip.keyframes) ? clip.keyframes : [];
  const isAudioTrack = clip.track_id === 'A1' || clip.track_id === 'A2';
  const isTextTrack = clip.track_id === 'T1' || clip.track_id === 'FX';

  return (
    <div
      className="omnicut-pane"
      style={{
        background: '#111317',
        borderLeft: '1px solid rgba(255, 255, 255, 0.07)',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        maxHeight: 420,
      }}
    >
      {/* Selected Clip Header */}
      <Flex justify="between" align="center" gap="2">
        <Flex align="center" gap="2" style={{ minWidth: 0 }}>
          <Badge color="blue" variant="soft" size="1" className="studio-mono">
            {clip.track_id}
          </Badge>
          <Text
            size="2"
            weight="bold"
            style={{
              color: '#F1F5F9',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {stripEmojis(clip.title)}
          </Text>
        </Flex>
        <Badge color="gray" variant="surface" size="1" className="studio-mono">
          {clipKeyframes.length} KF
        </Badge>
      </Flex>

      {/* Start & Duration Numeric Inputs */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        <Flex direction="column" gap="1">
          <Text size="1" color="gray">
            Start (秒)
          </Text>
          <TextField.Root
            size="1"
            type="number"
            step="0.1"
            min="0"
            value={String(clip.start_sec)}
            onChange={(e) => {
              const v = Math.max(0, Number(e.target.value) || 0);
              onUpdateClip(clip.id, (prev) => ({
                ...prev,
                start_sec: Math.round(v * 100) / 100,
                end_sec: Math.round((v + prev.duration_sec) * 100) / 100,
              }));
            }}
          />
        </Flex>
        <Flex direction="column" gap="1">
          <Text size="1" color="gray">
            Duration (秒)
          </Text>
          <TextField.Root
            size="1"
            type="number"
            step="0.1"
            min="0.2"
            value={String(clip.duration_sec)}
            onChange={(e) => {
              const v = Math.max(0.2, Number(e.target.value) || 0.2);
              onUpdateClip(clip.id, (prev) => ({
                ...prev,
                duration_sec: Math.round(v * 100) / 100,
                end_sec: Math.round((prev.start_sec + v) * 100) / 100,
              }));
            }}
          />
        </Flex>
      </div>

      {/* Text / Audio / Visual Transform Controls */}
      {isTextTrack ? (
        <Flex direction="column" gap="1">
          <Text size="1" color="gray">
            {clip.track_id === 'FX' ? '铭牌主标题' : '字幕文本'}
          </Text>
          <TextField.Root
            size="1"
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
          />
        </Flex>
      ) : null}

      {isAudioTrack ? (
        <Flex direction="column" gap="1">
          <Flex justify="between">
            <Text size="1" color="gray">
              Gain (音量增益)
            </Text>
            <Text size="1" className="studio-mono">
              {Math.round(Number(clip.gain ?? 1) * 100)}%
            </Text>
          </Flex>
          <Slider
            size="1"
            min={0}
            max={200}
            step={5}
            value={[Math.round(Number(clip.gain ?? 1) * 100)]}
            onValueChange={([val]) =>
              onUpdateClip(clip.id, (prev) => ({ ...prev, gain: val / 100 }))
            }
          />
        </Flex>
      ) : (
        <Flex direction="column" gap="2">
          {/* Pos X / Y */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <Flex direction="column" gap="1">
              <Flex justify="between">
                <Text size="1" color="gray">
                  Pos X
                </Text>
                <span className="studio-mono" style={{ fontSize: 11, color: '#CBD5E1' }}>
                  {liveTf.x.toFixed(2)}
                </span>
              </Flex>
              <Slider
                size="1"
                min={-100}
                max={100}
                step={1}
                value={[Math.round(clamp(liveTf.x, -1, 1) * 100)]}
                onValueChange={([v]) => patchTransform('x', v / 100)}
              />
            </Flex>
            <Flex direction="column" gap="1">
              <Flex justify="between">
                <Text size="1" color="gray">
                  Pos Y
                </Text>
                <span className="studio-mono" style={{ fontSize: 11, color: '#CBD5E1' }}>
                  {liveTf.y.toFixed(2)}
                </span>
              </Flex>
              <Slider
                size="1"
                min={-100}
                max={100}
                step={1}
                value={[Math.round(clamp(liveTf.y, -1, 1) * 100)]}
                onValueChange={([v]) => patchTransform('y', v / 100)}
              />
            </Flex>
          </div>

          {/* Scale */}
          <Flex direction="column" gap="1">
            <Flex justify="between">
              <Text size="1" color="gray">
                Scale
              </Text>
              <span className="studio-mono" style={{ fontSize: 11, color: '#CBD5E1' }}>
                {Math.round(liveTf.scale * 100)}%
              </span>
            </Flex>
            <Slider
              size="1"
              min={15}
              max={220}
              step={1}
              value={[Math.round(clamp(liveTf.scale, 0.15, 2.2) * 100)]}
              onValueChange={([v]) => patchTransform('scale', v / 100)}
            />
          </Flex>

          {/* Rotation & Opacity */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <Flex direction="column" gap="1">
              <Flex justify="between">
                <Text size="1" color="gray">
                  Rotation
                </Text>
                <span className="studio-mono" style={{ fontSize: 11, color: '#CBD5E1' }}>
                  {Math.round(liveTf.rotation)}°
                </span>
              </Flex>
              <Slider
                size="1"
                min={-180}
                max={180}
                step={1}
                value={[Math.round(clamp(liveTf.rotation, -180, 180))]}
                onValueChange={([v]) => patchTransform('rotation', v)}
              />
            </Flex>
            <Flex direction="column" gap="1">
              <Flex justify="between">
                <Text size="1" color="gray">
                  Opacity
                </Text>
                <span className="studio-mono" style={{ fontSize: 11, color: '#CBD5E1' }}>
                  {Math.round(liveTf.opacity * 100)}%
                </span>
              </Flex>
              <Slider
                size="1"
                min={0}
                max={100}
                step={1}
                value={[Math.round(clamp(liveTf.opacity, 0, 1) * 100)]}
                onValueChange={([v]) => patchTransform('opacity', v / 100)}
              />
            </Flex>
          </div>
        </Flex>
      )}

      <Separator size="4" />

      {/* AE Keyframe Authoring & Cubic-Bezier Curve Preview */}
      <Flex direction="column" gap="2">
        <Flex justify="between" align="center" gap="2">
          <Select.Root
            value={kfProp}
            onValueChange={(v) => setKfProp(v as NleAnimatableProperty)}
            size="1"
          >
            <Select.Trigger />
            <Select.Content>
              {PROP_OPTIONS.map((p) => (
                <Select.Item key={p.id} value={p.id}>
                  {p.label}
                </Select.Item>
              ))}
            </Select.Content>
          </Select.Root>

          <Button
            size="1"
            variant="soft"
            color="amber"
            type="button"
            onClick={() =>
              onAddKeyframe(clip.id, kfProp, relPlayhead, currentPropValue, easing)
            }
          >
            <Plus size={12} />
            添加关键帧
          </Button>
        </Flex>

        <SegmentedControl.Root
          value={easing}
          onValueChange={(v) => setEasing(v as NleEasingMode)}
          size="1"
        >
          {EASING_OPTIONS.map((opt) => (
            <SegmentedControl.Item key={opt.id} value={opt.id}>
              {opt.label}
            </SegmentedControl.Item>
          ))}
        </SegmentedControl.Root>

        {/* Clean SVG Cubic-Bezier / Spring Curve Graph */}
        <div
          style={{
            borderRadius: 6,
            background: '#0B0D11',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            padding: '4px 6px',
          }}
        >
          <svg
            viewBox="0 0 240 110"
            width="100%"
            height="92"
            role="img"
            aria-label="三次贝塞尔关键帧缓动曲线"
          >
            <rect
              x={curveSvgData.padX}
              y={curveSvgData.padY}
              width={curveSvgData.plotW}
              height={curveSvgData.plotH}
              fill="none"
              stroke="rgba(255,255,255,0.08)"
              strokeDasharray="3 3"
            />
            <line
              x1={curveSvgData.p0.x}
              y1={curveSvgData.p0.y}
              x2={curveSvgData.p3.x}
              y2={curveSvgData.p3.y}
              stroke="rgba(255,255,255,0.12)"
              strokeWidth="1"
            />
            {/* Tangent handle lines */}
            <line
              x1={curveSvgData.p0.x}
              y1={curveSvgData.p0.y}
              x2={curveSvgData.p1.x}
              y2={curveSvgData.p1.y}
              stroke="rgba(245, 158, 11, 0.55)"
              strokeWidth="1"
            />
            <line
              x1={curveSvgData.p3.x}
              y1={curveSvgData.p3.y}
              x2={curveSvgData.p2.x}
              y2={curveSvgData.p2.y}
              stroke="rgba(245, 158, 11, 0.55)"
              strokeWidth="1"
            />
            {/* Sampled curve */}
            <polyline
              fill="none"
              stroke="#60A5FA"
              strokeWidth="2.2"
              points={curveSvgData.polyline}
            />
            <circle cx={curveSvgData.p1.x} cy={curveSvgData.p1.y} r="3" fill="#F59E0B" />
            <circle cx={curveSvgData.p2.x} cy={curveSvgData.p2.y} r="3" fill="#F59E0B" />
            <circle cx={curveSvgData.p0.x} cy={curveSvgData.p0.y} r="3" fill="#F8FAFC" />
            <circle cx={curveSvgData.p3.x} cy={curveSvgData.p3.y} r="3" fill="#F8FAFC" />
          </svg>
        </div>

        {/* Keyframe List */}
        {clipKeyframes.length > 0 ? (
          <Flex direction="column" gap="1" style={{ maxHeight: 92, overflowY: 'auto' }}>
            {clipKeyframes.map((kf) => (
              <Flex
                key={kf.id}
                justify="between"
                align="center"
                style={{
                  padding: '3px 7px',
                  borderRadius: 4,
                  background: '#171A20',
                  border: '1px solid rgba(255,255,255,0.06)',
                  fontSize: 11,
                }}
              >
                <button
                  type="button"
                  onClick={() => onSeekTo(clip.start_sec + kf.t)}
                  style={{
                    appearance: 'none',
                    background: 'transparent',
                    border: 'none',
                    color: '#E2E8F0',
                    cursor: 'pointer',
                    padding: 0,
                    fontFamily: 'var(--studio-font-mono)',
                    fontSize: 11,
                    textAlign: 'left',
                  }}
                >
                  <span style={{ color: '#F59E0B', marginRight: 5 }}>◆</span>
                  {kf.property} +{kf.t.toFixed(2)}s = {Number(kf.value).toFixed(2)} ({kf.easing})
                </button>
                <button
                  type="button"
                  aria-label="删除关键帧"
                  onClick={() => onDeleteKeyframe(clip.id, kf.id)}
                  style={{
                    appearance: 'none',
                    background: 'transparent',
                    border: 'none',
                    color: '#94A3B8',
                    cursor: 'pointer',
                    padding: 2,
                  }}
                >
                  <Trash2 size={11} />
                </button>
              </Flex>
            ))}
          </Flex>
        ) : null}
      </Flex>
    </div>
  );
}
