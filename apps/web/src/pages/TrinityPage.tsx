import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Bot,
  Calendar,
  Clapperboard,
  Download,
  FileText,
  Film,
  Flame,
  Mic,
  Play,
  RefreshCw,
  Send,
  Sparkles,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, asList, fmtDate, normalizeArray } from '@/lib/api';
import { safeUrl, stripEmojis } from '@/lib/runtime';
import { useStudioStore } from '@/store/useStudioStore';
import type { TopicMeta } from '@/types/models';

/* ---------------- Helpers & Friendly Label Maps ---------------- */

const THEME_DISPLAY_META: Record<string, { label: string; accent: string }> = {
  wenyan_orangeheart: { label: '文颜·橙心', accent: '#EF7060' },
  wenyan_lapis: { label: '文颜·青金石', accent: '#386797' },
  wenyan_pie: { label: '文颜·少数派', accent: '#D7191A' },
  wenyan_phycat: { label: '文颜·猫薄荷', accent: '#16A085' },
  wenyan_maize: { label: '文颜·柔和麦黄', accent: '#D49B35' },
  wenyan_rainbow: { label: '文颜·清新彩虹', accent: '#6366F1' },
  vermilion_editorial: { label: '朱砂刊首', accent: '#E34D1C' },
  emerald_biz: { label: '翡翠商参', accent: '#1D8559' },
  warm_essay: { label: '暖纸随笔', accent: '#9A5B32' },
  swiss_minimal: { label: '瑞士极简', accent: '#111317' },
  midnight_tech: { label: '午夜极客', accent: '#0284C7' },
  ocean_brief: { label: '深海简报', accent: '#0F5B8E' },
  bamboo_note: { label: '竹青手记', accent: '#3E6B4F' },
  amber_journal: { label: '琥珀日志', accent: '#C27803' },
};

const PLATFORM_NAME_MAP: Record<string, string> = {
  wechat_mp: '公众号',
  wechat: '公众号',
  wechat_channels: '视频号',
  channels: '视频号',
  douyin: '抖音',
  bilibili: 'B站',
  xiaohongshu: '小红书',
  xhs: '小红书',
  zhihu: '知乎',
  weibo: '微博',
  toutiao: '今日头条',
  '36kr': '36氪',
  sspai: '少数派',
  github: 'GitHub',
  hackernews: 'HN',
  v2ex: 'V2EX',
  ithome: 'IT之家',
  juejin: '掘金',
  baidu: '百度',
  kuaishou: '快手',
};

function friendlyPlatformName(raw: unknown): string {
  const clean = stripEmojis(raw).trim();
  if (!clean) return '热榜';
  const mapped = PLATFORM_NAME_MAP[clean.toLowerCase()];
  return mapped || clean;
}

function resolveCoverImageUrl(...candidates: Array<unknown>): string {
  for (const raw of candidates) {
    if (typeof raw !== 'string') continue;
    const val = raw.trim();
    if (!val) continue;
    if (val.startsWith('/media/') || val.startsWith('http://') || val.startsWith('https://')) {
      return val;
    }
    const storageIdx = val.indexOf('/storage/');
    if (storageIdx >= 0) {
      return `/media/${val.slice(storageIdx + '/storage/'.length)}`;
    }
  }
  return '';
}

function formatClockDuration(sec: unknown): string {
  const n = Number(sec || 0);
  if (!Number.isFinite(n) || n <= 0) return '00:45';
  const totalSec = Math.max(1, Math.round(n));
  const mm = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const ss = String(totalSec % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function formatWordCount(count: unknown, fallbackText = ''): string {
  const n = Number(count || 0);
  const effective = n > 0 ? n : fallbackText.length;
  if (!effective || effective <= 0) return '2,400 字';
  return `${effective.toLocaleString('zh-CN')} 字`;
}

function toTimestampMs(iso: unknown): number {
  if (!iso) return 0;
  const ms = new Date(String(iso)).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

type DraftFilterKey = 'all' | 'article' | 'nle' | 'video';
type HotSignalTabKey = 'trends' | 'aihot';

interface UnifiedDraftCard {
  uid: string;
  kind: 'article' | 'nle' | 'video' | 'podcast';
  filterGroup: Exclude<DraftFilterKey, 'all'>;
  rawId: string | number;
  title: string;
  subtitle: string;
  topic: string;
  coverUrl: string;
  typeLabel: string;
  aspectRatio?: string;
  durationLabel?: string;
  wordCountLabel?: string;
  themeLabel?: string;
  themeAccent?: string;
  timestamp: string;
  sortMs: number;
}

interface WorkbenchTrendRow {
  uid: string;
  rawId?: string | number;
  sourceKind: 'trend' | 'aihot';
  platformTag: string;
  title: string;
  metricText: string;
  url?: string;
  rawPlatform?: string;
}

interface WorkbenchCalendarRow {
  id: string | number;
  title: string;
  stageKey: 'drafting' | 'review' | 'scheduled' | 'published';
  stageLabel: string;
  platformTag: string;
  timeText: string;
}

const WORKBENCH_SCOPED_CSS = `
#view-workbench .wb-quick-input-shell {
  background: #FFFFFF;
  border-radius: 14px;
  padding: 7px 8px 7px 14px;
  display: flex;
  align-items: center;
  gap: 10px;
  box-shadow: 0 6px 24px -6px rgba(15, 23, 42, 0.07), 0 0 0 1px rgba(15, 23, 42, 0.075);
  transition: box-shadow 160ms ease;
}

#view-workbench .wb-quick-input-shell:focus-within {
  box-shadow: 0 10px 28px -6px rgba(15, 23, 42, 0.11), 0 0 0 1.5px rgba(9, 9, 11, 0.2);
}

#view-workbench .wb-entry-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}

@media (max-width: 1120px) {
  #view-workbench .wb-entry-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 600px) {
  #view-workbench .wb-entry-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

#view-workbench .wb-entry-card {
  appearance: none;
  border: none;
  text-align: left;
  background: #FFFFFF;
  border-radius: 13px;
  padding: 14px 15px;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.035), 0 0 0 1px rgba(15, 23, 42, 0.065);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  cursor: pointer;
  transition: transform 140ms ease, box-shadow 140ms ease, background-color 140ms ease;
  min-width: 0;
}

#view-workbench .wb-entry-card:hover {
  background: #FAFAFA;
  transform: translateY(-1px);
  box-shadow: 0 8px 20px -8px rgba(15, 23, 42, 0.1), 0 0 0 1px rgba(15, 23, 42, 0.11);
}

#view-workbench .wb-entry-card .wb-entry-arrow {
  color: #A1A1AA;
  flex-shrink: 0;
  transition: transform 140ms ease, color 140ms ease;
}

#view-workbench .wb-entry-card:hover .wb-entry-arrow {
  color: #09090B;
  transform: translate(1.5px, -1.5px);
}

#view-workbench .wb-drafts-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
  gap: 14px;
}

#view-workbench .wb-draft-card {
  appearance: none;
  border: none;
  padding: 0;
  text-align: left;
  background: #FFFFFF;
  border-radius: 13px;
  overflow: hidden;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.035), 0 0 0 1px rgba(15, 23, 42, 0.065);
  display: flex;
  flex-direction: column;
  cursor: pointer;
  transition: transform 150ms ease, box-shadow 150ms ease;
  min-width: 0;
}

#view-workbench .wb-draft-card:hover {
  transform: translateY(-1.5px);
  box-shadow: 0 10px 24px -8px rgba(15, 23, 42, 0.11), 0 0 0 1px rgba(15, 23, 42, 0.12);
}

#view-workbench .wb-bottom-split {
  display: grid;
  grid-template-columns: minmax(0, 1.45fr) minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}

@media (max-width: 1040px) {
  #view-workbench .wb-bottom-split {
    grid-template-columns: minmax(0, 1fr);
  }
}

#view-workbench .wb-trend-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9.5px 16px;
  transition: background-color 110ms ease;
}

#view-workbench .wb-trend-row:hover {
  background: #F8FAFC;
}

#view-workbench .wb-schedule-row {
  appearance: none;
  border: none;
  width: 100%;
  text-align: left;
  background: transparent;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9.5px 14px;
  cursor: pointer;
  transition: background-color 110ms ease;
}

#view-workbench .wb-schedule-row:hover {
  background: #F8FAFC;
}
`;

export function TrinityPage() {
  const activeTopic = useStudioStore((s) => s.activeTopic);
  const syncVersion = useStudioStore((s) => s.syncVersion);
  const navigateTo = useStudioStore((s) => s.navigateTo);
  const setActiveTopic = useStudioStore((s) => s.setActiveTopic);
  const setActiveArticleId = useStudioStore((s) => s.setActiveArticleId);
  const setActiveNleProjectId = useStudioStore((s) => s.setActiveNleProjectId);
  const setActiveVideoId = useStudioStore((s) => s.setActiveVideoId);
  const queueCopilotPrompt = useStudioStore((s) => s.queueCopilotPrompt);
  const setCopilotOpen = useStudioStore((s) => s.setCopilotOpen);
  const refreshOverview = useStudioStore((s) => s.refreshOverview);

  const [quickInput, setQuickInput] = useState<string>(activeTopic || '');
  const [draftFilter, setDraftFilter] = useState<DraftFilterKey>('all');
  const [hotTab, setHotTab] = useState<HotSignalTabKey>('trends');
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [brokenCoverUids, setBrokenCoverUids] = useState<Record<string, boolean>>({});

  // Live workspace data
  const [articles, setArticles] = useState<Array<Record<string, any>>>([]);
  const [nleProjects, setNleProjects] = useState<Array<Record<string, any>>>([]);
  const [videos, setVideos] = useState<Array<Record<string, any>>>([]);
  const [podcasts, setPodcasts] = useState<Array<Record<string, any>>>([]);
  const [trends, setTrends] = useState<Array<Record<string, any>>>([]);
  const [aihotItems, setAihotItems] = useState<Array<Record<string, any>>>([]);
  const [calendarItems, setCalendarItems] = useState<Array<Record<string, any>>>([]);
  const [rawStageCounts, setRawStageCounts] = useState<Record<string, number> | null>(null);

  const loadWorkbenchData = useCallback(async () => {
    const [artRes, nleRes, vidRes, podRes, trRes, aiRes, calRes] = await Promise.all([
      api.editorial.articles(8).catch(() => null),
      api.nle.projects(12).catch(() => null),
      api.video.projects(6).catch(() => null),
      api.podcast.list(4).catch(() => null),
      api.crawlers.trends({ limit: 12 }).catch(() => null),
      api.aihot.items({ limit: 12 }).catch(() => null),
      api.calendar.items({ limit: 40 }).catch(() => null),
    ]);

    if (artRes) setArticles(asList<Record<string, any>>(artRes, ['articles', 'items']));
    if (nleRes) setNleProjects(asList<Record<string, any>>(nleRes, ['projects', 'items']));
    if (vidRes) setVideos(asList<Record<string, any>>(vidRes, ['projects', 'items']));
    if (podRes) setPodcasts(asList<Record<string, any>>(podRes, ['episodes', 'podcasts', 'items']));
    if (trRes) setTrends(asList<Record<string, any>>(trRes, ['trends', 'items']));
    if (aiRes) setAihotItems(asList<Record<string, any>>(aiRes, ['items', 'data']));
    if (calRes) {
      setCalendarItems(asList<Record<string, any>>(calRes, ['items', 'calendar', 'data']));
      if (calRes.stage_counts && typeof calRes.stage_counts === 'object') {
        setRawStageCounts(calRes.stage_counts as Record<string, number>);
      }
    }
  }, []);

  useEffect(() => {
    void loadWorkbenchData();
  }, [loadWorkbenchData]);

  useEffect(() => {
    if (syncVersion > 0) {
      void loadWorkbenchData();
    }
  }, [loadWorkbenchData, syncVersion]);

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([loadWorkbenchData(), refreshOverview()]);
      toast.success('工作台数据已更新');
    } finally {
      setRefreshing(false);
    }
  };

  /* ---------------- Quick-Start Bar Actions ---------------- */

  const parseQuickInputPayload = () => {
    const raw = stripEmojis(quickInput).trim();
    const effective = raw || stripEmojis(activeTopic).trim();
    const isUrl = /^https?:\/\/\S+$/i.test(raw);
    const topicLabel = isUrl ? activeTopic || '参考链接解析与改写创作' : effective;
    const meta: TopicMeta | null = effective
      ? {
          source: 'custom',
          title: topicLabel,
          url: isUrl ? raw : undefined,
        }
      : null;
    return {
      raw,
      effective,
      isUrl,
      topicLabel,
      benchmarkUrl: isUrl ? raw : undefined,
      meta,
    };
  };

  const handleQuickWriteWechat = () => {
    const { effective, topicLabel, benchmarkUrl, meta } = parseQuickInputPayload();
    if (effective) {
      setActiveTopic(topicLabel, meta);
    }
    navigateTo('editorial', {
      topic: topicLabel || undefined,
      benchmark_url: benchmarkUrl,
    });
  };

  const handleQuickMakeVideo = () => {
    const { effective, topicLabel, benchmarkUrl, meta } = parseQuickInputPayload();
    if (effective) {
      setActiveTopic(topicLabel, meta);
    }
    navigateTo('video', {
      topic: topicLabel || undefined,
      benchmark_url: benchmarkUrl,
    });
  };

  const handleQuickAskCopilot = () => {
    const { raw, effective, isUrl, topicLabel, meta } = parseQuickInputPayload();
    if (effective && !isUrl) {
      setActiveTopic(topicLabel, meta);
    }
    setCopilotOpen(true);
    const promptToSend = raw
      ? isUrl
        ? `请解析这个链接的核心内容与亮点，并帮我规划公众号文章大纲与短视频脚本：${raw}`
        : `围绕「${raw}」帮我梳理差异化切入角度，生成公众号文章大纲与短视频脚本建议`
      : effective
        ? `围绕当前选题「${effective}」帮我规划创作大纲与多平台内容方案`
        : '帮我看看今天有哪些值得写的热点选题，并给出公众号与短视频切入建议';
    queueCopilotPrompt(promptToSend, true);
  };

  /* ---------------- Unified Recent Drafts Normalization ---------------- */

  const allDraftCards = useMemo<UnifiedDraftCard[]>(() => {
    const out: UnifiedDraftCard[] = [];

    for (const art of articles) {
      const id = art.id;
      const cleanTitle = stripEmojis(art.title || art.topic || `未命名文章 #${id}`);
      const themeKey = String(art.theme || 'vermilion_editorial');
      const themeMeta = THEME_DISPLAY_META[themeKey] || {
        label: stripEmojis(themeKey) || '微信排版',
        accent: '#09090B',
      };
      const mdBody = String(art.markdown_content || art.markdown || art.content_md || '');
      const ts = String(art.updated_at || art.created_at || '');
      out.push({
        uid: `article-${id}`,
        kind: 'article',
        filterGroup: 'article',
        rawId: id,
        title: cleanTitle,
        subtitle: stripEmojis(art.subtitle || mdBody.replace(/[#>*`\n-]+/g, ' ').trim()).slice(
          0,
          56,
        ),
        topic: stripEmojis(art.topic || cleanTitle),
        coverUrl: resolveCoverImageUrl(art.cover_url, art.cover_2p35_url, art.cover_path),
        typeLabel: '公众号文章',
        wordCountLabel: formatWordCount(art.word_count, mdBody),
        themeLabel: themeMeta.label,
        themeAccent: themeMeta.accent,
        timestamp: ts,
        sortMs: toTimestampMs(ts),
      });
    }

    for (const proj of nleProjects) {
      const id = proj.id ?? proj.project_id;
      const cleanTitle = stripEmojis(proj.title || `视频剪辑草稿 #${id}`);
      const ratio = String(proj.aspect_ratio || '9:16');
      const ts = String(proj.updated_at || proj.created_at || '');
      out.push({
        uid: `nle-${id}`,
        kind: 'nle',
        filterGroup: 'nle',
        rawId: id,
        title: cleanTitle,
        subtitle: '多轨时间轴工程',
        topic: cleanTitle,
        coverUrl: resolveCoverImageUrl(
          proj.cover_url,
          proj.thumbnail_url,
          proj.thumbnail_path,
        ),
        typeLabel: '视频剪辑草稿',
        aspectRatio: ratio,
        durationLabel: formatClockDuration(proj.duration_sec),
        timestamp: ts,
        sortMs: toTimestampMs(ts),
      });
    }

    for (const vid of videos) {
      const id = vid.id;
      const cleanTitle = stripEmojis(vid.title || vid.topic || `视频成片 #${id}`);
      const ratio = String(vid.aspect_ratio || '9:16');
      const ts = String(vid.updated_at || vid.created_at || '');
      out.push({
        uid: `video-${id}`,
        kind: 'video',
        filterGroup: 'video',
        rawId: id,
        title: cleanTitle,
        subtitle: friendlyPlatformName(vid.target_platform || '短视频成片'),
        topic: stripEmojis(vid.topic || cleanTitle),
        coverUrl: resolveCoverImageUrl(vid.cover_url, vid.cover_path),
        typeLabel: '视频成片',
        aspectRatio: ratio,
        durationLabel: formatClockDuration(vid.duration_sec),
        timestamp: ts,
        sortMs: toTimestampMs(ts),
      });
    }

    for (const ep of podcasts) {
      const id = ep.episode_id ?? ep.id ?? '1';
      const cleanTitle = stripEmojis(ep.title || ep.topic || `双人播客 #${id}`);
      const ratio = String(ep.aspect_ratio || '16:9');
      const ts = String(ep.created_at || '');
      out.push({
        uid: `podcast-${id}`,
        kind: 'podcast',
        filterGroup: 'video',
        rawId: id,
        title: cleanTitle,
        subtitle: '阿泽 × 知夏双人播客',
        topic: stripEmojis(ep.topic || cleanTitle),
        coverUrl: resolveCoverImageUrl(ep.cover_url, ep.cover_path),
        typeLabel: '双人播客',
        aspectRatio: ratio,
        durationLabel: formatClockDuration(ep.duration_sec),
        timestamp: ts,
        sortMs: toTimestampMs(ts),
      });
    }

    return out.sort((a, b) => b.sortMs - a.sortMs);
  }, [articles, nleProjects, podcasts, videos]);

  const draftGroupCounts = useMemo(() => {
    let article = 0;
    let nle = 0;
    let video = 0;
    for (const item of allDraftCards) {
      if (item.filterGroup === 'article') article += 1;
      else if (item.filterGroup === 'nle') nle += 1;
      else video += 1;
    }
    return {
      all: allDraftCards.length,
      article,
      nle,
      video,
    };
  }, [allDraftCards]);

  const visibleDraftCards = useMemo(() => {
    if (draftFilter === 'all') {
      // Ensure NLE drafts are always visible in the top mixed grid alongside recent articles & videos
      const nleTop = allDraftCards.filter((d) => d.filterGroup === 'nle').slice(0, 2);
      const picked = new Set(nleTop.map((d) => d.uid));
      const rest = allDraftCards.filter((d) => !picked.has(d.uid));
      return [...nleTop, ...rest].sort((a, b) => b.sortMs - a.sortMs).slice(0, 8);
    }
    return allDraftCards.filter((d) => d.filterGroup === draftFilter).slice(0, 12);
  }, [allDraftCards, draftFilter]);

  const handleOpenDraftCard = (card: UnifiedDraftCard) => {
    if (card.kind === 'article') {
      setActiveArticleId(card.rawId);
      if (card.topic) {
        setActiveTopic(card.topic, { source: 'custom', title: card.topic });
      }
      navigateTo('editorial', {
        article_id: card.rawId,
        topic: card.topic || undefined,
      });
      return;
    }

    if (card.kind === 'nle') {
      setActiveNleProjectId(card.rawId);
      navigateTo('omnicut', {
        project_id: card.rawId,
      });
      return;
    }

    if (card.kind === 'podcast') {
      if (card.topic) {
        setActiveTopic(card.topic, { source: 'custom', title: card.topic });
      }
      navigateTo('video', {
        tab: 'podcast',
        mode: 'podcast',
        topic: card.topic || undefined,
      });
      return;
    }

    setActiveVideoId(card.rawId);
    if (card.topic) {
      setActiveTopic(card.topic, { source: 'custom', title: card.topic });
    }
    navigateTo('video', {
      project_id: card.rawId,
      topic: card.topic || undefined,
    });
  };

  /* ---------------- Zone 3 Left: Top 7 Live Hot Signals ---------------- */

  const hotSignalRows = useMemo<WorkbenchTrendRow[]>(() => {
    if (hotTab === 'trends') {
      return trends.slice(0, 7).map((t, idx) => {
        const title = stripEmojis(t.title || `热点选题 #${idx + 1}`);
        const rawMetric = stripEmojis(
          t.hot_label ?? t.hot_display ?? t.hot_value ?? t.hot_score ?? '',
        );
        return {
          uid: `tr-${t.id ?? idx}`,
          rawId: t.id,
          sourceKind: 'trend',
          platformTag: friendlyPlatformName(t.platform_label || t.platform),
          title,
          metricText: rawMetric || '实时热搜',
          url: typeof t.url === 'string' ? t.url : undefined,
          rawPlatform: typeof t.platform === 'string' ? t.platform : undefined,
        };
      });
    }

    return aihotItems.slice(0, 7).map((item, idx) => {
      const title = stripEmojis(
        item.zh_title || item.title || item.original_title || `AI 动态 #${idx + 1}`,
      );
      const scoreNum = Number(item.final_score ?? item.total_score ?? item.quality_score ?? 0);
      return {
        uid: `ai-${item.id ?? idx}`,
        rawId: item.id,
        sourceKind: 'aihot',
        platformTag: stripEmojis(item.source_name || item.category || 'AI 资讯').slice(0, 12),
        title,
        metricText: scoreNum > 0 ? `${Math.round(scoreNum)} 分` : '精选',
        url: typeof item.url === 'string' ? item.url : undefined,
      };
    });
  }, [aihotItems, hotTab, trends]);

  const handleTrendAction = (row: WorkbenchTrendRow, target: 'editorial' | 'video') => {
    setActiveTopic(row.title, {
      source: row.sourceKind === 'trend' ? 'trend' : 'aihot',
      id: row.rawId,
      url: row.url,
      title: row.title,
      platform: row.rawPlatform,
    });
    navigateTo(target, {
      topic: row.title,
      trend_id: row.sourceKind === 'trend' ? row.rawId : undefined,
      aihot_item_id: row.sourceKind === 'aihot' ? row.rawId : undefined,
      benchmark_url: row.url,
    });
  };

  /* ---------------- Zone 3 Right: Calendar KPIs & Upcoming 5 Items ---------------- */

  const calendarKpis = useMemo(() => {
    if (rawStageCounts) {
      const drafting =
        Number(rawStageCounts.backlog ?? 0) +
        Number(rawStageCounts.idea ?? 0) +
        Number(rawStageCounts.drafting ?? 0);
      const review = Number(rawStageCounts.review ?? 0);
      const scheduled = Number(rawStageCounts.scheduled ?? 0);
      const published = Number(rawStageCounts.published ?? 0);
      return { drafting, review, scheduled, published };
    }

    let drafting = 0;
    let review = 0;
    let scheduled = 0;
    let published = 0;
    for (const item of calendarItems) {
      const st = String(item.stage || '').toLowerCase();
      if (st === 'published') published += 1;
      else if (st === 'scheduled') scheduled += 1;
      else if (st === 'review') review += 1;
      else drafting += 1;
    }
    return { drafting, review, scheduled, published };
  }, [calendarItems, rawStageCounts]);

  const upcomingScheduleRows = useMemo<WorkbenchCalendarRow[]>(() => {
    const stageOrder: Record<string, number> = {
      scheduled: 0,
      review: 1,
      drafting: 2,
      backlog: 3,
      idea: 3,
      published: 4,
    };

    const sorted = [...calendarItems].sort((a, b) => {
      const oa = stageOrder[String(a.stage || '').toLowerCase()] ?? 3;
      const ob = stageOrder[String(b.stage || '').toLowerCase()] ?? 3;
      if (oa !== ob) return oa - ob;
      return (
        toTimestampMs(a.scheduled_for || a.scheduled_at || a.created_at) -
        toTimestampMs(b.scheduled_for || b.scheduled_at || b.created_at)
      );
    });

    return sorted.slice(0, 5).map((item, idx) => {
      const rawStage = String(item.stage || 'scheduled').toLowerCase();
      let stageKey: WorkbenchCalendarRow['stageKey'] = 'drafting';
      let stageLabel = '待制作';
      if (rawStage === 'published') {
        stageKey = 'published';
        stageLabel = '已发布';
      } else if (rawStage === 'scheduled') {
        stageKey = 'scheduled';
        stageLabel = '待发布';
      } else if (rawStage === 'review') {
        stageKey = 'review';
        stageLabel = '待审核';
      }

      const plats = normalizeArray<string>(
        item.target_platforms ?? item.target_platforms_json ?? item.platforms,
      );
      const firstPlat = plats.length > 0 ? friendlyPlatformName(plats[0]) : '多平台';
      const platformTag = plats.length > 1 ? `${firstPlat}等 ${plats.length} 端` : firstPlat;

      return {
        id: item.id ?? idx,
        title: stripEmojis(item.title || `排期内容 #${idx + 1}`),
        stageKey,
        stageLabel,
        platformTag,
        timeText: fmtDate(item.scheduled_for || item.scheduled_at || item.created_at),
      };
    });
  }, [calendarItems]);

  const stagePillStyle = (stageKey: WorkbenchCalendarRow['stageKey']) => {
    switch (stageKey) {
      case 'scheduled':
        return { bg: '#EFF6FF', color: '#1D4ED8' };
      case 'review':
        return { bg: '#FEF3C7', color: '#B45309' };
      case 'published':
        return { bg: '#ECFDF5', color: '#047857' };
      default:
        return { bg: '#F4F4F5', color: '#52525B' };
    }
  };

  return (
    <section
      id="view-workbench"
      className="studio-page"
      aria-label="工作台"
      style={{ gap: 22 }}
    >
      <style>{WORKBENCH_SCOPED_CSS}</style>

      {/* ===================================================================== */}
      {/* ZONE 1: 顶部快捷创作舱 (Hero Quick-Start)                              */}
      {/* ===================================================================== */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* Clean Greeting Header + Live Summary */}
        <header
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <h1
              style={{
                margin: 0,
                fontSize: 20,
                fontWeight: 650,
                letterSpacing: '-0.02em',
                color: '#09090B',
                whiteSpace: 'nowrap',
              }}
            >
              工作台
            </h1>

            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 7,
                padding: '3.5px 11px',
                borderRadius: 999,
                background: '#F4F4F5',
                fontSize: 12,
                color: '#52525B',
                whiteSpace: 'nowrap',
              }}
            >
              <span
                style={{
                  width: 6.5,
                  height: 6.5,
                  borderRadius: '50%',
                  background: '#10B981',
                  flexShrink: 0,
                }}
              />
              <span>
                已就绪 · 文章 {articles.length} 篇 · 视频草稿 {nleProjects.length + videos.length} 个 · 待发布{' '}
                {calendarItems.length} 项
              </span>
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              onClick={() => navigateTo('autopilot', { topic: quickInput.trim() || activeTopic || undefined })}
              style={{
                appearance: 'none',
                border: 'none',
                background: '#F4F4F5',
                color: '#27272A',
                height: 30,
                padding: '0 11px',
                borderRadius: 8,
                fontSize: 12,
                fontWeight: 550,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              <Zap size={12.5} />
              <span>批量生成</span>
            </button>

            <button
              type="button"
              disabled={refreshing}
              onClick={() => void handleManualRefresh()}
              style={{
                appearance: 'none',
                border: 'none',
                background: '#F4F4F5',
                color: '#52525B',
                height: 30,
                padding: '0 10px',
                borderRadius: 8,
                fontSize: 12,
                fontWeight: 500,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                cursor: refreshing ? 'wait' : 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              <RefreshCw size={12} />
              <span>{refreshing ? '刷新中' : '刷新'}</span>
            </button>
          </div>
        </header>

        {/* One-Line Creation Bar (#workbench-quick-input) */}
        <div className="wb-quick-input-shell">
          <Sparkles size={16} color="#71717A" style={{ flexShrink: 0 }} />
          <input
            id="workbench-quick-input"
            type="text"
            value={quickInput}
            onChange={(e) => setQuickInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                handleQuickWriteWechat();
              }
            }}
            placeholder="输入今天想写的选题，或粘贴对标视频/文章链接..."
            style={{
              flex: '1 1 220px',
              minWidth: 0,
              height: 36,
              border: 'none',
              outline: 'none',
              background: 'transparent',
              fontSize: 14,
              color: '#09090B',
              fontFamily: 'inherit',
            }}
          />

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              flexShrink: 0,
              flexWrap: 'wrap',
            }}
          >
            <button
              id="btn-workbench-write-wechat"
              type="button"
              onClick={handleQuickWriteWechat}
              style={{
                appearance: 'none',
                border: '1px solid rgba(15, 23, 42, 0.08)',
                background: '#F8FAFC',
                color: '#09090B',
                height: 34,
                padding: '0 12px',
                borderRadius: 9,
                fontSize: 12.5,
                fontWeight: 550,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5.5,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              <FileText size={13.5} strokeWidth={1.85} />
              <span>写公众号</span>
            </button>

            <button
              id="btn-workbench-make-video"
              type="button"
              onClick={handleQuickMakeVideo}
              style={{
                appearance: 'none',
                border: '1px solid rgba(15, 23, 42, 0.08)',
                background: '#F8FAFC',
                color: '#09090B',
                height: 34,
                padding: '0 12px',
                borderRadius: 9,
                fontSize: 12.5,
                fontWeight: 550,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5.5,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              <Clapperboard size={13.5} strokeWidth={1.85} />
              <span>一键做视频</span>
            </button>

            <button
              id="btn-workbench-ask-ai"
              type="button"
              onClick={handleQuickAskCopilot}
              style={{
                appearance: 'none',
                border: 'none',
                background: '#09090B',
                color: '#FFFFFF',
                height: 34,
                padding: '0 14px',
                borderRadius: 9,
                fontSize: 12.5,
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5.5,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              <Bot size={13.5} strokeWidth={1.9} />
              <span>交给 AI 助手</span>
            </button>
          </div>
        </div>

        {/* 4 Direct Quick-Create Cards (像剪映主页 / Canva 主页的 4 个核心入口大卡) */}
        <div className="wb-entry-grid">
          {[
            {
              key: 'editorial' as const,
              title: '公众号写作',
              desc: 'AI 写深度稿 · 14 套微信排版',
              Icon: FileText,
              iconBg: '#FEF2F2',
              iconColor: '#DC2626',
            },
            {
              key: 'omnicut' as const,
              title: '视频剪辑',
              desc: '多轨时间轴 · 字幕配音 · 导剪映',
              Icon: Film,
              iconBg: '#18181B',
              iconColor: '#2DD4BF',
            },
            {
              key: 'harvester' as const,
              title: '视频下载',
              desc: '抖音/B站/YouTube 无水印下载',
              Icon: Download,
              iconBg: '#EFF6FF',
              iconColor: '#2563EB',
            },
            {
              key: 'publisher' as const,
              title: '一键发布',
              desc: '五平台格式检查与矩阵分发',
              Icon: Send,
              iconBg: '#ECFDF5',
              iconColor: '#059669',
            },
          ].map((card) => {
            const IconComp = card.Icon;
            return (
              <button
                key={card.key}
                type="button"
                className="wb-entry-card"
                onClick={() =>
                  navigateTo(card.key, {
                    topic: quickInput.trim() || activeTopic || undefined,
                  })
                }
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                  <span
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: 10,
                      background: card.iconBg,
                      color: card.iconColor,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <IconComp size={18} strokeWidth={1.9} />
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 14.5,
                        fontWeight: 650,
                        color: '#09090B',
                        letterSpacing: '-0.01em',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {card.title}
                    </div>
                    <div
                      style={{
                        fontSize: 12,
                        color: '#71717A',
                        marginTop: 2,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {card.desc}
                    </div>
                  </div>
                </div>
                <ArrowUpRight size={15} className="wb-entry-arrow" />
              </button>
            );
          })}
        </div>
      </div>

      {/* ===================================================================== */}
      {/* ZONE 2: 最近草稿箱 (最近创作草稿 — 剪映“我的草稿” × Notion “最近访问”)    */}
      {/* ===================================================================== */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h2
              style={{
                margin: 0,
                fontSize: 15.5,
                fontWeight: 650,
                letterSpacing: '-0.01em',
                color: '#09090B',
                whiteSpace: 'nowrap',
              }}
            >
              最近创作草稿
            </h2>
          </div>

          {/* Filter Pills */}
          <div
            role="tablist"
            aria-label="草稿类型筛选"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
              padding: 3.5,
              borderRadius: 10,
              background: '#F4F4F5',
              overflowX: 'auto',
              maxWidth: '100%',
            }}
          >
            {(
              [
                { key: 'all', label: `全部 (${draftGroupCounts.all})` },
                { key: 'article', label: `公众号文章 (${draftGroupCounts.article})` },
                { key: 'nle', label: `视频剪辑草稿 (${draftGroupCounts.nle})` },
                { key: 'video', label: `成片与播客 (${draftGroupCounts.video})` },
              ] as Array<{ key: DraftFilterKey; label: string }>
            ).map((pill) => {
              const active = draftFilter === pill.key;
              return (
                <button
                  key={pill.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setDraftFilter(pill.key)}
                  style={{
                    appearance: 'none',
                    border: 'none',
                    height: 27,
                    padding: '0 11px',
                    borderRadius: 7,
                    background: active ? '#FFFFFF' : 'transparent',
                    color: active ? '#09090B' : '#52525B',
                    boxShadow: active ? '0 1px 2px rgba(15, 23, 42, 0.08)' : 'none',
                    fontSize: 12,
                    fontWeight: active ? 600 : 500,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>
        </div>

        {visibleDraftCards.length === 0 ? (
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: 14,
              padding: '34px 20px',
              textAlign: 'center',
              boxShadow: '0 1px 3px rgba(15, 23, 42, 0.03), 0 0 0 1px rgba(15, 23, 42, 0.06)',
              color: '#71717A',
              fontSize: 13,
            }}
          >
            当前分类暂无草稿，可在上方输入选题点击「写公众号」或「一键做视频」立即创建。
          </div>
        ) : (
          <div className="wb-drafts-grid">
            {visibleDraftCards.map((card) => {
              const showRealCover = Boolean(card.coverUrl) && !brokenCoverUids[card.uid];
              const isArticle = card.kind === 'article';

              return (
                <button
                  key={card.uid}
                  type="button"
                  className="wb-draft-card"
                  onClick={() => handleOpenDraftCard(card)}
                >
                  {/* Crisp 16:9 Top Visual Preview Box */}
                  <div
                    style={{
                      width: '100%',
                      aspectRatio: '16 / 9',
                      position: 'relative',
                      overflow: 'hidden',
                      background: isArticle ? '#FAF8F5' : '#18181B',
                      borderBottom: '1px solid rgba(15, 23, 42, 0.055)',
                    }}
                  >
                    {showRealCover ? (
                      <>
                        <img
                          src={safeUrl(card.coverUrl)}
                          alt={card.title}
                          loading="lazy"
                          onError={() =>
                            setBrokenCoverUids((prev) => ({ ...prev, [card.uid]: true }))
                          }
                          style={{
                            width: '100%',
                            height: '100%',
                            objectFit: 'cover',
                            display: 'block',
                          }}
                        />
                        <div
                          style={{
                            position: 'absolute',
                            inset: 0,
                            background:
                              'linear-gradient(180deg, rgba(9,9,11,0.22) 0%, rgba(9,9,11,0) 42%, rgba(9,9,11,0.58) 100%)',
                          }}
                        />
                        {/* Top-left & bottom-right crisp metadata overlays */}
                        <span
                          className="studio-mono"
                          style={{
                            position: 'absolute',
                            top: 8,
                            left: 8,
                            padding: '2px 7px',
                            borderRadius: 5,
                            background: 'rgba(9, 9, 11, 0.62)',
                            backdropFilter: 'blur(6px)',
                            color: '#FFFFFF',
                            fontSize: 10.5,
                            fontWeight: 550,
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {isArticle ? card.themeLabel : card.aspectRatio || '9:16'}
                        </span>
                        <span
                          className="studio-mono"
                          style={{
                            position: 'absolute',
                            bottom: 8,
                            right: 8,
                            padding: '2px 7px',
                            borderRadius: 5,
                            background: 'rgba(9, 9, 11, 0.72)',
                            color: '#FFFFFF',
                            fontSize: 10.5,
                            fontWeight: 550,
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {isArticle ? card.wordCountLabel : card.durationLabel}
                        </span>
                      </>
                    ) : isArticle ? (
                      /* Warm Alabaster Editorial Typography Preview Card */
                      <div
                        style={{
                          width: '100%',
                          height: '100%',
                          padding: '12px 14px 10px',
                          background: 'linear-gradient(180deg, #FBF9F5 0%, #F4F0E8 100%)',
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'space-between',
                          position: 'relative',
                        }}
                      >
                        <div
                          style={{
                            position: 'absolute',
                            top: 0,
                            left: 0,
                            right: 0,
                            height: 3,
                            background: card.themeAccent || '#386797',
                          }}
                        />

                        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                          <div
                            style={{
                              fontSize: 12.5,
                              fontWeight: 650,
                              color: '#18181B',
                              lineHeight: 1.4,
                              display: '-webkit-box',
                              WebkitLineClamp: 2,
                              WebkitBoxOrient: 'vertical',
                              overflow: 'hidden',
                            }}
                          >
                            {card.title}
                          </div>
                          <div
                            style={{
                              fontSize: 10.5,
                              color: '#71717A',
                              lineHeight: 1.4,
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {card.subtitle || '公众号深度排版草稿 · 点击继续编辑'}
                          </div>
                        </div>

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
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4.5,
                              padding: '2px 7px',
                              borderRadius: 5,
                              background: 'rgba(255, 255, 255, 0.85)',
                              boxShadow: '0 0 0 1px rgba(15, 23, 42, 0.06)',
                              fontSize: 10.5,
                              fontWeight: 550,
                              color: '#27272A',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            <span
                              style={{
                                width: 6,
                                height: 6,
                                borderRadius: '50%',
                                background: card.themeAccent || '#386797',
                              }}
                            />
                            {card.themeLabel}
                          </span>

                          <span
                            className="studio-mono"
                            style={{
                              fontSize: 10.5,
                              fontWeight: 550,
                              color: '#52525B',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {card.wordCountLabel}
                          </span>
                        </div>
                      </div>
                    ) : (
                      /* Sleek Dark #18181B Studio Preview Card for Video / NLE / Podcast Drafts */
                      <div
                        style={{
                          width: '100%',
                          height: '100%',
                          background:
                            card.kind === 'nle'
                              ? 'radial-gradient(circle at 75% 22%, rgba(45, 212, 191, 0.18), transparent 55%), linear-gradient(135deg, #18181B 0%, #111115 100%)'
                              : 'radial-gradient(circle at 25% 25%, rgba(99, 102, 241, 0.22), transparent 58%), linear-gradient(135deg, #18181B 0%, #0F172A 100%)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          position: 'relative',
                        }}
                      >
                        {/* Top-left Aspect Ratio Badge */}
                        <span
                          className="studio-mono"
                          style={{
                            position: 'absolute',
                            top: 8,
                            left: 8,
                            padding: '2px 7px',
                            borderRadius: 5,
                            background: 'rgba(255, 255, 255, 0.1)',
                            border: '1px solid rgba(255, 255, 255, 0.12)',
                            color: '#E4E4E7',
                            fontSize: 10.5,
                            fontWeight: 550,
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {card.aspectRatio || '9:16'}
                        </span>

                        {/* Center Translucent Studio Play / Timeline Icon */}
                        <span
                          style={{
                            width: 36,
                            height: 36,
                            borderRadius: '50%',
                            background: 'rgba(255, 255, 255, 0.11)',
                            border: '1px solid rgba(255, 255, 255, 0.16)',
                            color: card.kind === 'nle' ? '#2DD4BF' : '#FFFFFF',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {card.kind === 'nle' ? (
                            <Film size={16} />
                          ) : card.kind === 'podcast' ? (
                            <Mic size={16} />
                          ) : (
                            <Play size={15} style={{ marginLeft: 1.5 }} />
                          )}
                        </span>

                        {/* Bottom-right Tabular Duration Pill */}
                        <span
                          className="studio-mono"
                          style={{
                            position: 'absolute',
                            bottom: 8,
                            right: 8,
                            padding: '2px 7px',
                            borderRadius: 5,
                            background: 'rgba(0, 0, 0, 0.62)',
                            color: '#F4F4F5',
                            fontSize: 10.5,
                            fontWeight: 550,
                            fontVariantNumeric: 'tabular-nums',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {card.durationLabel}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Clean 1-Line Title + Type Badge + Timestamp */}
                  <div
                    style={{
                      padding: '11px 13px 12px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 7,
                      width: '100%',
                      minWidth: 0,
                    }}
                  >
                    <div
                      style={{
                        fontSize: 13.5,
                        fontWeight: 600,
                        color: '#09090B',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        lineHeight: 1.35,
                      }}
                      title={card.title}
                    >
                      {card.title}
                    </div>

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
                          fontSize: 11,
                          fontWeight: 500,
                          padding: '1.5px 7px',
                          borderRadius: 5,
                          background:
                            card.kind === 'nle'
                              ? '#F0FDFA'
                              : card.kind === 'article'
                                ? '#F4F4F5'
                                : '#EEF2FF',
                          color:
                            card.kind === 'nle'
                              ? '#0F766E'
                              : card.kind === 'article'
                                ? '#3F3F46'
                                : '#4338CA',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {card.typeLabel}
                      </span>

                      <span
                        className="studio-mono"
                        style={{
                          fontSize: 11,
                          color: '#A1A1AA',
                          whiteSpace: 'nowrap',
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {fmtDate(card.timestamp)}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* ===================================================================== */}
      {/* ZONE 3: 今日热点选题榜 & 待发布排期 (双栏工作面板, 1.45fr 1fr)           */}
      {/* ===================================================================== */}
      <div className="wb-bottom-split">
        {/* Left Card: 今日热点风向标 */}
        <div
          style={{
            background: '#FFFFFF',
            borderRadius: 14,
            boxShadow: '0 1px 3px rgba(15, 23, 42, 0.035), 0 0 0 1px rgba(15, 23, 42, 0.065)',
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            minWidth: 0,
          }}
        >
          <div
            style={{
              padding: '13px 16px',
              borderBottom: '1px solid rgba(15, 23, 42, 0.055)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span
                style={{
                  fontSize: 15,
                  fontWeight: 650,
                  color: '#09090B',
                  letterSpacing: '-0.01em',
                  whiteSpace: 'nowrap',
                }}
              >
                今日热点风向标
              </span>

              {/* Segmented Toggle: 全网热榜 / AI 资讯 */}
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 2,
                  padding: 3,
                  borderRadius: 8,
                  background: '#F4F4F5',
                }}
              >
                {(
                  [
                    { key: 'trends', label: '全网热榜' },
                    { key: 'aihot', label: 'AI 资讯' },
                  ] as Array<{ key: HotSignalTabKey; label: string }>
                ).map((item) => {
                  const active = hotTab === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setHotTab(item.key)}
                      style={{
                        appearance: 'none',
                        border: 'none',
                        height: 24,
                        padding: '0 10px',
                        borderRadius: 6,
                        background: active ? '#FFFFFF' : 'transparent',
                        color: active ? '#09090B' : '#52525B',
                        boxShadow: active ? '0 1px 2px rgba(15, 23, 42, 0.08)' : 'none',
                        fontSize: 11.5,
                        fontWeight: active ? 600 : 500,
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={() => navigateTo(hotTab === 'trends' ? 'radar' : 'aihot')}
              style={{
                appearance: 'none',
                border: 'none',
                background: 'transparent',
                color: '#52525B',
                fontSize: 12,
                fontWeight: 550,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                cursor: 'pointer',
                padding: '2px 4px',
                whiteSpace: 'nowrap',
              }}
            >
              <span>查看全部</span>
              <ArrowRight size={12.5} />
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {hotSignalRows.length === 0 ? (
              <div
                style={{
                  padding: '32px 16px',
                  textAlign: 'center',
                  fontSize: 12.5,
                  color: '#71717A',
                }}
              >
                暂无实时榜单数据，点击前往「全网热榜」刷新最新热点。
              </div>
            ) : (
              hotSignalRows.map((row, idx) => {
                const rankNum = idx + 1;
                const rankStr = String(rankNum).padStart(2, '0');
                return (
                  <div
                    key={row.uid}
                    className="wb-trend-row"
                    style={{
                      borderTop: idx === 0 ? 'none' : '1px solid rgba(15, 23, 42, 0.048)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        minWidth: 0,
                        flex: 1,
                      }}
                    >
                      <span
                        className="studio-mono"
                        style={{
                          width: 22,
                          fontSize: 12,
                          fontWeight: rankNum <= 3 ? 700 : 500,
                          color: rankNum <= 3 ? '#09090B' : '#A1A1AA',
                          flexShrink: 0,
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {rankStr}
                      </span>

                      <span
                        style={{
                          padding: '1.5px 7px',
                          borderRadius: 5,
                          background: '#F4F4F5',
                          color: '#52525B',
                          fontSize: 11,
                          fontWeight: 500,
                          whiteSpace: 'nowrap',
                          flexShrink: 0,
                        }}
                      >
                        {row.platformTag}
                      </span>

                      <span
                        style={{
                          fontSize: 13.5,
                          fontWeight: 500,
                          color: '#09090B',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          minWidth: 0,
                        }}
                        title={row.title}
                      >
                        {row.title}
                      </span>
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
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 3,
                          fontSize: 11.5,
                          color: '#71717A',
                          whiteSpace: 'nowrap',
                          fontVariantNumeric: 'tabular-nums',
                          marginRight: 2,
                        }}
                      >
                        <Flame size={11} color={rankNum <= 3 ? '#09090B' : '#A1A1AA'} />
                        {row.metricText}
                      </span>

                      <button
                        type="button"
                        onClick={() => handleTrendAction(row, 'editorial')}
                        style={{
                          appearance: 'none',
                          border: '1px solid rgba(15, 23, 42, 0.085)',
                          background: '#FFFFFF',
                          color: '#09090B',
                          height: 25,
                          padding: '0 8.5px',
                          borderRadius: 6,
                          fontSize: 11.5,
                          fontWeight: 550,
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        写文章
                      </button>

                      <button
                        type="button"
                        onClick={() => handleTrendAction(row, 'video')}
                        style={{
                          appearance: 'none',
                          border: 'none',
                          background: '#18181B',
                          color: '#FFFFFF',
                          height: 25,
                          padding: '0 8.5px',
                          borderRadius: 6,
                          fontSize: 11.5,
                          fontWeight: 550,
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        做视频
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Card: 发布排期与进度 */}
        <div
          style={{
            background: '#FFFFFF',
            borderRadius: 14,
            boxShadow: '0 1px 3px rgba(15, 23, 42, 0.035), 0 0 0 1px rgba(15, 23, 42, 0.065)',
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            minWidth: 0,
          }}
        >
          <div
            style={{
              padding: '13px 16px',
              borderBottom: '1px solid rgba(15, 23, 42, 0.055)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 7,
                fontSize: 15,
                fontWeight: 650,
                color: '#09090B',
                letterSpacing: '-0.01em',
                whiteSpace: 'nowrap',
              }}
            >
              <Calendar size={15} strokeWidth={1.85} color="#52525B" />
              <span>发布排期与进度</span>
            </span>

            <button
              type="button"
              onClick={() => navigateTo('calendar')}
              style={{
                appearance: 'none',
                border: 'none',
                background: 'transparent',
                color: '#52525B',
                fontSize: 12,
                fontWeight: 550,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                cursor: 'pointer',
                padding: '2px 4px',
                whiteSpace: 'nowrap',
              }}
            >
              <span>打开日历</span>
              <ArrowRight size={12.5} />
            </button>
          </div>

          {/* 4 Compact KPI Tiles */}
          <div
            style={{
              padding: '12px 14px 10px',
              display: 'grid',
              gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
              gap: 8,
              borderBottom: '1px solid rgba(15, 23, 42, 0.048)',
            }}
          >
            {[
              { label: '待制作', count: calendarKpis.drafting, color: '#3F3F46', bg: '#F8FAFC' },
              { label: '待审核', count: calendarKpis.review, color: '#B45309', bg: '#FFFBEB' },
              { label: '待发布', count: calendarKpis.scheduled, color: '#1D4ED8', bg: '#EFF6FF' },
              { label: '已发布', count: calendarKpis.published, color: '#047857', bg: '#ECFDF5' },
            ].map((tile) => (
              <button
                key={tile.label}
                type="button"
                onClick={() => navigateTo('calendar')}
                style={{
                  appearance: 'none',
                  border: '1px solid rgba(15, 23, 42, 0.05)',
                  background: tile.bg,
                  borderRadius: 10,
                  padding: '8px 6px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 3,
                  cursor: 'pointer',
                }}
              >
                <span
                  className="studio-mono"
                  style={{
                    fontSize: 17,
                    fontWeight: 700,
                    color: tile.color,
                    lineHeight: 1.15,
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {tile.count}
                </span>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 550,
                    color: '#52525B',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {tile.label}
                </span>
              </button>
            ))}
          </div>

          {/* Upcoming 5 Scheduled Content Items */}
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {upcomingScheduleRows.length === 0 ? (
              <div
                style={{
                  padding: '28px 16px',
                  textAlign: 'center',
                  fontSize: 12.5,
                  color: '#71717A',
                }}
              >
                暂无待发布排期，可在「发布日历」中新建内容发布计划。
              </div>
            ) : (
              upcomingScheduleRows.map((item, idx) => {
                const pill = stagePillStyle(item.stageKey);
                return (
                  <button
                    key={String(item.id)}
                    type="button"
                    className="wb-schedule-row"
                    onClick={() => navigateTo('calendar')}
                    style={{
                      borderTop: idx === 0 ? 'none' : '1px solid rgba(15, 23, 42, 0.048)',
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div
                        style={{
                          fontSize: 13,
                          fontWeight: 550,
                          color: '#09090B',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                        title={item.title}
                      >
                        {item.title}
                      </div>
                      <div
                        className="studio-mono"
                        style={{
                          fontSize: 11,
                          color: '#A1A1AA',
                          marginTop: 2,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {item.timeText}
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
                        style={{
                          fontSize: 11,
                          padding: '1.5px 6.5px',
                          borderRadius: 5,
                          background: '#F4F4F5',
                          color: '#52525B',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {item.platformTag}
                      </span>

                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 600,
                          padding: '1.5px 7px',
                          borderRadius: 999,
                          background: pill.bg,
                          color: pill.color,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {item.stageLabel}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

export default TrinityPage;
