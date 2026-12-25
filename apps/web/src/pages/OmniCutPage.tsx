import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Button,
  Flex,
  SegmentedControl,
  Select,
  Separator,
  Theme,
} from '@radix-ui/themes';
import {
  Cpu,
  Download,
  Film,
  Palette,
  Plus,
  Redo2,
  Scissors,
  Shuffle,
  Sliders,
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
import { NleResourceBin } from '@/components/nle/NleResourceBin';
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
          title: '0-3s 黄金钩子主镜头',
          start_sec: 0,
          duration_sec: 3.2,
          keyframes: buildMotionPresetKeyframes('dramatic_zoom_punch', 3.2),
        },
        {
          id: 'v1-evidence',
          title: '核心实测数据对比段',
          start_sec: 3.2,
          duration_sec: 6.4,
          transition_in: 'fade',
          transition_sec: 0.42,
          keyframes: buildMotionPresetKeyframes('ken_burns_push', 6.4),
        },
        {
          id: 'v1-outro',
          title: '四步闭环行动清单尾卡',
          start_sec: 9.6,
          duration_sec: 4.4,
          transition_in: 'slideup',
          transition_sec: 0.35,
        },
      ],
    },
    {
      id: 'V2',
      name: 'V2 画中画/图表',
      track_type: 'pip',
      clips: [
        {
          id: 'v2-chart',
          title: '五维定量对比图表 PiP',
          start_sec: 3.5,
          duration_sec: 5.2,
          keyframes: buildMotionPresetKeyframes('spring_pop_in', 5.2),
        },
      ],
    },
    {
      id: 'FX',
      name: 'FX 动效铭牌',
      track_type: 'fx',
      clips: [
        {
          id: 'fx-lt',
          title: '实测账单下三分之一铭牌',
          headline: '交付耗时 -78.7% · 复利 +4.0x',
          sub_text: '同源证据包驱动 · 零套话核验',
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
          text: '一套证据包原生适配三端版式',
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
          title: '主讲神经网络口播轨',
          start_sec: 0,
          duration_sec: 14.0,
        },
      ],
    },
    {
      id: 'A2',
      name: 'A2 声波BGM',
      track_type: 'bgm',
      clips: [
        {
          id: 'a2-bgm',
          title: '侧链闪避氛围律动 BGM',
          start_sec: 0,
          duration_sec: 14.0,
          gain: 0.18,
        },
      ],
    },
  ],
});

function shortVer(ver: unknown, fallback: string): string {
  const s = String(ver || '').trim();
  if (!s) return fallback;
  const match = s.match(/\d+\.\d+(?:\.\d+)?/);
  return match ? match[0] : s.slice(0, 8);
}

export function OmniCutPage() {
  const viewPayload = useStudioStore((s) => s.viewPayload);
  const syncVersion = useStudioStore((s) => s.syncVersion);
  const setActiveNleProjectId = useStudioStore((s) => s.setActiveNleProjectId);

  const [capabilities, setCapabilities] = useState<NleCapabilitiesPayload | null>(null);
  const [projects, setProjects] = useState<NleProject[]>([]);
  const [activeProject, setActiveProject] = useState<NleProject | null>(null);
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
  const [interchangeFormat, setInterchangeFormat] = useState<string>('jianying');

  const [busyOp, setBusyOp] = useState<string>('');
  const [saving, setSaving] = useState<boolean>(false);

  const durationSec = useMemo(() => computeTimelineDuration(tracks, 12), [tracks]);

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
        toast.error(`加载剪辑工程失败：${err instanceof Error ? err.message : String(err)}`);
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

  // Keyboard shortcuts: Space (play/pause), Cmd/Ctrl+Z (Undo), Cmd/Ctrl+Shift+Z (Redo)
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
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRedo, handleUndo]);

  const capabilityBadges = useMemo(() => {
    const mltVer = shortVer(capabilities?.mlt_melt_version, '7.22');
    const frei0rCnt = capabilities?.frei0r_plugins_count ?? 91;
    const ffmpegVer = shortVer(capabilities?.ffmpeg_version, '6.1');
    const moviepyVer = shortVer(capabilities?.moviepy_version, '2.2');
    const pyjyVer = shortVer(capabilities?.pyjianyingdraft_version, '0.3');
    const sceneVer = shortVer(capabilities?.pyscenedetect_version, '0.7');
    const otioVer = shortVer(capabilities?.opentimelineio_version, '0.18');
    return [
      `MLT/melt ${mltVer}`,
      `frei0r (${frei0rCnt})`,
      `FFmpeg ${ffmpegVer}`,
      `MoviePy ${moviepyVer}`,
      `pyJianYingDraft ${pyjyVer}`,
      `PySceneDetect ${sceneVer}`,
      `OpenTimelineIO ${otioVer}`,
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
        width: overrideAspect === '9:16' ? 720 : 1280,
        height: overrideAspect === '9:16' ? 1280 : 720,
        fps: 30,
      },
      tracks: overrideTracks,
    }),
    [activeProject?.timeline, aspectRatio, colorGrade, tracks],
  );

  const handleSaveTimeline = async () => {
    if (!activeProject?.id) {
      toast.info('当前为本地时间轴草稿，新建工程后即可持久化至数据库');
      return;
    }
    setSaving(true);
    try {
      const res = await api.nle.saveProject(activeProject.id, {
        title: activeProject.title,
        aspect_ratio: aspectRatio,
        color_grade_preset: colorGrade,
        timeline: buildTimelinePayload(),
      });
      const proj: NleProject | null = (res?.project || res) ?? null;
      if (proj) setActiveProject(proj);
      toast.success('五轨时间轴与关键帧版本已保存');
    } catch (err) {
      toast.error(`保存失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSaving(false);
    }
  };

  const handleCreateNewProject = async () => {
    setBusyOp('create');
    try {
      const res = await api.nle.createProject({
        title: `OmniCut ${aspectRatio} 精剪工程`,
        aspect_ratio: aspectRatio,
      });
      const proj: NleProject | null = (res?.project || res) ?? null;
      if (proj?.id !== undefined) {
        const listRes = await api.nle.projects(30).catch(() => []);
        setProjects(asList<NleProject>(listRes));
        await loadProjectDetail(proj.id);
        toast.success('已创建新的五轨时间轴工程');
      }
    } catch (err) {
      toast.error(`新建工程失败：${err instanceof Error ? err.message : String(err)}`);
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
        toast.success('已为 V1 镜头生成动态推拉关键帧');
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
        auto_scene_cut: 'PySceneDetect 智能分镜切分已应用至 V1 轨道',
        auto_keyframes: '已批量注入三次贝塞尔动态推拉关键帧',
        auto_transitions: '已为镜头交界批量添加多模式转场',
        cinema_teal_orange: '已切换为电影青橙调色 LUT',
      };
      toast.success(msgMap[op]);
    } catch (err) {
      toast.error(`智能剪辑操作失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyOp('');
    }
  };

  const handleRenderMp4 = async () => {
    if (!activeProject?.id) {
      toast.error('请先选择或新建一个剪辑工程');
      return;
    }
    setBusyOp('render');
    try {
      await api.nle
        .saveProject(activeProject.id, {
          aspect_ratio: aspectRatio,
          color_grade_preset: colorGrade,
          timeline: buildTimelinePayload(),
        })
        .catch(() => null);

      const res = await api.nle.render(activeProject.id, {
        resolution: '720p',
        backend_engine: renderEngine,
      });
      const proj: NleProject = (res?.project || res) as NleProject;
      if (proj) setActiveProject((prev) => ({ ...(prev || {}), ...proj }));
      const engineName =
        backendEngines.find((e) => e.id === renderEngine)?.short_label || renderEngine;
      toast.success(`MP4 合成导出完成 (${stripEmojis(engineName)})`);
    } catch (err) {
      toast.error(`渲染导出失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyOp('');
    }
  };

  const handleExportInterchange = async () => {
    if (!activeProject?.id) {
      toast.error('请先选择或新建一个剪辑工程');
      return;
    }
    setBusyOp('interchange');
    try {
      await api.nle
        .saveProject(activeProject.id, {
          aspect_ratio: aspectRatio,
          color_grade_preset: colorGrade,
          timeline: buildTimelinePayload(),
        })
        .catch(() => null);

      const res = await api.nle.exportInterchange(activeProject.id, {
        target_format: interchangeFormat,
      });
      const fileUrl = String(
        res?.file_url || res?.download_url || res?.zip_url || res?.url || '',
      );

      if (interchangeFormat === 'jianying' && fileUrl) {
        await getRuntime().installJianyingDraft({
          zipUrl: fileUrl,
          zipPath: String(res?.zip_path || res?.file_path || ''),
          projectTitle: stripEmojis(activeProject.title || 'OmniCut_JianYing'),
        });
      } else if (fileUrl && typeof document !== 'undefined') {
        const spec = interchangeFormats.find((f) => f.id === interchangeFormat);
        const ext = spec?.extension || '.json';
        const a = document.createElement('a');
        a.href = safeUrl(fileUrl);
        a.download = `${stripEmojis(activeProject.title || 'OmniCut_Export')}${ext}`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }

      toast.success(`已导出 ${interchangeFormat.toUpperCase()} 专业时间轴工程文件`);
    } catch (err) {
      toast.error(`工程导出失败：${err instanceof Error ? err.message : String(err)}`);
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
      toast.success(`已添加 ${prop} 关键帧 (+${relTimeSec.toFixed(2)}s)`);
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
      toast.error('请将红色播放头移动至需要分割的片段内部');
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
    toast.success('已在播放头处分割片段');
  }, [playheadSec, pushSnapshot, selectedClip, tracks]);

  const handleDeleteSelectedClip = useCallback(() => {
    if (!selectedClipId) return;
    const next = tracks.map((trk) => ({
      ...trk,
      clips: trk.clips.filter((c) => c.id !== selectedClipId),
    }));
    pushSnapshot(next);
    setSelectedClipId(null);
    toast.success('已移除选中片段（可 Ctrl+Z 撤销）');
  }, [pushSnapshot, selectedClipId, tracks]);

  const handleInsertMediaClip = useCallback(
    (item: HarvesterItem, targetTrack: 'V1' | 'V2') => {
      const dur = Math.max(2.5, Math.min(10, Number(item.duration_sec || 4)));
      const newClip: NleRichClip = {
        id: `clip_${targetTrack.toLowerCase()}_${Date.now().toString(36)}`,
        track_id: targetTrack,
        title: stripEmojis(item.title || '新增媒体镜头'),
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
      toast.success(`已插入至 ${targetTrack} 轨道`);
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
        accent_color: tpl.accent_color || '#E34D1C',
        bg_color: tpl.bg_color || '#15181E',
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
      toast.success('已在播放头处插入 FX 动态铭牌');
    },
    [playheadSec, pushSnapshot, tracks],
  );

  const handleInsertSubtitleCue = useCallback(() => {
    const subClip: NleRichClip = {
      id: `t1_${Date.now().toString(36)}`,
      track_id: 'T1',
      clip_type: 'subtitle',
      title: '新增重点字幕',
      text: '关键数据实证结论',
      start_sec: Math.round(playheadSec * 100) / 100,
      duration_sec: 3.0,
      highlighted_keywords: ['数据'],
    };
    const next = tracks.map((trk) =>
      trk.id === 'T1'
        ? { ...trk, clips: [...trk.clips, subClip].sort((a, b) => a.start_sec - b.start_sec) }
        : trk,
    );
    pushSnapshot(next);
    setSelectedClipId(subClip.id);
  }, [playheadSec, pushSnapshot, tracks]);

  const handleApplyMotionPreset = useCallback(
    (presetId: string) => {
      const target = selectedClip || tracks[0]?.clips[0];
      if (!target) {
        toast.error('请先选中一个视觉或铭牌片段');
        return;
      }
      handleUpdateClip(target.id, (prev) => ({
        ...prev,
        keyframes: buildMotionPresetKeyframes(presetId, prev.duration_sec),
        has_keyframes: true,
      }));
      toast.success('已应用 AE 关键帧运镜预设');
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
      toast.success(`已设置转场: ${stripEmojis(spec?.name || transitionId)}`);
    },
    [handleUpdateClip, selectedClip, tracks, transitions],
  );

  return (
    <Theme appearance="dark" accentColor="blue" grayColor="slate" radius="medium">
      <section id="view-omnicut" className="omnicut-dark-root" aria-label="时间轴剪辑">
        {/* Top OpenCut-Style Primary NLE Bar */}
        <Flex
          justify="between"
          align="center"
          px="3"
          py="2"
          wrap="wrap"
          gap="2"
          style={{
            background: '#11141A',
            borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
          }}
        >
          {/* Left: Project Selector + Aspect Switcher + 20-Step Undo/Redo */}
          <Flex align="center" gap="2" wrap="wrap">
            <Film size={15} color="#60A5FA" />

            <Select.Root
              value={activeProject ? String(activeProject.id) : projects[0] ? String(projects[0].id) : 'local'}
              onValueChange={(val) => {
                if (val !== 'local') void loadProjectDetail(val);
              }}
              size="1"
            >
              <Select.Trigger
                aria-label="选择剪辑工程"
                style={{ minWidth: 210, maxWidth: 280 }}
              />
              <Select.Content position="popper">
                {projects.length === 0 ? (
                  <Select.Item value="local">OmniCut 本地时间轴工程</Select.Item>
                ) : (
                  projects.map((p) => (
                    <Select.Item key={String(p.id)} value={String(p.id)}>
                      #{p.id} · {stripEmojis(p.title).slice(0, 22)} ({p.aspect_ratio || '9:16'})
                    </Select.Item>
                  ))
                )}
              </Select.Content>
            </Select.Root>

            <Button
              size="1"
              variant="surface"
              color="gray"
              type="button"
              disabled={busyOp === 'create'}
              onClick={() => void handleCreateNewProject()}
            >
              <Plus size={12} />
              新建
            </Button>

            <SegmentedControl.Root
              value={aspectRatio === '16:9' ? '16:9' : '9:16'}
              onValueChange={(val) => pushSnapshot(tracks, val, colorGrade)}
              size="1"
            >
              <SegmentedControl.Item value="9:16">9:16</SegmentedControl.Item>
              <SegmentedControl.Item value="16:9">16:9</SegmentedControl.Item>
            </SegmentedControl.Root>

            <Separator orientation="vertical" size="1" />

            <Button
              size="1"
              variant="ghost"
              color="gray"
              type="button"
              disabled={historyPast.length === 0}
              onClick={handleUndo}
              title={`撤销 (${historyPast.length}/${MAX_UNDO_STEPS})`}
            >
              <Undo2 size={13} />
            </Button>
            <Button
              size="1"
              variant="ghost"
              color="gray"
              type="button"
              disabled={historyFuture.length === 0}
              onClick={handleRedo}
              title={`重做 (${historyFuture.length}/${MAX_UNDO_STEPS})`}
            >
              <Redo2 size={13} />
            </Button>
          </Flex>

          {/* Center: AI Timeline Copilot Bar */}
          <Flex align="center" gap="1" wrap="wrap">
            <Button
              size="1"
              variant="surface"
              color="gray"
              type="button"
              disabled={busyOp !== ''}
              onClick={() => void handleAiCopilotOperation('auto_scene_cut')}
            >
              <Scissors size={12} />
              PySceneDetect 智能切分
            </Button>
            <Button
              size="1"
              variant="surface"
              color="gray"
              type="button"
              disabled={busyOp !== ''}
              onClick={() => void handleAiCopilotOperation('auto_keyframes')}
            >
              <Sliders size={12} />
              动态推拉关键帧
            </Button>
            <Button
              size="1"
              variant="surface"
              color="gray"
              type="button"
              disabled={busyOp !== ''}
              onClick={() => void handleAiCopilotOperation('auto_transitions')}
            >
              <Shuffle size={12} />
              智能转场
            </Button>
            <Button
              size="1"
              variant="surface"
              color="gray"
              type="button"
              disabled={busyOp !== ''}
              onClick={() => void handleAiCopilotOperation('cinema_teal_orange')}
            >
              <Palette size={12} />
              电影青橙调色
            </Button>
          </Flex>

          {/* Right: Pluggable Render Engine + 6-Format NLE Interchange */}
          <Flex align="center" gap="2" wrap="wrap">
            <Select.Root value={renderEngine} onValueChange={setRenderEngine} size="1">
              <Select.Trigger aria-label="选择合成渲染内核" />
              <Select.Content position="popper">
                {backendEngines.map((eng) => (
                  <Select.Item key={eng.id} value={eng.id}>
                    {stripEmojis(eng.short_label || eng.name)}
                  </Select.Item>
                ))}
              </Select.Content>
            </Select.Root>

            <Button
              size="1"
              variant="solid"
              color="blue"
              type="button"
              disabled={busyOp === 'render'}
              onClick={() => void handleRenderMp4()}
            >
              <Cpu size={12} />
              {busyOp === 'render' ? '渲染中...' : '导出 MP4'}
            </Button>

            <Separator orientation="vertical" size="1" />

            <Select.Root
              value={interchangeFormat}
              onValueChange={setInterchangeFormat}
              size="1"
            >
              <Select.Trigger aria-label="选择工程互导格式" />
              <Select.Content position="popper">
                {interchangeFormats.map((fmt) => (
                  <Select.Item key={fmt.id} value={fmt.id}>
                    {stripEmojis(fmt.name)}
                  </Select.Item>
                ))}
              </Select.Content>
            </Select.Root>

            <Button
              size="1"
              variant="surface"
              color="gray"
              type="button"
              disabled={busyOp === 'interchange'}
              onClick={() => void handleExportInterchange()}
            >
              <Download size={12} />
              {busyOp === 'interchange' ? '打包中...' : '导出工程'}
            </Button>
          </Flex>
        </Flex>

        {/* Subtle Monochrome OSS NLE Kernel Capability Strip */}
        <Flex
          align="center"
          justify="between"
          px="3"
          py="1"
          wrap="wrap"
          gap="2"
          style={{
            background: '#0D0F13',
            borderBottom: '1px solid rgba(255, 255, 255, 0.06)',
          }}
        >
          <Flex align="center" gap="1" wrap="wrap">
            {capabilityBadges.map((b) => (
              <Badge
                key={b}
                color="gray"
                variant="surface"
                size="1"
                className="studio-mono"
                style={{ fontSize: 10.5 }}
              >
                {b}
              </Badge>
            ))}
          </Flex>
          <span className="studio-mono" style={{ fontSize: 11, color: '#64748B' }}>
            空格键 播放/暂停 · Ctrl+Z 二十步撤销
          </span>
        </Flex>

        {/* 3-Column Upper Workspace: Resource Bin | 60fps Keyframe Canvas | AE Curve Inspector */}
        <div className="omnicut-upper-grid">
          <NleResourceBin
            libraryItems={libraryItems}
            motionPresets={motionPresets}
            fxTemplates={fxTemplates}
            transitions={transitions}
            colorGrades={colorGrades}
            activeColorGrade={colorGrade}
            selectedTransition={selectedClip?.transition_in}
            onInsertMediaClip={handleInsertMediaClip}
            onApplyMotionPreset={handleApplyMotionPreset}
            onInsertFxTemplate={handleInsertFxTemplate}
            onInsertSubtitleCue={handleInsertSubtitleCue}
            onApplyTransition={handleApplyTransition}
            onSelectColorGrade={(gradeId) => pushSnapshot(tracks, aspectRatio, gradeId)}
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
          />

          <NleKeyframeInspector
            clip={selectedClip}
            playheadSec={playheadSec}
            onUpdateClip={handleUpdateClip}
            onAddKeyframe={handleAddKeyframe}
            onDeleteKeyframe={handleDeleteKeyframe}
            onSeekTo={(sec) => setPlayheadSec(clamp(sec, 0, durationSec))}
          />
        </div>

        {/* Bottom 5-Track Proportional Timeline */}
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
      </section>
    </Theme>
  );
}

export default OmniCutPage;
