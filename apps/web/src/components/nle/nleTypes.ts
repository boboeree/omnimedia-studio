import type { NleClip, NleKeyframe, NleTrack } from '@/types/models';

export type NleEasingMode =
  | 'linear'
  | 'ease_in'
  | 'ease_out'
  | 'ease_in_out'
  | 'cubic_bezier'
  | 'spring_overshoot';

export type NleAnimatableProperty = 'x' | 'y' | 'scale' | 'rotation' | 'opacity';

export interface NleRichKeyframe extends NleKeyframe {
  id: string;
  property: NleAnimatableProperty | string;
  t: number;
  time_sec: number;
  value: number;
  easing: NleEasingMode | string;
  bezier?: number[];
}

export interface NleTransformState {
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
  border_radius?: number;
}

export interface NleRichClip extends NleClip {
  id: string;
  track_id: string;
  clip_type?: string;
  title: string;
  start_sec: number;
  duration_sec: number;
  end_sec?: number;
  in_sec?: number;
  out_sec?: number;
  speed?: number;
  src?: string;
  media_url?: string;
  storage_url?: string;
  thumbnail_url?: string;
  transition_in?: string;
  transition_sec?: number;
  transform?: NleTransformState;
  keyframes?: NleRichKeyframe[];
  has_keyframes?: boolean;
  text?: string;
  headline?: string;
  sub_text?: string;
  accent_color?: string;
  bg_color?: string;
  text_color?: string;
  highlight_color?: string;
  highlighted_keywords?: string[];
  y_pct?: number;
  gain?: number;
  waveform_peaks?: number[];
}

export interface NleRichTrack extends Omit<NleTrack, 'clips'> {
  id: string;
  name: string;
  kind?: string;
  type?: string;
  track_type: string;
  muted?: boolean;
  locked?: boolean;
  clips: NleRichClip[];
}

export interface NleBackendEngineSpec {
  id: 'mlt_melt' | 'ffmpeg_filtergraph' | 'moviepy' | string;
  name: string;
  short_label: string;
  version?: string;
  available?: boolean;
}

export interface NleInterchangeFormatSpec {
  id: 'jianying' | 'otio' | 'fcpxml' | 'kdenlive_mlt' | 'losslesscut' | 'opencut' | string;
  name: string;
  extension: string;
  engine?: string;
  target_apps?: string;
}

export interface NleMotionPresetSpec {
  id: string;
  name: string;
  category?: string;
  description?: string;
  target_tracks?: string[];
}

export interface NleTransitionSpec {
  id: string;
  name: string;
  default_sec?: number;
  description?: string;
}

export interface NleColorGradeSpec {
  id: string;
  name: string;
  description?: string;
  canvas_css_filter?: string;
  swatch?: string[];
}

export interface NleFxTemplateSpec {
  id: string;
  name: string;
  fx_type?: string;
  headline?: string;
  sub_text?: string;
  accent_color?: string;
  bg_color?: string;
  y_pct?: number;
  default_duration_sec?: number;
}

export interface NleCapabilitiesPayload {
  mlt_melt_version?: string;
  frei0r_plugins_count?: number;
  ffmpeg_version?: string;
  moviepy_version?: string;
  pyjianyingdraft_version?: string;
  pyscenedetect_version?: string;
  opentimelineio_version?: string;
  default_backend_engine?: string;
  backend_engines?: NleBackendEngineSpec[];
  interchange_formats?: NleInterchangeFormatSpec[];
  motion_presets?: NleMotionPresetSpec[];
  transitions?: NleTransitionSpec[];
  color_grades?: NleColorGradeSpec[];
  fx_templates?: NleFxTemplateSpec[];
}

export const FALLBACK_BACKEND_ENGINES: NleBackendEngineSpec[] = [
  { id: 'mlt_melt', name: 'MLT/melt C++ 内核', short_label: 'MLT/melt C++ 内核', available: true },
  { id: 'ffmpeg_filtergraph', name: 'FFmpeg 6.1 滤镜图', short_label: 'FFmpeg 6.1', available: true },
  { id: 'moviepy', name: 'MoviePy 2.2 复合图层', short_label: 'MoviePy 2.2', available: true },
];

export const FALLBACK_INTERCHANGE_FORMATS: NleInterchangeFormatSpec[] = [
  { id: 'jianying', name: '剪映专业版 / CapCut (.zip)', extension: '.zip' },
  { id: 'otio', name: 'OpenTimelineIO (.otio)', extension: '.otio' },
  { id: 'fcpxml', name: 'Final Cut / 达芬奇 (.fcpxml)', extension: '.fcpxml' },
  { id: 'kdenlive_mlt', name: 'Kdenlive / Shotcut (.mlt)', extension: '.mlt' },
  { id: 'losslesscut', name: 'LosslessCut (.llc)', extension: '.llc' },
  { id: 'opencut', name: 'OpenCut Web NLE (.opencut.json)', extension: '.opencut.json' },
];

export const FALLBACK_MOTION_PRESETS: NleMotionPresetSpec[] = [
  {
    id: 'ken_burns_push',
    name: '希区柯克缓推 (Ken Burns)',
    description: '1.00x 平滑推进至 1.12x，三次贝塞尔缓入缓出',
    target_tracks: ['V1', 'V2'],
  },
  {
    id: 'spring_pop_in',
    name: '弹簧卡点弹出 (Spring Pop)',
    description: '0.72x 欠阻尼弹簧回弹至 1.00x 并渐显入场',
    target_tracks: ['V1', 'V2', 'FX'],
  },
  {
    id: 'dramatic_zoom_punch',
    name: '黄金 3 秒急推 (Zoom Punch)',
    description: '0.35s 冲击放大至 1.16x 后缓落至 1.04x',
    target_tracks: ['V1'],
  },
  {
    id: 'slide_lower_third',
    name: '铭牌侧滑入场 (Lower-Third)',
    description: '从左侧带减速度滑入，片尾平滑退出',
    target_tracks: ['FX', 'V2'],
  },
  {
    id: 'floating_pip',
    name: '画中画呼吸悬浮 (Floating PiP)',
    description: '图表与角标轻微上下浮动',
    target_tracks: ['V2'],
  },
];

export const FALLBACK_TRANSITIONS: NleTransitionSpec[] = [
  { id: 'none', name: '硬切直连 (Hard Cut)', default_sec: 0 },
  { id: 'fade', name: '柔和叠化 (Cross Fade)', default_sec: 0.42 },
  { id: 'dissolve', name: '胶片溶解 (Film Dissolve)', default_sec: 0.48 },
  { id: 'wipeleft', name: '左划擦除 (Wipe Left)', default_sec: 0.36 },
  { id: 'slideup', name: '竖屏上推 (Slide Up)', default_sec: 0.35 },
  { id: 'circleopen', name: '圆环展开 (Circle Open)', default_sec: 0.45 },
];

export const FALLBACK_COLOR_GRADES: NleColorGradeSpec[] = [
  {
    id: 'clean_broadcast',
    name: '广播级原色 (Rec.709)',
    description: '通透自然标准广电直出',
    canvas_css_filter: 'contrast(1.02) saturate(1.03)',
    swatch: ['#15181E', '#E34D1C', '#F4F6F9'],
  },
  {
    id: 'cinema_teal_orange',
    name: '电影青橙调 (Teal & Orange)',
    description: '暗部沉稳冷青、高光温暖琥珀橙',
    canvas_css_filter: 'contrast(1.09) saturate(1.15) sepia(0.08)',
    swatch: ['#0F2C36', '#D9822B', '#F3E8D8'],
  },
  {
    id: 'docu_crisp',
    name: '纪录片高反差 (Docu Crisp)',
    description: '压低艳度强化金属质感与清晰度',
    canvas_css_filter: 'contrast(1.15) brightness(0.98) saturate(0.88)',
    swatch: ['#12151A', '#3B4654', '#E6ECF2'],
  },
  {
    id: 'warm_magazine',
    name: '暖调人文杂志 (Warm Editorial)',
    description: '柔和胶片暖白高光与微金暗部',
    canvas_css_filter: 'contrast(1.04) brightness(1.02) saturate(1.06) sepia(0.14)',
    swatch: ['#2B2118', '#C86428', '#FAF3E8'],
  },
  {
    id: 'cyber_cool',
    name: '极客冰川冷青 (Glacier Cool)',
    description: '冷调高锐度科技感调色',
    canvas_css_filter: 'contrast(1.08) saturate(0.95) hue-rotate(-6deg)',
    swatch: ['#0D1F2D', '#2A7F9E', '#E4F1F7'],
  },
];

export const FALLBACK_FX_TEMPLATES: NleFxTemplateSpec[] = [
  {
    id: 'lower_third_news',
    name: '新闻实证下三分之一铭牌',
    fx_type: 'lower_third',
    headline: '一线实测定量账单',
    sub_text: '同源证据包驱动 · 零套话核验',
    accent_color: '#E34D1C',
    bg_color: '#15181E',
    y_pct: 0.72,
    default_duration_sec: 4.0,
  },
  {
    id: 'metric_callout',
    name: '关键效率指标高亮角标',
    fx_type: 'metric_badge',
    headline: '交付耗时 -78.7% · 复利 +4.0x',
    sub_text: '五维定量对比样本均值',
    accent_color: '#0EA5E9',
    bg_color: '#0F172A',
    y_pct: 0.18,
    default_duration_sec: 3.6,
  },
  {
    id: 'chapter_ribbon',
    name: '章节导航条幅铭牌',
    fx_type: 'chapter_banner',
    headline: '核心章节：四步可复制 SOP',
    sub_text: '按步骤照抄落地的最小闭环',
    accent_color: '#10B981',
    bg_color: '#111827',
    y_pct: 0.14,
    default_duration_sec: 3.5,
  },
];
