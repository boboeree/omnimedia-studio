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
  Tabs,
  Text,
  TextArea,
  TextField,
} from '@radix-ui/themes';
import {
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  Copy,
  Download,
  FilePlus2,
  FileText,
  GitBranch,
  Image as ImageIcon,
  Layers,
  Mic,
  Plus,
  Quote,
  Radar,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  api,
  asList,
  copyPlainText,
  copyRichHtml,
  fmtDate,
  normalizeArray,
  normalizeObj,
} from '@/lib/api';
import { safeUrl, stripEmojis } from '@/lib/runtime';
import { useStudioStore } from '@/store/useStudioStore';
import type {
  ChartAsset,
  EditorialArticle,
  TopicDossier,
  WechatThemeSpec,
} from '@/types/models';

interface ExtendedThemeSpec extends WechatThemeSpec {
  primary?: string;
  color?: string;
  engine?: string;
  english_name?: string;
  dark_mode?: boolean;
}

interface ExtendedArticle extends EditorialArticle {
  markdown_content?: string;
  link_footnotes_enabled?: boolean;
  word_count?: number;
  cards?: Array<{ index?: number; url: string; title?: string; path?: string }>;
  hkr?: Record<string, unknown>;
}

interface ExtendedChart extends ChartAsset {
  url?: string;
  subtitle?: string;
  aspect_ratio?: string;
  markdown_embed?: string;
  filename?: string;
}

const FALLBACK_WECHAT_THEMES: ExtendedThemeSpec[] = [
  { id: 'wenyan_orangeheart', name: '文颜·橙心', primary: '#EF7060', engine: '@wenyan-md/core' },
  { id: 'wenyan_lapis', name: '文颜·青金石', primary: '#386797', engine: '@wenyan-md/core' },
  { id: 'wenyan_pie', name: '文颜·少数派', primary: '#D7191A', engine: '@wenyan-md/core' },
  { id: 'wenyan_phycat', name: '文颜·物理猫薄荷', primary: '#16A085', engine: '@wenyan-md/core' },
  { id: 'wenyan_maize', name: '文颜·柔和麦黄', primary: '#D49B35', engine: '@wenyan-md/core' },
  { id: 'wenyan_rainbow', name: '文颜·清新彩虹', primary: '#6366F1', engine: '@wenyan-md/core' },
  { id: 'vermilion_editorial', name: '朱砂刊首', primary: '#E34D1C', engine: 'doocs/md-inline' },
  { id: 'emerald_biz', name: '翡翠商参', primary: '#1D8559', engine: 'doocs/md-inline' },
  { id: 'warm_essay', name: '暖纸随笔', primary: '#9A5B32', engine: 'doocs/md-inline' },
  { id: 'swiss_minimal', name: '瑞士极简', primary: '#111317', engine: 'doocs/md-inline' },
  { id: 'midnight_tech', name: '午夜极客', primary: '#38BDF8', engine: 'doocs/md-inline', dark_mode: true },
  { id: 'ocean_brief', name: '深海简报', primary: '#0F5B8E', engine: 'doocs/md-inline' },
  { id: 'bamboo_note', name: '竹青手记', primary: '#3E6B4F', engine: 'doocs/md-inline' },
  { id: 'amber_journal', name: '琥珀日志', primary: '#C27803', engine: 'doocs/md-inline' },
];

function stripMultiline(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val)
    .split('\n')
    .map((line) => stripEmojis(line))
    .join('\n')
    .trim();
}

function getThemeColor(theme?: ExtendedThemeSpec | null): string {
  return theme?.primary || theme?.color || theme?.accent || '#18181B';
}

function getArticleMarkdown(art?: ExtendedArticle | null): string {
  if (!art) return '';
  return String(art.markdown_content ?? art.markdown ?? art.content_md ?? '');
}

function getArticleHtml(art?: ExtendedArticle | null): string {
  if (!art) return '';
  return String(art.wechat_html ?? art.html_content ?? '');
}

export function EditorialPage() {
  const activeTopic = useStudioStore((s) => s.activeTopic);
  const activeArticleId = useStudioStore((s) => s.activeArticleId);
  const activeDossierId = useStudioStore((s) => s.activeDossierId);
  const viewPayload = useStudioStore((s) => s.viewPayload);
  const setActiveArticleId = useStudioStore((s) => s.setActiveArticleId);
  const navigateTo = useStudioStore((s) => s.navigateTo);
  const refreshOverview = useStudioStore((s) => s.refreshOverview);

  const [themes, setThemes] = useState<ExtendedThemeSpec[]>(FALLBACK_WECHAT_THEMES);
  const [articles, setArticles] = useState<ExtendedArticle[]>([]);
  const [dossiers, setDossiers] = useState<TopicDossier[]>([]);
  const [charts, setCharts] = useState<ExtendedChart[]>([]);

  const [activeArticle, setActiveArticle] = useState<ExtendedArticle | null>(null);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [markdown, setMarkdown] = useState('');
  const [selectedTheme, setSelectedTheme] = useState('vermilion_editorial');
  const [footnotesEnabled, setFootnotesEnabled] = useState(true);
  const [dirty, setDirty] = useState(false);

  const [craftTab, setCraftTab] = useState('charts');
  const [rewritePlatform, setRewritePlatform] = useState('zhihu');

  // New Article Modal state
  const [genOpen, setGenOpen] = useState(false);
  const [genTopic, setGenTopic] = useState(activeTopic || '');
  const [genDossierId, setGenDossierId] = useState<string>('none');
  const [genNotes, setGenNotes] = useState('');

  // Chart & Card controls
  const [customChartTitle, setCustomChartTitle] = useState('');
  const [customQuote, setCustomQuote] = useState('');
  const [maxCards, setMaxCards] = useState('6');
  const [cardBrand, setCardBrand] = useState('声浪工坊 · OmniMedia');

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const hydrateEditorFromArticle = useCallback(
    (art: ExtendedArticle) => {
      setActiveArticle(art);
      setActiveArticleId(art.id);
      setTitle(stripEmojis(art.title || ''));
      setSubtitle(stripEmojis(art.subtitle || ''));
      setMarkdown(getArticleMarkdown(art));
      setSelectedTheme(art.theme || 'vermilion_editorial');
      setFootnotesEnabled(art.link_footnotes_enabled !== false);
      setDirty(false);
    },
    [setActiveArticleId],
  );

  const loadCharts = useCallback(async (articleId?: string | number | null) => {
    try {
      const cRes = await api.charts.list(
        articleId ? { article_id: articleId, limit: 24 } : { limit: 24 },
      );
      setCharts(asList<ExtendedChart>(cRes));
    } catch {
      // ignore offline
    }
  }, []);

  const loadWorkspace = useCallback(
    async (preferId?: string | number | null) => {
      const [tRes, aRes, dRes] = await Promise.all([
        api.editorial.themes().catch(() => null),
        api.editorial.articles(40).catch(() => null),
        api.replicator.dossiers(25).catch(() => null),
      ]);

      const tList = asList<ExtendedThemeSpec>(tRes);
      if (tList.length > 0) {
        setThemes(tList);
      }

      const dList = asList<TopicDossier>(dRes);
      setDossiers(dList);

      const aList = asList<ExtendedArticle>(aRes);
      setArticles(aList);

      const targetId =
        preferId ??
        viewPayload?.article_id ??
        activeArticleId ??
        (aList[0] ? aList[0].id : null);

      if (targetId !== null && targetId !== undefined && aList.length > 0) {
        const matched =
          aList.find((item) => String(item.id) === String(targetId)) || aList[0];
        if (matched) {
          hydrateEditorFromArticle(matched);
          await loadCharts(matched.id);
          return;
        }
      }
      await loadCharts(null);
    },
    [activeArticleId, hydrateEditorFromArticle, loadCharts, viewPayload?.article_id],
  );

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  useEffect(() => {
    const incomingTopic =
      (typeof viewPayload?.topic === 'string' && viewPayload.topic.trim()) || activeTopic;
    if (incomingTopic) {
      setGenTopic(stripEmojis(incomingTopic));
    }
    if (activeDossierId) {
      setGenDossierId(String(activeDossierId));
    }
  }, [activeDossierId, activeTopic, viewPayload?.topic]);

  const activeThemeObj = useMemo(
    () => themes.find((t) => t.id === selectedTheme) || themes[0] || FALLBACK_WECHAT_THEMES[0],
    [selectedTheme, themes],
  );

  const previewHtml = getArticleHtml(activeArticle);
  const wordCount = useMemo(
    () => markdown.replace(/\s+/g, '').length,
    [markdown],
  );

  const handleSelectArticle = async (articleIdStr: string) => {
    const found = articles.find((a) => String(a.id) === articleIdStr);
    if (found) {
      hydrateEditorFromArticle(found);
      await loadCharts(found.id);
    }
    try {
      const detailRes = await api.editorial.getArticle(articleIdStr);
      const full: ExtendedArticle = detailRes?.article || detailRes;
      if (full && full.id) {
        hydrateEditorFromArticle(full);
      }
    } catch {
      // keep cached entry
    }
  };

  const persistCurrentEdits = async (
    overrideMarkdown?: string,
    overrideTheme?: string,
    overrideFootnotes?: boolean,
  ): Promise<ExtendedArticle | null> => {
    if (!activeArticle?.id) return null;
    const mdToSave = overrideMarkdown !== undefined ? overrideMarkdown : markdown;
    const themeToSave = overrideTheme !== undefined ? overrideTheme : selectedTheme;
    const fnToSave = overrideFootnotes !== undefined ? overrideFootnotes : footnotesEnabled;

    const res = await api.editorial.update(activeArticle.id, {
      title: title.trim() || activeArticle.title,
      subtitle: subtitle.trim(),
      markdown_content: mdToSave,
      theme: themeToSave,
      link_footnotes_enabled: fnToSave,
    });
    const updated: ExtendedArticle = res?.article || res;
    if (updated && updated.id) {
      setActiveArticle(updated);
      setArticles((prev) =>
        prev.map((item) => (String(item.id) === String(updated.id) ? updated : item)),
      );
      setDirty(false);
      return updated;
    }
    return activeArticle;
  };

  const handleSave = async () => {
    if (!activeArticle?.id) {
      setGenOpen(true);
      return;
    }
    setBusyAction('save');
    try {
      await persistCurrentEdits();
      toast.success('稿件已保存并更新 375px 内联排版预览');
    } catch (err) {
      toast.error(`保存失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleThemeChange = async (nextTheme: string) => {
    setSelectedTheme(nextTheme);
    if (!activeArticle?.id) return;
    setBusyAction('render');
    try {
      if (dirty) {
        await persistCurrentEdits(undefined, nextTheme, footnotesEnabled);
      } else {
        const res = await api.editorial.render(activeArticle.id, {
          theme: nextTheme,
          link_footnotes_enabled: footnotesEnabled,
        });
        const html = res?.wechat_html || res?.html || res?.article?.wechat_html || '';
        const updated: ExtendedArticle = res?.article || {
          ...activeArticle,
          wechat_html: html,
          theme: nextTheme,
        };
        setActiveArticle(updated);
        setArticles((prev) =>
          prev.map((a) => (String(a.id) === String(updated.id) ? updated : a)),
        );
      }
    } catch (err) {
      toast.error(`切换排版主题失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleFootnotesToggle = async (checked: boolean) => {
    setFootnotesEnabled(checked);
    if (!activeArticle?.id) return;
    setBusyAction('render');
    try {
      if (dirty) {
        await persistCurrentEdits(undefined, selectedTheme, checked);
      } else {
        const res = await api.editorial.render(activeArticle.id, {
          theme: selectedTheme,
          link_footnotes_enabled: checked,
        });
        const html = res?.wechat_html || res?.html || res?.article?.wechat_html || '';
        setActiveArticle((prev) =>
          prev ? { ...prev, wechat_html: html, link_footnotes_enabled: checked } : prev,
        );
      }
    } catch (err) {
      toast.error(`更新外链脚注失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleGenerateNew = async () => {
    const cleanTopic = stripEmojis(genTopic).trim();
    if (!cleanTopic) {
      toast.error('请输入公众号深度撰稿主题');
      return;
    }
    setBusyAction('generate');
    try {
      const res = await api.editorial.generate({
        topic: cleanTopic,
        dossier_id: genDossierId !== 'none' ? Number(genDossierId) : undefined,
        theme: selectedTheme,
        link_footnotes_enabled: footnotesEnabled,
        notes: genNotes.trim(),
        use_llm: true,
      });
      const created: ExtendedArticle = res?.article || res;
      setGenOpen(false);
      setGenNotes('');
      toast.success('已完成深度长文撰稿与公众号内联排版');
      await Promise.all([loadWorkspace(created?.id), refreshOverview()]);
    } catch (err) {
      toast.error(`撰稿失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteArticle = async () => {
    if (!activeArticle?.id) return;
    setBusyAction('delete');
    try {
      await api.editorial.deleteArticle(activeArticle.id);
      toast.success('已删除当前稿件');
      setActiveArticle(null);
      await Promise.all([loadWorkspace(null), refreshOverview()]);
    } catch (err) {
      toast.error(`删除失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleGenerateCover = async () => {
    if (!activeArticle?.id) return;
    setBusyAction('cover');
    try {
      if (dirty) await persistCurrentEdits();
      const res = await api.editorial.generateCover(activeArticle.id);
      const updated: ExtendedArticle = res?.article || {
        ...activeArticle,
        cover_url: res?.cover_url || res?.url,
      };
      setActiveArticle(updated);
      toast.success('已生成 2.35:1 公众号头条封面');
    } catch (err) {
      toast.error(`封面生成失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyAction(null);
    }
  };

  const insertSnippetIntoMarkdown = async (snippet: string, autoSave = false) => {
    const el = textareaRef.current;
    let nextMd = '';
    if (el && typeof el.selectionStart === 'number') {
      const start = el.selectionStart;
      const end = el.selectionEnd ?? start;
      nextMd = `${markdown.slice(0, start)}\n\n${snippet}\n\n${markdown.slice(end)}`;
    } else {
      nextMd = `${markdown.trimEnd()}\n\n${snippet}\n`;
    }
    setMarkdown(nextMd);
    setDirty(true);
    if (autoSave && activeArticle?.id) {
      try {
        await persistCurrentEdits(nextMd);
      } catch {
        // user can manually save if offline
      }
    }
  };

  const handleBuildChart = async (
    kind: 'auto' | 'comparison' | 'radar' | 'flowchart' | 'quote',
  ) => {
    const artId = activeArticle?.id ? Number(activeArticle.id) : undefined;
    const baseTitle =
      customChartTitle.trim() ||
      title.trim() ||
      genTopic.trim() ||
      '核心指标与工作流实测对照';

    setBusyAction(`chart-${kind}`);
    try {
      if (dirty && activeArticle?.id) {
        await persistCurrentEdits();
      }
      if (kind === 'auto') {
        if (!activeArticle?.id) {
          toast.error('请先选择或创建一篇稿件再生成成套配图');
          return;
        }
        const res = await api.charts.autoForArticle(activeArticle.id);
        const list = asList<ExtendedChart>(res);
        if (list.length > 0) {
          setCharts((prev) => [...list, ...prev.filter((p) => !list.some((n) => n.url === p.url))]);
        } else {
          await loadCharts(activeArticle.id);
        }
        toast.success(`已为当前稿件生成 ${list.length || 4} 张配套数据图表`);
        return;
      }

      let res: any;
      if (kind === 'comparison') {
        res = await api.charts.comparison({
          title: `${baseTitle.slice(0, 22)} · 效能对比`,
          theme_id: selectedTheme,
          article_id: artId,
        });
      } else if (kind === 'radar') {
        res = await api.charts.radar({
          title: `${baseTitle.slice(0, 22)} · 六维质量雷达`,
          theme_id: selectedTheme,
          article_id: artId,
        });
      } else if (kind === 'flowchart') {
        res = await api.charts.flowchart({
          title: `${baseTitle.slice(0, 22)} · 标准执行 SOP`,
          theme_id: selectedTheme,
          article_id: artId,
        });
      } else {
        res = await api.charts.quotePoster({
          quote: customQuote.trim(),
          article_title: baseTitle,
          markdown_content: markdown,
          theme_id: selectedTheme,
          article_id: artId,
        });
      }
      const chartObj: ExtendedChart = res?.chart || res;
      if (chartObj && (chartObj.url || chartObj.image_url)) {
        setCharts((prev) => [chartObj, ...prev]);
      } else {
        await loadCharts(activeArticle?.id);
      }
      toast.success('数据图表已生成，可一键插入 Markdown 正文');
    } catch (err) {
      toast.error(`生成图表失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleSliceCards = async () => {
    if (!activeArticle?.id) {
      toast.error('请先选择或保存稿件');
      return;
    }
    setBusyAction('cards');
    try {
      if (dirty) await persistCurrentEdits();
      const res = await api.editorial.sliceCards(activeArticle.id, {
        max_cards: Number(maxCards) || 6,
        theme: selectedTheme,
        brand: stripEmojis(cardBrand).trim() || '声浪工坊 · OmniMedia',
      });
      const updated: ExtendedArticle = res?.article || {
        ...activeArticle,
        social_cards: asList(res, ['cards', 'social_cards']),
      };
      setActiveArticle(updated);
      toast.success('已切分小红书 3:4 知识卡片组');
    } catch (err) {
      toast.error(`卡片切分失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleMultiRewrite = async () => {
    if (!activeArticle?.id) {
      toast.error('请先选择或保存稿件');
      return;
    }
    setBusyAction('rewrite');
    try {
      if (dirty) await persistCurrentEdits();
      const res = await api.editorial.rewrite(activeArticle.id, {
        platforms: ['zhihu', 'toutiao', 'xiaohongshu', 'weibo'],
        use_llm: true,
      });
      const rewrites = normalizeObj(res?.rewrites || res);
      setActiveArticle((prev) => (prev ? { ...prev, rewrites } : prev));
      toast.success('已完成知乎 / 头条 / 百家号 / 小红书多端改写');
    } catch (err) {
      toast.error(`改写失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleEvaluateHkr = async () => {
    if (!activeArticle?.id) {
      toast.error('请先选择或保存稿件');
      return;
    }
    setBusyAction('hkr');
    try {
      if (dirty) await persistCurrentEdits();
      const res = await api.editorial.evaluateHkr(activeArticle.id);
      const hkr = normalizeObj(res?.hkr_score || res?.hkr || res);
      setActiveArticle((prev) => (prev ? { ...prev, hkr_score: hkr, hkr } : prev));
      toast.success('已完成 HKR 三维内容质检');
    } catch (err) {
      toast.error(`HKR 质检失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyAction(null);
    }
  };

  // Derived craft data
  const socialCards = useMemo(() => {
    const raw = activeArticle?.social_cards || activeArticle?.cards || [];
    return Array.isArray(raw) ? raw : [];
  }, [activeArticle]);

  const rewritesMap = useMemo(() => {
    const raw = normalizeObj(activeArticle?.rewrites);
    const out: Record<string, { label: string; title: string; content: string; tags: string[] }> = {};
    const defs: Array<{ key: string; label: string; fallbackFrom?: string }> = [
      { key: 'zhihu', label: '知乎深度回答' },
      { key: 'toutiao', label: '今日头条资讯' },
      { key: 'baijiahao', label: '百家号深度专栏', fallbackFrom: 'toutiao' },
      { key: 'xiaohongshu', label: '小红书图文笔记' },
      { key: 'weibo', label: '微博短观点' },
    ];
    for (const d of defs) {
      const src = raw[d.key] ?? (d.fallbackFrom ? raw[d.fallbackFrom] : undefined);
      if (!src) continue;
      if (typeof src === 'string') {
        out[d.key] = {
          label: d.label,
          title: stripEmojis(title),
          content: stripMultiline(src),
          tags: [],
        };
      } else if (typeof src === 'object') {
        const obj = src as Record<string, unknown>;
        const baseTitle = stripEmojis(obj.title || title);
        const baseContent = stripMultiline(obj.content || obj.body || '');
        out[d.key] = {
          label: d.label,
          title:
            d.key === 'baijiahao' && d.fallbackFrom && !raw.baijiahao
              ? `${baseTitle}（行业观察专栏）`.slice(0, 32)
              : baseTitle,
          content: baseContent,
          tags: normalizeArray<string>(obj.tags).map((t) => stripEmojis(t)),
        };
      }
    }
    return out;
  }, [activeArticle?.rewrites, title]);

  const hkrScore = useMemo(() => {
    const raw = normalizeObj(activeArticle?.hkr_score || activeArticle?.hkr);
    return {
      hasScore: typeof raw.total === 'number' || typeof raw.happy === 'number',
      happy: Number(raw.happy ?? 0),
      knowledge: Number(raw.knowledge ?? 0),
      resonance: Number(raw.resonance ?? 0),
      total: Number(raw.total ?? 0),
      tier: stripEmojis(raw.tier || '—'),
      clicheHits: normalizeArray<string>(raw.cliche_hits).map((c) => stripEmojis(c)),
      suggestions: normalizeArray<string>(raw.suggestions).map((s) => stripEmojis(s)),
      metrics: normalizeObj(raw.metrics),
    };
  }, [activeArticle]);

  return (
    <section id="view-editorial" className="studio-page" aria-label="公众号排版">
      {/* Compact Single-Row doocs/md Style Toolbar */}
      <Card size="2" style={{ padding: '10px 14px' }}>
        <Flex direction="column" gap="2">
          <Flex justify="between" align="center" gap="2" wrap="wrap">
            <Flex align="center" gap="2" wrap="wrap" style={{ minWidth: 0, flex: 1 }}>
              <Flex align="center" gap="2">
                <FileText size={16} strokeWidth={1.75} />
                <Text size="2" weight="bold">
                  公众号排版台
                </Text>
              </Flex>

              <Separator orientation="vertical" style={{ height: 16 }} />

              {/* Article Selector */}
              <Select.Root
                value={activeArticle?.id ? String(activeArticle.id) : undefined}
                onValueChange={(v) => void handleSelectArticle(v)}
              >
                <Select.Trigger
                  placeholder="选择历史稿件..."
                  style={{ minWidth: 200, maxWidth: 280 }}
                />
                <Select.Content>
                  {articles.length === 0 ? (
                    <Select.Item value="empty" disabled>
                      暂无历史稿件
                    </Select.Item>
                  ) : (
                    articles.map((art) => (
                      <Select.Item key={String(art.id)} value={String(art.id)}>
                        #{art.id} · {stripEmojis(art.title || '未命名稿件').slice(0, 24)}
                      </Select.Item>
                    ))
                  )}
                </Select.Content>
              </Select.Root>

              {/* 14-Theme Selector with 8px Swatch Dot */}
              <Select.Root
                value={selectedTheme}
                onValueChange={(v) => void handleThemeChange(v)}
              >
                <Select.Trigger style={{ minWidth: 156 }}>
                  <Flex align="center" gap="2" as="span">
                    <span
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: 999,
                        backgroundColor: getThemeColor(activeThemeObj),
                        display: 'inline-block',
                        flexShrink: 0,
                      }}
                    />
                    <span>{stripEmojis(activeThemeObj?.name || selectedTheme)}</span>
                  </Flex>
                </Select.Trigger>
                <Select.Content>
                  <Select.Group>
                    <Select.Label>文颜开源主题 (@wenyan-md/core)</Select.Label>
                    {themes
                      .filter((t) => t.id.startsWith('wenyan_'))
                      .map((t) => (
                        <Select.Item key={t.id} value={t.id}>
                          <Flex align="center" gap="2" as="span">
                            <span
                              style={{
                                width: 8,
                                height: 8,
                                borderRadius: 999,
                                backgroundColor: getThemeColor(t),
                                display: 'inline-block',
                              }}
                            />
                            <span>{stripEmojis(t.name)}</span>
                          </Flex>
                        </Select.Item>
                      ))}
                  </Select.Group>
                  <Select.Separator />
                  <Select.Group>
                    <Select.Label>内联杂志主题 (doocs/md)</Select.Label>
                    {themes
                      .filter((t) => !t.id.startsWith('wenyan_'))
                      .map((t) => (
                        <Select.Item key={t.id} value={t.id}>
                          <Flex align="center" gap="2" as="span">
                            <span
                              style={{
                                width: 8,
                                height: 8,
                                borderRadius: 999,
                                backgroundColor: getThemeColor(t),
                                display: 'inline-block',
                              }}
                            />
                            <span>{stripEmojis(t.name)}</span>
                          </Flex>
                        </Select.Item>
                      ))}
                  </Select.Group>
                </Select.Content>
              </Select.Root>

              {/* Footnotes Switch */}
              <Flex align="center" gap="2" style={{ paddingLeft: 4 }}>
                <Switch
                  size="1"
                  checked={footnotesEnabled}
                  onCheckedChange={(c) => void handleFootnotesToggle(c)}
                />
                <Text size="1" color="gray">
                  外链转脚注
                </Text>
              </Flex>
            </Flex>

            {/* Right Toolbar Actions */}
            <Flex align="center" gap="2" wrap="wrap">
              <Button
                size="1"
                variant="surface"
                color="gray"
                type="button"
                onClick={() => setGenOpen(true)}
              >
                <FilePlus2 size={13} />
                生成新稿
              </Button>

              <Button
                size="1"
                variant="surface"
                color="gray"
                type="button"
                disabled={!activeArticle?.id || busyAction === 'save'}
                onClick={() => void handleSave()}
              >
                <Save size={13} />
                {busyAction === 'save' ? '保存中...' : dirty ? '保存修改' : '保存'}
              </Button>

              <Button
                size="1"
                type="button"
                disabled={!previewHtml}
                style={{ backgroundColor: '#18181B', color: '#FAFAFA' }}
                onClick={() =>
                  void copyRichHtml(previewHtml, markdown).then((mode) =>
                    toast.success(
                      mode === 'rich'
                        ? '已复制微信公众号内联富文本，可直接粘贴至公众号后台'
                        : '已复制纯文本内容至剪贴板',
                    ),
                  )
                }
              >
                <Copy size={13} />
                复制微信富文本
              </Button>
            </Flex>
          </Flex>

          {/* 14 WeChat Inline-CSS Theme Swatch Pills Row */}
          <Flex
            align="center"
            gap="1"
            wrap="wrap"
            style={{
              paddingTop: 6,
              borderTop: '1px solid var(--gray-a4)',
            }}
          >
            <Text size="1" color="gray" style={{ marginRight: 4 }}>
              主题 ({themes.length}):
            </Text>
            {themes.map((t) => {
              const active = t.id === selectedTheme;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => void handleThemeChange(t.id)}
                  title={stripEmojis(t.description || t.name)}
                  style={{
                    appearance: 'none',
                    border: active
                      ? '1px solid #18181B'
                      : '1px solid var(--gray-a5, rgba(15,23,42,0.1))',
                    background: active ? '#18181B' : '#FFFFFF',
                    color: active ? '#FAFAFA' : '#3F3F46',
                    borderRadius: 999,
                    height: 24,
                    padding: '0 9px',
                    fontSize: 11.5,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    cursor: 'pointer',
                    transition: 'all 120ms ease',
                  }}
                >
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 999,
                      backgroundColor: getThemeColor(t),
                      border: active ? '1px solid rgba(255,255,255,0.65)' : 'none',
                      flexShrink: 0,
                    }}
                  />
                  <span>{stripEmojis(t.name)}</span>
                </button>
              );
            })}
          </Flex>
        </Flex>
      </Card>

      {/* Clean 2-Column Split: Left Markdown & Craft Tabs | Right Sticky 375px WeChat Preview */}
      <div className="studio-split-preview">
        <Flex direction="column" gap="3" style={{ minWidth: 0 }}>
          {/* Markdown Split Editor Surface */}
          <Card size="2">
            <Flex direction="column" gap="3">
              <div className="studio-grid-2">
                <Flex direction="column" gap="1">
                  <Text size="1" color="gray" weight="medium">
                    文章主标题
                  </Text>
                  <TextField.Root
                    placeholder="输入公众号文章标题..."
                    value={title}
                    onChange={(e) => {
                      setTitle(e.target.value);
                      setDirty(true);
                    }}
                  />
                </Flex>
                <Flex direction="column" gap="1">
                  <Text size="1" color="gray" weight="medium">
                    导语 / 副标题
                  </Text>
                  <TextField.Root
                    placeholder="选填副标题或摘要导语..."
                    value={subtitle}
                    onChange={(e) => {
                      setSubtitle(e.target.value);
                      setDirty(true);
                    }}
                  />
                </Flex>
              </div>

              {/* Formatting & Meta Strip */}
              <Flex justify="between" align="center" wrap="wrap" gap="2">
                <Flex gap="1" wrap="wrap" align="center">
                  <Button
                    size="1"
                    variant="soft"
                    color="gray"
                    type="button"
                    onClick={() => void insertSnippetIntoMarkdown('## 核心判断与章节小节')}
                  >
                    H2 章节
                  </Button>
                  <Button
                    size="1"
                    variant="soft"
                    color="gray"
                    type="button"
                    onClick={() =>
                      void insertSnippetIntoMarkdown('> 关键洞察：写下支撑全文的一手结论或反常识判断。')
                    }
                  >
                    金句引用
                  </Button>
                  <Button
                    size="1"
                    variant="soft"
                    color="gray"
                    type="button"
                    onClick={() =>
                      void insertSnippetIntoMarkdown(
                        '| 对比维度 | 传统方案 | 协同工作流 |\n| :--- | :--- | :--- |\n| 单篇耗时 | 180 分钟 | 22 分钟 |\n| 信源核验 | 2 条 | 10 条 |',
                      )
                    }
                  >
                    对比表格
                  </Button>
                  <Button
                    size="1"
                    variant="soft"
                    color="gray"
                    type="button"
                    disabled={!activeArticle?.id || busyAction === 'cover'}
                    onClick={() => void handleGenerateCover()}
                  >
                    <ImageIcon size={12} />
                    {busyAction === 'cover' ? '生成封面中...' : '生成 2.35:1 封面'}
                  </Button>
                </Flex>

                <Flex align="center" gap="2">
                  <Badge variant="surface" color="gray" className="studio-mono">
                    {stripEmojis(activeThemeObj?.engine || 'doocs/md-inline')}
                  </Badge>
                  <Badge variant="soft" color="gray" className="studio-mono">
                    {wordCount} 字
                  </Badge>
                  {activeArticle?.id ? (
                    <Button
                      size="1"
                      variant="ghost"
                      color="gray"
                      type="button"
                      disabled={busyAction === 'delete'}
                      onClick={() => void handleDeleteArticle()}
                      title="删除当前文章"
                    >
                      <Trash2 size={13} />
                    </Button>
                  ) : null}
                </Flex>
              </Flex>

              <TextArea
                ref={textareaRef}
                rows={16}
                className="studio-mono"
                style={{ fontSize: 13, lineHeight: 1.68 }}
                placeholder="在此编辑 Markdown 正文，保存后右侧 375px 视口实时编译为纯内联 CSS..."
                value={markdown}
                onChange={(e) => {
                  setMarkdown(e.target.value);
                  setDirty(true);
                }}
              />
            </Flex>
          </Card>

          {/* 4-Capability Editorial Craft Tabs */}
          <Card size="2">
            <Tabs.Root value={craftTab} onValueChange={setCraftTab}>
              <Tabs.List size="2">
                <Tabs.Trigger value="charts">
                  数据图表生成 ({charts.length})
                </Tabs.Trigger>
                <Tabs.Trigger value="cards">
                  小红书 3:4 卡片组 ({socialCards.length})
                </Tabs.Trigger>
                <Tabs.Trigger value="rewrite">
                  多平台改写 ({Object.keys(rewritesMap).length})
                </Tabs.Trigger>
                <Tabs.Trigger value="hkr">
                  HKR 三维质检{hkrScore.hasScore ? ` (${hkrScore.tier})` : ''}
                </Tabs.Trigger>
              </Tabs.List>

              {/* Tab 1: Data Charts & 1-Click Markdown Insert */}
              <Tabs.Content value="charts" style={{ paddingTop: 14 }}>
                <Flex direction="column" gap="3">
                  <div className="studio-grid-2">
                    <TextField.Root
                      placeholder="可选图表标题（默认读取当前稿件标题）..."
                      value={customChartTitle}
                      onChange={(e) => setCustomChartTitle(e.target.value)}
                    />
                    <TextField.Root
                      placeholder="金句海报文本（留空自动提取正文最佳引用块）..."
                      value={customQuote}
                      onChange={(e) => setCustomQuote(e.target.value)}
                    />
                  </div>

                  <Flex gap="2" wrap="wrap">
                    <Button
                      size="1"
                      type="button"
                      style={{ backgroundColor: '#18181B', color: '#FAFAFA' }}
                      disabled={!activeArticle?.id || busyAction !== null}
                      onClick={() => void handleBuildChart('auto')}
                    >
                      <Layers size={13} />
                      {busyAction === 'chart-auto' ? '生成套图中...' : '一键配套 4 类图表'}
                    </Button>
                    <Button
                      size="1"
                      variant="surface"
                      color="gray"
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleBuildChart('comparison')}
                    >
                      <BarChart3 size={13} />
                      横纵对比图
                    </Button>
                    <Button
                      size="1"
                      variant="surface"
                      color="gray"
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleBuildChart('radar')}
                    >
                      <Radar size={13} />
                      六维雷达卡
                    </Button>
                    <Button
                      size="1"
                      variant="surface"
                      color="gray"
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleBuildChart('flowchart')}
                    >
                      <GitBranch size={13} />
                      流程 SOP 图
                    </Button>
                    <Button
                      size="1"
                      variant="surface"
                      color="gray"
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleBuildChart('quote')}
                    >
                      <Quote size={13} />
                      金句海报
                    </Button>
                  </Flex>

                  {charts.length === 0 ? (
                    <Text size="2" color="gray">
                      点击上方按钮生成数据对比图、雷达图、SOP 流程图或金句海报，支持一键插入正文。
                    </Text>
                  ) : (
                    <div className="studio-grid-2">
                      {charts.slice(0, 8).map((ch, idx) => {
                        const imgUrl = ch.url || ch.image_url || ch.svg_url || '';
                        const cleanChartTitle = stripEmojis(ch.title || ch.chart_type || '数据配图');
                        const mdEmbed = ch.markdown_embed || `![${cleanChartTitle}](${imgUrl})`;
                        return (
                          <Card key={`${ch.filename || ch.id || idx}`} size="1">
                            <Flex direction="column" gap="2">
                              <Flex justify="between" align="center" gap="2">
                                <Badge variant="soft" color="gray" className="studio-mono">
                                  {stripEmojis(ch.chart_type || 'chart')}
                                </Badge>
                                {ch.aspect_ratio ? (
                                  <Text size="1" color="gray" className="studio-mono">
                                    {ch.aspect_ratio}
                                  </Text>
                                ) : null}
                              </Flex>
                              {imgUrl ? (
                                <img
                                  src={safeUrl(imgUrl)}
                                  alt={cleanChartTitle}
                                  loading="lazy"
                                  style={{
                                    width: '100%',
                                    maxHeight: 160,
                                    objectFit: 'contain',
                                    background: '#F9F9FB',
                                    borderRadius: 6,
                                    border: '1px solid var(--gray-a4)',
                                  }}
                                />
                              ) : null}
                              <Text size="1" weight="medium" style={{ lineHeight: 1.4 }}>
                                {cleanChartTitle}
                              </Text>
                              <Flex gap="2" wrap="wrap">
                                <Button
                                  size="1"
                                  variant="surface"
                                  color="gray"
                                  type="button"
                                  disabled={!imgUrl}
                                  onClick={() =>
                                    void insertSnippetIntoMarkdown(mdEmbed, true).then(() =>
                                      toast.success('已将图表插入 Markdown 正文并同步预览'),
                                    )
                                  }
                                >
                                  <Plus size={12} />
                                  插入正文
                                </Button>
                                <Button
                                  size="1"
                                  variant="ghost"
                                  color="gray"
                                  type="button"
                                  onClick={() =>
                                    void copyPlainText(mdEmbed).then(() =>
                                      toast.success('已复制 Markdown 图片语法'),
                                    )
                                  }
                                >
                                  <Copy size={12} />
                                  复制语法
                                </Button>
                              </Flex>
                            </Flex>
                          </Card>
                        );
                      })}
                    </div>
                  )}
                </Flex>
              </Tabs.Content>

              {/* Tab 2: Xiaohongshu 3:4 Social Cards Slicer */}
              <Tabs.Content value="cards" style={{ paddingTop: 14 }}>
                <Flex direction="column" gap="3">
                  <Flex gap="2" align="center" wrap="wrap">
                    <Select.Root value={maxCards} onValueChange={setMaxCards}>
                      <Select.Trigger style={{ width: 120 }} />
                      <Select.Content>
                        <Select.Item value="4">4 张卡片</Select.Item>
                        <Select.Item value="6">6 张卡片</Select.Item>
                        <Select.Item value="8">8 张卡片</Select.Item>
                        <Select.Item value="9">9 张九宫格</Select.Item>
                      </Select.Content>
                    </Select.Root>
                    <TextField.Root
                      style={{ flex: 1, minWidth: 180 }}
                      placeholder="卡片页脚署名..."
                      value={cardBrand}
                      onChange={(e) => setCardBrand(e.target.value)}
                    />
                    <Button
                      size="1"
                      type="button"
                      style={{ backgroundColor: '#18181B', color: '#FAFAFA' }}
                      disabled={!activeArticle?.id || busyAction === 'cards'}
                      onClick={() => void handleSliceCards()}
                    >
                      <Layers size={13} />
                      {busyAction === 'cards' ? '切片渲染中...' : '生成 3:4 知识卡片组'}
                    </Button>
                  </Flex>

                  {socialCards.length === 0 ? (
                    <Text size="2" color="gray">
                      将当前长文核心章节与金句自动排版为 1080×1440 (3:4) 小红书视觉卡片组。
                    </Text>
                  ) : (
                    <div className="studio-grid-3">
                      {socialCards.map((card, idx) => (
                        <Card key={`${card.url}-${idx}`} size="1">
                          <Flex direction="column" gap="2">
                            <img
                              src={safeUrl(card.url)}
                              alt={`卡片 ${card.index || idx + 1}`}
                              loading="lazy"
                              style={{
                                width: '100%',
                                aspectRatio: '3 / 4',
                                objectFit: 'cover',
                                borderRadius: 6,
                                border: '1px solid var(--gray-a4)',
                                background: '#F9F9FB',
                              }}
                            />
                            <Flex justify="between" align="center">
                              <Text size="1" color="gray" className="studio-mono">
                                CARD {String(card.index || idx + 1).padStart(2, '0')}
                              </Text>
                              <Button asChild size="1" variant="ghost" color="gray">
                                <a
                                  href={safeUrl(card.url)}
                                  download={`xhs_card_${idx + 1}.png`}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  <Download size={12} />
                                  下载
                                </a>
                              </Button>
                            </Flex>
                          </Flex>
                        </Card>
                      ))}
                    </div>
                  )}
                </Flex>
              </Tabs.Content>

              {/* Tab 3: Multi-Platform Native Rewrite (Zhihu / Toutiao / Baijiahao / XHS / Weibo) */}
              <Tabs.Content value="rewrite" style={{ paddingTop: 14 }}>
                <Flex direction="column" gap="3">
                  <Flex justify="between" align="center" wrap="wrap" gap="2">
                    <Flex gap="1" wrap="wrap">
                      {[
                        { key: 'zhihu', label: '知乎' },
                        { key: 'toutiao', label: '今日头条' },
                        { key: 'baijiahao', label: '百家号' },
                        { key: 'xiaohongshu', label: '小红书' },
                        { key: 'weibo', label: '微博' },
                      ].map((p) => (
                        <Button
                          key={p.key}
                          size="1"
                          variant={rewritePlatform === p.key ? 'solid' : 'surface'}
                          color="gray"
                          highContrast={rewritePlatform === p.key}
                          type="button"
                          onClick={() => setRewritePlatform(p.key)}
                        >
                          {p.label}
                        </Button>
                      ))}
                    </Flex>

                    <Button
                      size="1"
                      type="button"
                      style={{ backgroundColor: '#18181B', color: '#FAFAFA' }}
                      disabled={!activeArticle?.id || busyAction === 'rewrite'}
                      onClick={() => void handleMultiRewrite()}
                    >
                      <RefreshCw size={13} />
                      {busyAction === 'rewrite' ? '多端改写中...' : '生成多平台改写'}
                    </Button>
                  </Flex>

                  {rewritesMap[rewritePlatform] ? (
                    <Card size="1">
                      <Flex direction="column" gap="2">
                        <Flex justify="between" align="center" gap="2" wrap="wrap">
                          <Flex align="center" gap="2">
                            <Badge variant="soft" color="gray">
                              {rewritesMap[rewritePlatform].label}
                            </Badge>
                            <Text size="2" weight="bold">
                              {rewritesMap[rewritePlatform].title}
                            </Text>
                          </Flex>
                          <Button
                            size="1"
                            variant="surface"
                            color="gray"
                            type="button"
                            onClick={() =>
                              void copyPlainText(
                                `${rewritesMap[rewritePlatform].title}\n\n${rewritesMap[rewritePlatform].content}`,
                              ).then(() => toast.success('已复制该平台改写草稿'))
                            }
                          >
                            <Copy size={12} />
                            复制全文
                          </Button>
                        </Flex>
                        <TextArea
                          rows={9}
                          readOnly
                          value={rewritesMap[rewritePlatform].content}
                          style={{ fontSize: 12.5, lineHeight: 1.65 }}
                        />
                        {rewritesMap[rewritePlatform].tags.length > 0 ? (
                          <Flex gap="1" wrap="wrap">
                            {rewritesMap[rewritePlatform].tags.map((tag) => (
                              <Badge key={tag} variant="surface" color="gray">
                                #{tag}
                              </Badge>
                            ))}
                          </Flex>
                        ) : null}
                      </Flex>
                    </Card>
                  ) : (
                    <Text size="2" color="gray">
                      点击「生成多平台改写」将当前公众号深度长文同步适配为知乎问答、今日头条、百家号专栏与小红书图文。
                    </Text>
                  )}
                </Flex>
              </Tabs.Content>

              {/* Tab 4: HKR 3-Dimensional Quality Rubric */}
              <Tabs.Content value="hkr" style={{ paddingTop: 14 }}>
                <Flex direction="column" gap="3">
                  <Flex justify="between" align="center">
                    <Text size="2" color="gray">
                      从阅读节奏 (Happy)、信息实证密度 (Knowledge)、情绪共鸣张力 (Resonance) 三维量化审校稿件。
                    </Text>
                    <Button
                      size="1"
                      type="button"
                      style={{ backgroundColor: '#18181B', color: '#FAFAFA' }}
                      disabled={!activeArticle?.id || busyAction === 'hkr'}
                      onClick={() => void handleEvaluateHkr()}
                    >
                      <ShieldCheck size={13} />
                      {busyAction === 'hkr' ? '质检中...' : '执行 HKR 质检'}
                    </Button>
                  </Flex>

                  {hkrScore.hasScore ? (
                    <Flex direction="column" gap="3">
                      <div className="studio-grid-4">
                        <Card size="1">
                          <Flex direction="column" gap="1">
                            <Text size="1" color="gray">
                              综合评级
                            </Text>
                            <Flex align="baseline" gap="2">
                              <Heading size="5" className="studio-mono">
                                {hkrScore.total}
                              </Heading>
                              <Badge variant="solid" color="gray" highContrast>
                                {hkrScore.tier} 级
                              </Badge>
                            </Flex>
                          </Flex>
                        </Card>
                        <Card size="1">
                          <Flex direction="column" gap="1">
                            <Flex justify="between">
                              <Text size="1" color="gray">
                                Happy 阅读节奏
                              </Text>
                              <Text size="1" weight="bold" className="studio-mono">
                                {hkrScore.happy}
                              </Text>
                            </Flex>
                            <Progress value={hkrScore.happy} color="gray" />
                          </Flex>
                        </Card>
                        <Card size="1">
                          <Flex direction="column" gap="1">
                            <Flex justify="between">
                              <Text size="1" color="gray">
                                Knowledge 信息密度
                              </Text>
                              <Text size="1" weight="bold" className="studio-mono">
                                {hkrScore.knowledge}
                              </Text>
                            </Flex>
                            <Progress value={hkrScore.knowledge} color="gray" />
                          </Flex>
                        </Card>
                        <Card size="1">
                          <Flex direction="column" gap="1">
                            <Flex justify="between">
                              <Text size="1" color="gray">
                                Resonance 情绪共鸣
                              </Text>
                              <Text size="1" weight="bold" className="studio-mono">
                                {hkrScore.resonance}
                              </Text>
                            </Flex>
                            <Progress value={hkrScore.resonance} color="gray" />
                          </Flex>
                        </Card>
                      </div>

                      {hkrScore.clicheHits.length > 0 ? (
                        <Card size="1">
                          <Flex align="center" gap="2" wrap="wrap">
                            <Text size="1" weight="medium" color="gray">
                              命中模板套话 ({hkrScore.clicheHits.length}):
                            </Text>
                            {hkrScore.clicheHits.map((w) => (
                              <Badge key={w} variant="surface" color="red">
                                {w}
                              </Badge>
                            ))}
                          </Flex>
                        </Card>
                      ) : null}

                      {hkrScore.suggestions.length > 0 ? (
                        <Card size="1">
                          <Flex direction="column" gap="1">
                            <Text size="1" weight="bold" color="gray">
                              修订建议
                            </Text>
                            {hkrScore.suggestions.map((sug, i) => (
                              <Flex key={i} align="start" gap="2">
                                <CheckCircle2 size={13} style={{ marginTop: 3, flexShrink: 0 }} />
                                <Text size="2">{sug}</Text>
                              </Flex>
                            ))}
                          </Flex>
                        </Card>
                      ) : null}
                    </Flex>
                  ) : null}
                </Flex>
              </Tabs.Content>
            </Tabs.Root>
          </Card>
        </Flex>

        {/* Sticky 375px WeChat Mobile Preview Column */}
        <div style={{ position: 'sticky', top: 64 }}>
          <div className="wechat-device-frame">
            <div className="wechat-device-statusbar">
              <Flex align="center" gap="2" style={{ minWidth: 0 }}>
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 999,
                    backgroundColor: getThemeColor(activeThemeObj),
                    flexShrink: 0,
                  }}
                />
                <span
                  style={{
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {stripEmojis(activeThemeObj?.name || '公众号实时预览')}
                </span>
              </Flex>
              <span className="studio-mono">
                375px · {activeArticle?.updated_at ? fmtDate(activeArticle.updated_at) : 'LIVE'}
              </span>
            </div>

            {activeArticle?.cover_url ? (
              <div style={{ borderBottom: '1px solid var(--gray-a4)' }}>
                <img
                  src={safeUrl(activeArticle.cover_url)}
                  alt="公众号 2.35:1 头条封面"
                  style={{
                    width: '100%',
                    aspectRatio: '2.35 / 1',
                    objectFit: 'cover',
                    display: 'block',
                  }}
                />
              </div>
            ) : null}

            <div
              className="wechat-device-preview"
              style={{
                backgroundColor: activeThemeObj?.dark_mode ? '#14181F' : '#FFFFFF',
              }}
              dangerouslySetInnerHTML={{
                __html:
                  previewHtml ||
                  '<p style="color:#889096;font-size:13px;margin:0;">选择左上角历史稿件或点击「生成新稿」，此处实时展示 375px 微信公众号纯内联 CSS 排版效果。</p>',
              }}
            />

            {/* Device Frame Footer Handoff Bar */}
            <Flex
              justify="between"
              align="center"
              gap="2"
              style={{
                padding: '8px 12px',
                background: '#F9F9FB',
                borderTop: '1px solid var(--gray-a4)',
              }}
            >
              <Button
                size="1"
                variant="ghost"
                color="gray"
                type="button"
                disabled={!activeArticle?.id}
                onClick={() =>
                  navigateTo('video', {
                    mode: 'podcast',
                    article_id: activeArticle?.id,
                    topic: title || activeArticle?.title,
                  })
                }
              >
                <Mic size={12} />
                转双人播客
              </Button>
              <Button
                size="1"
                variant="surface"
                color="gray"
                type="button"
                disabled={!activeArticle?.id}
                onClick={() =>
                  navigateTo('publisher', {
                    article_id: activeArticle?.id,
                    topic: title || activeArticle?.title,
                  })
                }
              >
                <Send size={12} />
                五端合规分发
                <ArrowUpRight size={12} />
              </Button>
            </Flex>
          </div>
        </div>
      </div>

      {/* Generate New Article Dialog */}
      <Dialog.Root open={genOpen} onOpenChange={setGenOpen}>
        <Dialog.Content maxWidth="480px">
          <Dialog.Title>生成公众号深度稿件</Dialog.Title>
          <Dialog.Description size="2" color="gray" mb="3">
            基于多角色协同编审流水线生成结构化长文，自动编译为所选主题的 375px 内联 HTML。
          </Dialog.Description>
          <Flex direction="column" gap="3">
            <Flex direction="column" gap="1">
              <Text size="1" weight="medium" color="gray">
                核心选题
              </Text>
              <TextField.Root
                placeholder="例如：开源大模型推理成本下探 80% 后的企业落地路线图"
                value={genTopic}
                onChange={(e) => setGenTopic(e.target.value)}
              />
            </Flex>

            <Flex direction="column" gap="1">
              <Text size="1" weight="medium" color="gray">
                关联研究证据档案（可选）
              </Text>
              <Select.Root value={genDossierId} onValueChange={setGenDossierId}>
                <Select.Trigger />
                <Select.Content>
                  <Select.Item value="none">不绑定档案（自动检索信号）</Select.Item>
                  {dossiers.map((d) => (
                    <Select.Item key={String(d.id)} value={String(d.id)}>
                      #{d.id} · {stripEmojis(d.topic).slice(0, 28)}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select.Root>
            </Flex>

            <Flex direction="column" gap="1">
              <Text size="1" weight="medium" color="gray">
                补充切角与约束（可选）
              </Text>
              <TextArea
                rows={3}
                placeholder="补充一手实测数据、读者痛点或论证倾向..."
                value={genNotes}
                onChange={(e) => setGenNotes(e.target.value)}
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
                style={{ backgroundColor: '#18181B', color: '#FAFAFA' }}
                disabled={busyAction === 'generate'}
                onClick={() => void handleGenerateNew()}
              >
                {busyAction === 'generate' ? '撰稿排版中...' : '开始生成'}
              </Button>
            </Flex>
          </Flex>
        </Dialog.Content>
      </Dialog.Root>
    </section>
  );
}

export default EditorialPage;
