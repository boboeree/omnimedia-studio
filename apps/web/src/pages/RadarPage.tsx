import { useCallback, useEffect, useMemo, useState } from 'react';
import { Select, Switch, Text } from '@radix-ui/themes';
import {
  BookOpen,
  Clapperboard,
  Copy,
  ExternalLink,
  FileText,
  Flame,
  FlaskConical,
  Plus,
  RefreshCw,
  Rss,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  api,
  asList,
  copyPlainText,
  normalizeArray,
} from '@/lib/api';
import { safeUrl, stripEmojis } from '@/lib/runtime';
import { useStudioStore } from '@/store/useStudioStore';
import type {
  CreatorSubscription,
  ReaderExtractResult,
  SubscriptionTemplate,
  TrendItem,
} from '@/types/models';

interface PlatformOption {
  key: string;
  name: string;
}

interface ExtendedTrendItem extends TrendItem {
  hot_score?: number | string;
  hot_display?: string;
  author?: string;
  created_at?: string;
}

interface ExtendedTemplate extends SubscriptionTemplate {
  sub_type?: string;
  label?: string;
  example?: string;
  sample?: string;
  example_target?: string;
}

interface ExtendedSubscription extends CreatorSubscription {
  sub_type?: string;
  target_id_or_url?: string;
  resolved_url?: string;
  last_sync_at?: string;
  items_count?: number;
  items_preview?: Array<{ title?: string; url?: string; link?: string; published_at?: string }>;
}

interface ExtendedReaderResult extends ReaderExtractResult {
  markdown_content?: string;
  plain_text?: string;
  content?: string;
  summary?: string;
  estimated_read_min?: number;
}

type RadarTabKey = 'trends' | 'subscriptions';

function stripMultiline(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val)
    .split('\n')
    .map((ln) => stripEmojis(ln))
    .join('\n')
    .trim();
}

export function RadarPage() {
  const activeTopic = useStudioStore((s) => s.activeTopic);
  const syncVersion = useStudioStore((s) => s.syncVersion);
  const setActiveTopic = useStudioStore((s) => s.setActiveTopic);
  const navigateTo = useStudioStore((s) => s.navigateTo);
  const refreshOverview = useStudioStore((s) => s.refreshOverview);

  const [tab, setTab] = useState<RadarTabKey>('trends');
  const [hoveredRowKey, setHoveredRowKey] = useState<string | null>(null);

  // Tab 1: Multi-platform real-time hotlist
  const [platforms, setPlatforms] = useState<PlatformOption[]>([]);
  const [selectedPlatform, setSelectedPlatform] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [trends, setTrends] = useState<ExtendedTrendItem[]>([]);

  // Tab 2: Creator Subscriptions (WeWe-RSS / RSSHub) & Crawl4AI Clean Reader
  const [templates, setTemplates] = useState<ExtendedTemplate[]>([]);
  const [subs, setSubs] = useState<ExtendedSubscription[]>([]);
  const [subName, setSubName] = useState('');
  const [subType, setSubType] = useState('custom_rss');
  const [subTarget, setSubTarget] = useState('');
  const [subCategory, setSubCategory] = useState('科技');

  // Crawl4AI Clean Reader
  const [readerUrl, setReaderUrl] = useState('');
  const [useJinaFallback, setUseJinaFallback] = useState(true);
  const [saveToScraped, setSaveToScraped] = useState(true);
  const [readerResult, setReaderResult] = useState<ExtendedReaderResult | null>(null);

  const [busyKey, setBusyKey] = useState<string | null>(null);

  const loadTrends = useCallback(async () => {
    try {
      const res = await api.crawlers.trends({
        platform: selectedPlatform !== 'all' ? selectedPlatform : undefined,
        q: searchQuery.trim() || undefined,
        limit: 80,
      });
      setTrends(asList<ExtendedTrendItem>(res, ['trends', 'items']));
    } catch {
      // ignore offline
    }
  }, [searchQuery, selectedPlatform]);

  const loadMetaAndSubs = useCallback(async () => {
    const [pRes, tplRes, sRes] = await Promise.all([
      api.crawlers.platforms().catch(() => null),
      api.subscriptions.templates().catch(() => null),
      api.subscriptions.list().catch(() => null),
    ]);

    const pList = asList<Record<string, unknown>>(pRes, ['platforms', 'items']).map((p) => ({
      key: String(p.key || p.platform || ''),
      name: stripEmojis(p.name || p.platform_label || p.key || ''),
    }));
    if (pList.length > 0) {
      setPlatforms(pList.filter((p) => p.key));
    }

    setTemplates(asList<ExtendedTemplate>(tplRes, ['templates', 'items']));
    setSubs(asList<ExtendedSubscription>(sRes, ['subscriptions', 'items']));
  }, []);

  useEffect(() => {
    void loadMetaAndSubs();
  }, [loadMetaAndSubs]);

  useEffect(() => {
    void loadTrends();
  }, [loadTrends]);

  useEffect(() => {
    if (syncVersion > 0) {
      void loadTrends();
      void loadMetaAndSubs();
    }
  }, [loadMetaAndSubs, loadTrends, syncVersion]);

  const handleRefreshHotlist = async () => {
    setBusyKey('refresh-trends');
    try {
      await api.crawlers.refresh(
        selectedPlatform !== 'all' ? [selectedPlatform] : undefined,
      );
      await Promise.all([loadTrends(), refreshOverview()]);
      toast.success('已同步最新实时热榜信号');
    } catch (err) {
      toast.error(`刷新热榜失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleApplyTemplate = (tpl: ExtendedTemplate) => {
    const st = String(tpl.sub_type || tpl.id || 'custom_rss');
    const sample = String(tpl.example || tpl.sample || tpl.example_target || tpl.feed_url || '');
    setSubType(st);
    setSubName(stripEmojis(tpl.label || tpl.name || '创作者订阅'));
    setSubTarget(sample);
    if (tpl.category) setSubCategory(stripEmojis(tpl.category));
    toast.info('已填充订阅模板参数，确认后点击「添加订阅」');
  };

  const handleAddSubscription = async () => {
    const cleanName = stripEmojis(subName).trim();
    const cleanTarget = subTarget.trim();
    if (!cleanName || !cleanTarget) {
      toast.error('请填写订阅源名称与目标 Feed 地址 / ID');
      return;
    }
    setBusyKey('add-sub');
    try {
      await api.subscriptions.add({
        name: cleanName,
        sub_type: subType,
        target_id_or_url: cleanTarget,
        url: cleanTarget,
        category: stripEmojis(subCategory).trim() || '科技',
        enabled: true,
        auto_sync: true,
      });
      setSubName('');
      setSubTarget('');
      toast.success('创作者订阅源已添加并完成首次同步');
      await Promise.all([loadMetaAndSubs(), refreshOverview()]);
    } catch (err) {
      toast.error(`添加订阅失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleSubscription = async (sub: ExtendedSubscription, nextEnabled: boolean) => {
    setSubs((prev) =>
      prev.map((s) => (String(s.id) === String(sub.id) ? { ...s, enabled: nextEnabled } : s)),
    );
    try {
      await api.subscriptions.toggle(sub.id, nextEnabled);
    } catch (err) {
      toast.error(`状态切换失败：${err instanceof Error ? err.message : String(err)}`);
      await loadMetaAndSubs();
    }
  };

  const handleSyncSingle = async (subId: string | number) => {
    setBusyKey(`sync-${subId}`);
    try {
      await api.subscriptions.syncOne(subId);
      await loadMetaAndSubs();
      toast.success('已完成该订阅源增量同步');
    } catch (err) {
      toast.error(`同步失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleSyncAll = async () => {
    setBusyKey('sync-all');
    try {
      await api.subscriptions.syncAll();
      await loadMetaAndSubs();
      toast.success('全部启用订阅源已完成并发同步');
    } catch (err) {
      toast.error(`批量同步失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteSub = async (subId: string | number) => {
    setBusyKey(`del-${subId}`);
    try {
      await api.subscriptions.remove(subId);
      await Promise.all([loadMetaAndSubs(), refreshOverview()]);
      toast.success('已删除订阅源');
    } catch (err) {
      toast.error(`删除失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleExtractReader = async (overrideUrl?: string) => {
    const targetUrl = (overrideUrl !== undefined ? overrideUrl : readerUrl).trim();
    if (!targetUrl) {
      toast.error('请输入需要抽取正文的网页或公众号文章 URL');
      return;
    }
    if (overrideUrl !== undefined) setReaderUrl(overrideUrl);
    setBusyKey('reader');
    try {
      const res = await api.subscriptions.extractReader({
        url: targetUrl,
        save_to_scraped: saveToScraped,
        use_jina_fallback: useJinaFallback,
      });
      setReaderResult((res?.reader || res) as ExtendedReaderResult);
      toast.success('已完成纯净 Markdown 正文抽取');
    } catch (err) {
      toast.error(`抽取正文失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const platformPills = useMemo(() => {
    if (platforms.length > 0) return platforms;
    const seen = new Map<string, string>();
    for (const t of trends) {
      if (t.platform && !seen.has(t.platform)) {
        seen.set(t.platform, stripEmojis(t.platform_label || t.platform));
      }
    }
    return Array.from(seen.entries()).map(([key, name]) => ({ key, name }));
  }, [platforms, trends]);

  const displayedTrends = useMemo(() => trends.slice(0, 50), [trends]);

  const readerMarkdown = useMemo(() => {
    if (!readerResult) return '';
    return stripMultiline(
      readerResult.markdown ||
        readerResult.markdown_content ||
        readerResult.clean_text ||
        readerResult.plain_text ||
        readerResult.content ||
        '',
    );
  }, [readerResult]);

  return (
    <section
      id="view-radar"
      className="studio-page"
      aria-label="全网热榜"
      style={{ gap: 16 }}
    >
      {/* ===================== LINEAR / RAYCAST SINGLE-ROW HEADER ===================== */}
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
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
            <Rss size={15} strokeWidth={2} />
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
            全网热榜与对标订阅
          </h1>

          <span
            className="studio-mono"
            style={{
              fontSize: 11.5,
              padding: '2px 9px',
              borderRadius: 999,
              background: '#F4F4F5',
              color: '#52525B',
              whiteSpace: 'nowrap',
            }}
          >
            {platformPills.length || 12} 平台 · {displayedTrends.length} 条实时热搜
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {/* Sleek 2-Stage Segmented Track */}
          <div
            role="tablist"
            aria-label="全网热榜视图切换"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              padding: 4,
              borderRadius: 10,
              background: '#F4F4F5',
            }}
          >
            {(
              [
                { key: 'trends', label: `实时热搜榜 (${displayedTrends.length})` },
                { key: 'subscriptions', label: `账号订阅与正文提取 (${subs.length})` },
              ] as Array<{ key: RadarTabKey; label: string }>
            ).map((item) => {
              const active = tab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(item.key)}
                  style={{
                    appearance: 'none',
                    border: 'none',
                    height: 30,
                    padding: '0 13px',
                    borderRadius: 7,
                    background: active ? '#FFFFFF' : 'transparent',
                    color: active ? '#09090B' : '#52525B',
                    boxShadow: active ? '0 1px 2px rgba(15, 23, 42, 0.08)' : 'none',
                    fontSize: 12.5,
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

          <button
            type="button"
            disabled={busyKey === 'refresh-trends'}
            onClick={() => void handleRefreshHotlist()}
            style={{
              appearance: 'none',
              border: 'none',
              background: '#09090B',
              color: '#FFFFFF',
              height: 36,
              padding: '0 14px',
              borderRadius: 9,
              fontSize: 12.5,
              fontWeight: 600,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              cursor: busyKey === 'refresh-trends' ? 'wait' : 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            <RefreshCw size={13} />
            {busyKey === 'refresh-trends' ? '同步中...' : '刷新实时热榜'}
          </button>
        </div>
      </header>

      {/* ===================== TAB 1: LINEAR / READWISE BORDERLESS SIGNAL FEED ===================== */}
      {tab === 'trends' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* Horizontal Platform Pills + Search Input */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                overflowX: 'auto',
                flex: '1 1 360px',
                minWidth: 0,
                paddingBottom: 2,
                scrollbarWidth: 'thin',
              }}
            >
              <button
                type="button"
                onClick={() => setSelectedPlatform('all')}
                style={{
                  appearance: 'none',
                  border: 'none',
                  height: 28,
                  padding: '0 12px',
                  borderRadius: 999,
                  background: selectedPlatform === 'all' ? '#09090B' : '#F4F4F5',
                  color: selectedPlatform === 'all' ? '#FFFFFF' : '#3F3F46',
                  fontSize: 12,
                  fontWeight: selectedPlatform === 'all' ? 600 : 500,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                }}
              >
                全部平台
              </button>

              {platformPills.map((p) => {
                const active = selectedPlatform === p.key;
                return (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => setSelectedPlatform(p.key)}
                    style={{
                      appearance: 'none',
                      border: 'none',
                      height: 28,
                      padding: '0 12px',
                      borderRadius: 999,
                      background: active ? '#09090B' : '#F4F4F5',
                      color: active ? '#FFFFFF' : '#3F3F46',
                      fontSize: 12,
                      fontWeight: active ? 600 : 500,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                      flexShrink: 0,
                    }}
                  >
                    {p.name}
                  </button>
                );
              })}
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 7,
                height: 32,
                padding: '0 12px',
                borderRadius: 9,
                background: '#F4F4F5',
                width: 230,
                flexShrink: 0,
              }}
            >
              <Search size={13} color="#71717A" />
              <input
                type="text"
                placeholder="搜索热点关键词..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{
                  width: '100%',
                  border: 'none',
                  outline: 'none',
                  background: 'transparent',
                  fontSize: 12.5,
                  color: '#09090B',
                  fontFamily: 'inherit',
                }}
              />
            </div>
          </div>

          {/* Clean Borderless Linear / Readwise Signal Feed Rows */}
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: 14,
              boxShadow: '0 1px 3px rgba(15, 23, 42, 0.03), 0 0 0 1px rgba(15, 23, 42, 0.065)',
              overflow: 'hidden',
            }}
          >
            {displayedTrends.length === 0 ? (
              <div
                style={{
                  padding: '44px 20px',
                  textAlign: 'center',
                  fontSize: 13.5,
                  color: '#71717A',
                }}
              >
                暂无匹配的热榜内容，点击右上角「刷新实时热榜」拉取全网最新榜单。
              </div>
            ) : (
              displayedTrends.map((t, idx) => {
                const rankNum = idx + 1;
                const rankStr = String(rankNum).padStart(2, '0');
                const cleanTitle = stripEmojis(t.title);
                const heatVal = stripEmojis(t.hot_display ?? t.hot_value ?? t.hot_score ?? '—');
                const rowKey = `${t.platform}-${t.id}-${idx}`;
                const isHovered = hoveredRowKey === rowKey;
                const isCurrentTopic = Boolean(activeTopic) && activeTopic === cleanTitle;

                return (
                  <div
                    key={rowKey}
                    onMouseEnter={() => setHoveredRowKey(rowKey)}
                    onMouseLeave={() => setHoveredRowKey(null)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 14,
                      padding: '10px 18px',
                      background: isHovered ? '#F8FAFC' : '#FFFFFF',
                      borderTop: idx === 0 ? 'none' : '1px solid rgba(15, 23, 42, 0.048)',
                      transition: 'background-color 100ms ease',
                      flexWrap: 'wrap',
                    }}
                  >
                    {/* Left: Mono Rank + Platform Pill + Crisp 14px Title */}
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 12,
                        minWidth: 0,
                        flex: '1 1 320px',
                      }}
                    >
                      <span
                        className="studio-mono"
                        style={{
                          width: 24,
                          fontSize: 12.5,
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
                          padding: '2px 8px',
                          borderRadius: 6,
                          background: '#F4F4F5',
                          color: '#52525B',
                          fontSize: 11.5,
                          fontWeight: 500,
                          whiteSpace: 'nowrap',
                          flexShrink: 0,
                        }}
                      >
                        {(() => {
                          const rawPlat = stripEmojis(t.platform_label || t.platform || '').trim();
                          const key = rawPlat.toLowerCase();
                          const zhMap: Record<string, string> = {
                            douyin: '抖音',
                            bilibili: 'B站',
                            weibo: '微博',
                            zhihu: '知乎',
                            toutiao: '今日头条',
                            baidu: '百度',
                            wechat: '公众号',
                            wechat_mp: '公众号',
                            xiaohongshu: '小红书',
                            xhs: '小红书',
                            kr36: '36氪',
                            '36kr': '36氪',
                            sspai: '少数派',
                            ithome: 'IT之家',
                            juejin: '掘金',
                            v2ex: 'V2EX',
                            github: 'GitHub',
                            github_trending: 'GitHub 热榜',
                            huggingface_papers: 'HF 论文',
                            hackernews: 'HackerNews',
                            producthunt: 'ProductHunt',
                            arxiv: 'arXiv 论文',
                          };
                          return zhMap[key] || platforms.find((p) => p.key === t.platform)?.name || rawPlat;
                        })()}
                      </span>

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
                            fontSize: 14,
                            fontWeight: 520,
                            color: '#09090B',
                            lineHeight: 1.45,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {cleanTitle}
                        </span>

                        {t.url ? (
                          <a
                            href={safeUrl(t.url)}
                            target="_blank"
                            rel="noreferrer"
                            title="打开原网页"
                            style={{
                              color: '#A1A1AA',
                              display: 'inline-flex',
                              flexShrink: 0,
                            }}
                          >
                            <ExternalLink size={12} />
                          </a>
                        ) : null}
                      </div>
                    </div>

                    {/* Right: Heat Metric + Direct Creator Action Pills (设为选题 / 写文章 / 做视频) */}
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 7,
                        flexShrink: 0,
                      }}
                    >
                      <span
                        className="studio-mono"
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          fontSize: 12,
                          color: '#71717A',
                          whiteSpace: 'nowrap',
                          fontVariantNumeric: 'tabular-nums',
                          marginRight: 3,
                        }}
                      >
                        <Flame size={11} color={rankNum <= 5 ? '#09090B' : '#A1A1AA'} />
                        {heatVal}
                      </span>

                      {t.url ? (
                        <button
                          type="button"
                          title="提取网页纯净正文"
                          onClick={() => {
                            setTab('subscriptions');
                            void handleExtractReader(t.url);
                          }}
                          style={{
                            appearance: 'none',
                            border: 'none',
                            height: 27,
                            width: 27,
                            borderRadius: 7,
                            background: isHovered ? '#EFEFF1' : 'transparent',
                            color: '#52525B',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                          }}
                        >
                          <BookOpen size={13} />
                        </button>
                      ) : null}

                      <button
                        type="button"
                        onClick={() => {
                          setActiveTopic(cleanTitle, {
                            source: 'trend',
                            id: t.id,
                            url: t.url,
                            title: cleanTitle,
                            platform: t.platform,
                          });
                          toast.success('已设为当前全局创作选题');
                        }}
                        style={{
                          appearance: 'none',
                          border: 'none',
                          height: 27,
                          padding: '0 9px',
                          borderRadius: 7,
                          background: isCurrentTopic ? '#ECFDF5' : '#F4F4F5',
                          color: isCurrentTopic ? '#065F46' : '#52525B',
                          fontSize: 12,
                          fontWeight: 550,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        <Sparkles size={11} />
                        {isCurrentTopic ? '当前选题' : '设为选题'}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setActiveTopic(cleanTitle, {
                            source: 'trend',
                            id: t.id,
                            url: t.url,
                            title: cleanTitle,
                            platform: t.platform,
                          });
                          navigateTo('replicator', {
                            topic: cleanTitle,
                            trend_id: t.id,
                            benchmark_url: t.url,
                          });
                        }}
                        style={{
                          appearance: 'none',
                          border: '1px solid rgba(255, 36, 66, 0.22)',
                          height: 27,
                          padding: '0 10px',
                          borderRadius: 7,
                          background: isHovered ? '#FFF1F2' : '#FFFFFF',
                          color: '#E11D48',
                          fontSize: 12,
                          fontWeight: 600,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        <FlaskConical size={11.5} />
                        <span>爆款复制</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setActiveTopic(cleanTitle, {
                            source: 'trend',
                            id: t.id,
                            url: t.url,
                            title: cleanTitle,
                            platform: t.platform,
                          });
                          navigateTo('editorial', {
                            topic: cleanTitle,
                            trend_id: t.id,
                            benchmark_url: t.url,
                          });
                        }}
                        style={{
                          appearance: 'none',
                          border: '1px solid rgba(15, 23, 42, 0.09)',
                          height: 27,
                          padding: '0 10px',
                          borderRadius: 7,
                          background: '#FFFFFF',
                          color: '#09090B',
                          fontSize: 12,
                          fontWeight: 550,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        <FileText size={11.5} />
                        <span>写文章</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setActiveTopic(cleanTitle, {
                            source: 'trend',
                            id: t.id,
                            url: t.url,
                            title: cleanTitle,
                            platform: t.platform,
                          });
                          navigateTo('video', {
                            topic: cleanTitle,
                            trend_id: t.id,
                            benchmark_url: t.url,
                          });
                        }}
                        style={{
                          appearance: 'none',
                          border: 'none',
                          height: 27,
                          padding: '0 10px',
                          borderRadius: 7,
                          background: isHovered ? '#09090B' : '#18181B',
                          color: '#FFFFFF',
                          fontSize: 12,
                          fontWeight: 550,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        <Clapperboard size={11.5} />
                        <span>做视频</span>
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : null}

      {/* ===================== TAB 2: SUBSCRIPTIONS & CLEAN MARKDOWN READER ===================== */}
      {tab === 'subscriptions' ? (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(350px, 1fr))',
            gap: 18,
            alignItems: 'start',
          }}
        >
          {/* Left Column: Borderless Creator Subscription Pool */}
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: 14,
              padding: '18px 20px',
              boxShadow: '0 1px 3px rgba(15, 23, 42, 0.03), 0 0 0 1px rgba(15, 23, 42, 0.065)',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
              minWidth: 0,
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
              <span style={{ fontSize: 15, fontWeight: 650, color: '#09090B' }}>
                对标账号与专栏订阅
              </span>
              <button
                type="button"
                disabled={busyKey === 'sync-all'}
                onClick={() => void handleSyncAll()}
                style={{
                  appearance: 'none',
                  border: 'none',
                  background: '#F4F4F5',
                  color: '#27272A',
                  height: 28,
                  padding: '0 11px',
                  borderRadius: 7,
                  fontSize: 12,
                  fontWeight: 550,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  cursor: busyKey === 'sync-all' ? 'wait' : 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                <RefreshCw size={12} />
                {busyKey === 'sync-all' ? '同步中...' : '同步全部'}
              </button>
            </div>

            {/* Quick Templates */}
            {templates.length > 0 ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 11.5, color: '#71717A', whiteSpace: 'nowrap' }}>
                  快速模板:
                </span>
                {templates.map((tpl, i) => (
                  <button
                    key={`${tpl.sub_type || tpl.id || i}`}
                    type="button"
                    onClick={() => handleApplyTemplate(tpl)}
                    style={{
                      appearance: 'none',
                      border: 'none',
                      height: 25,
                      padding: '0 10px',
                      borderRadius: 999,
                      background: '#F4F4F5',
                      color: '#3F3F46',
                      fontSize: 11.5,
                      fontWeight: 500,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {stripEmojis(tpl.label || tpl.name)}
                  </button>
                ))}
              </div>
            ) : null}

            {/* Add Subscription Compact Composer */}
            <div
              style={{
                padding: 12,
                borderRadius: 12,
                background: '#F8FAFC',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'minmax(0, 1fr) 165px',
                  gap: 8,
                }}
              >
                <input
                  type="text"
                  placeholder="订阅名称（如：机器之心 / 少数派）"
                  value={subName}
                  onChange={(e) => setSubName(e.target.value)}
                  style={{
                    height: 32,
                    padding: '0 10px',
                    borderRadius: 8,
                    border: 'none',
                    outline: 'none',
                    background: '#FFFFFF',
                    boxShadow: '0 0 0 1px rgba(15, 23, 42, 0.07)',
                    fontSize: 12.5,
                    color: '#09090B',
                    fontFamily: 'inherit',
                  }}
                />
                <Select.Root value={subType} onValueChange={setSubType} size="1">
                  <Select.Trigger style={{ height: 32, borderRadius: 8 }} />
                  <Select.Content>
                    <Select.Item value="custom_rss">网站 RSS 订阅</Select.Item>
                    <Select.Item value="wechat_mp_watchlist">微信公众号</Select.Item>
                    <Select.Item value="github_releases">GitHub 项目更新</Select.Item>
                    <Select.Item value="arxiv_category">arXiv 论文分类</Select.Item>
                    <Select.Item value="bilibili_up">B站 UP主投稿</Select.Item>
                  </Select.Content>
                </Select.Root>
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  type="text"
                  placeholder="输入订阅链接、公众号地址或 UP主 ID..."
                  value={subTarget}
                  onChange={(e) => setSubTarget(e.target.value)}
                  style={{
                    flex: 1,
                    height: 34,
                    padding: '0 10px',
                    borderRadius: 8,
                    border: 'none',
                    outline: 'none',
                    background: '#FFFFFF',
                    boxShadow: '0 0 0 1px rgba(15, 23, 42, 0.07)',
                    fontSize: 12.5,
                    color: '#09090B',
                    fontFamily: 'inherit',
                  }}
                />
                <button
                  type="button"
                  disabled={busyKey === 'add-sub'}
                  onClick={() => void handleAddSubscription()}
                  style={{
                    appearance: 'none',
                    border: 'none',
                    background: '#09090B',
                    color: '#FFFFFF',
                    height: 34,
                    padding: '0 14px',
                    borderRadius: 8,
                    fontSize: 12.5,
                    fontWeight: 600,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    cursor: busyKey === 'add-sub' ? 'wait' : 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <Plus size={13} />
                  添加订阅
                </button>
              </div>
            </div>

            {/* Clean Borderless Subscription Rows */}
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {subs.length === 0 ? (
                <Text size="2" color="gray">
                  暂无订阅源，点击上方快速模板即可一键接入。
                </Text>
              ) : (
                subs.map((s, idx) => {
                  const previews = Array.isArray(s.items_preview) ? s.items_preview : [];
                  return (
                    <div
                      key={String(s.id)}
                      style={{
                        padding: '12px 0',
                        borderTop: idx === 0 ? 'none' : '1px solid rgba(15, 23, 42, 0.055)',
                        display: 'flex',
                        alignItems: 'flex-start',
                        justifyContent: 'space-between',
                        gap: 12,
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ fontSize: 13.5, fontWeight: 600, color: '#09090B' }}>
                            {stripEmojis(s.name)}
                          </span>
                          <span
                            style={{
                              fontSize: 10.5,
                              padding: '1px 7px',
                              borderRadius: 6,
                              background: '#F4F4F5',
                              color: '#52525B',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {stripEmojis(s.sub_type || s.platform || '订阅')}
                          </span>
                          <span className="studio-mono" style={{ fontSize: 11, color: '#71717A' }}>
                            {s.items_count ?? s.item_count ?? previews.length} 篇
                          </span>
                        </div>

                        <div
                          className="studio-mono"
                          style={{
                            fontSize: 11,
                            color: '#A1A1AA',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {s.target_id_or_url || s.feed_url || s.resolved_url}
                        </div>

                        {previews.slice(0, 2).map((pItem, pIdx) => {
                          const link = pItem.url || pItem.link || '';
                          return (
                            <button
                              key={pIdx}
                              type="button"
                              onClick={() => {
                                if (link) void handleExtractReader(link);
                              }}
                              style={{
                                appearance: 'none',
                                border: 'none',
                                background: 'transparent',
                                padding: 0,
                                textAlign: 'left',
                                fontSize: 12,
                                color: '#3F3F46',
                                cursor: link ? 'pointer' : 'default',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              · {stripEmojis(pItem.title || '最新推送')}
                            </button>
                          );
                        })}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                        <Switch
                          size="1"
                          checked={Boolean(s.enabled)}
                          onCheckedChange={(c) => void handleToggleSubscription(s, c)}
                        />
                        <button
                          type="button"
                          disabled={busyKey === `sync-${s.id}`}
                          onClick={() => void handleSyncSingle(s.id)}
                          style={{
                            appearance: 'none',
                            border: 'none',
                            background: '#F4F4F5',
                            color: '#27272A',
                            height: 26,
                            padding: '0 9px',
                            borderRadius: 6,
                            fontSize: 11.5,
                            fontWeight: 500,
                            cursor: 'pointer',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          同步
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteSub(s.id)}
                          title="删除订阅源"
                          style={{
                            appearance: 'none',
                            border: 'none',
                            background: 'transparent',
                            color: '#A1A1AA',
                            padding: 4,
                            cursor: 'pointer',
                            display: 'inline-flex',
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Column: Readwise-Grade Clean Markdown Reader */}
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: 14,
              padding: '18px 20px',
              boxShadow: '0 1px 3px rgba(15, 23, 42, 0.03), 0 0 0 1px rgba(15, 23, 42, 0.065)',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
              minWidth: 0,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 15, fontWeight: 650, color: '#09090B' }}>
                网页正文提取器
              </span>
              <span
                style={{
                  fontSize: 11,
                  padding: '2px 8px',
                  borderRadius: 999,
                  background: '#F4F4F5',
                  color: '#52525B',
                }}
              >
                去广告纯净版
              </span>
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <input
                type="url"
                placeholder="粘贴公众号文章、科技博客或海外资讯 URL..."
                value={readerUrl}
                onChange={(e) => setReaderUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleExtractReader();
                }}
                style={{
                  flex: 1,
                  height: 36,
                  padding: '0 12px',
                  borderRadius: 9,
                  border: 'none',
                  outline: 'none',
                  background: '#F4F4F5',
                  fontSize: 12.5,
                  color: '#09090B',
                  fontFamily: 'inherit',
                }}
              />
              <button
                type="button"
                disabled={busyKey === 'reader'}
                onClick={() => void handleExtractReader()}
                style={{
                  appearance: 'none',
                  border: 'none',
                  background: '#09090B',
                  color: '#FFFFFF',
                  height: 36,
                  padding: '0 15px',
                  borderRadius: 9,
                  fontSize: 12.5,
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  cursor: busyKey === 'reader' ? 'wait' : 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                <BookOpen size={13} />
                {busyKey === 'reader' ? '抽取中...' : '抽取正文'}
              </button>
            </div>

            <div style={{ display: 'flex', gap: 18, alignItems: 'center', flexWrap: 'wrap' }}>
              <label
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 12,
                  color: '#52525B',
                  cursor: 'pointer',
                }}
              >
                <Switch size="1" checked={useJinaFallback} onCheckedChange={setUseJinaFallback} />
                <span>Jina Reader 回退</span>
              </label>

              <label
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 12,
                  color: '#52525B',
                  cursor: 'pointer',
                }}
              >
                <Switch size="1" checked={saveToScraped} onCheckedChange={setSaveToScraped} />
                <span>归档至研究素材库</span>
              </label>
            </div>

            {readerResult ? (
              <div
                style={{
                  paddingTop: 12,
                  borderTop: '1px solid rgba(15, 23, 42, 0.06)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    gap: 10,
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 15.5, fontWeight: 650, color: '#09090B', lineHeight: 1.4 }}>
                      {stripEmojis(readerResult.title || '已抽取网页正文')}
                    </div>
                    <div
                      className="studio-mono"
                      style={{ marginTop: 4, fontSize: 11.5, color: '#71717A' }}
                    >
                      {stripEmojis(readerResult.author || '信源作者')} ·{' '}
                      {readerResult.word_count ?? readerMarkdown.length} 字 ·{' '}
                      {readerResult.reading_time_min ??
                        readerResult.estimated_read_min ??
                        Math.max(1, Math.round(readerMarkdown.length / 450))}{' '}
                      分钟阅读
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() =>
                        void copyPlainText(readerMarkdown).then(() =>
                          toast.success('已复制纯净 Markdown 正文'),
                        )
                      }
                      style={{
                        appearance: 'none',
                        border: 'none',
                        background: '#F4F4F5',
                        color: '#27272A',
                        height: 28,
                        padding: '0 10px',
                        borderRadius: 7,
                        fontSize: 12,
                        fontWeight: 550,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        cursor: 'pointer',
                      }}
                    >
                      <Copy size={12} />
                      复制
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        navigateTo('replicator', {
                          topic: stripEmojis(readerResult.title || ''),
                          benchmark_url: readerResult.url || readerUrl,
                        })
                      }
                      style={{
                        appearance: 'none',
                        border: '1px solid rgba(255, 36, 66, 0.22)',
                        background: '#FFF1F2',
                        color: '#E11D48',
                        height: 28,
                        padding: '0 10px',
                        borderRadius: 7,
                        fontSize: 12,
                        fontWeight: 600,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        cursor: 'pointer',
                      }}
                    >
                      <FlaskConical size={12} />
                      爆款复制
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const cleanT = stripEmojis(
                          readerResult.title || '基于参考文章深度改写',
                        );
                        setActiveTopic(cleanT, {
                          source: 'subscription',
                          url: readerResult.url || readerUrl,
                          title: cleanT,
                        });
                        navigateTo('editorial', {
                          topic: cleanT,
                          benchmark_url: readerResult.url || readerUrl,
                        });
                      }}
                      style={{
                        appearance: 'none',
                        border: '1px solid rgba(15, 23, 42, 0.09)',
                        background: '#FFFFFF',
                        color: '#09090B',
                        height: 28,
                        padding: '0 10px',
                        borderRadius: 7,
                        fontSize: 12,
                        fontWeight: 550,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      <FileText size={11.5} />
                      写文章
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const cleanT = stripEmojis(
                          readerResult.title || '基于参考文章制作短视频',
                        );
                        setActiveTopic(cleanT, {
                          source: 'subscription',
                          url: readerResult.url || readerUrl,
                          title: cleanT,
                        });
                        navigateTo('video', {
                          topic: cleanT,
                          benchmark_url: readerResult.url || readerUrl,
                        });
                      }}
                      style={{
                        appearance: 'none',
                        border: 'none',
                        background: '#09090B',
                        color: '#FFFFFF',
                        height: 28,
                        padding: '0 11px',
                        borderRadius: 7,
                        fontSize: 12,
                        fontWeight: 600,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      <Clapperboard size={11.5} />
                      做视频
                    </button>
                  </div>
                </div>

                {normalizeArray<string>(readerResult.key_points).length > 0 ? (
                  <div
                    style={{
                      padding: '10px 14px',
                      borderRadius: '0 10px 10px 0',
                      background: '#F8FAFC',
                      borderLeft: '2.5px solid #09090B',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    <span style={{ fontSize: 11, fontWeight: 650, color: '#71717A' }}>
                      核心要点摘录
                    </span>
                    {normalizeArray<string>(readerResult.key_points)
                      .slice(0, 4)
                      .map((kp, idx) => (
                        <span key={idx} style={{ fontSize: 12.5, color: '#18181B', lineHeight: 1.5 }}>
                          · {stripEmojis(kp)}
                        </span>
                      ))}
                  </div>
                ) : null}

                <div
                  style={{
                    padding: '14px 16px',
                    borderRadius: 12,
                    background: '#F8FAFC',
                    fontSize: 13.5,
                    lineHeight: 1.72,
                    color: '#18181B',
                    maxHeight: 400,
                    overflowY: 'auto',
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {readerMarkdown}
                </div>
              </div>
            ) : (
              <div
                style={{
                  minHeight: 260,
                  borderRadius: 12,
                  background: '#F8FAFC',
                  padding: 24,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  textAlign: 'center',
                  fontSize: 13,
                  lineHeight: 1.6,
                  color: '#71717A',
                }}
              >
                输入任意文章链接，或点击左侧订阅源最新推送条目，即可剥离广告弹窗还原纯净 Markdown。
              </div>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}

export default RadarPage;
