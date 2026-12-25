import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  Flex,
  Heading,
  Select,
  Table,
  Tabs,
  Text,
  TextField,
} from '@radix-ui/themes';
import {
  AlertCircle,
  ArrowRight,
  BarChart3,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  Film,
  Flame,
  Link2,
  Mic,
  Newspaper,
  PackageCheck,
  Play,
  RefreshCw,
  Scissors,
  Search,
  Workflow,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  api,
  asList,
  copyRichHtml,
  fmtDate,
  fmtDuration,
  normalizeObj,
  watchTask,
} from '@/lib/api';
import { getRuntime, safeUrl, stripEmojis } from '@/lib/runtime';
import { useStudioStore } from '@/store/useStudioStore';
import type { AutopilotPreset, AutopilotRun } from '@/types/models';

/* ---------------- Scoped Responsive Layout Styles ---------------- */

const AUTOPILOT_SCOPED_CSS = `
#view-autopilot .ap-preset-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}

#view-autopilot .ap-pipeline-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 10px;
}

#view-autopilot .ap-master-detail {
  display: grid;
  grid-template-columns: 340px minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}

@media (max-width: 1220px) {
  #view-autopilot .ap-pipeline-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  #view-autopilot .ap-preset-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 1080px) {
  #view-autopilot .ap-master-detail {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 760px) {
  #view-autopilot .ap-pipeline-grid,
  #view-autopilot .ap-preset-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
`;

/* ---------------- Sanitizer & Natural Chinese Preset Metadata ---------------- */

function cleanCreatorCopy(raw: unknown): string {
  const s = stripEmojis(raw);
  if (!s) return '';
  return s
    .replace(/\bSTORM\b/gi, '多源深度')
    .replace(/\bAIHOT\b/gi, 'AI 资讯')
    .replace(/\bDAG\b/gi, '流水线')
    .replace(/自动选题\s*\(trend\)/gi, '今日热榜高分选题')
    .replace(/自动选题\s*\(aihot\)/gi, 'AI 行业早报精选')
    .replace(/自动选题\s*\(url\)/gi, '对标爆款链接重写')
    .replace(/自动选题\s*\(topic\)/gi, '自定义创作选题')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

interface PresetDisplayMeta {
  name: string;
  tag: string;
  description: string;
  Icon: LucideIcon;
}

const PRESET_CN_OVERRIDE: Record<string, PresetDisplayMeta> = {
  hot_trend_full_pack: {
    name: '追今日热榜一键出全套',
    tag: '热榜全套产出',
    description: '自动抓取热榜高分话题，一次产出公众号长文、对比图表、短视频与剪映草稿',
    Icon: Flame,
  },
  daily_aihot_brief_pack: {
    name: 'AI 行业早报一键成稿',
    tag: 'AI 资讯早报',
    description: '自动提取最新高价值 AI 资讯，整理成深度解读文章与视频脚本',
    Icon: Newspaper,
  },
  url_viral_clone_pack: {
    name: '粘贴爆款链接拆解重写',
    tag: '对标重写升级',
    description: '提取对标文章结构脉络，换新视角生成高原创度图文与短视频',
    Icon: Link2,
  },
  dual_host_podcast_pack: {
    name: '一句话生成双人对话播客',
    tag: '阿泽 × 知夏对谈',
    description: '生成「阿泽 × 知夏」双主播对谈音频、字幕视频与公众号精华稿',
    Icon: Mic,
  },
};

const FALLBACK_PRESETS: Array<AutopilotPreset & Record<string, unknown>> = [
  {
    id: 'hot_trend_full_pack',
    name: PRESET_CN_OVERRIDE.hot_trend_full_pack.name,
    description: PRESET_CN_OVERRIDE.hot_trend_full_pack.description,
    defaults: { mode: 'trend', angle: 'contrarian', video_mode: 'single', target_platform: 'douyin' },
  },
  {
    id: 'daily_aihot_brief_pack',
    name: PRESET_CN_OVERRIDE.daily_aihot_brief_pack.name,
    description: PRESET_CN_OVERRIDE.daily_aihot_brief_pack.description,
    defaults: { mode: 'aihot', angle: 'analytical', video_mode: 'single', target_platform: 'bilibili' },
  },
  {
    id: 'url_viral_clone_pack',
    name: PRESET_CN_OVERRIDE.url_viral_clone_pack.name,
    description: PRESET_CN_OVERRIDE.url_viral_clone_pack.description,
    defaults: { mode: 'url', angle: 'practical_roi', video_mode: 'single', target_platform: 'xiaohongshu' },
  },
  {
    id: 'dual_host_podcast_pack',
    name: PRESET_CN_OVERRIDE.dual_host_podcast_pack.name,
    description: PRESET_CN_OVERRIDE.dual_host_podcast_pack.description,
    defaults: { mode: 'topic', angle: 'debate', video_mode: 'podcast', target_platform: 'wechat_channels' },
  },
];

/* ---------------- 5-Step Visual Pipeline Definition ---------------- */

type StepVisualStatus = 'completed' | 'running' | 'failed' | 'pending';

interface PipelineVisualStepSpec {
  step: number;
  key: string;
  title: string;
  defaultSummary: string;
  targetTab: string;
  Icon: LucideIcon;
}

const PIPELINE_VISUAL_STEPS: PipelineVisualStepSpec[] = [
  {
    step: 1,
    key: 'step1_research',
    title: '1. 多源搜集资料',
    defaultSummary: '交叉核验多方信源，提炼核心论据与事实卡片',
    targetTab: 'wechat',
    Icon: Search,
  },
  {
    step: 2,
    key: 'step2_article',
    title: '2. 撰写公众号长文',
    defaultSummary: '自动撰写深度文章并渲染微信内联排版样式',
    targetTab: 'wechat',
    Icon: FileText,
  },
  {
    step: 3,
    key: 'step3_visuals',
    title: '3. 生成数据图与图卡',
    defaultSummary: '生成对比柱状图、金句海报与小红书 3:4 图卡',
    targetTab: 'charts',
    Icon: BarChart3,
  },
  {
    step: 4,
    key: 'step4_video',
    title: '4. 合成配音短视频',
    defaultSummary: '合成神经网络口播配音、呼吸字幕与多轨视频',
    targetTab: 'video',
    Icon: Film,
  },
  {
    step: 5,
    key: 'step5_bundle',
    title: '5. 打包剪映与发布包',
    defaultSummary: '导出剪映可编辑工程与五平台合规发布资源包',
    targetTab: 'exports',
    Icon: PackageCheck,
  },
];

function normalizeRunStatus(raw: unknown): {
  kind: 'completed' | 'running' | 'failed' | 'pending';
  label: string;
  badgeColor: 'green' | 'blue' | 'red' | 'gray';
} {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'completed' || s === 'done' || s === 'success') {
    return { kind: 'completed', label: '已完成', badgeColor: 'green' };
  }
  if (s === 'running' || s === 'in_progress' || s === 'processing' || s === 'pending' || s === 'queued') {
    return { kind: 'running', label: '生成中', badgeColor: 'blue' };
  }
  if (s === 'failed' || s === 'error') {
    return { kind: 'failed', label: '失败', badgeColor: 'red' };
  }
  return { kind: 'pending', label: '待执行', badgeColor: 'gray' };
}

function stepStatusAppearance(status: StepVisualStatus): {
  label: string;
  pillBg: string;
  pillColor: string;
  dotColor: string;
  cardBorder: string;
  cardBg: string;
  iconBg: string;
  iconColor: string;
} {
  if (status === 'completed') {
    return {
      label: '已完成',
      pillBg: '#ECFDF5',
      pillColor: '#065F46',
      dotColor: '#10B981',
      cardBorder: 'rgba(16, 185, 129, 0.28)',
      cardBg: '#FFFFFF',
      iconBg: '#ECFDF5',
      iconColor: '#059669',
    };
  }
  if (status === 'running') {
    return {
      label: '进行中',
      pillBg: '#EFF6FF',
      pillColor: '#1D4ED8',
      dotColor: '#2563EB',
      cardBorder: 'rgba(37, 99, 235, 0.42)',
      cardBg: '#F8FAFF',
      iconBg: '#DBEAFE',
      iconColor: '#1D4ED8',
    };
  }
  if (status === 'failed') {
    return {
      label: '失败',
      pillBg: '#FEF2F2',
      pillColor: '#B91C1C',
      dotColor: '#EF4444',
      cardBorder: 'rgba(239, 68, 68, 0.35)',
      cardBg: '#FFFBFB',
      iconBg: '#FEE2E2',
      iconColor: '#DC2626',
    };
  }
  return {
    label: '待执行',
    pillBg: '#F4F4F5',
    pillColor: '#71717A',
    dotColor: '#A1A1AA',
    cardBorder: 'rgba(15, 23, 42, 0.07)',
    cardBg: '#FFFFFF',
    iconBg: '#F4F4F5',
    iconColor: '#52525B',
  };
}

function runDisplayTitle(run: AutopilotRun | Record<string, unknown> | null | undefined): string {
  if (!run) return '';
  const r = run as Record<string, unknown>;
  const art = normalizeObj<Record<string, unknown>>(r.article);
  return cleanCreatorCopy(art.title || r.input_summary || r.topic || `生成批次 #${r.id || ''}`);
}

interface ResolvedStepState {
  status: StepVisualStatus;
  summary: string;
  durationMs?: number;
}

function resolveFiveVisualSteps(
  run: (AutopilotRun & Record<string, unknown>) | null,
  article: Record<string, unknown>,
  visualCardCount: number,
  videoProject: Record<string, unknown>,
  hasJianying: boolean,
  hasBundle: boolean,
): Record<string, ResolvedStepState> {
  const result: Record<string, ResolvedStepState> = {};
  PIPELINE_VISUAL_STEPS.forEach((st) => {
    result[st.key] = {
      status: 'pending',
      summary: st.defaultSummary,
    };
  });

  if (!run) return result;

  const logs = Array.isArray(run.stages_log)
    ? (run.stages_log as Array<Record<string, unknown>>)
    : Array.isArray(run.stages)
      ? (run.stages as Array<Record<string, unknown>>)
      : [];

  const findBackendLog = (stageNum: number, keySubstr: string) =>
    logs.find(
      (e) =>
        Number(e.stage) === stageNum ||
        String(e.key || '')
          .toLowerCase()
          .includes(keySubstr),
    );

  const s1Log = findBackendLog(1, 'stage1');
  const s2Log = findBackendLog(2, 'stage2');
  const s3Log = findBackendLog(3, 'stage3');
  const s4Log = findBackendLog(4, 'stage4');
  const s5Log = findBackendLog(5, 'stage5');

  const mapBackendEntryStatus = (entry?: Record<string, unknown>): StepVisualStatus | null => {
    if (!entry) return null;
    const raw = String(entry.status || 'completed').toLowerCase();
    if (raw === 'failed' || raw === 'error') return 'failed';
    if (raw === 'running') return 'running';
    return 'completed';
  };

  if (s1Log) {
    result.step1_research = {
      status: mapBackendEntryStatus(s1Log) || 'completed',
      durationMs: Number(s1Log.duration_ms || 0) || undefined,
      summary: cleanCreatorCopy(s1Log.summary || s1Log.detail) || result.step1_research.summary,
    };
  }

  if (s2Log) {
    const st = mapBackendEntryStatus(s2Log) || 'completed';
    const dur = Number(s2Log.duration_ms || 0) || undefined;
    const artTitle = cleanCreatorCopy(article.title || '');
    const wordCount = Number(article.word_count || 0);
    result.step2_article = {
      status: st,
      durationMs: dur,
      summary: artTitle
        ? `已成稿《${artTitle.slice(0, 16)}${artTitle.length > 16 ? '...' : ''}》${wordCount > 0 ? `（${wordCount} 字）` : ''}`
        : cleanCreatorCopy(s2Log.summary) || '公众号排版正文已生成',
    };
    result.step3_visuals = {
      status: st,
      durationMs: dur,
      summary:
        visualCardCount > 0
          ? `已生成 ${visualCardCount} 张数据对比图与小红书 3:4 图卡`
          : '数据对比图表与小红书 3:4 图卡已就绪',
    };
  }

  if (s3Log) {
    const aspect = String(videoProject.aspect_ratio || '9:16');
    const durSec = Number(videoProject.duration_sec || 0);
    result.step4_video = {
      status: mapBackendEntryStatus(s3Log) || 'completed',
      durationMs: Number(s3Log.duration_ms || 0) || undefined,
      summary:
        durSec > 0
          ? `已合成 ${aspect} 配音成片（时长 ${fmtDuration(durSec)}）`
          : cleanCreatorCopy(s3Log.summary || s3Log.detail) || '配音字幕短视频已合成',
    };
  }

  if (s4Log || s5Log) {
    const st5 = mapBackendEntryStatus(s5Log);
    const st4 = mapBackendEntryStatus(s4Log);
    const combinedStatus: StepVisualStatus =
      st5 === 'failed' || st4 === 'failed'
        ? 'failed'
        : st5 === 'completed'
          ? 'completed'
          : st4 === 'completed' && !st5
            ? 'running'
            : st5 || st4 || 'completed';
    const totalDur =
      (Number(s4Log?.duration_ms || 0) + Number(s5Log?.duration_ms || 0)) || undefined;
    result.step5_bundle = {
      status: combinedStatus,
      durationMs: totalDur,
      summary:
        hasJianying && hasBundle
          ? '剪映专业版多轨草稿与五平台发布包已打包'
          : cleanCreatorCopy(s5Log?.summary || s4Log?.summary) || result.step5_bundle.summary,
    };
  }

  // Reconcile overall run status & progress
  const norm = normalizeRunStatus(run.status);
  const progress = Number(run.progress ?? 0);
  const curStage = String(run.current_stage || '').toLowerCase();

  if (norm.kind === 'completed') {
    PIPELINE_VISUAL_STEPS.forEach((st) => {
      result[st.key].status = 'completed';
    });
    if (article.title && result.step2_article.summary === PIPELINE_VISUAL_STEPS[1].defaultSummary) {
      const t = cleanCreatorCopy(article.title);
      result.step2_article.summary = `已成稿《${t.slice(0, 18)}${t.length > 18 ? '...' : ''}》`;
    }
    if (visualCardCount > 0) {
      result.step3_visuals.summary = `已生成 ${visualCardCount} 张数据对比图与小红书 3:4 图卡`;
    }
    if (hasJianying || hasBundle) {
      result.step5_bundle.summary = '剪映专业版多轨草稿与五平台发布包已就绪';
    }
  } else if (norm.kind === 'running') {
    let activeStepIdx = 0;
    if (curStage.includes('stage5') || curStage.includes('stage4') || progress >= 68) {
      activeStepIdx = 4;
    } else if (curStage.includes('stage3') || progress >= 38) {
      activeStepIdx = 3;
    } else if (curStage.includes('stage2') && progress >= 28) {
      activeStepIdx = 2;
    } else if (curStage.includes('stage2') || progress >= 16) {
      activeStepIdx = 1;
    } else {
      activeStepIdx = 0;
    }

    for (let i = 0; i < activeStepIdx; i += 1) {
      const k = PIPELINE_VISUAL_STEPS[i].key;
      if (result[k].status === 'pending') {
        result[k].status = 'completed';
      }
    }
    result[PIPELINE_VISUAL_STEPS[activeStepIdx].key].status = 'running';
  } else if (norm.kind === 'failed') {
    const firstPending =
      PIPELINE_VISUAL_STEPS.find((st) => result[st.key].status !== 'completed') ||
      PIPELINE_VISUAL_STEPS[PIPELINE_VISUAL_STEPS.length - 1];
    result[firstPending.key].status = 'failed';
  }

  return result;
}

export function AutopilotPage() {
  const activeTopic = useStudioStore((s) => s.activeTopic);
  const viewPayload = useStudioStore((s) => s.viewPayload);
  const syncVersion = useStudioStore((s) => s.syncVersion);
  const setActiveTopic = useStudioStore((s) => s.setActiveTopic);
  const navigateTo = useStudioStore((s) => s.navigateTo);
  const refreshOverview = useStudioStore((s) => s.refreshOverview);

  const [presets, setPresets] = useState<Array<AutopilotPreset & Record<string, unknown>>>(
    FALLBACK_PRESETS,
  );
  const [presetId, setPresetId] = useState<string>('hot_trend_full_pack');
  const [queryOrUrl, setQueryOrUrl] = useState<string>(
    typeof viewPayload?.topic === 'string' && viewPayload.topic
      ? stripEmojis(viewPayload.topic)
      : activeTopic || '',
  );
  const [angle, setAngle] = useState<string>('contrarian');
  const [videoMode, setVideoMode] = useState<string>('single');
  const [targetPlatform, setTargetPlatform] = useState<string>('douyin');

  const [runs, setRuns] = useState<Array<AutopilotRun & Record<string, unknown>>>([]);
  const [activeRun, setActiveRun] = useState<(AutopilotRun & Record<string, unknown>) | null>(
    null,
  );
  const [deliverableTab, setDeliverableTab] = useState<string>('wechat');
  const [busy, setBusy] = useState<boolean>(false);
  const [importingNle, setImportingNle] = useState<boolean>(false);

  const hydrateRunDetail = useCallback(async (runId: string | number) => {
    try {
      const res = await api.autopilot.getRun(runId);
      const hydrated = (res?.run || res) as (AutopilotRun & Record<string, unknown>) | null;
      if (hydrated && hydrated.id !== undefined) {
        setActiveRun(hydrated);
      }
    } catch {
      // keep summary run
    }
  }, []);

  const loadData = useCallback(
    async (preferredRunId?: string | number) => {
      const [pRes, rRes] = await Promise.all([
        api.autopilot.presets().catch(() => []),
        api.autopilot.runs(25).catch(() => []),
      ]);
      const pList = asList<AutopilotPreset & Record<string, unknown>>(pRes);
      const rList = asList<AutopilotRun & Record<string, unknown>>(rRes);

      if (pList.length > 0) {
        setPresets(pList);
        if (!pList.some((p) => String(p.id || p.key) === presetId)) {
          setPresetId(String(pList[0].id || pList[0].key));
        }
      }
      setRuns(rList);

      const targetId = preferredRunId ?? viewPayload?.run_id ?? rList[0]?.id;
      if (targetId !== undefined && targetId !== null) {
        const summary = rList.find((r) => String(r.id) === String(targetId));
        if (summary) setActiveRun((prev) => (prev?.id === summary.id ? prev : summary));
        await hydrateRunDetail(targetId);
      }
    },
    [hydrateRunDetail, presetId, viewPayload?.run_id],
  );

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (syncVersion > 0) void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncVersion]);

  useEffect(() => {
    if (activeTopic && !queryOrUrl) {
      setQueryOrUrl(stripEmojis(activeTopic));
    }
  }, [activeTopic, queryOrUrl]);

  const handleSelectPreset = (p: AutopilotPreset & Record<string, unknown>) => {
    const id = String(p.id || p.key || 'hot_trend_full_pack');
    setPresetId(id);
    const defs = normalizeObj<Record<string, unknown>>(p.defaults);
    if (typeof defs.angle === 'string') setAngle(defs.angle);
    if (typeof defs.video_mode === 'string') setVideoMode(defs.video_mode);
    if (typeof defs.target_platform === 'string') setTargetPlatform(defs.target_platform);
  };

  const handleLaunchPipeline = async () => {
    const cleanInput = stripEmojis(queryOrUrl);
    if (
      !cleanInput &&
      presetId !== 'hot_trend_full_pack' &&
      presetId !== 'daily_aihot_brief_pack'
    ) {
      toast.error('请输入选题关键词或粘贴对标文章链接');
      return;
    }

    setBusy(true);
    try {
      if (cleanInput) {
        setActiveTopic(cleanInput, { source: 'custom', title: cleanInput });
      }
      const isUrl = /^https?:\/\//i.test(cleanInput);
      const res = await api.autopilot.start({
        preset_id: presetId,
        preset: presetId,
        mode: isUrl ? 'url' : 'topic',
        query_or_url: cleanInput,
        topic: cleanInput,
        angle,
        video_mode: videoMode,
        target_platform: targetPlatform,
        export_jianying: true,
        create_calendar: true,
      });

      const launchedRun = (res?.run || res) as
        | (AutopilotRun & Record<string, unknown>)
        | undefined;
      const runId = launchedRun?.id ?? launchedRun?.run_id ?? res?.run_id;
      const taskId = res?.task_id ?? launchedRun?.task_id;

      if (launchedRun) {
        setActiveRun(launchedRun);
      }
      toast.success('批量生成流水线已启动，正在依次产出图文与视频');
      await loadData(runId);

      if (taskId) {
        watchTask(taskId, {
          onProgress: () => {
            if (runId) void hydrateRunDetail(runId);
          },
          onDone: () => {
            setBusy(false);
            toast.success('批量生成全部完成，公众号文章、短视频与剪映草稿已就绪');
            void loadData(runId);
            void refreshOverview();
          },
          onError: (err) => {
            setBusy(false);
            toast.error(`批量生成遇到问题：${err.message}`);
            if (runId) void hydrateRunDetail(runId);
          },
        });
      } else {
        setBusy(false);
      }
    } catch (err) {
      setBusy(false);
      toast.error(`启动批量生成失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleOpenInOmniCut = async (videoProjectId: string | number) => {
    setImportingNle(true);
    try {
      const res = await api.nle.importSource({
        source_type: 'video_project',
        source_id: videoProjectId,
        video_project_id: Number(videoProjectId) || undefined,
      });
      const proj = res?.project || res;
      const nleId = proj?.id ?? proj?.project_id;
      toast.success('已载入多轨视频剪辑工作台');
      navigateTo('omnicut', nleId ? { project_id: nleId } : null);
    } catch (err) {
      toast.error(`载入视频剪辑失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setImportingNle(false);
    }
  };

  const article = useMemo(
    () => normalizeObj<Record<string, unknown>>(activeRun?.article),
    [activeRun],
  );
  const videoProject = useMemo(
    () => normalizeObj<Record<string, unknown>>(activeRun?.video_project),
    [activeRun],
  );

  const wechatHtml = String(article.wechat_html || article.html_content || '');
  const articleMd = String(article.markdown_content || article.markdown || '');

  const visualCards = useMemo(() => {
    const cards = Array.isArray(article.cards)
      ? article.cards
      : Array.isArray(article.social_cards)
        ? article.social_cards
        : [];
    const runCharts = Array.isArray(activeRun?.charts) ? activeRun.charts : [];
    const merged = [...runCharts, ...cards];
    const seen = new Set<string>();
    const out: Array<{ url: string; title: string }> = [];
    merged.forEach((item, idx) => {
      if (typeof item === 'string' && item) {
        if (!seen.has(item)) {
          seen.add(item);
          out.push({ url: item, title: `配图卡片 #${idx + 1}` });
        }
      } else if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>;
        const u = String(obj.url || obj.image_url || obj.media_url || '');
        if (u && !seen.has(u)) {
          seen.add(u);
          out.push({
            url: u,
            title: cleanCreatorCopy(
              obj.title || obj.heading || obj.chart_type || `数据图与小红书图卡 #${idx + 1}`,
            ),
          });
        }
      }
    });
    return out;
  }, [activeRun?.charts, article]);

  const videoUrl = String(
    videoProject.video_url ||
      videoProject.output_video_url ||
      activeRun?.podcast_video_url ||
      '',
  );
  const podcastAudioUrl = String(
    activeRun?.podcast_audio_url ||
      (String(activeRun?.podcast_url || '').endsWith('.mp3') ? activeRun?.podcast_url : '') ||
      videoProject.voiceover_url ||
      '',
  );
  const jianyingZipUrl = String(activeRun?.jianying_zip_url || '');
  const bundleZipUrl = String(activeRun?.bundle_zip_url || activeRun?.bundle_url || '');

  const stepStates = useMemo(
    () =>
      resolveFiveVisualSteps(
        activeRun,
        article,
        visualCards.length,
        videoProject,
        Boolean(jianyingZipUrl),
        Boolean(bundleZipUrl),
      ),
    [activeRun, article, bundleZipUrl, jianyingZipUrl, videoProject, visualCards.length],
  );

  const activeRunStatus = useMemo(
    () => (activeRun ? normalizeRunStatus(activeRun.status) : null),
    [activeRun],
  );

  const completedStepsCount = useMemo(
    () =>
      PIPELINE_VISUAL_STEPS.filter((st) => stepStates[st.key]?.status === 'completed').length,
    [stepStates],
  );

  const overallProgressPct = useMemo(() => {
    if (!activeRun) return 0;
    if (activeRunStatus?.kind === 'completed') return 100;
    const rawPct = Number(activeRun.progress ?? 0);
    if (rawPct > 0) return Math.min(100, Math.max(5, rawPct));
    return Math.round((completedStepsCount / 5) * 100);
  }, [activeRun, activeRunStatus?.kind, completedStepsCount]);

  return (
    <section id="view-autopilot" className="studio-page" aria-label="批量生成流水线">
      <style>{AUTOPILOT_SCOPED_CSS}</style>

      {/* Studio Header */}
      <div className="studio-header">
        <div className="studio-header-main">
          <h1 className="studio-title">
            <Workflow size={18} strokeWidth={1.85} />
            <span>批量生成流水线</span>
          </h1>
          <p className="studio-subtitle">
            选定热点或输入选题，自动串联深度查资料、公众号排版、配图海报、短视频合成与发布包打包
          </p>
        </div>

        <Flex gap="2" align="center" wrap="wrap">
          <Button
            variant="surface"
            color="gray"
            size="2"
            type="button"
            onClick={() => {
              void loadData(activeRun?.id).then(() => toast.success('历史生成记录已刷新'));
            }}
            style={{ cursor: 'pointer' }}
          >
            <RefreshCw size={14} />
            刷新记录
          </Button>
          <Button
            size="2"
            type="button"
            disabled={busy}
            onClick={() => void handleLaunchPipeline()}
            style={{
              backgroundColor: '#09090B',
              color: '#FFFFFF',
              cursor: busy ? 'wait' : 'pointer',
            }}
          >
            <Play size={14} fill="currentColor" />
            {busy ? '正在批量生成...' : '开始批量生成'}
          </Button>
        </Flex>
      </div>

      {/* 4 Crisp Creator Preset Cards */}
      <div className="ap-preset-grid">
        {presets.slice(0, 4).map((p) => {
          const id = String(p.id || p.key);
          const selected = presetId === id;
          const override = PRESET_CN_OVERRIDE[id];
          const PresetIcon = override?.Icon || Flame;
          const displayName = override?.name || cleanCreatorCopy(p.name);
          const displayDesc =
            override?.description || cleanCreatorCopy(p.description || p.tagline || '');
          const displayTag = override?.tag || '一键成套';

          return (
            <button
              key={id}
              type="button"
              onClick={() => handleSelectPreset(p)}
              style={{
                appearance: 'none',
                textAlign: 'left',
                padding: '14px 15px',
                borderRadius: 13,
                background: '#FFFFFF',
                border: selected
                  ? '1.5px solid #09090B'
                  : '1px solid rgba(15, 23, 42, 0.07)',
                boxShadow: selected
                  ? '0 4px 14px -4px rgba(15, 23, 42, 0.08)'
                  : '0 1px 2px rgba(15, 23, 42, 0.02)',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: 9,
                minWidth: 0,
                transition: 'border-color 130ms ease, box-shadow 130ms ease',
              }}
            >
              <Flex justify="between" align="center" gap="2">
                <Flex align="center" gap="2" style={{ minWidth: 0 }}>
                  <span
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: 8,
                      background: selected ? '#09090B' : '#F4F4F5',
                      color: selected ? '#FFFFFF' : '#09090B',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <PresetIcon size={15} strokeWidth={1.9} />
                  </span>
                  <span
                    style={{
                      fontSize: 13.5,
                      fontWeight: 650,
                      color: '#09090B',
                      letterSpacing: '-0.01em',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {displayName}
                  </span>
                </Flex>

                {selected ? (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 3,
                      padding: '2px 8px',
                      borderRadius: 999,
                      background: '#ECFDF5',
                      color: '#065F46',
                      fontSize: 11,
                      fontWeight: 600,
                      flexShrink: 0,
                    }}
                  >
                    <Check size={11} strokeWidth={2.5} />
                    当前模板
                  </span>
                ) : (
                  <span
                    style={{
                      padding: '2px 7px',
                      borderRadius: 999,
                      background: '#F4F4F5',
                      color: '#71717A',
                      fontSize: 11,
                      fontWeight: 500,
                      flexShrink: 0,
                    }}
                  >
                    {displayTag}
                  </span>
                )}
              </Flex>

              <Text size="1" style={{ color: '#52525B', lineHeight: 1.55 }}>
                {displayDesc}
              </Text>
            </button>
          );
        })}
      </div>

      {/* Clean Inline Input Row */}
      <Card size="2">
        <Flex gap="3" align="end" wrap="wrap">
          <Flex direction="column" gap="1" style={{ flex: 1, minWidth: 260 }}>
            <Text size="1" weight="medium" style={{ color: '#52525B' }}>
              选题或对标文章链接
            </Text>
            <TextField.Root
              placeholder="输入想写的选题关键词，或粘贴 https:// 对标文章链接（热榜与早报模板可留空自动选题）"
              value={queryOrUrl}
              onChange={(e) => setQueryOrUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !busy) {
                  void handleLaunchPipeline();
                }
              }}
            />
          </Flex>

          <Flex direction="column" gap="1">
            <Text size="1" weight="medium" style={{ color: '#52525B' }}>
              切入角度
            </Text>
            <Select.Root value={angle} onValueChange={setAngle}>
              <Select.Trigger />
              <Select.Content>
                <Select.Item value="contrarian">反常识深度拆解</Select.Item>
                <Select.Item value="practical_roi">实操干货与算账清单</Select.Item>
                <Select.Item value="analytical">行业全景深度解读</Select.Item>
                <Select.Item value="debate">正反观点碰撞对谈</Select.Item>
              </Select.Content>
            </Select.Root>
          </Flex>

          <Flex direction="column" gap="1">
            <Text size="1" weight="medium" style={{ color: '#52525B' }}>
              视频形式
            </Text>
            <Select.Root value={videoMode} onValueChange={setVideoMode}>
              <Select.Trigger />
              <Select.Content>
                <Select.Item value="single">单人口播短视频</Select.Item>
                <Select.Item value="podcast">阿泽 × 知夏双人播客</Select.Item>
              </Select.Content>
            </Select.Root>
          </Flex>

          <Flex direction="column" gap="1">
            <Text size="1" weight="medium" style={{ color: '#52525B' }}>
              主攻平台
            </Text>
            <Select.Root value={targetPlatform} onValueChange={setTargetPlatform}>
              <Select.Trigger />
              <Select.Content>
                <Select.Item value="douyin">抖音（9:16 竖屏）</Select.Item>
                <Select.Item value="bilibili">B站（16:9 横屏）</Select.Item>
                <Select.Item value="xiaohongshu">小红书（3:4 图文/竖屏）</Select.Item>
                <Select.Item value="wechat_channels">微信视频号（3:4 竖屏）</Select.Item>
              </Select.Content>
            </Select.Root>
          </Flex>
        </Flex>
      </Card>

      {/* Sleek Horizontal 5-Step Visual Pipeline Progress Bar */}
      <Card size="2">
        <Flex direction="column" gap="3">
          <Flex justify="between" align="center" wrap="wrap" gap="2">
            <Flex align="center" gap="2" wrap="wrap">
              <Heading size="3">流水线执行进度</Heading>
              {activeRun && activeRunStatus ? (
                <Badge color={activeRunStatus.badgeColor} variant="soft" size="2">
                  批次 #{activeRun.id} · {activeRunStatus.label} · {overallProgressPct}%
                </Badge>
              ) : (
                <Badge color="gray" variant="soft" size="2">
                  待启动 · 一次生成 5 类配套资产
                </Badge>
              )}
            </Flex>

            {activeRun ? (
              <Text size="1" style={{ color: '#52525B' }}>
                当前查看选题：<strong style={{ color: '#09090B' }}>{runDisplayTitle(activeRun)}</strong>
              </Text>
            ) : (
              <Text size="1" style={{ color: '#71717A' }}>
                点击步骤卡片可快速切换下方对应交付成果预览
              </Text>
            )}
          </Flex>

          {/* Overall Smooth Progress Track */}
          <div
            style={{
              width: '100%',
              height: 5,
              borderRadius: 999,
              background: '#F4F4F5',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                width: `${overallProgressPct}%`,
                height: '100%',
                borderRadius: 999,
                background:
                  activeRunStatus?.kind === 'failed'
                    ? '#EF4444'
                    : activeRunStatus?.kind === 'running'
                      ? '#2563EB'
                      : '#10B981',
                transition: 'width 260ms ease',
              }}
            />
          </div>

          {/* 5 Connected Visual Step Cards */}
          <div className="ap-pipeline-grid">
            {PIPELINE_VISUAL_STEPS.map((spec, idx) => {
              const st = stepStates[spec.key] || {
                status: 'pending' as StepVisualStatus,
                summary: spec.defaultSummary,
              };
              const ui = stepStatusAppearance(st.status);
              const StepIcon = spec.Icon;
              const isTabSelected = deliverableTab === spec.targetTab && idx >= 1;

              return (
                <button
                  key={spec.key}
                  type="button"
                  onClick={() => setDeliverableTab(spec.targetTab)}
                  style={{
                    appearance: 'none',
                    textAlign: 'left',
                    padding: '13px 14px',
                    borderRadius: 12,
                    background: ui.cardBg,
                    border: `1px solid ${isTabSelected ? '#09090B' : ui.cardBorder}`,
                    boxShadow:
                      st.status === 'running'
                        ? '0 4px 14px -4px rgba(37, 99, 235, 0.14)'
                        : '0 1px 2px rgba(15, 23, 42, 0.02)',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: 10,
                    minWidth: 0,
                    position: 'relative',
                    transition: 'border-color 140ms ease, box-shadow 140ms ease',
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {/* Top Row: Icon Tile + Status Pill */}
                    <Flex justify="between" align="center" gap="2">
                      <span
                        style={{
                          width: 30,
                          height: 30,
                          borderRadius: 8,
                          background: ui.iconBg,
                          color: ui.iconColor,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        <StepIcon size={15} strokeWidth={1.9} />
                      </span>

                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          padding: '2.5px 8px',
                          borderRadius: 999,
                          background: ui.pillBg,
                          color: ui.pillColor,
                          fontSize: 11,
                          fontWeight: 600,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {st.status === 'completed' ? (
                          <CheckCircle2 size={11} strokeWidth={2.2} />
                        ) : st.status === 'failed' ? (
                          <AlertCircle size={11} strokeWidth={2.2} />
                        ) : (
                          <span
                            style={{
                              width: 6,
                              height: 6,
                              borderRadius: '50%',
                              backgroundColor: ui.dotColor,
                            }}
                          />
                        )}
                        <span>{ui.label}</span>
                      </span>
                    </Flex>

                    {/* Step Title */}
                    <div
                      style={{
                        fontSize: 13.5,
                        fontWeight: 650,
                        color: '#09090B',
                        letterSpacing: '-0.01em',
                      }}
                    >
                      {spec.title}
                    </div>

                    {/* Concise Deliverable Summary */}
                    <div
                      style={{
                        fontSize: 12,
                        lineHeight: 1.5,
                        color: '#52525B',
                      }}
                    >
                      {st.summary}
                    </div>
                  </div>

                  {/* Subtle Footer Meta: Duration & Next Step Arrow */}
                  <Flex
                    justify="between"
                    align="center"
                    style={{
                      paddingTop: 7,
                      borderTop: '1px solid rgba(15, 23, 42, 0.05)',
                      fontSize: 11,
                      color: '#71717A',
                    }}
                  >
                    <span className="studio-mono">
                      {st.durationMs
                        ? `耗时 ${(st.durationMs / 1000).toFixed(1)}s`
                        : `第 ${spec.step}/5 步`}
                    </span>
                    {idx < PIPELINE_VISUAL_STEPS.length - 1 ? (
                      <ArrowRight size={12} color="#A1A1AA" />
                    ) : (
                      <span style={{ color: st.status === 'completed' ? '#059669' : '#71717A', fontWeight: 550 }}>
                        {st.status === 'completed' ? '全部交付' : '最终打包'}
                      </span>
                    )}
                  </Flex>
                </button>
              );
            })}
          </div>
        </Flex>
      </Card>

      {/* Bottom 2-Column Master-Detail: Batch History + Deliverable Preview Tabs */}
      <div className="ap-master-detail">
        {/* Left: Historical Batch Runs */}
        <Card size="2">
          <Flex direction="column" gap="2">
            <Flex justify="between" align="center">
              <Heading size="3">历史生成批次（{runs.length}）</Heading>
              <Text size="1" style={{ color: '#71717A' }}>
                点击切换成果预览
              </Text>
            </Flex>

            <Table.Root variant="surface" size="1">
              <Table.Header>
                <Table.Row>
                  <Table.ColumnHeaderCell>批次</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>选题摘要</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>状态</Table.ColumnHeaderCell>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {runs.length === 0 ? (
                  <Table.Row>
                    <Table.Cell colSpan={3}>
                      <Text size="1" color="gray">
                        暂无历史生成批次，点击右上角「开始批量生成」即可体验。
                      </Text>
                    </Table.Cell>
                  </Table.Row>
                ) : (
                  runs.slice(0, 14).map((r) => {
                    const isCurrent = String(activeRun?.id) === String(r.id);
                    const stMeta = normalizeRunStatus(r.status);
                    return (
                      <Table.Row
                        key={String(r.id)}
                        onClick={() => {
                          setActiveRun(r);
                          void hydrateRunDetail(r.id);
                        }}
                        style={{
                          cursor: 'pointer',
                          background: isCurrent ? '#F4F4F5' : undefined,
                        }}
                      >
                        <Table.Cell className="studio-mono" style={{ fontWeight: isCurrent ? 600 : 400 }}>
                          #{r.id}
                        </Table.Cell>
                        <Table.Cell>
                          <div
                            style={{
                              maxWidth: 165,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              fontWeight: isCurrent ? 600 : 450,
                              color: '#09090B',
                            }}
                          >
                            {runDisplayTitle(r)}
                          </div>
                          <div className="studio-mono" style={{ fontSize: 10.5, color: '#71717A' }}>
                            {fmtDate(r.created_at)}
                          </div>
                        </Table.Cell>
                        <Table.Cell>
                          <Badge size="1" color={stMeta.badgeColor} variant="soft">
                            {stMeta.label}
                          </Badge>
                        </Table.Cell>
                      </Table.Row>
                    );
                  })
                )}
              </Table.Body>
            </Table.Root>
          </Flex>
        </Card>

        {/* Right: Deliverable Preview Tabs */}
        <Card size="2">
          <Tabs.Root value={deliverableTab} onValueChange={setDeliverableTab}>
            <Tabs.List size="2">
              <Tabs.Trigger value="wechat">
                <FileText size={13} style={{ marginRight: 5 }} />
                公众号文章预览
              </Tabs.Trigger>
              <Tabs.Trigger value="charts">
                <BarChart3 size={13} style={{ marginRight: 5 }} />
                数据图与小红书图卡（{visualCards.length}）
              </Tabs.Trigger>
              <Tabs.Trigger value="video">
                <Film size={13} style={{ marginRight: 5 }} />
                短视频与播客预览
              </Tabs.Trigger>
              <Tabs.Trigger value="exports">
                <PackageCheck size={13} style={{ marginRight: 5 }} />
                剪映草稿与五端发布包
              </Tabs.Trigger>
            </Tabs.List>

            {/* Tab 1: WeChat 375px Article Preview */}
            <Tabs.Content value="wechat" style={{ paddingTop: 16 }}>
              <div className="studio-split-preview">
                <Flex direction="column" gap="3">
                  <Flex justify="between" align="center" wrap="wrap" gap="2">
                    <Heading size="3">
                      {cleanCreatorCopy(
                        article.title || runDisplayTitle(activeRun) || '公众号排版成稿预览',
                      )}
                    </Heading>
                    <Button
                      size="1"
                      variant="surface"
                      color="gray"
                      type="button"
                      disabled={!wechatHtml}
                      onClick={() => {
                        void copyRichHtml(wechatHtml, articleMd).then(() =>
                          toast.success('已复制公众号排版富文本，可直接粘贴至微信公众平台后台'),
                        );
                      }}
                      style={{ cursor: wechatHtml ? 'pointer' : 'not-allowed' }}
                    >
                      <Copy size={12} />
                      复制公众号富文本
                    </Button>
                  </Flex>

                  {Boolean(article.cover_url) ? (
                    <img
                      src={safeUrl(article.cover_url)}
                      alt="公众号文章封面"
                      style={{
                        width: '100%',
                        maxWidth: 420,
                        borderRadius: 10,
                        border: '1px solid rgba(15, 23, 42, 0.07)',
                      }}
                    />
                  ) : null}

                  <Text size="2" style={{ color: '#52525B', lineHeight: 1.68 }}>
                    {articleMd
                      ? `${cleanCreatorCopy(articleMd).slice(0, 360)}...`
                      : '选择左侧已完成批次或点击右上角「开始批量生成」，即可在右侧实时预览 375px 手机端微信公众号排版效果。'}
                  </Text>
                </Flex>

                <div className="wechat-device-frame">
                  <div className="wechat-device-statusbar">
                    <span>微信公众号手机端预览</span>
                    <span className="studio-mono">375px</span>
                  </div>
                  <div
                    className="wechat-device-preview"
                    dangerouslySetInnerHTML={{
                      __html:
                        wechatHtml ||
                        '<p style="color:#71717a;font-size:13px;">生成完成后，此处将展示可直接一键复制到公众号后台的完整内联排版正文与配图。</p>',
                    }}
                  />
                </div>
              </div>
            </Tabs.Content>

            {/* Tab 2: Data Charts & Xiaohongshu 3:4 Cards */}
            <Tabs.Content value="charts" style={{ paddingTop: 16 }}>
              {visualCards.length === 0 ? (
                <Text size="2" color="gray">
                  当前批次尚未生成数据对比图表或小红书 3:4 配图卡片。
                </Text>
              ) : (
                <div className="studio-grid-3">
                  {visualCards.map((card, idx) => (
                    <div
                      key={`${card.url}-${idx}`}
                      style={{
                        padding: 10,
                        borderRadius: 11,
                        background: '#FAFAFA',
                        border: '1px solid rgba(15, 23, 42, 0.07)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                      }}
                    >
                      <Flex justify="between" align="center" gap="2">
                        <Text
                          size="1"
                          weight="medium"
                          style={{
                            color: '#09090B',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {card.title}
                        </Text>
                        <a
                          href={safeUrl(card.url)}
                          download={`autopilot_card_${idx + 1}.png`}
                          style={{
                            fontSize: 11.5,
                            fontWeight: 550,
                            color: '#27272A',
                            textDecoration: 'none',
                            flexShrink: 0,
                          }}
                        >
                          下载原图
                        </a>
                      </Flex>
                      <img
                        src={safeUrl(card.url)}
                        alt={card.title}
                        style={{
                          width: '100%',
                          height: 'auto',
                          borderRadius: 8,
                          border: '1px solid rgba(15, 23, 42, 0.06)',
                        }}
                      />
                    </div>
                  ))}
                </div>
              )}
            </Tabs.Content>

            {/* Tab 3: Short Video & Dual-Host Podcast Preview */}
            <Tabs.Content value="video" style={{ paddingTop: 16 }}>
              <Flex direction="column" gap="3">
                <Flex justify="between" align="center" wrap="wrap" gap="2">
                  <Flex align="center" gap="2" wrap="wrap">
                    <Heading size="3">
                      {cleanCreatorCopy(videoProject.title || '配音短视频 / 双人播客成片预览')}
                    </Heading>
                    {Boolean(videoProject.duration_sec) ? (
                      <Badge color="gray" variant="surface" className="studio-mono">
                        {String(videoProject.aspect_ratio || '9:16')} ·{' '}
                        {fmtDuration(videoProject.duration_sec)}
                      </Badge>
                    ) : null}
                  </Flex>

                  {activeRun?.video_project_id ? (
                    <Button
                      size="1"
                      variant="surface"
                      color="gray"
                      type="button"
                      disabled={importingNle}
                      onClick={() =>
                        void handleOpenInOmniCut(activeRun.video_project_id as string | number)
                      }
                      style={{ cursor: importingNle ? 'wait' : 'pointer' }}
                    >
                      <Scissors size={12} />
                      {importingNle ? '载入中...' : '送入视频剪辑多轨精修'}
                    </Button>
                  ) : null}
                </Flex>

                {videoUrl ? (
                  <video
                    src={safeUrl(videoUrl)}
                    poster={
                      videoProject.cover_url ? safeUrl(videoProject.cover_url) : undefined
                    }
                    controls
                    preload="metadata"
                    style={{
                      width: '100%',
                      maxHeight: 380,
                      borderRadius: 10,
                      background: '#09090B',
                    }}
                  />
                ) : (
                  <Text size="2" color="gray">
                    当前批次尚未产出 MP4 短视频文件。
                  </Text>
                )}

                {podcastAudioUrl ? (
                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium" style={{ color: '#52525B' }}>
                      独立口播音频 / 「阿泽 × 知夏」双人播客音频轨
                    </Text>
                    <audio
                      src={safeUrl(podcastAudioUrl)}
                      controls
                      preload="metadata"
                      style={{ width: '100%' }}
                    />
                  </Flex>
                ) : null}
              </Flex>
            </Tabs.Content>

            {/* Tab 4: JianYing Pro Draft & 5-Platform Bundle Downloads */}
            <Tabs.Content value="exports" style={{ paddingTop: 16 }}>
              <Flex direction="column" gap="3">
                <div className="studio-grid-2">
                  <div
                    style={{
                      padding: 15,
                      borderRadius: 12,
                      background: '#FAFAFA',
                      border: '1px solid rgba(15, 23, 42, 0.07)',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: 12,
                    }}
                  >
                    <Flex direction="column" gap="1">
                      <Text size="2" weight="bold" style={{ color: '#09090B' }}>
                        剪映专业版可编辑多轨草稿 (.zip)
                      </Text>
                      <Text size="1" style={{ color: '#52525B', lineHeight: 1.55 }}>
                        包含画面轨、口播配音轨、字幕轨与背景音乐轨时间轴对齐工程，导入剪映桌面版即可随时替换镜头与微调字幕。
                      </Text>
                    </Flex>
                    <Flex gap="2" wrap="wrap">
                      {jianyingZipUrl ? (
                        <>
                          <Button
                            size="2"
                            variant="surface"
                            color="gray"
                            type="button"
                            onClick={() =>
                              void getRuntime()
                                .installJianyingDraft({
                                  zipUrl: jianyingZipUrl,
                                  zipPath: String(activeRun?.jianying_zip_path || ''),
                                  projectTitle: runDisplayTitle(activeRun) || 'OmniMedia_Draft',
                                })
                                .then(() => toast.success('已触发剪映草稿自动导入 / 下载'))
                            }
                            style={{ cursor: 'pointer' }}
                          >
                            <Download size={13} />
                            导入 / 下载剪映草稿
                          </Button>
                          <Button asChild size="2" variant="ghost" color="gray">
                            <a href={safeUrl(jianyingZipUrl)} download="jianying_draft.zip">
                              下载压缩包 (.zip)
                            </a>
                          </Button>
                        </>
                      ) : (
                        <Badge color="gray" variant="soft">
                          等待第 5 步打包产出
                        </Badge>
                      )}
                    </Flex>
                  </div>

                  <div
                    style={{
                      padding: 15,
                      borderRadius: 12,
                      background: '#FAFAFA',
                      border: '1px solid rgba(15, 23, 42, 0.07)',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: 12,
                    }}
                  >
                    <Flex direction="column" gap="1">
                      <Text size="2" weight="bold" style={{ color: '#09090B' }}>
                        五平台合规发布资源总包 (.zip)
                      </Text>
                      <Text size="1" style={{ color: '#52525B', lineHeight: 1.55 }}>
                        已完成公众号、小红书、抖音、视频号、B站五端字数规格与广告法敏感词预检自动优化，解压即可分发。
                      </Text>
                    </Flex>
                    <Flex gap="2">
                      {bundleZipUrl ? (
                        <Button
                          asChild
                          size="2"
                          style={{ backgroundColor: '#09090B', color: '#FFFFFF' }}
                        >
                          <a href={safeUrl(bundleZipUrl)} download="five_platform_bundle.zip">
                            <Download size={13} />
                            下载五端发布总包 (.zip)
                          </a>
                        </Button>
                      ) : (
                        <Badge color="gray" variant="soft">
                          等待第 5 步打包产出
                        </Badge>
                      )}
                    </Flex>
                  </div>
                </div>

                {/* Localized 5-Step Execution Summary List */}
                <Flex direction="column" gap="1">
                  <Text size="1" weight="medium" style={{ color: '#52525B' }}>
                    流水线五步执行耗时明细
                  </Text>
                  <div
                    style={{
                      borderRadius: 10,
                      border: '1px solid rgba(15, 23, 42, 0.07)',
                      overflow: 'hidden',
                    }}
                  >
                    {PIPELINE_VISUAL_STEPS.map((spec, idx) => {
                      const info = stepStates[spec.key];
                      const badgeColor =
                        info.status === 'completed'
                          ? 'green'
                          : info.status === 'running'
                            ? 'blue'
                            : info.status === 'failed'
                              ? 'red'
                              : 'gray';
                      const statusLabel =
                        info.status === 'completed'
                          ? '已完成'
                          : info.status === 'running'
                            ? '进行中'
                            : info.status === 'failed'
                              ? '失败'
                              : '待执行';

                      return (
                        <Flex
                          key={spec.key}
                          justify="between"
                          align="center"
                          gap="2"
                          style={{
                            padding: '8px 12px',
                            background: idx % 2 === 0 ? '#FFFFFF' : '#FAFAFA',
                            borderTop:
                              idx === 0 ? 'none' : '1px solid rgba(15, 23, 42, 0.055)',
                            fontSize: 12,
                          }}
                        >
                          <Text size="1" weight="bold" style={{ color: '#09090B', flexShrink: 0 }}>
                            {spec.title}
                          </Text>
                          <Text
                            size="1"
                            style={{
                              color: '#52525B',
                              flex: 1,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              marginLeft: 8,
                            }}
                          >
                            {info.summary}
                          </Text>
                          <Badge size="1" color={badgeColor} variant="soft">
                            {info.durationMs
                              ? `${statusLabel} · ${(info.durationMs / 1000).toFixed(1)}s`
                              : statusLabel}
                          </Badge>
                        </Flex>
                      );
                    })}
                  </div>
                </Flex>
              </Flex>
            </Tabs.Content>
          </Tabs.Root>
        </Card>
      </div>
    </section>
  );
}

export default AutopilotPage;
