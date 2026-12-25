import { useCallback, useMemo, useRef } from 'react';
import { Badge, Button, Flex, Slider, Text } from '@radix-ui/themes';
import {
  Lock,
  Maximize2,
  Save,
  Scissors,
  Trash2,
  Volume2,
  VolumeX,
  ZoomIn,
} from 'lucide-react';
import { stripEmojis } from '@/lib/runtime';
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

const TRACK_HEADER_W = 144;

const TRACK_PALETTE: Record<
  string,
  { bg: string; selectedBg: string; border: string; wave: string }
> = {
  V1: {
    bg: '#1A2E4C',
    selectedBg: '#2563EB',
    border: '#3B82F6',
    wave: '#93C5FD',
  },
  V2: {
    bg: '#163B48',
    selectedBg: '#0284C7',
    border: '#38BDF8',
    wave: '#7DD3FC',
  },
  FX: {
    bg: '#3B2514',
    selectedBg: '#C2410C',
    border: '#F59E0B',
    wave: '#FCD34D',
  },
  T1: {
    bg: '#262932',
    selectedBg: '#3F4654',
    border: '#94A3B8',
    wave: '#CBD5E1',
  },
  A1: {
    bg: '#14352B',
    selectedBg: '#059669',
    border: '#34D399',
    wave: '#6EE7B7',
  },
  A2: {
    bg: '#182D38',
    selectedBg: '#0E7490',
    border: '#22D3EE',
    wave: '#67E8F9',
  },
};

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

  const timelineWidthPx = useMemo(
    () => Math.max(720, Math.ceil(durationSec * pxPerSec) + 96),
    [durationSec, pxPerSec],
  );

  const stats = useMemo(() => {
    let clipsCount = 0;
    let kfCount = 0;
    tracks.forEach((t) => {
      clipsCount += t.clips.length;
      t.clips.forEach((c) => {
        kfCount += Array.isArray(c.keyframes) ? c.keyframes.length : 0;
      });
    });
    return { clipsCount, kfCount };
  }, [tracks]);

  const rulerTicks = useMemo(() => {
    const majorStep =
      pxPerSec >= 75 ? 1 : pxPerSec >= 38 ? 2 : pxPerSec >= 16 ? 5 : 10;
    const total = Math.ceil(durationSec) + majorStep;
    const list: Array<{ sec: number; major: boolean }> = [];
    const minorStep = majorStep >= 5 ? 1 : 0.5;
    for (let s = 0; s <= total; s = Math.round((s + minorStep) * 10) / 10) {
      const isMajor = Math.abs(s % majorStep) < 1e-4;
      list.push({ sec: s, major: isMajor });
    }
    return list;
  }, [durationSec, pxPerSec]);

  const clientXToTime = useCallback(
    (clientX: number) => {
      const el = laneAreaRef.current;
      if (!el) return playheadSec;
      const rect = el.getBoundingClientRect();
      const relX = clientX - rect.left - TRACK_HEADER_W;
      return clamp(Math.round((relX / pxPerSec) * 100) / 100, 0, durationSec);
    },
    [durationSec, playheadSec, pxPerSec],
  );

  const handleStartScrub = (e: React.PointerEvent) => {
    e.preventDefault();
    onPlayheadChange(clientXToTime(e.clientX));

    const onMove = (ev: PointerEvent) => {
      onPlayheadChange(clientXToTime(ev.clientX));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleClipDragStart = (
    e: React.PointerEvent,
    clip: NleRichClip,
    mode: 'move' | 'trim_right',
  ) => {
    e.stopPropagation();
    onSelectClip(clip);
    const startX = e.clientX;
    const origStart = clip.start_sec;
    const origDur = clip.duration_sec;

    const onMove = (ev: PointerEvent) => {
      const dxSec = (ev.clientX - startX) / pxPerSec;
      if (mode === 'move') {
        const nextStart = Math.max(0, Math.round((origStart + dxSec) * 100) / 100);
        onMoveOrTrimClip(clip.id, nextStart, origDur);
      } else {
        const nextDur = Math.max(0.25, Math.round((origDur + dxSec) * 100) / 100);
        onMoveOrTrimClip(clip.id, origStart, nextDur);
      }
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const playheadLeftPx = TRACK_HEADER_W + playheadSec * pxPerSec;

  return (
    <div
      className="omnicut-timeline-area"
      style={{
        background: '#0B0D10',
        padding: '8px 12px 14px',
        borderTop: '1px solid rgba(255, 255, 255, 0.08)',
        userSelect: 'none',
      }}
    >
      {/* Timeline Edit & Zoom Toolbar */}
      <Flex justify="between" align="center" wrap="wrap" gap="2">
        <Flex align="center" gap="2" wrap="wrap">
          <Button
            size="1"
            variant="surface"
            color="gray"
            type="button"
            onClick={onSplitAtPlayhead}
          >
            <Scissors size={12} />
            分割片段 (Split)
          </Button>
          <Button
            size="1"
            variant="surface"
            color="gray"
            type="button"
            disabled={!selectedClipId}
            onClick={onDeleteSelectedClip}
          >
            <Trash2 size={12} />
            删除
          </Button>
          <Button
            size="1"
            variant="soft"
            color="gray"
            type="button"
            disabled={saving}
            onClick={onSaveTimeline}
          >
            <Save size={12} />
            {saving ? '保存中...' : '保存时间轴'}
          </Button>
          <Badge color="gray" variant="surface" size="1" className="studio-mono">
            {tracks.length} 轨道 · {stats.clipsCount} 片段 · {stats.kfCount} 关键帧
          </Badge>
        </Flex>

        <Flex align="center" gap="2" style={{ minWidth: 210 }}>
          <ZoomIn size={13} color="#94A3B8" />
          <div style={{ width: 120 }}>
            <Slider
              size="1"
              min={8}
              max={100}
              step={1}
              value={[Math.round(pxPerSec)]}
              onValueChange={([v]) => onZoomChange(v)}
              aria-label="时间轴缩放比例"
            />
          </div>
          <Button
            size="1"
            variant="ghost"
            color="gray"
            type="button"
            onClick={onFitZoom}
            title="自适应全览缩放"
          >
            <Maximize2 size={12} />
            全览
          </Button>
        </Flex>
      </Flex>

      {/* Scrollable Multi-Track Proportional Canvas */}
      <div
        ref={scrollWrapRef}
        style={{
          overflowX: 'auto',
          overflowY: 'hidden',
          borderRadius: 8,
          border: '1px solid rgba(255, 255, 255, 0.08)',
          background: '#101318',
          position: 'relative',
        }}
      >
        <div
          ref={laneAreaRef}
          style={{
            width: TRACK_HEADER_W + timelineWidthPx,
            position: 'relative',
          }}
        >
          {/* Top Time Ruler */}
          <div
            onPointerDown={handleStartScrub}
            style={{
              display: 'flex',
              height: 26,
              borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
              background: '#141820',
              cursor: 'ew-resize',
            }}
          >
            <div
              style={{
                width: TRACK_HEADER_W,
                flexShrink: 0,
                position: 'sticky',
                left: 0,
                zIndex: 12,
                background: '#141820',
                borderRight: '1px solid rgba(255, 255, 255, 0.08)',
                display: 'flex',
                alignItems: 'center',
                padding: '0 10px',
                fontSize: 11,
                color: '#94A3B8',
              }}
              className="studio-mono"
            >
              TIMECODE
            </div>
            <div style={{ position: 'relative', flex: 1, height: '100%' }}>
              {rulerTicks.map((tick) => {
                const x = tick.sec * pxPerSec;
                return (
                  <div
                    key={tick.sec}
                    style={{
                      position: 'absolute',
                      left: x,
                      bottom: 0,
                      height: tick.major ? 14 : 6,
                      borderLeft: tick.major
                        ? '1px solid rgba(148, 163, 184, 0.5)'
                        : '1px solid rgba(148, 163, 184, 0.2)',
                    }}
                  >
                    {tick.major ? (
                      <span
                        className="studio-mono"
                        style={{
                          position: 'absolute',
                          left: 4,
                          top: -10,
                          fontSize: 10,
                          color: '#94A3B8',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {formatRulerTick(tick.sec)}
                      </span>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>

          {/* 5-Track Proportional Lanes (V1, V2, FX, T1, A1, A2) */}
          {tracks.map((track) => {
            const tid = track.id.toUpperCase();
            const palette = TRACK_PALETTE[tid] || TRACK_PALETTE.V1;
            const isAudio = tid === 'A1' || tid === 'A2';
            const laneHeight = isAudio ? 46 : tid === 'V1' ? 48 : 38;

            return (
              <div
                key={track.id}
                style={{
                  display: 'flex',
                  height: laneHeight,
                  borderBottom: '1px solid rgba(255, 255, 255, 0.06)',
                  opacity: track.muted ? 0.45 : 1,
                }}
              >
                {/* Sticky Left Track Header */}
                <div
                  style={{
                    width: TRACK_HEADER_W,
                    flexShrink: 0,
                    position: 'sticky',
                    left: 0,
                    zIndex: 10,
                    background: '#13171E',
                    borderRight: '1px solid rgba(255, 255, 255, 0.08)',
                    padding: '0 8px 0 10px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 4,
                  }}
                >
                  <Text
                    size="1"
                    weight="medium"
                    style={{
                      color: '#CBD5E1',
                      fontSize: 11.5,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {stripEmojis(track.name)}
                  </Text>
                  <Flex align="center" gap="1">
                    <button
                      type="button"
                      aria-label={`静音切换 ${track.name}`}
                      onClick={() => onToggleTrackMute(track.id)}
                      style={{
                        appearance: 'none',
                        background: 'transparent',
                        border: 'none',
                        color: track.muted ? '#EF4444' : '#64748B',
                        cursor: 'pointer',
                        padding: 2,
                        display: 'inline-flex',
                      }}
                    >
                      {track.muted ? <VolumeX size={12} /> : <Volume2 size={12} />}
                    </button>
                    {track.locked ? <Lock size={11} color="#64748B" /> : null}
                  </Flex>
                </div>

                {/* Proportional Clip Track Lane */}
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
                    background: '#0E1116',
                  }}
                >
                  {track.clips.map((clip) => {
                    const leftPx = clip.start_sec * pxPerSec;
                    const widthPx = Math.max(18, clip.duration_sec * pxPerSec);
                    const isSelected = selectedClipId === clip.id;
                    const hasKfs =
                      (Array.isArray(clip.keyframes) && clip.keyframes.length > 0) ||
                      Boolean(clip.has_keyframes);
                    const peaks = Array.isArray(clip.waveform_peaks) ? clip.waveform_peaks : [];

                    return (
                      <div
                        key={clip.id}
                        role="button"
                        tabIndex={0}
                        onPointerDown={(e) => handleClipDragStart(e, clip, 'move')}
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
                          top: 3,
                          bottom: 3,
                          width: widthPx,
                          borderRadius: 5,
                          background: isSelected ? palette.selectedBg : palette.bg,
                          border: isSelected
                            ? '1.5px solid #93C5FD'
                            : `1px solid ${palette.border}55`,
                          overflow: 'hidden',
                          cursor: 'grab',
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'space-between',
                          padding: '2px 6px',
                          boxShadow: isSelected
                            ? '0 0 0 1px rgba(96, 165, 250, 0.45)'
                            : 'none',
                        }}
                      >
                        {/* SVG Waveform Bars Background for Audio Tracks */}
                        {isAudio && peaks.length > 0 ? (
                          <svg
                            viewBox={`0 0 ${peaks.length * 3} 32`}
                            preserveAspectRatio="none"
                            style={{
                              position: 'absolute',
                              inset: '12px 2px 2px 2px',
                              width: 'calc(100% - 4px)',
                              height: 'calc(100% - 14px)',
                              opacity: 0.72,
                              pointerEvents: 'none',
                            }}
                          >
                            {peaks.map((pk, idx) => {
                              const barH = clamp(Number(pk) || 0.15, 0.08, 0.98) * 28;
                              const y = (32 - barH) / 2;
                              return (
                                <rect
                                  key={idx}
                                  x={idx * 3}
                                  y={y}
                                  width={1.8}
                                  height={barH}
                                  rx={0.8}
                                  fill={palette.wave}
                                />
                              );
                            })}
                          </svg>
                        ) : null}

                        {/* Clip Label + Amber Keyframe Diamond Indicator */}
                        <Flex
                          justify="between"
                          align="center"
                          gap="1"
                          style={{ position: 'relative', zIndex: 2, minWidth: 0 }}
                        >
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 500,
                              color: '#F8FAFC',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {clip.transition_in && clip.transition_in !== 'none'
                              ? `[${clip.transition_in}] `
                              : ''}
                            {stripEmojis(clip.title || clip.text || tid)}
                          </span>

                          {hasKfs ? (
                            <span
                              title={`${clip.keyframes?.length || 1} 个 AE 关键帧`}
                              style={{
                                color: '#F59E0B',
                                fontSize: 10.5,
                                lineHeight: 1,
                                flexShrink: 0,
                              }}
                            >
                              ◆
                            </span>
                          ) : null}
                        </Flex>

                        {/* Right-Edge Duration Trim Handle */}
                        <div
                          onPointerDown={(e) => handleClipDragStart(e, clip, 'trim_right')}
                          title="拖拽调整片段时长"
                          style={{
                            position: 'absolute',
                            right: 0,
                            top: 0,
                            bottom: 0,
                            width: 6,
                            cursor: 'ew-resize',
                            background: isSelected
                              ? 'rgba(255, 255, 255, 0.35)'
                              : 'transparent',
                            zIndex: 4,
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {/* Draggable Red 1.5px Playhead Scrubber */}
          <div
            onPointerDown={handleStartScrub}
            aria-label="播放头时间指针"
            style={{
              position: 'absolute',
              left: playheadLeftPx,
              top: 0,
              bottom: 0,
              width: 1.5,
              background: '#EF4444',
              zIndex: 20,
              cursor: 'ew-resize',
            }}
          >
            <div
              style={{
                position: 'absolute',
                top: 0,
                left: -5,
                width: 11,
                height: 12,
                background: '#EF4444',
                clipPath: 'polygon(0 0, 100% 0, 100% 58%, 50% 100%, 0 58%)',
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
