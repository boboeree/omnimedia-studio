import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  Flex,
  Heading,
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
  ArrowRight,
  BookOpen,
  Copy,
  ExternalLink,
  FileText,
  Plus,
  RefreshCw,
  Rss,
  Search,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  api,
  asList,
  copyPlainText,
  fmtDate,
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

function stripMultiline(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val)
    .split('\n')
    .map((ln) => stripEmojis(ln))
    .join('\n')
    .trim();
}

export function RadarPage() {
  const setActiveTopic = useStudioStore((s) => s.setActiveTopic);
  const navigateTo = useStudioStore((s) => s.navigateTo);
  const refreshOverview = useStudioStore((s) => s.refreshOverview);

  const [tab, setTab] = useState('trends');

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
    <section id="view-radar" className="studio-page" aria-label="热点与订阅">
      <div className="studio-header">
        <div className="studio-header-main">
          <h1 className="studio-title">
            <Rss size={18} strokeWidth={1.75} />
            <span>全网热点雷达与创作者订阅池</span>
          </h1>
          <p className="studio-subtitle">
            多平台实时热榜信号聚合、WeWe-RSS / RSSHub 创作者订阅同步与 Crawl4AI 纯净正文阅读器。
          </p>
        </div>
        <Flex gap="2" align="center" wrap="wrap">
          <Button
            size="2"
            variant="surface"
            color="gray"
            type="button"
            disabled={busyKey === 'refresh-trends'}
            onClick={() => void handleRefreshHotlist()}
          >
            <RefreshCw size={14} />
            {busyKey === 'refresh-trends' ? '抓取热榜中...' : '刷新实时热榜'}
          </Button>
        </Flex>
      </div>

      <Tabs.Root value={tab} onValueChange={setTab}>
        <Tabs.List size="2">
          <Tabs.Trigger value="trends">
            {platformPills.length >= 12 ? `${platformPills.length} 平台实时热榜` : '12 平台实时热榜'} (
            {displayedTrends.length})
          </Tabs.Trigger>
          <Tabs.Trigger value="subscriptions">
            创作者订阅池与纯净阅读器 ({subs.length})
          </Tabs.Trigger>
        </Tabs.List>

        {/* ==================== TAB 1: REAL-TIME HOTLIST TABLE ==================== */}
        <Tabs.Content value="trends" style={{ paddingTop: 16 }}>
          <Card size="2">
            <Flex direction="column" gap="3">
              {/* Platform Filter Pills + Search */}
              <Flex justify="between" align="center" gap="3" wrap="wrap">
                <Flex gap="1" wrap="wrap" align="center" style={{ flex: 1 }}>
                  <button
                    type="button"
                    onClick={() => setSelectedPlatform('all')}
                    style={{
                      appearance: 'none',
                      border:
                        selectedPlatform === 'all'
                          ? '1px solid #18181B'
                          : '1px solid var(--gray-a5)',
                      background: selectedPlatform === 'all' ? '#18181B' : '#FFFFFF',
                      color: selectedPlatform === 'all' ? '#FAFAFA' : '#3F3F46',
                      borderRadius: 999,
                      height: 26,
                      padding: '0 11px',
                      fontSize: 12,
                      cursor: 'pointer',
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
                          border: active
                            ? '1px solid #18181B'
                            : '1px solid var(--gray-a5)',
                          background: active ? '#18181B' : '#FFFFFF',
                          color: active ? '#FAFAFA' : '#3F3F46',
                          borderRadius: 999,
                          height: 26,
                          padding: '0 11px',
                          fontSize: 12,
                          cursor: 'pointer',
                        }}
                      >
                        {p.name}
                      </button>
                    );
                  })}
                </Flex>

                <TextField.Root
                  size="1"
                  style={{ width: 220 }}
                  placeholder="搜索热点关键词..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                >
                  <TextField.Slot>
                    <Search size={13} />
                  </TextField.Slot>
                </TextField.Root>
              </Flex>

              {/* High-Density Tabular 01..50 Hotlist Table */}
              <Table.Root variant="surface" size="1">
                <Table.Header>
                  <Table.Row>
                    <Table.ColumnHeaderCell style={{ width: 52 }}>排名</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell style={{ width: 118 }}>信源平台</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>热点话题</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell style={{ width: 110 }}>热度指标</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell style={{ width: 105 }}>采集时间</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell style={{ width: 170 }}>操作</Table.ColumnHeaderCell>
                  </Table.Row>
                </Table.Header>
                <Table.Body>
                  {displayedTrends.length === 0 ? (
                    <Table.Row>
                      <Table.Cell colSpan={6}>
                        <Text size="2" color="gray">
                          暂无匹配的热榜信号，点击右上角「刷新实时热榜」拉取全网最新榜单。
                        </Text>
                      </Table.Cell>
                    </Table.Row>
                  ) : (
                    displayedTrends.map((t, idx) => {
                      const rankNum = idx + 1;
                      const rankStr = String(rankNum).padStart(2, '0');
                      const cleanTitle = stripEmojis(t.title);
                      const heatVal =
                        t.hot_display ?? t.hot_value ?? t.hot_score ?? '—';

                      return (
                        <Table.Row key={`${t.platform}-${t.id}-${idx}`}>
                          <Table.Cell>
                            <Text
                              size="2"
                              weight={rankNum <= 3 ? 'bold' : 'regular'}
                              className="studio-mono"
                              style={{
                                color: rankNum <= 3 ? '#18181B' : '#71717A',
                              }}
                            >
                              {rankStr}
                            </Text>
                          </Table.Cell>
                          <Table.Cell>
                            <Badge variant="soft" color="gray">
                              {stripEmojis(t.platform_label || t.platform)}
                            </Badge>
                          </Table.Cell>
                          <Table.Cell>
                            <Flex align="center" gap="2">
                              <Text size="2" weight="medium">
                                {cleanTitle}
                              </Text>
                              {t.url ? (
                                <a
                                  href={safeUrl(t.url)}
                                  target="_blank"
                                  rel="noreferrer"
                                  title="打开原网页"
                                  style={{ color: '#71717A', display: 'inline-flex' }}
                                >
                                  <ExternalLink size={12} />
                                </a>
                              ) : null}
                            </Flex>
                          </Table.Cell>
                          <Table.Cell className="studio-mono">
                            {stripEmojis(heatVal)}
                          </Table.Cell>
                          <Table.Cell className="studio-mono">
                            {fmtDate(t.captured_at || t.created_at)}
                          </Table.Cell>
                          <Table.Cell>
                            <Flex gap="1" wrap="wrap">
                              <Button
                                size="1"
                                variant="surface"
                                color="gray"
                                type="button"
                                onClick={() => {
                                  setActiveTopic(cleanTitle, {
                                    source: 'trend',
                                    id: t.id,
                                    url: t.url,
                                    title: cleanTitle,
                                    platform: t.platform,
                                  });
                                  navigateTo('trinity', {
                                    topic: cleanTitle,
                                    trend_id: t.id,
                                    benchmark_url: t.url,
                                  });
                                }}
                              >
                                一源三端立项
                                <ArrowRight size={11} />
                              </Button>
                              {t.url ? (
                                <Button
                                  size="1"
                                  variant="ghost"
                                  color="gray"
                                  type="button"
                                  title="用纯净阅读器解析正文"
                                  onClick={() => {
                                    setTab('subscriptions');
                                    void handleExtractReader(t.url);
                                  }}
                                >
                                  <BookOpen size={12} />
                                </Button>
                              ) : null}
                            </Flex>
                          </Table.Cell>
                        </Table.Row>
                      );
                    })
                  )}
                </Table.Body>
              </Table.Root>
            </Flex>
          </Card>
        </Tabs.Content>

        {/* ==================== TAB 2: SUBSCRIPTION POOL & CLEAN READER ==================== */}
        <Tabs.Content value="subscriptions" style={{ paddingTop: 16 }}>
          <div className="studio-grid-2">
            {/* Left Column: WeWe-RSS / RSSHub Creator Subscription Pool */}
            <Card size="2">
              <Flex direction="column" gap="3">
                <Flex justify="between" align="center" wrap="wrap" gap="2">
                  <Heading size="3">创作者订阅池 (WeWe-RSS / RSSHub)</Heading>
                  <Button
                    size="1"
                    variant="surface"
                    color="gray"
                    type="button"
                    disabled={busyKey === 'sync-all'}
                    onClick={() => void handleSyncAll()}
                  >
                    <RefreshCw size={12} />
                    {busyKey === 'sync-all' ? '并发同步中...' : '同步全部订阅'}
                  </Button>
                </Flex>

                {/* Quick Templates Strip */}
                {templates.length > 0 ? (
                  <Flex gap="1" wrap="wrap" align="center">
                    <Text size="1" color="gray" style={{ marginRight: 4 }}>
                      快速模板:
                    </Text>
                    {templates.map((tpl, i) => (
                      <Button
                        key={`${tpl.sub_type || tpl.id || i}`}
                        size="1"
                        variant="soft"
                        color="gray"
                        type="button"
                        onClick={() => handleApplyTemplate(tpl)}
                      >
                        {stripEmojis(tpl.label || tpl.name)}
                      </Button>
                    ))}
                  </Flex>
                ) : null}

                {/* Add Subscription Form */}
                <div className="studio-grid-2" style={{ gap: 8 }}>
                  <TextField.Root
                    size="1"
                    placeholder="订阅名称（如：机器之心 / Karpathy）"
                    value={subName}
                    onChange={(e) => setSubName(e.target.value)}
                  />
                  <Select.Root value={subType} onValueChange={setSubType}>
                    <Select.Trigger />
                    <Select.Content>
                      <Select.Item value="custom_rss">标准 RSS / RSSHub 路由</Select.Item>
                      <Select.Item value="wechat_mp_watchlist">WeWe-RSS 公众号观察</Select.Item>
                      <Select.Item value="github_releases">GitHub Releases 监控</Select.Item>
                      <Select.Item value="arxiv_category">arXiv 论文分类</Select.Item>
                      <Select.Item value="bilibili_up">B站 UP主投稿流</Select.Item>
                    </Select.Content>
                  </Select.Root>
                </div>

                <Flex gap="2">
                  <TextField.Root
                    style={{ flex: 1 }}
                    placeholder="输入 RSS Feed URL、公众号地址、owner/repo 或 arXiv 分类..."
                    value={subTarget}
                    onChange={(e) => setSubTarget(e.target.value)}
                  />
                  <Button
                    size="2"
                    type="button"
                    style={{ backgroundColor: '#18181B', color: '#FAFAFA' }}
                    disabled={busyKey === 'add-sub'}
                    onClick={() => void handleAddSubscription()}
                  >
                    <Plus size={14} />
                    添加订阅
                  </Button>
                </Flex>

                <Separator size="4" />

                {/* Subscriptions Table */}
                <Table.Root variant="surface" size="1">
                  <Table.Header>
                    <Table.Row>
                      <Table.ColumnHeaderCell>订阅源</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell style={{ width: 64 }}>条目</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell style={{ width: 62 }}>启用</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell style={{ width: 110 }}>操作</Table.ColumnHeaderCell>
                    </Table.Row>
                  </Table.Header>
                  <Table.Body>
                    {subs.length === 0 ? (
                      <Table.Row>
                        <Table.Cell colSpan={4}>
                          <Text size="2" color="gray">
                            暂无订阅源，点击上方模板即可快速接入。
                          </Text>
                        </Table.Cell>
                      </Table.Row>
                    ) : (
                      subs.map((s) => {
                        const previews = Array.isArray(s.items_preview) ? s.items_preview : [];
                        return (
                          <Table.Row key={String(s.id)}>
                            <Table.Cell>
                              <Flex direction="column" gap="1">
                                <Flex align="center" gap="2">
                                  <Text size="2" weight="medium">
                                    {stripEmojis(s.name)}
                                  </Text>
                                  <Badge variant="soft" color="gray">
                                    {stripEmojis(s.sub_type || s.platform || 'rss')}
                                  </Badge>
                                </Flex>
                                <Text
                                  size="1"
                                  color="gray"
                                  className="studio-mono"
                                  style={{
                                    maxWidth: 260,
                                    whiteSpace: 'nowrap',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                  }}
                                >
                                  {s.target_id_or_url || s.feed_url || s.resolved_url}
                                </Text>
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
                                        fontSize: 11.5,
                                        color: '#3F3F46',
                                        cursor: link ? 'pointer' : 'default',
                                        textDecoration: link ? 'underline' : 'none',
                                      }}
                                    >
                                      · {stripEmojis(pItem.title || '最新推送').slice(0, 34)}
                                    </button>
                                  );
                                })}
                              </Flex>
                            </Table.Cell>
                            <Table.Cell className="studio-mono">
                              {s.items_count ?? s.item_count ?? previews.length}
                            </Table.Cell>
                            <Table.Cell>
                              <Switch
                                size="1"
                                checked={Boolean(s.enabled)}
                                onCheckedChange={(c) => void handleToggleSubscription(s, c)}
                              />
                            </Table.Cell>
                            <Table.Cell>
                              <Flex gap="1">
                                <Button
                                  size="1"
                                  variant="surface"
                                  color="gray"
                                  type="button"
                                  disabled={busyKey === `sync-${s.id}`}
                                  onClick={() => void handleSyncSingle(s.id)}
                                >
                                  同步
                                </Button>
                                <Button
                                  size="1"
                                  variant="ghost"
                                  color="gray"
                                  type="button"
                                  onClick={() => void handleDeleteSub(s.id)}
                                >
                                  <Trash2 size={12} />
                                </Button>
                              </Flex>
                            </Table.Cell>
                          </Table.Row>
                        );
                      })
                    )}
                  </Table.Body>
                </Table.Root>
              </Flex>
            </Card>

            {/* Right Column: Crawl4AI Clean Markdown Reader */}
            <Card size="2">
              <Flex direction="column" gap="3">
                <Flex justify="between" align="center">
                  <Heading size="3">Crawl4AI 纯净正文阅读器</Heading>
                  <Badge variant="surface" color="gray" className="studio-mono">
                    Clean Markdown
                  </Badge>
                </Flex>

                <Flex gap="2">
                  <TextField.Root
                    style={{ flex: 1 }}
                    placeholder="粘贴公众号文章、科技博客或海外资讯 URL..."
                    value={readerUrl}
                    onChange={(e) => setReaderUrl(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleExtractReader();
                    }}
                  />
                  <Button
                    size="2"
                    type="button"
                    style={{ backgroundColor: '#18181B', color: '#FAFAFA' }}
                    disabled={busyKey === 'reader'}
                    onClick={() => void handleExtractReader()}
                  >
                    <BookOpen size={14} />
                    {busyKey === 'reader' ? '抽取中...' : '抽取正文'}
                  </Button>
                </Flex>

                <Flex gap="4" align="center" wrap="wrap">
                  <Flex align="center" gap="2">
                    <Switch
                      size="1"
                      checked={useJinaFallback}
                      onCheckedChange={setUseJinaFallback}
                    />
                    <Text size="1" color="gray">
                      Jina Reader 备选回退
                    </Text>
                  </Flex>
                  <Flex align="center" gap="2">
                    <Switch
                      size="1"
                      checked={saveToScraped}
                      onCheckedChange={setSaveToScraped}
                    />
                    <Text size="1" color="gray">
                      自动归档至研究素材库
                    </Text>
                  </Flex>
                </Flex>

                <Separator size="4" />

                {readerResult ? (
                  <Flex direction="column" gap="2">
                    <Flex justify="between" align="start" gap="2" wrap="wrap">
                      <Flex direction="column" gap="1" style={{ flex: 1, minWidth: 0 }}>
                        <Heading size="3">
                          {stripEmojis(readerResult.title || '已抽取网页正文')}
                        </Heading>
                        <Text size="1" color="gray" className="studio-mono">
                          作者: {stripEmojis(readerResult.author || '—')} · 字数:{' '}
                          {readerResult.word_count ?? readerMarkdown.length} · 预计阅读:{' '}
                          {readerResult.reading_time_min ??
                            readerResult.estimated_read_min ??
                            Math.max(1, Math.round(readerMarkdown.length / 450))}{' '}
                          分钟
                        </Text>
                      </Flex>

                      <Flex gap="2" wrap="wrap">
                        <Button
                          size="1"
                          variant="surface"
                          color="gray"
                          type="button"
                          onClick={() =>
                            void copyPlainText(readerMarkdown).then(() =>
                              toast.success('已复制纯净 Markdown 正文'),
                            )
                          }
                        >
                          <Copy size={12} />
                          复制
                        </Button>
                        <Button
                          size="1"
                          type="button"
                          style={{ backgroundColor: '#18181B', color: '#FAFAFA' }}
                          onClick={() => {
                            const cleanT = stripEmojis(
                              readerResult.title || '基于参考文章深度重构',
                            );
                            setActiveTopic(cleanT, {
                              source: 'subscription',
                              url: readerResult.url || readerUrl,
                              title: cleanT,
                            });
                            navigateTo('trinity', {
                              topic: cleanT,
                              benchmark_url: readerResult.url || readerUrl,
                            });
                          }}
                        >
                          一源三端立项
                          <ArrowRight size={11} />
                        </Button>
                        <Button
                          size="1"
                          variant="surface"
                          color="gray"
                          type="button"
                          onClick={() =>
                            navigateTo('replicator', {
                              topic: stripEmojis(readerResult.title || ''),
                              benchmark_url: readerResult.url || readerUrl,
                            })
                          }
                        >
                          <FileText size={12} />
                          拆解骨架
                        </Button>
                      </Flex>
                    </Flex>

                    {normalizeArray<string>(readerResult.key_points).length > 0 ? (
                      <Card size="1" style={{ background: '#F9F9FB' }}>
                        <Flex direction="column" gap="1">
                          <Text size="1" weight="bold" color="gray">
                            核心要点摘录
                          </Text>
                          {normalizeArray<string>(readerResult.key_points)
                            .slice(0, 4)
                            .map((kp, idx) => (
                              <Text key={idx} size="1">
                                · {stripEmojis(kp)}
                              </Text>
                            ))}
                        </Flex>
                      </Card>
                    ) : null}

                    <TextArea
                      rows={15}
                      readOnly
                      className="studio-mono"
                      style={{ fontSize: 12.5, lineHeight: 1.65 }}
                      value={readerMarkdown}
                    />
                  </Flex>
                ) : (
                  <Flex
                    align="center"
                    justify="center"
                    style={{
                      minHeight: 280,
                      borderRadius: 8,
                      background: '#F9F9FB',
                      border: '1px dashed var(--gray-a5)',
                      padding: 20,
                    }}
                  >
                    <Text size="2" color="gray">
                      输入任意文章链接或点击左侧订阅源最新推送条目，即可剥离广告弹窗还原干净 Markdown。
                    </Text>
                  </Flex>
                )}
              </Flex>
            </Card>
          </div>
        </Tabs.Content>
      </Tabs.Root>
    </section>
  );
}

export default RadarPage;
