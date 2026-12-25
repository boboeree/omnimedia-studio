import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Button, Flex, Switch, Text } from '@radix-ui/themes';
import {
  ExternalLink,
  Pause,
  Play,
  Shield,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { safeUrl, stripEmojis } from '@/lib/runtime';
import {
  clamp,
  evaluateClipTransformAt,
  formatTimecode,
} from './keyframeMath';
import type {
  NleColorGradeSpec,
  NleRichClip,
  NleRichTrack,
} from './nleTypes';

export interface NlePreviewCanvasProps {
  tracks: NleRichTrack[];
  aspectRatio: string;
  playheadSec: number;
  durationSec: number;
  isPlaying: boolean;
  selectedClipId: string | null;
  colorGradeSpec?: NleColorGradeSpec;
  renderedVideoUrl?: string;
  onPlayheadChange: (sec: number) => void;
  onTogglePlay: () => void;
}

function isImageUrl(url: string): boolean {
  return /\.(png|jpe?g|webp|gif|svg)(\?.*)?$/i.test(url);
}

function isVideoUrl(url: string): boolean {
  return /\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(url);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.max(0, Math.min(r, Math.min(w, h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export function NlePreviewCanvas({
  tracks,
  aspectRatio,
  playheadSec,
  durationSec,
  isPlaying,
  selectedClipId,
  colorGradeSpec,
  renderedVideoUrl,
  onPlayheadChange,
  onTogglePlay,
}: NlePreviewCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const videoCacheRef = useRef<Map<string, HTMLVideoElement>>(new Map());
  const [mediaRevision, setMediaRevision] = useState<number>(0);
  const [showSafeZone, setShowSafeZone] = useState<boolean>(true);
  const [showMasterPlayer, setShowMasterPlayer] = useState<boolean>(false);

  const isVertical = aspectRatio === '9:16' || aspectRatio === '3:4';
  const canvasWidth = aspectRatio === '9:16' ? 540 : aspectRatio === '1:1' ? 720 : 960;
  const canvasHeight = aspectRatio === '9:16' ? 960 : aspectRatio === '1:1' ? 720 : 540;

  // Preload visual media elements referenced by V1 & V2 clips
  useEffect(() => {
    const visualTracks = tracks.filter((t) => t.id === 'V1' || t.id === 'V2');
    visualTracks.forEach((trk) => {
      trk.clips.forEach((clip) => {
        const candidates = [clip.thumbnail_url, clip.media_url, clip.src].filter(
          (u): u is string => Boolean(u && u !== '#'),
        );
        candidates.forEach((rawUrl) => {
          const resolved = safeUrl(rawUrl);
          if (!resolved || resolved === '#') return;
          if (isImageUrl(rawUrl) && !imageCacheRef.current.has(resolved)) {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => setMediaRevision((n) => n + 1);
            img.src = resolved;
            imageCacheRef.current.set(resolved, img);
          } else if (isVideoUrl(rawUrl) && !videoCacheRef.current.has(resolved)) {
            const vid = document.createElement('video');
            vid.crossOrigin = 'anonymous';
            vid.muted = true;
            vid.playsInline = true;
            vid.preload = 'auto';
            vid.onloadeddata = () => setMediaRevision((n) => n + 1);
            vid.onseeked = () => setMediaRevision((n) => n + 1);
            vid.src = resolved;
            videoCacheRef.current.set(resolved, vid);
          }
        });
      });
    });
  }, [tracks]);

  const clipBoundaries = useMemo(() => {
    const pts = new Set<number>([0, durationSec]);
    tracks.forEach((trk) => {
      if (trk.id === 'V1' || trk.id === 'V2') {
        trk.clips.forEach((c) => {
          pts.add(Math.round(c.start_sec * 100) / 100);
          pts.add(Math.round((c.start_sec + c.duration_sec) * 100) / 100);
        });
      }
    });
    return Array.from(pts).sort((a, b) => a - b);
  }, [durationSec, tracks]);

  const renderCompositeFrame = useCallback(
    (timeSec: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const W = canvas.width;
      const H = canvas.height;
      ctx.save();
      ctx.clearRect(0, 0, W, H);

      // Base studio slate backdrop
      const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
      bgGrad.addColorStop(0, '#0F1319');
      bgGrad.addColorStop(1, '#090B0E');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);

      // Subtle reference grid
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.035)';
      ctx.lineWidth = 1;
      const step = Math.round(Math.min(W, H) / 8);
      for (let gx = step; gx < W; gx += step) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, H);
        ctx.stroke();
      }
      for (let gy = step; gy < H; gy += step) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(W, gy);
        ctx.stroke();
      }

      const trackById = new Map<string, NleRichTrack>();
      tracks.forEach((t) => trackById.set(t.id.toUpperCase(), t));

      const findActiveClips = (tid: string): NleRichClip[] => {
        const trk = trackById.get(tid);
        if (!trk || trk.muted) return [];
        return trk.clips.filter(
          (c) => timeSec >= c.start_sec && timeSec < c.start_sec + c.duration_sec,
        );
      };

      const cssFilter = colorGradeSpec?.canvas_css_filter || 'none';
      let selectedBox: { cx: number; cy: number; bw: number; bh: number; rotRad: number } | null =
        null;

      const drawMediaSource = (
        clip: NleRichClip,
        relSec: number,
        destW: number,
        destH: number,
        isPip: boolean,
      ): boolean => {
        const urls = [clip.media_url, clip.src, clip.thumbnail_url].filter(
          (u): u is string => Boolean(u && u !== '#'),
        );

        for (const raw of urls) {
          const resolved = safeUrl(raw);
          if (isVideoUrl(raw)) {
            const vid = videoCacheRef.current.get(resolved);
            if (vid && vid.readyState >= 2 && vid.videoWidth > 0) {
              const targetMediaSec = (clip.in_sec || 0) + relSec * (clip.speed || 1);
              if (Math.abs(vid.currentTime - targetMediaSec) > (isPlaying ? 0.32 : 0.08)) {
                try {
                  vid.currentTime = clamp(
                    targetMediaSec,
                    0,
                    Math.max(0.1, (vid.duration || 60) - 0.05),
                  );
                } catch {
                  // ignore seek before metadata
                }
              }
              const scale = isPip
                ? Math.min(destW / vid.videoWidth, destH / vid.videoHeight)
                : Math.max(destW / vid.videoWidth, destH / vid.videoHeight);
              const sw = vid.videoWidth * scale;
              const sh = vid.videoHeight * scale;
              ctx.drawImage(vid, -sw / 2, -sh / 2, sw, sh);
              return true;
            }
          }
          if (isImageUrl(raw)) {
            const img = imageCacheRef.current.get(resolved);
            if (img && img.complete && img.naturalWidth > 0) {
              const scale = isPip
                ? Math.min(destW / img.naturalWidth, destH / img.naturalHeight)
                : Math.max(destW / img.naturalWidth, destH / img.naturalHeight);
              const sw = img.naturalWidth * scale;
              const sh = img.naturalHeight * scale;
              ctx.drawImage(img, -sw / 2, -sh / 2, sw, sh);
              return true;
            }
          }
        }
        return false;
      };

      // ---------------- Layer 1: V1 Main Visual Track ----------------
      const activeV1 = findActiveClips('V1');
      activeV1.forEach((clip) => {
        const relSec = Math.max(0, timeSec - clip.start_sec);
        const tf = evaluateClipTransformAt(clip, relSec);

        let transAlpha = 1.0;
        let transOffsetX = 0;
        let transOffsetY = 0;
        const trDur = Number(clip.transition_sec || 0);
        if (clip.transition_in && clip.transition_in !== 'none' && trDur > 0.05 && relSec < trDur) {
          const tp = clamp(relSec / trDur, 0, 1);
          if (clip.transition_in === 'fade' || clip.transition_in === 'dissolve') {
            transAlpha = tp;
          } else if (clip.transition_in === 'slideup') {
            transOffsetY = (1 - tp) * H * 0.25;
            transAlpha = 0.35 + 0.65 * tp;
          } else if (clip.transition_in === 'wipeleft') {
            transOffsetX = (1 - tp) * W * 0.25;
            transAlpha = 0.4 + 0.6 * tp;
          }
        }

        const cx = W * (0.5 + tf.x * 0.5) + transOffsetX;
        const cy = H * (0.5 + tf.y * 0.5) + transOffsetY;
        const rotRad = (tf.rotation * Math.PI) / 180;

        ctx.save();
        ctx.filter = cssFilter;
        ctx.globalAlpha = clamp(tf.opacity * transAlpha, 0, 1);
        ctx.translate(cx, cy);
        ctx.rotate(rotRad);
        ctx.scale(tf.scale, tf.scale);

        const drawn = drawMediaSource(clip, relSec, W, H, false);
        if (!drawn) {
          // Clean broadcast graphic slate when procedural/placeholder or still decoding
          const cardGrad = ctx.createLinearGradient(-W / 2, -H / 2, W / 2, H / 2);
          cardGrad.addColorStop(0, '#162032');
          cardGrad.addColorStop(1, '#0E141E');
          ctx.fillStyle = cardGrad;
          ctx.fillRect(-W / 2, -H / 2, W, H);

          ctx.fillStyle = '#3B82F6';
          ctx.fillRect(-W * 0.38, -H * 0.14, 5, H * 0.18);

          ctx.fillStyle = '#94A3B8';
          ctx.font = `600 ${Math.round(W * 0.022)}px Inter, "PingFang SC", "Noto Sans CJK SC", sans-serif`;
          ctx.textAlign = 'left';
          ctx.fillText(
            `V1 · ${stripEmojis((clip as Record<string, unknown>).badge || '主镜头')}`,
            -W * 0.35,
            -H * 0.09,
          );

          ctx.fillStyle = '#F8FAFC';
          ctx.font = `700 ${Math.round(W * 0.038)}px Inter, "PingFang SC", "Noto Sans CJK SC", sans-serif`;
          const headline = stripEmojis(clip.title || '主画面片段').slice(0, 22);
          ctx.fillText(headline, -W * 0.35, -H * 0.01);
        }
        ctx.restore();

        if (selectedClipId === clip.id) {
          selectedBox = {
            cx,
            cy,
            bw: W * tf.scale * 0.96,
            bh: H * tf.scale * 0.96,
            rotRad,
          };
        }
      });

      // ---------------- Layer 2: V2 PiP / Data Chart Overlay Track ----------------
      const activeV2 = findActiveClips('V2');
      activeV2.forEach((clip) => {
        const relSec = Math.max(0, timeSec - clip.start_sec);
        const tf = evaluateClipTransformAt(clip, relSec);
        const cx = W * (0.5 + tf.x * 0.5);
        const cy = H * (0.5 + tf.y * 0.5);
        const boxW = W * clamp(tf.scale, 0.15, 1.5);
        const boxH = boxW * (9 / 16);
        const rotRad = (tf.rotation * Math.PI) / 180;

        ctx.save();
        ctx.filter = cssFilter;
        ctx.globalAlpha = clamp(tf.opacity, 0, 1);
        ctx.translate(cx, cy);
        ctx.rotate(rotRad);

        ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
        ctx.shadowBlur = 20;
        ctx.shadowOffsetY = 6;
        drawRoundedRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, 10);
        ctx.fillStyle = '#141923';
        ctx.fill();
        ctx.shadowColor = 'transparent';

        ctx.save();
        drawRoundedRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, 10);
        ctx.clip();
        const drawn = drawMediaSource(clip, relSec, boxW, boxH, true);
        if (!drawn) {
          ctx.fillStyle = '#182232';
          ctx.fillRect(-boxW / 2, -boxH / 2, boxW, boxH);
          ctx.fillStyle = '#E2E8F0';
          ctx.font = `600 ${Math.max(12, Math.round(boxW * 0.055))}px Inter, "PingFang SC", "Noto Sans CJK SC", sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText(stripEmojis(clip.title).slice(0, 18), 0, 4);
        }
        ctx.restore();

        drawRoundedRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, 10);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();

        if (selectedClipId === clip.id) {
          selectedBox = { cx, cy, bw: boxW, bh: boxH, rotRad };
        }
      });

      // ---------------- Layer 3: FX Motion Graphics / Lower-Thirds ----------------
      ctx.filter = 'none';
      const activeFX = findActiveClips('FX');
      activeFX.forEach((clip) => {
        const relSec = Math.max(0, timeSec - clip.start_sec);
        const tf = evaluateClipTransformAt(clip, relSec);
        const yPct = clamp(Number(clip.y_pct ?? 0.72), 0.08, 0.88);
        const cardW = isVertical ? W * 0.82 : W * 0.48;
        const cardH = isVertical ? 76 : 68;
        const baseX = isVertical ? W * 0.07 : W * 0.05;
        const cx = baseX + cardW / 2 + tf.x * W * 0.5;
        const cy = H * yPct + tf.y * H * 0.3;

        ctx.save();
        ctx.globalAlpha = clamp(tf.opacity, 0, 1);
        ctx.translate(cx, cy);
        ctx.scale(tf.scale, tf.scale);

        drawRoundedRect(ctx, -cardW / 2, -cardH / 2, cardW, cardH, 8);
        ctx.fillStyle = clip.bg_color || 'rgba(17, 20, 26, 0.92)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Left accent bar
        ctx.fillStyle = clip.accent_color || '#E34D1C';
        drawRoundedRect(ctx, -cardW / 2 + 8, -cardH / 2 + 10, 4, cardH - 20, 2);
        ctx.fill();

        const headline = stripEmojis(clip.headline || clip.title || '核心实证结论');
        const subText = stripEmojis(clip.sub_text || '定量证据包同步校准');

        ctx.textAlign = 'left';
        ctx.fillStyle = '#F8FAFC';
        ctx.font = `700 ${isVertical ? 20 : 18}px Inter, "PingFang SC", "Noto Sans CJK SC", sans-serif`;
        ctx.fillText(headline.slice(0, 22), -cardW / 2 + 22, -4);

        ctx.fillStyle = '#94A3B8';
        ctx.font = `500 ${isVertical ? 14 : 13}px Inter, "PingFang SC", "Noto Sans CJK SC", sans-serif`;
        ctx.fillText(subText.slice(0, 30), -cardW / 2 + 22, 19);

        ctx.restore();

        if (selectedClipId === clip.id) {
          selectedBox = {
            cx,
            cy,
            bw: cardW * tf.scale,
            bh: cardH * tf.scale,
            rotRad: 0,
          };
        }
      });

      // ---------------- Layer 4: T1 Smart Subtitles ----------------
      const activeT1 = findActiveClips('T1');
      activeT1.forEach((clip) => {
        const text = stripEmojis(clip.text || clip.title || '');
        if (!text) return;
        const yPct = clamp(Number(clip.y_pct ?? (isVertical ? 0.66 : 0.86)), 0.12, 0.92);
        const fontSize = isVertical ? 28 : 24;

        ctx.save();
        ctx.font = `700 ${fontSize}px Inter, "PingFang SC", "Noto Sans CJK SC", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        const displayText = text.slice(0, isVertical ? 16 : 34);
        const metrics = ctx.measureText(displayText);
        const pillW = Math.min(W * 0.86, metrics.width + 32);
        const pillH = fontSize + 18;
        const cx = isVertical ? W * 0.45 : W * 0.5;
        const cy = H * yPct;

        drawRoundedRect(ctx, cx - pillW / 2, cy - pillH / 2, pillW, pillH, 7);
        ctx.fillStyle = 'rgba(12, 15, 20, 0.78)';
        ctx.fill();

        const hasKw =
          Array.isArray(clip.highlighted_keywords) && clip.highlighted_keywords.length > 0;
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.9)';
        ctx.strokeText(displayText, cx, cy);
        ctx.fillStyle = hasKw ? clip.highlight_color || '#FBBF24' : clip.text_color || '#FFFFFF';
        ctx.fillText(displayText, cx, cy);
        ctx.restore();

        if (selectedClipId === clip.id) {
          selectedBox = { cx, cy, bw: pillW, bh: pillH, rotRad: 0 };
        }
      });

      // ---------------- Layer 5: Safe-Zone Overlay ----------------
      if (showSafeZone) {
        ctx.save();
        if (aspectRatio === '9:16') {
          // Right 14% Douyin action rail + Bottom 20% caption zone
          const rightX = W * 0.86;
          const bottomY = H * 0.8;
          ctx.fillStyle = 'rgba(245, 158, 11, 0.08)';
          ctx.fillRect(rightX, H * 0.16, W * 0.14, H * 0.64);
          ctx.fillStyle = 'rgba(239, 68, 68, 0.08)';
          ctx.fillRect(0, bottomY, W, H * 0.2);

          ctx.setLineDash([5, 5]);
          ctx.strokeStyle = 'rgba(245, 158, 11, 0.65)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(rightX, H * 0.16);
          ctx.lineTo(rightX, bottomY);
          ctx.stroke();

          ctx.strokeStyle = 'rgba(239, 68, 68, 0.65)';
          ctx.beginPath();
          ctx.moveTo(0, bottomY);
          ctx.lineTo(W, bottomY);
          ctx.stroke();

          ctx.strokeStyle = 'rgba(16, 185, 129, 0.65)';
          ctx.beginPath();
          ctx.moveTo(W * 0.04, H * 0.66);
          ctx.lineTo(rightX - 6, H * 0.66);
          ctx.stroke();
        } else {
          // 16:9 SMPTE 90% Action Safe & 80% Title Safe
          ctx.setLineDash([5, 5]);
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
          ctx.lineWidth = 1;
          ctx.strokeRect(W * 0.05, H * 0.05, W * 0.9, H * 0.9);
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
          ctx.strokeRect(W * 0.1, H * 0.1, W * 0.8, H * 0.8);
        }
        ctx.restore();
      }

      // ---------------- Layer 6: Active Clip Selection Bounding Box ----------------
      if (selectedBox) {
        const { cx, cy, bw, bh, rotRad } = selectedBox;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rotRad);
        ctx.strokeStyle = '#3B82F6';
        ctx.lineWidth = 2;
        ctx.strokeRect(-bw / 2, -bh / 2, bw, bh);

        const corners: Array<[number, number]> = [
          [-bw / 2, -bh / 2],
          [bw / 2, -bh / 2],
          [-bw / 2, bh / 2],
          [bw / 2, bh / 2],
        ];
        ctx.fillStyle = '#FFFFFF';
        corners.forEach(([hx, hy]) => {
          ctx.fillRect(hx - 4, hy - 4, 8, 8);
          ctx.strokeRect(hx - 4, hy - 4, 8, 8);
        });
        ctx.restore();
      }

      ctx.restore();
    },
    [aspectRatio, colorGradeSpec, isPlaying, isVertical, selectedClipId, showSafeZone, tracks],
  );

  // Redraw whenever playhead or media cache updates
  useEffect(() => {
    renderCompositeFrame(playheadSec);
  }, [mediaRevision, playheadSec, renderCompositeFrame]);

  // Real 60fps requestAnimationFrame playback loop
  const playheadRef = useRef(playheadSec);
  playheadRef.current = playheadSec;

  useEffect(() => {
    if (!isPlaying) return undefined;
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      const nextSec = playheadRef.current + dt;
      if (nextSec >= durationSec) {
        onPlayheadChange(0);
        onTogglePlay();
        return;
      }
      onPlayheadChange(nextSec);
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [durationSec, isPlaying, onPlayheadChange, onTogglePlay]);

  const handleSkipPrev = () => {
    const prev = [...clipBoundaries]
      .reverse()
      .find((t) => t < playheadSec - 0.12);
    onPlayheadChange(prev ?? 0);
  };

  const handleSkipNext = () => {
    const next = clipBoundaries.find((t) => t > playheadSec + 0.12);
    onPlayheadChange(next ?? durationSec);
  };

  return (
    <div
      className="omnicut-pane"
      style={{
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        background: '#0D0F13',
        padding: '10px 14px',
        maxHeight: 420,
      }}
    >
      {/* Top Monitor Status Bar */}
      <Flex justify="between" align="center" gap="2">
        <Flex align="center" gap="2">
          <Badge color="gray" variant="surface" size="1" className="studio-mono">
            {aspectRatio} · 60fps 关键帧合成监视器
          </Badge>
          {colorGradeSpec ? (
            <Badge color="blue" variant="soft" size="1">
              {stripEmojis(colorGradeSpec.name)}
            </Badge>
          ) : null}
        </Flex>

        <Flex align="center" gap="2">
          {renderedVideoUrl ? (
            <Button
              size="1"
              variant={showMasterPlayer ? 'solid' : 'surface'}
              color="gray"
              type="button"
              onClick={() => setShowMasterPlayer((v) => !v)}
            >
              {showMasterPlayer ? '返回关键帧画布' : '查看已导出 MP4'}
            </Button>
          ) : null}
          {renderedVideoUrl ? (
            <a
              href={safeUrl(renderedVideoUrl)}
              target="_blank"
              rel="noreferrer"
              style={{
                color: '#94A3B8',
                fontSize: 11.5,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 3,
                textDecoration: 'none',
              }}
            >
              下载成片 <ExternalLink size={11} />
            </a>
          ) : null}
        </Flex>
      </Flex>

      {/* Center Canvas / Master Video Viewport */}
      <div
        style={{
          flex: 1,
          minHeight: 240,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '8px 0',
          overflow: 'hidden',
        }}
      >
        {showMasterPlayer && renderedVideoUrl ? (
          <video
            src={safeUrl(renderedVideoUrl)}
            controls
            style={{
              maxHeight: 300,
              maxWidth: '100%',
              borderRadius: 8,
              border: '1px solid rgba(255,255,255,0.12)',
              background: '#050608',
            }}
          />
        ) : (
          <canvas
            id="nle-preview-canvas"
            ref={canvasRef}
            width={canvasWidth}
            height={canvasHeight}
            style={{
              maxHeight: 300,
              maxWidth: '100%',
              width: 'auto',
              height: 'auto',
              aspectRatio:
                aspectRatio === '9:16'
                  ? '9 / 16'
                  : aspectRatio === '1:1'
                    ? '1 / 1'
                    : '16 / 9',
              borderRadius: 8,
              border: '1px solid rgba(255, 255, 255, 0.12)',
              boxShadow: '0 8px 24px rgba(0, 0, 0, 0.45)',
              background: '#090B0E',
            }}
          />
        )}
      </div>

      {/* Transport Controls Bar */}
      <Flex
        justify="between"
        align="center"
        gap="2"
        style={{
          paddingTop: 6,
          borderTop: '1px solid rgba(255, 255, 255, 0.07)',
        }}
      >
        <Flex align="center" gap="1">
          <Button
            size="1"
            variant="ghost"
            color="gray"
            type="button"
            aria-label="上一镜头切点"
            onClick={handleSkipPrev}
          >
            <SkipBack size={14} />
          </Button>
          <Button
            size="1"
            variant="soft"
            color="blue"
            type="button"
            aria-label={isPlaying ? '暂停预览' : '播放预览'}
            onClick={onTogglePlay}
          >
            {isPlaying ? <Pause size={14} /> : <Play size={14} />}
            {isPlaying ? '暂停' : '播放'}
          </Button>
          <Button
            size="1"
            variant="ghost"
            color="gray"
            type="button"
            aria-label="下一镜头切点"
            onClick={handleSkipNext}
          >
            <SkipForward size={14} />
          </Button>
        </Flex>

        <Text size="1" className="studio-mono" style={{ color: '#E2E8F0', fontSize: 12 }}>
          {formatTimecode(playheadSec)} / {formatTimecode(durationSec)}
        </Text>

        <Flex align="center" gap="2">
          <Shield size={12} color="#94A3B8" />
          <Text size="1" color="gray">
            安全区
          </Text>
          <Switch
            size="1"
            checked={showSafeZone}
            onCheckedChange={setShowSafeZone}
            aria-label="显示画面安全区参考线"
          />
        </Flex>
      </Flex>
    </div>
  );
}
