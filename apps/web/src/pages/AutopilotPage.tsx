import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Background,
  Position,
  ReactFlow,
  type Edge,
  type Node,
} from '@xyflow/react';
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
  BarChart3,
  Check,
  Copy,
  Cpu,
  Download,
  FileText,
  Film,
  Link2,
  Mic,
  PackageCheck,
  Play,
  RefreshCw,
  Scissors,
  TrendingUp,
  Workflow,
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

interface PipelineStageSpec {
  index: number;
  key: string;
  label: string;
  sublabel: string;
}

const PIPELINE_STAGES: PipelineStageSpec[] = [
  {
    index: 1,
    key: 'stage1_storm_research',
    label: '1. STORM 多视角调研',
    sublabel: '三专家交叉取证与选题档案',
  },
  {
    index: 2,
    key: 'stage2_editorial_charts',
    label: '2. 公众号深度文与图表',
    sublabel: '长文排版 · 对比图 · 3:4 卡片',
  },
  {
    index: 3,
    key: 'stage3_video_or_podcast',
    label: '3. 视频/双人播客合成',
    sublabel: '多轨口播或阿泽×知夏对谈',
  },
  {
    index: 4,
    key: 'stage4_jianying_draft',
    label: '4. 剪映专业版工程',
    sublabel: '微秒级多轨草稿 (.zip)',
  },
  {
    index: 5,
    key: 'stage5_publish_bundle',
    label: '5. 五端合规包与排期',
    sublabel: '合规自动修复与日历入库',
  },
];

const FALLBACK_PRESETS: Array<AutopilotPreset & Record<string, unknown>> = [
  {
    id: 'hot_trend_full_pack',
    name: '追今日热榜一键出全套',
    badge: '热榜全链路',
    description: '从实时热搜出发，经 STORM 三视角调研交付公众号深文、对比图、3:4 卡片、9:16 视频、剪映草稿与五端包。',
    defaults: { mode: 'trend', angle: 'contrarian', video_mode: 'single', target_platform: 'douyin' },
  },
  {
    id: 'daily_aihot_brief_pack',
    name: '今日 AIHOT 早报成文成片',
    badge: 'AI 情报早报',
    description: '提取高分一手 AI 情报源，架构与商业双维拆解生成公众号深度稿、雷达图与 16:9 横屏长片。',
    defaults: { mode: 'aihot', angle: 'analytical', video_mode: 'single', target_platform: 'bilibili' },
  },
  {
    id: 'url_viral_clone_pack',
    name: '粘贴爆款链接拆骨换肉',
    badge: '高原创重构',
    description: '抓取目标网页正文并拆解钩子骨架，注入本地新论据与 SOP 流程图生成全套高原创资产。',
    defaults: { mode: 'url', angle: 'practical_roi', video_mode: 'single', target_platform: 'xiaohongshu' },
  },
  {
    id: 'dual_host_podcast_pack',
    name: '一句话生成双人对话播客',
    badge: '阿泽 × 知夏对谈',
    description: '将任意命题转化为阿泽与知夏多轮交锋双人播客音频与视频，同步交付公众号深度文与五端合规包。',
    defaults: { mode: 'topic', angle: 'debate', video_mode: 'podcast', target_platform: 'wechat_channels' },
  },
];

function runDisplayTitle(run: AutopilotRun | Record<string, unknown> | null | undefined): string {
  if (!run) return '';
  const r = run as Record<string, unknown>;
  const art = normalizeObj<Record<string, unknown>>(r.article);
  return stripEmojis(r.input_summary || r.topic || art.title || `批次 #${r.id || ''}`);
}

type StageVisualStatus = 'completed' | 'running' | 'failed' | 'pending';

function resolveStageStatuses(
  run: (AutopilotRun & Record<string, unknown>) | null,
): Record<string, { status: StageVisualStatus; durationMs?: number; summary?: string }> {
  const map: Record<
    string,
    { status: StageVisualStatus; durationMs?: number; summary?: string }
  > = {};
  PIPELINE_STAGES.forEach((s) => {
    map[s.key] = { status: 'pending' };
  });
  if (!run) return map;

  const logs = Array.isArray(run.stages_log)
    ? (run.stages_log as Array<Record<string, unknown>>)
    : Array.isArray(run.stages)
      ? (run.stages as Array<Record<string, unknown>>)
      : [];

  logs.forEach((entry) => {
    const key = String(entry.key || '');
    const stNum = Number(entry.stage || 0);
    const matchedSpec =
      PIPELINE_STAGES.find((s) => s.key === key) ||
      (stNum >= 1 && stNum <= 5 ? PIPELINE_STAGES[stNum - 1] : undefined);
    if (!matchedSpec) return;

    const rawSt = String(entry.status || 'completed').toLowerCase();
    const mapped: StageVisualStatus =
      rawSt === 'failed' || rawSt === 'error'
        ? 'failed'
        : rawSt === 'running'
          ? 'running'
          : 'completed';
    map[matchedSpec.key] = {
      status: mapped,
      durationMs: Number(entry.duration_ms || 0) || undefined,
      summary: stripEmojis(entry.summary || entry.detail || ''),
    };
  });

  const overall = String(run.status || '').toLowerCase();
  const curKey = String(run.current_stage || '');
  if (overall === 'completed' || overall === 'done' || overall === 'success') {
    PIPELINE_STAGES.forEach((s) => {
      if (map[s.key].status === 'pending' || map[s.key].status === 'running') {
        map[s.key].status = 'completed';
      }
    });
  } else if (overall === 'running' || overall === 'pending') {
    const activeIdx = PIPELINE_STAGES.findIndex((s) => s.key === curKey);
    if (activeIdx >= 0) {
      for (let i = 0; i < activeIdx; i += 1) {
        if (map[PIPELINE_STAGES[i].key].status === 'pending') {
          map[PIPELINE_STAGES[i].key].status = 'completed';
        }
      }
      map[PIPELINE_STAGES[activeIdx].key].status = 'running';
    } else if (logs.length === 0) {
      map[PIPELINE_STAGES[0].key].status = 'running';
    }
  } else if (overall === 'failed' || overall === 'error') {
    const failTarget =
      PIPELINE_STAGES.find((s) => s.key === curKey) ||
      PIPELINE_STAGES.find((s) => map[s.key].status !== 'completed') ||
      PIPELINE_STAGES[PIPELINE_STAGES.length - 1];
    map[failTarget.key].status = 'failed';
  }

  return map;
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
  const [queryOrUrl, setQueryOrUrl] = useState<string>(activeTopic || '');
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
    if (!cleanInput && presetId !== 'hot_trend_full_pack' && presetId !== 'daily_aihot_brief_pack') {
      toast.error('请输入创作主题或目标网页 URL');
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

      const launchedRun = (res?.run || res) as (AutopilotRun & Record<string, unknown>) | undefined;
      const runId = launchedRun?.id ?? launchedRun?.run_id ?? res?.run_id;
      const taskId = res?.task_id ?? launchedRun?.task_id;

      if (launchedRun) {
        setActiveRun(launchedRun);
      }
      toast.success('五阶段批处理流水线已启动');
      await loadData(runId);

      if (taskId) {
        watchTask(taskId, {
          onProgress: () => {
            if (runId) void hydrateRunDetail(runId);
          },
          onDone: () => {
            setBusy(false);
            toast.success('五阶段流水线全部交付完毕');
            void loadData(runId);
            void refreshOverview();
          },
          onError: (err) => {
            setBusy(false);
            toast.error(`流水线异常：${err.message}`);
            if (runId) void hydrateRunDetail(runId);
          },
        });
      } else {
        setBusy(false);
      }
    } catch (err) {
      setBusy(false);
      toast.error(`启动流水线失败：${err instanceof Error ? err.message : String(err)}`);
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
      toast.success('已导入 OmniCut 五轨时间轴');
      navigateTo('omnicut', nleId ? { project_id: nleId } : null);
    } catch (err) {
      toast.error(`导入时间轴失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setImportingNle(false);
    }
  };

  const stageStatusMap = useMemo(() => resolveStageStatuses(activeRun), [activeRun]);

  // 5-Stage ReactFlow DAG Nodes & Edges
  const dagNodes = useMemo<Node[]>(() => {
    return PIPELINE_STAGES.map((stage, idx) => {
      const info = stageStatusMap[stage.key] || { status: 'pending' as StageVisualStatus };
      const isDone = info.status === 'completed';
      const isRun = info.status === 'running';
      const isFail = info.status === 'failed';

      const borderColor = isRun
        ? '#18181B'
        : isDone
          ? '#10B981'
          : isFail
            ? '#EF4444'
            : '#E2E8F0';
      const bg = isRun
        ? '#FFFFFF'
        : isDone
          ? '#F0FDF4'
          : isFail
            ? '#FEF2F2'
            : '#F8FAFC';
      const statusText = isRun
        ? '执行中...'
        : isDone
          ? info.durationMs
            ? `完成 · ${(info.durationMs / 1000).toFixed(1)}s`
            : '已完成'
          : isFail
            ? '执行异常'
            : '待执行';

      return {
        id: stage.key,
        position: { x: 20 + idx * 235, y: 42 },
        sourcePosition: Position.Right,
        targetPosition: Position.Left,
        style: {
          width: 204,
          padding: '10px 12px',
          borderRadius: 8,
          border: `${isRun ? '1.5px' : '1px'} solid ${borderColor}`,
          background: bg,
          color: '#11181C',
          textAlign: 'left',
          boxShadow: isRun ? '0 4px 12px rgba(15, 23, 42, 0.08)' : 'none',
        },
        data: {
          label: (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: '#11181C' }}>
                {stage.label}
              </div>
              <div style={{ fontSize: 11, color: '#64748B', lineHeight: 1.35 }}>
                {stage.sublabel}
              </div>
              <div
                className="studio-mono"
                style={{
                  fontSize: 10.5,
                  marginTop: 2,
                  color: isDone
                    ? '#059669'
                    : isRun
                      ? '#18181B'
                      : isFail
                        ? '#DC2626'
                        : '#94A3B8',
                  fontWeight: 600,
                }}
              >
                {statusText}
              </div>
            </div>
          ),
        },
      };
    });
  }, [stageStatusMap]);

  const dagEdges = useMemo<Edge[]>(() => {
    return PIPELINE_STAGES.slice(0, -1).map((stage, idx) => {
      const next = PIPELINE_STAGES[idx + 1];
      const nextStatus = stageStatusMap[next.key]?.status;
      const curStatus = stageStatusMap[stage.key]?.status;
      const isAnimated = curStatus === 'running' || nextStatus === 'running';
      const isDone = curStatus === 'completed' && nextStatus === 'completed';
      return {
        id: `e-${stage.key}-${next.key}`,
        source: stage.key,
        target: next.key,
        animated: isAnimated,
        style: {
          stroke: isDone ? '#10B981' : isAnimated ? '#18181B' : '#CBD5E1',
          strokeWidth: 1.5,
        },
      };
    });
  }, [stageStatusMap]);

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
          out.push({ url: item, title: `视觉图卡 #${idx + 1}` });
        }
      } else if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>;
        const u = String(obj.url || obj.image_url || obj.media_url || '');
        if (u && !seen.has(u)) {
          seen.add(u);
          out.push({
            url: u,
            title: stripEmojis(obj.title || obj.chart_type || `图表与 3:4 卡片 #${idx + 1}`),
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

  const presetIcon = (id: string) => {
    if (id.includes('aihot')) return <Cpu size={15} />;
    if (id.includes('url')) return <Link2 size={15} />;
    if (id.includes('podcast')) return <Mic size={15} />;
    return <TrendingUp size={15} />;
  };

  return (
    <section id="view-autopilot" className="studio-page" aria-label="多端批处理流水线">
      {/* Header */}
      <div className="studio-header">
        <div className="studio-header-main">
          <h1 className="studio-title">
            <Workflow size={18} strokeWidth={1.75} />
            <span>多端批处理流水线</span>
          </h1>
          <p className="studio-subtitle">
            单次触发自动串联 STORM 多视角调研、公众号排版与图表、口播视频或阿泽×知夏双人播客、剪映专业版工程及五端合规分发包。
          </p>
        </div>

        <Flex gap="2" align="center">
          <Button
            variant="surface"
            color="gray"
            size="2"
            type="button"
            onClick={() => void loadData(activeRun?.id)}
          >
            <RefreshCw size={14} />
            刷新批次
          </Button>
          <Button
            size="2"
            type="button"
            disabled={busy}
            onClick={() => void handleLaunchPipeline()}
            style={{
              backgroundColor: '#18181B',
              color: '#FAFAFA',
              cursor: busy ? 'wait' : 'pointer',
            }}
          >
            <Play size={14} />
            {busy ? '五阶流水线执行中...' : '启动五阶段流水线'}
          </Button>
        </Flex>
      </div>

      {/* 4 Scenario Preset Cards */}
      <div className="studio-grid-4">
        {presets.slice(0, 4).map((p) => {
          const id = String(p.id || p.key);
          const selected = presetId === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => handleSelectPreset(p)}
              style={{
                appearance: 'none',
                textAlign: 'left',
                padding: '12px 13px',
                borderRadius: 8,
                background: selected ? '#FAFAFA' : '#FFFFFF',
                border: selected
                  ? '1px solid #18181B'
                  : '1px solid var(--gray-a5, rgba(15, 23, 42, 0.09))',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: 8,
                minWidth: 0,
              }}
            >
              <Flex justify="between" align="center" gap="2">
                <Flex align="center" gap="2" style={{ color: '#11181C' }}>
                  {presetIcon(id)}
                  <Text size="2" weight="bold">
                    {stripEmojis(p.name)}
                  </Text>
                </Flex>
                {selected ? (
                  <Badge color="green" variant="soft" size="1">
                    <Check size={11} />
                  </Badge>
                ) : null}
              </Flex>
              <Text size="1" color="gray" style={{ lineHeight: 1.5 }}>
                {stripEmojis(p.description || p.tagline || '')}
              </Text>
            </button>
          );
        })}
      </div>

      {/* Run Launcher Controls */}
      <Card size="2">
        <Flex gap="3" align="end" wrap="wrap">
          <Flex direction="column" gap="1" style={{ flex: 1, minWidth: 260 }}>
            <Text size="1" weight="medium" color="gray">
              创作命题或爆款网页 URL
            </Text>
            <TextField.Root
              placeholder="输入研究选题或粘贴 https:// 目标文章链接（热榜/早报预设可留空自动取最新高分项）"
              value={queryOrUrl}
              onChange={(e) => setQueryOrUrl(e.target.value)}
            />
          </Flex>

          <Flex direction="column" gap="1">
            <Text size="1" weight="medium" color="gray">
              论证视角
            </Text>
            <Select.Root value={angle} onValueChange={setAngle}>
              <Select.Trigger />
              <Select.Content>
                <Select.Item value="contrarian">反常识拆解视角</Select.Item>
                <Select.Item value="practical_roi">商业算账与落地 SOP</Select.Item>
                <Select.Item value="analytical">硬核纵横研报视角</Select.Item>
                <Select.Item value="debate">多方交锋碰撞视角</Select.Item>
              </Select.Content>
            </Select.Root>
          </Flex>

          <Flex direction="column" gap="1">
            <Text size="1" weight="medium" color="gray">
              成片形态
            </Text>
            <Select.Root value={videoMode} onValueChange={setVideoMode}>
              <Select.Trigger />
              <Select.Content>
                <Select.Item value="single">单人口播多轨视频</Select.Item>
                <Select.Item value="podcast">阿泽 × 知夏双人播客</Select.Item>
              </Select.Content>
            </Select.Root>
          </Flex>

          <Flex direction="column" gap="1">
            <Text size="1" weight="medium" color="gray">
              主攻画幅平台
            </Text>
            <Select.Root value={targetPlatform} onValueChange={setTargetPlatform}>
              <Select.Trigger />
              <Select.Content>
                <Select.Item value="douyin">抖音 (9:16)</Select.Item>
                <Select.Item value="bilibili">B站 (16:9)</Select.Item>
                <Select.Item value="xiaohongshu">小红书 (3:4)</Select.Item>
                <Select.Item value="wechat_channels">微信视频号 (3:4)</Select.Item>
              </Select.Content>
            </Select.Root>
          </Flex>
        </Flex>
      </Card>

      {/* Crisp @xyflow/react 5-Stage Pipeline DAG Visualization */}
      <Card size="2">
        <Flex direction="column" gap="2">
          <Flex justify="between" align="center" wrap="wrap" gap="2">
            <Flex align="center" gap="2">
              <Heading size="3">五阶段自动化 DAG 拓扑状态</Heading>
              {activeRun ? (
                <Badge
                  color={
                    activeRun.status === 'completed'
                      ? 'green'
                      : activeRun.status === 'failed'
                        ? 'red'
                        : 'gray'
                  }
                  variant="soft"
                  className="studio-mono"
                >
                  Run #{activeRun.id} · {activeRun.status} · {activeRun.progress ?? 100}%
                </Badge>
              ) : null}
            </Flex>
            {activeRun ? (
              <Text size="1" color="gray">
                当前检视批次：{runDisplayTitle(activeRun)}
              </Text>
            ) : null}
          </Flex>

          <div
            style={{
              width: '100%',
              height: 188,
              borderRadius: 8,
              border: '1px solid var(--gray-a5, rgba(15, 23, 42, 0.09))',
              background: '#FBFCFD',
              overflow: 'hidden',
            }}
          >
            <ReactFlow
              nodes={dagNodes}
              edges={dagEdges}
              fitView
              fitViewOptions={{ padding: 0.14 }}
              proOptions={{ hideAttribution: true }}
              nodesDraggable={false}
              nodesConnectable={false}
              elementsSelectable={false}
              zoomOnScroll={false}
              panOnDrag={false}
            >
              <Background gap={18} size={1} color="#E2E8F0" />
            </ReactFlow>
          </div>
        </Flex>
      </Card>

      {/* Split Lower Workspace: Run History Table + Radix Tabs Deliverable Viewer */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '340px minmax(0, 1fr)',
          gap: 16,
          alignItems: 'start',
        }}
      >
        {/* Left: Batch Run History */}
        <Card size="2">
          <Flex direction="column" gap="2">
            <Flex justify="between" align="center">
              <Heading size="3">执行批次记录 ({runs.length})</Heading>
              <Text size="1" color="gray">
                点击切换交付物
              </Text>
            </Flex>

            <Table.Root variant="surface" size="1">
              <Table.Header>
                <Table.Row>
                  <Table.ColumnHeaderCell>批次</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>主题</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>状态</Table.ColumnHeaderCell>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {runs.length === 0 ? (
                  <Table.Row>
                    <Table.Cell colSpan={3}>
                      <Text size="1" color="gray">
                        暂无批次记录，点击右上角启动。
                      </Text>
                    </Table.Cell>
                  </Table.Row>
                ) : (
                  runs.slice(0, 12).map((r) => {
                    const isCurrent = String(activeRun?.id) === String(r.id);
                    return (
                      <Table.Row
                        key={String(r.id)}
                        onClick={() => {
                          setActiveRun(r);
                          void hydrateRunDetail(r.id);
                        }}
                        style={{
                          cursor: 'pointer',
                          background: isCurrent ? '#F8FAFC' : undefined,
                        }}
                      >
                        <Table.Cell className="studio-mono">#{r.id}</Table.Cell>
                        <Table.Cell>
                          <div
                            style={{
                              maxWidth: 165,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              fontWeight: isCurrent ? 600 : 400,
                            }}
                          >
                            {runDisplayTitle(r)}
                          </div>
                          <div className="studio-mono" style={{ fontSize: 10.5, color: '#94A3B8' }}>
                            {fmtDate(r.created_at)}
                          </div>
                        </Table.Cell>
                        <Table.Cell>
                          <Badge
                            size="1"
                            color={
                              r.status === 'completed'
                                ? 'green'
                                : r.status === 'failed'
                                  ? 'red'
                                  : 'gray'
                            }
                            variant="soft"
                          >
                            {r.status}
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

        {/* Right: Radix Tabs Hydrated Deliverable Viewer */}
        <Card size="2">
          <Tabs.Root value={deliverableTab} onValueChange={setDeliverableTab}>
            <Tabs.List size="2">
              <Tabs.Trigger value="wechat">
                <FileText size={13} style={{ marginRight: 5 }} />
                公众号深度文预览
              </Tabs.Trigger>
              <Tabs.Trigger value="charts">
                <BarChart3 size={13} style={{ marginRight: 5 }} />
                数据图表与 3:4 卡片 ({visualCards.length})
              </Tabs.Trigger>
              <Tabs.Trigger value="video">
                <Film size={13} style={{ marginRight: 5 }} />
                成片与播客预览
              </Tabs.Trigger>
              <Tabs.Trigger value="exports">
                <PackageCheck size={13} style={{ marginRight: 5 }} />
                剪映工程与五端合规包
              </Tabs.Trigger>
            </Tabs.List>

            {/* Tab 1: WeChat 375px Article Preview */}
            <Tabs.Content value="wechat" style={{ paddingTop: 16 }}>
              <div className="studio-split-preview">
                <Flex direction="column" gap="3">
                  <Flex justify="between" align="center" wrap="wrap" gap="2">
                    <Heading size="3">
                      {stripEmojis(article.title || runDisplayTitle(activeRun) || '公众号深度稿件')}
                    </Heading>
                    <Button
                      size="1"
                      variant="surface"
                      color="gray"
                      type="button"
                      disabled={!wechatHtml}
                      onClick={() => {
                        void copyRichHtml(wechatHtml, articleMd).then(() =>
                          toast.success('已复制微信公众号内联富文本 HTML'),
                        );
                      }}
                    >
                      <Copy size={12} />
                      复制微信富文本
                    </Button>
                  </Flex>

                  {Boolean(article.cover_url) ? (
                    <img
                      src={safeUrl(article.cover_url)}
                      alt="文章头条封面"
                      style={{
                        width: '100%',
                        maxWidth: 420,
                        borderRadius: 6,
                        border: '1px solid var(--gray-a5)',
                      }}
                    />
                  ) : null}

                  <Text size="2" color="gray" style={{ lineHeight: 1.65 }}>
                    {articleMd
                      ? `${stripEmojis(articleMd).slice(0, 360)}...`
                      : '选择左侧已完成批次或启动新流水线后，右侧展示 375px 微信公众号内联排版真机预览。'}
                  </Text>
                </Flex>

                <div className="wechat-device-frame">
                  <div className="wechat-device-statusbar">
                    <span>微信公众号内联排版</span>
                    <span className="studio-mono">375px</span>
                  </div>
                  <div
                    className="wechat-device-preview"
                    dangerouslySetInnerHTML={{
                      __html:
                        wechatHtml ||
                        '<p style="color:#64748b;font-size:13px;">批次完成后在此展示可直接粘贴至微信公众号后台的富文本正文。</p>',
                    }}
                  />
                </div>
              </div>
            </Tabs.Content>

            {/* Tab 2: Visual Charts & 3:4 Social Cards */}
            <Tabs.Content value="charts" style={{ paddingTop: 16 }}>
              {visualCards.length === 0 ? (
                <Text size="2" color="gray">
                  当前批次暂无已生成的图表或小红书 3:4 视觉卡片。
                </Text>
              ) : (
                <div className="studio-grid-3">
                  {visualCards.map((card, idx) => (
                    <div
                      key={idx}
                      style={{
                        padding: 8,
                        borderRadius: 8,
                        background: '#F9F9FB',
                        border: '1px solid var(--gray-a5, rgba(15, 23, 42, 0.09))',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <Flex justify="between" align="center">
                        <Text
                          size="1"
                          weight="medium"
                          style={{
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
                          style={{ fontSize: 11, color: '#475569', textDecoration: 'none' }}
                        >
                          下载
                        </a>
                      </Flex>
                      <img
                        src={safeUrl(card.url)}
                        alt={card.title}
                        style={{
                          width: '100%',
                          height: 'auto',
                          borderRadius: 6,
                          border: '1px solid rgba(15, 23, 42, 0.06)',
                        }}
                      />
                    </div>
                  ))}
                </div>
              )}
            </Tabs.Content>

            {/* Tab 3: Video & Dual-Host Podcast Player */}
            <Tabs.Content value="video" style={{ paddingTop: 16 }}>
              <Flex direction="column" gap="3">
                <Flex justify="between" align="center" wrap="wrap" gap="2">
                  <Flex align="center" gap="2">
                    <Heading size="3">
                      {stripEmojis(videoProject.title || '多轨成片 / 双人播客预览')}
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
                    >
                      <Scissors size={12} />
                      {importingNle ? '载入中...' : '送入 OmniCut 时间轴精剪'}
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
                      borderRadius: 8,
                      background: '#090B0E',
                    }}
                  />
                ) : (
                  <Text size="2" color="gray">
                    当前批次尚未产成 MP4 视频文件。
                  </Text>
                )}

                {podcastAudioUrl ? (
                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium" color="gray">
                      配音 / 阿泽 × 知夏播客独立音频轨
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

            {/* Tab 4: JianYing Pro Draft & 5-Platform Compliance ZIP Downloads */}
            <Tabs.Content value="exports" style={{ paddingTop: 16 }}>
              <Flex direction="column" gap="3">
                <div className="studio-grid-2">
                  <div
                    style={{
                      padding: 14,
                      borderRadius: 8,
                      background: '#F9F9FB',
                      border: '1px solid var(--gray-a5, rgba(15, 23, 42, 0.09))',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: 10,
                    }}
                  >
                    <Flex direction="column" gap="1">
                      <Text size="2" weight="bold">
                        剪映专业版可编辑多轨草稿 (.zip)
                      </Text>
                      <Text size="1" color="gray">
                        包含主视频轨、字幕轨、口播轨与背景配乐微秒级对齐草稿，解压即可在剪映桌面版二次精修。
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
                                  projectTitle: runDisplayTitle(activeRun) || 'Autopilot_Draft',
                                })
                                .then(() => toast.success('已触发剪映草稿安装/下载'))
                            }
                          >
                            <Download size={13} />
                            安装 / 下载剪映草稿
                          </Button>
                          <Button asChild size="2" variant="ghost" color="gray">
                            <a href={safeUrl(jianyingZipUrl)} download="jianying_draft.zip">
                              直链下载 .zip
                            </a>
                          </Button>
                        </>
                      ) : (
                        <Badge color="gray" variant="soft">
                          等待 Stage 4 产出
                        </Badge>
                      )}
                    </Flex>
                  </div>

                  <div
                    style={{
                      padding: 14,
                      borderRadius: 8,
                      background: '#F9F9FB',
                      border: '1px solid var(--gray-a5, rgba(15, 23, 42, 0.09))',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: 10,
                    }}
                  >
                    <Flex direction="column" gap="1">
                      <Text size="2" weight="bold">
                        五端平台合规分发总包 (.zip)
                      </Text>
                      <Text size="1" color="gray">
                        已完成公众号、小红书、抖音、视频号、B站五平台字数与广告法敏感词校验自动修复。
                      </Text>
                    </Flex>
                    <Flex gap="2">
                      {bundleZipUrl ? (
                        <Button
                          asChild
                          size="2"
                          style={{ backgroundColor: '#18181B', color: '#FAFAFA' }}
                        >
                          <a href={safeUrl(bundleZipUrl)} download="five_platform_bundle.zip">
                            <Download size={13} />
                            下载五端合规发布包 (.zip)
                          </a>
                        </Button>
                      ) : (
                        <Badge color="gray" variant="soft">
                          等待 Stage 5 产出
                        </Badge>
                      )}
                    </Flex>
                  </div>
                </div>

                {/* Stage Execution Timing Log */}
                <Flex direction="column" gap="1">
                  <Text size="1" weight="medium" color="gray">
                    五阶段执行审计明细
                  </Text>
                  <div
                    style={{
                      borderRadius: 6,
                      border: '1px solid var(--gray-a5, rgba(15, 23, 42, 0.08))',
                      overflow: 'hidden',
                    }}
                  >
                    {PIPELINE_STAGES.map((st, idx) => {
                      const info = stageStatusMap[st.key];
                      return (
                        <Flex
                          key={st.key}
                          justify="between"
                          align="center"
                          gap="2"
                          style={{
                            padding: '7px 11px',
                            background: idx % 2 === 0 ? '#FFFFFF' : '#F9F9FB',
                            borderTop:
                              idx === 0
                                ? 'none'
                                : '1px solid var(--gray-a4, rgba(15, 23, 42, 0.06))',
                            fontSize: 12,
                          }}
                        >
                          <Text size="1" weight="medium">
                            {st.label}
                          </Text>
                          <Text
                            size="1"
                            color="gray"
                            style={{
                              flex: 1,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              marginLeft: 8,
                            }}
                          >
                            {info.summary || st.sublabel}
                          </Text>
                          <Badge
                            size="1"
                            color={
                              info.status === 'completed'
                                ? 'green'
                                : info.status === 'failed'
                                  ? 'red'
                                  : 'gray'
                            }
                            variant="soft"
                            className="studio-mono"
                          >
                            {info.durationMs ? `${info.durationMs}ms` : info.status}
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
