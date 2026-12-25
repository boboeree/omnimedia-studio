import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  Dialog,
  Flex,
  Heading,
  Progress,
  Select,
  Separator,
  Switch,
  Table,
  Tabs,
  Text,
  TextArea,
  TextField,
} from '@radix-ui/themes';
import {
  CheckCircle2,
  Clapperboard,
  Clock,
  Download,
  Film,
  FolderArchive,
  Image as ImageIcon,
  Mic,
  Play,
  Plus,
  RefreshCw,
  Save,
  Scissors,
  Sparkles,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  api,
  asList,
  fmtBytes,
  fmtDate,
  fmtDuration,
  normalizeObj,
  watchTask,
} from '@/lib/api';
import { getRuntime, safeUrl, stripEmojis } from '@/lib/runtime';
import { useStudioStore } from '@/store/useStudioStore';
import type {
  AsyncTaskRecord,
  EditorialArticle,
  JianyingExportRecord,
  PodcastEpisode,
  PodcastTurn,
  VideoProject,
} from '@/types/models';

interface OptionSpec {
  id: string;
  name?: string;
  label?: string;
  role?: string;
  description?: string;
}

interface ExtendedScene {
  scene_index?: number;
  title?: string;
  badge?: string;
  narration?: string;
  text?: string;
  visual_prompt?: string;
  duration_sec?: number;
  bullets?: string[];
  [key: string]: unknown;
}

interface ExtendedVideoProject extends VideoProject {
  output_video_url?: string;
  video_url?: string;
  video_path?: string;
  output_video?: string;
  output_video_path?: string;
  voiceover_url?: string;
  audio_url?: string;
  subtitle_srt_url?: string;
  target_platform?: string;
  ken_burns?: boolean;
  description?: string;
  storyboard?: ExtendedScene[];
}

interface ExtendedJianyingExport extends JianyingExportRecord {
  draft_id?: string;
  draft_name?: string;
  folder_name?: string;
  size_bytes?: number;
  duration_sec?: number;
  total_duration_us?: number;
  subtitle_cue_count?: number;
  canvas_config?: Record<string, unknown>;
}

const FALLBACK_VOICES: OptionSpec[] = [
  { id: 'zh-CN-YunxiNeural', label: '阳光男声·云希' },
  { id: 'zh-CN-XiaoxiaoNeural', label: '知性女声·晓晓' },
  { id: 'zh-CN-YunjianNeural', label: '浑厚解说·云健' },
  { id: 'zh-CN-XiaoyiNeural', label: '清脆科普·晓伊' },
];

const FALLBACK_SUBTITLES: OptionSpec[] = [
  { id: 'douyin_pop', label: '抖音高对比字幕' },
  { id: 'finance_dual', label: '财经双行字幕' },
  { id: 'cinema_clean', label: '极简纪录片字幕' },
];

const FALLBACK_BGMS: OptionSpec[] = [
  { id: 'tech_pulse', label: '科技律动' },
  { id: 'deep_narrative', label: '深度叙事' },
  { id: 'news_beat', label: '资讯快节奏' },
  { id: 'none', label: '无背景音乐' },
];

const FALLBACK_AVATARS: OptionSpec[] = [
  { id: 'analyst_aze', label: '阿泽 · 科技主笔' },
  { id: 'host_zhixia', label: '知夏 · 商业观察' },
  { id: 'minimal_anchor', label: '极简知识主播' },
];

function getOptionId(opt: Record<string, unknown>, idx: number): string {
  return String(opt.id ?? opt.voice_id ?? opt.key ?? opt.preset ?? `opt_${idx}`);
}

function getOptionLabel(opt: Record<string, unknown>): string {
  return stripEmojis(opt.label ?? opt.name ?? opt.title ?? opt.id ?? '');
}

function formatVoiceLabel(id: string, rawLabel?: string): string {
  if (id.includes('Yunxi')) return '阳光男声·云希';
  if (id.includes('Xiaoxiao')) return '知性女声·晓晓';
  if (id.includes('Yunjian')) return '浑厚解说·云健';
  if (id.includes('Xiaoyi')) return '清脆科普·晓伊';
  return stripEmojis(rawLabel || id);
}

function getProjectVideoUrl(proj?: ExtendedVideoProject | null): string {
  if (!proj) return '';
  const directUrl = String(
    proj.pip_output_url ||
      proj.output_video_url ||
      proj.video_url ||
      proj.output_url ||
      proj.output_video ||
      proj.video_path ||
      '',
  ).trim();
  if (directUrl) return directUrl;
  const rawPath = String(proj.output_video_path || '').trim();
  if (rawPath.startsWith('http') || rawPath.startsWith('/media') || rawPath.startsWith('/storage')) {
    return rawPath;
  }
  return '';
}

function getProjectScenes(proj?: ExtendedVideoProject | null): ExtendedScene[] {
  if (!proj) return [];
  if (Array.isArray(proj.scenes) && proj.scenes.length > 0) {
    return proj.scenes as ExtendedScene[];
  }
  if (Array.isArray(proj.storyboard) && proj.storyboard.length > 0) {
    return proj.storyboard as ExtendedScene[];
  }
  return [];
}

function hasProjectRenderedMedia(proj?: ExtendedVideoProject | null): boolean {
  return Boolean(getProjectVideoUrl(proj));
}

function hasProjectMediaOrStoryboard(proj?: ExtendedVideoProject | null): boolean {
  if (!proj) return false;
  if (hasProjectRenderedMedia(proj)) return true;
  if (Number(proj.duration_sec || 0) > 0) return true;
  if (getProjectScenes(proj).length > 0) return true;
  return false;
}

function getProjectStatusBadge(proj?: ExtendedVideoProject | null): {
  label: string;
  bg: string;
  color: string;
  border: string;
} {
  if (hasProjectRenderedMedia(proj)) {
    return {
      label: '已成片',
      bg: '#ECFDF5',
      color: '#047857',
      border: 'rgba(16, 185, 129, 0.22)',
    };
  }
  const st = String(proj?.status || '').toLowerCase();
  if (st === 'rendering' || st === 'running' || st === 'queued') {
    return {
      label: '合成中',
      bg: '#EEF2FF',
      color: '#4F46E5',
      border: 'rgba(99, 102, 241, 0.22)',
    };
  }
  if (hasProjectMediaOrStoryboard(proj)) {
    return {
      label: '待合成',
      bg: '#FEF3C7',
      color: '#B45309',
      border: 'rgba(245, 158, 11, 0.24)',
    };
  }
  return {
    label: '草稿',
    bg: '#F4F4F5',
    color: '#71717A',
    border: 'rgba(15, 23, 42, 0.08)',
  };
}

function cleanProjectTitle(raw: unknown): string {
  return (
    stripEmojis(raw || '未命名视频工程')
      .replace(/\bdraft\b/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim() || '未命名视频工程'
  );
}

function buildSmartScenesFromInput(rawInput: string): {
  cleanTitle: string;
  scenes: ExtendedScene[];
} {
  const cleaned = stripEmojis(rawInput).trim();
  const lines = cleaned
    .split(/\n+/)
    .map((l) => l.replace(/^#+\s*/, '').trim())
    .filter(Boolean);

  if (lines.length >= 2) {
    const cleanTitle = lines[0].slice(0, 30);
    const bodyLines = lines.length > 2 ? lines.slice(0, 6) : lines;
    const sceneTitles = [
      '黄金三秒悬念开场',
      '核心痛点与事实拆解',
      '关键数据与案例实证',
      '实操方法与步骤归纳',
      '进阶避坑提示',
      '核心结论与关注引导',
    ];
    return {
      cleanTitle,
      scenes: bodyLines.map((narration, idx) => ({
        scene_index: idx + 1,
        title: sceneTitles[idx] || `画面要点 ${String(idx + 1).padStart(2, '0')}`,
        badge: `镜头 ${String(idx + 1).padStart(2, '0')}`,
        narration,
      })),
    };
  }

  // Single-line topic or long single paragraph
  if (cleaned.length > 56) {
    const sentences = cleaned
      .split(/[。！？；]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 5);
    const cleanTitle = (sentences[0] || cleaned).slice(0, 28);
    if (sentences.length >= 2) {
      return {
        cleanTitle,
        scenes: sentences.map((narration, idx) => ({
          scene_index: idx + 1,
          title: `核心看点 ${String(idx + 1).padStart(2, '0')}`,
          badge: `镜头 ${String(idx + 1).padStart(2, '0')}`,
          narration: `${narration}。`,
        })),
      };
    }
  }

  const topic = cleaned || '热门自媒体创作选题';
  return {
    cleanTitle: topic.slice(0, 30),
    scenes: [
      {
        scene_index: 1,
        title: '黄金三秒开场悬念 · 信息视觉卡',
        badge: '镜头 01',
        narration: `很多人都在讨论「${topic}」，但真正决定结果的往往不是表面热度，而是背后被忽略的关键变化。`,
      },
      {
        scene_index: 2,
        title: '核心痛点与行业现状拆解',
        badge: '镜头 02',
        narration: `过去大多数人习惯靠堆时间去试错，不仅制作周期长，而且很难产出让人一眼记住的核心观点。`,
      },
      {
        scene_index: 3,
        title: '关键方法与落地路径对比',
        badge: '镜头 03',
        narration: `围绕「${topic}」，只要先抓准真实需求切口，再用清晰的数据对比和案例支撑，内容说服力就能翻倍。`,
      },
      {
        scene_index: 4,
        title: '总结金句与互动引导',
        badge: '镜头 04',
        narration: `一句话总结：工具决定下限，选题判断力决定上限。你对「${topic}」怎么看？欢迎在评论区聊聊。`,
      },
    ],
  };
}

export function VideoStudioPage() {
  const activeTopic = useStudioStore((s) => s.activeTopic);
  const activeVideoId = useStudioStore((s) => s.activeVideoId);
  const viewPayload = useStudioStore((s) => s.viewPayload);
  const syncVersion = useStudioStore((s) => s.syncVersion);
  const setActiveVideoId = useStudioStore((s) => s.setActiveVideoId);
  const navigateTo = useStudioStore((s) => s.navigateTo);
  const refreshOverview = useStudioStore((s) => s.refreshOverview);

  const [tab, setTab] = useState<string>(() => {
    if (viewPayload?.mode === 'podcast' || viewPayload?.tab === 'podcast') return 'podcast';
    if (viewPayload?.mode === 'jianying' || viewPayload?.tab === 'jianying') return 'jianying';
    return 'video';
  });

  // Top 1-Line Quick「图文一键成片」Bar
  const [quickInput, setQuickInput] = useState<string>('');
  const [quickAspect, setQuickAspect] = useState<string>('9:16');
  const [quickVoice, setQuickVoice] = useState<string>('zh-CN-YunxiNeural');

  // Track user-explicit project selection during this session
  const userPinnedIdRef = useRef<string | number | null>(null);

  // Catalogs
  const [voices, setVoices] = useState<OptionSpec[]>(FALLBACK_VOICES);
  const [subtitleStyles, setSubtitleStyles] = useState<OptionSpec[]>(FALLBACK_SUBTITLES);
  const [bgmStyles, setBgmStyles] = useState<OptionSpec[]>(FALLBACK_BGMS);
  const [avatars, setAvatars] = useState<OptionSpec[]>(FALLBACK_AVATARS);
  const [articles, setArticles] = useState<EditorialArticle[]>([]);

  // Tab 1: Multi-track Short Video Studio
  const [projects, setProjects] = useState<ExtendedVideoProject[]>([]);
  const [activeProject, setActiveProject] = useState<ExtendedVideoProject | null>(null);
  const [editAspect, setEditAspect] = useState('9:16');
  const [editVoice, setEditVoice] = useState('zh-CN-YunxiNeural');
  const [editSubStyle, setEditSubStyle] = useState('douyin_pop');
  const [editBgmStyle, setEditBgmStyle] = useState('tech_pulse');
  const [scenes, setScenes] = useState<ExtendedScene[]>([]);

  // Digital Human Anchor Badge controls
  const [pipPreset, setPipPreset] = useState('analyst_aze');
  const [pipPosition, setPipPosition] = useState('bottom_right');
  const [pipScale, setPipScale] = useState('0.24');

  // Create Video Dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState(activeTopic || '');
  const [newAspect, setNewAspect] = useState('9:16');
  const [newScript, setNewScript] = useState('');

  // Render Task Progress
  const [renderTask, setRenderTask] = useState<AsyncTaskRecord | null>(null);
  const stopWatchRef = useRef<(() => void) | null>(null);

  // Tab 2: Dual-Host Podcast [阿泽 × 知夏]
  const [episodes, setEpisodes] = useState<PodcastEpisode[]>([]);
  const [activeEpisode, setActiveEpisode] = useState<PodcastEpisode | null>(null);
  const [podTopic, setPodTopic] = useState(activeTopic || '');
  const [podArticleId, setPodArticleId] = useState<string>('none');
  const [podTurnCount, setPodTurnCount] = useState('6');
  const [podAspect, setPodAspect] = useState('9:16');
  const [podIncludeBgm, setPodIncludeBgm] = useState(true);
  const [draftTurns, setDraftTurns] = useState<PodcastTurn[]>([]);

  // Tab 3: JianYing Pro Exports
  const [jyExports, setJyExports] = useState<ExtendedJianyingExport[]>([]);
  const [exportTargetProjId, setExportTargetProjId] = useState<string>('');
  const [inspectionReport, setInspectionReport] = useState<Record<string, unknown> | null>(null);

  const [busyKey, setBusyKey] = useState<string | null>(null);

  const selectVideoProject = useCallback(
    (proj: ExtendedVideoProject, userInitiated = false) => {
      if (userInitiated) {
        userPinnedIdRef.current = proj.id;
      }
      setActiveProject(proj);
      setActiveVideoId(proj.id);
      setEditAspect(proj.aspect_ratio || '9:16');
      setEditVoice(proj.voice_id || 'zh-CN-YunxiNeural');
      setEditSubStyle(proj.subtitle_style || 'douyin_pop');
      setEditBgmStyle(proj.bgm_style || 'tech_pulse');
      const rawScenes = getProjectScenes(proj);
      setScenes(
        rawScenes.map((sc, idx) => ({
          ...sc,
          scene_index: Number(sc.scene_index || idx + 1),
          title: stripEmojis(sc.title || sc.visual_prompt || `画面要点 ${String(idx + 1).padStart(2, '0')}`),
          badge: `镜头 ${String(idx + 1).padStart(2, '0')}`,
          narration: stripEmojis(sc.narration || sc.text || ''),
        })),
      );
      setExportTargetProjId(String(proj.id));
    },
    [setActiveVideoId],
  );

  const loadAll = useCallback(
    async (preferProjId?: string | number | null) => {
      const [vRes, pRes, jyRes, voRes, subRes, bgmRes, avRes, artRes] = await Promise.all([
        api.video.projects(40).catch(() => null),
        api.podcast.list(30).catch(() => null),
        api.jianying.list().catch(() => null),
        api.video.voices().catch(() => null),
        api.video.subtitleStyles().catch(() => null),
        api.video.bgmStyles().catch(() => null),
        api.video.avatars().catch(() => null),
        api.editorial.articles(25).catch(() => null),
      ]);

      const voList = asList<Record<string, unknown>>(voRes);
      if (voList.length > 0) {
        setVoices(
          voList.map((o, i) => {
            const id = getOptionId(o, i);
            return { id, label: formatVoiceLabel(id, getOptionLabel(o)) };
          }),
        );
      }
      const subList = asList<Record<string, unknown>>(subRes, ['styles', 'items']);
      if (subList.length > 0) {
        setSubtitleStyles(
          subList.map((o, i) => ({ id: getOptionId(o, i), label: getOptionLabel(o) })),
        );
      }
      const bgmList = asList<Record<string, unknown>>(bgmRes, ['styles', 'items']);
      if (bgmList.length > 0) {
        setBgmStyles(
          bgmList.map((o, i) => ({ id: getOptionId(o, i), label: getOptionLabel(o) })),
        );
      }
      const avList = asList<Record<string, unknown>>(avRes, ['avatars', 'presets', 'items']);
      if (avList.length > 0) {
        const mappedAv = avList.map((o, i) => ({ id: getOptionId(o, i), label: getOptionLabel(o) }));
        setAvatars(mappedAv);
        if (mappedAv[0]) setPipPreset(mappedAv[0].id);
      }

      setArticles(asList<EditorialArticle>(artRes));

      const projList = asList<ExtendedVideoProject>(vRes);
      setProjects(projList);

      if (projList.length > 0) {
        let chosen: ExtendedVideoProject | undefined;
        if (preferProjId !== null && preferProjId !== undefined) {
          chosen = projList.find((p) => String(p.id) === String(preferProjId));
        }
        if (!chosen && viewPayload?.project_id !== null && viewPayload?.project_id !== undefined) {
          chosen = projList.find((p) => String(p.id) === String(viewPayload.project_id));
        }
        if (!chosen && userPinnedIdRef.current !== null) {
          chosen = projList.find((p) => String(p.id) === String(userPinnedIdRef.current));
        }
        if (!chosen && activeVideoId !== null && activeVideoId !== undefined) {
          const storeMatched = projList.find((p) => String(p.id) === String(activeVideoId));
          if (storeMatched && hasProjectMediaOrStoryboard(storeMatched)) {
            chosen = storeMatched;
          }
        }
        // Smart default: prefer first project with rendered MP4 video, else non-empty storyboard/duration, else projects[0]
        if (!chosen) {
          chosen =
            projList.find((p) => hasProjectRenderedMedia(p)) ||
            projList.find((p) => hasProjectMediaOrStoryboard(p)) ||
            projList[0];
        }
        if (chosen) {
          selectVideoProject(chosen);
        }
      }

      const epList = asList<PodcastEpisode>(pRes);
      setEpisodes(epList);
      if (epList[0]) {
        setActiveEpisode((prev) => {
          if (prev) {
            return epList.find((e) => String(e.id) === String(prev.id)) || epList[0];
          }
          return epList[0];
        });
      }

      setJyExports(asList<ExtendedJianyingExport>(jyRes));
    },
    [activeVideoId, selectVideoProject, viewPayload?.project_id],
  );

  // Deduplicate identical empty 0:00 drafts and keep rendered/populated projects prominent at top
  const visibleProjects = useMemo(() => {
    const withMedia: ExtendedVideoProject[] = [];
    const emptyDrafts: ExtendedVideoProject[] = [];
    const seenEmptyTitles = new Set<string>();

    for (const p of projects) {
      const isActive = String(activeProject?.id) === String(p.id);
      const isPinned = String(userPinnedIdRef.current) === String(p.id);
      if (hasProjectMediaOrStoryboard(p)) {
        withMedia.push(p);
      } else {
        const titleKey = `${cleanProjectTitle(p.title).toLowerCase()}::${p.aspect_ratio || '9:16'}`;
        if (isActive || isPinned || !seenEmptyTitles.has(titleKey)) {
          seenEmptyTitles.add(titleKey);
          emptyDrafts.push(p);
        }
      }
    }
    return [...withMedia, ...emptyDrafts];
  }, [activeProject?.id, projects]);

  useEffect(() => {
    void loadAll();
    return () => {
      stopWatchRef.current?.();
    };
  }, [loadAll]);

  useEffect(() => {
    if (syncVersion > 0) void loadAll();
  }, [loadAll, syncVersion]);

  useEffect(() => {
    if (viewPayload?.mode === 'podcast' || viewPayload?.tab === 'podcast') {
      setTab('podcast');
    } else if (viewPayload?.mode === 'jianying' || viewPayload?.tab === 'jianying') {
      setTab('jianying');
    }
    if (viewPayload?.article_id) {
      setPodArticleId(String(viewPayload.article_id));
    }
    const incomingTopic =
      (typeof viewPayload?.topic === 'string' && viewPayload.topic.trim()) || activeTopic;
    if (incomingTopic) {
      const cleaned = stripEmojis(incomingTopic);
      setNewTitle(cleaned);
      setPodTopic(cleaned);
      setQuickInput((prev) => prev || cleaned);
    }
  }, [activeTopic, viewPayload]);

  const startWatchingRender = (taskId: string | number, projectId: string | number) => {
    stopWatchRef.current?.();
    stopWatchRef.current = watchTask(taskId, {
      onProgress: (t) => setRenderTask(t),
      onDone: () => {
        setRenderTask(null);
        toast.success('短视频成片合成完毕');
        void loadAll(projectId);
      },
      onError: (err) => {
        setRenderTask(null);
        toast.error(`视频合成失败：${err.message}`);
      },
    });
  };

  const handleQuickGenerateVideo = async () => {
    const raw = stripEmojis(quickInput).trim();
    if (!raw) {
      toast.error('请输入视频主题或粘贴公众号文案');
      return;
    }
    setBusyKey('quick-create');
    try {
      const { cleanTitle, scenes: autoScenes } = buildSmartScenesFromInput(raw);
      const res = await api.video.createProject({
        title: cleanTitle,
        topic: cleanTitle,
        aspect_ratio: quickAspect,
        target_platform: quickAspect === '16:9' ? 'bilibili' : 'douyin',
        voice_id: quickVoice,
        subtitle_style: editSubStyle,
        bgm_style: editBgmStyle,
        scenes: autoScenes,
      });
      const created: ExtendedVideoProject = res?.project || res;
      if (created?.id) {
        userPinnedIdRef.current = created.id;
      }
      setQuickInput('');
      setTab('video');
      toast.success('已拆解分镜并开始后台合成视频成片');
      await Promise.all([loadAll(created?.id), refreshOverview()]);

      if (created?.id) {
        const rRes = await api.video.renderProject(created.id).catch(() => null);
        if (rRes?.task_id) {
          startWatchingRender(rRes.task_id, created.id);
        }
      }
    } catch (err) {
      toast.error(`一键成片失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleCreateProject = async () => {
    const cleanTitle = stripEmojis(newTitle).trim();
    if (!cleanTitle) {
      toast.error('请输入短视频工程标题');
      return;
    }
    setBusyKey('create-video');
    try {
      const parsedScenes: ExtendedScene[] = newScript.trim()
        ? newScript
            .split(/\n+/)
            .map((line) => stripEmojis(line).trim())
            .filter(Boolean)
            .map((narration, idx) => ({
              scene_index: idx + 1,
              title: `画面要点 ${String(idx + 1).padStart(2, '0')}`,
              badge: `镜头 ${String(idx + 1).padStart(2, '0')}`,
              narration,
            }))
        : buildSmartScenesFromInput(cleanTitle).scenes;

      const res = await api.video.createProject({
        title: cleanTitle,
        topic: cleanTitle,
        aspect_ratio: newAspect,
        target_platform: newAspect === '16:9' ? 'bilibili' : 'douyin',
        voice_id: editVoice,
        subtitle_style: editSubStyle,
        bgm_style: editBgmStyle,
        scenes: parsedScenes,
      });
      const created: ExtendedVideoProject = res?.project || res;
      if (created?.id) {
        userPinnedIdRef.current = created.id;
      }
      setCreateOpen(false);
      setNewScript('');
      toast.success('已创建短视频工程，开始后台合成');
      await Promise.all([loadAll(created?.id), refreshOverview()]);

      if (created?.id) {
        const rRes = await api.video.renderProject(created.id).catch(() => null);
        if (rRes?.task_id) {
          startWatchingRender(rRes.task_id, created.id);
        }
      }
    } catch (err) {
      toast.error(`创建工程失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleAutoGenerateScenes = async () => {
    if (!activeProject?.id) return;
    setBusyKey('auto-scenes');
    try {
      const seedTopic = cleanProjectTitle(activeProject.title || activeProject.topic || activeTopic);
      const { scenes: generated } = buildSmartScenesFromInput(seedTopic);
      setScenes(generated);
      const res = await api.video.updateProject(activeProject.id, {
        scenes: generated,
      });
      const updated: ExtendedVideoProject = res?.project || {
        ...activeProject,
        scenes: generated,
      };
      selectVideoProject(updated, true);
      setProjects((prev) =>
        prev.map((p) => (String(p.id) === String(updated.id) ? updated : p)),
      );
      toast.success('已自动生成 4 段分镜与口播台词，可直接点击右上角合成视频');
    } catch (err) {
      toast.error(`生成分镜台词失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveProjectParams = async () => {
    if (!activeProject?.id) return;
    setBusyKey('save-video');
    try {
      const res = await api.video.updateProject(activeProject.id, {
        aspect_ratio: editAspect,
        target_platform: editAspect === '16:9' ? 'bilibili' : 'douyin',
        voice_id: editVoice,
        subtitle_style: editSubStyle,
        bgm_style: editBgmStyle,
        scenes,
      });
      const updated: ExtendedVideoProject = res?.project || res;
      if (updated?.id) selectVideoProject(updated);
      toast.success('已保存分镜与配音字幕参数');
    } catch (err) {
      toast.error(`保存参数失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleRenderVideo = async () => {
    if (!activeProject?.id) return;
    setBusyKey('render-video');
    try {
      const nextScenes =
        scenes.length > 0
          ? scenes
          : buildSmartScenesFromInput(cleanProjectTitle(activeProject.title)).scenes;
      if (scenes.length === 0) {
        setScenes(nextScenes);
      }
      await api.video.updateProject(activeProject.id, {
        aspect_ratio: editAspect,
        voice_id: editVoice,
        subtitle_style: editSubStyle,
        bgm_style: editBgmStyle,
        scenes: nextScenes,
      });
      const res = await api.video.renderProject(activeProject.id);
      if (res?.task_id && res?.status === 'queued') {
        toast.info('已提交多轨视频合成任务');
        startWatchingRender(res.task_id, activeProject.id);
      } else {
        toast.success('视频成片已合成完成');
        await loadAll(activeProject.id);
      }
    } catch (err) {
      toast.error(`触发合成失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleGenerateCoverSuite = async (ratioOverride?: string) => {
    if (!activeProject?.id) return;
    setBusyKey('cover-video');
    try {
      if (ratioOverride && ratioOverride !== editAspect) {
        setEditAspect(ratioOverride);
        await api.video.updateProject(activeProject.id, { aspect_ratio: ratioOverride });
      }
      const res = await api.video.generateCover(activeProject.id);
      const updated: ExtendedVideoProject = res?.project || {
        ...activeProject,
        cover_url: res?.cover_url,
      };
      selectVideoProject(updated);
      setProjects((prev) =>
        prev.map((p) => (String(p.id) === String(updated.id) ? updated : p)),
      );
      toast.success(`已生成 ${ratioOverride || editAspect} 视频封面`);
    } catch (err) {
      toast.error(`封面生成失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleApplyPip = async () => {
    if (!activeProject?.id) return;
    setBusyKey('pip-video');
    try {
      const res = await api.video.applyPip(activeProject.id, {
        preset: pipPreset,
        position: pipPosition,
        scale: Number(pipScale) || 0.24,
        provider: 'auto',
      });
      const updated: ExtendedVideoProject = res?.project || {
        ...activeProject,
        pip_output_url: res?.pip_video_url || res?.output_video_url,
        output_video_url: res?.output_video_url,
      };
      selectVideoProject(updated);
      setProjects((prev) =>
        prev.map((p) => (String(p.id) === String(updated.id) ? updated : p)),
      );
      toast.success('已叠加数字人主播角标并合成成片');
    } catch (err) {
      toast.error(`叠加数字人主播失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleSendToOmniCut = async (proj: ExtendedVideoProject) => {
    setBusyKey('nle-import');
    try {
      const res = await api.nle.importSource({
        source_type: 'video_project',
        source_id: proj.id,
        video_project_id: Number(proj.id),
        title: cleanProjectTitle(proj.title),
      });
      const nleProj = res?.project || res;
      toast.success('已送入多轨视频剪辑台精修');
      navigateTo('omnicut', { project_id: nleProj?.id });
    } catch (err) {
      toast.error(`导入剪辑台失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteProject = async (projectId: string | number) => {
    setBusyKey('delete-video');
    try {
      if (String(userPinnedIdRef.current) === String(projectId)) {
        userPinnedIdRef.current = null;
      }
      await api.video.deleteProject(projectId);
      toast.success('已删除视频工程');
      await Promise.all([loadAll(null), refreshOverview()]);
    } catch (err) {
      toast.error(`删除失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  // ---------------- Tab 2: Podcast Handlers ----------------
  const handleGeneratePodcastScript = async () => {
    const cleanTopic = stripEmojis(podTopic).trim();
    if (!cleanTopic && podArticleId === 'none') {
      toast.error('请输入对谈主题或绑定一篇历史文章');
      return;
    }
    setBusyKey('pod-script');
    try {
      const res = await api.podcast.generateScript({
        topic: cleanTopic,
        article_id: podArticleId !== 'none' ? Number(podArticleId) : undefined,
        num_turns: Number(podTurnCount) || 6,
      });
      const turns = asList<PodcastTurn>(res, ['turns', 'script', 'dialogue', 'items']).map(
        (t, idx) => ({
          speaker: stripEmojis(t.speaker || (idx % 2 === 0 ? '阿泽' : '知夏')),
          voice_id: t.voice_id,
          text: stripEmojis(t.text || ''),
          duration_sec: t.duration_sec,
        }),
      );
      setDraftTurns(turns);
      if (res?.title && !cleanTopic) {
        setPodTopic(stripEmojis(res.title));
      }
      toast.success(`已生成 ${turns.length} 轮「阿泽 × 知夏」双人对谈脚本`);
    } catch (err) {
      toast.error(`生成播客脚本失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleRenderPodcastEpisode = async () => {
    const cleanTopic = stripEmojis(podTopic).trim();
    if (!cleanTopic && draftTurns.length === 0 && podArticleId === 'none') {
      toast.error('请输入播客主题或先生成对话脚本');
      return;
    }
    setBusyKey('pod-render');
    try {
      const res = await api.podcast.renderEpisode({
        topic: cleanTopic || '行业深度对谈',
        title: cleanTopic || undefined,
        turns: draftTurns.length > 0 ? draftTurns : undefined,
        article_id: podArticleId !== 'none' ? Number(podArticleId) : undefined,
        num_turns: Number(podTurnCount) || 6,
        aspect_ratio: podAspect,
        render_video: true,
        include_bgm: podIncludeBgm,
      });
      const ep: PodcastEpisode = res?.episode || res?.podcast || res;
      await loadAll();
      if (ep?.id) setActiveEpisode(ep);
      toast.success('双人对话播客音视频已合成');
    } catch (err) {
      toast.error(`播客合成失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  // ---------------- Tab 3: JianYing Pro Handlers ----------------
  const handleExportJianying = async (projectIdInput?: string | number) => {
    const pid = projectIdInput ?? exportTargetProjId ?? activeProject?.id;
    if (!pid) {
      toast.error('请先选择待导出的视频工程');
      return;
    }
    setBusyKey('jy-export');
    try {
      const res = await api.jianying.exportProject(pid);
      toast.success('已生成剪映专业版微秒级草稿包 (.zip)');
      await loadAll(pid);
      if (res?.inspection) {
        setInspectionReport(normalizeObj(res.inspection));
      }
    } catch (err) {
      toast.error(`导出剪映草稿失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleInspectZip = async (item: ExtendedJianyingExport) => {
    setBusyKey('jy-inspect');
    try {
      const res = await api.jianying.inspect({
        zip_path: item.zip_path || '',
        zip_url: item.zip_url || '',
      });
      setInspectionReport(normalizeObj(res?.inspection || res));
      toast.success('剪映草稿结构校验通过');
    } catch (err) {
      toast.error(`结构校验失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const activeVideoUrl = useMemo(() => getProjectVideoUrl(activeProject), [activeProject]);

  const activeStatusBadge = useMemo(() => getProjectStatusBadge(activeProject), [activeProject]);

  return (
    <section id="view-video" className="studio-page" aria-label="一键成片与双人播客">
      <div className="studio-header">
        <div className="studio-header-main">
          <h1 className="studio-title">
            <Clapperboard size={18} strokeWidth={1.75} />
            <span>一键成片与双人播客</span>
          </h1>
          <p className="studio-subtitle">
            输入主题或文案自动拆解分镜、配音配乐合成短视频成片，支持数字人主播角标、双人对谈播客与导出剪映草稿。
          </p>
        </div>
        <Flex gap="2" align="center" wrap="wrap">
          <Button
            size="2"
            variant="surface"
            color="gray"
            type="button"
            onClick={() => void loadAll()}
          >
            <RefreshCw size={14} />
            刷新列表
          </Button>
          <Button
            size="2"
            variant="surface"
            color="gray"
            type="button"
            onClick={() => setCreateOpen(true)}
          >
            <Plus size={14} />
            自定义新建工程
          </Button>
        </Flex>
      </div>

      {/* ===================== TOP「图文一键成片」1-LINE QUICK GENERATE BAR ===================== */}
      <div
        style={{
          background: '#FFFFFF',
          borderRadius: 14,
          padding: '12px 16px',
          border: '1px solid rgba(15, 23, 42, 0.07)',
          boxShadow: '0 1px 3px rgba(15, 23, 42, 0.03)',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            padding: '4px 10px',
            borderRadius: 8,
            background: '#F4F4F5',
            color: '#09090B',
            fontSize: 12,
            fontWeight: 650,
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
        >
          <Sparkles size={13} />
          图文一键成片
        </span>

        <input
          type="text"
          placeholder="输入视频主题或粘贴公众号文案，AI 自动拆解分镜、配音配乐并合成成片..."
          value={quickInput}
          onChange={(e) => setQuickInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && busyKey !== 'quick-create') {
              void handleQuickGenerateVideo();
            }
          }}
          style={{
            flex: '1 1 280px',
            minWidth: 220,
            height: 36,
            padding: '0 12px',
            borderRadius: 9,
            border: '1px solid rgba(15, 23, 42, 0.09)',
            background: '#F8FAFC',
            fontSize: 13,
            color: '#09090B',
            outline: 'none',
            fontFamily: 'inherit',
          }}
        />

        <Select.Root value={quickAspect} onValueChange={setQuickAspect} size="2">
          <Select.Trigger
            variant="surface"
            color="gray"
            style={{ minWidth: 138, borderRadius: 9 }}
          />
          <Select.Content>
            <Select.Item value="9:16">9:16 抖音竖屏</Select.Item>
            <Select.Item value="16:9">16:9 B站横屏</Select.Item>
            <Select.Item value="1:1">1:1 方形视频</Select.Item>
          </Select.Content>
        </Select.Root>

        <Select.Root value={quickVoice} onValueChange={setQuickVoice} size="2">
          <Select.Trigger
            variant="surface"
            color="gray"
            style={{ minWidth: 148, borderRadius: 9 }}
          />
          <Select.Content>
            {voices.map((v) => (
              <Select.Item key={v.id} value={v.id}>
                {formatVoiceLabel(v.id, v.label)}
              </Select.Item>
            ))}
          </Select.Content>
        </Select.Root>

        <button
          type="button"
          disabled={busyKey === 'quick-create'}
          onClick={() => void handleQuickGenerateVideo()}
          style={{
            appearance: 'none',
            border: 'none',
            background: '#09090B',
            color: '#FFFFFF',
            height: 36,
            padding: '0 16px',
            borderRadius: 9,
            fontSize: 13,
            fontWeight: 600,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            cursor: busyKey === 'quick-create' ? 'wait' : 'pointer',
            whiteSpace: 'nowrap',
            flexShrink: 0,
            opacity: busyKey === 'quick-create' ? 0.75 : 1,
          }}
        >
          <Clapperboard size={14} />
          {busyKey === 'quick-create' ? '正在拆解并合成...' : '一键生成成片'}
        </button>
      </div>

      <Tabs.Root value={tab} onValueChange={setTab}>
        <Tabs.List size="2">
          <Tabs.Trigger value="video">口播短视频成片 ({visibleProjects.length})</Tabs.Trigger>
          <Tabs.Trigger value="podcast">双人对话播客 ({episodes.length})</Tabs.Trigger>
          <Tabs.Trigger value="jianying">剪映草稿库 ({jyExports.length})</Tabs.Trigger>
        </Tabs.List>

        {/* ==================== TAB 1: 口播短视频成片 ==================== */}
        <Tabs.Content value="video" style={{ paddingTop: 16 }}>
          <div className="studio-split-sidebar">
            {/* Left Sidebar: Video Projects Roster */}
            <Card size="2">
              <Flex direction="column" gap="2">
                <Flex justify="between" align="center">
                  <Heading size="2">成片与草稿列表 ({visibleProjects.length})</Heading>
                  <Button
                    size="1"
                    variant="soft"
                    color="gray"
                    type="button"
                    onClick={() => setCreateOpen(true)}
                  >
                    <Plus size={12} />
                    新建
                  </Button>
                </Flex>
                <Separator size="4" />

                {visibleProjects.length === 0 ? (
                  <Text size="2" color="gray">
                    暂无短视频工程，可在上方输入主题点击「一键生成成片」。
                  </Text>
                ) : (
                  <Flex direction="column" gap="2" style={{ maxHeight: 640, overflowY: 'auto' }}>
                    {visibleProjects.map((p) => {
                      const isSelected = String(activeProject?.id) === String(p.id);
                      const statusMeta = getProjectStatusBadge(p);
                      const sceneCount = getProjectScenes(p).length;
                      return (
                        <button
                          key={String(p.id)}
                          type="button"
                          onClick={() => selectVideoProject(p, true)}
                          style={{
                            appearance: 'none',
                            textAlign: 'left',
                            padding: '10px 12px',
                            borderRadius: 10,
                            border: isSelected
                              ? '1.5px solid #09090B'
                              : '1px solid rgba(15, 23, 42, 0.08)',
                            background: isSelected ? '#F8FAFC' : '#FFFFFF',
                            cursor: 'pointer',
                            width: '100%',
                            transition: 'border-color 120ms ease, background-color 120ms ease',
                          }}
                        >
                          <Flex justify="between" align="center" gap="2" mb="1">
                            <Flex align="center" gap="1">
                              <span
                                style={{
                                  fontSize: 10.5,
                                  fontWeight: 600,
                                  padding: '1.5px 7px',
                                  borderRadius: 999,
                                  background: statusMeta.bg,
                                  color: statusMeta.color,
                                  border: `1px solid ${statusMeta.border}`,
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {statusMeta.label}
                              </span>
                              <span
                                className="studio-mono"
                                style={{
                                  fontSize: 10.5,
                                  padding: '1.5px 6px',
                                  borderRadius: 6,
                                  background: '#F4F4F5',
                                  color: '#52525B',
                                }}
                              >
                                {p.aspect_ratio || '9:16'}
                              </span>
                            </Flex>
                            <Text size="1" color="gray" className="studio-mono">
                              {fmtDuration(p.duration_sec)}
                            </Text>
                          </Flex>
                          <Text
                            size="2"
                            weight={isSelected ? 'bold' : 'medium'}
                            style={{
                              display: 'block',
                              color: '#09090B',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {cleanProjectTitle(p.title)}
                          </Text>
                          <Text
                            size="1"
                            color="gray"
                            style={{ display: 'block', marginTop: 2, fontSize: 11 }}
                          >
                            #{p.id} · {sceneCount > 0 ? `分镜 ${sceneCount} 段` : '待生成分镜'}
                          </Text>
                        </button>
                      );
                    })}
                  </Flex>
                )}
              </Flex>
            </Card>

            {/* Right Workspace: Selected Video Project Inspector & Storyboard */}
            {activeProject ? (
              <Flex direction="column" gap="3" style={{ minWidth: 0 }}>
                {/* Project Action Header */}
                <Card size="2">
                  <Flex justify="between" align="center" gap="3" wrap="wrap">
                    <Flex direction="column" gap="1" style={{ minWidth: 0, flex: 1 }}>
                      <Flex align="center" gap="2" wrap="wrap">
                        <Badge variant="surface" color="gray" className="studio-mono">
                          #{activeProject.id}
                        </Badge>
                        <Heading size="3" style={{ color: '#09090B' }}>
                          {cleanProjectTitle(activeProject.title)}
                        </Heading>
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 600,
                            padding: '2px 8px',
                            borderRadius: 999,
                            background: activeStatusBadge.bg,
                            color: activeStatusBadge.color,
                            border: `1px solid ${activeStatusBadge.border}`,
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {activeStatusBadge.label}
                        </span>
                      </Flex>
                      <Text size="1" color="gray">
                        画幅 {editAspect} · 时长 {fmtDuration(activeProject.duration_sec)} · 分镜{' '}
                        {scenes.length} 段
                      </Text>
                    </Flex>

                    <Flex gap="2" wrap="wrap" align="center">
                      <Button
                        size="2"
                        variant="surface"
                        color="gray"
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() => void handleRenderVideo()}
                      >
                        <Play size={13} />
                        {busyKey === 'render-video' ? '提交合成中...' : '生成/重新合成视频'}
                      </Button>

                      <Button
                        size="2"
                        variant="surface"
                        color="gray"
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() => void handleExportJianying(activeProject.id)}
                      >
                        <FolderArchive size={13} />
                        导剪映草稿
                      </Button>

                      <Button
                        size="2"
                        type="button"
                        style={{ backgroundColor: '#09090B', color: '#FFFFFF', cursor: 'pointer' }}
                        disabled={busyKey !== null}
                        onClick={() => void handleSendToOmniCut(activeProject)}
                      >
                        <Scissors size={13} />
                        送去视频剪辑精修
                      </Button>

                      <Button
                        size="1"
                        variant="ghost"
                        color="gray"
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() => void handleDeleteProject(activeProject.id)}
                        title="删除工程"
                      >
                        <Trash2 size={13} />
                      </Button>
                    </Flex>
                  </Flex>

                  {renderTask ? (
                    <Flex direction="column" gap="1" mt="3">
                      <Flex justify="between" align="center">
                        <Text size="1" color="gray">
                          {stripEmojis(renderTask.step || '正在合成多轨音视频成片...')}
                        </Text>
                        <Text size="1" className="studio-mono">
                          {renderTask.progress ?? 35}%
                        </Text>
                      </Flex>
                      <Progress value={Number(renderTask.progress ?? 35)} color="gray" />
                    </Flex>
                  ) : null}
                </Card>

                {/* 2-Column Player + Multi-Ratio Cover Suite | Voice/BGM/Subtitle + Digital Human Anchor */}
                <div className="studio-grid-2">
                  {/* Left: Video Player & Multi-Ratio Cover Suite */}
                  <Card size="2">
                    <Flex direction="column" gap="3">
                      <Flex justify="between" align="center">
                        <Heading size="2">成片预览与多尺寸封面</Heading>
                        <Badge variant="soft" color="gray" className="studio-mono">
                          {editAspect}
                        </Badge>
                      </Flex>

                      {activeVideoUrl ? (
                        <video
                          key={activeVideoUrl}
                          src={safeUrl(activeVideoUrl)}
                          poster={
                            activeProject.cover_url ? safeUrl(activeProject.cover_url) : undefined
                          }
                          controls
                          preload="metadata"
                          style={{
                            width: '100%',
                            maxHeight: 300,
                            borderRadius: 10,
                            background: '#0F1115',
                            border: '1px solid rgba(15, 23, 42, 0.08)',
                          }}
                        />
                      ) : (
                        <Flex
                          direction="column"
                          align="center"
                          justify="center"
                          gap="2"
                          style={{
                            height: 200,
                            padding: 16,
                            borderRadius: 10,
                            background: '#F8FAFC',
                            border: '1px dashed rgba(15, 23, 42, 0.14)',
                            textAlign: 'center',
                          }}
                        >
                          <Text size="2" color="gray">
                            当前草稿尚未合成视频成片，可确认下方分镜台词后点击生成。
                          </Text>
                          <Button
                            size="2"
                            type="button"
                            style={{ backgroundColor: '#09090B', color: '#FFFFFF', cursor: 'pointer' }}
                            disabled={busyKey !== null}
                            onClick={() => void handleRenderVideo()}
                          >
                            <Play size={13} />
                            立即合成视频成片
                          </Button>
                        </Flex>
                      )}

                      {activeProject.voiceover_url || activeProject.audio_url ? (
                        <audio
                          src={safeUrl(activeProject.voiceover_url || activeProject.audio_url)}
                          controls
                          preload="metadata"
                          style={{ width: '100%', height: 32 }}
                        />
                      ) : null}

                      <Separator size="4" />

                      {/* Multi-Ratio Cover Suite */}
                      <Flex direction="column" gap="2">
                        <Flex justify="between" align="center" wrap="wrap" gap="2">
                          <Text size="1" weight="medium" color="gray">
                            多比例封面制作
                          </Text>
                          <Flex gap="1" wrap="wrap">
                            {['9:16', '16:9', '1:1'].map((ratio) => (
                              <Button
                                key={ratio}
                                size="1"
                                variant="surface"
                                color="gray"
                                type="button"
                                disabled={busyKey === 'cover-video'}
                                onClick={() => void handleGenerateCoverSuite(ratio)}
                              >
                                <ImageIcon size={12} />
                                {ratio} 封面
                              </Button>
                            ))}
                          </Flex>
                        </Flex>

                        {activeProject.cover_url ? (
                          <img
                            src={safeUrl(activeProject.cover_url)}
                            alt="视频工程封面"
                            style={{
                              width: '100%',
                              maxHeight: 150,
                              objectFit: 'contain',
                              borderRadius: 8,
                              background: '#F8FAFC',
                              border: '1px solid rgba(15, 23, 42, 0.07)',
                            }}
                          />
                        ) : null}
                      </Flex>
                    </Flex>
                  </Card>

                  {/* Right: 配音、字幕、配乐与数字人主播 */}
                  <Card size="2">
                    <Flex direction="column" gap="3">
                      <Flex justify="between" align="center">
                        <Heading size="2">配音、字幕、配乐与数字人主播</Heading>
                        <Button
                          size="1"
                          variant="soft"
                          color="gray"
                          type="button"
                          disabled={busyKey === 'save-video'}
                          onClick={() => void handleSaveProjectParams()}
                        >
                          <Save size={12} />
                          保存参数
                        </Button>
                      </Flex>

                      <div className="studio-grid-2">
                        <Flex direction="column" gap="1">
                          <Text size="1" color="gray">
                            画幅比例
                          </Text>
                          <Select.Root value={editAspect} onValueChange={setEditAspect}>
                            <Select.Trigger />
                            <Select.Content>
                              <Select.Item value="9:16">9:16 抖音竖屏</Select.Item>
                              <Select.Item value="16:9">16:9 B站横屏</Select.Item>
                              <Select.Item value="1:1">1:1 方形视频</Select.Item>
                            </Select.Content>
                          </Select.Root>
                        </Flex>

                        <Flex direction="column" gap="1">
                          <Text size="1" color="gray">
                            主播配音音色
                          </Text>
                          <Select.Root value={editVoice} onValueChange={setEditVoice}>
                            <Select.Trigger />
                            <Select.Content>
                              {voices.map((v) => (
                                <Select.Item key={v.id} value={v.id}>
                                  {formatVoiceLabel(v.id, v.label)}
                                </Select.Item>
                              ))}
                            </Select.Content>
                          </Select.Root>
                        </Flex>

                        <Flex direction="column" gap="1">
                          <Text size="1" color="gray">
                            字幕花字样式
                          </Text>
                          <Select.Root value={editSubStyle} onValueChange={setEditSubStyle}>
                            <Select.Trigger />
                            <Select.Content>
                              {subtitleStyles.map((s) => (
                                <Select.Item key={s.id} value={s.id}>
                                  {s.label || s.id}
                                </Select.Item>
                              ))}
                            </Select.Content>
                          </Select.Root>
                        </Flex>

                        <Flex direction="column" gap="1">
                          <Text size="1" color="gray">
                            背景音乐氛围
                          </Text>
                          <Select.Root value={editBgmStyle} onValueChange={setEditBgmStyle}>
                            <Select.Trigger />
                            <Select.Content>
                              {bgmStyles.map((b) => (
                                <Select.Item key={b.id} value={b.id}>
                                  {b.label || b.id}
                                </Select.Item>
                              ))}
                            </Select.Content>
                          </Select.Root>
                        </Flex>
                      </div>

                      <Separator size="4" />

                      {/* 数字人主播角标 Section */}
                      <Flex direction="column" gap="2">
                        <Flex align="center" gap="2">
                          <UserCheck size={14} />
                          <Text size="2" weight="bold">
                            数字人主播角标
                          </Text>
                        </Flex>

                        <div className="studio-grid-3">
                          <Select.Root value={pipPreset} onValueChange={setPipPreset}>
                            <Select.Trigger />
                            <Select.Content>
                              {avatars.map((av) => (
                                <Select.Item key={av.id} value={av.id}>
                                  {av.label || av.id}
                                </Select.Item>
                              ))}
                            </Select.Content>
                          </Select.Root>

                          <Select.Root value={pipPosition} onValueChange={setPipPosition}>
                            <Select.Trigger />
                            <Select.Content>
                              <Select.Item value="bottom_right">右下角角标</Select.Item>
                              <Select.Item value="bottom_left">左下角角标</Select.Item>
                              <Select.Item value="top_right">右上角角标</Select.Item>
                            </Select.Content>
                          </Select.Root>

                          <Select.Root value={pipScale} onValueChange={setPipScale}>
                            <Select.Trigger />
                            <Select.Content>
                              <Select.Item value="0.20">20% 紧凑</Select.Item>
                              <Select.Item value="0.24">24% 标准</Select.Item>
                              <Select.Item value="0.30">30% 突出</Select.Item>
                            </Select.Content>
                          </Select.Root>
                        </div>

                        <Button
                          size="2"
                          variant="surface"
                          color="gray"
                          type="button"
                          disabled={busyKey === 'pip-video'}
                          onClick={() => void handleApplyPip()}
                        >
                          <Film size={14} />
                          {busyKey === 'pip-video'
                            ? '正在合成数字人主播角标...'
                            : '叠加数字人主播角标'}
                        </Button>
                      </Flex>
                    </Flex>
                  </Card>
                </div>

                {/* Numbered Storyboard Cards (分镜脚本与口播台词) */}
                <Card size="2">
                  <Flex justify="between" align="center" mb="3" wrap="wrap" gap="2">
                    <Heading size="2">分镜脚本与口播台词 ({scenes.length})</Heading>
                    <Flex gap="2" wrap="wrap">
                      <Button
                        size="1"
                        variant="surface"
                        color="gray"
                        type="button"
                        disabled={busyKey === 'auto-scenes'}
                        onClick={() => void handleAutoGenerateScenes()}
                      >
                        <Sparkles size={12} />
                        {busyKey === 'auto-scenes' ? '生成分镜中...' : 'AI 自动生成分镜台词'}
                      </Button>
                      <Button
                        size="1"
                        variant="surface"
                        color="gray"
                        type="button"
                        onClick={() =>
                          setScenes((prev) => [
                            ...prev,
                            {
                              scene_index: prev.length + 1,
                              title: `画面要点 ${String(prev.length + 1).padStart(2, '0')}`,
                              badge: `镜头 ${String(prev.length + 1).padStart(2, '0')}`,
                              narration: '',
                            },
                          ])
                        }
                      >
                        <Plus size={12} />
                        新增镜头
                      </Button>
                      <Button
                        size="1"
                        variant="soft"
                        color="gray"
                        type="button"
                        disabled={busyKey === 'save-video'}
                        onClick={() => void handleSaveProjectParams()}
                      >
                        <Save size={12} />
                        保存分镜修改
                      </Button>
                    </Flex>
                  </Flex>

                  {scenes.length === 0 ? (
                    <div
                      style={{
                        padding: '28px 20px',
                        borderRadius: 12,
                        background: '#F8FAFC',
                        border: '1px dashed rgba(15, 23, 42, 0.12)',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 10,
                        textAlign: 'center',
                      }}
                    >
                      <div style={{ fontSize: 13.5, fontWeight: 600, color: '#09090B' }}>
                        当前工程尚未添加分镜脚本与口播台词
                      </div>
                      <div style={{ fontSize: 12.5, color: '#71717A', maxWidth: 460 }}>
                        点击下方按钮，AI 将根据当前视频标题「{cleanProjectTitle(activeProject.title)}」自动拆解黄金开场、核心干货与结尾引导分镜。
                      </div>
                      <button
                        type="button"
                        disabled={busyKey === 'auto-scenes'}
                        onClick={() => void handleAutoGenerateScenes()}
                        style={{
                          appearance: 'none',
                          border: 'none',
                          background: '#09090B',
                          color: '#FFFFFF',
                          height: 34,
                          padding: '0 16px',
                          borderRadius: 9,
                          fontSize: 12.5,
                          fontWeight: 600,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          cursor: busyKey === 'auto-scenes' ? 'wait' : 'pointer',
                          marginTop: 2,
                        }}
                      >
                        <Sparkles size={13} />
                        {busyKey === 'auto-scenes' ? '正在自动拆解分镜台词...' : 'AI 自动生成分镜台词'}
                      </button>
                    </div>
                  ) : (
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))',
                        gap: 12,
                      }}
                    >
                      {scenes.map((sc, idx) => {
                        const estSec =
                          typeof sc.duration_sec === 'number' && sc.duration_sec > 0
                            ? `${sc.duration_sec.toFixed(1)} 秒`
                            : `约 ${Math.max(3, Math.ceil((sc.narration || '').length / 4.5))} 秒`;
                        return (
                          <div
                            key={idx}
                            style={{
                              padding: '12px 14px',
                              borderRadius: 12,
                              background: '#F8FAFC',
                              border: '1px solid rgba(15, 23, 42, 0.07)',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 9,
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 8,
                              }}
                            >
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: 7,
                                  minWidth: 0,
                                  flex: 1,
                                }}
                              >
                                <span
                                  style={{
                                    fontSize: 11,
                                    fontWeight: 650,
                                    padding: '2px 8px',
                                    borderRadius: 6,
                                    background: '#09090B',
                                    color: '#FFFFFF',
                                    whiteSpace: 'nowrap',
                                    flexShrink: 0,
                                  }}
                                >
                                  镜头 {String(idx + 1).padStart(2, '0')}
                                </span>
                                <input
                                  type="text"
                                  placeholder="画面标题或提示词..."
                                  value={sc.title || ''}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setScenes((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, title: val } : item,
                                      ),
                                    );
                                  }}
                                  style={{
                                    flex: 1,
                                    minWidth: 0,
                                    height: 27,
                                    padding: '0 8px',
                                    borderRadius: 6,
                                    border: '1px solid rgba(15, 23, 42, 0.08)',
                                    background: '#FFFFFF',
                                    fontSize: 12,
                                    fontWeight: 600,
                                    color: '#09090B',
                                    outline: 'none',
                                    fontFamily: 'inherit',
                                  }}
                                />
                              </div>

                              <div
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 5,
                                  flexShrink: 0,
                                }}
                              >
                                <span
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 3,
                                    fontSize: 11,
                                    padding: '2px 7px',
                                    borderRadius: 999,
                                    background: '#FFFFFF',
                                    border: '1px solid rgba(15, 23, 42, 0.07)',
                                    color: '#52525B',
                                    whiteSpace: 'nowrap',
                                  }}
                                >
                                  <Clock size={10.5} />
                                  {estSec}
                                </span>
                                <button
                                  type="button"
                                  title="删除此镜头"
                                  onClick={() =>
                                    setScenes((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                  style={{
                                    appearance: 'none',
                                    border: 'none',
                                    background: 'transparent',
                                    color: '#A1A1AA',
                                    width: 24,
                                    height: 24,
                                    borderRadius: 6,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    cursor: 'pointer',
                                  }}
                                >
                                  <Trash2 size={12} />
                                </button>
                              </div>
                            </div>

                            <textarea
                              rows={3}
                              placeholder="输入本镜头口播台词..."
                              value={sc.narration || ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                setScenes((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, narration: val } : item,
                                  ),
                                );
                              }}
                              style={{
                                width: '100%',
                                padding: '7px 9px',
                                borderRadius: 8,
                                border: '1px solid rgba(15, 23, 42, 0.07)',
                                background: '#FFFFFF',
                                fontSize: 12.5,
                                lineHeight: 1.55,
                                color: '#27272A',
                                resize: 'vertical',
                                outline: 'none',
                                fontFamily: 'inherit',
                              }}
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Card>
              </Flex>
            ) : (
              <Card size="2">
                <Text size="2" color="gray">
                  请选择左侧已有视频工程，或在顶部输入主题点击「一键生成成片」。
                </Text>
              </Card>
            )}
          </div>
        </Tabs.Content>

        {/* ==================== TAB 2: 双人对话播客 (阿泽 × 知夏) ==================== */}
        <Tabs.Content value="podcast" style={{ paddingTop: 16 }}>
          <div className="studio-grid-2">
            {/* Left: Dialogue Script Generator & Renderer */}
            <Card size="2">
              <Flex direction="column" gap="3">
                <Flex justify="between" align="center">
                  <Heading size="3">双人对话脚本生成与合成 (阿泽 × 知夏)</Heading>
                  <Badge variant="soft" color="gray">
                    双人自然语音对谈
                  </Badge>
                </Flex>

                <TextField.Root
                  placeholder="输入播客深度对谈主题..."
                  value={podTopic}
                  onChange={(e) => setPodTopic(e.target.value)}
                />

                <div className="studio-grid-3">
                  <Select.Root value={podArticleId} onValueChange={setPodArticleId}>
                    <Select.Trigger placeholder="关联公众号长文..." />
                    <Select.Content>
                      <Select.Item value="none">不关联文章（自由主题）</Select.Item>
                      {articles.map((a) => (
                        <Select.Item key={String(a.id)} value={String(a.id)}>
                          #{a.id} · {stripEmojis(a.title).slice(0, 18)}
                        </Select.Item>
                      ))}
                    </Select.Content>
                  </Select.Root>

                  <Select.Root value={podTurnCount} onValueChange={setPodTurnCount}>
                    <Select.Trigger />
                    <Select.Content>
                      <Select.Item value="4">4 轮快评</Select.Item>
                      <Select.Item value="6">6 轮标准对谈</Select.Item>
                      <Select.Item value="8">8 轮深度拆解</Select.Item>
                      <Select.Item value="10">10 轮完整专题</Select.Item>
                    </Select.Content>
                  </Select.Root>

                  <Select.Root value={podAspect} onValueChange={setPodAspect}>
                    <Select.Trigger />
                    <Select.Content>
                      <Select.Item value="9:16">9:16 竖屏声波视频</Select.Item>
                      <Select.Item value="16:9">16:9 横屏演播室</Select.Item>
                    </Select.Content>
                  </Select.Root>
                </div>

                <Flex justify="between" align="center" wrap="wrap" gap="2">
                  <Flex align="center" gap="2">
                    <Switch
                      size="1"
                      checked={podIncludeBgm}
                      onCheckedChange={setPodIncludeBgm}
                    />
                    <Text size="1" color="gray">
                      混音环境氛围与轻音乐
                    </Text>
                  </Flex>

                  <Flex gap="2">
                    <Button
                      size="2"
                      variant="surface"
                      color="gray"
                      type="button"
                      disabled={busyKey !== null}
                      onClick={() => void handleGeneratePodcastScript()}
                    >
                      <RefreshCw size={13} />
                      {busyKey === 'pod-script' ? '撰写中...' : '生成对话脚本'}
                    </Button>
                    <Button
                      size="2"
                      type="button"
                      style={{ backgroundColor: '#09090B', color: '#FAFAFA' }}
                      disabled={busyKey !== null}
                      onClick={() => void handleRenderPodcastEpisode()}
                    >
                      <Mic size={13} />
                      {busyKey === 'pod-render' ? '合成音视频中...' : '合成播客节目'}
                    </Button>
                  </Flex>
                </Flex>

                <Separator size="4" />

                <Flex justify="between" align="center">
                  <Text size="1" weight="bold" color="gray">
                    对话轮次台本 ({draftTurns.length})
                  </Text>
                  <Button
                    size="1"
                    variant="ghost"
                    color="gray"
                    type="button"
                    onClick={() =>
                      setDraftTurns((prev) => [
                        ...prev,
                        {
                          speaker: prev.length % 2 === 0 ? '阿泽' : '知夏',
                          text: '',
                        },
                      ])
                    }
                  >
                    <Plus size={12} />
                    添加一轮
                  </Button>
                </Flex>

                {draftTurns.length === 0 ? (
                  <Text size="2" color="gray">
                    点击「生成对话脚本」预览并微调阿泽与知夏的交叉问答台词，或直接点击「合成播客节目」一键出片。
                  </Text>
                ) : (
                  <Flex direction="column" gap="2" style={{ maxHeight: 380, overflowY: 'auto' }}>
                    {draftTurns.map((turn, idx) => (
                      <Card key={idx} size="1">
                        <Flex direction="column" gap="1">
                          <Flex justify="between" align="center">
                            <Select.Root
                              value={turn.speaker || '阿泽'}
                              onValueChange={(sp) =>
                                setDraftTurns((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, speaker: sp } : item,
                                  ),
                                )
                              }
                            >
                              <Select.Trigger style={{ width: 100 }} />
                              <Select.Content>
                                <Select.Item value="阿泽">阿泽 (主笔)</Select.Item>
                                <Select.Item value="知夏">知夏 (观察)</Select.Item>
                              </Select.Content>
                            </Select.Root>
                            <Button
                              size="1"
                              variant="ghost"
                              color="gray"
                              type="button"
                              onClick={() =>
                                setDraftTurns((prev) => prev.filter((_, i) => i !== idx))
                              }
                            >
                              <Trash2 size={12} />
                            </Button>
                          </Flex>
                          <TextArea
                            rows={2}
                            value={turn.text}
                            onChange={(e) => {
                              const val = e.target.value;
                              setDraftTurns((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, text: val } : item)),
                              );
                            }}
                          />
                        </Flex>
                      </Card>
                    ))}
                  </Flex>
                )}
              </Flex>
            </Card>

            {/* Right: Episodes List & Playable Audio/Video Player */}
            <Flex direction="column" gap="3">
              {activeEpisode ? (
                <Card size="2">
                  <Flex direction="column" gap="3">
                    <Flex justify="between" align="center" gap="2">
                      <Heading size="3">{stripEmojis(activeEpisode.title)}</Heading>
                      <Badge variant="surface" color="gray" className="studio-mono">
                        {fmtDuration(activeEpisode.duration_sec)}
                      </Badge>
                    </Flex>

                    {activeEpisode.video_url ? (
                      <video
                        key={activeEpisode.video_url}
                        src={safeUrl(activeEpisode.video_url)}
                        controls
                        preload="metadata"
                        style={{
                          width: '100%',
                          maxHeight: 260,
                          borderRadius: 10,
                          background: '#0F1115',
                        }}
                      />
                    ) : null}

                    {activeEpisode.audio_url ? (
                      <audio
                        key={activeEpisode.audio_url}
                        src={safeUrl(activeEpisode.audio_url)}
                        controls
                        preload="metadata"
                        style={{ width: '100%' }}
                      />
                    ) : null}

                    {Array.isArray(activeEpisode.turns) && activeEpisode.turns.length > 0 ? (
                      <Flex
                        direction="column"
                        gap="2"
                        style={{
                          maxHeight: 240,
                          overflowY: 'auto',
                          paddingTop: 6,
                          borderTop: '1px solid var(--gray-a4)',
                        }}
                      >
                        {activeEpisode.turns.map((t, idx) => (
                          <Flex key={idx} gap="2" align="start">
                            <Badge
                              variant={t.speaker === '阿泽' ? 'solid' : 'soft'}
                              color="gray"
                              highContrast={t.speaker === '阿泽'}
                              style={{ flexShrink: 0 }}
                            >
                              {stripEmojis(t.speaker)}
                            </Badge>
                            <Text size="2" style={{ lineHeight: 1.55 }}>
                              {stripEmojis(t.text)}
                            </Text>
                          </Flex>
                        ))}
                      </Flex>
                    ) : null}
                  </Flex>
                </Card>
              ) : null}

              <Card size="2">
                <Heading size="2" mb="2">
                  已生成播客节目单 ({episodes.length})
                </Heading>
                <Table.Root variant="surface" size="1">
                  <Table.Header>
                    <Table.Row>
                      <Table.ColumnHeaderCell>节目标题</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell style={{ width: 72 }}>时长</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell style={{ width: 84 }}>播放</Table.ColumnHeaderCell>
                    </Table.Row>
                  </Table.Header>
                  <Table.Body>
                    {episodes.length === 0 ? (
                      <Table.Row>
                        <Table.Cell colSpan={3}>
                          <Text size="2" color="gray">
                            暂无历史播客节目。
                          </Text>
                        </Table.Cell>
                      </Table.Row>
                    ) : (
                      episodes.map((ep) => (
                        <Table.Row key={String(ep.id)}>
                          <Table.Cell>
                            <Text
                              size="2"
                              weight={
                                String(activeEpisode?.id) === String(ep.id) ? 'bold' : 'regular'
                              }
                            >
                              {stripEmojis(ep.title)}
                            </Text>
                          </Table.Cell>
                          <Table.Cell className="studio-mono">
                            {fmtDuration(ep.duration_sec)}
                          </Table.Cell>
                          <Table.Cell>
                            <Button
                              size="1"
                              variant="surface"
                              color="gray"
                              type="button"
                              onClick={() => setActiveEpisode(ep)}
                            >
                              <Play size={11} />
                              试听
                            </Button>
                          </Table.Cell>
                        </Table.Row>
                      ))
                    )}
                  </Table.Body>
                </Table.Root>
              </Card>
            </Flex>
          </div>
        </Tabs.Content>

        {/* ==================== TAB 3: 剪映草稿库 ==================== */}
        <Tabs.Content value="jianying" style={{ paddingTop: 16 }}>
          <Flex direction="column" gap="3">
            <Card size="2">
              <Flex justify="between" align="center" gap="3" wrap="wrap">
                <Flex align="center" gap="2" wrap="wrap" style={{ flex: 1 }}>
                  <Text size="2" weight="medium">
                    选择视频工程生成剪映专业版草稿压缩包：
                  </Text>
                  <Select.Root
                    value={exportTargetProjId || undefined}
                    onValueChange={setExportTargetProjId}
                  >
                    <Select.Trigger placeholder="选择视频工程..." style={{ minWidth: 240 }} />
                    <Select.Content>
                      {visibleProjects.map((p) => (
                        <Select.Item key={String(p.id)} value={String(p.id)}>
                          #{p.id} · {cleanProjectTitle(p.title).slice(0, 26)} ({p.aspect_ratio || '9:16'})
                        </Select.Item>
                      ))}
                    </Select.Content>
                  </Select.Root>
                </Flex>

                <Button
                  size="2"
                  type="button"
                  style={{ backgroundColor: '#09090B', color: '#FAFAFA' }}
                  disabled={!exportTargetProjId || busyKey === 'jy-export'}
                  onClick={() => void handleExportJianying()}
                >
                  <FolderArchive size={14} />
                  {busyKey === 'jy-export' ? '打包剪映时间轴中...' : '导出剪映草稿包'}
                </Button>
              </Flex>
            </Card>

            <Card size="2">
              <Heading size="2" mb="3">
                已导出剪映专业版草稿库 ({jyExports.length})
              </Heading>
              <Table.Root variant="surface" size="1">
                <Table.Header>
                  <Table.Row>
                    <Table.ColumnHeaderCell>草稿包名称</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>轨道数</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>时间轴时长</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>体积</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>导出时间</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>操作</Table.ColumnHeaderCell>
                  </Table.Row>
                </Table.Header>
                <Table.Body>
                  {jyExports.length === 0 ? (
                    <Table.Row>
                      <Table.Cell colSpan={6}>
                        <Text size="2" color="gray">
                          暂无剪映草稿包，选择上方视频工程即可生成包含独立画面轨、配音轨与字幕轨的剪映草稿压缩包。
                        </Text>
                      </Table.Cell>
                    </Table.Row>
                  ) : (
                    jyExports.map((item, idx) => {
                      const titleLabel = stripEmojis(
                        item.draft_name || item.title || item.folder_name || `剪映草稿 #${idx + 1}`,
                      );
                      const durSec =
                        item.duration_sec ??
                        (item.duration_us ? Number(item.duration_us) / 1_000_000 : 0);
                      return (
                        <Table.Row key={`${item.zip_path || item.zip_url || idx}`}>
                          <Table.Cell>
                            <Text size="2" weight="medium">
                              {titleLabel}
                            </Text>
                          </Table.Cell>
                          <Table.Cell className="studio-mono">
                            {item.tracks_count ?? 3} 轨
                          </Table.Cell>
                          <Table.Cell className="studio-mono">{fmtDuration(durSec)}</Table.Cell>
                          <Table.Cell className="studio-mono">
                            {fmtBytes(item.size_bytes)}
                          </Table.Cell>
                          <Table.Cell className="studio-mono">
                            {fmtDate(item.created_at)}
                          </Table.Cell>
                          <Table.Cell>
                            <Flex gap="2" wrap="wrap">
                              <Button
                                size="1"
                                variant="surface"
                                color="gray"
                                type="button"
                                onClick={() =>
                                  void getRuntime()
                                    .installJianyingDraft({
                                      zipUrl: item.zip_url,
                                      zipPath: item.zip_path,
                                      projectTitle: titleLabel,
                                    })
                                    .then((res) =>
                                      toast.success(
                                        res.installedPath
                                          ? `已直装至本地剪映草稿目录: ${res.installedPath}`
                                          : '已开始下载剪映草稿压缩包',
                                      ),
                                    )
                                }
                              >
                                <Download size={12} />
                                导入本地剪映 / 下载
                              </Button>

                              <Button
                                size="1"
                                variant="ghost"
                                color="gray"
                                type="button"
                                disabled={busyKey === 'jy-inspect'}
                                onClick={() => void handleInspectZip(item)}
                              >
                                <CheckCircle2 size={12} />
                                校验草稿完整性
                              </Button>
                            </Flex>
                          </Table.Cell>
                        </Table.Row>
                      );
                    })
                  )}
                </Table.Body>
              </Table.Root>
            </Card>

            {inspectionReport ? (
              <Card size="2">
                <Flex justify="between" align="center" mb="2">
                  <Flex align="center" gap="2">
                    <CheckCircle2 size={15} />
                    <Heading size="2">剪映草稿工程校验报告</Heading>
                  </Flex>
                  <Badge
                    variant="soft"
                    color={inspectionReport.valid !== false ? 'green' : 'red'}
                  >
                    {inspectionReport.valid !== false ? '校验通过' : '结构异常'}
                  </Badge>
                </Flex>
                <Text size="1" color="gray">
                  草稿名称：{stripEmojis(inspectionReport.draft_name || '—')} · 轨道数：{' '}
                  {String(inspectionReport.tracks_count ?? '—')} 轨 · 时间轴总长：{' '}
                  {String(inspectionReport.total_duration_us ?? '—')} 微秒
                </Text>
              </Card>
            ) : null}
          </Flex>
        </Tabs.Content>
      </Tabs.Root>

      {/* New Video Project Modal */}
      <Dialog.Root open={createOpen} onOpenChange={setCreateOpen}>
        <Dialog.Content maxWidth="480px">
          <Dialog.Title>自定义新建短视频工程</Dialog.Title>
          <Dialog.Description size="2" color="gray" mb="3">
            输入视频主题或粘贴分镜口播文案，自动生成画面卡片、主播配音与时间轴字幕。
          </Dialog.Description>
          <Flex direction="column" gap="3">
            <Flex direction="column" gap="1">
              <Text size="1" color="gray" weight="medium">
                工程标题 / 核心主题
              </Text>
              <TextField.Root
                placeholder="例如：大模型成本下降后的 3 个真实自媒体机会"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
              />
            </Flex>

            <Flex direction="column" gap="1">
              <Text size="1" color="gray" weight="medium">
                画幅比例
              </Text>
              <Select.Root value={newAspect} onValueChange={setNewAspect}>
                <Select.Trigger />
                <Select.Content>
                  <Select.Item value="9:16">9:16 抖音 / 视频号 / 小红书竖屏</Select.Item>
                  <Select.Item value="16:9">16:9 B站横屏长视频</Select.Item>
                  <Select.Item value="1:1">1:1 方形知识视频</Select.Item>
                </Select.Content>
              </Select.Root>
            </Flex>

            <Flex direction="column" gap="1">
              <Text size="1" color="gray" weight="medium">
                分镜口播台词（每行一段，留空自动按主题拆解分镜）
              </Text>
              <TextArea
                rows={5}
                placeholder="第一行：黄金三秒悬念开场...&#10;第二行：核心数据对比...&#10;第三行：落地行动总结..."
                value={newScript}
                onChange={(e) => setNewScript(e.target.value)}
              />
            </Flex>

            <Flex justify="end" gap="2" mt="2">
              <Dialog.Close>
                <Button variant="soft" color="gray" type="button">
                  取消
                </Button>
              </Dialog.Close>
              <Button
                type="button"
                style={{ backgroundColor: '#09090B', color: '#FAFAFA' }}
                disabled={busyKey === 'create-video'}
                onClick={() => void handleCreateProject()}
              >
                {busyKey === 'create-video' ? '创建中...' : '创建并合成'}
              </Button>
            </Flex>
          </Flex>
        </Dialog.Content>
      </Dialog.Root>
    </section>
  );
}

export default VideoStudioPage;
