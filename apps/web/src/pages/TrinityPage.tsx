import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  Flex,
  Heading,
  SegmentedControl,
  Select,
  Separator,
  Switch,
  Text,
  TextArea,
  TextField,
} from '@radix-ui/themes';
import {
  BarChart3,
  BookOpen,
  Check,
  Clock,
  Compass,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileText,
  Film,
  Hash,
  Image as ImageIcon,
  Layers,
  Link2,
  Play,
  RefreshCw,
  Scissors,
  ShieldCheck,
  Smartphone,
  TrendingUp,
  Tv,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  api,
  asList,
  copyPlainText,
  copyRichHtml,
  fmtDate,
  fmtDuration,
  normalizeArray,
  normalizeObj,
} from '@/lib/api';
import { getRuntime, safeUrl, stripEmojis } from '@/lib/runtime';
import { useStudioStore } from '@/store/useStudioStore';
import type {
  AihotItem,
  TrendItem,
  TrinityBilibiliPayload,
  TrinityCampaign,
  TrinityDouyinPayload,
  TrinityWechatPayload,
} from '@/types/models';

type TrinityStageKey = 'benchmark' | 'wechat' | 'douyin' | 'bilibili';

interface CounterAngleSpec {
  id: 'roi_teardown' | 'counter_consensus' | 'pitfall_sop' | 'macro_demystify';
  label: string;
  tag: string;
  description: string;
  formula: string;
}

const COUNTER_ANGLE_CARDS: CounterAngleSpec[] = [
  {
    id: 'roi_teardown',
    label: '真实算账实测',
    tag: '定量账本',
    description: '将抽象概念折算为交付工时、边际成本、完读率与长尾复利倍数，用实测数据替代形容词。',
    formula: '传统跟风流耗时 7.5h 转化低 -> 差异化证据流耗时降 78%、复利放大 4 倍',
  },
  {
    id: 'counter_consensus',
    label: '反共识深扒',
    tag: '认知破壁',
    description: '拒绝复读全网通稿，直指多数跟风者忽略的隐性门槛、幸存者偏差与真实胜率边界。',
    formula: '大众普遍关注表层参数 A，一线跑完样本后决定成败的其实是隐性变量 B',
  },
  {
    id: 'pitfall_sop',
    label: '一线踩坑SOP',
    tag: '四步闭环',
    description: '先拆解 3 个高频损耗隐形大坑，再交付一套今晚即可按步骤落地的 4 步标准作业程序。',
    formula: '复盘 3 个高损耗误区 -> 提炼 4 步可复制标准作业清单与验收门禁',
  },
  {
    id: 'macro_demystify',
    label: '降维全景科普',
    tag: '通俗透彻',
    description: '剥离晦涩行业黑话，用生活化参照系与全景坐标图让受众 5 分钟看透核心运行机制。',
    formula: '零术语门槛 + 具象场景参照 -> 清晰建立底层机制与个人行动坐标',
  },
];

const WECHAT_THEME_SPECS = [
  { id: 'wenyan_orangeheart', label: '文颜·橙心' },
  { id: 'wenyan_lapis', label: '文颜·青金石' },
  { id: 'tech_insider', label: '极客深潜' },
  { id: 'business_brief', label: '商业内参' },
  { id: 'warm_editorial', label: '温润人文' },
] as const;

const WORKFLOW_STAGES: Array<{
  key: TrinityStageKey;
  code: string;
  label: string;
  meta: string;
}> = [
  { key: 'benchmark', code: '01', label: '选题与对标', meta: '基因拆解与证据包' },
  { key: 'wechat', code: '02', label: '公众号长文', meta: '五套主题 · 双封面双图表' },
  { key: 'douyin', code: '03', label: '抖音短视频', meta: '9:16 安全区 · 8 镜快切' },
  { key: 'bilibili', code: '04', label: 'B站长视频', meta: '16:9 分章节 · 字幕工程' },
];

function campaignTitle(c: TrinityCampaign | Record<string, unknown> | null | undefined): string {
  if (!c) return '';
  const raw =
    (c as Record<string, unknown>).title ||
    c.topic ||
    (c as Record<string, unknown>).source_trend_title ||
    '';
  return stripEmojis(raw);
}

function formatChapterTimestamp(sec: unknown, existing?: unknown): string {
  if (typeof existing === 'string' && /^\d{2}:\d{2}/.test(existing.trim())) {
    return existing.trim();
  }
  const n = Math.max(0, Math.floor(Number(sec || 0)));
  const mm = String(Math.floor(n / 60)).padStart(2, '0');
  const ss = String(n % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export function TrinityPage() {
  const activeTopic = useStudioStore((s) => s.activeTopic);
  const viewPayload = useStudioStore((s) => s.viewPayload);
  const setActiveTopic = useStudioStore((s) => s.setActiveTopic);
  const navigateTo = useStudioStore((s) => s.navigateTo);
  const refreshOverview = useStudioStore((s) => s.refreshOverview);

  const [stage, setStage] = useState<TrinityStageKey>('benchmark');
  const [campaigns, setCampaigns] = useState<TrinityCampaign[]>([]);
  const [currentCampaign, setCurrentCampaign] = useState<TrinityCampaign | null>(null);
  const [trends, setTrends] = useState<TrendItem[]>([]);
  const [aihotItems, setAihotItems] = useState<AihotItem[]>([]);

  const [topic, setTopic] = useState<string>(activeTopic || '');
  const [benchmarkUrl, setBenchmarkUrl] = useState<string>('');
  const [counterAngle, setCounterAngle] = useState<string>('roi_teardown');
  const [bilibiliDepth, setBilibiliDepth] = useState<string>('standard');
  const [selectedTrendId, setSelectedTrendId] = useState<number | undefined>(undefined);
  const [selectedAihotId, setSelectedAihotId] = useState<number | undefined>(undefined);

  const [wechatTheme, setWechatTheme] = useState<string>('wenyan_orangeheart');
  const [showDouyinSafeZone, setShowDouyinSafeZone] = useState<boolean>(true);
  const [activeChapterIdx, setActiveChapterIdx] = useState<number>(0);

  const [busyFull, setBusyFull] = useState<boolean>(false);
  const [busyStage, setBusyStage] = useState<string>('');
  const [importingTarget, setImportingTarget] = useState<string>('');

  const douyinVideoRef = useRef<HTMLVideoElement | null>(null);
  const biliVideoRef = useRef<HTMLVideoElement | null>(null);

  const hydrateCampaignById = useCallback(
    async (campaignId: string | number, syncInputs = true) => {
      try {
        const res = await api.trinity.getCampaign(campaignId);
        const detail: TrinityCampaign | null = (res?.campaign || res) ?? null;
        if (detail && detail.id !== undefined) {
          setCurrentCampaign(detail);
          const resolvedTitle = campaignTitle(detail);
          if (syncInputs && resolvedTitle) {
            setTopic(resolvedTitle);
          }
          const rawUrl = String((detail as Record<string, unknown>).benchmark_url || '');
          if (syncInputs && rawUrl) {
            setBenchmarkUrl(rawUrl);
          }
          const rawAngle = String(
            (detail as Record<string, unknown>).counter_angle || detail.angle || '',
          );
          if (
            rawAngle &&
            COUNTER_ANGLE_CARDS.some((a) => a.id === rawAngle)
          ) {
            setCounterAngle(rawAngle);
          }
          const wxObj = normalizeObj<TrinityWechatPayload>(detail.wechat ?? detail.wechat_json);
          const themesMap = normalizeObj<Record<string, string>>(wxObj.themes_html);
          if (themesMap && Object.keys(themesMap).length > 0) {
            if (!themesMap[wechatTheme]) {
              const preferred =
                WECHAT_THEME_SPECS.find((t) => Boolean(themesMap[t.id]))?.id ||
                Object.keys(themesMap)[0];
              if (preferred) setWechatTheme(preferred);
            }
          }
        }
      } catch {
        // fallback to summary record if detail endpoint unavailable
      }
    },
    [wechatTheme],
  );

  const loadWorkspace = useCallback(
    async (preferredId?: string | number) => {
      const [campRes, trendRes, aiRes] = await Promise.all([
        api.trinity.campaigns(25).catch(() => []),
        api.crawlers.trends({ limit: 8 }).catch(() => []),
        api.aihot.items({ limit: 6 }).catch(() => []),
      ]);

      const campList = asList<TrinityCampaign>(campRes);
      setCampaigns(campList);
      setTrends(asList<TrendItem>(trendRes));
      setAihotItems(asList<AihotItem>(aiRes));

      const explicitId = preferredId ?? viewPayload?.campaign_id;
      let targetCamp: TrinityCampaign | undefined;
      if (explicitId !== undefined && explicitId !== null && String(explicitId) !== '') {
        targetCamp = campList.find((c) => String(c.id) === String(explicitId));
        if (!targetCamp) {
          await hydrateCampaignById(explicitId, !activeTopic);
          return;
        }
      } else {
        const campOne = campList.find((c) => String(c.id) === '1');
        targetCamp = campOne || campList[0];
      }

      if (targetCamp) {
        setCurrentCampaign(targetCamp);
        await hydrateCampaignById(targetCamp.id, !activeTopic);
      }
    },
    [activeTopic, hydrateCampaignById, viewPayload?.campaign_id],
  );

  useEffect(() => {
    void loadWorkspace();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (activeTopic) {
      setTopic(stripEmojis(activeTopic));
    }
    if (typeof viewPayload?.benchmark_url === 'string' && viewPayload.benchmark_url) {
      setBenchmarkUrl(viewPayload.benchmark_url);
    }
    if (viewPayload?.trend_id) {
      const n = Number(viewPayload.trend_id);
      if (Number.isFinite(n) && n > 0) setSelectedTrendId(n);
    }
    if (viewPayload?.aihot_item_id) {
      const n = Number(viewPayload.aihot_item_id);
      if (Number.isFinite(n) && n > 0) setSelectedAihotId(n);
    }
    if (viewPayload?.step === 1) setStage('benchmark');
    if (viewPayload?.step === 2) setStage('wechat');
    if (viewPayload?.step === 3) setStage('douyin');
    if (viewPayload?.step === 4) setStage('bilibili');
    if (viewPayload?.campaign_id) {
      void hydrateCampaignById(String(viewPayload.campaign_id), true);
    }
  }, [activeTopic, hydrateCampaignById, viewPayload]);

  const wx = useMemo(
    () => normalizeObj<TrinityWechatPayload>(currentCampaign?.wechat ?? currentCampaign?.wechat_json),
    [currentCampaign],
  );
  const dy = useMemo(
    () => normalizeObj<TrinityDouyinPayload>(currentCampaign?.douyin ?? currentCampaign?.douyin_json),
    [currentCampaign],
  );
  const bili = useMemo(
    () =>
      normalizeObj<TrinityBilibiliPayload>(
        currentCampaign?.bilibili ?? currentCampaign?.bilibili_json,
      ),
    [currentCampaign],
  );
  const viralDna = useMemo(
    () =>
      normalizeObj<Record<string, unknown>>(
        (currentCampaign as Record<string, unknown> | null)?.viral_dna ??
          (currentCampaign as Record<string, unknown> | null)?.viral_dna_json ??
          currentCampaign?.benchmark ??
          currentCampaign?.benchmark_json,
      ),
    [currentCampaign],
  );
  const evidence = useMemo(
    () =>
      normalizeObj<Record<string, unknown>>(
        (currentCampaign as Record<string, unknown> | null)?.evidence ??
          (currentCampaign as Record<string, unknown> | null)?.evidence_json,
      ),
    [currentCampaign],
  );

  const themesHtmlMap = useMemo(() => {
    const direct = normalizeObj<Record<string, string>>(wx.themes_html);
    if (Object.keys(direct).length > 0) return direct;
    const nestedThemes = normalizeObj<Record<string, Record<string, unknown>>>(
      (wx as Record<string, unknown>).themes,
    );
    const out: Record<string, string> = {};
    Object.entries(nestedThemes).forEach(([k, v]) => {
      if (v && typeof v.html === 'string') {
        out[k] = v.html;
      }
    });
    return out;
  }, [wx]);

  const currentHtml = useMemo(() => {
    return (
      themesHtmlMap[wechatTheme] ||
      wx.wechat_html ||
      wx.inline_html ||
      wx.html ||
      ''
    );
  }, [themesHtmlMap, wechatTheme, wx]);

  const stagesReady = useMemo(() => {
    const rawReady = normalizeObj<Record<string, boolean>>(
      (currentCampaign as Record<string, unknown> | null)?.stages_ready,
    );
    return {
      benchmark:
        Boolean(rawReady.benchmark) ||
        Object.keys(viralDna).length > 0 ||
        Object.keys(evidence).length > 0,
      wechat:
        Boolean(rawReady.wechat) ||
        Boolean(currentHtml) ||
        Object.keys(themesHtmlMap).length > 0,
      douyin: Boolean(rawReady.douyin) || Boolean(dy.video_url),
      bilibili: Boolean(rawReady.bilibili) || Boolean(bili.video_url),
    };
  }, [bili.video_url, currentCampaign, currentHtml, dy.video_url, evidence, themesHtmlMap, viralDna]);

  const candidateTitles = useMemo(() => {
    const rawCandidates =
      (wx as Record<string, unknown>).candidate_titles ??
      normalizeObj<Record<string, unknown>>((wx as Record<string, unknown>).title_ab).candidates ??
      wx.ab_titles ??
      [];
    const arr = Array.isArray(rawCandidates) ? rawCandidates : [];
    return arr.map((item, idx) => {
      if (typeof item === 'string') {
        return {
          title: stripEmojis(item),
          score: 92 - idx * 3,
          style: idx === 0 ? '定量算账主推' : '备选切角',
          isWinner: idx === 0,
        };
      }
      const obj = normalizeObj<Record<string, unknown>>(item);
      const t = stripEmojis(obj.title || '');
      const sc = Number(obj.ctr_score ?? obj.score ?? obj.total_score ?? 90 - idx * 2);
      const winnerTitle = stripEmojis((wx as Record<string, unknown>).winner_title || wx.title || '');
      return {
        title: t,
        score: Number.isFinite(sc) ? Math.round(sc * 10) / 10 : 90,
        style: stripEmojis(obj.style || obj.angle || obj.rationale || `方案 ${idx + 1}`),
        isWinner: Boolean(obj.is_winner) || (Boolean(winnerTitle) && t === winnerTitle) || idx === 0,
      };
    });
  }, [wx]);

  const wxCover900 = useMemo(() => {
    const covers = normalizeObj<Record<string, Record<string, unknown>>>(
      (wx as Record<string, unknown>).covers,
    );
    return String(
      (wx as Record<string, unknown>).cover_900x383_url ||
        covers.headline_900x383?.url ||
        wx.cover_235_url ||
        (wx as Record<string, unknown>).cover_url ||
        '',
    );
  }, [wx]);

  const wxCover383 = useMemo(() => {
    const covers = normalizeObj<Record<string, Record<string, unknown>>>(
      (wx as Record<string, unknown>).covers,
    );
    return String(
      (wx as Record<string, unknown>).cover_383x383_url ||
        covers.share_383x383?.url ||
        (wx as Record<string, unknown>).square_cover_url ||
        wx.cover_1x1_url ||
        '',
    );
  }, [wx]);

  const wxCharts = useMemo(() => {
    const list = (wx as Record<string, unknown>).charts;
    if (!Array.isArray(list)) return [];
    return list.map((item, idx) => {
      const obj = normalizeObj<Record<string, unknown>>(item);
      return {
        key: String(obj.chart_type || `chart-${idx}`),
        chartType: String(obj.chart_type || ''),
        title: stripEmojis(obj.title || (idx === 0 ? '定量对比横评图' : '四步落地流程图')),
        url: String(obj.url || obj.media_url || obj.storage_url || ''),
        width: Number(obj.width || 1200),
        height: Number(obj.height || 675),
      };
    });
  }, [wx]);

  const douyinShots = useMemo(() => {
    const raw = (dy as Record<string, unknown>).shots ?? dy.segments ?? [];
    if (!Array.isArray(raw)) return [];
    return raw.map((item, idx) => {
      const s = normalizeObj<Record<string, unknown>>(item);
      return {
        index: Number(s.shot_index ?? s.scene_index ?? idx + 1),
        role: stripEmojis(s.role || s.badge || s.kind || `镜头 0${idx + 1}`),
        title: stripEmojis(s.title || s.headline || s.visual_title || ''),
        narration: stripEmojis(s.narration || s.text || ''),
        startSec: Number(s.start_sec ?? 0),
        durationSec: Number(s.duration_sec ?? 0),
      };
    });
  }, [dy]);

  const biliChapters = useMemo(() => {
    const raw = Array.isArray(bili.chapters) ? bili.chapters : [];
    return raw.map((ch, idx) => {
      const obj = normalizeObj<Record<string, unknown>>(ch);
      const startSec = Number(obj.start_sec ?? 0);
      return {
        index: idx,
        title: stripEmojis(obj.title || `章节 0${idx + 1}`),
        navLabel: stripEmojis(obj.nav_label || ''),
        question: stripEmojis(obj.question || obj.summary || ''),
        startSec,
        durationSec: Number(obj.duration_sec ?? 0),
        timestamp: formatChapterTimestamp(startSec, obj.timestamp),
      };
    });
  }, [bili.chapters]);

  const handleSelectCampaign = async (idStr: string) => {
    if (!idStr) return;
    const matched = campaigns.find((c) => String(c.id) === idStr);
    if (matched) setCurrentCampaign(matched);
    await hydrateCampaignById(idStr, true);
  };

  const handlePickTrend = (t: TrendItem) => {
    const clean = stripEmojis(t.title);
    setTopic(clean);
    if (t.url) setBenchmarkUrl(t.url);
    const numId = Number(t.id);
    setSelectedTrendId(Number.isFinite(numId) ? numId : undefined);
    setSelectedAihotId(undefined);
    setActiveTopic(clean, {
      source: 'trend',
      id: t.id,
      url: t.url,
      title: clean,
      platform: t.platform,
    });
  };

  const handlePickAihot = (item: AihotItem) => {
    const rawObj = item as unknown as Record<string, unknown>;
    const clean = stripEmojis(item.title || rawObj.zh_title || rawObj.original_title || '');
    if (!clean) return;
    setTopic(clean);
    if (item.url) setBenchmarkUrl(item.url);
    const numId = Number(item.id);
    setSelectedAihotId(Number.isFinite(numId) ? numId : undefined);
    setSelectedTrendId(undefined);
    setActiveTopic(clean, {
      source: 'aihot',
      id: item.id,
      url: item.url,
      title: clean,
    });
  };

  const handleBenchmarkOnly = async () => {
    const cleanTopic = stripEmojis(topic);
    if (!cleanTopic) {
      toast.error('请先输入或选择核心选题');
      return;
    }
    setBusyStage('benchmark');
    try {
      setActiveTopic(cleanTopic, { source: 'custom', title: cleanTopic });
      const res = await api.trinity.benchmark({
        topic_or_trend: cleanTopic,
        topic: cleanTopic,
        trend_id: selectedTrendId,
        aihot_item_id: selectedAihotId,
        benchmark_url: benchmarkUrl.trim() || undefined,
        counter_angle: counterAngle,
      });
      const camp: TrinityCampaign = res?.campaign || res;
      if (camp?.id !== undefined) {
        setCurrentCampaign(camp);
        await loadWorkspace(camp.id);
      }
      toast.success('对标基因拆解与统一定量证据包已生成');
    } catch (err) {
      toast.error(`拆解失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyStage('');
    }
  };

  const handleRunFull = async () => {
    const cleanTopic = stripEmojis(topic || campaignTitle(currentCampaign));
    if (!cleanTopic) {
      toast.error('请先输入或点选一个核心选题');
      return;
    }
    setBusyFull(true);
    try {
      setActiveTopic(cleanTopic, { source: 'custom', title: cleanTopic });
      const res = await api.trinity.runFull({
        topic_or_trend: cleanTopic,
        topic: cleanTopic,
        trend_id: selectedTrendId,
        aihot_item_id: selectedAihotId,
        benchmark_url: benchmarkUrl.trim() || undefined,
        counter_angle: counterAngle,
        bilibili_depth: bilibiliDepth,
      });
      const camp: TrinityCampaign = res?.campaign || res;
      if (camp?.id !== undefined) {
        setCurrentCampaign(camp);
        await Promise.all([loadWorkspace(camp.id), refreshOverview()]);
        setStage('wechat');
      }
      toast.success('一源三端全部交付物生成完毕');
    } catch (err) {
      toast.error(`生成失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyFull(false);
    }
  };

  const handleRegenerateStage = async (target: 'wechat' | 'douyin' | 'bilibili') => {
    if (!currentCampaign?.id) {
      toast.error('请先完成立项或选择一个历史战役');
      return;
    }
    setBusyStage(target);
    try {
      if (target === 'wechat') {
        await api.trinity.wechat(currentCampaign.id, { theme: wechatTheme });
        toast.success('公众号五主题排版与双图表已刷新');
      } else if (target === 'douyin') {
        await api.trinity.douyin(currentCampaign.id, { export_jianying: true });
        toast.success('抖音 9:16 竖屏成片与剪映草稿包已更新');
      } else {
        await api.trinity.bilibiliLong(currentCampaign.id, {
          depth_mode: bilibiliDepth,
          export_jianying: true,
        });
        toast.success('B站 16:9 分章节长视频与字幕工程已更新');
      }
      await hydrateCampaignById(currentCampaign.id, false);
    } catch (err) {
      toast.error(`单端生成失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyStage('');
    }
  };

  const handleSendToOmniCut = async (sourceType: 'trinity_douyin' | 'trinity_bilibili') => {
    if (!currentCampaign?.id) {
      toast.error('请先加载或生成一个一源三端战役');
      return;
    }
    setImportingTarget(sourceType);
    try {
      const res = await api.nle.importSource({
        source_type: sourceType,
        source_id: currentCampaign.id,
        campaign_id: Number(currentCampaign.id) || undefined,
        target: sourceType === 'trinity_bilibili' ? 'bilibili' : 'douyin',
      });
      const proj = res?.project || res;
      const projectId = proj?.id ?? proj?.project_id;
      toast.success('已载入 OmniCut 五轨关键帧时间轴');
      navigateTo('omnicut', projectId ? { project_id: projectId } : null);
    } catch (err) {
      toast.error(`导入时间轴失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setImportingTarget('');
    }
  };

  const handleCopyBiliChapters = async () => {
    const timelineLines = biliChapters
      .map((ch) => `${ch.timestamp} ${ch.title}`)
      .join('\n');
    const descText = stripEmojis(
      (bili as Record<string, unknown>).description_with_chapters ||
        bili.description ||
        (bili as Record<string, unknown>).chapter_timeline_text ||
        timelineLines,
    );
    const finalCopy =
      descText.includes('00:00') || !timelineLines
        ? descText
        : `${descText}\n\n${timelineLines}`.trim();
    await copyPlainText(finalCopy);
    toast.success('已复制 00:00 分段章节简介，粘贴至 B站投稿简介即可自动激活播放器进度条分段');
  };

  const handleSeekBilibili = (startSec: number, idx: number) => {
    setActiveChapterIdx(idx);
    const el = biliVideoRef.current;
    if (el) {
      el.currentTime = Math.max(0, startSec);
      void el.play().catch(() => {
        // user gesture / metadata state safe ignore
      });
    }
  };

  const handleSeekDouyin = (startSec: number) => {
    const el = douyinVideoRef.current;
    if (el) {
      el.currentTime = Math.max(0, startSec);
      void el.play().catch(() => {});
    }
  };

  const comparisonMetrics = useMemo(() => {
    const raw = evidence.comparison_metrics;
    return Array.isArray(raw) ? (raw as Array<Record<string, unknown>>) : [];
  }, [evidence]);

  const sopStepItems = useMemo(() => {
    const dicts = evidence.sop_step_dicts;
    if (Array.isArray(dicts) && dicts.length > 0) {
      return (dicts as Array<Record<string, unknown>>).map((d, idx) => ({
        stepNo: String(d.step_no || `0${idx + 1}`),
        title: stripEmojis(d.title || ''),
        detail: stripEmojis(d.detail || ''),
        deliverable: stripEmojis(d.deliverable || d.tag || ''),
      }));
    }
    const lines = normalizeArray<string>(evidence.sop_steps);
    return lines.map((ln, idx) => ({
      stepNo: `0${idx + 1}`,
      title: stripEmojis(ln.split('：')[0] || `步骤 0${idx + 1}`),
      detail: stripEmojis(ln.split('：').slice(1).join('：') || ln),
      deliverable: '',
    }));
  }, [evidence]);

  const redlines = useMemo(
    () =>
      normalizeArray<string>(
        viralDna.homogenization_redlines ?? viralDna['同质化避坑红线'],
      ).map(stripEmojis),
    [viralDna],
  );

  const controversies = useMemo(
    () =>
      normalizeArray<string>(
        viralDna.comment_controversies ?? viralDna['评论区高频争议'],
      ).map(stripEmojis),
    [viralDna],
  );

  const markdownText = String(
    (wx as Record<string, unknown>).markdown_content || wx.markdown || '',
  );

  return (
    <section id="view-trinity" className="studio-page" aria-label="一源三端创作">
      {/* Top Toolbar */}
      <div className="studio-header">
        <div className="studio-header-main">
          <h1 className="studio-title">
            <Layers size={18} strokeWidth={1.75} />
            <span>一源三端创作</span>
          </h1>
          <p className="studio-subtitle">
            从单一高价值选题与定量证据包出发，按三端阅读与观看物理原生生成公众号深度长文、抖音 9:16 短视频与 B站 16:9 分章节长视频。
          </p>
        </div>

        <Flex gap="2" align="center" wrap="wrap">
          {campaigns.length > 0 ? (
            <Select.Root
              value={currentCampaign ? String(currentCampaign.id) : String(campaigns[0].id)}
              onValueChange={(val) => void handleSelectCampaign(val)}
              size="2"
            >
              <Select.Trigger
                aria-label="选择一源三端战役"
                style={{ minWidth: 230, maxWidth: 320 }}
              />
              <Select.Content position="popper">
                {campaigns.map((c) => {
                  const t = campaignTitle(c) || `战役 #${c.id}`;
                  return (
                    <Select.Item key={String(c.id)} value={String(c.id)}>
                      #{c.id} · {t.slice(0, 26)}
                    </Select.Item>
                  );
                })}
              </Select.Content>
            </Select.Root>
          ) : null}

          <Button
            variant="surface"
            color="gray"
            size="2"
            type="button"
            onClick={() => void loadWorkspace(currentCampaign?.id)}
          >
            <RefreshCw size={14} />
            刷新
          </Button>

          <Button
            size="2"
            type="button"
            disabled={busyFull}
            onClick={() => void handleRunFull()}
            style={{
              backgroundColor: '#18181B',
              color: '#FAFAFA',
              cursor: busyFull ? 'wait' : 'pointer',
            }}
          >
            <Play size={14} />
            {busyFull ? '正在同步生成三端作品...' : '一键生成三端作品'}
          </Button>
        </Flex>
      </div>

      {/* 4-Stage Horizontal Workflow Bar */}
      <div
        role="tablist"
        aria-label="一源三端四阶工作流"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
          gap: 10,
        }}
      >
        {WORKFLOW_STAGES.map((item) => {
          const isActive = stage === item.key;
          const isDone = stagesReady[item.key];
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setStage(item.key)}
              style={{
                appearance: 'none',
                textAlign: 'left',
                padding: '10px 12px',
                borderRadius: 8,
                background: isActive ? '#FFFFFF' : '#F9F9FB',
                border: isActive
                  ? '1px solid #18181B'
                  : '1px solid var(--gray-a5, rgba(15, 23, 42, 0.09))',
                boxShadow: isActive ? '0 1px 3px rgba(15, 23, 42, 0.06)' : 'none',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
                minWidth: 0,
                transition: 'border-color 120ms ease, background-color 120ms ease',
              }}
            >
              <Flex justify="between" align="center" gap="2">
                <Flex align="center" gap="2" style={{ minWidth: 0 }}>
                  <span
                    className="studio-mono"
                    style={{
                      fontSize: 11.5,
                      fontWeight: 600,
                      color: isActive ? '#18181B' : '#64748B',
                    }}
                  >
                    {item.code}
                  </span>
                  <span
                    style={{
                      fontSize: 13.5,
                      fontWeight: 600,
                      color: '#11181C',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {item.label}
                  </span>
                </Flex>
                {isDone ? (
                  <Badge color="green" variant="soft" size="1">
                    <Check size={12} />
                    已就绪
                  </Badge>
                ) : (
                  <Badge color="gray" variant="soft" size="1">
                    待生成
                  </Badge>
                )}
              </Flex>
              <Text size="1" color="gray" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {item.meta}
              </Text>
            </button>
          );
        })}
      </div>

      {/* ===================== STAGE 01: 选题与对标 ===================== */}
      {stage === 'benchmark' ? (
        <Flex direction="column" gap="4">
          <Card size="2">
            <Flex direction="column" gap="3">
              <Flex justify="between" align="center" wrap="wrap" gap="2">
                <Flex align="center" gap="2">
                  <Compass size={16} />
                  <Heading size="3">高热信号点选与差异化切角立项</Heading>
                </Flex>
                {currentCampaign ? (
                  <Badge color="gray" variant="surface" className="studio-mono">
                    当前战役 #{currentCampaign.id} · {fmtDate(currentCampaign.updated_at || currentCampaign.created_at)}
                  </Badge>
                ) : null}
              </Flex>

              {/* Quick-Pick Chips from Live Crawlers & AIHOT */}
              {(trends.length > 0 || aihotItems.length > 0) ? (
                <Flex direction="column" gap="2">
                  <Text size="1" weight="medium" color="gray">
                    实时热榜与 AI 情报源直选（点击自动带入命题与信源链接）
                  </Text>
                  <Flex gap="2" wrap="wrap">
                    {trends.slice(0, 5).map((t) => (
                      <Button
                        key={`trend-${t.id}`}
                        size="1"
                        variant={selectedTrendId === Number(t.id) ? 'solid' : 'surface'}
                        color="gray"
                        type="button"
                        onClick={() => handlePickTrend(t)}
                        style={{ maxWidth: 280 }}
                      >
                        <TrendingUp size={12} />
                        <span
                          style={{
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          [{stripEmojis(t.platform_label || t.platform)}] {stripEmojis(t.title)}
                        </span>
                      </Button>
                    ))}
                    {aihotItems.slice(0, 4).map((item) => {
                      const rawObj = item as unknown as Record<string, unknown>;
                      const label = stripEmojis(
                        item.title || rawObj.zh_title || rawObj.original_title || '',
                      );
                      if (!label) return null;
                      return (
                        <Button
                          key={`ai-${item.id}`}
                          size="1"
                          variant={selectedAihotId === Number(item.id) ? 'solid' : 'surface'}
                          color="gray"
                          type="button"
                          onClick={() => handlePickAihot(item)}
                          style={{ maxWidth: 290 }}
                        >
                          <BookOpen size={12} />
                          <span
                            style={{
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            [AI情报] {label}
                          </span>
                        </Button>
                      );
                    })}
                  </Flex>
                </Flex>
              ) : null}

              <div className="studio-grid-2">
                <Flex direction="column" gap="1">
                  <Text size="1" weight="medium" color="gray">
                    核心创作命题
                  </Text>
                  <TextField.Root
                    id="trinity-topic-input"
                    placeholder="输入研究选题，例如：AI时代一人自媒体如何靠差异化破局"
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                  />
                </Flex>

                <Flex gap="2" align="end">
                  <Flex direction="column" gap="1" style={{ flex: 1 }}>
                    <Text size="1" weight="medium" color="gray">
                      对标文章或视频链接（可选）
                    </Text>
                    <TextField.Root
                      placeholder="https://mp.weixin.qq.com/... 或目标网页 URL"
                      value={benchmarkUrl}
                      onChange={(e) => setBenchmarkUrl(e.target.value)}
                    >
                      <TextField.Slot>
                        <Link2 size={13} />
                      </TextField.Slot>
                    </TextField.Root>
                  </Flex>
                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium" color="gray">
                      B站长片深度
                    </Text>
                    <Select.Root value={bilibiliDepth} onValueChange={setBilibiliDepth}>
                      <Select.Trigger />
                      <Select.Content>
                        <Select.Item value="standard">标准 5 章 (75s+)</Select.Item>
                        <Select.Item value="deep_essay">深度 7 章 (180s+)</Select.Item>
                      </Select.Content>
                    </Select.Root>
                  </Flex>
                </Flex>
              </div>

              {/* 4 Counter-Angle Selection Cards */}
              <Flex direction="column" gap="2">
                <Text size="1" weight="medium" color="gray">
                  反同质化切角选择（决定三端钩子公式、定量图表维度与论证骨架）
                </Text>
                <div className="studio-grid-4">
                  {COUNTER_ANGLE_CARDS.map((card) => {
                    const selected = counterAngle === card.id;
                    return (
                      <button
                        key={card.id}
                        type="button"
                        onClick={() => setCounterAngle(card.id)}
                        style={{
                          appearance: 'none',
                          textAlign: 'left',
                          padding: 12,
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
                        <Flex direction="column" gap="1">
                          <Flex justify="between" align="center" gap="1">
                            <Text size="2" weight="bold" style={{ color: '#11181C' }}>
                              {card.label}
                            </Text>
                            <Badge color={selected ? 'green' : 'gray'} variant="soft" size="1">
                              {selected ? <Check size={11} /> : null}
                              {card.tag}
                            </Badge>
                          </Flex>
                          <Text size="1" color="gray" style={{ lineHeight: 1.5 }}>
                            {card.description}
                          </Text>
                        </Flex>
                        <Text
                          size="1"
                          className="studio-mono"
                          style={{
                            color: '#475569',
                            fontSize: 11,
                            paddingTop: 6,
                            borderTop: '1px dashed rgba(15, 23, 42, 0.08)',
                          }}
                        >
                          {card.formula}
                        </Text>
                      </button>
                    );
                  })}
                </div>
              </Flex>

              <Flex justify="between" align="center" wrap="wrap" gap="2" pt="1">
                <Text size="1" color="gray">
                  支持仅拆解对标基因与定量账本，或一键同步产出公众号、抖音与 B站三端完整工程。
                </Text>
                <Flex gap="2">
                  <Button
                    variant="surface"
                    color="gray"
                    size="2"
                    type="button"
                    disabled={busyStage === 'benchmark' || busyFull}
                    onClick={() => void handleBenchmarkOnly()}
                  >
                    {busyStage === 'benchmark' ? '拆解立项中...' : '仅拆解对标基因'}
                  </Button>
                  <Button
                    size="2"
                    type="button"
                    disabled={busyFull}
                    onClick={() => void handleRunFull()}
                    style={{
                      backgroundColor: '#18181B',
                      color: '#FAFAFA',
                      cursor: busyFull ? 'wait' : 'pointer',
                    }}
                  >
                    <Play size={14} />
                    {busyFull ? '正在生成三端作品...' : '一键生成三端作品'}
                  </Button>
                </Flex>
              </Flex>
            </Flex>
          </Card>

          {/* Benchmark Viral DNA & Unified Evidence Cards */}
          <div className="studio-grid-2">
            <Card size="2">
              <Flex direction="column" gap="3">
                <Flex justify="between" align="center">
                  <Heading size="3">对标爆款基因拆解 (Viral DNA)</Heading>
                  <Badge color="gray" variant="soft">
                    {stripEmojis(
                      viralDna.counter_angle_name ||
                        COUNTER_ANGLE_CARDS.find((c) => c.id === counterAngle)?.label ||
                        '定量拆解',
                    )}
                  </Badge>
                </Flex>

                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: 6,
                    background: '#F9F9FB',
                    border: '1px solid var(--gray-a4, rgba(15, 23, 42, 0.07))',
                  }}
                >
                  <Text size="1" weight="medium" color="gray">
                    黄金 3 秒开场钩子公式
                  </Text>
                  <Text as="p" size="2" weight="medium" style={{ margin: '4px 0 0', color: '#11181C' }}>
                    {stripEmojis(
                      viralDna.hook_formula ||
                        viralDna['爆款钩子公式'] ||
                        '选择选题并点击拆解后，此处生成三端共享的反常识开场锚点。',
                    )}
                  </Text>
                </div>

                <Flex direction="column" gap="1">
                  <Text size="1" weight="medium" color="gray">
                    目标受众情绪锚点
                  </Text>
                  <Text size="2">
                    {stripEmojis(
                      viralDna.core_emotion ||
                        viralDna['核心情绪点'] ||
                        '确定性获得感 · 算清真实投入产出账',
                    )}
                  </Text>
                </Flex>

                {redlines.length > 0 ? (
                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium" color="gray">
                      反同质化避坑红线
                    </Text>
                    <Flex direction="column" gap="1">
                      {redlines.slice(0, 4).map((line, i) => (
                        <Text key={i} size="1" color="gray" style={{ lineHeight: 1.55 }}>
                          · {line}
                        </Text>
                      ))}
                    </Flex>
                  </Flex>
                ) : null}

                {controversies.length > 0 ? (
                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium" color="gray">
                      评论区互动争议钩子
                    </Text>
                    <Flex direction="column" gap="1">
                      {controversies.slice(0, 3).map((line, i) => (
                        <Text key={i} size="1" color="gray" style={{ lineHeight: 1.55 }}>
                          · {line}
                        </Text>
                      ))}
                    </Flex>
                  </Flex>
                ) : null}
              </Flex>
            </Card>

            <Card size="2">
              <Flex direction="column" gap="3">
                <Flex justify="between" align="center">
                  <Heading size="3">统一定量证据包 (Evidence Pack)</Heading>
                  <Badge color="gray" variant="surface" className="studio-mono">
                    {comparisonMetrics.length} 组指标 · {sopStepItems.length} 步 SOP
                  </Badge>
                </Flex>

                <Text size="2" style={{ lineHeight: 1.6, color: '#1E293B' }}>
                  {stripEmojis(
                    evidence.core_thesis ||
                      '同一份定量证据包同步喂给公众号图表长文、抖音 9:16 数据对比卡与 B站 16:9 分屏长视频。',
                  )}
                </Text>

                {comparisonMetrics.length > 0 ? (
                  <div
                    style={{
                      border: '1px solid var(--gray-a5, rgba(15, 23, 42, 0.09))',
                      borderRadius: 6,
                      overflow: 'hidden',
                    }}
                  >
                    {comparisonMetrics.slice(0, 5).map((m, idx) => (
                      <Flex
                        key={idx}
                        justify="between"
                        align="center"
                        gap="2"
                        style={{
                          padding: '7px 10px',
                          fontSize: 12,
                          background: idx % 2 === 0 ? '#FFFFFF' : '#F9F9FB',
                          borderTop:
                            idx === 0
                              ? 'none'
                              : '1px solid var(--gray-a4, rgba(15, 23, 42, 0.06))',
                        }}
                      >
                        <Text size="1" weight="medium" style={{ flex: 1 }}>
                          {stripEmojis(m.label)}
                        </Text>
                        <span className="studio-mono" style={{ color: '#64748B', fontSize: 11.5 }}>
                          {String(m.value_a ?? '')} → {String(m.value_b ?? '')} {stripEmojis(m.unit || '')}
                        </span>
                        <Badge color="green" variant="soft" size="1" className="studio-mono">
                          {stripEmojis(m.delta || '')}
                        </Badge>
                      </Flex>
                    ))}
                  </div>
                ) : null}

                {sopStepItems.length > 0 ? (
                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium" color="gray">
                      四步标准落地流程
                    </Text>
                    <div className="studio-grid-2" style={{ gap: 8 }}>
                      {sopStepItems.slice(0, 4).map((st) => (
                        <div
                          key={st.stepNo}
                          style={{
                            padding: '8px 10px',
                            borderRadius: 6,
                            background: '#F9F9FB',
                            border: '1px solid var(--gray-a4, rgba(15, 23, 42, 0.07))',
                          }}
                        >
                          <Text size="1" weight="bold" className="studio-mono">
                            {st.stepNo} {st.title}
                          </Text>
                          <Text
                            as="p"
                            size="1"
                            color="gray"
                            style={{ margin: '3px 0 0', lineHeight: 1.45 }}
                          >
                            {st.detail.slice(0, 62)}
                          </Text>
                        </div>
                      ))}
                    </div>
                  </Flex>
                ) : null}
              </Flex>
            </Card>
          </div>
        </Flex>
      ) : null}

      {/* ===================== STAGE 02: 公众号长文 ===================== */}
      {stage === 'wechat' ? (
        <Flex direction="column" gap="3">
          <Card size="2">
            <Flex justify="between" align="center" wrap="wrap" gap="3">
              <Flex align="center" gap="3" wrap="wrap">
                <FileText size={16} />
                <Text size="2" weight="bold">
                  五套内联主题即时切换
                </Text>
                <SegmentedControl.Root
                  value={wechatTheme}
                  onValueChange={setWechatTheme}
                  size="1"
                >
                  {WECHAT_THEME_SPECS.map((t) => (
                    <SegmentedControl.Item key={t.id} value={t.id}>
                      {t.label}
                    </SegmentedControl.Item>
                  ))}
                </SegmentedControl.Root>
              </Flex>

              <Flex gap="2" align="center" wrap="wrap">
                {Boolean((wx as Record<string, unknown>).word_count) ? (
                  <Badge color="gray" variant="surface" className="studio-mono">
                    {String((wx as Record<string, unknown>).word_count)} 字 · 约{' '}
                    {String((wx as Record<string, unknown>).reading_minutes || 6)} 分钟深读
                  </Badge>
                ) : null}
                {Boolean((wx as Record<string, unknown>).quality_score) ? (
                  <Badge color="green" variant="soft" className="studio-mono">
                    质检 {String((wx as Record<string, unknown>).quality_score)} 分
                  </Badge>
                ) : null}

                <Button
                  size="2"
                  variant="surface"
                  color="gray"
                  type="button"
                  disabled={busyStage === 'wechat'}
                  onClick={() => void handleRegenerateStage('wechat')}
                >
                  <RefreshCw size={13} />
                  {busyStage === 'wechat' ? '排版渲染中...' : '重新生成长文'}
                </Button>

                <Button
                  size="2"
                  variant="surface"
                  color="gray"
                  type="button"
                  disabled={!markdownText}
                  onClick={() => {
                    void copyPlainText(markdownText).then(() =>
                      toast.success('已复制完整 Markdown 原稿'),
                    );
                  }}
                >
                  <FileCode2 size={13} />
                  复制 Markdown
                </Button>

                <Button
                  size="2"
                  type="button"
                  disabled={!currentHtml}
                  onClick={() => {
                    void copyRichHtml(currentHtml, markdownText).then((mode) =>
                      toast.success(
                        mode === 'rich'
                          ? '已复制微信公众号内联富文本，可直接粘贴至公众号后台编辑器'
                          : '已复制纯文本回退稿件',
                      ),
                    );
                  }}
                  style={{
                    backgroundColor: '#18181B',
                    color: '#FAFAFA',
                    cursor: currentHtml ? 'pointer' : 'not-allowed',
                  }}
                >
                  <Copy size={14} />
                  复制微信富文本
                </Button>
              </Flex>
            </Flex>
          </Card>

          <div className="studio-split-preview">
            {/* Left Column: 3 A/B CTR Titles + Dual Official Covers + Dual Data Charts */}
            <Flex direction="column" gap="3">
              {/* 3 A/B CTR-Scored Candidate Titles */}
              <Card size="2">
                <Flex direction="column" gap="2">
                  <Flex justify="between" align="center">
                    <Heading size="3">标题 A/B 点击率评分候选 (3 组)</Heading>
                    <Badge color="gray" variant="soft">
                      微信搜一搜 & 订阅流 CTR 模型
                    </Badge>
                  </Flex>
                  {candidateTitles.length === 0 ? (
                    <Text size="2" color="gray">
                      生成公众号长文后，此处列出 3 组带点击率评分的候选标题。
                    </Text>
                  ) : (
                    <Flex direction="column" gap="2">
                      {candidateTitles.slice(0, 3).map((cand, idx) => (
                        <Flex
                          key={idx}
                          justify="between"
                          align="center"
                          gap="3"
                          style={{
                            padding: '9px 12px',
                            borderRadius: 6,
                            background: cand.isWinner ? '#F8FAFC' : '#FFFFFF',
                            border: cand.isWinner
                              ? '1px solid #18181B'
                              : '1px solid var(--gray-a5, rgba(15, 23, 42, 0.09))',
                          }}
                        >
                          <Flex direction="column" gap="1" style={{ minWidth: 0, flex: 1 }}>
                            <Flex align="center" gap="2">
                              {cand.isWinner ? (
                                <Badge color="green" variant="soft" size="1">
                                  <Check size={11} />
                                  主推标题
                                </Badge>
                              ) : (
                                <Badge color="gray" variant="surface" size="1">
                                  候选 0{idx + 1}
                                </Badge>
                              )}
                              <Text size="1" color="gray">
                                {cand.style}
                              </Text>
                            </Flex>
                            <Text size="2" weight="medium" style={{ color: '#11181C' }}>
                              {cand.title}
                            </Text>
                          </Flex>

                          <Flex align="center" gap="2" style={{ flexShrink: 0 }}>
                            <Badge color="gray" variant="surface" className="studio-mono">
                              CTR {cand.score}
                            </Badge>
                            <Button
                              size="1"
                              variant="ghost"
                              color="gray"
                              type="button"
                              onClick={() => {
                                void copyPlainText(cand.title).then(() =>
                                  toast.success('标题已复制'),
                                );
                              }}
                            >
                              <Copy size={12} />
                            </Button>
                          </Flex>
                        </Flex>
                      ))}
                    </Flex>
                  )}
                </Flex>
              </Card>

              {/* BOTH Official WeChat Covers: 900x383 + 383x383 */}
              <Card size="2">
                <Flex direction="column" gap="3">
                  <Flex justify="between" align="center">
                    <Flex align="center" gap="2">
                      <ImageIcon size={15} />
                      <Heading size="3">微信公众号官方双尺寸封面</Heading>
                    </Flex>
                    <Text size="1" color="gray" className="studio-mono">
                      900×383 (2.35:1) + 383×383 (1:1)
                    </Text>
                  </Flex>

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'minmax(0, 2.1fr) minmax(0, 1fr)',
                      gap: 12,
                      alignItems: 'start',
                    }}
                  >
                    <Flex direction="column" gap="1">
                      <Flex justify="between" align="center">
                        <Text size="1" weight="medium" color="gray">
                          头条大图封面 (900×383)
                        </Text>
                        {wxCover900 ? (
                          <a
                            href={safeUrl(wxCover900)}
                            download="wechat_cover_900x383.png"
                            style={{ fontSize: 11.5, color: '#475569', textDecoration: 'none' }}
                          >
                            下载 PNG
                          </a>
                        ) : null}
                      </Flex>
                      {wxCover900 ? (
                        <img
                          src={safeUrl(wxCover900)}
                          alt="微信公众号 900x383 头条封面"
                          style={{
                            width: '100%',
                            aspectRatio: '900 / 383',
                            objectFit: 'cover',
                            borderRadius: 6,
                            border: '1px solid var(--gray-a5, rgba(15, 23, 42, 0.1))',
                          }}
                        />
                      ) : (
                        <div
                          style={{
                            aspectRatio: '900 / 383',
                            borderRadius: 6,
                            background: '#F9F9FB',
                            border: '1px dashed var(--gray-a5)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: 12,
                            color: '#64748B',
                          }}
                        >
                          900×383 待渲染
                        </div>
                      )}
                    </Flex>

                    <Flex direction="column" gap="1">
                      <Flex justify="between" align="center">
                        <Text size="1" weight="medium" color="gray">
                          转发分享方图 (383×383)
                        </Text>
                        {wxCover383 ? (
                          <a
                            href={safeUrl(wxCover383)}
                            download="wechat_cover_383x383.png"
                            style={{ fontSize: 11.5, color: '#475569', textDecoration: 'none' }}
                          >
                            下载 PNG
                          </a>
                        ) : null}
                      </Flex>
                      {wxCover383 ? (
                        <img
                          src={safeUrl(wxCover383)}
                          alt="微信公众号 383x383 转发方图"
                          style={{
                            width: '100%',
                            aspectRatio: '1 / 1',
                            objectFit: 'cover',
                            borderRadius: 6,
                            border: '1px solid var(--gray-a5, rgba(15, 23, 42, 0.1))',
                          }}
                        />
                      ) : (
                        <div
                          style={{
                            aspectRatio: '1 / 1',
                            borderRadius: 6,
                            background: '#F9F9FB',
                            border: '1px dashed var(--gray-a5)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: 12,
                            color: '#64748B',
                          }}
                        >
                          383×383 待渲染
                        </div>
                      )}
                    </Flex>
                  </div>
                </Flex>
              </Card>

              {/* BOTH Embedded Data Charts */}
              <Card size="2">
                <Flex direction="column" gap="3">
                  <Flex justify="between" align="center">
                    <Flex align="center" gap="2">
                      <BarChart3 size={15} />
                      <Heading size="3">随文内嵌高分辨率数据图表 ({wxCharts.length})</Heading>
                    </Flex>
                    <Text size="1" color="gray">
                      已自动内联进公众号 HTML 正文
                    </Text>
                  </Flex>

                  {wxCharts.length === 0 ? (
                    <Text size="2" color="gray">
                      生成长文后自动合成定量对比条形图与四步 SOP 流程图。
                    </Text>
                  ) : (
                    <div className="studio-grid-2">
                      {wxCharts.map((chart) => (
                        <div
                          key={chart.key}
                          style={{
                            border: '1px solid var(--gray-a5, rgba(15, 23, 42, 0.09))',
                            borderRadius: 6,
                            padding: 8,
                            background: '#F9F9FB',
                          }}
                        >
                          <Flex justify="between" align="center" mb="1">
                            <Text
                              size="1"
                              weight="medium"
                              style={{
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {chart.title}
                            </Text>
                            <Badge color="gray" variant="surface" size="1" className="studio-mono">
                              {chart.width}×{chart.height}
                            </Badge>
                          </Flex>
                          {chart.url ? (
                            <img
                              src={safeUrl(chart.url)}
                              alt={chart.title}
                              style={{
                                width: '100%',
                                height: 'auto',
                                borderRadius: 4,
                                display: 'block',
                                border: '1px solid rgba(15, 23, 42, 0.06)',
                              }}
                            />
                          ) : null}
                        </div>
                      ))}
                    </div>
                  )}
                </Flex>
              </Card>
            </Flex>

            {/* Right Column: Realistic 375px WeChat Device Preview */}
            <div className="wechat-device-frame">
              <div className="wechat-device-statusbar">
                <span>
                  公众号真机排版 ·{' '}
                  {WECHAT_THEME_SPECS.find((t) => t.id === wechatTheme)?.label || wechatTheme}
                </span>
                <span className="studio-mono">375px · #js_content</span>
              </div>
              <div
                className="wechat-device-preview"
                dangerouslySetInnerHTML={{
                  __html:
                    currentHtml ||
                    '<p style="color:#64748b;font-size:13.5px;">点击上方「一键生成三端作品」或「重新生成长文」，此处实时预览 375px 微信公众号内联 CSS 稿件。</p>',
                }}
              />
            </div>
          </div>
        </Flex>
      ) : null}

      {/* ===================== STAGE 03: 抖音短视频 ===================== */}
      {stage === 'douyin' ? (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '336px minmax(0, 1fr)',
            gap: 18,
            alignItems: 'start',
          }}
        >
          {/* Left Column: 9:16 Vertical Phone Player + Safe-Zone Guide Overlay */}
          <Card size="2">
            <Flex direction="column" gap="3">
              <Flex justify="between" align="center" gap="2">
                <Flex align="center" gap="2">
                  <Smartphone size={15} />
                  <Text size="2" weight="bold">
                    9:16 竖屏成片预览
                  </Text>
                </Flex>
                <Badge color="gray" variant="surface" className="studio-mono">
                  {fmtDuration(dy.duration_sec)}
                </Badge>
              </Flex>

              <Flex
                justify="between"
                align="center"
                style={{
                  padding: '6px 10px',
                  borderRadius: 6,
                  background: '#F9F9FB',
                  border: '1px solid var(--gray-a4, rgba(15, 23, 42, 0.07))',
                }}
              >
                <Flex align="center" gap="2">
                  <ShieldCheck size={14} color="#18181B" />
                  <Text size="1" weight="medium">
                    抖音 UI 安全区参考线
                  </Text>
                </Flex>
                <Switch
                  size="1"
                  checked={showDouyinSafeZone}
                  onCheckedChange={setShowDouyinSafeZone}
                  aria-label="抖音 UI 安全区参考线"
                />
              </Flex>

              {/* 9:16 Vertical Video Viewport with Safe-Zone Overlay */}
              <div
                style={{
                  width: '100%',
                  maxWidth: 304,
                  margin: '0 auto',
                  aspectRatio: '9 / 16',
                  borderRadius: 14,
                  overflow: 'hidden',
                  position: 'relative',
                  background: '#090B0E',
                  border: '1px solid rgba(15, 23, 42, 0.16)',
                }}
              >
                {dy.video_url ? (
                  <video
                    ref={douyinVideoRef}
                    src={safeUrl(dy.video_url)}
                    poster={dy.cover_url ? safeUrl(dy.cover_url) : undefined}
                    controls
                    preload="metadata"
                    style={{
                      width: '100%',
                      height: '100%',
                      objectFit: 'contain',
                      display: 'block',
                      background: '#090B0E',
                    }}
                  />
                ) : (
                  <Flex
                    direction="column"
                    align="center"
                    justify="center"
                    gap="2"
                    style={{ height: '100%', padding: 20, color: '#94A3B8', textAlign: 'center' }}
                  >
                    <Smartphone size={24} />
                    <Text size="2" style={{ color: '#CBD5E1' }}>
                      尚未生成抖音 9:16 视频
                    </Text>
                  </Flex>
                )}

                {showDouyinSafeZone ? (
                  <div
                    aria-label="抖音安全区参考图层"
                    style={{
                      position: 'absolute',
                      inset: 0,
                      pointerEvents: 'none',
                    }}
                  >
                    {/* Right 14% Action-Rail Avoidance Guide */}
                    <div
                      style={{
                        position: 'absolute',
                        top: '18%',
                        right: 0,
                        width: '14%',
                        bottom: '20%',
                        background: 'rgba(245, 158, 11, 0.14)',
                        borderLeft: '1px dashed rgba(245, 158, 11, 0.85)',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'space-around',
                        padding: '12px 2px',
                      }}
                    >
                      <span
                        className="studio-mono"
                        style={{
                          writingMode: 'vertical-rl',
                          fontSize: 9.5,
                          color: '#FDE68A',
                          letterSpacing: '0.04em',
                          textShadow: '0 1px 2px rgba(0,0,0,0.85)',
                        }}
                      >
                        右侧14%互动栏避让
                      </span>
                    </div>

                    {/* Subtitle y=66% Golden Safe Baseline */}
                    <div
                      style={{
                        position: 'absolute',
                        top: '66%',
                        left: '4%',
                        right: '15%',
                        borderTop: '1px dashed rgba(16, 185, 129, 0.9)',
                        paddingTop: 2,
                      }}
                    >
                      <span
                        className="studio-mono"
                        style={{
                          fontSize: 9.5,
                          color: '#A7F3D0',
                          background: 'rgba(9, 11, 14, 0.72)',
                          padding: '1px 5px',
                          borderRadius: 3,
                        }}
                      >
                        y=66% 字幕安全线 (≤11字)
                      </span>
                    </div>

                    {/* Bottom 20% Account & Caption Avoidance Guide */}
                    <div
                      style={{
                        position: 'absolute',
                        left: 0,
                        right: 0,
                        bottom: 0,
                        height: '20%',
                        background: 'rgba(239, 68, 68, 0.14)',
                        borderTop: '1px dashed rgba(239, 68, 68, 0.85)',
                        padding: '6px 10px',
                        display: 'flex',
                        alignItems: 'flex-start',
                        justifyContent: 'space-between',
                      }}
                    >
                      <span
                        className="studio-mono"
                        style={{
                          fontSize: 9.5,
                          color: '#FECACA',
                          background: 'rgba(9, 11, 14, 0.72)',
                          padding: '1px 5px',
                          borderRadius: 3,
                        }}
                      >
                        底部 20% 文案与标题遮挡禁区
                      </span>
                    </div>
                  </div>
                ) : null}
              </div>
            </Flex>
          </Card>

          {/* Right Column: OmniCut Handoff + JianYing Draft + 8-Shot Storyboard + 1080x1440 Cover & Caption */}
          <Flex direction="column" gap="3">
            <Card size="2">
              <Flex justify="between" align="center" wrap="wrap" gap="2">
                <Flex direction="column" gap="1">
                  <Heading size="3">
                    {stripEmojis(dy.title || campaignTitle(currentCampaign) || '抖音 9:16 竖屏工程')}
                  </Heading>
                  <Text size="1" color="gray" className="studio-mono">
                    720×1280 · H.264/AAC · {douyinShots.length || 8} 镜快切 · 右14%/底20%零遮挡校验
                  </Text>
                </Flex>

                <Flex gap="2" wrap="wrap">
                  <Button
                    size="2"
                    variant="surface"
                    color="gray"
                    type="button"
                    disabled={busyStage === 'douyin'}
                    onClick={() => void handleRegenerateStage('douyin')}
                  >
                    <RefreshCw size={13} />
                    {busyStage === 'douyin' ? '渲染中...' : '重新生成'}
                  </Button>

                  {dy.jianying_zip_url ? (
                    <Button
                      size="2"
                      variant="surface"
                      color="gray"
                      type="button"
                      onClick={() =>
                        void getRuntime()
                          .installJianyingDraft({
                            zipUrl: String(dy.jianying_zip_url),
                            zipPath: String((dy as Record<string, unknown>).jianying_zip_path || ''),
                            projectTitle: stripEmojis(dy.title || 'Douyin_9x16_Draft'),
                          })
                          .then(() => toast.success('已触发 9:16 剪映专业版多轨草稿包导出'))
                      }
                    >
                      <Download size={14} />
                      下载 9:16 剪映草稿 (.zip)
                    </Button>
                  ) : null}

                  <Button
                    size="2"
                    type="button"
                    disabled={importingTarget === 'trinity_douyin'}
                    onClick={() => void handleSendToOmniCut('trinity_douyin')}
                    style={{
                      backgroundColor: '#18181B',
                      color: '#FAFAFA',
                      cursor: importingTarget === 'trinity_douyin' ? 'wait' : 'pointer',
                    }}
                  >
                    <Scissors size={14} />
                    {importingTarget === 'trinity_douyin' ? '正在载入轨道...' : '送入时间轴精剪'}
                  </Button>
                </Flex>
              </Flex>
            </Card>

            {/* 8-Shot Storyboard List */}
            <Card size="2">
              <Flex direction="column" gap="2">
                <Flex justify="between" align="center">
                  <Heading size="3">8 镜快切分镜表（点击镜头跳转播放进度）</Heading>
                  <Badge color="gray" variant="soft" className="studio-mono">
                    {douyinShots.length} 镜头
                  </Badge>
                </Flex>

                {douyinShots.length === 0 ? (
                  <Text size="2" color="gray">
                    生成抖音成片后，此处列出 0-2.8s 钩子卡、实拍 B-Roll、数据横评卡与评论区钩子尾卡。
                  </Text>
                ) : (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                      gap: 8,
                    }}
                  >
                    {douyinShots.map((shot) => (
                      <button
                        key={shot.index}
                        type="button"
                        onClick={() => handleSeekDouyin(shot.startSec)}
                        style={{
                          appearance: 'none',
                          textAlign: 'left',
                          padding: '9px 11px',
                          borderRadius: 6,
                          background: '#F9F9FB',
                          border: '1px solid var(--gray-a5, rgba(15, 23, 42, 0.08))',
                          cursor: 'pointer',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 4,
                        }}
                      >
                        <Flex justify="between" align="center" gap="2">
                          <Flex align="center" gap="2">
                            <span
                              className="studio-mono"
                              style={{ fontSize: 11, fontWeight: 700, color: '#18181B' }}
                            >
                              #{String(shot.index).padStart(2, '0')}
                            </span>
                            <Badge color="gray" variant="surface" size="1">
                              {shot.role}
                            </Badge>
                          </Flex>
                          <span className="studio-mono" style={{ fontSize: 11, color: '#64748B' }}>
                            {formatChapterTimestamp(shot.startSec)} · {shot.durationSec.toFixed(1)}s
                          </span>
                        </Flex>
                        <Text size="1" weight="bold" style={{ color: '#11181C' }}>
                          {shot.title}
                        </Text>
                        <Text size="1" color="gray" style={{ lineHeight: 1.45 }}>
                          {shot.narration}
                        </Text>
                      </button>
                    ))}
                  </div>
                )}
              </Flex>
            </Card>

            {/* 1080x1440 Cover + Caption & Hashtags */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '170px minmax(0, 1fr)',
                gap: 14,
                alignItems: 'start',
              }}
            >
              <Card size="2">
                <Flex direction="column" gap="2">
                  <Text size="1" weight="medium" color="gray">
                    1080×1440 竖版封面
                  </Text>
                  {dy.cover_url ? (
                    <img
                      src={safeUrl(dy.cover_url)}
                      alt="抖音 1080x1440 封面"
                      style={{
                        width: '100%',
                        aspectRatio: '3 / 4',
                        objectFit: 'cover',
                        borderRadius: 6,
                        border: '1px solid var(--gray-a5)',
                      }}
                    />
                  ) : (
                    <div
                      style={{
                        aspectRatio: '3 / 4',
                        borderRadius: 6,
                        background: '#F9F9FB',
                        border: '1px dashed var(--gray-a5)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 11.5,
                        color: '#64748B',
                      }}
                    >
                      1080×1440
                    </div>
                  )}
                </Flex>
              </Card>

              <Card size="2">
                <Flex direction="column" gap="2">
                  <Flex justify="between" align="center">
                    <Flex align="center" gap="2">
                      <Hash size={14} />
                      <Heading size="3">发布文案、话题标签与置顶评论</Heading>
                    </Flex>
                    <Button
                      size="1"
                      variant="surface"
                      color="gray"
                      type="button"
                      onClick={() => {
                        const textToCopy = stripEmojis(
                          (dy as Record<string, unknown>).caption_with_hashtags ||
                            `${dy.caption || ''} ${(dy.hashtags || []).join(' ')}`,
                        );
                        void copyPlainText(textToCopy).then(() =>
                          toast.success('已复制抖音发布文案与话题标签'),
                        );
                      }}
                    >
                      <Copy size={12} />
                      一键复制文案
                    </Button>
                  </Flex>

                  <TextArea
                    rows={4}
                    readOnly
                    value={stripEmojis(
                      (dy as Record<string, unknown>).caption_with_hashtags ||
                        dy.caption ||
                        '生成抖音成片后自动合成发布文案与垂类话题标签。',
                    )}
                  />

                  {Boolean((dy as Record<string, unknown>).pinned_comment) ? (
                    <Flex justify="between" align="center" gap="2">
                      <Text size="1" color="gray">
                        置顶评论钩子：{stripEmojis((dy as Record<string, unknown>).pinned_comment)}
                      </Text>
                      <Button
                        size="1"
                        variant="ghost"
                        color="gray"
                        type="button"
                        onClick={() => {
                          void copyPlainText(
                            stripEmojis((dy as Record<string, unknown>).pinned_comment),
                          ).then(() => toast.success('置顶评论引导语已复制'));
                        }}
                      >
                        复制置顶语
                      </Button>
                    </Flex>
                  ) : null}
                </Flex>
              </Card>
            </div>
          </Flex>
        </div>
      ) : null}

      {/* ===================== STAGE 04: B站长视频 ===================== */}
      {stage === 'bilibili' ? (
        <Flex direction="column" gap="3">
          {/* Top Action Bar */}
          <Card size="2">
            <Flex justify="between" align="center" wrap="wrap" gap="2">
              <Flex direction="column" gap="1">
                <Flex align="center" gap="2">
                  <Tv size={16} />
                  <Heading size="3">
                    {stripEmojis(
                      bili.title || campaignTitle(currentCampaign) || 'B站 16:9 分章节深度长视频',
                    )}
                  </Heading>
                </Flex>
                <Text size="1" color="gray" className="studio-mono">
                  1280×720 16:9 · 时长 {fmtDuration(bili.duration_sec)} · {biliChapters.length} 个分段章节 · 阿泽 × 知夏双视角主讲
                </Text>
              </Flex>

              <Flex gap="2" wrap="wrap">
                <Button
                  size="2"
                  variant="surface"
                  color="gray"
                  type="button"
                  disabled={busyStage === 'bilibili'}
                  onClick={() => void handleRegenerateStage('bilibili')}
                >
                  <RefreshCw size={13} />
                  {busyStage === 'bilibili' ? '合成中...' : '重新生成'}
                </Button>

                <Button
                  size="2"
                  variant="surface"
                  color="gray"
                  type="button"
                  onClick={() => void handleCopyBiliChapters()}
                >
                  <Copy size={13} />
                  一键复制 00:00 分段章节简介
                </Button>

                {Boolean((bili as Record<string, unknown>).jianying_zip_url) ? (
                  <Button
                    size="2"
                    variant="surface"
                    color="gray"
                    type="button"
                    onClick={() =>
                      void getRuntime()
                        .installJianyingDraft({
                          zipUrl: String((bili as Record<string, unknown>).jianying_zip_url),
                          zipPath: String((bili as Record<string, unknown>).jianying_zip_path || ''),
                          projectTitle: stripEmojis(bili.title || 'Bilibili_16x9_Draft'),
                        })
                        .then(() => toast.success('已触发 16:9 剪映专业版多轨草稿包导出'))
                    }
                  >
                    <Download size={14} />
                    16:9 剪映草稿 (.zip)
                  </Button>
                ) : null}

                <Button
                  size="2"
                  type="button"
                  disabled={importingTarget === 'trinity_bilibili'}
                  onClick={() => void handleSendToOmniCut('trinity_bilibili')}
                  style={{
                    backgroundColor: '#18181B',
                    color: '#FAFAFA',
                    cursor: importingTarget === 'trinity_bilibili' ? 'wait' : 'pointer',
                  }}
                >
                  <Film size={14} />
                  {importingTarget === 'trinity_bilibili' ? '正在载入轨道...' : '送入时间轴精剪'}
                </Button>
              </Flex>
            </Flex>
          </Card>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 1.55fr) minmax(0, 1fr)',
              gap: 16,
              alignItems: 'start',
            }}
          >
            {/* Left: 16:9 Widescreen Video Player + Clickable Chapter Timestamp Buttons */}
            <Card size="2">
              <Flex direction="column" gap="3">
                <div
                  style={{
                    width: '100%',
                    aspectRatio: '16 / 9',
                    borderRadius: 10,
                    overflow: 'hidden',
                    background: '#090B0E',
                    border: '1px solid rgba(15, 23, 42, 0.14)',
                  }}
                >
                  {bili.video_url ? (
                    <video
                      ref={biliVideoRef}
                      src={safeUrl(bili.video_url)}
                      poster={bili.cover_url ? safeUrl(bili.cover_url) : undefined}
                      controls
                      preload="metadata"
                      style={{
                        width: '100%',
                        height: '100%',
                        display: 'block',
                        objectFit: 'contain',
                      }}
                    />
                  ) : (
                    <Flex
                      direction="column"
                      align="center"
                      justify="center"
                      gap="2"
                      style={{ height: '100%', color: '#94A3B8' }}
                    >
                      <Tv size={26} />
                      <Text size="2" style={{ color: '#CBD5E1' }}>
                        尚未生成 B站 16:9 长视频
                      </Text>
                    </Flex>
                  )}
                </div>

                {/* Clickable Chapter Timestamp Bar */}
                <Flex direction="column" gap="2">
                  <Flex justify="between" align="center">
                    <Flex align="center" gap="2">
                      <Clock size={14} />
                      <Text size="2" weight="bold">
                        分段章节时间码直达（点击时间码定位播放器进度）
                      </Text>
                    </Flex>
                    <Text size="1" color="gray" className="studio-mono">
                      currentTime 精准跳转
                    </Text>
                  </Flex>

                  {biliChapters.length === 0 ? (
                    <Text size="2" color="gray">
                      生成长视频后，此处展示可点击跳转的分段章节导航。
                    </Text>
                  ) : (
                    <Flex direction="column" gap="1">
                      {biliChapters.map((ch) => {
                        const isCurrent = activeChapterIdx === ch.index;
                        return (
                          <button
                            key={ch.index}
                            type="button"
                            onClick={() => handleSeekBilibili(ch.startSec, ch.index)}
                            style={{
                              appearance: 'none',
                              textAlign: 'left',
                              padding: '8px 10px',
                              borderRadius: 6,
                              background: isCurrent ? '#F8FAFC' : '#FFFFFF',
                              border: isCurrent
                                ? '1px solid #18181B'
                                : '1px solid var(--gray-a5, rgba(15, 23, 42, 0.08))',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 10,
                            }}
                          >
                            <Flex align="center" gap="2" style={{ minWidth: 0 }}>
                              <Badge
                                color={isCurrent ? 'green' : 'gray'}
                                variant="soft"
                                className="studio-mono"
                              >
                                {ch.timestamp}
                              </Badge>
                              <Text
                                size="2"
                                weight="medium"
                                style={{
                                  color: '#11181C',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {ch.title}
                              </Text>
                            </Flex>
                            <span
                              className="studio-mono"
                              style={{ fontSize: 11, color: '#64748B', flexShrink: 0 }}
                            >
                              {fmtDuration(ch.durationSec)}
                            </span>
                          </button>
                        );
                      })}
                    </Flex>
                  )}
                </Flex>
              </Flex>
            </Card>

            {/* Right: 1146x717 Official Cover + .bcc/.srt Downloads + Chapter Description */}
            <Flex direction="column" gap="3">
              <Card size="2">
                <Flex direction="column" gap="2">
                  <Flex justify="between" align="center">
                    <Heading size="3">B站官方推荐封面 (1146×717)</Heading>
                    {bili.cover_url ? (
                      <a
                        href={safeUrl(bili.cover_url)}
                        download="bilibili_cover_1146x717.png"
                        style={{
                          fontSize: 12,
                          color: '#475569',
                          textDecoration: 'none',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                        }}
                      >
                        下载封面 <ExternalLink size={12} />
                      </a>
                    ) : null}
                  </Flex>
                  {bili.cover_url ? (
                    <img
                      src={safeUrl(bili.cover_url)}
                      alt="B站 1146x717 封面"
                      style={{
                        width: '100%',
                        aspectRatio: '1146 / 717',
                        objectFit: 'cover',
                        borderRadius: 6,
                        border: '1px solid var(--gray-a5)',
                      }}
                    />
                  ) : (
                    <div
                      style={{
                        aspectRatio: '1146 / 717',
                        borderRadius: 6,
                        background: '#F9F9FB',
                        border: '1px dashed var(--gray-a5)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 12,
                        color: '#64748B',
                      }}
                    >
                      1146×717 封面待生成
                    </div>
                  )}
                </Flex>
              </Card>

              <Card size="2">
                <Flex direction="column" gap="3">
                  <Heading size="3">外挂字幕与剪映工程附件</Heading>
                  <Flex gap="2" wrap="wrap">
                    {Boolean((bili as Record<string, unknown>).bcc_url) ? (
                      <Button asChild size="1" variant="surface" color="gray">
                        <a
                          href={safeUrl((bili as Record<string, unknown>).bcc_url)}
                          download="bilibili_subtitles.bcc"
                        >
                          <Download size={12} />
                          下载 B站 .bcc 字幕
                        </a>
                      </Button>
                    ) : null}
                    {Boolean((bili as Record<string, unknown>).srt_url) ? (
                      <Button asChild size="1" variant="surface" color="gray">
                        <a
                          href={safeUrl((bili as Record<string, unknown>).srt_url)}
                          download="bilibili_subtitles.srt"
                        >
                          <Download size={12} />
                          下载通用 .srt 字幕
                        </a>
                      </Button>
                    ) : null}
                    {Boolean((bili as Record<string, unknown>).jianying_zip_url) ? (
                      <Button asChild size="1" variant="surface" color="gray">
                        <a
                          href={safeUrl((bili as Record<string, unknown>).jianying_zip_url)}
                          download="bilibili_16x9_jianying.zip"
                        >
                          <Download size={12} />
                          下载 16:9 剪映 .zip
                        </a>
                      </Button>
                    ) : null}
                  </Flex>

                  <Separator size="4" />

                  <Flex justify="between" align="center">
                    <Text size="1" weight="medium" color="gray">
                      00:00 分段章节投稿简介
                    </Text>
                    <Button
                      size="1"
                      variant="ghost"
                      color="gray"
                      type="button"
                      onClick={() => void handleCopyBiliChapters()}
                    >
                      <Copy size={12} />
                      复制简介
                    </Button>
                  </Flex>

                  <TextArea
                    rows={7}
                    readOnly
                    className="studio-mono"
                    value={stripEmojis(
                      (bili as Record<string, unknown>).description_with_chapters ||
                        bili.description ||
                        biliChapters.map((c) => `${c.timestamp} ${c.title}`).join('\n') ||
                        '生成长视频后自动输出带 00:00 时间轴的 B站投稿简介。',
                    )}
                  />

                  {(bili.tags || []).length > 0 ? (
                    <Flex gap="1" wrap="wrap">
                      {(bili.tags || []).map((tag, idx) => (
                        <Badge key={idx} color="gray" variant="surface" size="1">
                          #{stripEmojis(tag)}
                        </Badge>
                      ))}
                    </Flex>
                  ) : null}
                </Flex>
              </Card>
            </Flex>
          </div>
        </Flex>
      ) : null}
    </section>
  );
}

export default TrinityPage;
