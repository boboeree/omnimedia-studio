import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Download,
  ExternalLink,
  FolderOpen,
  Moon,
  Plus,
  Redo2,
  Save,
  Scissors,
  Sun,
  Undo2,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, asList } from '@/lib/api';
import { getRuntime, safeUrl, stripEmojis } from '@/lib/runtime';
import { useStudioStore } from '@/store/useStudioStore';
import type { HarvesterItem, NleProject } from '@/types/models';
import {
  DEFAULT_BEZIER_BY_EASING,
  buildMotionPresetKeyframes,
  clamp,
  computeTimelineDuration,
  normalizeTracksFromTimeline,
} from '@/components/nle/keyframeMath';
import { NleKeyframeInspector } from '@/components/nle/NleKeyframeInspector';
import { NlePreviewCanvas } from '@/components/nle/NlePreviewCanvas';
import {
  NleResourceBin,
  type NleCaptionPresetSpec,
} from '@/components/nle/NleResourceBin';
import { NleTimeline } from '@/components/nle/NleTimeline';
import {
  FALLBACK_BACKEND_ENGINES,
  FALLBACK_COLOR_GRADES,
  FALLBACK_FX_TEMPLATES,
  FALLBACK_INTERCHANGE_FORMATS,
  FALLBACK_MOTION_PRESETS,
  FALLBACK_TRANSITIONS,
  type NleAnimatableProperty,
  type NleCapabilitiesPayload,
  type NleEasingMode,
  type NleFxTemplateSpec,
  type NleRichClip,
  type NleRichKeyframe,
  type NleRichTrack,
} from '@/components/nle/nleTypes';

interface TimelineHistorySnapshot {
  tracks: NleRichTrack[];
  aspectRatio: string;
  colorGrade: string;
}

const MAX_UNDO_STEPS = 20;

const STARTER_TRACKS: NleRichTrack[] = normalizeTracksFromTimeline({
  tracks: [
    {
      id: 'V1',
      name: 'V1 主画面',
      track_type: 'video',
      clips: [
        {
          id: 'v1-hook',
          title: '黄金3秒开场吸睛主镜头',
          start_sec: 0,
          duration_sec: 3.2,
          keyframes: buildMotionPresetKeyframes('dramatic_zoom_punch', 3.2),
        },
        {
          id: 'v1-evidence',
          title: '核心实测数据对比画面',
          start_sec: 3.2,
          duration_sec: 6.4,
          transition_in: 'fade',
          transition_sec: 0.42,
          keyframes: buildMotionPresetKeyframes('ken_burns_push', 6.4),
        },
        {
          id: 'v1-outro',
          title: '四步闭环实操总结片尾',
          start_sec: 9.6,
          duration_sec: 4.4,
          transition_in: 'slideup',
          transition_sec: 0.35,
        },
      ],
    },
    {
      id: 'V2',
      name: 'V2 画中画',
      track_type: 'pip',
      clips: [
        {
          id: 'v2-chart',
          title: '五维效率对比图表画中画',
          start_sec: 3.5,
          duration_sec: 5.2,
          keyframes: buildMotionPresetKeyframes('spring_pop_in', 5.2),
        },
      ],
    },
    {
      id: 'FX',
      name: 'FX 花字贴片',
      track_type: 'fx',
      clips: [
        {
          id: 'fx-lt',
          title: '实测效率提升铭牌条',
          headline: '剪辑耗时直降 78% · 效率翻4倍',
          sub_text: '全流程实测核验 · 零废话干货',
          start_sec: 0.6,
          duration_sec: 4.0,
          keyframes: buildMotionPresetKeyframes('slide_lower_third', 4.0),
        },
      ],
    },
    {
      id: 'T1',
      name: 'T1 智能字幕',
      track_type: 'subtitle',
      clips: [
        {
          id: 't1-1',
          text: '先把真实耗时账本摊开看',
          start_sec: 0.2,
          duration_sec: 3.0,
          highlighted_keywords: ['账本'],
        },
        {
          id: 't1-2',
          text: '一套素材直接适配三端发布',
          start_sec: 3.4,
          duration_sec: 4.8,
          highlighted_keywords: ['三端'],
        },
      ],
    },
    {
      id: 'A1',
      name: 'A1 人声配音',
      track_type: 'voice',
      clips: [
        {
          id: 'a1-vo',
          title: '主讲高清口播人声轨',
          start_sec: 0,
          duration_sec: 14.0,
        },
      ],
    },
    {
      id: 'A2',
      name: 'A2 背景配乐',
      track_type: 'bgm',
      clips: [
        {
          id: 'a2-bgm',
          title: '自动闪避轻快氛围配乐',
          start_sec: 0,
          duration_sec: 14.0,
          gain: 0.18,
        },
      ],
    },
  ],
});

const OPENCUT_WORKSPACE_CSS = `
#view-omnicut.oc-workspace {
  --oc-bg: #FFFFFF;
  --oc-panel: #F8FAFC;
  --oc-surface: #FFFFFF;
  --oc-card: #FFFFFF;
  --oc-subtle: #F1F3F5;
  --oc-pill: #EFEFEF;
  --oc-hover: #F1F5F9;
  --oc-border: #E5E7EB;
  --oc-border-strong: #D1D5DB;
  --oc-fg: #111827;
  --oc-fg-secondary: #374151;
  --oc-muted: #6B7280;
  --oc-muted-light: #9CA3AF;
  --oc-primary: #0EA5E9;
  --oc-primary-strong: #0284C7;
  --oc-secondary: #E0F2FE;
  --oc-secondary-border: #BAE6FD;
  --oc-secondary-fg: #0284C7;
  --oc-input-bg: #FFFFFF;

  flex: 1;
  width: 100%;
  min-height: calc(100vh - 20px);
  background: var(--oc-bg) !important;
  color: var(--oc-fg) !important;
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
  font-family: Inter, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif;
}

#view-omnicut.oc-workspace.oc-dark {
  --oc-bg: #0D0D0F;
  --oc-panel: #18181B;
  --oc-surface: #1F1F23;
  --oc-card: #1F1F23;
  --oc-subtle: #242429;
  --oc-pill: #27272A;
  --oc-hover: #27272A;
  --oc-border: #2E2E33;
  --oc-border-strong: #3F3F46;
  --oc-fg: #F3F4F6;
  --oc-fg-secondary: #D1D5DB;
  --oc-muted: #9CA3AF;
  --oc-muted-light: #71717A;
  --oc-primary: #38BDF8;
  --oc-primary-strong: #38BDF8;
  --oc-secondary: rgba(14, 165, 233, 0.16);
  --oc-secondary-border: rgba(56, 189, 248, 0.34);
  --oc-secondary-fg: #38BDF8;
  --oc-input-bg: #141417;
}

#view-omnicut .oc-body-split {
  flex: 1;
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 0 8px 8px;
}

#view-omnicut .oc-upper-three-panels {
  display: grid;
  grid-template-columns: 292px minmax(0, 1fr) 276px;
  gap: 5px;
  height: 416px;
  min-height: 360px;
  min-width: 0;
  flex-shrink: 0;
}

@media (max-width: 1180px) {
  #view-omnicut .oc-upper-three-panels {
    grid-template-columns: 264px minmax(0, 1fr) 252px;
  }
}

#view-omnicut .oc-timeline-slot {
  flex: 1;
  min-height: 256px;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

#view-omnicut .oc-ghost-icon-btn:hover {
  background: var(--oc-hover) !important;
  color: var(--oc-fg) !important;
}

#view-omnicut .oc-rail-icon-btn:not(.is-active):hover {
  background: var(--oc-hover) !important;
  color: var(--oc-fg) !important;
}

#view-omnicut .oc-import-pill-btn:hover {
  background: var(--oc-hover) !important;
}

#view-omnicut .oc-media-card .oc-media-plus-btn,
#view-omnicut .oc-media-card .oc-media-pip-btn {
  opacity: 0;
  transform: scale(0.94);
  transition: opacity 120ms ease, transform 120ms ease;
}

#view-omnicut .oc-media-card:hover .oc-media-plus-btn,
#view-omnicut .oc-media-card:hover .oc-media-pip-btn,
#view-omnicut .oc-media-card:focus-within .oc-media-plus-btn,
#view-omnicut .oc-media-card:focus-within .oc-media-pip-btn {
  opacity: 1;
  transform: scale(1);
}

#view-omnicut .oc-thin-scroll {
  scrollbar-width: thin;
  scrollbar-color: var(--oc-border) transparent;
}

#view-omnicut .oc-thin-scroll::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}

#view-omnicut .oc-thin-scroll::-webkit-scrollbar-track {
  background: transparent;
}

#view-omnicut .oc-thin-scroll::-webkit-scrollbar-thumb {
  background: var(--oc-border);
  border-radius: 99px;
}
`;

function shortVer(ver: unknown, fallback: string): string {
  const s = String(ver || '').trim();
  if (!s) return fallback;
  const match = s.match(/\d+\.\d+(?:\.\d+)?/);
  return match ? match[0] : s.slice(0, 8);
}

const ENGINE_CN_LABELS: Record<string, string> = {
  mlt_melt: 'MLT 高清合成内核',
  ffmpeg_filtergraph: 'FFmpeg 快速渲染内核',
  moviepy: 'MoviePy 复合图层内核',
};

const FORMAT_CN_LABELS: Record<string, string> = {
  jianying: '剪映专业版草稿 (.zip)',
  fcpxml: 'Final Cut / 达芬奇 (.fcpxml)',
  otio: 'OpenTimelineIO (.otio)',
  kdenlive_mlt: 'Kdenlive 工程 (.mlt)',
  losslesscut: 'LosslessCut 切点 (.llc)',
  opencut: 'OpenCut 网页工程 (.json)',
};

/**
 * Exact OpenCut squircle/octagon logo mark with inner white square cutout
 * ported directly from `/tmp/opencut-classic/apps/web/public/logos/opencut/logo.svg`.
 */
function OpenCutLogoEmblem() {
  return (
    <div
      style={{
        width: 24,
        height: 24,
        borderRadius: 6,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        color: 'var(--oc-fg, #111827)',
        flexShrink: 0,
      }}
    >
      <svg width="20" height="20" viewBox="0 62.8 274.38 274.38" fill="none" aria-hidden="true">
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M274.38 143.178V256.823L194.013 337.19H80.3679L0 256.823V143.178L80.3679 62.8099H194.013L274.38 143.178ZM68.595 131.405V268.595H205.785V131.405H68.595Z"
          fill="currentColor"
        />
      </svg>
    </div>
  );
}

/**
 * OpenCut `TransitionTopIcon` export-arrow-from-box icon inside the blue Export button.
 */
function OpenCutExportIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M8 2.2V9.8M8 2.2L5.2 5M8 2.2L10.8 5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M3 9.5V12.2C3 12.918 3.582 13.5 4.3 13.5H11.7C12.418 13.5 13 12.918 13 12.2V9.5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function OmniCutPage() {
  const viewPayload = useStudioStore((s) => s.viewPayload);
  const syncVersion = useStudioStore((s) => s.syncVersion);
  const setActiveNleProjectId = useStudioStore((s) => s.setActiveNleProjectId);

  // Default Light Mode matching image.png; 1-click Sun/Moon toggle in top-right header
  const [isDark, setIsDark] = useState<boolean>(false);

  const [capabilities, setCapabilities] = useState<NleCapabilitiesPayload | null>(null);
  const [projects, setProjects] = useState<NleProject[]>([]);
  const [activeProject, setActiveProject] = useState<NleProject | null>(null);
  const [localDraftTitle, setLocalDraftTitle] = useState<string>('新视频剪辑草稿');
  const [isEditingName, setIsEditingName] = useState<boolean>(false);
  const [nameInput, setNameInput] = useState<string>('新视频剪辑草稿');

  const [libraryItems, setLibraryItems] = useState<HarvesterItem[]>([]);

  const [tracks, setTracks] = useState<NleRichTrack[]>(STARTER_TRACKS);
  const [aspectRatio, setAspectRatio] = useState<string>('9:16');
  const [colorGrade, setColorGrade] = useState<string>('clean_broadcast');
  const [selectedClipId, setSelectedClipId] = useState<string | null>(
    STARTER_TRACKS[0]?.clips[0]?.id || null,
  );

  const [historyPast, setHistoryPast] = useState<TimelineHistorySnapshot[]>([]);
  const [historyFuture, setHistoryFuture] = useState<TimelineHistorySnapshot[]>([]);

  const [playheadSec, setPlayheadSec] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [pxPerSec, setPxPerSec] = useState<number>(22);

  const [renderEngine, setRenderEngine] = useState<string>('mlt_melt');
  const [exportResolution, setExportResolution] = useState<'1080p' | '720p' | '2160p'>('1080p');
  const [exportFormat, setExportFormat] = useState<'mp4' | 'webm'>('mp4');
  const [includeAudio, setIncludeAudio] = useState<boolean>(true);
  const [interchangeFormat, setInterchangeFormat] = useState<string>('jianying');

  // Header Popovers
  const [openMenu, setOpenMenu] = useState<'project' | 'interchange' | 'export' | null>(null);

  const [busyOp, setBusyOp] = useState<string>('');
  const [saving, setSaving] = useState<boolean>(false);

  const nameInputRef = useRef<HTMLInputElement | null>(null);

  const durationSec = useMemo(() => computeTimelineDuration(tracks, 12), [tracks]);

  const currentProjectName = useMemo(() => {
    const raw = activeProject?.title ? stripEmojis(activeProject.title) : localDraftTitle;
    return raw.replace(/^OmniCut\s*/i, '').trim() || '新视频剪辑草稿';
  }, [activeProject?.title, localDraftTitle]);

  useEffect(() => {
    if (!isEditingName) {
      setNameInput(currentProjectName);
    }
  }, [currentProjectName, isEditingName]);

  const selectedClip = useMemo<NleRichClip | null>(() => {
    if (!selectedClipId) return null;
    for (const trk of tracks) {
      const found = trk.clips.find((c) => c.id === selectedClipId);
      if (found) return found;
    }
    return null;
  }, [selectedClipId, tracks]);

  const pushSnapshot = useCallback(
    (
      nextTracks: NleRichTrack[],
      nextAspect = aspectRatio,
      nextGrade = colorGrade,
    ) => {
      setHistoryPast((prev) => [
        ...prev.slice(-(MAX_UNDO_STEPS - 1)),
        { tracks, aspectRatio, colorGrade },
      ]);
      setHistoryFuture([]);
      setTracks(nextTracks);
      setAspectRatio(nextAspect);
      setColorGrade(nextGrade);
    },
    [aspectRatio, colorGrade, tracks],
  );

  const handleUndo = useCallback(() => {
    setHistoryPast((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setHistoryFuture((fut) => [
        { tracks, aspectRatio, colorGrade },
        ...fut.slice(0, MAX_UNDO_STEPS - 1),
      ]);
      setTracks(last.tracks);
      setAspectRatio(last.aspectRatio);
      setColorGrade(last.colorGrade);
      return prev.slice(0, -1);
    });
  }, [aspectRatio, colorGrade, tracks]);

  const handleRedo = useCallback(() => {
    setHistoryFuture((fut) => {
      if (fut.length === 0) return fut;
      const [first, ...rest] = fut;
      setHistoryPast((prev) => [
        ...prev.slice(-(MAX_UNDO_STEPS - 1)),
        { tracks, aspectRatio, colorGrade },
      ]);
      setTracks(first.tracks);
      setAspectRatio(first.aspectRatio);
      setColorGrade(first.colorGrade);
      return rest;
    });
  }, [aspectRatio, colorGrade, tracks]);

  const applyHydratedProject = useCallback(
    (proj: NleProject) => {
      setActiveProject(proj);
      setActiveNleProjectId(proj.id);
      const tl = (proj.timeline || {}) as Record<string, unknown>;
      const normTracks = normalizeTracksFromTimeline(tl);
      const hasAnyClips = normTracks.some((t) => t.clips.length > 0);
      const effectiveTracks = hasAnyClips ? normTracks : STARTER_TRACKS;
      setTracks(effectiveTracks);

      const ratio = String(
        proj.aspect_ratio ||
          (tl.canvas as Record<string, unknown> | undefined)?.aspect_ratio ||
          tl.aspect_ratio ||
          '9:16',
      );
      setAspectRatio(ratio);

      const preset = String(
        (proj as Record<string, unknown>).color_grade_preset ||
          tl.color_grade_preset ||
          'clean_broadcast',
      );
      setColorGrade(preset);

      const firstV1 = effectiveTracks[0]?.clips[0] || null;
      setSelectedClipId(firstV1 ? firstV1.id : null);
      setPlayheadSec(0);
      setIsPlaying(false);
      setHistoryPast([]);
      setHistoryFuture([]);

      const dur = computeTimelineDuration(effectiveTracks, 12);
      setPxPerSec(clamp(Math.round(880 / Math.max(15, dur)), 10, 46));
    },
    [setActiveNleProjectId],
  );

  const loadProjectDetail = useCallback(
    async (projectId: string | number) => {
      try {
        const res = await api.nle.getProject(projectId);
        const proj: NleProject | null = (res?.project || res) ?? null;
        if (proj && proj.id !== undefined) {
          applyHydratedProject(proj);
        }
      } catch (err) {
        toast.error(`加载剪辑草稿失败：${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [applyHydratedProject],
  );

  const loadInitialNleStudio = useCallback(
    async (preferredProjectId?: string | number) => {
      const [capRes, projListRes, harvRes, extRes] = await Promise.all([
        api.nle.capabilities().catch(() => null),
        api.nle.projects(30).catch(() => []),
        api.harvester.library({ limit: 14 }).catch(() => []),
        api.extractor.assets({ limit: 10 }).catch(() => []),
      ]);

      if (capRes && typeof capRes === 'object') {
        const capObj = capRes as NleCapabilitiesPayload;
        setCapabilities(capObj);
        if (capObj.default_backend_engine) {
          setRenderEngine(capObj.default_backend_engine);
        }
      }

      const harvList = asList<HarvesterItem>(harvRes);
      const extList = asList<Record<string, unknown>>(extRes).map((a) => ({
        id: (a.id as string | number) || 'asset',
        title: stripEmojis(a.title || '去水印精修素材'),
        platform: String(a.platform || 'asset'),
        file_url: String(a.cleaned_url || a.file_url || ''),
        thumbnail_url: String(a.thumbnail_url || ''),
        duration_sec: Number(a.duration_sec || 5),
      }));
      setLibraryItems([...harvList, ...extList]);

      const pList = asList<NleProject>(projListRes);
      setProjects(pList);

      const targetId = preferredProjectId ?? viewPayload?.project_id ?? pList[0]?.id;
      if (targetId !== undefined && targetId !== null) {
        await loadProjectDetail(targetId);
      }
    },
    [loadProjectDetail, viewPayload?.project_id],
  );

  useEffect(() => {
    void loadInitialNleStudio();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (syncVersion > 0) {
      const targetId = useStudioStore.getState().activeNleProjectId ?? activeProject?.id;
      void loadInitialNleStudio(targetId ?? undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncVersion]);

  useEffect(() => {
    if (viewPayload?.project_id && String(viewPayload.project_id) !== String(activeProject?.id)) {
      void loadProjectDetail(String(viewPayload.project_id));
    }
  }, [activeProject?.id, loadProjectDetail, viewPayload?.project_id]);

  const capabilityBadges = useMemo(() => {
    const mltVer = shortVer(capabilities?.mlt_melt_version, '7.22');
    const frei0rCnt = capabilities?.frei0r_plugins_count ?? 91;
    const ffmpegVer = shortVer(capabilities?.ffmpeg_version, '6.1');
    const moviepyVer = shortVer(capabilities?.moviepy_version, '2.2');
    const pyjyVer = shortVer(capabilities?.pyjianyingdraft_version, '0.3');
    const sceneVer = shortVer(capabilities?.pyscenedetect_version, '0.7');
    const otioVer = shortVer(capabilities?.opentimelineio_version, '0.18');
    return [
      `MLT ${mltVer}`,
      `frei0r (${frei0rCnt})`,
      `FFmpeg ${ffmpegVer}`,
      `MoviePy ${moviepyVer}`,
      `剪映草稿 ${pyjyVer}`,
      `智能切镜 ${sceneVer}`,
      `OTIO ${otioVer}`,
    ];
  }, [capabilities]);

  const backendEngines = capabilities?.backend_engines?.length
    ? capabilities.backend_engines
    : FALLBACK_BACKEND_ENGINES;
  const interchangeFormats = capabilities?.interchange_formats?.length
    ? capabilities.interchange_formats
    : FALLBACK_INTERCHANGE_FORMATS;
  const motionPresets = capabilities?.motion_presets?.length
    ? capabilities.motion_presets
    : FALLBACK_MOTION_PRESETS;
  const transitions = capabilities?.transitions?.length
    ? capabilities.transitions
    : FALLBACK_TRANSITIONS;
  const colorGrades = capabilities?.color_grades?.length
    ? capabilities.color_grades
    : FALLBACK_COLOR_GRADES;
  const fxTemplates = capabilities?.fx_templates?.length
    ? capabilities.fx_templates
    : FALLBACK_FX_TEMPLATES;

  const activeColorGradeSpec = useMemo(
    () => colorGrades.find((g) => g.id === colorGrade) || colorGrades[0],
    [colorGrade, colorGrades],
  );

  const renderedVideoUrl = useMemo(() => {
    if (!activeProject) return '';
    const raw = activeProject as Record<string, unknown>;
    return String(
      raw.render_output_url ||
        raw.output_video_url ||
        activeProject.output_url ||
        raw.video_url ||
        '',
    );
  }, [activeProject]);

  const buildTimelinePayload = useCallback(
    (
      overrideTracks = tracks,
      overrideAspect = aspectRatio,
      overrideGrade = colorGrade,
    ) => ({
      ...(activeProject?.timeline || {}),
      aspect_ratio: overrideAspect,
      color_grade_preset: overrideGrade,
      canvas: {
        aspect_ratio: overrideAspect,
        width: overrideAspect === '9:16' ? 1080 : 1920,
        height: overrideAspect === '9:16' ? 1920 : 1080,
        fps: 30,
      },
      tracks: overrideTracks,
    }),
    [activeProject?.timeline, aspectRatio, colorGrade, tracks],
  );

  const ensureSavedProject = useCallback(async (): Promise<NleProject | null> => {
    if (activeProject?.id !== undefined) {
      return activeProject;
    }
    const createdRes = await api.nle.createProject({
      title: currentProjectName,
      aspect_ratio: aspectRatio,
    });
    const proj: NleProject | null = (createdRes?.project || createdRes) ?? null;
    if (proj?.id !== undefined) {
      setActiveProject(proj);
      setActiveNleProjectId(proj.id);
      const listRes = await api.nle.projects(30).catch(() => []);
      setProjects(asList<NleProject>(listRes));
      return proj;
    }
    return null;
  }, [activeProject, aspectRatio, currentProjectName, setActiveNleProjectId]);

  const handleSaveProjectName = async () => {
    setIsEditingName(false);
    const trimmed = stripEmojis(nameInput).trim();
    if (!trimmed || trimmed === currentProjectName) {
      setNameInput(currentProjectName);
      return;
    }
    setLocalDraftTitle(trimmed);
    if (activeProject?.id !== undefined) {
      try {
        const res = await api.nle.saveProject(activeProject.id, {
          title: trimmed,
          aspect_ratio: aspectRatio,
          color_grade_preset: colorGrade,
          timeline: buildTimelinePayload(),
        });
        const proj: NleProject | null = (res?.project || res) ?? null;
        if (proj) setActiveProject(proj);
        const listRes = await api.nle.projects(30).catch(() => []);
        setProjects(asList<NleProject>(listRes));
        toast.success('已更新草稿名称');
      } catch {
        // local title still updated gracefully
      }
    }
  };

  const handleSaveTimeline = async () => {
    setSaving(true);
    try {
      const targetProj = await ensureSavedProject();
      if (!targetProj?.id) {
        toast.info('当前时间轴草稿已在本地保存');
        return;
      }
      const res = await api.nle.saveProject(targetProj.id, {
        title: currentProjectName,
        aspect_ratio: aspectRatio,
        color_grade_preset: colorGrade,
        timeline: buildTimelinePayload(),
      });
      const proj: NleProject | null = (res?.project || res) ?? null;
      if (proj) setActiveProject(proj);
      toast.success('时间轴草稿与关键帧已保存');
    } catch (err) {
      toast.error(`保存草稿失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSaving(false);
    }
  };

  const handleCreateNewProject = async () => {
    setBusyOp('create');
    setOpenMenu(null);
    try {
      const nextTitle = `视频剪辑草稿 ${projects.length + 1}`;
      const res = await api.nle.createProject({
        title: nextTitle,
        aspect_ratio: aspectRatio,
      });
      const proj: NleProject | null = (res?.project || res) ?? null;
      if (proj?.id !== undefined) {
        const listRes = await api.nle.projects(30).catch(() => []);
        setProjects(asList<NleProject>(listRes));
        await loadProjectDetail(proj.id);
        toast.success('已新建视频剪辑草稿');
      }
    } catch (err) {
      toast.error(`新建草稿失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyOp('');
    }
  };

  const handleAiCopilotOperation = async (
    op: 'auto_scene_cut' | 'auto_keyframes' | 'auto_transitions' | 'cinema_teal_orange',
  ) => {
    if (op === 'cinema_teal_orange') {
      pushSnapshot(tracks, aspectRatio, 'cinema_teal_orange');
    }
    if (!activeProject?.id) {
      if (op === 'auto_keyframes') {
        const next = tracks.map((trk) =>
          trk.id !== 'V1'
            ? trk
            : {
                ...trk,
                clips: trk.clips.map((c, idx) => ({
                  ...c,
                  keyframes: buildMotionPresetKeyframes(
                    idx === 0 ? 'dramatic_zoom_punch' : 'ken_burns_push',
                    c.duration_sec,
                  ),
                  has_keyframes: true,
                })),
              },
        );
        pushSnapshot(next);
        toast.success('已为主轨道镜头自动生成运镜关键帧');
      } else if (op === 'auto_transitions') {
        const next = tracks.map((trk) =>
          trk.id !== 'V1'
            ? trk
            : {
                ...trk,
                clips: trk.clips.map((c, idx) =>
                  idx === 0
                    ? c
                    : {
                        ...c,
                        transition_in: idx % 2 === 1 ? 'fade' : 'slideup',
                        transition_sec: 0.4,
                      },
                ),
              },
        );
        pushSnapshot(next);
        toast.success('已为镜头衔接处批量匹配转场');
      } else if (op === 'cinema_teal_orange') {
        toast.success('已套用电影感青橙滤镜');
      }
      return;
    }

    setBusyOp(op);
    try {
      let res: Record<string, unknown>;
      if (op === 'auto_scene_cut') {
        res = await api.nle.autoSceneCut(activeProject.id, {
          clip_id: selectedClip?.track_id === 'V1' ? selectedClip.id : undefined,
          threshold: 27.0,
        });
      } else if (op === 'cinema_teal_orange') {
        res = await api.nle.aiEdit(activeProject.id, {
          operation: 'apply_color_grade',
          params: { preset: 'cinema_teal_orange' },
        });
      } else {
        res = await api.nle.aiEdit(activeProject.id, { operation: op });
      }
      const proj = (res?.project || res) as NleProject | undefined;
      if (proj?.timeline) {
        const norm = normalizeTracksFromTimeline(proj.timeline);
        pushSnapshot(
          norm,
          String(proj.aspect_ratio || aspectRatio),
          op === 'cinema_teal_orange'
            ? 'cinema_teal_orange'
            : String((proj as Record<string, unknown>).color_grade_preset || colorGrade),
        );
        setActiveProject(proj);
      }
      const msgMap: Record<typeof op, string> = {
        auto_scene_cut: '已完成智能镜头切分并同步至主视频轨',
        auto_keyframes: '已批量添加平滑推拉关键帧',
        auto_transitions: '已为镜头交界批量匹配自然转场',
        cinema_teal_orange: '已切换为青橙电影调色滤镜',
      };
      toast.success(msgMap[op]);
    } catch (err) {
      toast.error(`智能剪辑操作失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyOp('');
    }
  };

  const handleRenderMp4 = async () => {
    setBusyOp('render');
    try {
      const targetProj = await ensureSavedProject();
      if (!targetProj?.id) {
        toast.error('请先新建一个视频草稿再导出');
        return;
      }

      await api.nle
        .saveProject(targetProj.id, {
          title: currentProjectName,
          aspect_ratio: aspectRatio,
          color_grade_preset: colorGrade,
          timeline: buildTimelinePayload(),
        })
        .catch(() => null);

      const res = await api.nle.render(targetProj.id, {
        resolution: exportResolution === '1080p' ? '1080p' : exportResolution === '2160p' ? '1080p' : '720p',
        format: exportFormat,
        include_audio: includeAudio,
        backend_engine: renderEngine,
      });
      const proj: NleProject = (res?.project || res) as NleProject;
      if (proj) setActiveProject((prev) => ({ ...(prev || {}), ...proj }));
      const engineName =
        ENGINE_CN_LABELS[renderEngine] ||
        backendEngines.find((e) => e.id === renderEngine)?.short_label ||
        renderEngine;
      toast.success(`成片视频导出完成（${stripEmojis(engineName)}）`);
      setOpenMenu(null);
    } catch (err) {
      toast.error(`导出视频失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyOp('');
    }
  };

  const handleExportInterchange = async (targetFmt = interchangeFormat) => {
    setInterchangeFormat(targetFmt);
    setOpenMenu(null);
    setBusyOp('interchange');
    try {
      const targetProj = await ensureSavedProject();
      if (!targetProj?.id) {
        toast.error('请先新建一个视频草稿');
        return;
      }

      await api.nle
        .saveProject(targetProj.id, {
          title: currentProjectName,
          aspect_ratio: aspectRatio,
          color_grade_preset: colorGrade,
          timeline: buildTimelinePayload(),
        })
        .catch(() => null);

      const res = await api.nle.exportInterchange(targetProj.id, {
        target_format: targetFmt,
      });
      const fileUrl = String(
        res?.file_url || res?.download_url || res?.zip_url || res?.url || '',
      );

      if (targetFmt === 'jianying' && fileUrl) {
        await getRuntime().installJianyingDraft({
          zipUrl: fileUrl,
          zipPath: String(res?.zip_path || res?.file_path || ''),
          projectTitle: stripEmojis(currentProjectName || '剪映草稿'),
        });
      } else if (fileUrl && typeof document !== 'undefined') {
        const spec = interchangeFormats.find((f) => f.id === targetFmt);
        const ext = spec?.extension || '.json';
        const a = document.createElement('a');
        a.href = safeUrl(fileUrl);
        a.download = `${stripEmojis(currentProjectName || '视频草稿')}${ext}`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }

      const labelCn = FORMAT_CN_LABELS[targetFmt] || targetFmt;
      toast.success(`已导出：${labelCn}`);
    } catch (err) {
      toast.error(`导出草稿失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyOp('');
    }
  };

  const handleUpdateClip = useCallback(
    (clipId: string, updater: (prev: NleRichClip) => NleRichClip) => {
      const next = tracks.map((trk) => ({
        ...trk,
        clips: trk.clips.map((c) => (c.id === clipId ? updater(c) : c)),
      }));
      pushSnapshot(next);
    },
    [pushSnapshot, tracks],
  );

  const handleMoveOrTrimClip = useCallback(
    (clipId: string, nextStartSec: number, nextDurationSec: number) => {
      setTracks((prev) =>
        prev.map((trk) => ({
          ...trk,
          clips: trk.clips.map((c) =>
            c.id === clipId
              ? {
                  ...c,
                  start_sec: nextStartSec,
                  duration_sec: nextDurationSec,
                  end_sec: Math.round((nextStartSec + nextDurationSec) * 100) / 100,
                }
              : c,
          ),
        })),
      );
    },
    [],
  );

  const handleAddKeyframe = useCallback(
    (
      clipId: string,
      prop: NleAnimatableProperty,
      relTimeSec: number,
      value: number,
      easing: NleEasingMode,
    ) => {
      handleUpdateClip(clipId, (prev) => {
        const existing = Array.isArray(prev.keyframes) ? prev.keyframes : [];
        const filtered = existing.filter(
          (k) => !(k.property === prop && Math.abs(k.t - relTimeSec) < 0.04),
        );
        const newKf: NleRichKeyframe = {
          id: `kf_${prop}_${Date.now().toString(36)}`,
          property: prop,
          t: relTimeSec,
          time_sec: relTimeSec,
          value: Math.round(value * 1000) / 1000,
          easing,
          bezier: [...(DEFAULT_BEZIER_BY_EASING[easing] || DEFAULT_BEZIER_BY_EASING.ease_in_out)],
        };
        const merged = [...filtered, newKf].sort((a, b) => a.t - b.t);
        return {
          ...prev,
          keyframes: merged,
          has_keyframes: true,
        };
      });
      toast.success(`已添加关键帧 (+${relTimeSec.toFixed(2)}s)`);
    },
    [handleUpdateClip],
  );

  const handleDeleteKeyframe = useCallback(
    (clipId: string, keyframeId: string) => {
      handleUpdateClip(clipId, (prev) => {
        const nextKfs = (prev.keyframes || []).filter((k) => k.id !== keyframeId);
        return {
          ...prev,
          keyframes: nextKfs,
          has_keyframes: nextKfs.length > 0,
        };
      });
    },
    [handleUpdateClip],
  );

  const handleSplitAtPlayhead = useCallback(() => {
    let targetTrackId = selectedClip?.track_id || 'V1';
    let targetClip =
      selectedClip &&
      playheadSec > selectedClip.start_sec + 0.15 &&
      playheadSec < selectedClip.start_sec + selectedClip.duration_sec - 0.15
        ? selectedClip
        : null;

    if (!targetClip) {
      for (const trk of tracks) {
        const hit = trk.clips.find(
          (c) =>
            playheadSec > c.start_sec + 0.15 &&
            playheadSec < c.start_sec + c.duration_sec - 0.15,
        );
        if (hit) {
          targetClip = hit;
          targetTrackId = trk.id;
          break;
        }
      }
    }

    if (!targetClip) {
      toast.error('请先将蓝色播放头移动到需要分割的片段中间');
      return;
    }

    const leftDur = Math.round((playheadSec - targetClip.start_sec) * 100) / 100;
    const rightDur = Math.round((targetClip.duration_sec - leftDur) * 100) / 100;
    const spd = targetClip.speed || 1;
    const baseIn = targetClip.in_sec || 0;

    const leftClip: NleRichClip = {
      ...targetClip,
      duration_sec: leftDur,
      end_sec: Math.round((targetClip.start_sec + leftDur) * 100) / 100,
      out_sec: Math.round((baseIn + leftDur * spd) * 100) / 100,
    };

    const rightClip: NleRichClip = {
      ...targetClip,
      id: `${targetClip.id}_sp_${Date.now().toString(36).slice(-4)}`,
      title: `${stripEmojis(targetClip.title).slice(0, 18)} (后段)`,
      start_sec: Math.round((targetClip.start_sec + leftDur) * 100) / 100,
      duration_sec: rightDur,
      end_sec: Math.round((targetClip.start_sec + leftDur + rightDur) * 100) / 100,
      in_sec: Math.round((baseIn + leftDur * spd) * 100) / 100,
    };

    const next = tracks.map((trk) => {
      if (trk.id !== targetTrackId) return trk;
      const idx = trk.clips.findIndex((c) => c.id === targetClip?.id);
      if (idx < 0) return trk;
      const copy = [...trk.clips];
      copy.splice(idx, 1, leftClip, rightClip);
      return { ...trk, clips: copy };
    });

    pushSnapshot(next);
    setSelectedClipId(rightClip.id);
    toast.success('已在当前播放头位置分割片段');
  }, [playheadSec, pushSnapshot, selectedClip, tracks]);

  const handleDeleteSelectedClip = useCallback(() => {
    if (!selectedClipId) return;
    const next = tracks.map((trk) => ({
      ...trk,
      clips: trk.clips.filter((c) => c.id !== selectedClipId),
    }));
    pushSnapshot(next);
    setSelectedClipId(null);
    toast.success('已删除选中片段（按 Ctrl+Z 可撤销）');
  }, [pushSnapshot, selectedClipId, tracks]);

  // Keyboard shortcuts: Space (play/pause), Ctrl+B (Split), Delete (Remove clip), Ctrl+Z / Ctrl+Shift+Z (Undo/Redo)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase() || '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((v) => !v);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        handleSplitAtPlayhead();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedClipId) {
          e.preventDefault();
          handleDeleteSelectedClip();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleDeleteSelectedClip, handleRedo, handleSplitAtPlayhead, handleUndo, selectedClipId]);

  const handleInsertMediaClip = useCallback(
    (item: HarvesterItem, targetTrack: 'V1' | 'V2') => {
      const dur = Math.max(2.5, Math.min(10, Number(item.duration_sec || 4)));
      const newClip: NleRichClip = {
        id: `clip_${targetTrack.toLowerCase()}_${Date.now().toString(36)}`,
        track_id: targetTrack,
        title: stripEmojis(item.title || '新增视频镜头'),
        start_sec: Math.round(playheadSec * 100) / 100,
        duration_sec: dur,
        end_sec: Math.round((playheadSec + dur) * 100) / 100,
        media_url: String(item.file_url || item.source_url || ''),
        src: String(item.file_url || item.source_url || ''),
        thumbnail_url: String(item.thumbnail_url || ''),
        keyframes:
          targetTrack === 'V2'
            ? buildMotionPresetKeyframes('spring_pop_in', dur)
            : buildMotionPresetKeyframes('ken_burns_push', dur),
        has_keyframes: true,
      };
      const next = tracks.map((trk) =>
        trk.id === targetTrack
          ? { ...trk, clips: [...trk.clips, newClip].sort((a, b) => a.start_sec - b.start_sec) }
          : trk,
      );
      pushSnapshot(next);
      setSelectedClipId(newClip.id);
      toast.success(`已添加到${targetTrack === 'V2' ? '画中画副轨' : '主视频轨'}`);
    },
    [playheadSec, pushSnapshot, tracks],
  );

  const handleInsertFxTemplate = useCallback(
    (tpl: NleFxTemplateSpec) => {
      const dur = Number(tpl.default_duration_sec || 4.0);
      const fxClip: NleRichClip = {
        id: `fx_${Date.now().toString(36)}`,
        track_id: 'FX',
        clip_type: tpl.fx_type || 'lower_third',
        title: stripEmojis(tpl.name),
        headline: stripEmojis(tpl.headline || tpl.name),
        sub_text: stripEmojis(tpl.sub_text || ''),
        accent_color: tpl.accent_color || '#0EA5E9',
        bg_color: tpl.bg_color || '#111827',
        y_pct: tpl.y_pct ?? 0.72,
        start_sec: Math.round(playheadSec * 100) / 100,
        duration_sec: dur,
        keyframes: buildMotionPresetKeyframes('slide_lower_third', dur),
        has_keyframes: true,
      };
      const next = tracks.map((trk) =>
        trk.id === 'FX'
          ? { ...trk, clips: [...trk.clips, fxClip].sort((a, b) => a.start_sec - b.start_sec) }
          : trk,
      );
      pushSnapshot(next);
      setSelectedClipId(fxClip.id);
      toast.success('已在当前播放头添加花字标题');
    },
    [playheadSec, pushSnapshot, tracks],
  );

  const handleInsertSubtitleCue = useCallback(() => {
    const subClip: NleRichClip = {
      id: `t1_${Date.now().toString(36)}`,
      track_id: 'T1',
      clip_type: 'subtitle',
      title: '新增重点字幕',
      text: '点击右侧属性面板编辑字幕内容',
      start_sec: Math.round(playheadSec * 100) / 100,
      duration_sec: 3.0,
      highlighted_keywords: ['编辑字幕'],
    };
    const next = tracks.map((trk) =>
      trk.id === 'T1'
        ? { ...trk, clips: [...trk.clips, subClip].sort((a, b) => a.start_sec - b.start_sec) }
        : trk,
    );
    pushSnapshot(next);
    setSelectedClipId(subClip.id);
    toast.success('已在字幕轨新增字幕片段');
  }, [playheadSec, pushSnapshot, tracks]);

  const handleApplyCaptionPreset = useCallback(
    (preset: NleCaptionPresetSpec) => {
      if (selectedClip?.track_id === 'T1') {
        handleUpdateClip(selectedClip.id, (prev) => ({
          ...prev,
          text_color: preset.textColor,
          highlight_color: preset.highlightColor,
          bg_color: preset.bgColor,
          y_pct: preset.yPct,
          highlighted_keywords:
            prev.highlighted_keywords && prev.highlighted_keywords.length > 0
              ? prev.highlighted_keywords
              : [preset.sampleHighlight],
        }));
        toast.success(`已套用字幕样式：${preset.name}`);
        return;
      }

      const subClip: NleRichClip = {
        id: `t1_${Date.now().toString(36)}`,
        track_id: 'T1',
        clip_type: 'subtitle',
        title: preset.sampleText,
        text: preset.sampleText,
        start_sec: Math.round(playheadSec * 100) / 100,
        duration_sec: 3.2,
        text_color: preset.textColor,
        highlight_color: preset.highlightColor,
        bg_color: preset.bgColor,
        y_pct: preset.yPct,
        highlighted_keywords: [preset.sampleHighlight],
      };
      const next = tracks.map((trk) =>
        trk.id === 'T1'
          ? { ...trk, clips: [...trk.clips, subClip].sort((a, b) => a.start_sec - b.start_sec) }
          : trk,
      );
      pushSnapshot(next);
      setSelectedClipId(subClip.id);
      toast.success(`已插入「${preset.name}」字幕`);
    },
    [handleUpdateClip, playheadSec, pushSnapshot, selectedClip, tracks],
  );

  const handleApplyMotionPreset = useCallback(
    (presetId: string) => {
      const target = selectedClip || tracks[0]?.clips[0];
      if (!target) {
        toast.error('请先在时间轴选中一个视频或花字片段');
        return;
      }
      handleUpdateClip(target.id, (prev) => ({
        ...prev,
        keyframes: buildMotionPresetKeyframes(presetId, prev.duration_sec),
        has_keyframes: true,
      }));
      toast.success('已套用关键帧运镜效果');
    },
    [handleUpdateClip, selectedClip, tracks],
  );

  const handleApplyTransition = useCallback(
    (transitionId: string) => {
      const target =
        selectedClip?.track_id === 'V1'
          ? selectedClip
          : tracks[0]?.clips[1] || tracks[0]?.clips[0];
      if (!target) return;
      const spec = transitions.find((t) => t.id === transitionId);
      handleUpdateClip(target.id, (prev) => ({
        ...prev,
        transition_in: transitionId,
        transition_sec: transitionId === 'none' ? 0 : Number(spec?.default_sec || 0.4),
      }));
      const cleanName = stripEmojis(spec?.name || transitionId).replace(/\s*\([^)]*\)/g, '');
      toast.success(`已设置转场：${cleanName}`);
    },
    [handleUpdateClip, selectedClip, tracks, transitions],
  );

  return (
    <section
      id="view-omnicut"
      data-oc-theme={isDark ? 'dark' : 'light'}
      className={isDark ? 'oc-workspace oc-dark' : 'oc-workspace'}
      aria-label="视频剪辑工作台"
      onClick={() => {
        if (openMenu) setOpenMenu(null);
      }}
    >
      <style>{OPENCUT_WORKSPACE_CSS}</style>

      {/* Exact OpenCut 48px Top Header (#FFFFFF in Light Mode, #0D0D0F in Dark Mode) */}
      <header
        style={{
          height: 48,
          flexShrink: 0,
          padding: '0 12px',
          background: 'var(--oc-bg, #FFFFFF)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          userSelect: 'none',
        }}
      >
        {/* Left: OpenCut Squircle Logo + Editable Project Name + 新建草稿 + 画幅比例 + Undo/Redo */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
          {/* OpenCut Squircle Emblem + Project Switcher Menu */}
          <div
            style={{ position: 'relative', display: 'flex', alignItems: 'center' }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              title="切换剪辑草稿或管理工程"
              aria-label="草稿工程菜单"
              onClick={() => setOpenMenu((m) => (m === 'project' ? null : 'project'))}
              className="oc-ghost-icon-btn"
              style={{
                appearance: 'none',
                width: 30,
                height: 30,
                borderRadius: 7,
                border: 'none',
                background: openMenu === 'project' ? 'var(--oc-hover, #F1F5F9)' : 'transparent',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                padding: 0,
              }}
            >
              <OpenCutLogoEmblem />
            </button>

            {openMenu === 'project' ? (
              <div
                style={{
                  position: 'absolute',
                  top: 36,
                  left: 0,
                  zIndex: 120,
                  width: 248,
                  background: 'var(--oc-surface, #FFFFFF)',
                  border: '1px solid var(--oc-border, #E5E7EB)',
                  borderRadius: 10,
                  boxShadow: '0 12px 32px rgba(15, 23, 42, 0.12)',
                  padding: 6,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 3,
                }}
              >
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    color: 'var(--oc-muted, #6B7280)',
                    padding: '4px 8px 2px',
                  }}
                >
                  最近视频剪辑草稿
                </div>

                <div
                  className="oc-thin-scroll"
                  style={{
                    maxHeight: 168,
                    overflowY: 'auto',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 2,
                  }}
                >
                  {projects.length === 0 ? (
                    <div
                      style={{
                        fontSize: 11.5,
                        color: 'var(--oc-muted, #6B7280)',
                        padding: '6px 8px',
                      }}
                    >
                      当前使用本地草稿，点击保存即可入库
                    </div>
                  ) : (
                    projects.map((p) => {
                      const isCurr = String(activeProject?.id) === String(p.id);
                      const cleanTitle = stripEmojis(p.title || `草稿 #${p.id}`).replace(
                        /^OmniCut\s*/i,
                        '',
                      );
                      return (
                        <button
                          key={String(p.id)}
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            void loadProjectDetail(p.id);
                          }}
                          style={{
                            appearance: 'none',
                            border: 'none',
                            borderRadius: 6,
                            background: isCurr
                              ? 'var(--oc-secondary, #E0F2FE)'
                              : 'transparent',
                            color: isCurr
                              ? 'var(--oc-secondary-fg, #0284C7)'
                              : 'var(--oc-fg, #111827)',
                            fontSize: 12,
                            fontWeight: isCurr ? 600 : 400,
                            padding: '6px 8px',
                            textAlign: 'left',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 6,
                          }}
                        >
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 6,
                              minWidth: 0,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            <FolderOpen size={12.5} style={{ flexShrink: 0 }} />
                            <span
                              style={{
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {cleanTitle}
                            </span>
                          </span>
                          {isCurr ? <Check size={12} style={{ flexShrink: 0 }} /> : null}
                        </button>
                      );
                    })
                  )}
                </div>

                <div
                  style={{
                    height: 1,
                    background: 'var(--oc-border, #E5E7EB)',
                    margin: '3px 0',
                  }}
                />

                <button
                  type="button"
                  onClick={() => void handleCreateNewProject()}
                  style={{
                    appearance: 'none',
                    border: 'none',
                    borderRadius: 6,
                    background: 'transparent',
                    color: 'var(--oc-fg, #111827)',
                    fontSize: 12,
                    fontWeight: 500,
                    padding: '6px 8px',
                    textAlign: 'left',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <Plus size={13} style={{ color: '#0EA5E9' }} />
                  新建空白剪辑草稿
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    void handleSaveTimeline();
                  }}
                  style={{
                    appearance: 'none',
                    border: 'none',
                    borderRadius: 6,
                    background: 'transparent',
                    color: 'var(--oc-fg, #111827)',
                    fontSize: 12,
                    fontWeight: 500,
                    padding: '6px 8px',
                    textAlign: 'left',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <Save size={13} style={{ color: '#0EA5E9' }} />
                  保存当前时间轴草稿
                </button>
              </div>
            ) : null}
          </div>

          {/* OpenCut Editable Project Name (13.5px, font-weight 500, #111827) */}
          {isEditingName ? (
            <input
              ref={nameInputRef}
              type="text"
              value={nameInput}
              aria-label="编辑草稿名称"
              onChange={(e) => setNameInput(e.target.value)}
              onBlur={() => void handleSaveProjectName()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.currentTarget.blur();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setNameInput(currentProjectName);
                  setIsEditingName(false);
                }
              }}
              style={{
                height: 28,
                width: Math.max(120, Math.min(240, nameInput.length * 14 + 24)),
                padding: '0 8px',
                borderRadius: 6,
                border: '1px solid var(--oc-primary, #0EA5E9)',
                background: 'var(--oc-input-bg, #FFFFFF)',
                color: 'var(--oc-fg, #111827)',
                fontSize: 13.5,
                fontWeight: 500,
                outline: 'none',
              }}
            />
          ) : (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
              <button
                type="button"
                title="点击修改草稿名称"
                onClick={() => {
                  setIsEditingName(true);
                  requestAnimationFrame(() => nameInputRef.current?.select());
                }}
                className="oc-ghost-icon-btn"
                style={{
                  appearance: 'none',
                  height: 28,
                  padding: '0 7px',
                  borderRadius: 6,
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--oc-fg, #111827)',
                  fontSize: 13.5,
                  fontWeight: 500,
                  cursor: 'pointer',
                  maxWidth: 210,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {currentProjectName}
              </button>
              <button
                type="button"
                title="切换已保存草稿"
                aria-label="展开草稿列表"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpenMenu((m) => (m === 'project' ? null : 'project'));
                }}
                className="oc-ghost-icon-btn"
                style={{
                  appearance: 'none',
                  width: 22,
                  height: 24,
                  borderRadius: 5,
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
                <ChevronDown size={13} />
              </button>
            </div>
          )}

          {/* Subtle + 新建草稿 ghost pill */}
          <button
            type="button"
            disabled={busyOp === 'create'}
            onClick={() => void handleCreateNewProject()}
            className="oc-ghost-icon-btn"
            style={{
              appearance: 'none',
              height: 27,
              padding: '0 9px',
              borderRadius: 7,
              border: '1px solid var(--oc-border, #E5E7EB)',
              background: 'transparent',
              color: 'var(--oc-fg-secondary, #374151)',
              fontSize: 12,
              fontWeight: 500,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3.5,
              cursor: busyOp === 'create' ? 'not-allowed' : 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            <Plus size={12.5} strokeWidth={2} />
            新建草稿
          </button>

          {/* 画幅比例 quick pill (9:16 竖屏 / 16:9 横屏) */}
          <div
            role="group"
            aria-label="画幅比例切换"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              padding: 2,
              borderRadius: 7,
              background: 'var(--oc-subtle, #F1F3F5)',
              gap: 2,
            }}
          >
            {[
              { id: '9:16', label: '9:16 竖屏' },
              { id: '16:9', label: '16:9 横屏' },
            ].map((opt) => {
              const active = (aspectRatio === '16:9' ? '16:9' : '9:16') === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => pushSnapshot(tracks, opt.id, colorGrade)}
                  style={{
                    appearance: 'none',
                    height: 23,
                    padding: '0 8px',
                    borderRadius: 5.5,
                    border: 'none',
                    background: active ? 'var(--oc-surface, #FFFFFF)' : 'transparent',
                    color: active ? 'var(--oc-fg, #111827)' : 'var(--oc-muted, #6B7280)',
                    fontSize: 11.5,
                    fontWeight: active ? 600 : 500,
                    boxShadow: active ? '0 1px 2px rgba(15, 23, 42, 0.06)' : 'none',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Subtle Undo / Redo */}
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 1 }}>
            <button
              type="button"
              disabled={historyPast.length === 0}
              onClick={handleUndo}
              title={`撤销上一步 (Ctrl+Z)`}
              aria-label="撤销"
              className="oc-ghost-icon-btn"
              style={{
                appearance: 'none',
                width: 27,
                height: 27,
                borderRadius: 6,
                border: 'none',
                background: 'transparent',
                color: 'var(--oc-muted, #6B7280)',
                opacity: historyPast.length === 0 ? 0.35 : 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: historyPast.length === 0 ? 'not-allowed' : 'pointer',
                padding: 0,
              }}
            >
              <Undo2 size={13.5} strokeWidth={1.75} />
            </button>
            <button
              type="button"
              disabled={historyFuture.length === 0}
              onClick={handleRedo}
              title={`重做 (Ctrl+Shift+Z)`}
              aria-label="重做"
              className="oc-ghost-icon-btn"
              style={{
                appearance: 'none',
                width: 27,
                height: 27,
                borderRadius: 6,
                border: 'none',
                background: 'transparent',
                color: 'var(--oc-muted, #6B7280)',
                opacity: historyFuture.length === 0 ? 0.35 : 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: historyFuture.length === 0 ? 'not-allowed' : 'pointer',
                padding: 0,
              }}
            >
              <Redo2 size={13.5} strokeWidth={1.75} />
            </button>
          </div>
        </div>

        {/* Right: 导剪映草稿 light pill + Exact OpenCut Blue Tactile 导出视频 Button + Sun/Moon Toggle */}
        <nav
          aria-label="导出与外观控制"
          style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}
        >
          {/* Subtle 导剪映草稿 Light Pill Button + Format Menu */}
          <div
            style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                height: 31,
                borderRadius: 8,
                border: '1px solid var(--oc-border, #E5E7EB)',
                background: 'var(--oc-surface, #FFFFFF)',
                overflow: 'hidden',
              }}
            >
              <button
                type="button"
                disabled={busyOp === 'interchange'}
                title="一键导出剪映专业版草稿压缩包 (.zip)"
                onClick={() => void handleExportInterchange('jianying')}
                className="oc-import-pill-btn"
                style={{
                  appearance: 'none',
                  height: '100%',
                  padding: '0 9px 0 10px',
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--oc-fg-secondary, #374151)',
                  fontSize: 12.5,
                  fontWeight: 500,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  cursor: busyOp === 'interchange' ? 'not-allowed' : 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                <Scissors size={13} style={{ color: '#0EA5E9' }} />
                <span>{busyOp === 'interchange' ? '正在打包...' : '导剪映草稿'}</span>
              </button>

              <span
                aria-hidden="true"
                style={{
                  width: 1,
                  height: 15,
                  background: 'var(--oc-border, #E5E7EB)',
                }}
              />

              <button
                type="button"
                title="更多专业剪辑软件工程格式 (.fcpxml / .otio / .mlt)"
                aria-label="选择导出工程格式"
                onClick={() => setOpenMenu((m) => (m === 'interchange' ? null : 'interchange'))}
                className="oc-import-pill-btn"
                style={{
                  appearance: 'none',
                  width: 24,
                  height: '100%',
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
                <ChevronDown size={12.5} />
              </button>
            </div>

            {openMenu === 'interchange' ? (
              <div
                style={{
                  position: 'absolute',
                  top: 37,
                  right: 0,
                  zIndex: 120,
                  width: 232,
                  background: 'var(--oc-surface, #FFFFFF)',
                  border: '1px solid var(--oc-border, #E5E7EB)',
                  borderRadius: 10,
                  boxShadow: '0 12px 32px rgba(15, 23, 42, 0.12)',
                  padding: 6,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 2,
                }}
              >
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    color: 'var(--oc-muted, #6B7280)',
                    padding: '3px 8px 4px',
                  }}
                >
                  跨软件无损时间轴工程互导
                </div>
                {interchangeFormats.map((fmt) => {
                  const label = FORMAT_CN_LABELS[fmt.id] || stripEmojis(fmt.name);
                  return (
                    <button
                      key={fmt.id}
                      type="button"
                      onClick={() => void handleExportInterchange(fmt.id)}
                      style={{
                        appearance: 'none',
                        border: 'none',
                        borderRadius: 6,
                        background:
                          interchangeFormat === fmt.id
                            ? 'var(--oc-secondary, #E0F2FE)'
                            : 'transparent',
                        color:
                          interchangeFormat === fmt.id
                            ? 'var(--oc-secondary-fg, #0284C7)'
                            : 'var(--oc-fg, #111827)',
                        fontSize: 12,
                        fontWeight: interchangeFormat === fmt.id ? 600 : 400,
                        padding: '6px 8px',
                        textAlign: 'left',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <span>{label}</span>
                      <Download size={12} style={{ opacity: 0.7 }} />
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>

          {/* Exact OpenCut Blue Tactile 导出视频 Button (ported from export-button.tsx) */}
          <div
            style={{ position: 'relative' }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'export' ? null : 'export'))}
              style={{
                appearance: 'none',
                border: 'none',
                borderRadius: 8.5,
                background: '#38BDF8',
                padding: 1.5,
                color: '#FFFFFF',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
              }}
            >
              <span
                style={{
                  position: 'relative',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  borderRadius: 7.5,
                  background: 'linear-gradient(270deg, #2567EC 0%, #37B6F7 100%)',
                  padding: '4.5px 14px',
                  boxShadow:
                    '0 1px 3px rgba(0, 0, 0, 0.42), inset 0 1px 0.5px rgba(255, 255, 255, 0.46)',
                  fontSize: 13,
                  fontWeight: 500,
                  lineHeight: 1.25,
                  whiteSpace: 'nowrap',
                }}
              >
                <OpenCutExportIcon />
                <span>{busyOp === 'render' ? '导出中...' : '导出视频'}</span>
              </span>
            </button>

            {/* Clean Chinese OpenCut Export Popover */}
            {openMenu === 'export' ? (
              <div
                style={{
                  position: 'absolute',
                  top: 38,
                  right: 0,
                  zIndex: 130,
                  width: 304,
                  background: 'var(--oc-surface, #FFFFFF)',
                  border: '1px solid var(--oc-border, #E5E7EB)',
                  borderRadius: 10,
                  boxShadow: '0 14px 36px rgba(15, 23, 42, 0.14)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    padding: '10px 13px',
                    borderBottom: '1px solid var(--oc-border, #E5E7EB)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <span
                    style={{
                      fontSize: 13,
                      fontWeight: 600,
                      color: 'var(--oc-fg, #111827)',
                    }}
                  >
                    导出成片视频
                  </span>
                  <span
                    className="studio-mono"
                    style={{ fontSize: 11, color: 'var(--oc-muted, #6B7280)' }}
                  >
                    {aspectRatio} · 30fps
                  </span>
                </div>

                <div
                  style={{
                    padding: '12px 13px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 11,
                  }}
                >
                  {/* 分辨率 */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    <span
                      style={{
                        fontSize: 11.5,
                        fontWeight: 600,
                        color: 'var(--oc-fg-secondary, #374151)',
                      }}
                    >
                      分辨率清晰度
                    </span>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 5 }}>
                      {(
                        [
                          { id: '720p', label: '720P 预览' },
                          { id: '1080p', label: '1080P 高清' },
                          { id: '2160p', label: '4K 超清' },
                        ] as const
                      ).map((q) => {
                        const active = exportResolution === q.id;
                        return (
                          <button
                            key={q.id}
                            type="button"
                            onClick={() => setExportResolution(q.id)}
                            style={{
                              appearance: 'none',
                              height: 27,
                              borderRadius: 6,
                              border: active
                                ? '1.5px solid var(--oc-primary, #0EA5E9)'
                                : '1px solid var(--oc-border, #E5E7EB)',
                              background: active
                                ? 'var(--oc-secondary, #E0F2FE)'
                                : 'var(--oc-panel, #F8FAFC)',
                              color: active
                                ? 'var(--oc-secondary-fg, #0284C7)'
                                : 'var(--oc-fg, #111827)',
                              fontSize: 11.5,
                              fontWeight: active ? 600 : 500,
                              cursor: 'pointer',
                              padding: 0,
                            }}
                          >
                            {q.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 视频编码格式 */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    <span
                      style={{
                        fontSize: 11.5,
                        fontWeight: 600,
                        color: 'var(--oc-fg-secondary, #374151)',
                      }}
                    >
                      封装格式
                    </span>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
                      {(
                        [
                          { id: 'mp4', label: 'MP4 (H.264)' },
                          { id: 'webm', label: 'WebM (VP9)' },
                        ] as const
                      ).map((f) => {
                        const active = exportFormat === f.id;
                        return (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setExportFormat(f.id)}
                            style={{
                              appearance: 'none',
                              height: 27,
                              borderRadius: 6,
                              border: active
                                ? '1.5px solid var(--oc-primary, #0EA5E9)'
                                : '1px solid var(--oc-border, #E5E7EB)',
                              background: active
                                ? 'var(--oc-secondary, #E0F2FE)'
                                : 'var(--oc-panel, #F8FAFC)',
                              color: active
                                ? 'var(--oc-secondary-fg, #0284C7)'
                                : 'var(--oc-fg, #111827)',
                              fontSize: 11.5,
                              fontWeight: active ? 600 : 500,
                              cursor: 'pointer',
                              padding: 0,
                            }}
                          >
                            {f.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 渲染引擎 */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    <span
                      style={{
                        fontSize: 11.5,
                        fontWeight: 600,
                        color: 'var(--oc-fg-secondary, #374151)',
                      }}
                    >
                      合成渲染引擎
                    </span>
                    <select
                      aria-label="选择合成渲染引擎"
                      value={renderEngine}
                      onChange={(e) => setRenderEngine(e.target.value)}
                      style={{
                        height: 30,
                        borderRadius: 7,
                        border: '1px solid var(--oc-border, #E5E7EB)',
                        background: 'var(--oc-input-bg, #FFFFFF)',
                        color: 'var(--oc-fg, #111827)',
                        fontSize: 12,
                        padding: '0 8px',
                        outline: 'none',
                      }}
                    >
                      {backendEngines.map((eng) => (
                        <option key={eng.id} value={eng.id}>
                          {ENGINE_CN_LABELS[eng.id] || stripEmojis(eng.short_label || eng.name)}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* 音频导出勾选项 */}
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 7,
                      fontSize: 12,
                      color: 'var(--oc-fg-secondary, #374151)',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={includeAudio}
                      onChange={(e) => setIncludeAudio(e.target.checked)}
                      style={{ accentColor: '#0EA5E9' }}
                    />
                    <span>包含口播人声与背景配乐音轨</span>
                  </label>

                  {/* 开始导出 CTA */}
                  <button
                    type="button"
                    disabled={busyOp === 'render'}
                    onClick={() => void handleRenderMp4()}
                    style={{
                      appearance: 'none',
                      width: '100%',
                      height: 34,
                      borderRadius: 8,
                      border: 'none',
                      background: 'linear-gradient(270deg, #2567EC 0%, #37B6F7 100%)',
                      color: '#FFFFFF',
                      fontSize: 13,
                      fontWeight: 600,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                      cursor: busyOp === 'render' ? 'not-allowed' : 'pointer',
                      boxShadow: '0 2px 6px rgba(37, 103, 236, 0.28)',
                    }}
                  >
                    <Download size={14} />
                    <span>{busyOp === 'render' ? '正在渲染合成...' : '开始导出'}</span>
                  </button>

                  {renderedVideoUrl ? (
                    <a
                      href={safeUrl(renderedVideoUrl)}
                      target="_blank"
                      rel="noreferrer"
                      style={{
                        fontSize: 11.5,
                        color: 'var(--oc-secondary-fg, #0284C7)',
                        textAlign: 'center',
                        textDecoration: 'none',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 4,
                      }}
                    >
                      下载上一次导出的 MP4 成片
                      <ExternalLink size={11} />
                    </a>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>

          {/* Minimalist Sun / Moon Light/Dark Toggle Icon Button (30x30, #6B7280) */}
          <button
            type="button"
            title={isDark ? '切换为清爽浅色模式' : '切换为暗夜深色模式'}
            aria-label={isDark ? '切换浅色模式' : '切换深色模式'}
            onClick={() => setIsDark((d) => !d)}
            className="oc-ghost-icon-btn"
            style={{
              appearance: 'none',
              width: 30,
              height: 30,
              borderRadius: 7,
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
            {isDark ? (
              <Moon size={15.5} strokeWidth={1.75} />
            ) : (
              <Sun size={16} strokeWidth={1.75} />
            )}
          </button>
        </nav>
      </header>

      {/* 4-Floating-Panel OpenCut Workspace Body (5px Clean White Gutter) */}
      <div className="oc-body-split">
        {/* Upper 3 Floating Rounded-10px Panels: Assets | Preview | Properties */}
        <div className="oc-upper-three-panels">
          <NleResourceBin
            libraryItems={libraryItems}
            motionPresets={motionPresets}
            fxTemplates={fxTemplates}
            transitions={transitions}
            colorGrades={colorGrades}
            activeColorGrade={colorGrade}
            selectedTransition={selectedClip?.transition_in}
            aspectRatio={aspectRatio}
            capabilityBadges={capabilityBadges}
            busyOp={busyOp}
            onInsertMediaClip={handleInsertMediaClip}
            onApplyMotionPreset={handleApplyMotionPreset}
            onInsertFxTemplate={handleInsertFxTemplate}
            onInsertSubtitleCue={handleInsertSubtitleCue}
            onApplyCaptionPreset={handleApplyCaptionPreset}
            onApplyTransition={handleApplyTransition}
            onSelectColorGrade={(gradeId) => pushSnapshot(tracks, aspectRatio, gradeId)}
            onChangeAspectRatio={(ratio) => pushSnapshot(tracks, ratio, colorGrade)}
            onAiCopilotOperation={(op) => void handleAiCopilotOperation(op)}
          />

          <NlePreviewCanvas
            tracks={tracks}
            aspectRatio={aspectRatio}
            playheadSec={playheadSec}
            durationSec={durationSec}
            isPlaying={isPlaying}
            selectedClipId={selectedClipId}
            colorGradeSpec={activeColorGradeSpec}
            renderedVideoUrl={renderedVideoUrl}
            onPlayheadChange={setPlayheadSec}
            onTogglePlay={() => setIsPlaying((v) => !v)}
            onDeselectClip={() => setSelectedClipId(null)}
          />

          <NleKeyframeInspector
            clip={selectedClip}
            playheadSec={playheadSec}
            onUpdateClip={handleUpdateClip}
            onAddKeyframe={handleAddKeyframe}
            onDeleteKeyframe={handleDeleteKeyframe}
            onSeekTo={(sec) => setPlayheadSec(clamp(sec, 0, durationSec))}
            onDeselectClip={() => setSelectedClipId(null)}
          />
        </div>

        {/* Bottom Panel 4: Floating Rounded-10px Multi-Track Timeline */}
        <div className="oc-timeline-slot">
          <NleTimeline
            tracks={tracks}
            durationSec={durationSec}
            playheadSec={playheadSec}
            pxPerSec={pxPerSec}
            selectedClipId={selectedClipId}
            saving={saving}
            onPlayheadChange={(sec) => {
              setIsPlaying(false);
              setPlayheadSec(sec);
            }}
            onZoomChange={setPxPerSec}
            onFitZoom={() =>
              setPxPerSec(clamp(Math.round(920 / Math.max(12, durationSec)), 8, 90))
            }
            onSelectClip={(clip) => setSelectedClipId(clip.id)}
            onSplitAtPlayhead={handleSplitAtPlayhead}
            onDeleteSelectedClip={handleDeleteSelectedClip}
            onSaveTimeline={() => void handleSaveTimeline()}
            onToggleTrackMute={(trackId) => {
              setTracks((prev) =>
                prev.map((t) => (t.id === trackId ? { ...t, muted: !t.muted } : t)),
              );
            }}
            onMoveOrTrimClip={handleMoveOrTrimClip}
          />
        </div>
      </div>
    </section>
  );
}

export default OmniCutPage;
