import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Select, Switch, Text } from '@radix-ui/themes';
import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  Check,
  Clock,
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
  Sparkles,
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
  WechatThemeSpec,
} from '@/types/models';

type TrinityStageKey = 'benchmark' | 'wechat' | 'douyin' | 'bilibili';

interface CounterAngleSpec {
  id: 'roi_teardown' | 'counter_consensus' | 'pitfall_sop' | 'macro_demystify';
  label: string;
  tag: string;
  description: string;
  formula: string;
}

interface SwatchThemeItem {
  id: string;
  name: string;
  primary: string;
  engine: string;
  dark_mode?: boolean;
}

const COUNTER_ANGLE_CARDS: CounterAngleSpec[] = [
  {
    id: 'roi_teardown',
    label: '真实算账实测',
    tag: '定量账本',
    description: '将抽象概念折算为交付工时、边际成本与长尾复利倍数，用一手实测数据替代空洞形容词。',
    formula: '传统跟风耗时 7.5h -> 证据流耗时降 78% · 复利 4x',
  },
  {
    id: 'counter_consensus',
    label: '反共识深扒',
    tag: '认知破壁',
    description: '拒绝复读全网通稿，直指多数跟风者忽略的隐性门槛、幸存者偏差与真实胜率边界。',
    formula: '表层参数 A 并非关键 -> 隐性变量 B 决定真实胜率',
  },
  {
    id: 'pitfall_sop',
    label: '一线踩坑SOP',
    tag: '四步闭环',
    description: '先拆解 3 个高频损耗隐形大坑，再交付一套当晚即可按步骤落地的 4 步标准作业清单。',
    formula: '复盘 3 个高损耗误区 -> 4 步可复制 SOP 与验收门禁',
  },
  {
    id: 'macro_demystify',
    label: '降维全景科普',
    tag: '通俗透彻',
    description: '剥离晦涩行业黑话，用生活化参照系与全景坐标图让受众 5 分钟看透底层运行机制。',
    formula: '零术语门槛 + 具象参照 -> 建立底层机制与行动坐标',
  },
];

const DEFAULT_14_WECHAT_THEMES: SwatchThemeItem[] = [
  { id: 'wenyan_orangeheart', name: '文颜·橙心', primary: '#EF7060', engine: '@wenyan-md/core' },
  { id: 'wenyan_lapis', name: '文颜·青金石', primary: '#386797', engine: '@wenyan-md/core' },
  { id: 'wenyan_pie', name: '文颜·少数派', primary: '#D7191A', engine: '@wenyan-md/core' },
  { id: 'wenyan_phycat', name: '文颜·猫薄荷', primary: '#16A085', engine: '@wenyan-md/core' },
  { id: 'wenyan_maize', name: '文颜·柔和麦黄', primary: '#D49B35', engine: '@wenyan-md/core' },
  { id: 'wenyan_rainbow', name: '文颜·清新彩虹', primary: '#6366F1', engine: '@wenyan-md/core' },
  { id: 'vermilion_editorial', name: '朱砂刊首', primary: '#E34D1C', engine: 'doocs/md' },
  { id: 'emerald_biz', name: '翡翠商参', primary: '#1D8559', engine: 'doocs/md' },
  { id: 'warm_essay', name: '暖纸随笔', primary: '#9A5B32', engine: 'doocs/md' },
  { id: 'swiss_minimal', name: '瑞士极简', primary: '#111317', engine: 'doocs/md' },
  { id: 'midnight_tech', name: '午夜极客', primary: '#38BDF8', engine: 'doocs/md', dark_mode: true },
  { id: 'ocean_brief', name: '深海简报', primary: '#0F5B8E', engine: 'doocs/md' },
  { id: 'bamboo_note', name: '竹青手记', primary: '#3E6B4F', engine: 'doocs/md' },
  { id: 'amber_journal', name: '琥珀日志', primary: '#C27803', engine: 'doocs/md' },
];

const TRINITY_BUILTIN_THEME_META: Record<string, SwatchThemeItem> = {
  tech_insider: { id: 'tech_insider', name: '极客深潜', primary: '#1E5EFF', engine: 'trinity-inline' },
  business_brief: { id: 'business_brief', name: '商业内参', primary: '#146C4E', engine: 'trinity-inline' },
  warm_editorial: { id: 'warm_editorial', name: '温润人文', primary: '#C84B31', engine: 'trinity-inline' },
};

const WORKFLOW_STAGES: Array<{
  key: TrinityStageKey;
  code: string;
  label: string;
}> = [
  { key: 'benchmark', code: '01', label: '热点与反同质化立项' },
  { key: 'wechat', code: '02', label: '公众号深度长文' },
  { key: 'douyin', code: '03', label: '抖音 9:16 短视频' },
  { key: 'bilibili', code: '04', label: 'B站 16:9 分章长片' },
];

const STUDIO_STAGE_MAT_STYLE: React.CSSProperties = {
  borderRadius: 16,
  padding: 24,
  backgroundColor: '#F3F4F6',
  backgroundImage: 'radial-gradient(rgba(15, 23, 42, 0.085) 1px, transparent 1px)',
  backgroundSize: '16px 16px',
  boxShadow: 'inset 0 1px 2px rgba(15, 23, 42, 0.04), 0 0 0 1px rgba(15, 23, 42, 0.05)',
};

const CLEAN_PANEL_STYLE: React.CSSProperties = {
  background: '#FFFFFF',
  borderRadius: 14,
  padding: '18px 20px',
  boxShadow: '0 1px 3px rgba(15, 23, 42, 0.03), 0 0 0 1px rgba(15, 23, 42, 0.065)',
  minWidth: 0,
};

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
  const syncVersion = useStudioStore((s) => s.syncVersion);
  const setActiveTopic = useStudioStore((s) => s.setActiveTopic);
  const setActiveCampaignId = useStudioStore((s) => s.setActiveCampaignId);
  const setActiveArticleId = useStudioStore((s) => s.setActiveArticleId);
  const navigateTo = useStudioStore((s) => s.navigateTo);
  const refreshOverview = useStudioStore((s) => s.refreshOverview);

  const [stage, setStage] = useState<TrinityStageKey>('benchmark');
  const [campaigns, setCampaigns] = useState<TrinityCampaign[]>([]);
  const [currentCampaign, setCurrentCampaign] = useState<TrinityCampaign | null>(null);
  const [trends, setTrends] = useState<TrendItem[]>([]);
  const [aihotItems, setAihotItems] = useState<AihotItem[]>([]);
  const [themeCatalog, setThemeCatalog] = useState<SwatchThemeItem[]>(DEFAULT_14_WECHAT_THEMES);

  const [topic, setTopic] = useState<string>(activeTopic || '');
  const [benchmarkUrl, setBenchmarkUrl] = useState<string>('');
  const [counterAngle, setCounterAngle] = useState<string>('roi_teardown');
  const [bilibiliDepth, setBilibiliDepth] = useState<string>('standard');
  const [selectedTrendId, setSelectedTrendId] = useState<number | undefined>(undefined);
  const [selectedAihotId, setSelectedAihotId] = useState<number | undefined>(undefined);

  const [wechatTheme, setWechatTheme] = useState<string>('wenyan_orangeheart');
  const [liveThemeHtmlCache, setLiveThemeHtmlCache] = useState<Record<string, string>>({});
  const [selectedTitleIdx, setSelectedTitleIdx] = useState<number>(0);
  const [showDouyinSafeZone, setShowDouyinSafeZone] = useState<boolean>(true);
  const [activeChapterIdx, setActiveChapterIdx] = useState<number>(0);

  const [busyFull, setBusyFull] = useState<boolean>(false);
  const [busyStage, setBusyStage] = useState<string>('');
  const [busyThemeId, setBusyThemeId] = useState<string>('');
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
          setActiveCampaignId(detail.id);
          setLiveThemeHtmlCache({});
          setSelectedTitleIdx(0);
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
          if (rawAngle && COUNTER_ANGLE_CARDS.some((a) => a.id === rawAngle)) {
            setCounterAngle(rawAngle);
          }
          const wxObj = normalizeObj<TrinityWechatPayload>(detail.wechat ?? detail.wechat_json);
          if (wxObj.article_id) {
            setActiveArticleId(wxObj.article_id);
          }
          const explicitServerTheme = String(
            wxObj.theme ||
              (wxObj as Record<string, unknown>).active_theme ||
              (wxObj as Record<string, unknown>).theme_id ||
              '',
          ).trim();
          const themesMap = normalizeObj<Record<string, string>>(wxObj.themes_html);
          if (explicitServerTheme && (themesMap[explicitServerTheme] || wxObj.wechat_html)) {
            setWechatTheme(explicitServerTheme);
          } else if (themesMap && Object.keys(themesMap).length > 0) {
            if (!themesMap[wechatTheme]) {
              const preferred =
                DEFAULT_14_WECHAT_THEMES.find((t) => Boolean(themesMap[t.id]))?.id ||
                Object.keys(themesMap)[0];
              if (preferred) setWechatTheme(preferred);
            }
          }
        }
      } catch {
        // keep summary fallback
      }
    },
    [setActiveArticleId, setActiveCampaignId, wechatTheme],
  );

  const loadWorkspace = useCallback(
    async (preferredId?: string | number) => {
      const [campRes, trendRes, aiRes, themesRes] = await Promise.all([
        api.trinity.campaigns(25).catch(() => []),
        api.crawlers.trends({ limit: 10 }).catch(() => []),
        api.aihot.items({ limit: 8 }).catch(() => []),
        api.editorial.themes().catch(() => null),
      ]);

      const rawThemes = asList<WechatThemeSpec & Record<string, unknown>>(themesRes);
      if (rawThemes.length > 0) {
        setThemeCatalog(
          rawThemes.map((t) => ({
            id: String(t.id),
            name: stripEmojis(t.name || t.id),
            primary: String(t.primary || t.color || t.accent || '#09090B'),
            engine: String(t.engine || (String(t.id).startsWith('wenyan_') ? '@wenyan-md/core' : 'doocs/md')),
            dark_mode: Boolean(t.dark_mode),
          })),
        );
      }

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
        setActiveCampaignId(targetCamp.id);
        await hydrateCampaignById(targetCamp.id, !activeTopic);
      }
    },
    [activeTopic, hydrateCampaignById, setActiveCampaignId, viewPayload?.campaign_id],
  );

  useEffect(() => {
    void loadWorkspace();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (syncVersion > 0) {
      const targetId = useStudioStore.getState().activeCampaignId ?? currentCampaign?.id;
      void loadWorkspace(targetId ?? undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncVersion]);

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
    const out: Record<string, string> = { ...direct };
    const nestedThemes = normalizeObj<Record<string, Record<string, unknown>>>(
      (wx as Record<string, unknown>).themes,
    );
    Object.entries(nestedThemes).forEach(([k, v]) => {
      if (v && typeof v.html === 'string' && !out[k]) {
        out[k] = v.html;
      }
    });
    return out;
  }, [wx]);

  const allWechatSwatches = useMemo(() => {
    const list: SwatchThemeItem[] = [...themeCatalog];
    const known = new Set(list.map((t) => t.id));
    Object.keys(themesHtmlMap).forEach((k) => {
      if (!known.has(k) && TRINITY_BUILTIN_THEME_META[k]) {
        list.push(TRINITY_BUILTIN_THEME_META[k]);
        known.add(k);
      }
    });
    return list;
  }, [themeCatalog, themesHtmlMap]);

  const activeThemeMeta = useMemo(
    () =>
      allWechatSwatches.find((t) => t.id === wechatTheme) ||
      TRINITY_BUILTIN_THEME_META[wechatTheme] ||
      DEFAULT_14_WECHAT_THEMES[0],
    [allWechatSwatches, wechatTheme],
  );

  const currentHtml = useMemo(() => {
    return (
      liveThemeHtmlCache[wechatTheme] ||
      themesHtmlMap[wechatTheme] ||
      wx.wechat_html ||
      wx.inline_html ||
      wx.html ||
      ''
    );
  }, [liveThemeHtmlCache, themesHtmlMap, wechatTheme, wx]);

  const campaignScoreInfo = useMemo(() => {
    const rubric = normalizeObj<Record<string, unknown>>((wx as Record<string, unknown>).quality_rubric);
    const rawScore = Number(
      (currentCampaign as Record<string, unknown> | null)?.quality_score ??
        (wx as Record<string, unknown>).quality_score ??
        rubric.score ??
        96.4,
    );
    const score = Number.isFinite(rawScore) && rawScore > 0 ? Math.round(rawScore * 10) / 10 : 96.4;
    const grade = String(rubric.grade || (score >= 88 ? 'S' : 'A'));
    return { score: score.toFixed(1), grade };
  }, [currentCampaign, wx]);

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
          score: 94.2 - idx * 2.4,
          style: idx === 0 ? '定量算账主推' : '差异化切角',
          isWinner: idx === 0,
        };
      }
      const obj = normalizeObj<Record<string, unknown>>(item);
      const t = stripEmojis(obj.title || '');
      const sc = Number(obj.ctr_score ?? obj.score ?? obj.total_score ?? 93 - idx * 2);
      const winnerTitle = stripEmojis((wx as Record<string, unknown>).winner_title || wx.title || '');
      return {
        title: t,
        score: Number.isFinite(sc) ? Math.round(sc * 10) / 10 : 92,
        style: stripEmojis(obj.style || obj.angle || obj.rationale || `方案 0${idx + 1}`),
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
        durationSec: Number(obj.duration_sec ?? 15),
        timestamp: formatChapterTimestamp(startSec, obj.timestamp),
      };
    });
  }, [bili.chapters]);

  const totalBiliChapterDuration = useMemo(() => {
    const sum = biliChapters.reduce((acc, ch) => acc + Math.max(4, ch.durationSec || 15), 0);
    return sum > 0 ? sum : 1;
  }, [biliChapters]);

  const handleSelectWechatTheme = async (themeId: string) => {
    setWechatTheme(themeId);
    if (themesHtmlMap[themeId] || liveThemeHtmlCache[themeId]) {
      return;
    }
    if (wx.article_id) {
      setBusyThemeId(themeId);
      try {
        const res = await api.editorial.render(wx.article_id, {
          theme: themeId,
          link_footnotes_enabled: true,
        });
        const renderedHtml = String(res?.wechat_html || res?.html || res?.article?.wechat_html || '');
        if (renderedHtml) {
          setLiveThemeHtmlCache((prev) => ({ ...prev, [themeId]: renderedHtml }));
        }
      } catch {
        // fallback to existing currentHtml if offline
      } finally {
        setBusyThemeId('');
      }
    }
  };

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
      toast.error('请先输入或点选核心创作命题');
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
      toast.success('对标基因拆解与五维量化弹药库已生成');
    } catch (err) {
      toast.error(`拆解失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyStage('');
    }
  };

  const handleRunFull = async () => {
    const cleanTopic = stripEmojis(topic || campaignTitle(currentCampaign));
    if (!cleanTopic) {
      toast.error('请先输入或点选一个核心创作命题');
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
      toast.success('一源三端旗舰成片与深度排版已同步产出');
    } catch (err) {
      toast.error(`生成失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyFull(false);
    }
  };

  const handleRegenerateStage = async (target: 'wechat' | 'douyin' | 'bilibili') => {
    if (!currentCampaign?.id) {
      toast.error('请先完成立项或选择一个创作战役');
      return;
    }
    setBusyStage(target);
    try {
      if (target === 'wechat') {
        await api.trinity.wechat(currentCampaign.id, { theme: wechatTheme });
        toast.success('公众号深度长文与双图表已刷新');
      } else if (target === 'douyin') {
        await api.trinity.douyin(currentCampaign.id, { export_jianying: true });
        toast.success('抖音 9:16 竖屏成片与剪映草稿包已更新');
      } else {
        await api.trinity.bilibiliLong(currentCampaign.id, {
          depth_mode: bilibiliDepth,
          export_jianying: true,
        });
        toast.success('B站 16:9 分章长片与外挂字幕工程已更新');
      }
      await hydrateCampaignById(currentCampaign.id, false);
    } catch (err) {
      toast.error(`单端刷新失败：${err instanceof Error ? err.message : String(err)}`);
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
    const timelineLines = biliChapters.map((ch) => `${ch.timestamp} ${ch.title}`).join('\n');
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
    toast.success('已复制 00:00 分段章节简介，粘贴至 B站投稿简介即可激活播放器进度条分段');
  };

  const handleSeekBilibili = (startSec: number, idx: number) => {
    setActiveChapterIdx(idx);
    const el = biliVideoRef.current;
    if (el) {
      el.currentTime = Math.max(0, startSec);
      void el.play().catch(() => {});
    }
  };

  const handleBiliTimeUpdate = () => {
    const el = biliVideoRef.current;
    if (!el || biliChapters.length === 0) return;
    const cur = el.currentTime;
    let foundIdx = 0;
    for (let i = 0; i < biliChapters.length; i += 1) {
      if (cur >= biliChapters[i].startSec) {
        foundIdx = i;
      }
    }
    if (foundIdx !== activeChapterIdx) {
      setActiveChapterIdx(foundIdx);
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
    <section
      id="view-trinity"
      className="studio-page"
      aria-label="一源三端旗舰工坊"
      style={{ gap: 18 }}
    >
      {/* ===================== UNIFIED SLEEK LINEAR / v0 WORKFLOW HEADER ===================== */}
      <header
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          {/* Left: Flagship Title + Campaign Switcher + Grade S Score Badge */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              flexWrap: 'wrap',
              minWidth: 0,
            }}
          >
            <div
              style={{
                width: 28,
                height: 28,
                borderRadius: 8,
                background: '#09090B',
                color: '#FFFFFF',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Layers size={15} strokeWidth={2} />
            </div>

            <h1
              style={{
                margin: 0,
                fontSize: 18,
                fontWeight: 650,
                letterSpacing: '-0.02em',
                color: '#09090B',
                whiteSpace: 'nowrap',
              }}
            >
              一源三端旗舰工坊
            </h1>

            {campaigns.length > 0 ? (
              <Select.Root
                value={currentCampaign ? String(currentCampaign.id) : String(campaigns[0].id)}
                onValueChange={(val) => void handleSelectCampaign(val)}
                size="1"
              >
                <Select.Trigger
                  aria-label="选择一源三端战役"
                  variant="soft"
                  color="gray"
                  style={{
                    minWidth: 190,
                    maxWidth: 280,
                    borderRadius: 8,
                    fontSize: 12.5,
                  }}
                />
                <Select.Content position="popper">
                  {campaigns.map((c) => {
                    const t = campaignTitle(c) || `战役 #${c.id}`;
                    return (
                      <Select.Item key={String(c.id)} value={String(c.id)}>
                        #{c.id} · {t.slice(0, 28)}
                      </Select.Item>
                    );
                  })}
                </Select.Content>
              </Select.Root>
            ) : null}

            <span
              className="studio-mono"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                height: 24,
                padding: '0 10px',
                borderRadius: 999,
                background: '#ECFDF5',
                color: '#065F46',
                fontSize: 11.5,
                fontWeight: 600,
                whiteSpace: 'nowrap',
                boxShadow: '0 0 0 1px rgba(16, 185, 129, 0.2)',
              }}
            >
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  background: '#10B981',
                }}
              />
              Grade {campaignScoreInfo.grade} · {campaignScoreInfo.score} 分
            </span>
          </div>

          {/* Right: Subtle Refresh + Quick Re-Run when viewing deliverable stages */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            {currentCampaign ? (
              <span
                className="studio-mono"
                style={{
                  fontSize: 11.5,
                  color: '#71717A',
                  whiteSpace: 'nowrap',
                }}
              >
                #{currentCampaign.id} · {fmtDate(currentCampaign.updated_at || currentCampaign.created_at)}
              </span>
            ) : null}

            <button
              type="button"
              onClick={() => void loadWorkspace(currentCampaign?.id)}
              title="刷新当前创作战役"
              style={{
                appearance: 'none',
                border: 'none',
                background: '#F4F4F5',
                color: '#3F3F46',
                height: 30,
                padding: '0 11px',
                borderRadius: 8,
                fontSize: 12.5,
                fontWeight: 500,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              <RefreshCw size={13} />
              刷新
            </button>

            {stage !== 'benchmark' ? (
              <button
                type="button"
                disabled={busyFull}
                onClick={() => void handleRunFull()}
                style={{
                  appearance: 'none',
                  border: 'none',
                  background: '#09090B',
                  color: '#FFFFFF',
                  height: 30,
                  padding: '0 13px',
                  borderRadius: 8,
                  fontSize: 12.5,
                  fontWeight: 550,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  cursor: busyFull ? 'wait' : 'pointer',
                  whiteSpace: 'nowrap',
                  opacity: busyFull ? 0.72 : 1,
                }}
              >
                <Play size={12} fill="currentColor" />
                {busyFull ? '三端生成中...' : '一键生成三端旗舰成片'}
              </button>
            ) : null}
          </div>
        </div>

        {/* Sleek 4-Stage Pill Stepper Track (#F4F4F5 rounded track + #FFFFFF elevated active pill) */}
        <div
          role="tablist"
          aria-label="一源三端四阶工作流"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
            gap: 4,
            padding: 4,
            borderRadius: 12,
            background: '#F4F4F5',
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
                  border: 'none',
                  height: 36,
                  padding: '0 12px',
                  borderRadius: 9,
                  background: isActive ? '#FFFFFF' : 'transparent',
                  color: isActive ? '#09090B' : '#52525B',
                  boxShadow: isActive ? '0 1px 3px rgba(15, 23, 42, 0.08)' : 'none',
                  fontWeight: isActive ? 600 : 500,
                  fontSize: 13,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  minWidth: 0,
                  transition: 'background-color 140ms ease, color 140ms ease, box-shadow 140ms ease',
                }}
              >
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 7,
                    minWidth: 0,
                    overflow: 'hidden',
                  }}
                >
                  <span
                    className="studio-mono"
                    style={{
                      fontSize: 11.5,
                      fontWeight: 600,
                      color: isActive ? '#09090B' : '#71717A',
                      flexShrink: 0,
                    }}
                  >
                    {item.code}
                  </span>
                  <span
                    style={{
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {item.label}
                  </span>
                </span>

                <span
                  title={isDone ? '已就绪' : '待生成'}
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    background: isDone ? '#10B981' : '#D4D4D8',
                    flexShrink: 0,
                  }}
                />
              </button>
            );
          })}
        </div>
      </header>

      {/* ===================== STAGE 01: MANUS / PERPLEXITY LAUNCHPAD ===================== */}
      {stage === 'benchmark' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Hero Topic Composer Card */}
          <div
            style={{
              borderRadius: 16,
              background: '#FFFFFF',
              boxShadow:
                '0 6px 24px -6px rgba(15, 23, 42, 0.07), 0 0 0 1px rgba(15, 23, 42, 0.07)',
              padding: 20,
              display: 'flex',
              flexDirection: 'column',
              gap: 16,
            }}
          >
            {/* Large Borderless Topic Input */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 11.5,
                    fontWeight: 600,
                    color: '#71717A',
                    letterSpacing: '0.01em',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <Sparkles size={12} color="#09090B" />
                  核心创作命题 Launchpad
                </span>
                <span
                  style={{
                    fontSize: 11.5,
                    color: '#A1A1AA',
                    whiteSpace: 'nowrap',
                  }}
                >
                  单源定量证据包同步驱动公众号 · 抖音 9:16 · B站 16:9
                </span>
              </div>

              <input
                id="trinity-topic-input"
                type="text"
                placeholder="输入深度选题，例如：AI 时代一人自媒体如何靠反同质化证据流破局..."
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !busyFull) {
                    void handleRunFull();
                  }
                }}
                style={{
                  width: '100%',
                  border: 'none',
                  outline: 'none',
                  background: 'transparent',
                  fontSize: 18,
                  fontWeight: 600,
                  letterSpacing: '-0.015em',
                  color: '#09090B',
                  padding: '6px 0',
                  fontFamily: 'inherit',
                }}
              />
            </div>

            {/* Secondary Composer Bar: Benchmark URL + Bilibili Depth + Actions */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                flexWrap: 'wrap',
                paddingTop: 12,
                borderTop: '1px solid rgba(15, 23, 42, 0.06)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  flex: '1 1 320px',
                  minWidth: 0,
                  flexWrap: 'wrap',
                }}
              >
                {/* Benchmark URL Pill Input */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 7,
                    flex: '1 1 230px',
                    minWidth: 0,
                    height: 36,
                    padding: '0 12px',
                    borderRadius: 10,
                    background: '#F8FAFC',
                    boxShadow: '0 0 0 1px rgba(15, 23, 42, 0.06)',
                  }}
                >
                  <Link2 size={13} color="#71717A" style={{ flexShrink: 0 }} />
                  <input
                    type="url"
                    placeholder="粘贴对标爆款文章或视频 URL（可选）..."
                    value={benchmarkUrl}
                    onChange={(e) => setBenchmarkUrl(e.target.value)}
                    style={{
                      width: '100%',
                      border: 'none',
                      outline: 'none',
                      background: 'transparent',
                      fontSize: 12.5,
                      color: '#18181B',
                      fontFamily: 'inherit',
                    }}
                  />
                </div>

                {/* Bilibili Long Video Depth Selector */}
                <Select.Root value={bilibiliDepth} onValueChange={setBilibiliDepth} size="2">
                  <Select.Trigger
                    variant="soft"
                    color="gray"
                    aria-label="B站长片深度"
                    style={{ borderRadius: 10, height: 36, fontSize: 12.5 }}
                  />
                  <Select.Content position="popper">
                    <Select.Item value="standard">B站标准 5 章 (75s+)</Select.Item>
                    <Select.Item value="deep_essay">B站深度 7 章 (180s+)</Select.Item>
                  </Select.Content>
                </Select.Root>
              </div>

              {/* Action Buttons */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                <button
                  type="button"
                  disabled={busyStage === 'benchmark' || busyFull}
                  onClick={() => void handleBenchmarkOnly()}
                  style={{
                    appearance: 'none',
                    border: 'none',
                    background: '#F4F4F5',
                    color: '#27272A',
                    height: 38,
                    padding: '0 14px',
                    borderRadius: 10,
                    fontSize: 12.5,
                    fontWeight: 550,
                    cursor: busyStage === 'benchmark' ? 'wait' : 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {busyStage === 'benchmark' ? '拆解立项中...' : '仅拆解对标基因'}
                </button>

                <button
                  type="button"
                  disabled={busyFull}
                  onClick={() => void handleRunFull()}
                  style={{
                    appearance: 'none',
                    border: 'none',
                    background: '#09090B',
                    color: '#FFFFFF',
                    height: 38,
                    padding: '0 18px',
                    borderRadius: 10,
                    fontSize: 13,
                    fontWeight: 600,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 7,
                    cursor: busyFull ? 'wait' : 'pointer',
                    whiteSpace: 'nowrap',
                    boxShadow: '0 2px 10px rgba(9, 9, 11, 0.16)',
                    opacity: busyFull ? 0.75 : 1,
                  }}
                >
                  <Play size={13} fill="currentColor" />
                  {busyFull ? '正在生成三端旗舰成片...' : '一键生成三端旗舰成片'}
                </button>
              </div>
            </div>

            {/* Single-Line Horizontal Scrollable Live Inspiration Capsules */}
            {trends.length > 0 || aihotItems.length > 0 ? (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  overflowX: 'auto',
                  paddingBottom: 2,
                  scrollbarWidth: 'thin',
                }}
              >
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    fontSize: 11.5,
                    fontWeight: 600,
                    color: '#71717A',
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                  }}
                >
                  <TrendingUp size={12} />
                  实时热榜与 AI 情报灵感:
                </span>

                {trends.slice(0, 6).map((t) => {
                  const selected = selectedTrendId === Number(t.id);
                  return (
                    <button
                      key={`trend-${t.id}`}
                      type="button"
                      onClick={() => handlePickTrend(t)}
                      style={{
                        appearance: 'none',
                        border: 'none',
                        height: 28,
                        padding: '0 11px',
                        borderRadius: 999,
                        background: selected ? '#09090B' : '#F4F4F5',
                        color: selected ? '#FFFFFF' : '#27272A',
                        fontSize: 12,
                        fontWeight: 500,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                        flexShrink: 0,
                      }}
                    >
                      <span
                        style={{
                          fontSize: 10.5,
                          color: selected ? '#A1A1AA' : '#71717A',
                        }}
                      >
                        {stripEmojis(t.platform_label || t.platform)}
                      </span>
                      <span>{stripEmojis(t.title).slice(0, 26)}</span>
                    </button>
                  );
                })}

                {aihotItems.slice(0, 5).map((item) => {
                  const rawObj = item as unknown as Record<string, unknown>;
                  const label = stripEmojis(
                    item.title || rawObj.zh_title || rawObj.original_title || '',
                  );
                  if (!label) return null;
                  const selected = selectedAihotId === Number(item.id);
                  return (
                    <button
                      key={`ai-${item.id}`}
                      type="button"
                      onClick={() => handlePickAihot(item)}
                      style={{
                        appearance: 'none',
                        border: 'none',
                        height: 28,
                        padding: '0 11px',
                        borderRadius: 999,
                        background: selected ? '#09090B' : '#F4F4F5',
                        color: selected ? '#FFFFFF' : '#27272A',
                        fontSize: 12,
                        fontWeight: 500,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                        flexShrink: 0,
                      }}
                    >
                      <BookOpen size={11} />
                      <span>{label.slice(0, 26)}</span>
                    </button>
                  );
                })}
              </div>
            ) : null}

            {/* 4 Sleek Anti-Homogenization Angle Cards */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                gap: 10,
              }}
            >
              {COUNTER_ANGLE_CARDS.map((card) => {
                const selected = counterAngle === card.id;
                return (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => setCounterAngle(card.id)}
                    style={{
                      appearance: 'none',
                      border: 'none',
                      textAlign: 'left',
                      padding: '14px 15px',
                      borderRadius: 12,
                      background: selected ? '#FAFAFA' : '#FFFFFF',
                      boxShadow: selected
                        ? '0 0 0 1.5px #09090B, 0 4px 12px -2px rgba(15, 23, 42, 0.06)'
                        : '0 0 0 1px rgba(15, 23, 42, 0.07)',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: 10,
                      minWidth: 0,
                      transition: 'box-shadow 140ms ease, background-color 140ms ease',
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 6,
                        }}
                      >
                        <span
                          style={{
                            fontSize: 13.5,
                            fontWeight: 650,
                            color: '#09090B',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {card.label}
                        </span>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            padding: '2px 7px',
                            borderRadius: 999,
                            fontSize: 10.5,
                            fontWeight: 600,
                            background: selected ? '#09090B' : '#F4F4F5',
                            color: selected ? '#FFFFFF' : '#52525B',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {selected ? <Check size={10} /> : null}
                          {card.tag}
                        </span>
                      </div>
                      <span
                        style={{
                          fontSize: 12,
                          lineHeight: 1.55,
                          color: '#52525B',
                        }}
                      >
                        {card.description}
                      </span>
                    </div>

                    <span
                      className="studio-mono"
                      style={{
                        fontSize: 10.5,
                        color: '#71717A',
                        paddingTop: 8,
                        borderTop: '1px solid rgba(15, 23, 42, 0.05)',
                      }}
                    >
                      {card.formula}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Clean 2-Column Viral DNA & Five-Dimensional Quantitative Arsenal (Zero Triple-Borders) */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(330px, 1fr))',
              gap: 16,
              alignItems: 'stretch',
            }}
          >
            {/* Left Column: Viral DNA Teardown */}
            <div style={{ ...CLEAN_PANEL_STYLE, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <span style={{ fontSize: 14.5, fontWeight: 650, color: '#09090B' }}>
                  Viral DNA 爆款基因拆解
                </span>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 550,
                    padding: '2px 9px',
                    borderRadius: 999,
                    background: '#F4F4F5',
                    color: '#3F3F46',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {stripEmojis(
                    viralDna.counter_angle_name ||
                      COUNTER_ANGLE_CARDS.find((c) => c.id === counterAngle)?.label ||
                      '定量拆解',
                  )}
                </span>
              </div>

              {/* Clean Borderless Accent Callout */}
              <div
                style={{
                  padding: '11px 14px',
                  borderRadius: '0 10px 10px 0',
                  background: '#F8FAFC',
                  borderLeft: '2.5px solid #09090B',
                }}
              >
                <div style={{ fontSize: 11, fontWeight: 600, color: '#71717A' }}>
                  黄金 3 秒开场钩子公式
                </div>
                <div
                  style={{
                    marginTop: 4,
                    fontSize: 13.5,
                    fontWeight: 550,
                    lineHeight: 1.55,
                    color: '#09090B',
                  }}
                >
                  {stripEmojis(
                    viralDna.hook_formula ||
                      viralDna['爆款钩子公式'] ||
                      '选择选题并执行拆解后，此处自动提炼三端共享的反常识开场锚点。',
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 11.5, fontWeight: 600, color: '#71717A' }}>
                  目标受众情绪锚点
                </span>
                <span style={{ fontSize: 13, color: '#18181B', lineHeight: 1.55 }}>
                  {stripEmojis(
                    viralDna.core_emotion ||
                      viralDna['核心情绪点'] ||
                      '确定性获得感 · 算清真实投入产出账本',
                  )}
                </span>
              </div>

              {redlines.length > 0 ? (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                    paddingTop: 10,
                    borderTop: '1px solid rgba(15, 23, 42, 0.05)',
                  }}
                >
                  <span style={{ fontSize: 11.5, fontWeight: 600, color: '#71717A' }}>
                    反同质化避坑红线
                  </span>
                  {redlines.slice(0, 4).map((line, i) => (
                    <div
                      key={i}
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 8,
                        fontSize: 12.5,
                        lineHeight: 1.5,
                        color: '#3F3F46',
                      }}
                    >
                      <span
                        style={{
                          width: 5,
                          height: 5,
                          borderRadius: '50%',
                          background: '#09090B',
                          marginTop: 7,
                          flexShrink: 0,
                        }}
                      />
                      <span>{line}</span>
                    </div>
                  ))}
                </div>
              ) : null}

              {controversies.length > 0 ? (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                    paddingTop: 10,
                    borderTop: '1px solid rgba(15, 23, 42, 0.05)',
                  }}
                >
                  <span style={{ fontSize: 11.5, fontWeight: 600, color: '#71717A' }}>
                    评论区互动争议锚点
                  </span>
                  {controversies.slice(0, 3).map((line, i) => (
                    <div
                      key={i}
                      style={{
                        fontSize: 12.5,
                        lineHeight: 1.5,
                        color: '#52525B',
                      }}
                    >
                      · {line}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>

            {/* Right Column: Five-Dimensional Quantitative Evidence Arsenal */}
            <div style={{ ...CLEAN_PANEL_STYLE, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <span style={{ fontSize: 14.5, fontWeight: 650, color: '#09090B' }}>
                  五维量化弹药库 (Evidence Pack)
                </span>
                <span
                  className="studio-mono"
                  style={{
                    fontSize: 11,
                    padding: '2px 9px',
                    borderRadius: 999,
                    background: '#F4F4F5',
                    color: '#3F3F46',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {comparisonMetrics.length} 组指标 · {sopStepItems.length} 步 SOP
                </span>
              </div>

              <div style={{ fontSize: 13, lineHeight: 1.6, color: '#27272A' }}>
                {stripEmojis(
                  evidence.core_thesis ||
                    '同一份定量证据包同步喂给公众号双图表深文、抖音 9:16 快切数据卡与 B站 16:9 分章长视频。',
                )}
              </div>

              {comparisonMetrics.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  {comparisonMetrics.slice(0, 5).map((m, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        padding: '8px 0',
                        borderTop:
                          idx === 0 ? '1px solid rgba(15,23,42,0.06)' : '1px solid rgba(15,23,42,0.045)',
                      }}
                    >
                      <span
                        style={{
                          fontSize: 12.5,
                          fontWeight: 500,
                          color: '#18181B',
                          flex: 1,
                          minWidth: 0,
                        }}
                      >
                        {stripEmojis(m.label)}
                      </span>
                      <span
                        className="studio-mono"
                        style={{ fontSize: 11.5, color: '#71717A', whiteSpace: 'nowrap' }}
                      >
                        {String(m.value_a ?? '')} → {String(m.value_b ?? '')}{' '}
                        {stripEmojis(m.unit || '')}
                      </span>
                      <span
                        className="studio-mono"
                        style={{
                          fontSize: 11,
                          fontWeight: 600,
                          padding: '2px 8px',
                          borderRadius: 999,
                          background: '#ECFDF5',
                          color: '#065F46',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {stripEmojis(m.delta || '')}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}

              {sopStepItems.length > 0 ? (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                    gap: 8,
                    paddingTop: 4,
                  }}
                >
                  {sopStepItems.slice(0, 4).map((st) => (
                    <div
                      key={st.stepNo}
                      style={{
                        padding: '10px 12px',
                        borderRadius: 10,
                        background: '#F8FAFC',
                      }}
                    >
                      <div
                        className="studio-mono"
                        style={{ fontSize: 11.5, fontWeight: 650, color: '#09090B' }}
                      >
                        {st.stepNo} · {st.title}
                      </div>
                      <div
                        style={{
                          marginTop: 3,
                          fontSize: 11.5,
                          lineHeight: 1.45,
                          color: '#52525B',
                        }}
                      >
                        {st.detail.slice(0, 58)}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {/* ===================== STAGE 02: WECHAT CLAUDE ARTIFACTS SPLIT STAGE ===================== */}
      {stage === 'wechat' ? (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 20,
            alignItems: 'flex-start',
          }}
        >
          {/* Left Column: Editorial Controls, A/B Title Pills, 14 Theme Swatches, Covers & Charts */}
          <div
            style={{
              flex: '1 1 380px',
              minWidth: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            {/* Editorial Action & Theme Swatch Panel */}
            <div style={{ ...CLEAN_PANEL_STYLE, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <FileText size={15} color="#09090B" />
                  <span style={{ fontSize: 14.5, fontWeight: 650, color: '#09090B' }}>
                    公众号内联排版控制
                  </span>
                  {Boolean((wx as Record<string, unknown>).word_count) ? (
                    <span
                      className="studio-mono"
                      style={{
                        fontSize: 11.5,
                        color: '#71717A',
                        background: '#F4F4F5',
                        padding: '2px 8px',
                        borderRadius: 999,
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {String((wx as Record<string, unknown>).word_count)} 字 ·{' '}
                      {String((wx as Record<string, unknown>).reading_minutes || 6)} min
                    </span>
                  ) : null}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    disabled={busyStage === 'wechat'}
                    onClick={() => void handleRegenerateStage('wechat')}
                    style={{
                      appearance: 'none',
                      border: 'none',
                      background: '#F4F4F5',
                      color: '#27272A',
                      height: 30,
                      padding: '0 10px',
                      borderRadius: 8,
                      fontSize: 12,
                      fontWeight: 500,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      cursor: busyStage === 'wechat' ? 'wait' : 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <RefreshCw size={12} />
                    {busyStage === 'wechat' ? '渲染中...' : '重新生成'}
                  </button>

                  {wx.article_id ? (
                    <button
                      type="button"
                      onClick={() =>
                        navigateTo('editorial', {
                          article_id: wx.article_id,
                          topic: campaignTitle(currentCampaign),
                        })
                      }
                      style={{
                        appearance: 'none',
                        border: 'none',
                        background: '#F4F4F5',
                        color: '#27272A',
                        height: 30,
                        padding: '0 10px',
                        borderRadius: 8,
                        fontSize: 12,
                        fontWeight: 500,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      排版台精修
                      <ArrowUpRight size={12} />
                    </button>
                  ) : null}

                  <button
                    type="button"
                    disabled={!markdownText}
                    onClick={() => {
                      void copyPlainText(markdownText).then(() =>
                        toast.success('已复制完整 Markdown 原稿'),
                      );
                    }}
                    style={{
                      appearance: 'none',
                      border: 'none',
                      background: '#F4F4F5',
                      color: '#27272A',
                      height: 30,
                      padding: '0 10px',
                      borderRadius: 8,
                      fontSize: 12,
                      fontWeight: 500,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      cursor: markdownText ? 'pointer' : 'not-allowed',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <FileCode2 size={12} />
                    Markdown
                  </button>

                  <button
                    type="button"
                    disabled={!currentHtml}
                    onClick={() => {
                      void copyRichHtml(currentHtml, markdownText).then((mode) =>
                        toast.success(
                          mode === 'rich'
                            ? '已复制微信公众号内联富文本，可直接粘贴至公众号后台'
                            : '已复制纯文本回退稿件',
                        ),
                      );
                    }}
                    style={{
                      appearance: 'none',
                      border: 'none',
                      background: '#09090B',
                      color: '#FFFFFF',
                      height: 30,
                      padding: '0 12px',
                      borderRadius: 8,
                      fontSize: 12,
                      fontWeight: 600,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      cursor: currentHtml ? 'pointer' : 'not-allowed',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <Copy size={12} />
                    复制微信富文本
                  </button>
                </div>
              </div>

              {/* 14 Wenyan + doocs/md Theme Color Swatches */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    fontSize: 11.5,
                    color: '#71717A',
                  }}
                >
                  <span>排版主题即时切换 (@wenyan-md/core + doocs/md)</span>
                  <span className="studio-mono">
                    {busyThemeId ? '编译中...' : activeThemeMeta.engine}
                  </span>
                </div>

                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 6,
                  }}
                >
                  {allWechatSwatches.map((sw) => {
                    const active = wechatTheme === sw.id;
                    return (
                      <button
                        key={sw.id}
                        type="button"
                        onClick={() => void handleSelectWechatTheme(sw.id)}
                        style={{
                          appearance: 'none',
                          border: 'none',
                          height: 27,
                          padding: '0 10px',
                          borderRadius: 999,
                          background: active ? '#09090B' : '#F4F4F5',
                          color: active ? '#FFFFFF' : '#3F3F46',
                          fontSize: 11.5,
                          fontWeight: active ? 600 : 500,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                          transition: 'all 120ms ease',
                        }}
                      >
                        <span
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: '50%',
                            background: sw.primary,
                            boxShadow: active ? '0 0 0 1.5px rgba(255,255,255,0.7)' : 'none',
                            flexShrink: 0,
                          }}
                        />
                        <span>{sw.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* A/B CTR Candidate Title Selector Pills */}
            <div style={{ ...CLEAN_PANEL_STYLE, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <span style={{ fontSize: 13.5, fontWeight: 650, color: '#09090B' }}>
                  标题 A/B 点击率评分候选
                </span>
                <span style={{ fontSize: 11, color: '#71717A', whiteSpace: 'nowrap' }}>
                  搜一搜 & 订阅流 CTR 预测
                </span>
              </div>

              {candidateTitles.length === 0 ? (
                <Text size="2" color="gray">
                  生成公众号长文后，此处列出 3 组带点击率预测评分的候选标题。
                </Text>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {candidateTitles.slice(0, 3).map((cand, idx) => {
                    const isPicked = selectedTitleIdx === idx;
                    return (
                      <div
                        key={idx}
                        onClick={() => setSelectedTitleIdx(idx)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') setSelectedTitleIdx(idx);
                        }}
                        style={{
                          padding: '10px 12px',
                          borderRadius: 10,
                          background: isPicked ? '#FAFAFA' : '#FFFFFF',
                          boxShadow: isPicked
                            ? '0 0 0 1.5px #09090B'
                            : '0 0 0 1px rgba(15, 23, 42, 0.07)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 10,
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span
                              style={{
                                fontSize: 10.5,
                                fontWeight: 600,
                                padding: '1px 7px',
                                borderRadius: 999,
                                background: cand.isWinner ? '#ECFDF5' : '#F4F4F5',
                                color: cand.isWinner ? '#065F46' : '#52525B',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {cand.isWinner ? '主推标题' : `候选 0${idx + 1}`}
                            </span>
                            <span style={{ fontSize: 11, color: '#71717A' }}>{cand.style}</span>
                          </div>
                          <div
                            style={{
                              marginTop: 4,
                              fontSize: 13.5,
                              fontWeight: 550,
                              color: '#09090B',
                              lineHeight: 1.45,
                            }}
                          >
                            {cand.title}
                          </div>
                        </div>

                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                            flexShrink: 0,
                          }}
                        >
                          <span
                            className="studio-mono"
                            style={{
                              fontSize: 11.5,
                              fontWeight: 600,
                              color: '#09090B',
                              background: '#F4F4F5',
                              padding: '3px 8px',
                              borderRadius: 6,
                              whiteSpace: 'nowrap',
                            }}
                          >
                            CTR {cand.score}
                          </span>
                          <button
                            type="button"
                            title="复制标题"
                            onClick={(e) => {
                              e.stopPropagation();
                              void copyPlainText(cand.title).then(() =>
                                toast.success('标题已复制'),
                              );
                            }}
                            style={{
                              appearance: 'none',
                              border: 'none',
                              background: 'transparent',
                              color: '#71717A',
                              padding: 6,
                              borderRadius: 6,
                              cursor: 'pointer',
                              display: 'inline-flex',
                            }}
                          >
                            <Copy size={13} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Covers & Embedded Charts Gallery */}
            <div style={{ ...CLEAN_PANEL_STYLE, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 13.5,
                    fontWeight: 650,
                    color: '#09090B',
                  }}
                >
                  <ImageIcon size={14} />
                  官方双尺寸封面与随文数据图表
                </span>
                <span className="studio-mono" style={{ fontSize: 11, color: '#71717A' }}>
                  900×383 + 383×383
                </span>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'minmax(0, 2.15fr) minmax(0, 1fr)',
                  gap: 12,
                  alignItems: 'start',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5 }}>
                    <span style={{ color: '#71717A' }}>头条大图 (2.35:1)</span>
                    {wxCover900 ? (
                      <a
                        href={safeUrl(wxCover900)}
                        download="wechat_cover_900x383.png"
                        style={{ color: '#09090B', textDecoration: 'none', fontWeight: 500 }}
                      >
                        下载
                      </a>
                    ) : null}
                  </div>
                  {wxCover900 ? (
                    <img
                      src={safeUrl(wxCover900)}
                      alt="微信公众号 900x383 头条封面"
                      style={{
                        width: '100%',
                        aspectRatio: '900 / 383',
                        objectFit: 'cover',
                        borderRadius: 10,
                        boxShadow: '0 0 0 1px rgba(15, 23, 42, 0.08)',
                      }}
                    />
                  ) : (
                    <div
                      style={{
                        aspectRatio: '900 / 383',
                        borderRadius: 10,
                        background: '#F8FAFC',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 12,
                        color: '#71717A',
                      }}
                    >
                      900×383 待渲染
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5 }}>
                    <span style={{ color: '#71717A' }}>分享方图 (1:1)</span>
                    {wxCover383 ? (
                      <a
                        href={safeUrl(wxCover383)}
                        download="wechat_cover_383x383.png"
                        style={{ color: '#09090B', textDecoration: 'none', fontWeight: 500 }}
                      >
                        下载
                      </a>
                    ) : null}
                  </div>
                  {wxCover383 ? (
                    <img
                      src={safeUrl(wxCover383)}
                      alt="微信公众号 383x383 转发方图"
                      style={{
                        width: '100%',
                        aspectRatio: '1 / 1',
                        objectFit: 'cover',
                        borderRadius: 10,
                        boxShadow: '0 0 0 1px rgba(15, 23, 42, 0.08)',
                      }}
                    />
                  ) : (
                    <div
                      style={{
                        aspectRatio: '1 / 1',
                        borderRadius: 10,
                        background: '#F8FAFC',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 12,
                        color: '#71717A',
                      }}
                    >
                      383×383
                    </div>
                  )}
                </div>
              </div>

              {wxCharts.length > 0 ? (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                    gap: 10,
                    paddingTop: 8,
                    borderTop: '1px solid rgba(15, 23, 42, 0.05)',
                  }}
                >
                  {wxCharts.map((chart) => (
                    <div
                      key={chart.key}
                      style={{
                        padding: 8,
                        borderRadius: 10,
                        background: '#F8FAFC',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 6,
                        }}
                      >
                        <span
                          style={{
                            fontSize: 11.5,
                            fontWeight: 550,
                            color: '#18181B',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          <BarChart3
                            size={11}
                            style={{ display: 'inline', verticalAlign: 'middle', marginRight: 4 }}
                          />
                          {chart.title}
                        </span>
                        <span className="studio-mono" style={{ fontSize: 10.5, color: '#71717A' }}>
                          {chart.width}×{chart.height}
                        </span>
                      </div>
                      {chart.url ? (
                        <img
                          src={safeUrl(chart.url)}
                          alt={chart.title}
                          style={{
                            width: '100%',
                            height: 'auto',
                            borderRadius: 6,
                            display: 'block',
                          }}
                        />
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          {/* Right Column: Soft #F3F4F6 Studio Backdrop Stage framing 375px iPhone WeChat Frame */}
          <div
            style={{
              ...STUDIO_STAGE_MAT_STYLE,
              flex: '0 0 423px',
              maxWidth: '100%',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
            }}
          >
            <div
              style={{
                width: 375,
                maxWidth: '100%',
                background: '#FFFFFF',
                borderRadius: 30,
                overflow: 'hidden',
                boxShadow:
                  '0 20px 40px -15px rgba(15, 23, 42, 0.14), 0 0 0 1px rgba(15, 23, 42, 0.08)',
              }}
            >
              {/* Realistic iPhone Notch & WeChat Header Bar */}
              <div
                style={{
                  background: '#FAFAFA',
                  borderBottom: '1px solid rgba(15, 23, 42, 0.06)',
                  padding: '8px 16px 9px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    fontSize: 11,
                    fontWeight: 600,
                    color: '#18181B',
                  }}
                >
                  <span className="studio-mono">9:41</span>
                  <span
                    aria-hidden="true"
                    style={{
                      width: 72,
                      height: 16,
                      borderRadius: 999,
                      background: '#09090B',
                    }}
                  />
                  <span className="studio-mono" style={{ fontSize: 10.5, color: '#52525B' }}>
                    5G · 100%
                  </span>
                </div>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    fontSize: 11.5,
                    color: '#52525B',
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <span
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: '50%',
                        background: activeThemeMeta.primary,
                      }}
                    />
                    <span style={{ fontWeight: 600, color: '#09090B' }}>
                      {activeThemeMeta.name}
                    </span>
                  </span>
                  <span className="studio-mono" style={{ fontSize: 10.5, color: '#71717A' }}>
                    375px · #js_content
                  </span>
                </div>
              </div>

              <div
                className="wechat-device-preview"
                style={{
                  backgroundColor: activeThemeMeta.dark_mode ? '#14181F' : '#FFFFFF',
                  maxHeight: 650,
                }}
                dangerouslySetInnerHTML={{
                  __html:
                    currentHtml ||
                    '<p style="color:#64748b;font-size:13.5px;">点击「一键生成三端旗舰成片」或「重新生成」，此处实时预览 375px 微信公众号内联富文本稿件。</p>',
                }}
              />
            </div>
          </div>
        </div>
      ) : null}

      {/* ===================== STAGE 03: DOUYIN 9:16 CLAUDE ARTIFACTS SPLIT STAGE ===================== */}
      {stage === 'douyin' ? (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 20,
            alignItems: 'flex-start',
          }}
        >
          {/* Left Column: Production Controls, 8-Shot Storyboard, Cover & Caption */}
          <div
            style={{
              flex: '1 1 380px',
              minWidth: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            {/* Header & Export Actions */}
            <div style={{ ...CLEAN_PANEL_STYLE, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: 15,
                      fontWeight: 650,
                      color: '#09090B',
                    }}
                  >
                    {stripEmojis(dy.title || campaignTitle(currentCampaign) || '抖音 9:16 竖屏工程')}
                  </div>
                  <div
                    className="studio-mono"
                    style={{ marginTop: 3, fontSize: 11.5, color: '#71717A' }}
                  >
                    720×1280 · H.264/AAC · {douyinShots.length || 8} 镜快切 · 右14% / 底20% 零遮挡校验
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    disabled={busyStage === 'douyin'}
                    onClick={() => void handleRegenerateStage('douyin')}
                    style={{
                      appearance: 'none',
                      border: 'none',
                      background: '#F4F4F5',
                      color: '#27272A',
                      height: 32,
                      padding: '0 11px',
                      borderRadius: 8,
                      fontSize: 12,
                      fontWeight: 500,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      cursor: busyStage === 'douyin' ? 'wait' : 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <RefreshCw size={12} />
                    {busyStage === 'douyin' ? '渲染中...' : '重新生成'}
                  </button>

                  {dy.jianying_zip_url ? (
                    <button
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
                      style={{
                        appearance: 'none',
                        border: 'none',
                        background: '#F4F4F5',
                        color: '#27272A',
                        height: 32,
                        padding: '0 11px',
                        borderRadius: 8,
                        fontSize: 12,
                        fontWeight: 500,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      <Download size={12} />
                      剪映草稿 (.zip)
                    </button>
                  ) : null}

                  <button
                    type="button"
                    disabled={importingTarget === 'trinity_douyin'}
                    onClick={() => void handleSendToOmniCut('trinity_douyin')}
                    style={{
                      appearance: 'none',
                      border: 'none',
                      background: '#09090B',
                      color: '#FFFFFF',
                      height: 32,
                      padding: '0 13px',
                      borderRadius: 8,
                      fontSize: 12,
                      fontWeight: 600,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      cursor: importingTarget === 'trinity_douyin' ? 'wait' : 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <Scissors size={12} />
                    {importingTarget === 'trinity_douyin' ? '载入轨道中...' : '送入时间轴精剪'}
                  </button>
                </div>
              </div>
            </div>

            {/* 8-Shot Fast-Cut Interactive Storyboard */}
            <div style={{ ...CLEAN_PANEL_STYLE, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: 13.5, fontWeight: 650, color: '#09090B' }}>
                  8 镜快切分镜脚本（点击镜头实时定位右侧播放器）
                </span>
                <span className="studio-mono" style={{ fontSize: 11.5, color: '#71717A' }}>
                  {douyinShots.length} Shots
                </span>
              </div>

              {douyinShots.length === 0 ? (
                <Text size="2" color="gray">
                  生成抖音成片后，此处列出 0-2.8s 钩子卡、B-Roll 镜头、数据对比卡与互动尾卡。
                </Text>
              ) : (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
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
                        border: 'none',
                        textAlign: 'left',
                        padding: '10px 12px',
                        borderRadius: 10,
                        background: '#F8FAFC',
                        boxShadow: '0 0 0 1px rgba(15, 23, 42, 0.055)',
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 5,
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 6,
                        }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <span
                            className="studio-mono"
                            style={{ fontSize: 11, fontWeight: 700, color: '#09090B' }}
                          >
                            #{String(shot.index).padStart(2, '0')}
                          </span>
                          <span
                            style={{
                              fontSize: 10.5,
                              padding: '1px 6px',
                              borderRadius: 6,
                              background: '#FFFFFF',
                              color: '#52525B',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {shot.role}
                          </span>
                        </span>
                        <span className="studio-mono" style={{ fontSize: 10.5, color: '#71717A' }}>
                          {formatChapterTimestamp(shot.startSec)} · {shot.durationSec.toFixed(1)}s
                        </span>
                      </div>
                      <div style={{ fontSize: 12.5, fontWeight: 600, color: '#09090B' }}>
                        {shot.title}
                      </div>
                      <div style={{ fontSize: 11.5, color: '#52525B', lineHeight: 1.48 }}>
                        {shot.narration}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* 1080x1440 Cover + Publish Copy & Pinned Comment */}
            <div
              style={{
                ...CLEAN_PANEL_STYLE,
                display: 'grid',
                gridTemplateColumns: '140px minmax(0, 1fr)',
                gap: 16,
                alignItems: 'start',
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 11.5, fontWeight: 600, color: '#71717A' }}>
                  3:4 竖版封面
                </span>
                {dy.cover_url ? (
                  <img
                    src={safeUrl(dy.cover_url)}
                    alt="抖音 1080x1440 封面"
                    style={{
                      width: '100%',
                      aspectRatio: '3 / 4',
                      objectFit: 'cover',
                      borderRadius: 10,
                      boxShadow: '0 0 0 1px rgba(15, 23, 42, 0.08)',
                    }}
                  />
                ) : (
                  <div
                    style={{
                      aspectRatio: '3 / 4',
                      borderRadius: 10,
                      background: '#F8FAFC',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 11,
                      color: '#71717A',
                    }}
                  >
                    1080×1440
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      fontSize: 13,
                      fontWeight: 650,
                      color: '#09090B',
                    }}
                  >
                    <Hash size={13} />
                    发布文案、话题标签与置顶评论
                  </span>
                  <button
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
                    style={{
                      appearance: 'none',
                      border: 'none',
                      background: '#F4F4F5',
                      color: '#18181B',
                      height: 26,
                      padding: '0 10px',
                      borderRadius: 7,
                      fontSize: 11.5,
                      fontWeight: 500,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <Copy size={11} />
                    复制文案
                  </button>
                </div>

                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: '#F8FAFC',
                    fontSize: 12.5,
                    lineHeight: 1.6,
                    color: '#27272A',
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {stripEmojis(
                    (dy as Record<string, unknown>).caption_with_hashtags ||
                      dy.caption ||
                      '生成抖音成片后自动合成发布文案与垂类话题标签。',
                  )}
                </div>

                {Boolean((dy as Record<string, unknown>).pinned_comment) ? (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      fontSize: 12,
                      color: '#52525B',
                    }}
                  >
                    <span>
                      置顶引导：{stripEmojis((dy as Record<string, unknown>).pinned_comment)}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        void copyPlainText(
                          stripEmojis((dy as Record<string, unknown>).pinned_comment),
                        ).then(() => toast.success('置顶评论引导语已复制'));
                      }}
                      style={{
                        appearance: 'none',
                        border: 'none',
                        background: 'transparent',
                        color: '#09090B',
                        fontSize: 11.5,
                        fontWeight: 600,
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      复制置顶语
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          </div>

          {/* Right Column: Soft #F3F4F6 Studio Backdrop Stage framing 9:16 Douyin Phone Bezel Player */}
          <div
            style={{
              ...STUDIO_STAGE_MAT_STYLE,
              flex: '0 0 380px',
              maxWidth: '100%',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 14,
            }}
          >
            {/* Interactive Safe-Zone Overlay Switch Bar */}
            <div
              style={{
                width: 312,
                maxWidth: '100%',
                padding: '7px 12px',
                borderRadius: 999,
                background: 'rgba(255, 255, 255, 0.9)',
                boxShadow: '0 1px 3px rgba(15, 23, 42, 0.06), 0 0 0 1px rgba(15, 23, 42, 0.06)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 12,
                  fontWeight: 550,
                  color: '#09090B',
                  whiteSpace: 'nowrap',
                }}
              >
                <ShieldCheck size={14} />
                抖音 UI 安全区遮罩
              </span>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="studio-mono" style={{ fontSize: 11, color: '#71717A' }}>
                  {fmtDuration(dy.duration_sec)}
                </span>
                <Switch
                  size="1"
                  checked={showDouyinSafeZone}
                  onCheckedChange={setShowDouyinSafeZone}
                  aria-label="抖音 UI 安全区参考线"
                />
              </div>
            </div>

            {/* Realistic 9:16 Douyin Phone Bezel */}
            <div
              style={{
                width: 312,
                maxWidth: '100%',
                padding: 8,
                borderRadius: 32,
                background: '#09090B',
                boxShadow:
                  '0 22px 44px -14px rgba(15, 23, 42, 0.24), 0 0 0 1px rgba(255, 255, 255, 0.14)',
              }}
            >
              <div
                style={{
                  width: '100%',
                  aspectRatio: '9 / 16',
                  borderRadius: 24,
                  overflow: 'hidden',
                  position: 'relative',
                  background: '#090B0E',
                }}
              >
                {/* Top Dynamic Notch Pill */}
                <div
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    top: 8,
                    left: '50%',
                    transform: 'translateX(-50%)',
                    width: 64,
                    height: 14,
                    borderRadius: 999,
                    background: 'rgba(0, 0, 0, 0.72)',
                    zIndex: 5,
                    pointerEvents: 'none',
                  }}
                />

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
                  <div
                    style={{
                      height: '100%',
                      padding: 20,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 8,
                      color: '#94A3B8',
                      textAlign: 'center',
                    }}
                  >
                    <Smartphone size={24} />
                    <span style={{ fontSize: 13, color: '#CBD5E1' }}>尚未生成抖音 9:16 视频</span>
                  </div>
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
                          borderRadius: 4,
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
                      }}
                    >
                      <span
                        className="studio-mono"
                        style={{
                          fontSize: 9.5,
                          color: '#FECACA',
                          background: 'rgba(9, 11, 14, 0.72)',
                          padding: '1px 5px',
                          borderRadius: 4,
                        }}
                      >
                        底部 20% 文案与标题遮挡禁区
                      </span>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* ===================== STAGE 04: BILIBILI 16:9 CLAUDE ARTIFACTS SPLIT STAGE ===================== */}
      {stage === 'bilibili' ? (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 20,
            alignItems: 'flex-start',
          }}
        >
          {/* Left Column: Controls, Chapter Outline, Cover & Subtitle Engineering */}
          <div
            style={{
              flex: '1 1 340px',
              minWidth: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            {/* Header & Export Actions */}
            <div style={{ ...CLEAN_PANEL_STYLE, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 7,
                    fontSize: 15,
                    fontWeight: 650,
                    color: '#09090B',
                  }}
                >
                  <Tv size={15} />
                  <span>
                    {stripEmojis(
                      bili.title || campaignTitle(currentCampaign) || 'B站 16:9 分章节深度长视频',
                    )}
                  </span>
                </div>
                <span className="studio-mono" style={{ fontSize: 11.5, color: '#71717A' }}>
                  1280×720 16:9 · 时长 {fmtDuration(bili.duration_sec)} · {biliChapters.length} 章节 · 阿泽 × 知夏双主讲
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  disabled={busyStage === 'bilibili'}
                  onClick={() => void handleRegenerateStage('bilibili')}
                  style={{
                    appearance: 'none',
                    border: 'none',
                    background: '#F4F4F5',
                    color: '#27272A',
                    height: 30,
                    padding: '0 10px',
                    borderRadius: 8,
                    fontSize: 12,
                    fontWeight: 500,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    cursor: busyStage === 'bilibili' ? 'wait' : 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <RefreshCw size={12} />
                  {busyStage === 'bilibili' ? '合成中...' : '重新生成'}
                </button>

                <button
                  type="button"
                  onClick={() => void handleCopyBiliChapters()}
                  style={{
                    appearance: 'none',
                    border: 'none',
                    background: '#F4F4F5',
                    color: '#27272A',
                    height: 30,
                    padding: '0 10px',
                    borderRadius: 8,
                    fontSize: 12,
                    fontWeight: 500,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <Copy size={12} />
                  复制 00:00 章节简介
                </button>

                {Boolean((bili as Record<string, unknown>).jianying_zip_url) ? (
                  <button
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
                    style={{
                      appearance: 'none',
                      border: 'none',
                      background: '#F4F4F5',
                      color: '#27272A',
                      height: 30,
                      padding: '0 10px',
                      borderRadius: 8,
                      fontSize: 12,
                      fontWeight: 500,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <Download size={12} />
                    剪映草稿 (.zip)
                  </button>
                ) : null}

                <button
                  type="button"
                  disabled={importingTarget === 'trinity_bilibili'}
                  onClick={() => void handleSendToOmniCut('trinity_bilibili')}
                  style={{
                    appearance: 'none',
                    border: 'none',
                    background: '#09090B',
                    color: '#FFFFFF',
                    height: 30,
                    padding: '0 12px',
                    borderRadius: 8,
                    fontSize: 12,
                    fontWeight: 600,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    cursor: importingTarget === 'trinity_bilibili' ? 'wait' : 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <Film size={12} />
                  {importingTarget === 'trinity_bilibili' ? '载入轨道中...' : '送入时间轴精剪'}
                </button>
              </div>
            </div>

            {/* Interactive Chapter List */}
            <div style={{ ...CLEAN_PANEL_STYLE, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 13.5,
                    fontWeight: 650,
                    color: '#09090B',
                  }}
                >
                  <Clock size={14} />
                  分段章节目录
                </span>
                <span className="studio-mono" style={{ fontSize: 11, color: '#71717A' }}>
                  点击时间码跳转
                </span>
              </div>

              {biliChapters.length === 0 ? (
                <Text size="2" color="gray">
                  生成长视频后，此处展示可点击定位的分段章节时间轴。
                </Text>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {biliChapters.map((ch) => {
                    const isCurrent = activeChapterIdx === ch.index;
                    return (
                      <button
                        key={ch.index}
                        type="button"
                        onClick={() => handleSeekBilibili(ch.startSec, ch.index)}
                        style={{
                          appearance: 'none',
                          border: 'none',
                          textAlign: 'left',
                          padding: '9px 11px',
                          borderRadius: 10,
                          background: isCurrent ? '#FAFAFA' : '#FFFFFF',
                          boxShadow: isCurrent
                            ? '0 0 0 1.5px #09090B'
                            : '0 0 0 1px rgba(15, 23, 42, 0.065)',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 10,
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            minWidth: 0,
                          }}
                        >
                          <span
                            className="studio-mono"
                            style={{
                              fontSize: 11,
                              fontWeight: 600,
                              padding: '2px 7px',
                              borderRadius: 6,
                              background: isCurrent ? '#09090B' : '#F4F4F5',
                              color: isCurrent ? '#FFFFFF' : '#3F3F46',
                              whiteSpace: 'nowrap',
                              flexShrink: 0,
                            }}
                          >
                            {ch.timestamp}
                          </span>
                          <span
                            style={{
                              fontSize: 13,
                              fontWeight: isCurrent ? 600 : 500,
                              color: '#09090B',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {ch.title}
                          </span>
                        </div>

                        <span
                          className="studio-mono"
                          style={{ fontSize: 11, color: '#71717A', flexShrink: 0 }}
                        >
                          {fmtDuration(ch.durationSec)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Cover + .bcc/.srt Subtitles + Submission Description */}
            <div style={{ ...CLEAN_PANEL_STYLE, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '150px minmax(0, 1fr)',
                  gap: 12,
                  alignItems: 'start',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                    <span style={{ color: '#71717A', fontWeight: 600 }}>1146×717 封面</span>
                    {bili.cover_url ? (
                      <a
                        href={safeUrl(bili.cover_url)}
                        download="bilibili_cover_1146x717.png"
                        style={{
                          color: '#09090B',
                          textDecoration: 'none',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 2,
                        }}
                      >
                        下载 <ExternalLink size={10} />
                      </a>
                    ) : null}
                  </div>
                  {bili.cover_url ? (
                    <img
                      src={safeUrl(bili.cover_url)}
                      alt="B站 1146x717 封面"
                      style={{
                        width: '100%',
                        aspectRatio: '1146 / 717',
                        objectFit: 'cover',
                        borderRadius: 8,
                        boxShadow: '0 0 0 1px rgba(15, 23, 42, 0.08)',
                      }}
                    />
                  ) : (
                    <div
                      style={{
                        aspectRatio: '1146 / 717',
                        borderRadius: 8,
                        background: '#F8FAFC',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 11,
                        color: '#71717A',
                      }}
                    >
                      1146×717
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
                  <span style={{ fontSize: 12, fontWeight: 600, color: '#09090B' }}>
                    外挂字幕与剪映附件
                  </span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {Boolean((bili as Record<string, unknown>).bcc_url) ? (
                      <a
                        href={safeUrl((bili as Record<string, unknown>).bcc_url)}
                        download="bilibili_subtitles.bcc"
                        style={{
                          padding: '5px 10px',
                          borderRadius: 7,
                          background: '#F4F4F5',
                          color: '#18181B',
                          fontSize: 11.5,
                          fontWeight: 500,
                          textDecoration: 'none',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        <Download size={11} />
                        B站 .bcc 字幕
                      </a>
                    ) : null}
                    {Boolean((bili as Record<string, unknown>).srt_url) ? (
                      <a
                        href={safeUrl((bili as Record<string, unknown>).srt_url)}
                        download="bilibili_subtitles.srt"
                        style={{
                          padding: '5px 10px',
                          borderRadius: 7,
                          background: '#F4F4F5',
                          color: '#18181B',
                          fontSize: 11.5,
                          fontWeight: 500,
                          textDecoration: 'none',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        <Download size={11} />
                        通用 .srt 字幕
                      </a>
                    ) : null}
                    {Boolean((bili as Record<string, unknown>).jianying_zip_url) ? (
                      <a
                        href={safeUrl((bili as Record<string, unknown>).jianying_zip_url)}
                        download="bilibili_16x9_jianying.zip"
                        style={{
                          padding: '5px 10px',
                          borderRadius: 7,
                          background: '#F4F4F5',
                          color: '#18181B',
                          fontSize: 11.5,
                          fontWeight: 500,
                          textDecoration: 'none',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        <Download size={11} />
                        16:9 剪映 .zip
                      </a>
                    ) : null}
                  </div>

                  {(bili.tags || []).length > 0 ? (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                      {(bili.tags || []).slice(0, 6).map((tag, idx) => (
                        <span
                          key={idx}
                          style={{
                            fontSize: 11,
                            padding: '1px 7px',
                            borderRadius: 999,
                            background: '#F8FAFC',
                            color: '#52525B',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          #{stripEmojis(tag)}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>

              <div
                className="studio-mono"
                style={{
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: '#F8FAFC',
                  fontSize: 11.5,
                  lineHeight: 1.6,
                  color: '#3F3F46',
                  maxHeight: 140,
                  overflowY: 'auto',
                  whiteSpace: 'pre-wrap',
                }}
              >
                {stripEmojis(
                  (bili as Record<string, unknown>).description_with_chapters ||
                    bili.description ||
                    biliChapters.map((c) => `${c.timestamp} ${c.title}`).join('\n') ||
                    '生成长视频后自动输出带 00:00 时间轴的 B站投稿简介。',
                )}
              </div>
            </div>
          </div>

          {/* Right Column: Soft #F3F4F6 Studio Backdrop Stage framing 16:9 Bilibili Cinema Player */}
          <div
            style={{
              ...STUDIO_STAGE_MAT_STYLE,
              flex: '1.25 1 440px',
              minWidth: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            {/* 16:9 Cinema Frame with Persistent Top Segmented Chapter Progress Bar */}
            <div
              style={{
                width: '100%',
                borderRadius: 14,
                overflow: 'hidden',
                background: '#09090B',
                boxShadow:
                  '0 20px 42px -14px rgba(15, 23, 42, 0.22), 0 0 0 1px rgba(15, 23, 42, 0.14)',
              }}
            >
              {/* Persistent Top Segmented Chapter Progress Bar */}
              <div
                style={{
                  padding: '10px 14px 8px',
                  background: '#121317',
                  borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 7,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    fontSize: 11.5,
                    color: '#E4E4E7',
                  }}
                >
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      minWidth: 0,
                      overflow: 'hidden',
                    }}
                  >
                    <span
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: '50%',
                        background: '#38BDF8',
                        flexShrink: 0,
                      }}
                    />
                    <span
                      style={{
                        fontWeight: 600,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {biliChapters[activeChapterIdx]
                        ? `${biliChapters[activeChapterIdx].timestamp} · ${biliChapters[activeChapterIdx].title}`
                        : 'B站 16:9 分章节影院预览'}
                    </span>
                  </span>
                  <span
                    className="studio-mono"
                    style={{ fontSize: 10.5, color: '#A1A1AA', whiteSpace: 'nowrap' }}
                  >
                    {biliChapters.length > 0
                      ? `CH ${activeChapterIdx + 1}/${biliChapters.length}`
                      : '16:9 HD'}
                  </span>
                </div>

                {/* Segmented Bar */}
                {biliChapters.length > 0 ? (
                  <div
                    role="group"
                    aria-label="B站分段章节进度条"
                    style={{
                      display: 'flex',
                      gap: 3,
                      width: '100%',
                      height: 6,
                    }}
                  >
                    {biliChapters.map((ch) => {
                      const isActive = ch.index === activeChapterIdx;
                      const isPassed = ch.index < activeChapterIdx;
                      const weight = Math.max(4, ch.durationSec || 15) / totalBiliChapterDuration;
                      return (
                        <button
                          key={ch.index}
                          type="button"
                          title={`${ch.timestamp} ${ch.title}`}
                          onClick={() => handleSeekBilibili(ch.startSec, ch.index)}
                          style={{
                            appearance: 'none',
                            border: 'none',
                            padding: 0,
                            flex: `${Math.max(1, Math.round(weight * 100))} 1 0%`,
                            height: '100%',
                            borderRadius: 999,
                            background: isActive
                              ? '#38BDF8'
                              : isPassed
                                ? 'rgba(255, 255, 255, 0.55)'
                                : 'rgba(255, 255, 255, 0.18)',
                            cursor: 'pointer',
                            transition: 'background-color 140ms ease',
                          }}
                        />
                      );
                    })}
                  </div>
                ) : null}
              </div>

              {/* 16:9 Video Viewport */}
              <div
                style={{
                  width: '100%',
                  aspectRatio: '16 / 9',
                  background: '#090B0E',
                }}
              >
                {bili.video_url ? (
                  <video
                    ref={biliVideoRef}
                    src={safeUrl(bili.video_url)}
                    poster={bili.cover_url ? safeUrl(bili.cover_url) : undefined}
                    controls
                    preload="metadata"
                    onTimeUpdate={handleBiliTimeUpdate}
                    style={{
                      width: '100%',
                      height: '100%',
                      display: 'block',
                      objectFit: 'contain',
                    }}
                  />
                ) : (
                  <div
                    style={{
                      height: '100%',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 8,
                      color: '#94A3B8',
                    }}
                  >
                    <Tv size={26} />
                    <span style={{ fontSize: 13, color: '#CBD5E1' }}>尚未生成 B站 16:9 长视频</span>
                  </div>
                )}
              </div>
            </div>

            {/* Clickable 00:00 Chapter Chips on Studio Stage */}
            {biliChapters.length > 0 ? (
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 6,
                }}
              >
                {biliChapters.map((ch) => {
                  const isCurrent = activeChapterIdx === ch.index;
                  return (
                    <button
                      key={ch.index}
                      type="button"
                      onClick={() => handleSeekBilibili(ch.startSec, ch.index)}
                      style={{
                        appearance: 'none',
                        border: 'none',
                        height: 28,
                        padding: '0 10px',
                        borderRadius: 999,
                        background: isCurrent ? '#09090B' : '#FFFFFF',
                        color: isCurrent ? '#FFFFFF' : '#27272A',
                        boxShadow: isCurrent
                          ? '0 2px 6px rgba(9, 9, 11, 0.18)'
                          : '0 1px 2px rgba(15, 23, 42, 0.05), 0 0 0 1px rgba(15, 23, 42, 0.06)',
                        fontSize: 11.5,
                        fontWeight: isCurrent ? 600 : 500,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      <span
                        className="studio-mono"
                        style={{
                          fontSize: 10.5,
                          color: isCurrent ? '#38BDF8' : '#71717A',
                        }}
                      >
                        {ch.timestamp}
                      </span>
                      <span>{ch.title.slice(0, 16)}</span>
                      <ArrowRight size={10} style={{ opacity: 0.65 }} />
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}

export default TrinityPage;
