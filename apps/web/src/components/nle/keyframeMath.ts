import { stripEmojis } from '@/lib/runtime';
import type {
  NleAnimatableProperty,
  NleEasingMode,
  NleRichClip,
  NleRichKeyframe,
  NleRichTrack,
  NleTransformState,
} from './nleTypes';

export const DEFAULT_BEZIER_BY_EASING: Record<string, [number, number, number, number]> = {
  linear: [0.0, 0.0, 1.0, 1.0],
  ease_in: [0.42, 0.0, 1.0, 1.0],
  ease_out: [0.0, 0.0, 0.58, 1.0],
  ease_in_out: [0.42, 0.0, 0.58, 1.0],
  cubic_bezier: [0.22, 1.0, 0.36, 1.0],
  spring_overshoot: [0.34, 1.56, 0.64, 1.0],
};

export const CANONICAL_TRACK_DEFS: Array<{
  id: string;
  name: string;
  track_type: string;
}> = [
  { id: 'V1', name: 'V1 主画面', track_type: 'video' },
  { id: 'V2', name: 'V2 画中画/图表', track_type: 'pip' },
  { id: 'FX', name: 'FX 动效铭牌', track_type: 'fx' },
  { id: 'T1', name: 'T1 智能字幕', track_type: 'subtitle' },
  { id: 'A1', name: 'A1 人声配音', track_type: 'voice' },
  { id: 'A2', name: 'A2 声波BGM', track_type: 'bgm' },
];

export function clamp(val: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, val));
}

function bezierCoord(u: number, p1: number, p2: number): number {
  const inv = 1.0 - u;
  return 3.0 * inv * inv * u * p1 + 3.0 * inv * u * u * p2 + u * u * u;
}

function bezierSlope(u: number, p1: number, p2: number): number {
  const inv = 1.0 - u;
  return 3.0 * inv * inv * p1 + 6.0 * inv * u * (p2 - p1) + 3.0 * u * u * (1.0 - p2);
}

/**
 * Newton-Raphson + bisection Cubic-Bezier solver matching `packages/omnicut_nle/keyframes.py` 1:1.
 */
export function solveCubicBezier(
  progress: number,
  x1 = 0.22,
  y1 = 1.0,
  x2 = 0.36,
  y2 = 1.0,
): number {
  const p = clamp(progress, 0.0, 1.0);
  if (p <= 0.0) return 0.0;
  if (p >= 1.0) return 1.0;

  const cx1 = clamp(x1, 0.0, 1.0);
  const cx2 = clamp(x2, 0.0, 1.0);

  if (Math.abs(cx1 - y1) < 1e-6 && Math.abs(cx2 - y2) < 1e-6) {
    return p;
  }

  let u = p;
  for (let i = 0; i < 8; i += 1) {
    const err = bezierCoord(u, cx1, cx2) - p;
    if (Math.abs(err) < 1e-7) {
      return bezierCoord(u, y1, y2);
    }
    const slope = bezierSlope(u, cx1, cx2);
    if (Math.abs(slope) < 1e-6) break;
    u = clamp(u - err / slope, 0.0, 1.0);
  }

  let lo = 0.0;
  let hi = 1.0;
  u = p;
  for (let i = 0; i < 14; i += 1) {
    const xEst = bezierCoord(u, cx1, cx2);
    if (Math.abs(xEst - p) < 1e-7) break;
    if (p > xEst) lo = u;
    else hi = u;
    u = 0.5 * (lo + hi);
  }
  return bezierCoord(u, y1, y2);
}

export function evaluateEasing(
  progress: number,
  easing: NleEasingMode | string = 'ease_in_out',
  bezier?: number[],
): number {
  const p = clamp(progress, 0.0, 1.0);
  if (p <= 0.0) return 0.0;
  if (p >= 1.0) return 1.0;

  const mode = String(easing || 'linear')
    .trim()
    .toLowerCase()
    .replace(/-/g, '_');

  if (mode === 'linear') return p;
  if (mode === 'ease_in') return p * p * p;
  if (mode === 'ease_out') {
    const inv = 1.0 - p;
    return 1.0 - inv * inv * inv;
  }
  if (mode === 'ease_in_out') {
    return p < 0.5 ? 4.0 * p * p * p : 1.0 - Math.pow(-2.0 * p + 2.0, 3) / 2.0;
  }
  if (mode === 'spring' || mode === 'spring_overshoot' || mode === 'bounce') {
    return 1.0 - Math.exp(-6.5 * p) * Math.cos(3.2 * Math.PI * p) * (1.0 - p);
  }
  const pts =
    bezier && bezier.length >= 4
      ? bezier
      : DEFAULT_BEZIER_BY_EASING[mode] || DEFAULT_BEZIER_BY_EASING.cubic_bezier;
  return solveCubicBezier(p, pts[0], pts[1], pts[2], pts[3]);
}

export function getClipKeyframesForProp(
  clip: NleRichClip,
  prop: NleAnimatableProperty | string,
): NleRichKeyframe[] {
  const list = Array.isArray(clip.keyframes) ? clip.keyframes : [];
  return list
    .filter((k) => k && String(k.property) === prop)
    .map((k, idx) => {
      const tVal = Number(k.t ?? k.time_sec ?? 0);
      return {
        ...k,
        id: String(k.id || `kf_${prop}_${idx}`),
        property: prop,
        t: Number.isFinite(tVal) ? Math.max(0, tVal) : 0,
        time_sec: Number.isFinite(tVal) ? Math.max(0, tVal) : 0,
        value: Number(k.value ?? 0),
        easing: String(k.easing || 'ease_in_out'),
      };
    })
    .sort((a, b) => a.t - b.t);
}

export function evaluateClipPropertyAt(
  clip: NleRichClip,
  prop: NleAnimatableProperty,
  relSec: number,
  fallback: number,
): number {
  const kfs = getClipKeyframesForProp(clip, prop);
  if (kfs.length === 0) return fallback;
  if (kfs.length === 1 || relSec <= kfs[0].t) return kfs[0].value;
  const last = kfs[kfs.length - 1];
  if (relSec >= last.t) return last.value;

  for (let i = 0; i < kfs.length - 1; i += 1) {
    const a = kfs[i];
    const b = kfs[i + 1];
    if (relSec >= a.t && relSec <= b.t) {
      const span = Math.max(1e-5, b.t - a.t);
      const rawP = (relSec - a.t) / span;
      const easedP = evaluateEasing(rawP, b.easing || a.easing || 'ease_in_out', b.bezier || a.bezier);
      return a.value + (b.value - a.value) * easedP;
    }
  }
  return last.value;
}

export function getBaseTransform(clip: NleRichClip): NleTransformState {
  const tf = clip.transform || ({} as Partial<NleTransformState>);
  const isV2 = String(clip.track_id || '').toUpperCase() === 'V2';
  return {
    x: Number(tf.x ?? (clip as Record<string, unknown>).x ?? (isV2 ? 0.24 : 0)),
    y: Number(tf.y ?? (clip as Record<string, unknown>).y ?? (isV2 ? -0.22 : 0)),
    scale: Number(tf.scale ?? (clip as Record<string, unknown>).scale ?? (isV2 ? 0.42 : 1.0)),
    rotation: Number(tf.rotation ?? (clip as Record<string, unknown>).rotation ?? 0),
    opacity: Number(tf.opacity ?? (clip as Record<string, unknown>).opacity ?? 1.0),
    border_radius: Number(tf.border_radius ?? (isV2 ? 12 : 0)),
  };
}

export function evaluateClipTransformAt(clip: NleRichClip, relSec: number): NleTransformState {
  const base = getBaseTransform(clip);
  const clampedRel = Math.max(0, relSec);
  return {
    x: evaluateClipPropertyAt(clip, 'x', clampedRel, base.x),
    y: evaluateClipPropertyAt(clip, 'y', clampedRel, base.y),
    scale: clamp(evaluateClipPropertyAt(clip, 'scale', clampedRel, base.scale), 0.05, 4.0),
    rotation: evaluateClipPropertyAt(clip, 'rotation', clampedRel, base.rotation),
    opacity: clamp(evaluateClipPropertyAt(clip, 'opacity', clampedRel, base.opacity), 0.0, 1.0),
    border_radius: base.border_radius,
  };
}

export function buildMotionPresetKeyframes(presetId: string, durationSec: number): NleRichKeyframe[] {
  const dur = Math.max(0.6, durationSec);
  const mk = (
    prop: NleAnimatableProperty,
    t: number,
    value: number,
    easing: NleEasingMode,
    idx: number,
  ): NleRichKeyframe => ({
    id: `kf_${presetId}_${prop}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
    property: prop,
    t: Math.round(t * 1000) / 1000,
    time_sec: Math.round(t * 1000) / 1000,
    value,
    easing,
    bezier: [...(DEFAULT_BEZIER_BY_EASING[easing] || DEFAULT_BEZIER_BY_EASING.ease_in_out)],
  });

  switch (presetId) {
    case 'spring_pop_in':
      return [
        mk('scale', 0, 0.72, 'spring_overshoot', 0),
        mk('scale', Math.min(0.45, dur * 0.35), 1.0, 'spring_overshoot', 1),
        mk('opacity', 0, 0.15, 'ease_out', 2),
        mk('opacity', Math.min(0.28, dur * 0.25), 1.0, 'ease_out', 3),
      ];
    case 'dramatic_zoom_punch':
      return [
        mk('scale', 0, 1.0, 'cubic_bezier', 0),
        mk('scale', Math.min(0.36, dur * 0.25), 1.16, 'cubic_bezier', 1),
        mk('scale', dur, 1.04, 'ease_out', 2),
      ];
    case 'slide_lower_third':
      return [
        mk('x', 0, -0.35, 'cubic_bezier', 0),
        mk('x', Math.min(0.38, dur * 0.3), 0.0, 'cubic_bezier', 1),
        mk('x', Math.max(0.5, dur - 0.35), 0.0, 'ease_in', 2),
        mk('x', dur, -0.25, 'ease_in', 3),
      ];
    case 'floating_pip':
      return [
        mk('scale', 0, 0.34, 'spring_overshoot', 0),
        mk('scale', Math.min(0.4, dur * 0.3), 0.42, 'spring_overshoot', 1),
        mk('y', 0, -0.2, 'ease_in_out', 2),
        mk('y', dur * 0.5, -0.24, 'ease_in_out', 3),
        mk('y', dur, -0.2, 'ease_in_out', 4),
      ];
    case 'ken_burns_push':
    default:
      return [
        mk('scale', 0, 1.0, 'ease_in_out', 0),
        mk('scale', dur, 1.12, 'ease_in_out', 1),
        mk('y', 0, 0.0, 'ease_in_out', 2),
        mk('y', dur, -0.02, 'ease_in_out', 3),
      ];
  }
}

export function formatTimecode(sec: number): string {
  const safe = Number.isFinite(sec) && sec > 0 ? sec : 0;
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const cs = Math.floor(Math.round((safe - Math.floor(safe)) * 100)) % 100;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function formatRulerTick(sec: number): string {
  const safe = Math.max(0, Math.round(sec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function syntheticWaveform(seed: string, count = 48): number[] {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const out: number[] = [];
  for (let i = 0; i < count; i += 1) {
    hash ^= i + 17;
    hash = Math.imul(hash, 16777619);
    const rand = ((hash >>> 0) % 1000) / 1000;
    const phase = i / Math.max(1, count - 1);
    const burst = Math.pow(Math.abs(Math.sin(phase * Math.PI * 7.5 + rand * 2)), 0.65);
    const dip = i % 10 === 0 ? 0.25 : 1.0;
    out.push(clamp((0.18 + 0.72 * burst * (0.55 + 0.45 * rand)) * dip, 0.1, 0.96));
  }
  return out;
}

export function normalizeTracksFromTimeline(rawTimeline: unknown): NleRichTrack[] {
  const tl =
    rawTimeline && typeof rawTimeline === 'object'
      ? (rawTimeline as Record<string, unknown>)
      : {};
  const rawTracks = tl.tracks;
  const trackMap =
    tl.track_map && typeof tl.track_map === 'object'
      ? (tl.track_map as Record<string, unknown[]>)
      : {};

  const clipsByTrack: Record<string, NleRichClip[]> = {};
  CANONICAL_TRACK_DEFS.forEach((d) => {
    clipsByTrack[d.id] = [];
  });

  const ingestClip = (rawClip: unknown, fallbackTrackId: string, idx: number): NleRichClip => {
    const c =
      rawClip && typeof rawClip === 'object' ? (rawClip as Record<string, unknown>) : {};
    const tid = String(c.track_id || fallbackTrackId || 'V1').toUpperCase();
    const startSec = Math.max(0, Number(c.start_sec ?? c.start ?? 0) || 0);
    const durationSec = Math.max(0.15, Number(c.duration_sec ?? c.duration ?? 3) || 3);

    const rawKfs = Array.isArray(c.keyframes) ? c.keyframes : [];
    const normKfs: NleRichKeyframe[] = rawKfs
      .filter((k): k is Record<string, unknown> => Boolean(k && typeof k === 'object'))
      .map((k, kIdx) => {
        const tVal = Math.max(0, Number(k.t ?? k.time_sec ?? 0) || 0);
        return {
          id: String(k.id || `kf_${kIdx}`),
          property: String(k.property || 'scale'),
          t: tVal,
          time_sec: tVal,
          value: Number(k.value ?? 1),
          easing: String(k.easing || 'ease_in_out'),
          bezier: Array.isArray(k.bezier) ? (k.bezier as number[]) : undefined,
        };
      });

    const isAudio = tid === 'A1' || tid === 'A2';
    const rawPeaks = Array.isArray(c.waveform_peaks)
      ? (c.waveform_peaks as number[]).map((v) => Number(v) || 0.15)
      : isAudio
        ? syntheticWaveform(`${tid}_${c.id || idx}`, durationSec >= 10 ? 64 : 36)
        : undefined;

    const mediaUrl = String(c.media_url || c.src || c.source_url || c.storage_url || '');
    const thumbUrl = String(c.thumbnail_url || (mediaUrl.match(/\.(png|jpg|jpeg|webp)$/i) ? mediaUrl : ''));

    return {
      ...(c as unknown as NleRichClip),
      id: String(c.id || `clip_${tid.toLowerCase()}_${idx}`),
      track_id: tid,
      clip_type: String(c.clip_type || ''),
      title: stripEmojis(c.title || c.text || c.headline || `${tid} 片段 ${idx + 1}`),
      start_sec: Math.round(startSec * 1000) / 1000,
      duration_sec: Math.round(durationSec * 1000) / 1000,
      end_sec: Math.round((startSec + durationSec) * 1000) / 1000,
      in_sec: Number(c.in_sec ?? 0) || 0,
      out_sec: Number(c.out_sec ?? durationSec) || durationSec,
      speed: Number(c.speed ?? 1) || 1,
      src: mediaUrl,
      media_url: mediaUrl,
      thumbnail_url: thumbUrl,
      transition_in: String(c.transition_in || c.transition || 'none'),
      transition_sec: Number(c.transition_sec ?? 0) || 0,
      keyframes: normKfs,
      has_keyframes: normKfs.length > 0,
      waveform_peaks: rawPeaks,
    };
  };

  if (Array.isArray(rawTracks)) {
    rawTracks.forEach((trk) => {
      if (!trk || typeof trk !== 'object') return;
      const tObj = trk as Record<string, unknown>;
      let tid = String(tObj.id || '').toUpperCase();
      if (!clipsByTrack[tid]) {
        const tType = String(tObj.track_type || tObj.type || '').toLowerCase();
        if (tType.includes('pip')) tid = 'V2';
        else if (tType.includes('fx')) tid = 'FX';
        else if (tType.includes('sub') || tType.includes('text')) tid = 'T1';
        else if (tType.includes('voice')) tid = 'A1';
        else if (tType.includes('bgm') || tType.includes('audio')) tid = 'A2';
        else tid = 'V1';
      }
      const rawClips = Array.isArray(tObj.clips) ? tObj.clips : [];
      rawClips.forEach((rc, idx) => {
        clipsByTrack[tid].push(ingestClip(rc, tid, idx));
      });
    });
  } else {
    CANONICAL_TRACK_DEFS.forEach((def) => {
      const list = Array.isArray(trackMap[def.id]) ? trackMap[def.id] : [];
      list.forEach((rc, idx) => {
        clipsByTrack[def.id].push(ingestClip(rc, def.id, idx));
      });
    });
  }

  return CANONICAL_TRACK_DEFS.map((def) => ({
    id: def.id,
    name: def.name,
    track_type: def.track_type,
    clips: clipsByTrack[def.id].sort((a, b) => a.start_sec - b.start_sec),
  }));
}

export function computeTimelineDuration(tracks: NleRichTrack[], minSec = 15): number {
  let maxEnd = 0;
  tracks.forEach((t) => {
    t.clips.forEach((c) => {
      const end = c.start_sec + c.duration_sec;
      if (end > maxEnd) maxEnd = end;
    });
  });
  return Math.max(minSec, Math.round(maxEnd * 100) / 100);
}
