import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  Dialog,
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
  Award,
  BookOpen,
  Clapperboard,
  Code2,
  ExternalLink,
  FileText,
  Lock,
  Newspaper,
  Play,
  RefreshCw,
  Save,
  Search,
  Unlock,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  FEED_LINKS,
  api,
  asList,
  fmtBytes,
  fmtDate,
  normalizeObj,
} from '@/lib/api';
import { safeUrl, stripEmojis } from '@/lib/runtime';
import { useStudioStore } from '@/store/useStudioStore';
import type {
  AihotCluster,
  AihotItem,
  AihotPeriodical,
} from '@/types/models';

interface ExtendedAihotItem extends AihotItem {
  zh_title?: string;
  original_title?: string;
  answer_summary?: string;
  raw_summary?: string;
  recommend_reason?: string;
  tier?: string;
  item_type?: string;
  prefilter_status?: string;
  score_1?: number;
  score_2?: number;
  final_score?: number;
  dim_scores?: Record<string, unknown>;
}

interface ExtendedCluster extends AihotCluster {
  manual_locked?: boolean;
  is_rising?: boolean;
  unique_sources?: number;
}

interface ExtendedPeriodical extends AihotPeriodical {
  issue_key?: string;
  lead_summary?: string;
  markdown_content?: string;
}

interface PromptSummary {
  name: string;
  filename?: string;
  title?: string;
  hash?: string;
  short_hash?: string;
  sha256?: string;
  size?: number;
  size_bytes?: number;
  placeholders?: string[];
  content?: string;
}

interface SelectBenchRunRecord {
  id?: number | string;
  dataset_name?: string;
  prompt_hash?: string;
  sample_count?: number;
  best_threshold?: number;
  best_f1?: number;
  best_precision?: number;
  best_recall?: number;
  created_at?: string;
}

interface LeaderboardModelRow {
  name: string;
  provider?: string;
  vendor?: string;
  category?: string;
  context_window?: string | number;
  input_price?: number | string | null;
  output_price?: number | string | null;
  score?: number | string;
  arena_elo?: number | string;
  [key: string]: unknown;
}

const PERIOD_LABELS: Record<string, string> = {
  daily: 'AI 日报',
  weekly: 'AI 周刊',
  monthly: '深度内参',
};

function stripMultiline(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val)
    .split('\n')
    .map((ln) => stripEmojis(ln))
    .join('\n')
    .trim();
}

function readDimScore(item: ExtendedAihotItem, key: 'sig' | 'nov' | 'cred'): number | string {
  const dims = normalizeObj(item.dim_scores);
  const avg = normalizeObj(dims.avg);
  const val = dims[key] ?? avg[key];
  if (val === undefined || val === null || val === '') return '—';
  const num = Number(val);
  return Number.isFinite(num) ? Math.round(num) : '—';
}

export function AihotPage() {
  const syncVersion = useStudioStore((s) => s.syncVersion);
  const setActiveTopic = useStudioStore((s) => s.setActiveTopic);
  const navigateTo = useStudioStore((s) => s.navigateTo);
  const refreshOverview = useStudioStore((s) => s.refreshOverview);

  const [tab, setTab] = useState('feed');

  // Tab 1: Ranked Intelligence Table & Clusters
  const [items, setItems] = useState<ExtendedAihotItem[]>([]);
  const [clusters, setClusters] = useState<ExtendedCluster[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [tierFilter, setTierFilter] = useState('all');
  const [selectedOnly, setSelectedOnly] = useState(false);

  // Tab 2: 3 Periodicals (日报 / 周刊 / 内参)
  const [periodicals, setPeriodicals] = useState<ExtendedPeriodical[]>([]);
  const [periodFilter, setPeriodFilter] = useState('all');
  const [activePeriodical, setActivePeriodical] = useState<ExtendedPeriodical | null>(null);

  // Tab 3: 27 AIHOT Prompts Registry & Drawer Editor
  const [prompts, setPrompts] = useState<PromptSummary[]>([]);
  const [promptFilter, setPromptFilter] = useState('');
  const [drawerPrompt, setDrawerPrompt] = useState<PromptSummary | null>(null);
  const [drawerContent, setDrawerContent] = useState('');

  // Tab 4: SelectBench & Model Leaderboard
  const [benchRuns, setBenchRuns] = useState<SelectBenchRunRecord[]>([]);
  const [models, setModels] = useState<LeaderboardModelRow[]>([]);
  const [lbCategory, setLbCategory] = useState('all');

  const [busyKey, setBusyKey] = useState<string | null>(null);

  const loadFeed = useCallback(async () => {
    try {
      const res = await api.aihot.items({
        selected_only: selectedOnly || undefined,
        tier: tierFilter !== 'all' ? tierFilter : undefined,
        q: searchQuery.trim() || undefined,
        limit: 60,
      });
      setItems(asList<ExtendedAihotItem>(res));
    } catch {
      // ignore offline
    }
  }, [searchQuery, selectedOnly, tierFilter]);

  const loadSecondary = useCallback(async () => {
    const [cRes, pRes, prRes, sbRes, lbRes] = await Promise.all([
      api.aihot.clusters({ limit: 24 }).catch(() => null),
      api.aihot.periodicals(periodFilter !== 'all' ? periodFilter : '').catch(() => null),
      api.aihot.prompts().catch(() => null),
      api.aihot.selectBenchRuns().catch(() => null),
      api.aihot.leaderboard(lbCategory !== 'all' ? lbCategory : '').catch(() => null),
    ]);

    setClusters(asList<ExtendedCluster>(cRes, ['clusters', 'items']));

    const pList = asList<ExtendedPeriodical>(pRes, ['periodicals', 'items']);
    setPeriodicals(pList);
    if (pList[0]) {
      setActivePeriodical((prev) => {
        if (prev) {
          return pList.find((p) => String(p.id) === String(prev.id)) || pList[0];
        }
        return pList[0];
      });
    }

    setPrompts(asList<PromptSummary>(prRes, ['prompts', 'items']));
    setBenchRuns(asList<SelectBenchRunRecord>(sbRes, ['runs', 'items']));
    setModels(asList<LeaderboardModelRow>(lbRes, ['models', 'entries', 'items']));
  }, [lbCategory, periodFilter]);

  useEffect(() => {
    void loadFeed();
  }, [loadFeed]);

  useEffect(() => {
    void loadSecondary();
  }, [loadSecondary]);

  useEffect(() => {
    if (syncVersion > 0) {
      void loadFeed();
      void loadSecondary();
    }
  }, [loadFeed, loadSecondary, syncVersion]);

  const handleIngest = async () => {
    setBusyKey('ingest');
    try {
      await api.aihot.ingest({ use_llm: true, compile_daily: false });
      await Promise.all([loadFeed(), loadSecondary(), refreshOverview()]);
      toast.success('已完成 AI 情报流采集与三阶段 sig/nov/cred 评分');
    } catch (err) {
      toast.error(`采集评分失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleRebuildClusters = async () => {
    setBusyKey('clusters');
    try {
      await api.aihot.rebuildClusters();
      await loadSecondary();
      toast.success('已重新聚类 14 天热点事件簇');
    } catch (err) {
      toast.error(`重建聚类失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleClusterLock = async (cl: ExtendedCluster) => {
    const nextLocked = !(cl.manual_locked || cl.locked);
    try {
      await api.aihot.lockCluster(cl.id, nextLocked);
      await loadSecondary();
      toast.success(nextLocked ? '已锁定事件簇' : '已解除事件簇锁定');
    } catch (err) {
      toast.error(`操作失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleCompilePeriodical = async (ptype: 'daily' | 'weekly' | 'monthly') => {
    setBusyKey(`compile-${ptype}`);
    try {
      const res = await api.aihot.compilePeriodical({ period_type: ptype });
      const created: ExtendedPeriodical = res?.periodical || res;
      await loadSecondary();
      if (created?.id) setActivePeriodical(created);
      setTab('periodicals');
      toast.success(`已编译生成最新${PERIOD_LABELS[ptype]}`);
    } catch (err) {
      toast.error(`编译期刊失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handlePeriodicalToArticle = async (p: ExtendedPeriodical) => {
    setBusyKey('to-article');
    try {
      const res = await api.aihot.periodicalToArticle(p.id);
      const art = res?.article || res;
      toast.success('期刊已转为公众号深度稿件');
      navigateTo('editorial', { article_id: art?.id, topic: stripEmojis(p.title) });
    } catch (err) {
      toast.error(`转图文失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handlePeriodicalToVideo = async (p: ExtendedPeriodical) => {
    setBusyKey('to-video');
    try {
      const res = await api.aihot.periodicalToVideo(p.id);
      const proj = res?.project || res?.video || res;
      toast.success('期刊已转为 60 秒短视频分镜工程');
      navigateTo('video', { project_id: proj?.id, topic: stripEmojis(p.title) });
    } catch (err) {
      toast.error(`转短视频失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleOpenPromptDrawer = async (p: PromptSummary) => {
    setBusyKey(`prompt-${p.name}`);
    try {
      const detail = await api.aihot.getPrompt(p.name);
      const merged: PromptSummary = { ...p, ...detail };
      setDrawerPrompt(merged);
      setDrawerContent(String(detail?.content ?? p.content ?? ''));
    } catch (err) {
      toast.error(`加载 Prompt 模板失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleSavePrompt = async () => {
    if (!drawerPrompt) return;
    setBusyKey('save-prompt');
    try {
      await api.aihot.savePrompt(drawerPrompt.name, drawerContent);
      toast.success(`已热更新 Prompt 模板 ${drawerPrompt.name} 并重算 SHA-256 指纹`);
      setDrawerPrompt(null);
      await loadSecondary();
    } catch (err) {
      toast.error(`保存模板失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleRunSelectBench = async () => {
    setBusyKey('selectbench');
    try {
      await api.aihot.runSelectBench({ use_llm: false });
      await loadSecondary();
      toast.success('SelectBench 阈值扫描评测 (40..90) 已完成');
    } catch (err) {
      toast.error(`SelectBench 运行失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const filteredPrompts = useMemo(() => {
    const q = promptFilter.trim().toLowerCase();
    if (!q) return prompts;
    return prompts.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        String(p.title || '').toLowerCase().includes(q),
    );
  }, [promptFilter, prompts]);

  return (
    <section id="view-aihot" className="studio-page" aria-label="AI 情报流">
      <div className="studio-header">
        <div className="studio-header-main">
          <h1 className="studio-title">
            <Newspaper size={18} strokeWidth={1.75} />
            <span>AI 情报流与期刊编译中心</span>
          </h1>
          <p className="studio-subtitle">
            三阶段预筛与 sig / nov / cred 多维评分榜单、日报 / 周刊 / 内参自动汇编、Prompt 模板注册表与 SelectBench 评测榜单。
          </p>
        </div>

        <Flex gap="2" align="center" wrap="wrap">
          <Button
            size="2"
            variant="surface"
            color="gray"
            type="button"
            disabled={busyKey !== null}
            onClick={() => void handleCompilePeriodical('daily')}
          >
            <BookOpen size={14} />
            编译日报
          </Button>
          <Button
            size="2"
            type="button"
            style={{ backgroundColor: '#18181B', color: '#FAFAFA' }}
            disabled={busyKey !== null}
            onClick={() => void handleIngest()}
          >
            <RefreshCw size={14} />
            {busyKey === 'ingest' ? '采集评分中...' : '采集并评分'}
          </Button>
        </Flex>
      </div>

      <Tabs.Root value={tab} onValueChange={setTab}>
        <Tabs.List size="2">
          <Tabs.Trigger value="feed">情报评分榜 ({items.length})</Tabs.Trigger>
          <Tabs.Trigger value="periodicals">
            日报 / 周刊 / 内参 ({periodicals.length})
          </Tabs.Trigger>
          <Tabs.Trigger value="prompts">
            AIHOT Prompts ({prompts.length || 27})
          </Tabs.Trigger>
          <Tabs.Trigger value="selectbench">
            SelectBench 与模型榜单 ({models.length})
          </Tabs.Trigger>
        </Tabs.List>

        {/* ==================== TAB 1: RANKED INTELLIGENCE TABLE (sig/nov/cred) ==================== */}
        <Tabs.Content value="feed" style={{ paddingTop: 16 }}>
          <Flex direction="column" gap="3">
            <Card size="2">
              <Flex direction="column" gap="3">
                <Flex justify="between" align="center" gap="3" wrap="wrap">
                  <Flex align="center" gap="3" wrap="wrap">
                    <Select.Root value={tierFilter} onValueChange={setTierFilter}>
                      <Select.Trigger style={{ width: 140 }} />
                      <Select.Content>
                        <Select.Item value="all">全部信源层级</Select.Item>
                        <Select.Item value="T1">T1 一手核心源</Select.Item>
                        <Select.Item value="T1_5">T1.5 权威媒体</Select.Item>
                        <Select.Item value="T2">T2 社区前沿</Select.Item>
                      </Select.Content>
                    </Select.Root>

                    <Flex align="center" gap="2">
                      <Switch
                        size="1"
                        checked={selectedOnly}
                        onCheckedChange={setSelectedOnly}
                      />
                      <Text size="1" color="gray">
                        仅显示过线入选
                      </Text>
                    </Flex>

                    <Text size="1" color="gray" className="studio-mono">
                      RSS:{' '}
                      <a
                        href={FEED_LINKS.selectedRss}
                        target="_blank"
                        rel="noreferrer"
                        style={{ color: '#3F3F46' }}
                      >
                        selected.xml
                      </a>{' '}
                      ·{' '}
                      <a
                        href={FEED_LINKS.llmsTxt}
                        target="_blank"
                        rel="noreferrer"
                        style={{ color: '#3F3F46' }}
                      >
                        llms.txt
                      </a>
                    </Text>
                  </Flex>

                  <TextField.Root
                    size="1"
                    style={{ width: 220 }}
                    placeholder="检索情报标题或实体..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  >
                    <TextField.Slot>
                      <Search size={13} />
                    </TextField.Slot>
                  </TextField.Root>
                </Flex>

                <Table.Root variant="surface" size="1">
                  <Table.Header>
                    <Table.Row>
                      <Table.ColumnHeaderCell style={{ width: 46 }}>序</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell style={{ width: 135 }}>
                        信源 / 层级
                      </Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell>情报标题与要点</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell style={{ width: 148 }}>
                        sig / nov / cred
                      </Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell style={{ width: 88 }}>总分</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell style={{ width: 112 }}>操作</Table.ColumnHeaderCell>
                    </Table.Row>
                  </Table.Header>
                  <Table.Body>
                    {items.length === 0 ? (
                      <Table.Row>
                        <Table.Cell colSpan={6}>
                          <Text size="2" color="gray">
                            暂无情报记录，点击右上角「采集并评分」拉取一手信源并执行三阶段评分。
                          </Text>
                        </Table.Cell>
                      </Table.Row>
                    ) : (
                      items.map((item, idx) => {
                        const displayTitle = stripEmojis(
                          item.zh_title || item.title || item.original_title || '未命名情报',
                        );
                        const summaryText = stripEmojis(
                          item.answer_summary || item.summary || item.raw_summary || '',
                        );
                        const finalScore =
                          item.final_score ?? item.total_score ?? item.quality_score ?? 0;
                        const sig = readDimScore(item, 'sig');
                        const nov = readDimScore(item, 'nov');
                        const cred = readDimScore(item, 'cred');

                        return (
                          <Table.Row key={String(item.id)}>
                            <Table.Cell className="studio-mono">
                              {String(idx + 1).padStart(2, '0')}
                            </Table.Cell>
                            <Table.Cell>
                              <Flex direction="column" gap="1">
                                <Flex align="center" gap="1">
                                  <Badge variant="surface" color="gray" className="studio-mono">
                                    {stripEmojis(item.tier || 'T2')}
                                  </Badge>
                                  {item.selected ? (
                                    <Badge variant="soft" color="green">
                                      入选
                                    </Badge>
                                  ) : null}
                                </Flex>
                                <Text size="1" color="gray">
                                  {stripEmojis(item.source_name || 'AI Source')}
                                </Text>
                              </Flex>
                            </Table.Cell>
                            <Table.Cell>
                              <Flex direction="column" gap="1">
                                <Flex align="center" gap="2">
                                  <Text size="2" weight="medium">
                                    {displayTitle}
                                  </Text>
                                  {item.url ? (
                                    <a
                                      href={safeUrl(item.url)}
                                      target="_blank"
                                      rel="noreferrer"
                                      style={{ color: '#71717A', display: 'inline-flex' }}
                                    >
                                      <ExternalLink size={12} />
                                    </a>
                                  ) : null}
                                </Flex>
                                {summaryText ? (
                                  <Text size="1" color="gray" style={{ lineHeight: 1.45 }}>
                                    {summaryText.slice(0, 140)}
                                  </Text>
                                ) : null}
                              </Flex>
                            </Table.Cell>
                            <Table.Cell className="studio-mono">
                              <Text size="1">
                                {sig} / {nov} / {cred}
                              </Text>
                            </Table.Cell>
                            <Table.Cell>
                              <Flex direction="column">
                                <Text size="2" weight="bold" className="studio-mono">
                                  {finalScore}
                                </Text>
                                {item.score_1 !== undefined && item.score_2 !== undefined ? (
                                  <Text size="1" color="gray" className="studio-mono">
                                    R1:{item.score_1} R2:{item.score_2}
                                  </Text>
                                ) : null}
                              </Flex>
                            </Table.Cell>
                            <Table.Cell>
                              <Button
                                size="1"
                                variant="surface"
                                color="gray"
                                type="button"
                                onClick={() => {
                                  setActiveTopic(displayTitle, {
                                    source: 'aihot',
                                    id: item.id,
                                    url: item.url,
                                    title: displayTitle,
                                  });
                                  navigateTo('trinity', {
                                    topic: displayTitle,
                                    aihot_item_id: item.id,
                                    benchmark_url: item.url,
                                  });
                                }}
                              >
                                立项
                                <ArrowRight size={11} />
                              </Button>
                            </Table.Cell>
                          </Table.Row>
                        );
                      })
                    )}
                  </Table.Body>
                </Table.Root>
              </Flex>
            </Card>

            {/* Event Clusters Strip */}
            <Card size="2">
              <Flex justify="between" align="center" mb="3">
                <Heading size="2">热点事件聚类簇 ({clusters.length})</Heading>
                <Button
                  size="1"
                  variant="surface"
                  color="gray"
                  type="button"
                  disabled={busyKey === 'clusters'}
                  onClick={() => void handleRebuildClusters()}
                >
                  <RefreshCw size={12} />
                  重建事件聚类
                </Button>
              </Flex>
              {clusters.length === 0 ? (
                <Text size="2" color="gray">
                  暂无聚类事件簇。
                </Text>
              ) : (
                <div className="studio-grid-3">
                  {clusters.slice(0, 6).map((cl) => {
                    const isLocked = Boolean(cl.manual_locked || cl.locked);
                    return (
                      <Card key={String(cl.id)} size="1">
                        <Flex direction="column" gap="1">
                          <Flex justify="between" align="center" gap="2">
                            <Badge variant="soft" color="gray" className="studio-mono">
                              热度 {Math.round(Number(cl.heat_score ?? 0))} · {cl.item_count ?? 1} 篇
                            </Badge>
                            <Button
                              size="1"
                              variant="ghost"
                              color="gray"
                              type="button"
                              onClick={() => void handleToggleClusterLock(cl)}
                              title={isLocked ? '解锁聚类' : '锁定聚类'}
                            >
                              {isLocked ? <Lock size={12} /> : <Unlock size={12} />}
                            </Button>
                          </Flex>
                          <Text size="2" weight="medium">
                            {stripEmojis(cl.title)}
                          </Text>
                        </Flex>
                      </Card>
                    );
                  })}
                </div>
              )}
            </Card>
          </Flex>
        </Tabs.Content>

        {/* ==================== TAB 2: 3 PERIODICALS (日报 / 周刊 / 内参) ==================== */}
        <Tabs.Content value="periodicals" style={{ paddingTop: 16 }}>
          <Flex direction="column" gap="3">
            <Card size="2">
              <Flex justify="between" align="center" wrap="wrap" gap="2">
                <Flex gap="1" wrap="wrap">
                  {[
                    { key: 'all', label: '全部刊物' },
                    { key: 'daily', label: 'AI 日报' },
                    { key: 'weekly', label: 'AI 周刊' },
                    { key: 'monthly', label: '深度内参' },
                  ].map((pt) => (
                    <Button
                      key={pt.key}
                      size="1"
                      variant={periodFilter === pt.key ? 'solid' : 'surface'}
                      color="gray"
                      highContrast={periodFilter === pt.key}
                      type="button"
                      onClick={() => setPeriodFilter(pt.key)}
                    >
                      {pt.label}
                    </Button>
                  ))}
                </Flex>

                <Flex gap="2" wrap="wrap">
                  <Button
                    size="1"
                    variant="surface"
                    color="gray"
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => void handleCompilePeriodical('daily')}
                  >
                    编译今日日报
                  </Button>
                  <Button
                    size="1"
                    variant="surface"
                    color="gray"
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => void handleCompilePeriodical('weekly')}
                  >
                    编译本周周刊
                  </Button>
                  <Button
                    size="1"
                    type="button"
                    style={{ backgroundColor: '#18181B', color: '#FAFAFA' }}
                    disabled={busyKey !== null}
                    onClick={() => void handleCompilePeriodical('monthly')}
                  >
                    编译深度内参
                  </Button>
                </Flex>
              </Flex>
            </Card>

            <div className="studio-split-sidebar">
              {/* Periodicals Roster */}
              <Card size="2">
                <Flex direction="column" gap="2">
                  <Heading size="2">期刊归档 ({periodicals.length})</Heading>
                  <Separator size="4" />
                  {periodicals.length === 0 ? (
                    <Text size="2" color="gray">
                      暂无已编译刊物，点击上方按钮编译日报、周刊或内参。
                    </Text>
                  ) : (
                    periodicals.map((p) => {
                      const active = String(activePeriodical?.id) === String(p.id);
                      return (
                        <button
                          key={String(p.id)}
                          type="button"
                          onClick={() => setActivePeriodical(p)}
                          style={{
                            appearance: 'none',
                            textAlign: 'left',
                            padding: '10px 12px',
                            borderRadius: 8,
                            border: active
                              ? '1px solid #18181B'
                              : '1px solid var(--gray-a5)',
                            background: active ? '#F9F9FB' : '#FFFFFF',
                            cursor: 'pointer',
                            width: '100%',
                          }}
                        >
                          <Flex justify="between" align="center" mb="1">
                            <Badge variant="soft" color="gray">
                              {PERIOD_LABELS[p.period_type] || p.period_type}
                            </Badge>
                            <Text size="1" color="gray" className="studio-mono">
                              {p.issue_key || fmtDate(p.created_at)}
                            </Text>
                          </Flex>
                          <Text size="2" weight={active ? 'bold' : 'medium'}>
                            {stripEmojis(p.title)}
                          </Text>
                        </button>
                      );
                    })
                  )}
                </Flex>
              </Card>

              {/* Selected Periodical Markdown Viewer & One-Click Editorial/Video Handoff */}
              <Card size="2">
                {activePeriodical ? (
                  <Flex direction="column" gap="3">
                    <Flex justify="between" align="center" wrap="wrap" gap="2">
                      <Flex direction="column" gap="1">
                        <Flex align="center" gap="2">
                          <Badge variant="surface" color="gray">
                            {PERIOD_LABELS[activePeriodical.period_type] ||
                              activePeriodical.period_type}
                          </Badge>
                          <Heading size="3">{stripEmojis(activePeriodical.title)}</Heading>
                        </Flex>
                        {activePeriodical.lead_summary ? (
                          <Text size="2" color="gray">
                            {stripEmojis(activePeriodical.lead_summary)}
                          </Text>
                        ) : null}
                      </Flex>

                      <Flex gap="2" wrap="wrap">
                        <Button
                          size="1"
                          variant="surface"
                          color="gray"
                          type="button"
                          disabled={busyKey === 'to-article'}
                          onClick={() => void handlePeriodicalToArticle(activePeriodical)}
                        >
                          <FileText size={13} />
                          转公众号排版
                        </Button>
                        <Button
                          size="1"
                          type="button"
                          style={{ backgroundColor: '#18181B', color: '#FAFAFA' }}
                          disabled={busyKey === 'to-video'}
                          onClick={() => void handlePeriodicalToVideo(activePeriodical)}
                        >
                          <Clapperboard size={13} />
                          转 60s 短视频
                        </Button>
                      </Flex>
                    </Flex>

                    <TextArea
                      rows={18}
                      readOnly
                      className="studio-mono"
                      style={{ fontSize: 12.5, lineHeight: 1.65 }}
                      value={stripMultiline(
                        activePeriodical.markdown_content || activePeriodical.markdown || '',
                      )}
                    />
                  </Flex>
                ) : (
                  <Text size="2" color="gray">
                    选择左侧一期日报、周刊或深度内参查看汇编全文。
                  </Text>
                )}
              </Card>
            </div>
          </Flex>
        </Tabs.Content>

        {/* ==================== TAB 3: 27 AIHOT PROMPTS REGISTRY & DRAWER ==================== */}
        <Tabs.Content value="prompts" style={{ paddingTop: 16 }}>
          <Card size="2">
            <Flex direction="column" gap="3">
              <Flex justify="between" align="center" wrap="wrap" gap="2">
                <Flex align="center" gap="2">
                  <Code2 size={16} />
                  <Heading size="2">AIHOT 编审流水线 Prompt 模板库 ({prompts.length})</Heading>
                </Flex>
                <TextField.Root
                  size="1"
                  style={{ width: 240 }}
                  placeholder="过滤模板名称..."
                  value={promptFilter}
                  onChange={(e) => setPromptFilter(e.target.value)}
                />
              </Flex>

              <Table.Root variant="surface" size="1">
                <Table.Header>
                  <Table.Row>
                    <Table.ColumnHeaderCell style={{ width: 46 }}>序</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>模板标识</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>功能说明</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell style={{ width: 135 }}>
                      SHA-256 摘要
                    </Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell style={{ width: 88 }}>大小</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell style={{ width: 110 }}>操作</Table.ColumnHeaderCell>
                  </Table.Row>
                </Table.Header>
                <Table.Body>
                  {filteredPrompts.length === 0 ? (
                    <Table.Row>
                      <Table.Cell colSpan={6}>
                        <Text size="2" color="gray">
                          未找到匹配的 Prompt 模板。
                        </Text>
                      </Table.Cell>
                    </Table.Row>
                  ) : (
                    filteredPrompts.map((pr, idx) => (
                      <Table.Row key={pr.name}>
                        <Table.Cell className="studio-mono">
                          {String(idx + 1).padStart(2, '0')}
                        </Table.Cell>
                        <Table.Cell className="studio-mono">{pr.name}</Table.Cell>
                        <Table.Cell>{stripEmojis(pr.title || pr.filename || pr.name)}</Table.Cell>
                        <Table.Cell className="studio-mono">
                          {String(pr.short_hash || pr.hash || pr.sha256 || '').slice(0, 12) || '—'}
                        </Table.Cell>
                        <Table.Cell className="studio-mono">
                          {fmtBytes(pr.size ?? pr.size_bytes)}
                        </Table.Cell>
                        <Table.Cell>
                          <Button
                            size="1"
                            variant="surface"
                            color="gray"
                            type="button"
                            disabled={busyKey === `prompt-${pr.name}`}
                            onClick={() => void handleOpenPromptDrawer(pr)}
                          >
                            查看 / 编辑
                          </Button>
                        </Table.Cell>
                      </Table.Row>
                    ))
                  )}
                </Table.Body>
              </Table.Root>
            </Flex>
          </Card>
        </Tabs.Content>

        {/* ==================== TAB 4: SELECTBENCH & MODEL LEADERBOARD ==================== */}
        <Tabs.Content value="selectbench" style={{ paddingTop: 16 }}>
          <Flex direction="column" gap="3">
            {/* SelectBench Calibration Runner */}
            <Card size="2">
              <Flex justify="between" align="center" mb="3" wrap="wrap" gap="2">
                <Flex direction="column" gap="1">
                  <Heading size="2">SelectBench 选品阈值校准基准 (40..90 Step 2)</Heading>
                  <Text size="1" color="gray">
                    在标注金标准样本集上扫描最优入选阈值，量化评估 Precision / Recall / F1。
                  </Text>
                </Flex>
                <Button
                  size="1"
                  type="button"
                  style={{ backgroundColor: '#18181B', color: '#FAFAFA' }}
                  disabled={busyKey === 'selectbench'}
                  onClick={() => void handleRunSelectBench()}
                >
                  <Play size={12} />
                  {busyKey === 'selectbench' ? '扫描评测中...' : '运行 SelectBench 评测'}
                </Button>
              </Flex>

              <Table.Root variant="surface" size="1">
                <Table.Header>
                  <Table.Row>
                    <Table.ColumnHeaderCell>基准数据集</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>样本数</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>最优阈值</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>Best F1</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>Precision</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>Recall</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>Prompt 指纹</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>运行时间</Table.ColumnHeaderCell>
                  </Table.Row>
                </Table.Header>
                <Table.Body>
                  {benchRuns.length === 0 ? (
                    <Table.Row>
                      <Table.Cell colSpan={8}>
                        <Text size="2" color="gray">
                          暂无历史基准记录，点击右上角「运行 SelectBench 评测」生成校准曲线。
                        </Text>
                      </Table.Cell>
                    </Table.Row>
                  ) : (
                    benchRuns.map((run, idx) => (
                      <Table.Row key={String(run.id || idx)}>
                        <Table.Cell className="studio-mono">
                          {stripEmojis(run.dataset_name || 'gold.example.jsonl')}
                        </Table.Cell>
                        <Table.Cell className="studio-mono">{run.sample_count ?? 0}</Table.Cell>
                        <Table.Cell>
                          <Badge variant="solid" color="gray" highContrast className="studio-mono">
                            {run.best_threshold ?? 65}
                          </Badge>
                        </Table.Cell>
                        <Table.Cell className="studio-mono">
                          {Number(run.best_f1 ?? 0).toFixed(3)}
                        </Table.Cell>
                        <Table.Cell className="studio-mono">
                          {Number(run.best_precision ?? 0).toFixed(3)}
                        </Table.Cell>
                        <Table.Cell className="studio-mono">
                          {Number(run.best_recall ?? 0).toFixed(3)}
                        </Table.Cell>
                        <Table.Cell className="studio-mono">
                          {String(run.prompt_hash || '—').slice(0, 12)}
                        </Table.Cell>
                        <Table.Cell className="studio-mono">
                          {fmtDate(run.created_at)}
                        </Table.Cell>
                      </Table.Row>
                    ))
                  )}
                </Table.Body>
              </Table.Root>
            </Card>

            {/* Model Capability & Pricing Leaderboard */}
            <Card size="2">
              <Flex justify="between" align="center" mb="3" wrap="wrap" gap="2">
                <Flex align="center" gap="2">
                  <Award size={16} />
                  <Heading size="2">大模型评测与百万 Token 定价榜 ({models.length})</Heading>
                </Flex>

                <Select.Root value={lbCategory} onValueChange={setLbCategory}>
                  <Select.Trigger style={{ width: 150 }} />
                  <Select.Content>
                    <Select.Item value="all">全部模型类别</Select.Item>
                    <Select.Item value="general">通用旗舰</Select.Item>
                    <Select.Item value="reasoning">深度推理</Select.Item>
                    <Select.Item value="coding">代码工程</Select.Item>
                    <Select.Item value="open_weight">开源权重</Select.Item>
                  </Select.Content>
                </Select.Root>
              </Flex>

              <Table.Root variant="surface" size="1">
                <Table.Header>
                  <Table.Row>
                    <Table.ColumnHeaderCell style={{ width: 48 }}>排名</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>模型名称</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>类别 / 厂商</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>上下文窗口</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>输入 ($/1M)</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>输出 ($/1M)</Table.ColumnHeaderCell>
                  </Table.Row>
                </Table.Header>
                <Table.Body>
                  {models.length === 0 ? (
                    <Table.Row>
                      <Table.Cell colSpan={6}>
                        <Text size="2" color="gray">
                          暂无模型榜单数据。
                        </Text>
                      </Table.Cell>
                    </Table.Row>
                  ) : (
                    models.slice(0, 60).map((m, idx) => (
                      <Table.Row key={`${m.name}-${idx}`}>
                        <Table.Cell className="studio-mono">
                          {String(idx + 1).padStart(2, '0')}
                        </Table.Cell>
                        <Table.Cell>
                          <Text size="2" weight="medium" className="studio-mono">
                            {stripEmojis(m.name)}
                          </Text>
                        </Table.Cell>
                        <Table.Cell>
                          <Badge variant="soft" color="gray">
                            {stripEmojis(m.provider || m.vendor || m.category || 'general')}
                          </Badge>
                        </Table.Cell>
                        <Table.Cell className="studio-mono">
                          {String(m.context_window ?? '—')}
                        </Table.Cell>
                        <Table.Cell className="studio-mono">
                          {m.input_price !== null && m.input_price !== undefined
                            ? String(m.input_price)
                            : '—'}
                        </Table.Cell>
                        <Table.Cell className="studio-mono">
                          {m.output_price !== null && m.output_price !== undefined
                            ? String(m.output_price)
                            : '—'}
                        </Table.Cell>
                      </Table.Row>
                    ))
                  )}
                </Table.Body>
              </Table.Root>
            </Card>
          </Flex>
        </Tabs.Content>
      </Tabs.Root>

      {/* AIHOT Prompt Viewer / Hot-Save Editor Modal */}
      <Dialog.Root
        open={Boolean(drawerPrompt)}
        onOpenChange={(o) => {
          if (!o) setDrawerPrompt(null);
        }}
      >
        <Dialog.Content maxWidth="680px">
          <Dialog.Title className="studio-mono">
            Prompt: {drawerPrompt?.name}.md
          </Dialog.Title>
          <Dialog.Description size="1" color="gray" mb="3" className="studio-mono">
            SHA-256: {drawerPrompt?.sha256 || drawerPrompt?.hash || '—'} · 变量占位符:{' '}
            {(drawerPrompt?.placeholders || []).join(', ') || '无'}
          </Dialog.Description>
          <Flex direction="column" gap="3">
            <TextArea
              rows={16}
              className="studio-mono"
              style={{ fontSize: 12.5, lineHeight: 1.6 }}
              value={drawerContent}
              onChange={(e) => setDrawerContent(e.target.value)}
            />
            <Flex justify="end" gap="2">
              <Button
                variant="soft"
                color="gray"
                type="button"
                onClick={() => setDrawerPrompt(null)}
              >
                关闭
              </Button>
              <Button
                type="button"
                style={{ backgroundColor: '#18181B', color: '#FAFAFA' }}
                disabled={busyKey === 'save-prompt'}
                onClick={() => void handleSavePrompt()}
              >
                <Save size={13} />
                {busyKey === 'save-prompt' ? '保存中...' : '保存并更新指纹'}
              </Button>
            </Flex>
          </Flex>
        </Dialog.Content>
      </Dialog.Root>
    </section>
  );
}

export default AihotPage;
