/**
 * View: 🎞️ 剪映/AE级时间轴剪辑台 (OmniCut 5-Track Non-Linear Video Editor & AE Keyframe Studio)
 *
 * Built atop battle-tested open-source media foundations:
 *   FFmpeg 6.1 · MoviePy (13k★) · pyJianYingDraft (5.3k★) · PySceneDetect (4k★) · OpenTimelineIO (ASWF)
 *
 * 4-Pane Broadcast Workstation:
 *   1) Top Toolbar + AI Timeline Copilot + Multi-NLE Interchange (.zip JianYing, .otio, .fcpxml, .mlt, .llc, .json)
 *   2) Upper-Left: Media Bin / AE Motion Graphics (Lower-Thirds & Stickers) / 6 Transitions / 5 Cinema Color LUTs
 *   3) Upper-Center: 60fps HTML5 <canvas id="nle-preview-canvas"> Multi-Track & Cubic-Bezier/Spring Keyframe Compositor
 *   4) Upper-Right: AE Transform Inspector + ◆ Keyframe Diamond Manager + SVG Easing Curve Visualizer
 *   5) Bottom Full-Width: 5-Track Interactive Magnetic Timeline (V1, V2, FX, T1, A1/A2 Audio Waveforms + Split/Trim/Scrub)
 */

import { api } from '../api.js';
import { getState, asList } from '../store.js';
import {
  esc,
  safeUrl,
  toast,
  renderEmpty,
  normalizeArray,
  normalizeObj,
  watchTask,
  getRuntime,
  renderWorkflowFooter,
  bindWorkflowFooter,
} from '../ui.js';

const TRACK_LANES = [
  { id: 'V1', label: 'V1 主视频轨', icon: '🎬' },
  { id: 'V2', label: 'V2 画中画/图表', icon: '🖼️' },
  { id: 'FX', label: 'FX AE动效铭牌', icon: '✨' },
  { id: 'T1', label: 'T1 智能字幕轨', icon: '💬' },
  { id: 'AUDIO', label: 'A1/A2 配音与声波', icon: '🎵' },
];

const COLOR_LUTS = [
  { id: 'clean_broadcast', label: '广播级原色', cssFilter: 'none' },
  { id: 'cinema_teal_orange', label: '电影青橙调 (Teal & Orange)', cssFilter: 'contrast(1.1) saturate(1.18) hue-rotate(-6deg)' },
  { id: 'docu_crisp', label: '硬核纪录片高反差', cssFilter: 'contrast(1.18) saturate(0.9) brightness(0.98)' },
  { id: 'warm_magazine', label: '暖调人文杂志', cssFilter: 'sepia(0.16) saturate(1.1) brightness(1.03)' },
  { id: 'cyber_cool', label: '科技冷调 (Cyber Cool)', cssFilter: 'contrast(1.08) saturate(1.12) hue-rotate(8deg)' },
];

const TRANSITIONS = [
  { id: 'none', label: '无转场 (硬切)' },
  { id: 'fade', label: '叠化溶解 (Cross Fade)' },
  { id: 'wipeleft', label: '向左划像 (Wipe Left)' },
  { id: 'slideup', label: '上滑推进 (Slide Up)' },
  { id: 'circleopen', label: '圆形遮罩展开 (Circle Open)' },
  { id: 'dissolve', label: '柔和渐变 (Dissolve)' },
];

const FX_PRESETS = [
  { kind: 'lower_third', title: '广播级新闻标题条', subtitle: '一手实测数据与核心拆解', duration: 4.5 },
  { kind: 'chapter_bar', title: 'CHAPTER 01 · 核心结论先行', subtitle: '分段章节进度导航', duration: 5.0 },
  { kind: 'data_callout', title: '成本直降 86% · 效率提升 4.2x', subtitle: '量化对比数据角标', duration: 4.0 },
  { kind: 'danmaku_cta', title: '公屏扣【干货】防失联', subtitle: '弹幕高互动引导框', duration: 3.6 },
  { kind: 'bilibili_sanlian', title: '点赞 · 投币 · 收藏 一键三连', subtitle: 'B站高转化片尾贴纸', duration: 4.5 },
];

const EASING_CURVES = [
  { id: 'linear', label: 'Linear 线性', svgPath: 'M 14 82 L 166 14' },
  { id: 'ease_out', label: 'Ease-Out 减速', svgPath: 'M 14 82 C 52 24, 108 14, 166 14' },
  { id: 'ease_in_out', label: 'Bezier 缓入缓出', svgPath: 'M 14 82 C 74 82, 106 14, 166 14' },
  { id: 'spring_overshoot', label: 'Spring 弹簧回弹', svgPath: 'M 14 82 C 55 4, 112 6, 136 18 C 150 24, 158 14, 166 14' },
];

const INTERCHANGE_FORMATS = [
  { id: 'jianying', label: '剪映专业版 (pyJianYingDraft 带关键帧 .zip)' },
  { id: 'otio', label: 'Premiere / AE / 达芬奇 (OpenTimelineIO .otio)' },
  { id: 'fcpxml', label: 'Final Cut / 达芬奇 / Premiere (.fcpxml v1.9)' },
  { id: 'kdenlive_mlt', label: 'Kdenlive / Shotcut 开源桌面剪辑 (.mlt)' },
  { id: 'losslesscut', label: 'LosslessCut 30k★ 无损粗剪 (.llc)' },
  { id: 'opencut', label: 'OpenCut Web NLE 时间轴 (.json)' },
];

let root = null;
let appCtx = null;
let projectsList = [];
let activeProject = null;
let timeline = null; // normalized { canvas, duration_sec, color_grade_preset, tracksMap: { V1, V2, FX, T1, A1, A2 }, rawShape }
let binAssets = [];
let activeBinTab = 'media';
let selectedClipRef = null; // { trackId, clipId }
let activeEasing = 'ease_in_out';

// Playback & Timeline state
let playheadSec = 0;
let isPlaying = false;
let rafId = null;
let lastFrameTs = 0;
let pxPerSec = 44;
let snapEnabled = true;
let showSafeZone = true;

// Undo / Redo 20-step history stack
let undoStack = [];
let redoStack = [];

// Pooled media elements for 60fps canvas rendering
const mediaPool = new Map();
let stopRenderWatch = null;
let keyListenerBound = false;

function toMediaUrl(pathOrUrl) {
  const s = String(pathOrUrl || '').trim();
  if (!s) return '';
  if (s.startsWith('/media/') || s.startsWith('/storage/') || s.startsWith('http://') || s.startsWith('https://')) {
    return s;
  }
  const idx = s.indexOf('/storage/');
  if (idx !== -1) return `/media/${s.slice(idx + '/storage/'.length)}`;
  if (s.startsWith('storage/')) return `/media/${s.slice('storage/'.length)}`;
  return s.startsWith('/') ? s : `/${s}`;
}

function fmtTimecode(sec) {
  const s = Math.max(0, Number(sec || 0));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(Math.floor(s % 60)).padStart(2, '0');
  const cs = String(Math.floor((s % 1) * 100)).padStart(2, '0');
  return `${mm}:${ss}.${cs}`;
}

function uid(prefix = 'clip') {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

/* ---------------- Pure-Math Cubic-Bezier & Spring AE Keyframe Evaluator ---------------- */
function applyEasing(u, mode = 'ease_in_out') {
  const t = Math.max(0, Math.min(1, u));
  if (mode === 'linear') return t;
  if (mode === 'ease_in') return t * t * t;
  if (mode === 'ease_out') return 1 - Math.pow(1 - t, 3);
  if (mode === 'spring_overshoot') {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  }
  // ease_in_out / cubic_bezier smoothstep
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function evalKeyframes(clip, prop, tRel, fallbackVal) {
  const kfs = clip?.keyframes;
  let list = [];
  if (Array.isArray(kfs)) {
    list = kfs.filter((k) => k.property === prop || k.prop === prop || k[prop] !== undefined);
  } else if (kfs && typeof kfs === 'object' && Array.isArray(kfs[prop])) {
    list = kfs[prop];
  }
  if (!list.length) return fallbackVal;

  const pts = list
    .map((k) => ({
      t: Number(k.time_offset_sec ?? k.t_rel ?? k.time ?? k.t ?? 0),
      v: Number(k.value ?? k[prop] ?? fallbackVal),
      easing: k.easing || k.curve || 'ease_in_out',
    }))
    .sort((a, b) => a.t - b.t);

  if (tRel <= pts[0].t) return pts[0].v;
  if (tRel >= pts[pts.length - 1].t) return pts[pts.length - 1].v;

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (tRel >= a.t && tRel <= b.t) {
      const span = Math.max(0.0001, b.t - a.t);
      const eased = applyEasing((tRel - a.t) / span, b.easing || a.easing);
      return a.v + (b.v - a.v) * eased;
    }
  }
  return fallbackVal;
}

/* ---------------- Bidirectional Timeline Normalizer ---------------- */
function buildStarterTimeline(aspect = '16:9', title = 'OmniCut 五轨示范工程') {
  const isVert = aspect === '9:16';
  const canvas = isVert
    ? { width: 720, height: 1280, aspect_ratio: '9:16', fps: 30, bg_color: '#10131a' }
    : aspect === '3:4'
    ? { width: 720, height: 960, aspect_ratio: '3:4', fps: 30, bg_color: '#10131a' }
    : { width: 1280, height: 720, aspect_ratio: '16:9', fps: 30, bg_color: '#10131a' };

  return {
    title,
    canvas,
    duration_sec: 16,
    color_grade_preset: 'cinema_teal_orange',
    rawShape: 'dict',
    tracksMap: {
      V1: [
        {
          id: 'v1_hook',
          title: '0-4s 黄金开场主画面',
          start_sec: 0,
          duration_sec: 5.5,
          in_sec: 0,
          speed: 1.0,
          transition_in: 'fade',
          transition_sec: 0.4,
          bg_tint: '#1d3557',
          transform: { x: 0, y: 0, scale: 1.0, rotation: 0, opacity: 1.0 },
          keyframes: [
            { property: 'scale', t_rel: 0, value: 1.0, easing: 'ease_in_out' },
            { property: 'scale', t_rel: 5.2, value: 1.12, easing: 'ease_in_out' },
          ],
        },
        {
          id: 'v1_core',
          title: '核心实测对比镜头',
          start_sec: 5.5,
          duration_sec: 5.5,
          in_sec: 0,
          speed: 1.0,
          transition_in: 'wipeleft',
          transition_sec: 0.5,
          bg_tint: '#233d4d',
          transform: { x: 0, y: 0, scale: 1.04, rotation: 0, opacity: 1.0 },
          keyframes: [
            { property: 'scale', t_rel: 0, value: 1.08, easing: 'ease_out' },
            { property: 'scale', t_rel: 5.0, value: 1.0, easing: 'ease_out' },
          ],
        },
        {
          id: 'v1_outro',
          title: '总结与行动号召镜头',
          start_sec: 11.0,
          duration_sec: 5.0,
          in_sec: 0,
          speed: 1.0,
          transition_in: 'slideup',
          transition_sec: 0.4,
          bg_tint: '#1f2937',
          transform: { x: 0, y: 0, scale: 1.0, rotation: 0, opacity: 1.0 },
          keyframes: [],
        },
      ],
      V2: [
        {
          id: 'v2_pip_chart',
          title: '数据对比画中画卡片',
          start_sec: 4.8,
          duration_sec: 6.0,
          transform: { x: 0.24, y: -0.18, scale: 0.36, rotation: 0, opacity: 0.96 },
          keyframes: [
            { property: 'scale', t_rel: 0, value: 0.2, easing: 'spring_overshoot' },
            { property: 'scale', t_rel: 0.55, value: 0.36, easing: 'spring_overshoot' },
          ],
        },
      ],
      FX: [
        {
          id: 'fx_lt_1',
          kind: 'lower_third',
          title: '声浪工坊 OmniCut 5-Track NLE',
          subtitle: 'AE 贝塞尔关键帧 · 实时多轨合成',
          start_sec: 0.4,
          duration_sec: 4.4,
          transform: { x: -0.22, y: 0.22, scale: 1.0, rotation: 0, opacity: 1.0 },
          keyframes: [
            { property: 'opacity', t_rel: 0, value: 0, easing: 'ease_out' },
            { property: 'opacity', t_rel: 0.35, value: 1, easing: 'ease_out' },
          ],
        },
      ],
      T1: [
        {
          id: 'sub_1',
          text: '3秒看懂多轨关键帧非线性剪辑',
          start_sec: 0.2,
          duration_sec: 5.0,
          y_pct: 0.72,
          font_size: 34,
          highlight_color: '#ffb800',
          keyframes: [],
        },
        {
          id: 'sub_2',
          text: '剪映草稿与达芬奇 100% 双向互通',
          start_sec: 5.6,
          duration_sec: 5.2,
          y_pct: 0.72,
          font_size: 34,
          highlight_color: '#ffb800',
          keyframes: [],
        },
        {
          id: 'sub_3',
          text: '一键 FFmpeg 硬件级合成高清成片',
          start_sec: 11.1,
          duration_sec: 4.6,
          y_pct: 0.72,
          font_size: 34,
          highlight_color: '#ffb800',
          keyframes: [],
        },
      ],
      A1: [
        {
          id: 'a1_vo',
          title: '主配音轨 (阿泽 YunxiNeural)',
          start_sec: 0.1,
          duration_sec: 15.2,
          gain: 1.0,
          waveform_peaks: [0.25, 0.72, 0.88, 0.54, 0.91, 0.63, 0.4, 0.85, 0.94, 0.68, 0.32, 0.79, 0.86, 0.61, 0.88, 0.45],
        },
      ],
      A2: [
        {
          id: 'a2_bgm',
          title: 'Tech Pulse 自动闪避 BGM (0.18)',
          start_sec: 0,
          duration_sec: 16.0,
          gain: 0.18,
          waveform_peaks: [0.3, 0.38, 0.35, 0.42, 0.36, 0.4, 0.34, 0.39, 0.37, 0.41, 0.35, 0.38, 0.33, 0.4, 0.32, 0.22],
        },
      ],
    },
  };
}

function normalizeTimeline(projOrTl) {
  const rawTl = normalizeObj(projOrTl?.timeline || projOrTl?.timeline_json || projOrTl);
  if (!Object.keys(rawTl).length && !projOrTl?.tracks) {
    return buildStarterTimeline(projOrTl?.aspect_ratio || '16:9', projOrTl?.title || 'OmniCut 工程');
  }

  const aspect = rawTl.canvas?.aspect_ratio || projOrTl?.aspect_ratio || '16:9';
  const defaultCanvas =
    aspect === '9:16'
      ? { width: 720, height: 1280, aspect_ratio: '9:16', fps: 30, bg_color: '#10131a' }
      : aspect === '3:4'
      ? { width: 720, height: 960, aspect_ratio: '3:4', fps: 30, bg_color: '#10131a' }
      : { width: 1280, height: 720, aspect_ratio: '16:9', fps: 30, bg_color: '#10131a' };
  const canvas = { ...defaultCanvas, ...normalizeObj(rawTl.canvas) };

  const tracksMap = { V1: [], V2: [], FX: [], T1: [], A1: [], A2: [] };
  const rawTracks = rawTl.tracks ?? projOrTl?.tracks;
  let rawShape = 'dict';

  const mapKey = (k) => {
    const u = String(k || '').toUpperCase();
    if (u === 'V1' || u.includes('MAIN')) return 'V1';
    if (u === 'V2' || u.includes('PIP') || u.includes('OVERLAY')) return 'V2';
    if (u === 'FX' || u.includes('MOTION') || u.includes('GRAPHIC')) return 'FX';
    if (u === 'T1' || u.includes('SUB') || u.includes('TEXT') || u.includes('CAPTION')) return 'T1';
    if (u === 'A2' || u.includes('BGM') || u.includes('SFX')) return 'A2';
    if (u === 'A1' || u.includes('VOICE') || u.includes('AUDIO')) return 'A1';
    return 'V1';
  };

  if (Array.isArray(rawTracks)) {
    rawShape = 'list';
    rawTracks.forEach((tr) => {
      const tid = mapKey(tr.id || tr.track_id || tr.type || tr.role);
      const clips = normalizeArray(tr.clips || tr.segments || tr.items);
      tracksMap[tid].push(...clips);
    });
  } else if (rawTracks && typeof rawTracks === 'object') {
    Object.entries(rawTracks).forEach(([k, val]) => {
      const tid = mapKey(k);
      const clips = Array.isArray(val) ? val : normalizeArray(val?.clips || val?.segments);
      tracksMap[tid].push(...clips);
    });
  }

  let maxEnd = Number(rawTl.duration_sec || projOrTl?.duration_sec || 12);
  Object.entries(tracksMap).forEach(([tid, arr]) => {
    arr.forEach((c, idx) => {
      if (!c.id) c.id = `${tid.toLowerCase()}_${idx + 1}`;
      c.start_sec = Number(c.start_sec ?? c.start ?? 0);
      c.duration_sec = Math.max(0.4, Number(c.duration_sec ?? c.duration ?? 4));
      c.transform = {
        x: 0,
        y: 0,
        scale: tid === 'V2' ? 0.36 : 1.0,
        rotation: 0,
        opacity: 1.0,
        ...normalizeObj(c.transform),
      };
      if (!c.keyframes) c.keyframes = [];
      maxEnd = Math.max(maxEnd, c.start_sec + c.duration_sec);
    });
  });

  return {
    title: rawTl.title || projOrTl?.title || 'OmniCut 五轨工程',
    canvas,
    duration_sec: Math.max(6, Number(maxEnd.toFixed(2))),
    color_grade_preset: rawTl.color_grade_preset || 'clean_broadcast',
    rawShape,
    tracksMap,
  };
}

function serializeTimeline(tl) {
  const tracksOut =
    tl.rawShape === 'list'
      ? [
          { id: 'V1', type: 'main_video', clips: tl.tracksMap.V1 },
          { id: 'V2', type: 'pip_overlay', clips: tl.tracksMap.V2 },
          { id: 'FX', type: 'motion_graphics', clips: tl.tracksMap.FX },
          { id: 'T1', type: 'subtitles', clips: tl.tracksMap.T1 },
          { id: 'A1', type: 'voiceover', clips: tl.tracksMap.A1 },
          { id: 'A2', type: 'bgm_sfx', clips: tl.tracksMap.A2 },
        ]
      : {
          V1: tl.tracksMap.V1,
          V2: tl.tracksMap.V2,
          FX: tl.tracksMap.FX,
          T1: tl.tracksMap.T1,
          A1: tl.tracksMap.A1,
          A2: tl.tracksMap.A2,
        };

  return {
    title: tl.title,
    canvas: tl.canvas,
    duration_sec: recomputeDuration(tl),
    color_grade_preset: tl.color_grade_preset,
    tracks: tracksOut,
  };
}

function recomputeDuration(tl) {
  let maxEnd = 5;
  Object.values(tl.tracksMap).forEach((arr) => {
    arr.forEach((c) => {
      maxEnd = Math.max(maxEnd, Number(c.start_sec || 0) + Number(c.duration_sec || 0));
    });
  });
  tl.duration_sec = Number(maxEnd.toFixed(2));
  return tl.duration_sec;
}

function pushUndoSnapshot() {
  if (!timeline) return;
  undoStack.push(JSON.stringify(timeline));
  if (undoStack.length > 20) undoStack.shift();
  redoStack = [];
  syncUndoRedoButtons();
}

function syncUndoRedoButtons() {
  const uBtn = root?.querySelector('#nle-btn-undo');
  const rBtn = root?.querySelector('#nle-btn-redo');
  if (uBtn) uBtn.disabled = undoStack.length === 0;
  if (rBtn) rBtn.disabled = redoStack.length === 0;
}

/* ---------------- Mount & Lifecycle ---------------- */
export async function mount(container, ctx, payload = null) {
  root = container;
  appCtx = ctx;
  timeline = buildStarterTimeline('16:9');
  selectedClipRef = { trackId: 'V1', clipId: timeline.tracksMap.V1[0]?.id };

  root.innerHTML = `
    <div class="view-header" style="margin-bottom:12px;padding-bottom:10px;">
      <div class="view-header-copy">
        <div class="view-kicker">OMNICUT DESKTOP-GRADE NLE · MLT (KDENLIVE/SHOTCUT C++ CORE) + AE KEYFRAME COMPOSITOR</div>
        <h1>剪映 / AE 级多轨时间轴剪辑台</h1>
        <p class="view-lead">底层直连 <strong>Kdenlive / Shotcut 同源 C++ ` + '`MLT (melt + frei0r)`' + ` 剪辑内核</strong>、<code>FFmpeg 6.1</code>、<code>MoviePy</code>、<code>pyJianYingDraft</code>、<code>PySceneDetect</code> 与 <code>OpenTimelineIO</code>，可自由切换渲染引擎并与剪映/达芬奇/Premiere/Kdenlive工程双向互通。</p>
      </div>
      <div id="nle-cap-badges" class="row-wrap" style="gap:5px;">
        <span class="badge badge-ok badge-mono">MLT / melt C++ 内核</span>
        <span class="badge badge-mono">frei0r 滤镜库</span>
        <span class="badge badge-accent badge-mono">pyJianYingDraft 5.3k★</span>
        <span class="badge badge-mono">PySceneDetect 4k★</span>
        <span class="badge badge-info badge-mono">OpenTimelineIO ASWF</span>
        <span class="badge badge-mono">OpenCut Schema</span>
      </div>
    </div>

    <div class="nle-shell">
      <!-- 1. Top Broadcast Toolbar -->
      <div class="nle-toolbar">
        <div class="row-wrap" style="gap:7px;">
          <select id="nle-project-select" class="select select-sm" style="width:205px;">
            <option value="">加载时间轴工程...</option>
          </select>
          <button id="nle-btn-new" class="btn btn-xs btn-secondary" type="button">+ 新建工程</button>
          <select id="nle-aspect-select" class="select select-sm" style="width:136px;">
            <option value="16:9">16:9 B站宽屏</option>
            <option value="9:16">9:16 抖音竖屏</option>
            <option value="3:4">3:4 视频号/小红书</option>
          </select>
          <button id="nle-btn-undo" class="btn btn-xs btn-secondary" type="button" disabled title="撤销 (Ctrl+Z)">↶ 撤销</button>
          <button id="nle-btn-redo" class="btn btn-xs btn-secondary" type="button" disabled title="重做 (Ctrl+Shift+Z)">↷ 重做</button>
          <button id="nle-btn-save" class="btn btn-xs btn-secondary" type="button">💾 保存</button>
        </div>

        <div class="row-wrap" style="gap:7px;">
          <select id="nle-interchange-select" class="select select-sm" style="width:190px;" title="选择专业桌面剪辑软件互通工程格式">
            ${INTERCHANGE_FORMATS.map((f) => `<option value="${f.id}">${esc(f.label)}</option>`).join('')}
          </select>
          <button id="nle-btn-export-interchange" class="btn btn-xs btn-secondary" type="button">🔄 导出互通工程</button>
          <button id="nle-btn-jianying" class="btn btn-xs btn-ok" type="button">📦 导出/直装剪映 .zip</button>
          <select id="nle-engine-select" class="select select-sm" style="width:236px;" title="选择底层剪辑渲染组件">
            <option value="mlt_melt" selected>MLT/melt+frei0r (Kdenlive·Shotcut内核)</option>
            <option value="ffmpeg_filtergraph">FFmpeg 6.1 高速多轨关键帧组件</option>
            <option value="moviepy">MoviePy 13k★ Python 可编程组件</option>
          </select>
          <button id="nle-btn-render" class="btn btn-sm btn-primary" type="button">🎬 合成导出高清 MP4</button>
        </div>
      </div>

      <!-- AI Timeline Copilot Bar -->
      <div class="nle-copilot-bar">
        <span class="badge badge-accent badge-mono">AI 时间轴副驾</span>
        <input
          id="nle-ai-input"
          class="input input-sm"
          style="flex:1 1 250px;"
          placeholder="输入剪辑指令，如：给所有镜头加上推镜关键帧和溶解转场，切为电影青橙色调..."
        />
        <button id="nle-btn-ai-apply" class="btn btn-xs btn-primary" type="button">执行 AI 剪辑</button>
        <div class="chip-bar">
          <button type="button" class="chip" data-nle-ai-op="auto_scene_cut">🔪 PySceneDetect 智能镜头自动切分</button>
          <button type="button" class="chip" data-nle-ai-op="auto_keyframes">✨ 一键动态推拉关键帧</button>
          <button type="button" class="chip" data-nle-ai-op="auto_transitions">🔀 智能转场</button>
          <button type="button" class="chip" data-nle-ai-op="cinema_lut">🎨 电影青橙调色</button>
        </div>
      </div>

      <!-- Render / Interchange Result Banner -->
      <div id="nle-export-banner" class="hidden" style="padding:8px 14px;background:#16241d;border-bottom:1px solid #1d8559;"></div>

      <!-- 2. Upper 3-Pane Area: Media/FX Bin | 60fps Canvas Monitor | AE Keyframe Inspector -->
      <div class="nle-upper-grid">
        <!-- Upper-Left: Media Bin, AE Motion FX, Transitions, Color LUTs -->
        <div class="nle-bin-pane">
          <div class="nle-pane-tabs" id="nle-bin-tabs">
            <button type="button" class="nle-pane-tab active" data-btab="media">素材库导入</button>
            <button type="button" class="nle-pane-tab" data-btab="fx">AE动效与新闻条</button>
            <button type="button" class="nle-pane-tab" data-btab="transitions">转场 (${TRANSITIONS.length})</button>
            <button type="button" class="nle-pane-tab" data-btab="luts">调色预设 (${COLOR_LUTS.length})</button>
          </div>
          <div id="nle-bin-body" class="nle-bin-body"></div>
        </div>

        <!-- Upper-Center: Real 60fps HTML5 Canvas Multi-Track Compositor Monitor -->
        <div class="nle-monitor-pane">
          <div class="nle-monitor-top">
            <span id="nle-canvas-spec">1280×720 · 30fps · 5-Track AE Compositor</span>
            <label class="check-row" style="color:#d1d5db;font-size:11px;">
              <input id="nle-safezone-chk" type="checkbox" checked />
              <span>安全区参考线</span>
            </label>
          </div>

          <div class="nle-canvas-stage">
            <canvas id="nle-preview-canvas" width="1280" height="720"></canvas>
          </div>

          <div class="nle-transport-bar">
            <div class="btn-group">
              <button id="nle-btn-start" class="btn btn-xs btn-secondary" type="button" title="回到开头">⏮</button>
              <button id="nle-btn-play" class="btn btn-xs btn-primary" type="button" title="播放 / 暂停 (Space)">▶ 播放</button>
              <button id="nle-btn-end" class="btn btn-xs btn-secondary" type="button" title="跳到结尾">⏭</button>
            </div>
            <span id="nle-timecode" class="nle-timecode">00:00.00 / 00:16.00</span>
            <span id="nle-master-link-slot" class="small"></span>
          </div>
        </div>

        <!-- Upper-Right: AE Transform & Keyframe Curve Inspector -->
        <div class="nle-inspector-pane">
          <div class="nle-inspector-head">
            <span>◆ AE 属性变换与关键帧曲线</span>
            <button id="nle-btn-add-kf" class="btn btn-xs btn-primary" type="button">◆ 打关键帧</button>
          </div>
          <div id="nle-inspector-body" class="nle-inspector-body"></div>
        </div>
      </div>

      <!-- 3. Bottom Full-Width Pane: 5-Track Interactive Magnetic Timeline -->
      <div class="nle-timeline-pane">
        <div class="nle-timeline-actions">
          <div class="row-wrap" style="gap:6px;">
            <button id="nle-btn-split" class="btn btn-xs btn-secondary" type="button">✂️ 播放头处分割 (Split)</button>
            <button id="nle-btn-del-clip" class="btn btn-xs btn-danger" type="button">🗑️ 删除片段</button>
            <button id="nle-btn-add-sub" class="btn btn-xs btn-secondary" type="button">+ 插入字幕</button>
            <button id="nle-btn-add-fx" class="btn btn-xs btn-secondary" type="button">+ 插入AE新闻条</button>
            <label class="check-row" style="color:#d1d5db;font-size:11.5px;margin-left:6px;">
              <input id="nle-snap-chk" type="checkbox" checked />
              <span>🧲 磁性吸附</span>
            </label>
          </div>

          <div class="row" style="gap:8px;">
            <span class="small mono" style="color:#9ca3af;">时间轴缩放</span>
            <input id="nle-zoom-range" type="range" min="20" max="110" value="44" style="width:110px;accent-color:#e34d1c;" />
          </div>
        </div>

        <div id="nle-tracks-scroll" class="nle-tracks-scroll">
          <div id="nle-tracks-canvas" class="nle-tracks-canvas"></div>
        </div>
      </div>
    </div>

    <div id="nle-workflow-footer"></div>
  `;

  bindEvents();
  bindCanvasInteraction();
  renderBinPane();
  renderTimeline();
  renderInspector();
  drawCompositorFrame();
  renderFooter();

  await Promise.all([loadNleCapabilities(), loadBinAssets(), loadProjects(payload?.project_id)]);
  if (payload?.import_spec) {
    await handleExternalImport(payload.import_spec);
  }
}

async function loadNleCapabilities() {
  const box = root?.querySelector('#nle-cap-badges');
  if (!box) return;
  try {
    const cap = await api.nle.capabilities();
    if (!cap || typeof cap !== 'object') return;
    const mltVer = cap.mlt_melt_version || cap.melt_version || '';
    const freiCount = cap.frei0r_plugins_count ?? cap.frei0r_count ?? '';
    const jyVer = cap.pyjianyingdraft_version || '';
    const sdVer = cap.pyscenedetect_version || cap.scenedetect_version || '';
    const otioVer = cap.opentimelineio_version || cap.otio_version || '';
    box.innerHTML = `
      <span class="badge badge-ok badge-mono">MLT/melt ${esc(mltVer || 'C++ 内核')}</span>
      <span class="badge badge-mono">frei0r 滤镜库${freiCount ? ` (${esc(String(freiCount))})` : ''}</span>
      <span class="badge badge-accent badge-mono">pyJianYingDraft ${esc(jyVer || '5.3k★')}</span>
      <span class="badge badge-mono">PySceneDetect ${esc(sdVer || '4k★')}</span>
      <span class="badge badge-info badge-mono">OpenTimelineIO ${esc(otioVer || 'ASWF')}</span>
      <span class="badge badge-mono">OpenCut Schema</span>
    `;
  } catch {
    // keep static default capability pills
  }
}

export async function onActivate(ctx, payload = null) {
  await Promise.all([loadBinAssets(), loadProjects(payload?.project_id)]);
  if (payload?.import_spec) {
    await handleExternalImport(payload.import_spec);
  }
  drawCompositorFrame();
}

function renderFooter() {
  const wfActions = [
    { label: '🎯 返回一源三端主航道导入抖音/B站工程', view: 'trinity' },
    { label: '📥 去视频与B-Roll素材库采集新镜头', view: 'harvester' },
    { label: '🚀 送去五端合规与发布中心 →', view: 'publisher', primary: true },
  ];
  const host = root.querySelector('#nle-workflow-footer');
  host.innerHTML = renderWorkflowFooter({
    step: 'OMNICUT NLE & AE',
    copy: '既可在本页 60fps 实时调关键帧并调用 FFmpeg 导出高清 MP4，也可一键导出剪映专业版 .zip、Premiere/AE/达芬奇 .otio/.fcpxml 或 Kdenlive .mlt 桌面工程。',
    actions: wfActions,
  });
  bindWorkflowFooter(host, appCtx, wfActions);
}

/* ---------------- API Project Loading & Importing ---------------- */
async function loadBinAssets() {
  try {
    const res = await api.harvester.library({ limit: 30 }).catch(() => api.extractor.assets({ limit: 30 }));
    binAssets = asList(res, ['items', 'materials', 'assets', 'data']);
  } catch {
    binAssets = [];
  }
  if (activeBinTab === 'media') renderBinPane();
}

async function loadProjects(preferId = null) {
  const sel = root.querySelector('#nle-project-select');
  if (!sel) return;
  try {
    const res = await api.nle.projects(30);
    projectsList = asList(res, ['projects', 'items', 'data']);
    if (projectsList.length) {
      sel.innerHTML = projectsList
        .map((p) => `<option value="${p.id}">#${p.id} ${esc((p.title || 'NLE工程').slice(0, 20))} (${esc(p.aspect_ratio || '16:9')})</option>`)
        .join('');
      const targetId = preferId || activeProject?.id || projectsList[0].id;
      sel.value = String(targetId);
      await selectProjectById(targetId);
      return;
    }
  } catch {
    projectsList = [];
  }
  sel.innerHTML = `<option value="0">内置五轨关键帧示范工程</option>`;
  syncCanvasDimensions();
  renderTimeline();
  renderInspector();
  drawCompositorFrame();
}

async function selectProjectById(projectId) {
  try {
    const res = await api.nle.getProject(projectId);
    const proj = res.project || res;
    if (!proj) return;
    activeProject = proj;
    timeline = normalizeTimeline(proj);
    undoStack = [];
    redoStack = [];
    syncUndoRedoButtons();
    playheadSec = 0;

    const firstV1 = timeline.tracksMap.V1[0] || timeline.tracksMap.T1[0] || null;
    selectedClipRef = firstV1 ? { trackId: timeline.tracksMap.V1[0] ? 'V1' : 'T1', clipId: firstV1.id } : null;

    const sel = root.querySelector('#nle-project-select');
    if (sel) sel.value = String(proj.id);
    const aspSel = root.querySelector('#nle-aspect-select');
    if (aspSel && timeline.canvas.aspect_ratio) aspSel.value = timeline.canvas.aspect_ratio;

    const masterSlot = root.querySelector('#nle-master-link-slot');
    const outUrl = toMediaUrl(proj.render_output_url || proj.output_video_url || proj.render_output_path || '');
    if (masterSlot) {
      masterSlot.innerHTML = outUrl
        ? `<a class="btn btn-xs btn-ok" href="${safeUrl(outUrl)}" download>⬇️ 下载已渲染成片 MP4</a>`
        : '';
    }

    preloadTimelineMedia();
    syncCanvasDimensions();
    renderBinPane();
    renderTimeline();
    renderInspector();
    drawCompositorFrame();
  } catch (err) {
    toast(`加载时间轴工程失败: ${err.message}`, 'error');
  }
}

async function handleExternalImport(spec) {
  try {
    const res = await api.nle.importSource(spec);
    const proj = res.project || res;
    if (proj?.id) {
      toast(`已导入为 5 轨可编辑时间轴工程 #${proj.id}`, 'ok');
      await loadProjects(proj.id);
    }
  } catch (err) {
    toast(`导入时间轴失败: ${err.message}`, 'error');
  }
}

/* ---------------- Media Preloader & 60fps Canvas Multi-Track Compositor ---------------- */
function getClipMediaUrl(clip) {
  return toMediaUrl(clip?.media_url || clip?.video_url || clip?.image_url || clip?.src || clip?.file_path || clip?.path || '');
}

function preloadTimelineMedia() {
  if (!timeline) return;
  ['V1', 'V2'].forEach((tid) => {
    timeline.tracksMap[tid].forEach((clip) => {
      const url = getClipMediaUrl(clip);
      if (!url || mediaPool.has(url)) return;
      const isImg = /\.(png|jpg|jpeg|webp|gif)$/i.test(url);
      if (isImg) {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => drawCompositorFrame();
        img.src = url;
        mediaPool.set(url, { kind: 'image', el: img });
      } else {
        const vid = document.createElement('video');
        vid.crossOrigin = 'anonymous';
        vid.muted = true;
        vid.playsInline = true;
        vid.preload = 'auto';
        vid.src = url;
        vid.addEventListener('loadeddata', () => drawCompositorFrame(), { once: true });
        mediaPool.set(url, { kind: 'video', el: vid });
      }
    });
  });
}

function syncCanvasDimensions() {
  const cvs = root?.querySelector('#nle-preview-canvas');
  if (!cvs || !timeline) return;
  cvs.width = timeline.canvas.width || 1280;
  cvs.height = timeline.canvas.height || 720;
  const specEl = root.querySelector('#nle-canvas-spec');
  if (specEl) {
    specEl.textContent = `${cvs.width}×${cvs.height} (${timeline.canvas.aspect_ratio}) · LUT: ${timeline.color_grade_preset}`;
  }
}

function getActiveClipsAt(tid, t) {
  return (timeline?.tracksMap[tid] || []).filter((c) => t >= c.start_sec && t < c.start_sec + c.duration_sec);
}

function drawCompositorFrame() {
  const cvs = root?.querySelector('#nle-preview-canvas');
  if (!cvs || !timeline) return;
  const ctx = cvs.getContext('2d');
  const W = cvs.width;
  const H = cvs.height;

  // Clear background
  ctx.save();
  ctx.fillStyle = timeline.canvas.bg_color || '#0c0f15';
  ctx.fillRect(0, 0, W, H);

  // Apply project Color Grade LUT
  const lut = COLOR_LUTS.find((l) => l.id === timeline.color_grade_preset);
  ctx.filter = lut && lut.cssFilter !== 'none' ? lut.cssFilter : 'none';

  // 1. Render V1 Main Video Track
  const v1Clips = getActiveClipsAt('V1', playheadSec);
  v1Clips.forEach((clip) => {
    renderVisualClipOnCanvas(ctx, clip, 'V1', W, H);
  });

  // 2. Render V2 Picture-in-Picture / Chart Overlay Track
  const v2Clips = getActiveClipsAt('V2', playheadSec);
  v2Clips.forEach((clip) => {
    renderVisualClipOnCanvas(ctx, clip, 'V2', W, H);
  });

  ctx.filter = 'none';

  // 3. Render FX Motion Graphics (AE Lower-Thirds & Callout Badges)
  const fxClips = getActiveClipsAt('FX', playheadSec);
  fxClips.forEach((clip) => {
    renderFxClipOnCanvas(ctx, clip, W, H);
  });

  // 4. Render T1 Stroked & Keyword-Highlighted Subtitles
  const subClips = getActiveClipsAt('T1', playheadSec);
  subClips.forEach((clip) => {
    renderSubtitleClipOnCanvas(ctx, clip, W, H);
  });

  // 5. Optional Broadcast / Douyin Safe-Zone Guides
  if (showSafeZone) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.setLineDash([6, 6]);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(W * 0.06, H * 0.06, W * 0.88, H * 0.88);
    if (timeline.canvas.aspect_ratio === '9:16') {
      ctx.fillStyle = 'rgba(227, 77, 28, 0.12)';
      ctx.fillRect(W * 0.86, H * 0.22, W * 0.14, H * 0.58);
      ctx.fillRect(0, H * 0.8, W, H * 0.2);
    }
    ctx.restore();
  }

  // 6. Selected Clip On-Canvas Transform Gizmo Bounding Box
  const sel = getSelectedClip();
  if (sel && playheadSec >= sel.clip.start_sec && playheadSec <= sel.clip.start_sec + sel.clip.duration_sec) {
    drawSelectionGizmo(ctx, sel.clip, sel.trackId, W, H);
  }

  ctx.restore();

  // Update timecode & playhead DOM line
  const tc = root.querySelector('#nle-timecode');
  if (tc) tc.textContent = `${fmtTimecode(playheadSec)} / ${fmtTimecode(timeline.duration_sec)}`;
  const ph = root.querySelector('#nle-playhead');
  if (ph) ph.style.left = `${146 + playheadSec * pxPerSec}px`;
}

function renderVisualClipOnCanvas(ctx, clip, trackId, W, H) {
  const tRel = Math.max(0, playheadSec - clip.start_sec);
  const tf = clip.transform || {};
  const xNorm = evalKeyframes(clip, 'x', tRel, Number(tf.x ?? 0));
  const yNorm = evalKeyframes(clip, 'y', tRel, Number(tf.y ?? 0));
  const scale = evalKeyframes(clip, 'scale', tRel, Number(tf.scale ?? (trackId === 'V2' ? 0.36 : 1.0)));
  const rotDeg = evalKeyframes(clip, 'rotation', tRel, Number(tf.rotation ?? 0));
  let opacity = evalKeyframes(clip, 'opacity', tRel, Number(tf.opacity ?? 1.0));

  // Transition entrance envelope
  const trSec = Number(clip.transition_sec || 0.45);
  let slideOffsetX = 0;
  let slideOffsetY = 0;
  if (clip.transition_in && clip.transition_in !== 'none' && tRel < trSec) {
    const p = applyEasing(tRel / Math.max(0.05, trSec), 'ease_out');
    if (clip.transition_in === 'fade' || clip.transition_in === 'dissolve') opacity *= p;
    else if (clip.transition_in === 'wipeleft') slideOffsetX = (1 - p) * W * 0.35;
    else if (clip.transition_in === 'slideup') slideOffsetY = (1 - p) * H * 0.35;
  }

  const cx = W * 0.5 + xNorm * W + slideOffsetX;
  const cy = H * 0.5 + yNorm * H + slideOffsetY;

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, opacity));
  ctx.translate(cx, cy);
  ctx.rotate((rotDeg * Math.PI) / 180);
  ctx.scale(Math.max(0.05, scale), Math.max(0.05, scale));

  const url = getClipMediaUrl(clip);
  const entry = url ? mediaPool.get(url) : null;
  let drawn = false;

  if (entry?.kind === 'image' && entry.el.complete && entry.el.naturalWidth > 0) {
    ctx.drawImage(entry.el, -W / 2, -H / 2, W, H);
    drawn = true;
  } else if (entry?.kind === 'video' && entry.el.readyState >= 2) {
    const targetMediaT = Number(clip.in_sec || 0) + tRel * Number(clip.speed || 1);
    if (Math.abs(entry.el.currentTime - targetMediaT) > 0.28) {
      try {
        entry.el.currentTime = targetMediaT;
      } catch {
        // ignore seek bounds
      }
    }
    ctx.drawImage(entry.el, -W / 2, -H / 2, W, H);
    drawn = true;
  }

  if (!drawn) {
    // Rich Broadcast Procedural Card so every timeline shot renders crisply even without external file latency
    ctx.fillStyle = clip.bg_tint || (trackId === 'V2' ? '#1e3a5f' : '#1b2838');
    ctx.fillRect(-W / 2, -H / 2, W, H);
    ctx.strokeStyle = trackId === 'V2' ? '#e34d1c' : '#3d5a80';
    ctx.lineWidth = trackId === 'V2' ? 8 : 3;
    ctx.strokeRect(-W / 2 + 12, -H / 2 + 12, W - 24, H - 24);

    ctx.fillStyle = '#e34d1c';
    ctx.fillRect(-W / 2 + 48, -80, 12, 110);
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${Math.round(W * 0.042)}px "Noto Sans SC", sans-serif`;
    ctx.fillText((clip.title || clip.visual_title || clip.id).slice(0, 22), -W / 2 + 78, -24);
    ctx.fillStyle = '#9ca3af';
    ctx.font = `500 ${Math.round(W * 0.024)}px monospace`;
    ctx.fillText(
      `${trackId} · scale ${(scale * 100).toFixed(0)}% · t=${tRel.toFixed(2)}s`,
      -W / 2 + 78,
      22
    );
  }

  ctx.restore();
}

function renderFxClipOnCanvas(ctx, clip, W, H) {
  const tRel = Math.max(0, playheadSec - clip.start_sec);
  const tf = clip.transform || {};
  const opacity = evalKeyframes(clip, 'opacity', tRel, Number(tf.opacity ?? 1));
  const slideIn = tRel < 0.4 ? applyEasing(tRel / 0.4, 'spring_overshoot') : 1;

  const boxW = Math.min(W * 0.72, 540);
  const boxH = Math.max(76, H * 0.115);
  const x = W * 0.06 + Number(tf.x || 0) * W * 0.3 - (1 - slideIn) * 60;
  const y = H * 0.12 + Number(tf.y || 0) * H * 0.3;

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, opacity));
  ctx.fillStyle = 'rgba(21, 24, 30, 0.9)';
  ctx.fillRect(x, y, boxW, boxH);
  ctx.fillStyle = '#e34d1c';
  ctx.fillRect(x, y, 7, boxH);
  ctx.fillStyle = '#d9822b';
  ctx.font = `700 ${Math.max(18, Math.round(boxH * 0.31))}px "Noto Sans SC", sans-serif`;
  ctx.fillText((clip.title || clip.text || 'AE 动态铭牌').slice(0, 26), x + 20, y + boxH * 0.44);
  ctx.fillStyle = '#e5e7eb';
  ctx.font = `500 ${Math.max(13, Math.round(boxH * 0.22))}px "Noto Sans SC", sans-serif`;
  ctx.fillText((clip.subtitle || 'OmniCut Motion Graphics Layer').slice(0, 34), x + 20, y + boxH * 0.78);
  ctx.restore();
}

function renderSubtitleClipOnCanvas(ctx, clip, W, H) {
  const text = String(clip.text || clip.subtitle || clip.title || '').trim();
  if (!text) return;
  const tRel = Math.max(0, playheadSec - clip.start_sec);
  const pop = tRel < 0.22 ? 0.88 + 0.12 * applyEasing(tRel / 0.22, 'spring_overshoot') : 1;
  const fontSize = Math.round(Number(clip.font_size || (W < 900 ? 38 : 34)) * pop);
  const yPct = Number(clip.y_pct || (timeline.canvas.aspect_ratio === '9:16' ? 0.66 : 0.86));
  const cx = W * 0.5 + Number(clip.transform?.x || 0) * W;
  const cy = H * yPct + Number(clip.transform?.y || 0) * H;

  ctx.save();
  ctx.font = `800 ${fontSize}px "Noto Sans SC", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const metrics = ctx.measureText(text);
  const padX = 22;
  const padY = 12;
  ctx.fillStyle = 'rgba(15, 18, 24, 0.72)';
  ctx.fillRect(cx - metrics.width / 2 - padX, cy - fontSize / 2 - padY, metrics.width + padX * 2, fontSize + padY * 2);

  ctx.lineWidth = 6;
  ctx.strokeStyle = '#111318';
  ctx.strokeText(text, cx, cy);

  // Highlight numbers/percentages in golden amber
  const hasNum = /\d/.test(text);
  ctx.fillStyle = hasNum ? clip.highlight_color || '#ffb800' : clip.text_color || '#ffffff';
  ctx.fillText(text, cx, cy);
  ctx.restore();
}

function drawSelectionGizmo(ctx, clip, trackId, W, H) {
  const tRel = Math.max(0, playheadSec - clip.start_sec);
  const scale = evalKeyframes(clip, 'scale', tRel, Number(clip.transform?.scale ?? 1));
  const xNorm = evalKeyframes(clip, 'x', tRel, Number(clip.transform?.x ?? 0));
  const yNorm = evalKeyframes(clip, 'y', tRel, Number(clip.transform?.y ?? 0));

  const gw = trackId === 'T1' ? W * 0.64 : trackId === 'FX' ? W * 0.55 : W * Math.min(0.96, scale);
  const gh = trackId === 'T1' ? H * 0.1 : trackId === 'FX' ? H * 0.13 : H * Math.min(0.96, scale);
  const cx = W * 0.5 + xNorm * W;
  const cy = trackId === 'T1' ? H * Number(clip.y_pct || 0.74) : H * 0.5 + yNorm * H;

  ctx.save();
  ctx.strokeStyle = '#e34d1c';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(cx - gw / 2, cy - gh / 2, gw, gh);
  [
    [cx - gw / 2, cy - gh / 2],
    [cx + gw / 2, cy - gh / 2],
    [cx - gw / 2, cy + gh / 2],
    [cx + gw / 2, cy + gh / 2],
  ].forEach(([hx, hy]) => {
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#e34d1c';
    ctx.fillRect(hx - 5, hy - 5, 10, 10);
    ctx.strokeRect(hx - 5, hy - 5, 10, 10);
  });
  ctx.restore();
}

/* ---------------- Playback Loop ---------------- */
function togglePlay() {
  isPlaying = !isPlaying;
  const btn = root?.querySelector('#nle-btn-play');
  if (btn) btn.textContent = isPlaying ? '⏸ 暂停' : '▶ 播放';

  if (isPlaying) {
    if (playheadSec >= timeline.duration_sec - 0.05) playheadSec = 0;
    lastFrameTs = performance.now();
    const tick = (now) => {
      if (!isPlaying) return;
      const dt = (now - lastFrameTs) / 1000;
      lastFrameTs = now;
      playheadSec += dt;
      if (playheadSec >= timeline.duration_sec) {
        playheadSec = timeline.duration_sec;
        isPlaying = false;
        if (btn) btn.textContent = '▶ 播放';
      }
      drawCompositorFrame();
      if (isPlaying) rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
  } else if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

/* ---------------- Upper-Left Bin Pane ---------------- */
function renderBinPane() {
  const box = root?.querySelector('#nle-bin-body');
  if (!box) return;

  if (activeBinTab === 'media') {
    if (!binAssets.length) {
      box.innerHTML = `<div class="small" style="color:#9ca3af;padding:12px;">素材库为空，可前往「视频与B-Roll素材库」采集，或点击下方生成示范镜头上轨：<div class="mt-sm"><button type="button" id="nle-bin-add-demo" class="btn btn-xs btn-primary">+ 插入动态视觉镜头到 V1</button></div></div>`;
      box.querySelector('#nle-bin-add-demo')?.addEventListener('click', () => {
        addClipToTrack('V1', {
          id: uid('v1'),
          title: `动态镜头 #${timeline.tracksMap.V1.length + 1}`,
          start_sec: playheadSec,
          duration_sec: 4.5,
          bg_tint: '#243b55',
          transform: { x: 0, y: 0, scale: 1.0, rotation: 0, opacity: 1.0 },
          keyframes: [
            { property: 'scale', t_rel: 0, value: 1.0, easing: 'ease_in_out' },
            { property: 'scale', t_rel: 4.2, value: 1.1, easing: 'ease_in_out' },
          ],
        });
      });
      return;
    }

    box.innerHTML = binAssets
      .map((a, idx) => {
        const title = a.title || `素材 #${a.id || idx + 1}`;
        return `
          <div class="nle-bin-item">
            <div style="min-width:0;flex:1;">
              <div class="truncate"><strong>${esc(title)}</strong></div>
              <div class="small mono" style="color:#9ca3af;">${esc(a.platform || a.source || 'local')} · ${Number(
          a.duration_sec || 5
        ).toFixed(1)}s</div>
            </div>
            <div class="row" style="gap:4px;">
              <button type="button" class="btn btn-xs btn-primary" data-bin-add-v1="${idx}">+V1</button>
              <button type="button" class="btn btn-xs btn-secondary" data-bin-add-v2="${idx}">+画中画</button>
            </div>
          </div>
        `;
      })
      .join('');

    box.querySelectorAll('[data-bin-add-v1]').forEach((b) => {
      b.addEventListener('click', () => {
        const a = binAssets[Number(b.dataset.binAddV1)];
        const v1End = timeline.tracksMap.V1.reduce((m, c) => Math.max(m, c.start_sec + c.duration_sec), 0);
        addClipToTrack('V1', {
          id: uid('v1'),
          title: a.title || `素材 #${a.id}`,
          media_url: a.media_url || a.video_url || a.file_path || '',
          start_sec: Number(v1End.toFixed(2)),
          duration_sec: Math.min(8, Math.max(2.5, Number(a.duration_sec || 5))),
          transition_in: 'fade',
          transition_sec: 0.4,
          transform: { x: 0, y: 0, scale: 1.0, rotation: 0, opacity: 1.0 },
          keyframes: [],
        });
      });
    });

    box.querySelectorAll('[data-bin-add-v2]').forEach((b) => {
      b.addEventListener('click', () => {
        const a = binAssets[Number(b.dataset.binAddV2)];
        addClipToTrack('V2', {
          id: uid('v2'),
          title: a.title || `画中画 #${a.id}`,
          media_url: a.media_url || a.video_url || a.cover_url || '',
          start_sec: Number(playheadSec.toFixed(2)),
          duration_sec: 5.0,
          transform: { x: 0.25, y: -0.2, scale: 0.36, rotation: 0, opacity: 0.96 },
          keyframes: [
            { property: 'scale', t_rel: 0, value: 0.18, easing: 'spring_overshoot' },
            { property: 'scale', t_rel: 0.5, value: 0.36, easing: 'spring_overshoot' },
          ],
        });
      });
    });
    return;
  }

  if (activeBinTab === 'fx') {
    box.innerHTML = FX_PRESETS.map(
      (fx, idx) => `
      <div class="nle-bin-item">
        <div style="min-width:0;">
          <div class="truncate"><strong>✨ ${esc(fx.title)}</strong></div>
          <div class="small" style="color:#9ca3af;">${esc(fx.subtitle)} (${fx.duration}s)</div>
        </div>
        <button type="button" class="btn btn-xs btn-primary" data-add-fx-preset="${idx}">+ 上轨 FX</button>
      </div>
    `
    ).join('');

    box.querySelectorAll('[data-add-fx-preset]').forEach((b) => {
      b.addEventListener('click', () => {
        const p = FX_PRESETS[Number(b.dataset.addFxPreset)];
        addClipToTrack('FX', {
          id: uid('fx'),
          kind: p.kind,
          title: p.title,
          subtitle: p.subtitle,
          start_sec: Number(playheadSec.toFixed(2)),
          duration_sec: p.duration,
          transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
          keyframes: [
            { property: 'opacity', t_rel: 0, value: 0, easing: 'ease_out' },
            { property: 'opacity', t_rel: 0.35, value: 1, easing: 'ease_out' },
          ],
        });
      });
    });
    return;
  }

  if (activeBinTab === 'transitions') {
    box.innerHTML = TRANSITIONS.map(
      (tr) => `
      <div class="nle-bin-item">
        <span><strong>🔀 ${esc(tr.label)}</strong></span>
        <button type="button" class="btn btn-xs btn-secondary" data-apply-trans="${tr.id}">应用到镜头</button>
      </div>
    `
    ).join('');
    box.querySelectorAll('[data-apply-trans]').forEach((b) => {
      b.addEventListener('click', () => {
        pushUndoSnapshot();
        const tid = b.dataset.applyTrans;
        const sel = getSelectedClip();
        if (sel && (sel.trackId === 'V1' || sel.trackId === 'V2')) {
          sel.clip.transition_in = tid;
          sel.clip.transition_sec = 0.45;
          toast(`已为当前镜头设置转场: ${tid}`, 'ok', 1600);
        } else {
          timeline.tracksMap.V1.forEach((c, idx) => {
            if (idx > 0) {
              c.transition_in = tid;
              c.transition_sec = 0.45;
            }
          });
          toast(`已为 V1 全轨切镜批量应用转场: ${tid}`, 'ok', 1600);
        }
        renderInspector();
        drawCompositorFrame();
      });
    });
    return;
  }

  // Color Grade LUTs
  box.innerHTML = COLOR_LUTS.map(
    (lut) => `
    <div class="nle-bin-item" style="${timeline.color_grade_preset === lut.id ? 'border-color:#e34d1c;' : ''}">
      <span><strong>🎨 ${esc(lut.label)}</strong></span>
      <button type="button" class="btn btn-xs ${
        timeline.color_grade_preset === lut.id ? 'btn-primary' : 'btn-secondary'
      }" data-apply-lut="${lut.id}">${timeline.color_grade_preset === lut.id ? '使用中' : '套用'}</button>
    </div>
  `
  ).join('');
  box.querySelectorAll('[data-apply-lut]').forEach((b) => {
    b.addEventListener('click', () => {
      pushUndoSnapshot();
      timeline.color_grade_preset = b.dataset.applyLut;
      syncCanvasDimensions();
      renderBinPane();
      drawCompositorFrame();
      toast(`已切换电影调色 LUT: ${b.dataset.applyLut}`, 'ok', 1600);
    });
  });
}

function addClipToTrack(trackId, clip) {
  pushUndoSnapshot();
  timeline.tracksMap[trackId].push(clip);
  recomputeDuration(timeline);
  selectedClipRef = { trackId, clipId: clip.id };
  preloadTimelineMedia();
  renderTimeline();
  renderInspector();
  drawCompositorFrame();
  toast(`已添加片段至 ${trackId} 轨`, 'ok', 1500);
}

/* ---------------- Upper-Right AE Transform & Keyframe Curve Inspector ---------------- */
function getSelectedClip() {
  if (!timeline || !selectedClipRef) return null;
  const arr = timeline.tracksMap[selectedClipRef.trackId] || [];
  const found = arr.find((c) => String(c.id) === String(selectedClipRef.clipId));
  return found ? { trackId: selectedClipRef.trackId, clip: found } : null;
}

function renderInspector() {
  const box = root?.querySelector('#nle-inspector-body');
  if (!box) return;
  const sel = getSelectedClip();
  if (!sel) {
    box.innerHTML = `<div class="small" style="color:#9ca3af;padding:18px 4px;text-align:center;">点击下方 5 轨时间轴上的任意片段或画布图层以调整 AE 变换与贝塞尔关键帧曲线。</div>`;
    return;
  }

  const { trackId, clip } = sel;
  const tf = clip.transform || {};
  const kfs = Array.isArray(clip.keyframes) ? clip.keyframes : [];
  const curCurve = EASING_CURVES.find((c) => c.id === activeEasing) || EASING_CURVES[2];

  box.innerHTML = `
    <div class="row-between">
      <span class="badge badge-accent badge-mono">${esc(trackId)}</span>
      <span class="small mono" style="color:#9ca3af;">ID: ${esc(clip.id)}</span>
    </div>

    <div class="nle-prop-field">
      <span>标题 / 字幕文本</span>
      <input id="insp-text" class="input input-sm" value="${esc(clip.text || clip.title || '')}" />
    </div>

    <div class="nle-prop-grid">
      <label class="nle-prop-field">
        <span>入点 Start (s)</span>
        <input id="insp-start" class="input input-sm" type="number" step="0.1" min="0" value="${Number(clip.start_sec || 0).toFixed(2)}" />
      </label>
      <label class="nle-prop-field">
        <span>时长 Duration (s)</span>
        <input id="insp-dur" class="input input-sm" type="number" step="0.1" min="0.4" value="${Number(clip.duration_sec || 4).toFixed(2)}" />
      </label>
      <label class="nle-prop-field">
        <span>位置 Pos X (-1~1)</span>
        <input id="insp-x" class="input input-sm" type="number" step="0.02" value="${Number(tf.x ?? 0).toFixed(2)}" />
      </label>
      <label class="nle-prop-field">
        <span>位置 Pos Y (-1~1)</span>
        <input id="insp-y" class="input input-sm" type="number" step="0.02" value="${Number(tf.y ?? 0).toFixed(2)}" />
      </label>
      <label class="nle-prop-field">
        <span>缩放 Scale (%)</span>
        <input id="insp-scale" class="input input-sm" type="number" step="2" min="10" max="300" value="${Math.round(
          Number(tf.scale ?? 1) * 100
        )}" />
      </label>
      <label class="nle-prop-field">
        <span>不透明度 Opacity (%)</span>
        <input id="insp-opacity" class="input input-sm" type="number" step="5" min="0" max="100" value="${Math.round(
          Number(tf.opacity ?? 1) * 100
        )}" />
      </label>
      <label class="nle-prop-field">
        <span>旋转 Rotation (°)</span>
        <input id="insp-rot" class="input input-sm" type="number" step="1" value="${Math.round(Number(tf.rotation ?? 0))}" />
      </label>
      <label class="nle-prop-field">
        <span>倍速 Speed (x)</span>
        <input id="insp-speed" class="input input-sm" type="number" step="0.05" min="0.25" max="3" value="${Number(
          clip.speed ?? 1
        ).toFixed(2)}" />
      </label>
    </div>

    <!-- SVG Cubic-Bezier / Spring Easing Curve Graph -->
    <div class="nle-curve-box">
      <div class="row-between">
        <span class="small" style="font-weight:700;">关键帧缓动速度曲线</span>
        <span class="kf-diamond">◆ ${kfs.length} 帧</span>
      </div>
      <svg viewBox="0 0 180 96" width="100%" height="76" role="img" aria-label="AE 贝塞尔速度曲线">
        <line x1="14" y1="82" x2="166" y2="82" stroke="#2f3746" stroke-width="1" />
        <line x1="14" y1="14" x2="14" y2="82" stroke="#2f3746" stroke-width="1" />
        <path d="${curCurve.svgPath}" fill="none" stroke="#e34d1c" stroke-width="2.5" />
        <circle cx="14" cy="82" r="3.5" fill="#fbbf24" />
        <circle cx="166" cy="14" r="3.5" fill="#fbbf24" />
      </svg>
      <div class="row-wrap" style="gap:4px;">
        ${EASING_CURVES.map(
          (ec) =>
            `<button type="button" class="chip ${activeEasing === ec.id ? 'active' : ''}" style="font-size:10px;padding:2px 6px;" data-pick-easing="${ec.id}">${esc(
              ec.label
            )}</button>`
        ).join('')}
      </div>
    </div>

    <!-- Keyframe List -->
    <div class="stack-sm" style="gap:4px;">
      ${
        kfs.length
          ? kfs
              .map(
                (k, idx) => `
            <div class="nle-kf-row">
              <span><i class="kf-diamond">◆</i> ${esc(k.property || k.prop || 'scale')} @ ${Number(
                  k.t_rel ?? k.time_offset_sec ?? k.t ?? 0
                ).toFixed(2)}s = <strong>${Number(k.value ?? 1).toFixed(2)}</strong></span>
              <button type="button" class="btn btn-xs btn-ghost" data-del-kf="${idx}">×</button>
            </div>
          `
              )
              .join('')
          : `<div class="small" style="color:#9ca3af;">移动播放头并点击右上角「◆ 打关键帧」记录变换动画</div>`
      }
    </div>
  `;

  // Bind Inspector Inputs
  const applyTransformChange = () => {
    if (clip.text !== undefined) clip.text = box.querySelector('#insp-text').value;
    else clip.title = box.querySelector('#insp-text').value;
    clip.start_sec = Math.max(0, Number(box.querySelector('#insp-start').value || 0));
    clip.duration_sec = Math.max(0.4, Number(box.querySelector('#insp-dur').value || 1));
    clip.speed = Math.max(0.25, Number(box.querySelector('#insp-speed').value || 1));
    clip.transform = {
      ...clip.transform,
      x: Number(box.querySelector('#insp-x').value || 0),
      y: Number(box.querySelector('#insp-y').value || 0),
      scale: Math.max(0.1, Number(box.querySelector('#insp-scale').value || 100) / 100),
      opacity: Math.max(0, Math.min(1, Number(box.querySelector('#insp-opacity').value || 100) / 100)),
      rotation: Number(box.querySelector('#insp-rot').value || 0),
    };
    recomputeDuration(timeline);
    renderTimeline();
    drawCompositorFrame();
  };

  ['#insp-text', '#insp-start', '#insp-dur', '#insp-x', '#insp-y', '#insp-scale', '#insp-opacity', '#insp-rot', '#insp-speed'].forEach(
    (selId) => {
      const inp = box.querySelector(selId);
      inp?.addEventListener('focus', () => pushUndoSnapshot(), { once: true });
      inp?.addEventListener('input', applyTransformChange);
    }
  );

  box.querySelectorAll('[data-pick-easing]').forEach((b) => {
    b.addEventListener('click', () => {
      activeEasing = b.dataset.pickEasing;
      if (Array.isArray(clip.keyframes)) {
        clip.keyframes.forEach((k) => {
          k.easing = activeEasing;
        });
      }
      renderInspector();
      drawCompositorFrame();
    });
  });

  box.querySelectorAll('[data-del-kf]').forEach((b) => {
    b.addEventListener('click', () => {
      pushUndoSnapshot();
      clip.keyframes.splice(Number(b.dataset.delKf), 1);
      renderInspector();
      renderTimeline();
      drawCompositorFrame();
    });
  });
}

/* ---------------- Bottom 5-Track Interactive Magnetic Timeline ---------------- */
function renderWaveformSvg(peaks) {
  const arr =
    Array.isArray(peaks) && peaks.length
      ? peaks
      : [0.32, 0.75, 0.62, 0.88, 0.51, 0.82, 0.92, 0.44, 0.78, 0.66, 0.85, 0.39];
  const step = 100 / arr.length;
  const bars = arr
    .map((v, i) => {
      const h = Math.max(14, Math.min(96, Number(v || 0.4) * 95));
      const y = 50 - h / 2;
      return `<rect x="${(i * step + 0.6).toFixed(1)}%" y="${y.toFixed(1)}%" width="${Math.max(1.2, step * 0.58).toFixed(
        1
      )}%" height="${h.toFixed(1)}%" rx="1" fill="#6ee7b7" />`;
    })
    .join('');
  return `<svg class="nle-waveform-svg" preserveAspectRatio="none">${bars}</svg>`;
}

function renderTimeline() {
  const host = root?.querySelector('#nle-tracks-canvas');
  if (!host || !timeline) return;

  const totalSec = Math.max(10, timeline.duration_sec + 3);
  const laneWidthPx = Math.round(totalSec * pxPerSec);
  host.style.width = `${146 + laneWidthPx}px`;

  const tickStep = pxPerSec >= 65 ? 1 : pxPerSec >= 35 ? 2 : 5;
  const ticks = [];
  for (let s = 0; s <= totalSec; s += tickStep) {
    const mm = String(Math.floor(s / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    ticks.push(`<div class="nle-ruler-tick" style="left:${s * pxPerSec}px;">${mm}:${ss}</div>`);
  }

  const audioMerged = [
    ...timeline.tracksMap.A1.map((c) => ({ ...c, _realTrack: 'A1' })),
    ...timeline.tracksMap.A2.map((c) => ({ ...c, _realTrack: 'A2' })),
  ];

  host.innerHTML = `
    <div id="nle-playhead" class="nle-playhead" style="left:${146 + playheadSec * pxPerSec}px;"></div>

    <div class="nle-ruler-row">
      <div class="nle-ruler-label"><span class="mono">TIMECODE</span><span>5轨</span></div>
      <div id="nle-ruler-strip" class="nle-ruler-strip" style="width:${laneWidthPx}px;">${ticks.join('')}</div>
    </div>

    ${TRACK_LANES.map((lane) => {
      const clips =
        lane.id === 'AUDIO'
          ? audioMerged
          : (timeline.tracksMap[lane.id] || []).map((c) => ({ ...c, _realTrack: lane.id }));

      return `
        <div class="nle-track-row" data-lane="${lane.id}">
          <div class="nle-track-header">
            <span>${lane.icon} ${esc(lane.label)}</span>
            <span class="mono" style="font-size:10px;color:#9ca3af;">${clips.length}</span>
          </div>
          <div class="nle-track-lane" data-lane-strip="${lane.id}" style="width:${laneWidthPx}px;">
            ${clips
              .map((c) => {
                const realTid = c._realTrack;
                const left = Math.round(c.start_sec * pxPerSec);
                const width = Math.max(24, Math.round(c.duration_sec * pxPerSec));
                const isSel =
                  selectedClipRef &&
                  selectedClipRef.trackId === realTid &&
                  String(selectedClipRef.clipId) === String(c.id);
                const kfs = Array.isArray(c.keyframes) ? c.keyframes : [];
                const isAudio = realTid === 'A1' || realTid === 'A2';

                return `
                  <div
                    class="nle-clip track-${realTid} ${isSel ? 'selected' : ''}"
                    style="left:${left}px;width:${width}px;${realTid === 'A2' ? 'top:24px;height:18px;opacity:0.88;' : isAudio ? 'height:22px;top:3px;' : ''}"
                    data-clip-track="${realTid}"
                    data-clip-id="${esc(c.id)}"
                  >
                    <span class="nle-trim-handle left" data-trim="left"></span>
                    ${isAudio ? renderWaveformSvg(c.waveform_peaks) : ''}
                    ${c.transition_in && c.transition_in !== 'none' ? `<span style="font-size:10px;opacity:0.85;">🔀</span>` : ''}
                    <span class="truncate" style="position:relative;z-index:2;">${esc(c.text || c.title || c.id)}</span>
                    ${kfs
                      .map((k) => {
                        const pct = Math.max(4, Math.min(96, (Number(k.t_rel ?? k.time_offset_sec ?? 0) / Math.max(0.2, c.duration_sec)) * 100));
                        return `<i class="nle-clip-kf-dot" style="left:${pct}%;">◆</i>`;
                      })
                      .join('')}
                    <span class="nle-trim-handle right" data-trim="right"></span>
                  </div>
                `;
              })
              .join('')}
          </div>
        </div>
      `;
    }).join('')}
  `;

  bindTimelineDragAndScrub(host);
}

function getSnapPoints(excludeClipId) {
  const pts = [0, playheadSec];
  Object.values(timeline.tracksMap).forEach((arr) => {
    arr.forEach((c) => {
      if (String(c.id) !== String(excludeClipId)) {
        pts.push(c.start_sec, c.start_sec + c.duration_sec);
      }
    });
  });
  return pts;
}

function snapTime(sec, excludeClipId = null) {
  if (!snapEnabled) return Math.max(0, sec);
  const pts = getSnapPoints(excludeClipId);
  for (const p of pts) {
    if (Math.abs(sec - p) <= 0.18) return p;
  }
  return Math.max(0, sec);
}

function bindTimelineDragAndScrub(host) {
  const ruler = host.querySelector('#nle-ruler-strip');
  const scrubFromClientX = (clientX) => {
    const rect = ruler.getBoundingClientRect();
    const x = Math.max(0, clientX - rect.left);
    playheadSec = Math.max(0, Math.min(timeline.duration_sec, x / pxPerSec));
    drawCompositorFrame();
  };

  ruler?.addEventListener('mousedown', (e) => {
    scrubFromClientX(e.clientX);
    const onMove = (ev) => scrubFromClientX(ev.clientX);
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  });

  // Clicking empty track lane also moves playhead
  host.querySelectorAll('.nle-track-lane').forEach((lane) => {
    lane.addEventListener('mousedown', (e) => {
      if (e.target === lane) scrubFromClientX(e.clientX);
    });
  });

  // Clip select, move & edge-trim
  host.querySelectorAll('.nle-clip').forEach((el) => {
    el.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      const trackId = el.dataset.clipTrack;
      const clipId = el.dataset.clipId;
      selectedClipRef = { trackId, clipId };
      const sel = getSelectedClip();
      if (!sel) return;

      const trimSide = e.target.dataset.trim || null;
      const startX = e.clientX;
      const origStart = sel.clip.start_sec;
      const origDur = sel.clip.duration_sec;
      let mutated = false;

      root.querySelectorAll('.nle-clip').forEach((c) => c.classList.toggle('selected', c === el));
      renderInspector();
      drawCompositorFrame();

      const onMove = (ev) => {
        const dxSec = (ev.clientX - startX) / pxPerSec;
        if (Math.abs(dxSec) < 0.02) return;
        if (!mutated) {
          pushUndoSnapshot();
          mutated = true;
        }
        if (trimSide === 'left') {
          const nextStart = snapTime(Math.min(origStart + origDur - 0.4, Math.max(0, origStart + dxSec)), clipId);
          sel.clip.duration_sec = Number((origDur - (nextStart - origStart)).toFixed(2));
          sel.clip.start_sec = Number(nextStart.toFixed(2));
        } else if (trimSide === 'right') {
          const nextEnd = snapTime(Math.max(origStart + 0.4, origStart + origDur + dxSec), clipId);
          sel.clip.duration_sec = Number((nextEnd - origStart).toFixed(2));
        } else {
          sel.clip.start_sec = Number(snapTime(Math.max(0, origStart + dxSec), clipId).toFixed(2));
        }
        recomputeDuration(timeline);
        renderTimeline();
        drawCompositorFrame();
      };

      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        if (mutated) renderInspector();
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });
  });
}

/* ---------------- On-Canvas Layer Click & Drag Gizmo ---------------- */
function bindCanvasInteraction() {
  const cvs = root.querySelector('#nle-preview-canvas');
  if (!cvs) return;

  cvs.addEventListener('mousedown', (e) => {
    const rect = cvs.getBoundingClientRect();
    const normX = (e.clientX - rect.left) / Math.max(1, rect.width);
    const normY = (e.clientY - rect.top) / Math.max(1, rect.height);

    // Hit-test topmost layer first: T1 -> FX -> V2 -> V1
    for (const tid of ['T1', 'FX', 'V2', 'V1']) {
      const active = getActiveClipsAt(tid, playheadSec);
      if (active.length) {
        selectedClipRef = { trackId: tid, clipId: active[active.length - 1].id };
        break;
      }
    }

    const sel = getSelectedClip();
    renderTimeline();
    renderInspector();
    drawCompositorFrame();
    if (!sel) return;

    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const origX = Number(sel.clip.transform?.x || 0);
    const origY = Number(sel.clip.transform?.y || 0);
    const origYPct = Number(sel.clip.y_pct || 0.72);
    let dragged = false;

    const onMove = (ev) => {
      const dx = (ev.clientX - startClientX) / Math.max(1, rect.width);
      const dy = (ev.clientY - startClientY) / Math.max(1, rect.height);
      if (Math.abs(dx) + Math.abs(dy) < 0.005) return;
      if (!dragged) {
        pushUndoSnapshot();
        dragged = true;
      }
      if (sel.trackId === 'T1') {
        sel.clip.y_pct = Math.max(0.08, Math.min(0.92, Number((origYPct + dy).toFixed(2))));
      }
      sel.clip.transform = {
        ...sel.clip.transform,
        x: Number((origX + dx).toFixed(3)),
        y: Number((origY + dy).toFixed(3)),
      };
      drawCompositorFrame();
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (dragged) renderInspector();
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  });
}

/* ---------------- Actions: Split, Keyframe, Undo/Redo, AI Copilot, FFmpeg Render, Multi-NLE Export ---------------- */
function handleSplitAtPlayhead() {
  let target = getSelectedClip();
  if (!target || playheadSec <= target.clip.start_sec + 0.25 || playheadSec >= target.clip.start_sec + target.clip.duration_sec - 0.25) {
    const v1Hit = getActiveClipsAt('V1', playheadSec)[0];
    if (v1Hit && playheadSec > v1Hit.start_sec + 0.25 && playheadSec < v1Hit.start_sec + v1Hit.duration_sec - 0.25) {
      target = { trackId: 'V1', clip: v1Hit };
    } else {
      toast('请将红线播放头移至要分割片段的中间位置', 'warn');
      return;
    }
  }

  pushUndoSnapshot();
  const { trackId, clip } = target;
  const leftDur = Number((playheadSec - clip.start_sec).toFixed(2));
  const rightDur = Number((clip.duration_sec - leftDur).toFixed(2));
  clip.duration_sec = leftDur;

  const rightClip = JSON.parse(JSON.stringify(clip));
  rightClip.id = uid(trackId.toLowerCase());
  rightClip.start_sec = Number(playheadSec.toFixed(2));
  rightClip.duration_sec = rightDur;
  rightClip.in_sec = Number((Number(clip.in_sec || 0) + leftDur * Number(clip.speed || 1)).toFixed(2));
  rightClip.keyframes = [];

  timeline.tracksMap[trackId].push(rightClip);
  timeline.tracksMap[trackId].sort((a, b) => a.start_sec - b.start_sec);
  selectedClipRef = { trackId, clipId: rightClip.id };
  renderTimeline();
  renderInspector();
  drawCompositorFrame();
  toast('已在播放头处精准分割片段 (Split)', 'ok', 1800);
}

function handleAddKeyframeAtPlayhead() {
  const sel = getSelectedClip();
  if (!sel) {
    toast('请先选中一个时间轴片段', 'warn');
    return;
  }
  pushUndoSnapshot();
  const { clip } = sel;
  if (!Array.isArray(clip.keyframes)) clip.keyframes = [];
  const tRel = Number(Math.max(0, Math.min(clip.duration_sec, playheadSec - clip.start_sec)).toFixed(2));
  const tf = clip.transform || {};
  clip.keyframes.push(
    { property: 'scale', t_rel: tRel, value: Number((tf.scale ?? 1).toFixed(3)), easing: activeEasing },
    { property: 'x', t_rel: tRel, value: Number((tf.x ?? 0).toFixed(3)), easing: activeEasing },
    { property: 'y', t_rel: tRel, value: Number((tf.y ?? 0).toFixed(3)), easing: activeEasing }
  );
  renderTimeline();
  renderInspector();
  drawCompositorFrame();
  toast(`已在 ${tRel}s 处打入 ◆ 变换关键帧 (${activeEasing})`, 'ok', 1800);
}

function handleUndo() {
  if (!undoStack.length) return;
  redoStack.push(JSON.stringify(timeline));
  timeline = JSON.parse(undoStack.pop());
  syncUndoRedoButtons();
  syncCanvasDimensions();
  renderTimeline();
  renderInspector();
  drawCompositorFrame();
}

function handleRedo() {
  if (!redoStack.length) return;
  undoStack.push(JSON.stringify(timeline));
  timeline = JSON.parse(redoStack.pop());
  syncUndoRedoButtons();
  syncCanvasDimensions();
  renderTimeline();
  renderInspector();
  drawCompositorFrame();
}

async function ensureSavedProject() {
  const serialized = serializeTimeline(timeline);
  if (activeProject?.id) {
    const res = await api.nle.saveProject(activeProject.id, {
      title: timeline.title,
      aspect_ratio: timeline.canvas.aspect_ratio,
      timeline: serialized,
    });
    activeProject = res.project || { ...activeProject, timeline: serialized };
    return activeProject.id;
  }
  const created = await api.nle.createProject({
    title: timeline.title || getState().activeTopic || 'OmniCut 五轨精剪工程',
    aspect_ratio: timeline.canvas.aspect_ratio,
  });
  const proj = created.project || created;
  activeProject = proj;
  if (proj?.id) {
    await api.nle.saveProject(proj.id, { timeline: serialized });
    await loadProjects(proj.id);
  }
  return proj?.id;
}

async function runAiTimelineEdit(operation, promptText = '', params = {}) {
  try {
    const pid = await ensureSavedProject();
    if (!pid) return;
    const res = await api.nle.aiEdit(pid, {
      operation,
      prompt: promptText,
      params,
    });
    const proj = res.project || res;
    if (proj?.timeline || proj?.timeline_json || proj?.tracks) {
      pushUndoSnapshot();
      timeline = normalizeTimeline(proj);
      preloadTimelineMedia();
      syncCanvasDimensions();
      renderBinPane();
      renderTimeline();
      renderInspector();
      drawCompositorFrame();
    } else {
      await selectProjectById(pid);
    }
    toast(res.message || `已完成 AI 时间轴操作: ${operation || promptText.slice(0, 16)}`, 'ok');
  } catch (err) {
    toast(`AI 剪辑执行失败: ${err.message}`, 'error');
  }
}

async function handleRenderMasterMp4(e) {
  const btn = e.currentTarget;
  const backend_engine = root.querySelector('#nle-engine-select')?.value || 'mlt_melt';
  btn.disabled = true;
  btn.textContent = `🎬 ${backend_engine} 渲染中...`;
  const banner = root.querySelector('#nle-export-banner');

  try {
    const pid = await ensureSavedProject();
    const res = await api.nle.render(pid, { resolution: '720p', backend_engine });

    const showReadyVideo = (url, usedEngine = backend_engine) => {
      const mediaUrl = toMediaUrl(url);
      if (!mediaUrl) return;
      banner.classList.remove('hidden');
      banner.innerHTML = `
        <div class="row-between">
          <span><strong>✓ 5轨主成片已通过 [${esc(usedEngine)}] 组件渲染完成</strong> <span class="small mono" style="color:#a7f3d0;">(H.264 + AAC + 关键帧 + 字幕)</span></span>
          <div class="btn-group">
            <a class="btn btn-xs btn-ok" href="${safeUrl(mediaUrl)}" target="_blank" rel="noopener">▶ 新窗口预览</a>
            <a class="btn btn-xs btn-primary" href="${safeUrl(mediaUrl)}" download>⬇️ 下载高清 MP4</a>
          </div>
        </div>
      `;
    };

    if (res.task_id) {
      if (stopRenderWatch) stopRenderWatch();
      stopRenderWatch = watchTask(api, res.task_id, {
        onProgress: (t) => {
          btn.textContent = `🎬 渲染中 ${Math.round(t.progress ?? 40)}%...`;
        },
        onDone: async (t) => {
          btn.disabled = false;
          btn.textContent = '🎬 合成导出高清 MP4';
          await selectProjectById(pid);
          showReadyVideo(
            t.result?.video_url || t.result?.render_output_path || activeProject?.render_output_path,
            t.result?.backend_engine || backend_engine
          );
          toast(`OmniCut 五轨成片已通过 ${backend_engine} 合成完成！`, 'ok');
        },
        onError: (err) => {
          btn.disabled = false;
          btn.textContent = '🎬 合成导出高清 MP4';
          toast(`渲染失败: ${err.message}`, 'error');
        },
      });
    } else {
      btn.disabled = false;
      btn.textContent = '🎬 合成导出高清 MP4';
      const outUrl = res.video_url || res.output_url || res.render_output_url || res.render_output_path || '';
      showReadyVideo(outUrl, res.backend_engine || backend_engine);
      await selectProjectById(pid);
      toast(`OmniCut 五轨高清 MP4 (${res.backend_engine || backend_engine}) 导出完成！`, 'ok');
    }
  } catch (err) {
    btn.disabled = false;
    btn.textContent = '🎬 合成导出高清 MP4';
    toast(`合成失败: ${err.message}`, 'error');
  }
}

async function handleExportJianyingZip(e) {
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.textContent = '打包剪映草稿中...';
  const banner = root.querySelector('#nle-export-banner');
  try {
    const pid = await ensureSavedProject();
    const res = await api.nle.exportJianying(pid);
    const rawPath = res.zip_path || res.jianying_zip_path || '';
    const zipUrl = toMediaUrl(res.zip_url || res.url || rawPath);
    banner.classList.remove('hidden');
    banner.innerHTML = `
      <div class="row-between">
        <span><strong>✓ pyJianYingDraft 多轨带关键帧剪映草稿已生成</strong></span>
        <div class="btn-group">
          ${zipUrl ? `<a class="btn btn-xs btn-ok" href="${safeUrl(zipUrl)}" download>⬇️ 下载剪映 .zip</a>` : ''}
          <button id="nle-banner-jy-install" type="button" class="btn btn-xs btn-primary">🖥️ Electron 一键直装本地剪映目录</button>
        </div>
      </div>
    `;
    banner.querySelector('#nle-banner-jy-install')?.addEventListener('click', async () => {
      const out = await getRuntime().installJianyingDraft({
        zipUrl,
        zipPath: rawPath,
        projectTitle: timeline.title || `OmniCut_${pid}`,
      });
      toast(out?.installed_dir ? `已直装至剪映目录: ${out.installed_dir}` : '已触发剪映草稿 .zip 下载', 'ok');
    });
    toast('已通过 pyJianYingDraft 导出含关键帧剪映草稿 (.zip)！', 'ok');
  } catch (err) {
    toast(`导出剪映草稿失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '📦 导出/直装剪映草稿 .zip';
  }
}

async function handleExportInterchange(e) {
  const btn = e.currentTarget;
  const target_format = root.querySelector('#nle-interchange-select').value;
  if (target_format === 'jianying') {
    return handleExportJianyingZip(e);
  }
  btn.disabled = true;
  btn.textContent = '导出工程中...';
  const banner = root.querySelector('#nle-export-banner');
  try {
    const pid = await ensureSavedProject();
    const res = await api.nle.exportInterchange(pid, { target_format });
    const fileUrl = toMediaUrl(res.download_url || res.url || res.file_url || res.file_path || res.path || '');
    const fname = res.filename || `omnicut_${pid}.${target_format}`;
    banner.classList.remove('hidden');
    banner.innerHTML = `
      <div class="row-between">
        <span><strong>✓ 已导出专业互通剪辑工程：${esc(fname)}</strong> <span class="small mono" style="color:#a7f3d0;">(${esc(
      target_format
    )})</span></span>
        ${fileUrl ? `<a class="btn btn-xs btn-ok" href="${safeUrl(fileUrl)}" download="${esc(fname)}">⬇️ 下载工程文件</a>` : ''}
      </div>
    `;
    toast(`已导出 ${target_format.toUpperCase()} 专业剪辑工程文件！`, 'ok');
  } catch (err) {
    toast(`导出互通工程失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '🔄 导出互通工程';
  }
}

/* ---------------- Bind All DOM & Keyboard Shortcuts ---------------- */
function bindEvents() {
  root.querySelector('#nle-project-select').addEventListener('change', (e) => {
    const id = Number(e.target.value);
    if (id) selectProjectById(id);
  });

  root.querySelector('#nle-btn-new').addEventListener('click', async () => {
    const aspect = root.querySelector('#nle-aspect-select').value;
    const title = getState().activeTopic || `OmniCut 多轨工程 ${new Date().toLocaleTimeString('zh-CN', { hour12: false })}`;
    try {
      const res = await api.nle.createProject({ title, aspect_ratio: aspect });
      const proj = res.project || res;
      toast(`已新建多轨剪辑工程 #${proj.id || ''}`, 'ok');
      await loadProjects(proj.id);
    } catch {
      timeline = buildStarterTimeline(aspect, title);
      syncCanvasDimensions();
      renderTimeline();
      renderInspector();
      drawCompositorFrame();
    }
  });

  root.querySelector('#nle-aspect-select').addEventListener('change', (e) => {
    pushUndoSnapshot();
    const asp = e.target.value;
    timeline.canvas.aspect_ratio = asp;
    if (asp === '9:16') {
      timeline.canvas.width = 720;
      timeline.canvas.height = 1280;
    } else if (asp === '3:4') {
      timeline.canvas.width = 720;
      timeline.canvas.height = 960;
    } else {
      timeline.canvas.width = 1280;
      timeline.canvas.height = 720;
    }
    syncCanvasDimensions();
    drawCompositorFrame();
  });

  root.querySelector('#nle-btn-undo').addEventListener('click', handleUndo);
  root.querySelector('#nle-btn-redo').addEventListener('click', handleRedo);
  root.querySelector('#nle-btn-save').addEventListener('click', async () => {
    try {
      await ensureSavedProject();
      toast('5 轨时间轴与关键帧已保存', 'ok');
    } catch (err) {
      toast(`保存失败: ${err.message}`, 'error');
    }
  });

  root.querySelector('#nle-btn-render').addEventListener('click', handleRenderMasterMp4);
  root.querySelector('#nle-btn-jianying').addEventListener('click', handleExportJianyingZip);
  root.querySelector('#nle-btn-export-interchange').addEventListener('click', handleExportInterchange);

  // AI Copilot
  root.querySelector('#nle-btn-ai-apply').addEventListener('click', () => {
    const prompt = root.querySelector('#nle-ai-input').value.trim();
    if (!prompt) {
      toast('请输入 AI 时间轴剪辑指令或点击右侧快捷按钮', 'warn');
      return;
    }
    runAiTimelineEdit('prompt', prompt);
  });
  root.querySelectorAll('[data-nle-ai-op]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const op = chip.dataset.nleAiOp;
      if (op === 'cinema_lut') {
        runAiTimelineEdit('apply_color_grade', '', { preset: 'cinema_teal_orange' });
      } else {
        runAiTimelineEdit(op);
      }
    });
  });

  // Bin tabs
  root.querySelectorAll('#nle-bin-tabs [data-btab]').forEach((b) => {
    b.addEventListener('click', () => {
      activeBinTab = b.dataset.btab;
      root.querySelectorAll('#nle-bin-tabs [data-btab]').forEach((x) => x.classList.toggle('active', x === b));
      renderBinPane();
    });
  });

  // Monitor & Transport
  root.querySelector('#nle-safezone-chk').addEventListener('change', (e) => {
    showSafeZone = e.target.checked;
    drawCompositorFrame();
  });
  root.querySelector('#nle-btn-play').addEventListener('click', togglePlay);
  root.querySelector('#nle-btn-start').addEventListener('click', () => {
    playheadSec = 0;
    drawCompositorFrame();
  });
  root.querySelector('#nle-btn-end').addEventListener('click', () => {
    playheadSec = timeline.duration_sec;
    drawCompositorFrame();
  });

  // Inspector & Timeline toolbar
  root.querySelector('#nle-btn-add-kf').addEventListener('click', handleAddKeyframeAtPlayhead);
  root.querySelector('#nle-btn-split').addEventListener('click', handleSplitAtPlayhead);
  root.querySelector('#nle-btn-del-clip').addEventListener('click', () => {
    const sel = getSelectedClip();
    if (!sel) return;
    pushUndoSnapshot();
    const arr = timeline.tracksMap[sel.trackId];
    const idx = arr.findIndex((c) => String(c.id) === String(sel.clip.id));
    if (idx !== -1) arr.splice(idx, 1);
    selectedClipRef = null;
    recomputeDuration(timeline);
    renderTimeline();
    renderInspector();
    drawCompositorFrame();
    toast('已删除选中片段', 'info', 1500);
  });

  root.querySelector('#nle-btn-add-sub').addEventListener('click', () => {
    addClipToTrack('T1', {
      id: uid('sub'),
      text: '输入新关键重点字幕 · 支持数字高亮',
      start_sec: Number(playheadSec.toFixed(2)),
      duration_sec: 3.5,
      y_pct: timeline.canvas.aspect_ratio === '9:16' ? 0.66 : 0.85,
      font_size: 34,
      highlight_color: '#ffb800',
      keyframes: [],
    });
  });

  root.querySelector('#nle-btn-add-fx').addEventListener('click', () => {
    const p = FX_PRESETS[0];
    addClipToTrack('FX', {
      id: uid('fx'),
      kind: p.kind,
      title: p.title,
      subtitle: p.subtitle,
      start_sec: Number(playheadSec.toFixed(2)),
      duration_sec: p.duration,
      transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
      keyframes: [
        { property: 'opacity', t_rel: 0, value: 0, easing: 'ease_out' },
        { property: 'opacity', t_rel: 0.35, value: 1, easing: 'ease_out' },
      ],
    });
  });

  root.querySelector('#nle-snap-chk').addEventListener('change', (e) => {
    snapEnabled = e.target.checked;
  });
  root.querySelector('#nle-zoom-range').addEventListener('input', (e) => {
    pxPerSec = Number(e.target.value || 44);
    renderTimeline();
    drawCompositorFrame();
  });

  if (!keyListenerBound) {
    keyListenerBound = true;
    window.addEventListener('keydown', (e) => {
      if (getState().activeView !== 'omnicut') return;
      const tag = (document.activeElement?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      }
    });
  }
}
