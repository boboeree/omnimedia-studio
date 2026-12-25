import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Pause,
  Play,
  Shield,
} from 'lucide-react';
import { safeUrl, stripEmojis } from '@/lib/runtime';
import { clamp, evaluateClipTransformAt } from './keyframeMath';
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
  onDeselectClip?: () => void;
}

function isImageUrl(url: string): boolean {
  return /^data:image\//i.test(url) || /\.(png|jpe?g|webp|gif|svg)(\?.*)?$/i.test(url);
}

function isVideoUrl(url: string): boolean {
  return /\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(url);
}

/**
 * Formats seconds into OpenCut's exact `HH:MM:SS:FF` SMPTE timecode (`00:00:00:00`).
 */
function formatOpenCutTimecode(sec: number, fps = 30): string {
  const safe = Number.isFinite(sec) && sec > 0 ? sec : 0;
  const totalFrames = Math.floor(safe * fps + 1e-4);
  const frames = totalFrames % fps;
  const totalSeconds = Math.floor(totalFrames / fps);
  const secs = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const mins = totalMinutes % 60;
  const hours = Math.floor(totalMinutes / 60);
  return [
    String(hours).padStart(2, '0'),
    String(mins).padStart(2, '0'),
    String(secs).padStart(2, '0'),
    String(frames).padStart(2, '0'),
  ].join(':');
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

/**
 * OpenCut's exact 4-corner fullscreen outline icon (`[ ]` from `image.png`).
 */
function OpenCutFullscreenIcon({ isFullscreen }: { isFullscreen: boolean }) {
  if (isFullscreen) {
    return (
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d="M6 2.5V6H2.5M10 2.5V6H13.5M6 13.5V10H2.5M10 13.5V10H13.5"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M2.5 6V3.5C2.5 2.94772 2.94772 2.5 3.5 2.5H6M10 2.5H12.5C13.0523 2.5 13.5 2.94772 13.5 3.5V6M13.5 10V12.5C13.5 13.0523 13.0523 13.5 12.5 13.5H10M6 13.5H3.5C2.94772 13.5 2.5 13.0523 2.5 12.5V10"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

type ZoomPreset = 'fit' | '50' | '75' | '100' | '125';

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
  onDeselectClip,
}: NlePreviewCanvasProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const masterVideoRef = useRef<HTMLVideoElement | null>(null);

  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const videoCacheRef = useRef<Map<string, HTMLVideoElement>>(new Map());

  const [mediaRevision, setMediaRevision] = useState<number>(0);
  const [showSafeZone, setShowSafeZone] = useState<boolean>(false);
  const [zoomPreset, setZoomPreset] = useState<ZoomPreset>('fit');
  const [showZoomMenu, setShowZoomMenu] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>({
    width: 620,
    height: 340,
  });

  const isVertical = aspectRatio === '9:16' || aspectRatio === '3:4';
  const canvasWidth = aspectRatio === '9:16' ? 540 : aspectRatio === '1:1' ? 720 : 960;
  const canvasHeight = aspectRatio === '9:16' ? 960 : aspectRatio === '1:1' ? 720 : 540;
  const targetAspect = canvasWidth / canvasHeight;

  // Observe preview viewport size so 16:9 and 9:16 stages fit with exact OpenCut proportions
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return undefined;
    const updateSize = () => {
      setViewportSize({
        width: Math.max(160, el.clientWidth),
        height: Math.max(140, el.clientHeight),
      });
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Track native fullscreen changes
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleToggleFullscreen = useCallback(() => {
    const node = panelRef.current;
    if (!node) return;
    if (!document.fullscreenElement) {
      void node.requestFullscreen?.().catch(() => null);
    } else {
      void document.exitFullscreen?.().catch(() => null);
    }
  }, []);

  // Sync rendered master video element when renderedVideoUrl is present
  useEffect(() => {
    if (!renderedVideoUrl) {
      masterVideoRef.current = null;
      return undefined;
    }
    const resolved = safeUrl(renderedVideoUrl);
    if (!resolved || resolved === '#') return undefined;

    const vid = document.createElement('video');
    vid.crossOrigin = 'anonymous';
    vid.muted = true;
    vid.playsInline = true;
    vid.preload = 'auto';
    vid.onloadeddata = () => setMediaRevision((n) => n + 1);
    vid.onseeked = () => setMediaRevision((n) => n + 1);
    vid.src = resolved;
    masterVideoRef.current = vid;

    return () => {
      vid.pause();
      masterVideoRef.current = null;
    };
  }, [renderedVideoUrl]);

  useEffect(() => {
    const vid = masterVideoRef.current;
    if (!vid || vid.readyState < 1) return;
    if (Math.abs(vid.currentTime - playheadSec) > (isPlaying ? 0.28 : 0.05)) {
      try {
        vid.currentTime = clamp(playheadSec, 0, Math.max(0.1, (vid.duration || durationSec) - 0.04));
      } catch {
        // ignore pre-metadata seek
      }
    }
  }, [durationSec, isPlaying, playheadSec]);

  // Preload visual media elements referenced by V1 & V2 clips (including blob: imports)
  useEffect(() => {
    const visualTracks = tracks.filter((t) => t.id === 'V1' || t.id === 'V2');
    visualTracks.forEach((trk) => {
      trk.clips.forEach((clip) => {
        const candidates = [clip.thumbnail_url, clip.media_url, clip.src].filter(
          (u): u is string => Boolean(u && u !== '#'),
        );
        candidates.forEach((rawUrl) => {
          const resolved = rawUrl.startsWith('blob:') ? rawUrl : safeUrl(rawUrl);
          if (!resolved || resolved === '#') return;

          const treatAsBlobImage =
            rawUrl.startsWith('blob:') && clip.thumbnail_url === rawUrl;
          const treatAsBlobVideo =
            rawUrl.startsWith('blob:') && clip.thumbnail_url !== rawUrl;

          if ((isImageUrl(rawUrl) || treatAsBlobImage) && !imageCacheRef.current.has(resolved)) {
            const img = new Image();
            if (!rawUrl.startsWith('blob:')) img.crossOrigin = 'anonymous';
            img.onload = () => setMediaRevision((n) => n + 1);
            img.src = resolved;
            imageCacheRef.current.set(resolved, img);
          } else if (
            (isVideoUrl(rawUrl) || treatAsBlobVideo) &&
            !videoCacheRef.current.has(resolved)
          ) {
            const vid = document.createElement('video');
            if (!rawUrl.startsWith('blob:')) vid.crossOrigin = 'anonymous';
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

  const stageDimensions = useMemo(() => {
    const availW = Math.max(120, viewportSize.width - 8);
    const availH = Math.max(120, viewportSize.height - 8);
    let fitW = availW;
    let fitH = Math.round(fitW / targetAspect);
    if (fitH > availH) {
      fitH = availH;
      fitW = Math.round(fitH * targetAspect);
    }
    const mult = zoomPreset === 'fit' ? 1 : Number(zoomPreset) / 100;
    return {
      width: Math.max(96, Math.round(fitW * mult)),
      height: Math.max(96, Math.round(fitH * mult)),
    };
  }, [targetAspect, viewportSize.height, viewportSize.width, zoomPreset]);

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

      // Pure #000000 OpenCut stage backdrop matching image.png 1:1
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, W, H);

      const cssFilter = colorGradeSpec?.canvas_css_filter || 'none';

      // If a rendered master MP4 is available and decoded, draw its live synced frame first
      const masterVid = masterVideoRef.current;
      const drewMasterVideo = Boolean(
        masterVid && masterVid.readyState >= 2 && masterVid.videoWidth > 0,
      );
      if (drewMasterVideo && masterVid) {
        ctx.save();
        ctx.filter = cssFilter;
        const scale = Math.min(W / masterVid.videoWidth, H / masterVid.videoHeight);
        const sw = masterVid.videoWidth * scale;
        const sh = masterVid.videoHeight * scale;
        ctx.drawImage(masterVid, (W - sw) / 2, (H - sh) / 2, sw, sh);
        ctx.restore();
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

      let selectedBox: {
        cx: number;
        cy: number;
        bw: number;
        bh: number;
        rotRad: number;
      } | null = null;

      const drawMediaSource = (
        clip: NleRichClip,
        relSec: number,
        destW: number,
        destH: number,
        _isPip: boolean,
      ): boolean => {
        const urls = [clip.media_url, clip.src, clip.thumbnail_url].filter(
          (u): u is string => Boolean(u && u !== '#'),
        );

        for (const raw of urls) {
          const resolved = raw.startsWith('blob:') ? raw : safeUrl(raw);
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
            const scale = Math.min(destW / vid.videoWidth, destH / vid.videoHeight);
            const sw = vid.videoWidth * scale;
            const sh = vid.videoHeight * scale;
            ctx.drawImage(vid, -sw / 2, -sh / 2, sw, sh);
            return true;
          }

          const img = imageCacheRef.current.get(resolved);
          if (img && img.complete && img.naturalWidth > 0) {
            const scale = Math.min(destW / img.naturalWidth, destH / img.naturalHeight);
            const sw = img.naturalWidth * scale;
            const sh = img.naturalHeight * scale;
            ctx.drawImage(img, -sw / 2, -sh / 2, sw, sh);
            return true;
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
            transOffsetY = (1 - tp) * H * 0.22;
            transAlpha = 0.35 + 0.65 * tp;
          } else if (clip.transition_in === 'wipeleft') {
            transOffsetX = (1 - tp) * W * 0.22;
            transAlpha = 0.4 + 0.6 * tp;
          }
        }

        const cx = W * (0.5 + tf.x * 0.5) + transOffsetX;
        const cy = H * (0.5 + tf.y * 0.5) + transOffsetY;
        const rotRad = (tf.rotation * Math.PI) / 180;

        if (!drewMasterVideo) {
          ctx.save();
          ctx.filter = cssFilter;
          ctx.globalAlpha = clamp(tf.opacity * transAlpha, 0, 1);
          ctx.translate(cx, cy);
          ctx.rotate(rotRad);
          ctx.scale(tf.scale, tf.scale);

          const drawn = drawMediaSource(clip, relSec, W, H, false);
          if (!drawn) {
            // High-DPI pure dark cinema preview frame inside the #000000 OpenCut stage
            const cardGrad = ctx.createRadialGradient(
              W * 0.14,
              -H * 0.16,
              W * 0.05,
              0,
              0,
              Math.max(W, H) * 0.78,
            );
            cardGrad.addColorStop(0, '#132033');
            cardGrad.addColorStop(0.55, '#090E17');
            cardGrad.addColorStop(1, '#020305');
            ctx.fillStyle = cardGrad;
            ctx.fillRect(-W / 2, -H / 2, W, H);

            // Subtle cinema framing accent
            ctx.fillStyle = '#0EA5E9';
            drawRoundedRect(ctx, -W * 0.36, -H * 0.11, 4, H * 0.14, 2);
            ctx.fill();

            ctx.fillStyle = 'rgba(148, 163, 184, 0.88)';
            ctx.font = `500 ${Math.round(W * 0.022)}px Inter, "PingFang SC", "Noto Sans CJK SC", sans-serif`;
            ctx.textAlign = 'left';
            ctx.fillText('主视频画面 · 实时合成预览', -W * 0.33, -H * 0.072);

            ctx.fillStyle = '#F8FAFC';
            ctx.font = `700 ${Math.round(W * 0.038)}px Inter, "PingFang SC", "Noto Sans CJK SC", sans-serif`;
            const headline = stripEmojis(clip.title || '主画面片段').slice(0, 20);
            ctx.fillText(headline, -W * 0.33, -H * 0.005);
          }
          ctx.restore();
        }

        if (selectedClipId === clip.id) {
          selectedBox = {
            cx,
            cy,
            bw: W * tf.scale * 0.94,
            bh: H * tf.scale * 0.94,
            rotRad,
          };
        }
      });

      // ---------------- Layer 2: V2 PiP / Overlay Track ----------------
      const activeV2 = findActiveClips('V2');
      activeV2.forEach((clip) => {
        const relSec = Math.max(0, timeSec - clip.start_sec);
        const tf = evaluateClipTransformAt(clip, relSec);
        const cx = W * (0.5 + tf.x * 0.5);
        const cy = H * (0.5 + tf.y * 0.5);
        const boxW = W * clamp(tf.scale, 0.15, 1.5);
        const boxH = boxW * (9 / 16);
        const rotRad = (tf.rotation * Math.PI) / 180;

        if (!drewMasterVideo) {
          ctx.save();
          ctx.filter = cssFilter;
          ctx.globalAlpha = clamp(tf.opacity, 0, 1);
          ctx.translate(cx, cy);
          ctx.rotate(rotRad);

          ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
          ctx.shadowBlur = 18;
          ctx.shadowOffsetY = 6;
          drawRoundedRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, 10);
          ctx.fillStyle = '#0F172A';
          ctx.fill();
          ctx.shadowColor = 'transparent';

          ctx.save();
          drawRoundedRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, 10);
          ctx.clip();
          const drawn = drawMediaSource(clip, relSec, boxW, boxH, true);
          if (!drawn) {
            ctx.fillStyle = '#162235';
            ctx.fillRect(-boxW / 2, -boxH / 2, boxW, boxH);
            ctx.fillStyle = '#F1F5F9';
            ctx.font = `600 ${Math.max(12, Math.round(boxW * 0.056))}px Inter, "PingFang SC", "Noto Sans CJK SC", sans-serif`;
            ctx.textAlign = 'center';
            ctx.fillText(stripEmojis(clip.title).slice(0, 16), 0, 4);
          }
          ctx.restore();

          drawRoundedRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, 10);
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.restore();
        }

        if (selectedClipId === clip.id) {
          selectedBox = { cx, cy, bw: boxW, bh: boxH, rotRad };
        }
      });

      // ---------------- Layer 3: FX Motion Graphics / Titles ----------------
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

        if (!drewMasterVideo) {
          ctx.save();
          ctx.globalAlpha = clamp(tf.opacity, 0, 1);
          ctx.translate(cx, cy);
          ctx.scale(tf.scale, tf.scale);

          drawRoundedRect(ctx, -cardW / 2, -cardH / 2, cardW, cardH, 8);
          ctx.fillStyle = clip.bg_color || 'rgba(15, 23, 42, 0.92)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
          ctx.lineWidth = 1;
          ctx.stroke();

          ctx.fillStyle = clip.accent_color || '#0EA5E9';
          drawRoundedRect(ctx, -cardW / 2 + 8, -cardH / 2 + 10, 4, cardH - 20, 2);
          ctx.fill();

          const headline = stripEmojis(clip.headline || clip.title || '核心实测结论');
          const subText = stripEmojis(clip.sub_text || '真实样本数据核验');

          ctx.textAlign = 'left';
          ctx.fillStyle = '#F8FAFC';
          ctx.font = `700 ${isVertical ? 20 : 18}px Inter, "PingFang SC", "Noto Sans CJK SC", sans-serif`;
          ctx.fillText(headline.slice(0, 22), -cardW / 2 + 22, -4);

          ctx.fillStyle = '#CBD5E1';
          ctx.font = `500 ${isVertical ? 14 : 13}px Inter, "PingFang SC", "Noto Sans CJK SC", sans-serif`;
          ctx.fillText(subText.slice(0, 30), -cardW / 2 + 22, 19);

          ctx.restore();
        }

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
        const yPct = clamp(Number(clip.y_pct ?? (isVertical ? 0.68 : 0.86)), 0.12, 0.92);
        const fontSize = isVertical ? 28 : 24;

        ctx.save();
        ctx.font = `700 ${fontSize}px Inter, "PingFang SC", "Noto Sans CJK SC", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        const displayText = text.slice(0, isVertical ? 16 : 34);
        const metrics = ctx.measureText(displayText);
        const pillW = Math.min(W * 0.88, metrics.width + 32);
        const pillH = fontSize + 18;
        const cx = W * 0.5;
        const cy = H * yPct;

        if (!drewMasterVideo) {
          drawRoundedRect(ctx, cx - pillW / 2, cy - pillH / 2, pillW, pillH, 7);
          ctx.fillStyle = clip.bg_color || 'rgba(12, 15, 20, 0.78)';
          ctx.fill();

          const hasKw =
            Array.isArray(clip.highlighted_keywords) && clip.highlighted_keywords.length > 0;
          ctx.lineWidth = 3.2;
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.92)';
          ctx.strokeText(displayText, cx, cy);
          ctx.fillStyle = hasKw ? clip.highlight_color || '#FFE033' : clip.text_color || '#FFFFFF';
          ctx.fillText(displayText, cx, cy);
        }
        ctx.restore();

        if (selectedClipId === clip.id) {
          selectedBox = { cx, cy, bw: pillW, bh: pillH, rotRad: 0 };
        }
      });

      // ---------------- Layer 5: Optional Douyin / Broadcast Safe-Zone Overlay ----------------
      if (showSafeZone) {
        ctx.save();
        if (aspectRatio === '9:16') {
          const rightX = W * 0.85;
          const bottomY = H * 0.79;
          ctx.fillStyle = 'rgba(14, 165, 233, 0.08)';
          ctx.fillRect(rightX, H * 0.18, W * 0.15, H * 0.61);
          ctx.fillStyle = 'rgba(245, 158, 11, 0.08)';
          ctx.fillRect(0, bottomY, W, H * 0.21);

          ctx.setLineDash([6, 5]);
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(rightX, H * 0.18);
          ctx.lineTo(rightX, bottomY);
          ctx.stroke();

          ctx.strokeStyle = 'rgba(251, 191, 36, 0.75)';
          ctx.beginPath();
          ctx.moveTo(0, bottomY);
          ctx.lineTo(W, bottomY);
          ctx.stroke();

          ctx.setLineDash([]);
          ctx.font = '600 13px Inter, "PingFang SC", sans-serif';
          ctx.fillStyle = 'rgba(251, 191, 36, 0.9)';
          ctx.textAlign = 'left';
          ctx.fillText('抖音底部文案遮挡区', 14, bottomY + 22);
          ctx.fillStyle = 'rgba(56, 189, 248, 0.9)';
          ctx.fillText('右侧互动栏', rightX + 8, H * 0.22);
        } else {
          ctx.setLineDash([6, 5]);
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
          ctx.lineWidth = 1.2;
          ctx.strokeRect(W * 0.05, H * 0.05, W * 0.9, H * 0.9);
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
          ctx.strokeRect(W * 0.1, H * 0.1, W * 0.8, H * 0.8);
        }
        ctx.restore();
      }

      // ---------------- Layer 6: OpenCut Clean White Transform Handles ----------------
      if (selectedBox) {
        const { cx, cy, bw, bh, rotRad } = selectedBox;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rotRad);

        // Crisp white bounding outline with subtle dark drop-shadow for contrast
        ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
        ctx.shadowBlur = 4;
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.8;
        ctx.strokeRect(-bw / 2, -bh / 2, bw, bh);

        // Rotation handle stem + circle above top-center (ported from transform-handles.tsx)
        const rotY = -bh / 2 - 20;
        ctx.beginPath();
        ctx.moveTo(0, -bh / 2);
        ctx.lineTo(0, rotY);
        ctx.stroke();

        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(0, rotY, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = '#0EA5E9';
        ctx.stroke();

        // 4 clean white corner handles
        const corners: Array<[number, number]> = [
          [-bw / 2, -bh / 2],
          [bw / 2, -bh / 2],
          [-bw / 2, bh / 2],
          [bw / 2, bh / 2],
        ];
        corners.forEach(([hx, hy]) => {
          drawRoundedRect(ctx, hx - 5, hy - 5, 10, 10, 2.5);
          ctx.fillStyle = '#FFFFFF';
          ctx.fill();
          ctx.strokeStyle = '#0EA5E9';
          ctx.lineWidth = 1.3;
          ctx.stroke();
        });

        // 3 edge pill handles (left, right, bottom) matching OpenCut transform-handles.tsx
        const edges: Array<[number, number, number, number]> = [
          [-bw / 2 - 2.5, -8, 5, 16],
          [bw / 2 - 2.5, -8, 5, 16],
          [-8, bh / 2 - 2.5, 16, 5],
        ];
        edges.forEach(([ex, ey, ew, eh]) => {
          drawRoundedRect(ctx, ex, ey, ew, eh, 2.5);
          ctx.fillStyle = '#FFFFFF';
          ctx.fill();
        });

        ctx.restore();
      }

      ctx.restore();
    },
    [aspectRatio, colorGradeSpec, isPlaying, isVertical, selectedClipId, showSafeZone, tracks],
  );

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

  const handleStepFrame = (deltaFrames: number) => {
    const next = clamp(
      Math.round((playheadSec + deltaFrames / 30) * 1000) / 1000,
      0,
      durationSec,
    );
    onPlayheadChange(next);
  };

  const zoomLabel = zoomPreset === 'fit' ? '适应' : `${zoomPreset}%`;

  return (
    <div
      ref={panelRef}
      className="oc-panel oc-preview-panel"
      aria-label="画面预览监视器"
      style={{
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        height: '100%',
        borderRadius: isFullscreen ? 0 : 10,
        border: isFullscreen ? 'none' : '1px solid var(--oc-border, #E5E7EB)',
        background: 'var(--oc-panel, #F8FAFC)',
        color: 'var(--oc-fg, #111827)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        userSelect: 'none',
      }}
    >
      {/* Generous Airy Padding Around Pure #000000 Aspect-Ratio Stage */}
      <div
        ref={viewportRef}
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            onDeselectClip?.();
          }
        }}
        style={{
          flex: 1,
          minHeight: 0,
          minWidth: 0,
          padding: '12px 20px 4px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            width: stageDimensions.width,
            height: stageDimensions.height,
            background: '#000000',
            position: 'relative',
            flexShrink: 0,
            boxShadow: '0 1px 3px rgba(15, 23, 42, 0.08)',
            overflow: 'hidden',
          }}
        >
          <canvas
            id="nle-preview-canvas"
            ref={canvasRef}
            width={canvasWidth}
            height={canvasHeight}
            style={{
              width: '100%',
              height: '100%',
              display: 'block',
              background: '#000000',
            }}
          />
        </div>

        {/* Subtle Top-Right Master Video Download Pill when a rendered MP4 exists */}
        {renderedVideoUrl ? (
          <a
            href={safeUrl(renderedVideoUrl)}
            target="_blank"
            rel="noreferrer"
            style={{
              position: 'absolute',
              top: 10,
              right: 14,
              height: 24,
              padding: '0 8px',
              borderRadius: 6,
              background: 'var(--oc-surface, #FFFFFF)',
              border: '1px solid var(--oc-border, #E5E7EB)',
              color: 'var(--oc-secondary-fg, #0284C7)',
              fontSize: 11,
              fontWeight: 500,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              textDecoration: 'none',
              boxShadow: '0 2px 6px rgba(15, 23, 42, 0.06)',
            }}
          >
            下载已导出成片
            <ExternalLink size={11} />
          </a>
        ) : null}
      </div>

      {/* Bottom 38px OpenCut Transport Bar matching image.png & toolbar.tsx 1:1 */}
      <div
        style={{
          height: 38,
          flexShrink: 0,
          padding: '0 16px 4px',
          display: 'grid',
          gridTemplateColumns: '1fr auto 1fr',
          alignItems: 'center',
          gap: 8,
        }}
      >
        {/* Left: 00:00:00:00 (#0EA5E9 sky-blue mono) / 00:00:14:00 (#6B7280 muted mono) */}
        <div
          className="studio-mono"
          style={{
            display: 'flex',
            alignItems: 'center',
            fontSize: 12,
            fontVariantNumeric: 'tabular-nums',
            letterSpacing: '0.01em',
            whiteSpace: 'nowrap',
          }}
        >
          <button
            type="button"
            title="点击回到片头 00:00:00:00"
            onClick={() => onPlayheadChange(0)}
            className="studio-mono"
            style={{
              appearance: 'none',
              border: 'none',
              background: 'transparent',
              padding: 0,
              color: 'var(--oc-primary, #0EA5E9)',
              fontWeight: 600,
              fontSize: 12,
              fontVariantNumeric: 'tabular-nums',
              cursor: 'pointer',
            }}
          >
            {formatOpenCutTimecode(playheadSec)}
          </button>
          <span
            style={{
              padding: '0 7px',
              color: 'var(--oc-muted-light, #9CA3AF)',
              fontWeight: 400,
            }}
          >
            /
          </span>
          <span style={{ color: 'var(--oc-muted, #6B7280)', fontWeight: 500 }}>
            {formatOpenCutTimecode(durationSec)}
          </span>
        </div>

        {/* Dead-Center: Subtle -1帧 + Clean Borderless Play/Pause + Subtle +1帧 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button
            type="button"
            title="后退一帧"
            aria-label="后退一帧"
            onClick={() => handleStepFrame(-1)}
            className="oc-ghost-icon-btn"
            style={{
              appearance: 'none',
              width: 24,
              height: 24,
              borderRadius: 6,
              border: 'none',
              background: 'transparent',
              color: 'var(--oc-muted-light, #9CA3AF)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              padding: 0,
            }}
          >
            <ChevronLeft size={14} strokeWidth={1.75} />
          </button>

          <button
            type="button"
            title={isPlaying ? '暂停预览 (空格键)' : '播放预览 (空格键)'}
            aria-label={isPlaying ? '暂停预览' : '播放预览'}
            onClick={onTogglePlay}
            className="oc-ghost-icon-btn"
            style={{
              appearance: 'none',
              width: 28,
              height: 28,
              borderRadius: 7,
              border: 'none',
              background: 'transparent',
              color: 'var(--oc-fg, #111827)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              padding: 0,
            }}
          >
            {isPlaying ? (
              <Pause size={16} strokeWidth={1.85} />
            ) : (
              <Play size={16} strokeWidth={1.85} />
            )}
          </button>

          <button
            type="button"
            title="前进一帧"
            aria-label="前进一帧"
            onClick={() => handleStepFrame(1)}
            className="oc-ghost-icon-btn"
            style={{
              appearance: 'none',
              width: 24,
              height: 24,
              borderRadius: 6,
              border: 'none',
              background: 'transparent',
              color: 'var(--oc-muted-light, #9CA3AF)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              padding: 0,
            }}
          >
            <ChevronRight size={14} strokeWidth={1.75} />
          </button>
        </div>

        {/* Right: 抖音安全区 subtle toggle + 适应 ▾ soft pill + | + [ ] Fullscreen */}
        <div
          style={{
            justifySelf: 'end',
            display: 'flex',
            alignItems: 'center',
            gap: 7,
          }}
        >
          <button
            type="button"
            aria-pressed={showSafeZone}
            title="切换抖音竖屏 / 横屏字幕安全区参考线"
            onClick={() => setShowSafeZone((v) => !v)}
            style={{
              appearance: 'none',
              height: 24,
              padding: '0 8px',
              borderRadius: 6,
              border: showSafeZone
                ? '1px solid var(--oc-secondary-border, #BAE6FD)'
                : '1px solid transparent',
              background: showSafeZone ? 'var(--oc-secondary, #E0F2FE)' : 'transparent',
              color: showSafeZone
                ? 'var(--oc-secondary-fg, #0284C7)'
                : 'var(--oc-muted, #6B7280)',
              fontSize: 11.5,
              fontWeight: 500,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3.5,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            <Shield size={12} strokeWidth={1.75} />
            抖音安全区
          </button>

          {/* Fit ▾ (适应 ▾) soft #EFEFEF rounded-6px pill */}
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              aria-label="画面缩放比例"
              onClick={() => setShowZoomMenu((v) => !v)}
              style={{
                appearance: 'none',
                height: 25,
                padding: '0 9px',
                borderRadius: 6,
                border: 'none',
                background: 'var(--oc-pill, #EFEFEF)',
                color: 'var(--oc-fg, #111827)',
                fontSize: 12,
                fontWeight: 500,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                cursor: 'pointer',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              <span>{zoomLabel}</span>
              <ChevronDown size={12} strokeWidth={1.8} />
            </button>

            {showZoomMenu ? (
              <div
                style={{
                  position: 'absolute',
                  bottom: 30,
                  right: 0,
                  zIndex: 50,
                  width: 108,
                  background: 'var(--oc-surface, #FFFFFF)',
                  border: '1px solid var(--oc-border, #E5E7EB)',
                  borderRadius: 8,
                  boxShadow: '0 8px 24px rgba(15, 23, 42, 0.12)',
                  padding: 4,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 2,
                }}
              >
                {(
                  [
                    { id: 'fit', label: '适应窗口' },
                    { id: '50', label: '50%' },
                    { id: '75', label: '75%' },
                    { id: '100', label: '100%' },
                    { id: '125', label: '125%' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setZoomPreset(opt.id);
                      setShowZoomMenu(false);
                    }}
                    style={{
                      appearance: 'none',
                      border: 'none',
                      borderRadius: 5,
                      background:
                        zoomPreset === opt.id
                          ? 'var(--oc-secondary, #E0F2FE)'
                          : 'transparent',
                      color:
                        zoomPreset === opt.id
                          ? 'var(--oc-secondary-fg, #0284C7)'
                          : 'var(--oc-fg, #111827)',
                      fontSize: 11.5,
                      fontWeight: zoomPreset === opt.id ? 600 : 400,
                      padding: '5px 8px',
                      textAlign: 'left',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <span>{opt.label}</span>
                    {zoomPreset === opt.id ? <Check size={11} /> : null}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          {/* Vertical Hairline Separator */}
          <span
            aria-hidden="true"
            style={{
              width: 1,
              height: 14,
              background: 'var(--oc-border, #E5E7EB)',
              display: 'inline-block',
            }}
          />

          {/* Four-corners Fullscreen Button */}
          <button
            type="button"
            title={isFullscreen ? '退出全屏' : '全屏预览'}
            aria-label={isFullscreen ? '退出全屏' : '全屏预览'}
            onClick={handleToggleFullscreen}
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
            <OpenCutFullscreenIcon isFullscreen={isFullscreen} />
          </button>
        </div>
      </div>
    </div>
  );
}
