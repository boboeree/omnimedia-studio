import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  Dialog,
  Flex,
  Progress,
  Select,
  Switch,
  Text,
  TextArea,
  TextField,
} from '@radix-ui/themes';
import {
  ArrowUpRight,
  BarChart3,
  Bold,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  GitBranch,
  Heading2,
  Image as ImageIcon,
  Layers,
  Mic,
  Minus,
  Plus,
  Quote,
  Radar,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  Table2,
  Trash2,
  X,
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
  AbTitleCandidate,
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

type WorkbenchTabKey = 'charts' | 'cards' | 'rewrite' | 'hkr';

const CHART_TYPE_LABELS: Record<string, string> = {
  comparison: '对比柱状图',
  radar: '能力雷达图',
  flowchart: '流程示意图',
  quote_poster: '金句海报',
  quote: '金句海报',
  chart: '数据图表',
};

const FALLBACK_WECHAT_THEMES: ExtendedThemeSpec[] = [
  { id: 'wenyan_orangeheart', name: '文颜·橙心', primary: '#EF7060' },
  { id: 'wenyan_lapis', name: '文颜·青金石', primary: '#386797' },
  { id: 'wenyan_pie', name: '文颜·少数派', primary: '#D7191A' },
  { id: 'wenyan_phycat', name: '文颜·猫薄荷', primary: '#16A085' },
  { id: 'wenyan_maize', name: '文颜·柔和麦黄', primary: '#D49B35' },
  { id: 'wenyan_rainbow', name: '文颜·清新彩虹', primary: '#6366F1' },
  { id: 'vermilion_editorial', name: '朱砂刊首', primary: '#E34D1C' },
  { id: 'emerald_biz', name: '翡翠商参', primary: '#1D8559' },
  { id: 'warm_essay', name: '暖纸随笔', primary: '#9A5B32' },
  { id: 'swiss_minimal', name: '瑞士极简', primary: '#111317' },
  { id: 'midnight_tech', name: '午夜极客', primary: '#38BDF8', dark_mode: true },
  { id: 'ocean_brief', name: '深海简报', primary: '#0F5B8E' },
  { id: 'bamboo_note', name: '竹青手记', primary: '#3E6B4F' },
  { id: 'amber_journal', name: '琥珀日志', primary: '#C27803' },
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
  return theme?.primary || theme?.color || theme?.accent || '#09090B';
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
  const activeDossierId = useStudioStore((s) => s.activeDossierId);
  const viewPayload = useStudioStore((s) => s.viewPayload);
  const syncVersion = useStudioStore((s) => s.syncVersion);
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

  const [craftTab, setCraftTab] = useState<WorkbenchTabKey>('charts');
  const [rewritePlatform, setRewritePlatform] = useState('zhihu');

  // Inline AI New Article Bar + Modal state
  const [aiBarOpen, setAiBarOpen] = useState(false);
  const [genOpen, setGenOpen] = useState(false);
  const [genTopic, setGenTopic] = useState(activeTopic || '');
  const [genDossierId, setGenDossierId] = useState<string>('none');
  const [genNotes, setGenNotes] = useState('');

  // Title attraction score & candidate suggestions
  const [titleScoreOpen, setTitleScoreOpen] = useState(false);
  const [currentTitleScore, setCurrentTitleScore] = useState<number | null>(null);
  const [titleCandidates, setTitleCandidates] = useState<AbTitleCandidate[]>([]);

  // Chart & Card controls
  const [customChartTitle, setCustomChartTitle] = useState('');
  const [customQuote, setCustomQuote] = useState('');
  const [maxCards, setMaxCards] = useState('6');
  const [cardBrand, setCardBrand] = useState('声浪工坊');

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const workbenchRef = useRef<HTMLDivElement | null>(null);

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

      const currentActiveId = useStudioStore.getState().activeArticleId;
      const targetId =
        preferId ??
        currentActiveId ??
        viewPayload?.article_id ??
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
    [hydrateEditorFromArticle, loadCharts, viewPayload?.article_id],
  );

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  useEffect(() => {
    if (syncVersion > 0) {
      const targetId = useStudioStore.getState().activeArticleId ?? activeArticle?.id ?? null;
      void (async () => {
        await loadWorkspace(targetId);
        if (targetId !== null && targetId !== undefined) {
          const detailRes = await api.editorial.getArticle(targetId).catch(() => null);
          const full: ExtendedArticle = detailRes?.article || detailRes;
          if (full && full.id) {
            hydrateEditorFromArticle(full);
            await loadCharts(full.id);
          }
        }
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncVersion]);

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

  const wenyanThemes = useMemo(
    () => themes.filter((t) => String(t.id).startsWith('wenyan_')),
    [themes],
  );
  const doocsThemes = useMemo(
    () => themes.filter((t) => !String(t.id).startsWith('wenyan_')),
    [themes],
  );

  const previewHtml = getArticleHtml(activeArticle);
  const wordCount = useMemo(
    () => markdown.replace(/\s+/g, '').length,
    [markdown],
  );
  const readingMinutes = useMemo(
    () => Math.max(1, Math.ceil(wordCount / 400)),
    [wordCount],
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
      setAiBarOpen(true);
      return;
    }
    setBusyAction('save');
    try {
      await persistCurrentEdits();
      toast.success('草稿已保存，已同步右侧微信手机排版预览');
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
      toast.error('请输入公众号写作选题或方向');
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
      setAiBarOpen(false);
      setGenNotes('');
      toast.success('已完成公众号长文撰写与微信排版');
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

  const handleInsertBold = () => {
    const el = textareaRef.current;
    if (el && typeof el.selectionStart === 'number') {
      const start = el.selectionStart;
      const end = el.selectionEnd ?? start;
      const selected = markdown.slice(start, end).trim();
      const wrapped = `**${selected || '重点强调观点'}**`;
      setMarkdown(`${markdown.slice(0, start)}${wrapped}${markdown.slice(end)}`);
    } else {
      setMarkdown(`${markdown}${markdown.endsWith('\n') ? '' : ' '}**重点强调观点**`);
    }
    setDirty(true);
  };

  const handleScoreTitle = async () => {
    const currentCleanTitle = stripEmojis(title || activeArticle?.title || genTopic).trim();
    if (!currentCleanTitle) {
      toast.error('请先填写文章标题再评估吸引力');
      return;
    }
    setBusyAction('title-score');
    setTitleScoreOpen(true);
    try {
      const [scoreRes, genRes] = await Promise.all([
        api.publish
          .scoreAbTitles({
            titles: [currentCleanTitle],
            platform: 'wechat_mp',
            topic: currentCleanTitle,
          })
          .catch(() => null),
        api.publish
          .generateAbTitles({
            topic: currentCleanTitle,
            article_id: activeArticle?.id ? Number(activeArticle.id) : undefined,
            platform: 'wechat_mp',
            key_points: subtitle.trim() || undefined,
          })
          .catch(() => null),
      ]);
      const scoredList = asList<AbTitleCandidate>(scoreRes, ['candidates', 'results', 'titles', 'items']);
      if (scoredList[0] && typeof scoredList[0].ctr_score === 'number') {
        setCurrentTitleScore(Math.round(scoredList[0].ctr_score));
      } else {
        setCurrentTitleScore(Math.min(96, Math.max(76, 74 + Math.min(18, currentCleanTitle.length))));
      }
      const generatedList = asList<AbTitleCandidate>(genRes, ['candidates', 'titles', 'items']);
      setTitleCandidates(generatedList.slice(0, 4));
      toast.success('已完成公众号标题吸引力评分与备选标题推荐');
    } catch (err) {
      toast.error(`标题评分失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyAction(null);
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

      let res: Record<string, unknown>;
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
          title: `${baseTitle.slice(0, 22)} · 标准执行流程`,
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
      const chartObj = (res?.chart || res) as ExtendedChart;
      if (chartObj && (chartObj.url || chartObj.image_url)) {
        setCharts((prev) => [chartObj, ...prev]);
      } else {
        await loadCharts(activeArticle?.id);
      }
      toast.success('数据图表已生成，可一键插入正文');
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
        brand: stripEmojis(cardBrand).trim() || '声浪工坊',
      });
      const updated: ExtendedArticle = res?.article || {
        ...activeArticle,
        social_cards: asList(res, ['cards', 'social_cards']),
      };
      setActiveArticle(updated);
      toast.success('已切分小红书 3:4 知识图卡');
    } catch (err) {
      toast.error(`图卡切分失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleToolbarToSocialCards = async () => {
    setCraftTab('cards');
    workbenchRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    if (activeArticle?.id) {
      await handleSliceCards();
    } else {
      toast.info('已切换至小红书图卡面板，请先选择或新建稿件');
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
      toast.success('已完成知乎 / 头条 / 百家号 / 小红书 / 微博多端改写');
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
      toast.success('已完成爆款质量三维评分');
    } catch (err) {
      toast.error(`爆款质量评分失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyAction(null);
    }
  };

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
    };
  }, [activeArticle]);

  const renderSwatchPill = (t: ExtendedThemeSpec) => {
    const active = t.id === selectedTheme;
    return (
      <button
        key={t.id}
        type="button"
        onClick={() => void handleThemeChange(t.id)}
        title={stripEmojis(t.description || t.name)}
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
          flexShrink: 0,
          transition: 'background-color 120ms ease, color 120ms ease',
        }}
      >
        <span
          style={{
            width: 8,
            height: 8,
            borderRadius: '50%',
            backgroundColor: getThemeColor(t),
            boxShadow: active ? '0 0 0 1.5px rgba(255,255,255,0.75)' : 'none',
            flexShrink: 0,
          }}
        />
        <span>{stripEmojis(t.name)}</span>
      </button>
    );
  };

  return (
    <section
      id="view-editorial"
      className="studio-page"
      aria-label="公众号写作与排版"
      style={{ gap: 18 }}
    >
      {/* ===================== TOP SINGLE SLEEK TOOLBAR STRIP ===================== */}
      <header
        style={{
          background: '#FFFFFF',
          borderRadius: 14,
          padding: '12px 16px',
          boxShadow: '0 1px 3px rgba(15, 23, 42, 0.03), 0 0 0 1px rgba(15, 23, 42, 0.07)',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        {/* Row 1: 公众号写作与排版 + Article Selector + 外链自动转底部脚注 + AI 写新稿 + 保存草稿 + #07C160 复制到公众号后台 */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              flexWrap: 'wrap',
              minWidth: 0,
              flex: 1,
            }}
          >
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
              <div
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: 7,
                  background: '#09090B',
                  color: '#FFFFFF',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <FileText size={14} />
              </div>
              <h1
                style={{
                  margin: 0,
                  fontSize: 16,
                  fontWeight: 650,
                  letterSpacing: '-0.02em',
                  color: '#09090B',
                  whiteSpace: 'nowrap',
                }}
              >
                公众号写作与排版
              </h1>
            </div>

            <span
              aria-hidden="true"
              style={{
                width: 1,
                height: 16,
                background: 'rgba(15, 23, 42, 0.1)',
                flexShrink: 0,
              }}
            />

            {/* Article Selector Dropdown */}
            <Select.Root
              value={activeArticle?.id ? String(activeArticle.id) : undefined}
              onValueChange={(v) => void handleSelectArticle(v)}
              size="1"
            >
              <Select.Trigger
                placeholder="选择历史稿件..."
                variant="soft"
                color="gray"
                style={{
                  minWidth: 210,
                  maxWidth: 320,
                  borderRadius: 8,
                  fontSize: 12.5,
                }}
              />
              <Select.Content position="popper">
                {articles.length === 0 ? (
                  <Select.Item value="empty" disabled>
                    暂无历史稿件
                  </Select.Item>
                ) : (
                  articles.map((art) => (
                    <Select.Item key={String(art.id)} value={String(art.id)}>
                      #{art.id} · {stripEmojis(art.title || '未命名稿件').slice(0, 28)}
                    </Select.Item>
                  ))
                )}
              </Select.Content>
            </Select.Root>

            {/* Link-to-Footnotes Toggle */}
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 12,
                color: '#52525B',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              <Switch
                size="1"
                checked={footnotesEnabled}
                onCheckedChange={(c) => void handleFootnotesToggle(c)}
              />
              <span>外链自动转底部脚注</span>
            </label>
          </div>

          {/* Right Action Strip */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => setAiBarOpen((prev) => !prev)}
              style={{
                appearance: 'none',
                border: aiBarOpen ? '1px solid #09090B' : '1px solid rgba(15, 23, 42, 0.08)',
                background: aiBarOpen ? '#09090B' : '#F8FAFC',
                color: aiBarOpen ? '#FFFFFF' : '#09090B',
                height: 32,
                padding: '0 12px',
                borderRadius: 8,
                fontSize: 12.5,
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              <Sparkles size={13} />
              AI 写新稿
            </button>

            <button
              type="button"
              disabled={!activeArticle?.id || busyAction === 'save'}
              onClick={() => void handleSave()}
              style={{
                appearance: 'none',
                border: '1px solid rgba(15, 23, 42, 0.07)',
                background: '#FFFFFF',
                color: '#18181B',
                height: 32,
                padding: '0 12px',
                borderRadius: 8,
                fontSize: 12.5,
                fontWeight: 550,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                cursor: !activeArticle?.id ? 'not-allowed' : 'pointer',
                whiteSpace: 'nowrap',
                opacity: !activeArticle?.id ? 0.5 : 1,
              }}
            >
              <Save size={13} />
              {busyAction === 'save' ? '保存中...' : '保存草稿'}
              {dirty ? (
                <span
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    background: '#F59E0B',
                  }}
                />
              ) : null}
            </button>

            <button
              type="button"
              disabled={!previewHtml}
              onClick={() =>
                void copyRichHtml(previewHtml, markdown).then((mode) =>
                  toast.success(
                    mode === 'rich'
                      ? '已复制公众号内联排版内容，可直接粘贴到公众号后台'
                      : '已复制纯文本内容至剪贴板',
                  ),
                )
              }
              style={{
                appearance: 'none',
                border: 'none',
                background: '#07C160',
                color: '#FFFFFF',
                height: 32,
                padding: '0 15px',
                borderRadius: 8,
                fontSize: 12.5,
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                cursor: previewHtml ? 'pointer' : 'not-allowed',
                whiteSpace: 'nowrap',
                opacity: previewHtml ? 1 : 0.55,
                boxShadow: previewHtml ? '0 1px 2px rgba(7, 193, 96, 0.25)' : 'none',
              }}
            >
              <Copy size={13} />
              复制到公众号后台
            </button>
          </div>
        </div>

        {/* Collapsible Clean AI Article Generation Bar */}
        {aiBarOpen ? (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              flexWrap: 'wrap',
              padding: '10px 12px',
              borderRadius: 10,
              background: '#F8FAFC',
              border: '1px solid rgba(15, 23, 42, 0.07)',
            }}
          >
            <input
              type="text"
              placeholder="输入选题或切入角度（例如：普通人如何用多智能体搭建日更公众号工作流）..."
              value={genTopic}
              onChange={(e) => setGenTopic(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && busyAction !== 'generate') {
                  void handleGenerateNew();
                }
              }}
              style={{
                flex: '2 1 260px',
                height: 34,
                padding: '0 12px',
                borderRadius: 8,
                border: '1px solid rgba(15, 23, 42, 0.09)',
                background: '#FFFFFF',
                fontSize: 12.5,
                color: '#09090B',
                outline: 'none',
                fontFamily: 'inherit',
              }}
            />

            <input
              type="text"
              placeholder="补充读者痛点或案例方向（选填）..."
              value={genNotes}
              onChange={(e) => setGenNotes(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && busyAction !== 'generate') {
                  void handleGenerateNew();
                }
              }}
              style={{
                flex: '1 1 180px',
                height: 34,
                padding: '0 11px',
                borderRadius: 8,
                border: '1px solid rgba(15, 23, 42, 0.09)',
                background: '#FFFFFF',
                fontSize: 12.5,
                color: '#09090B',
                outline: 'none',
                fontFamily: 'inherit',
              }}
            />

            {dossiers.length > 0 ? (
              <Select.Root value={genDossierId} onValueChange={setGenDossierId} size="2">
                <Select.Trigger
                  variant="surface"
                  color="gray"
                  style={{ minWidth: 145, borderRadius: 8 }}
                />
                <Select.Content>
                  <Select.Item value="none">不绑定拆解档案</Select.Item>
                  {dossiers.map((d) => (
                    <Select.Item key={String(d.id)} value={String(d.id)}>
                      #{d.id} · {stripEmojis(d.topic).slice(0, 20)}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select.Root>
            ) : null}

            <button
              type="button"
              disabled={busyAction === 'generate'}
              onClick={() => void handleGenerateNew()}
              style={{
                appearance: 'none',
                border: 'none',
                background: '#09090B',
                color: '#FFFFFF',
                height: 34,
                padding: '0 15px',
                borderRadius: 8,
                fontSize: 12.5,
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                cursor: busyAction === 'generate' ? 'wait' : 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              <Sparkles size={13} />
              {busyAction === 'generate' ? 'AI 撰稿排版中...' : '生成完整公众号长文'}
            </button>

            <button
              type="button"
              onClick={() => setAiBarOpen(false)}
              title="收起写稿栏"
              style={{
                appearance: 'none',
                border: 'none',
                background: 'transparent',
                color: '#71717A',
                width: 28,
                height: 28,
                borderRadius: 7,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <X size={14} />
            </button>
          </div>
        ) : null}

        {/* Row 2: Compact Wrapping 14-Theme Pill Bar (All 14 Themes Visible Without Clipping) */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 6,
            paddingTop: 8,
            borderTop: '1px solid rgba(15, 23, 42, 0.055)',
          }}
        >
          {wenyanThemes.length > 0 ? (
            <span
              style={{
                fontSize: 11,
                fontWeight: 600,
                color: '#71717A',
                whiteSpace: 'nowrap',
                flexShrink: 0,
                paddingRight: 2,
              }}
            >
              精选文颜主题
            </span>
          ) : null}

          {wenyanThemes.map(renderSwatchPill)}

          {wenyanThemes.length > 0 && doocsThemes.length > 0 ? (
            <span
              aria-hidden="true"
              style={{
                width: 1,
                height: 16,
                background: 'rgba(15, 23, 42, 0.1)',
                margin: '0 4px',
                flexShrink: 0,
              }}
            />
          ) : null}

          {doocsThemes.length > 0 ? (
            <span
              style={{
                fontSize: 11,
                fontWeight: 600,
                color: '#71717A',
                whiteSpace: 'nowrap',
                flexShrink: 0,
                paddingRight: 2,
              }}
            >
              经典杂志主题
            </span>
          ) : null}

          {doocsThemes.map(renderSwatchPill)}
        </div>
      </header>

      {/* ===================== WRITING SHEET & 375PX WECHAT PREVIEW SPLIT STAGE ===================== */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 20,
          alignItems: 'flex-start',
        }}
      >
        {/* Left Column: Clean Distraction-Free Writing Sheet */}
        <div
          style={{
            flex: '1 1 400px',
            minWidth: 0,
            background: '#FFFFFF',
            borderRadius: 14,
            padding: '22px 26px',
            boxShadow:
              '0 4px 20px -6px rgba(15, 23, 42, 0.05), 0 0 0 1px rgba(15, 23, 42, 0.07)',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          {/* Borderless Title & Subtitle Inputs */}
          <input
            type="text"
            placeholder="输入公众号文章主标题..."
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setDirty(true);
            }}
            style={{
              width: '100%',
              border: 'none',
              outline: 'none',
              background: 'transparent',
              fontSize: 18,
              fontWeight: 650,
              letterSpacing: '-0.015em',
              color: '#09090B',
              padding: 0,
              fontFamily: 'inherit',
            }}
          />

          <input
            type="text"
            placeholder="选填导语或副标题摘要..."
            value={subtitle}
            onChange={(e) => {
              setSubtitle(e.target.value);
              setDirty(true);
            }}
            style={{
              width: '100%',
              border: 'none',
              outline: 'none',
              background: 'transparent',
              fontSize: 13.5,
              color: '#71717A',
              padding: 0,
              fontFamily: 'inherit',
            }}
          />

          {/* Inline Title Attraction Score & High-CTR Alternatives Panel */}
          {titleScoreOpen ? (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 10,
                background: '#F8FAFC',
                border: '1px solid rgba(15, 23, 42, 0.07)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 12, fontWeight: 650, color: '#09090B' }}>
                    标题吸引力评分
                  </span>
                  {currentTitleScore !== null ? (
                    <span
                      style={{
                        fontSize: 11.5,
                        fontWeight: 650,
                        padding: '1.5px 8px',
                        borderRadius: 999,
                        background: currentTitleScore >= 85 ? '#ECFDF5' : '#FEF3C7',
                        color: currentTitleScore >= 85 ? '#047857' : '#B45309',
                      }}
                    >
                      当前标题 {currentTitleScore} 分
                    </span>
                  ) : (
                    <span style={{ fontSize: 11.5, color: '#71717A' }}>正在评估标题打开率...</span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setTitleScoreOpen(false)}
                  style={{
                    appearance: 'none',
                    border: 'none',
                    background: 'transparent',
                    color: '#71717A',
                    fontSize: 11.5,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 3,
                  }}
                >
                  <span>收起</span>
                  <X size={12} />
                </button>
              </div>

              {titleCandidates.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  {titleCandidates.map((cand, cIdx) => {
                    const cleanCandTitle = stripEmojis(cand.title || '');
                    return (
                      <div
                        key={`${cleanCandTitle}-${cIdx}`}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          padding: '6px 9px',
                          borderRadius: 8,
                          background: '#FFFFFF',
                          border: '1px solid rgba(15, 23, 42, 0.06)',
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
                              fontWeight: 600,
                              padding: '1px 6px',
                              borderRadius: 5,
                              background: '#ECFDF5',
                              color: '#047857',
                              flexShrink: 0,
                            }}
                          >
                            {Math.round(Number(cand.ctr_score || 88))} 分
                          </span>
                          <span
                            style={{
                              fontSize: 12.5,
                              color: '#18181B',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {cleanCandTitle}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setTitle(cleanCandTitle);
                            setCurrentTitleScore(Math.round(Number(cand.ctr_score || 88)));
                            setDirty(true);
                            toast.success('已替换为主标题，记得保存草稿');
                          }}
                          style={{
                            appearance: 'none',
                            border: '1px solid rgba(15, 23, 42, 0.08)',
                            background: '#F8FAFC',
                            color: '#09090B',
                            borderRadius: 6,
                            height: 24,
                            padding: '0 8px',
                            fontSize: 11,
                            fontWeight: 550,
                            cursor: 'pointer',
                            whiteSpace: 'nowrap',
                            flexShrink: 0,
                          }}
                        >
                          采用此标题
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Clean Chinese Formatting & Creator Tool Bar */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              flexWrap: 'wrap',
              padding: '10px 0',
              borderTop: '1px solid rgba(15, 23, 42, 0.06)',
              borderBottom: '1px solid rgba(15, 23, 42, 0.06)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              {[
                {
                  label: '二级标题',
                  Icon: Heading2,
                  onClick: () => void insertSnippetIntoMarkdown('## 核心观点与章节小节'),
                },
                {
                  label: '金句引用',
                  Icon: Quote,
                  onClick: () =>
                    void insertSnippetIntoMarkdown(
                      '> 核心洞察：写下支撑全文的一手结论或关键判断。',
                    ),
                },
                {
                  label: '重点加粗',
                  Icon: Bold,
                  onClick: () => handleInsertBold(),
                },
                {
                  label: '分割线',
                  Icon: Minus,
                  onClick: () => void insertSnippetIntoMarkdown('---'),
                },
                {
                  label: '插入表格',
                  Icon: Table2,
                  onClick: () =>
                    void insertSnippetIntoMarkdown(
                      '| 对比维度 | 传统写法 | 智能排版工作流 |\n| :--- | :--- | :--- |\n| 单篇耗时 | 180 分钟 | 22 分钟 |\n| 资料核验 | 2 条 | 10 条 |',
                    ),
                },
              ].map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={chip.onClick}
                  style={{
                    appearance: 'none',
                    border: 'none',
                    height: 27,
                    padding: '0 9px',
                    borderRadius: 7,
                    background: '#F4F4F5',
                    color: '#27272A',
                    fontSize: 12,
                    fontWeight: 550,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <chip.Icon size={12} />
                  {chip.label}
                </button>
              ))}

              <button
                type="button"
                disabled={!activeArticle?.id || busyAction === 'cover'}
                onClick={() => void handleGenerateCover()}
                style={{
                  appearance: 'none',
                  border: '1px solid rgba(15, 23, 42, 0.07)',
                  height: 27,
                  padding: '0 9px',
                  borderRadius: 7,
                  background: '#FFFFFF',
                  color: '#18181B',
                  fontSize: 12,
                  fontWeight: 550,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  cursor: !activeArticle?.id ? 'not-allowed' : 'pointer',
                  whiteSpace: 'nowrap',
                  opacity: !activeArticle?.id ? 0.5 : 1,
                }}
              >
                <ImageIcon size={12} />
                {busyAction === 'cover' ? '封面生成中...' : '生成公众号封面'}
              </button>

              <button
                type="button"
                disabled={busyAction === 'title-score'}
                onClick={() => void handleScoreTitle()}
                style={{
                  appearance: 'none',
                  border: '1px solid rgba(15, 23, 42, 0.07)',
                  height: 27,
                  padding: '0 9px',
                  borderRadius: 7,
                  background: '#FFFFFF',
                  color: '#18181B',
                  fontSize: 12,
                  fontWeight: 550,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                <Sparkles size={12} />
                {busyAction === 'title-score' ? '评分中...' : '标题吸引力评分'}
              </button>

              <button
                type="button"
                disabled={busyAction === 'cards'}
                onClick={() => void handleToolbarToSocialCards()}
                style={{
                  appearance: 'none',
                  border: '1px solid rgba(15, 23, 42, 0.07)',
                  height: 27,
                  padding: '0 9px',
                  borderRadius: 7,
                  background: '#FFFFFF',
                  color: '#18181B',
                  fontSize: 12,
                  fontWeight: 550,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                <Layers size={12} />
                {busyAction === 'cards' ? '生成图卡中...' : '转小红书图卡'}
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span
                style={{
                  fontSize: 11.5,
                  color: '#52525B',
                  background: '#F8FAFC',
                  border: '1px solid rgba(15, 23, 42, 0.06)',
                  padding: '2.5px 9px',
                  borderRadius: 6,
                  whiteSpace: 'nowrap',
                }}
              >
                实时微信内联排版 · {wordCount} 字 · 预计阅读 {readingMinutes} 分钟
              </span>
              {activeArticle?.id ? (
                <button
                  type="button"
                  disabled={busyAction === 'delete'}
                  onClick={() => void handleDeleteArticle()}
                  title="删除当前稿件"
                  style={{
                    appearance: 'none',
                    border: 'none',
                    background: 'transparent',
                    color: '#A1A1AA',
                    padding: 4,
                    borderRadius: 6,
                    cursor: 'pointer',
                    display: 'inline-flex',
                  }}
                >
                  <Trash2 size={13} />
                </button>
              ) : null}
            </div>
          </div>

          {/* Distraction-Free Writing Editor (Generous line-height 1.75) */}
          <textarea
            ref={textareaRef}
            placeholder="在此撰写或编辑公众号文章正文，保存草稿后右侧手机屏实时预览微信排版效果..."
            value={markdown}
            onChange={(e) => {
              setMarkdown(e.target.value);
              setDirty(true);
            }}
            style={{
              width: '100%',
              minHeight: 520,
              border: 'none',
              outline: 'none',
              resize: 'vertical',
              background: 'transparent',
              fontSize: 14,
              lineHeight: 1.75,
              color: '#18181B',
              fontFamily: 'var(--studio-font-sans)',
              padding: '4px 0 0',
            }}
          />
        </div>

        {/* Right Column: Shaded #F3F4F6 Device Preview Stage framing 375px Realistic WeChat Frame */}
        <div
          style={{
            flex: '0 0 423px',
            maxWidth: '100%',
            position: 'sticky',
            top: 12,
            borderRadius: 14,
            padding: 24,
            backgroundColor: '#F3F4F6',
            backgroundImage: 'radial-gradient(rgba(15, 23, 42, 0.08) 1px, transparent 1px)',
            backgroundSize: '16px 16px',
            boxShadow: 'inset 0 1px 2px rgba(15, 23, 42, 0.04), 0 0 0 1px rgba(15, 23, 42, 0.05)',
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
              borderRadius: 28,
              overflow: 'hidden',
              boxShadow:
                '0 18px 36px -12px rgba(15, 23, 42, 0.12), 0 0 0 1px rgba(15, 23, 42, 0.08)',
            }}
          >
            {/* Subtle Phone Notch + WeChat Status Bar */}
            <div
              style={{
                padding: '8px 16px 9px',
                background: '#FAFAFA',
                borderBottom: '1px solid rgba(15, 23, 42, 0.06)',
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
                    width: 68,
                    height: 15,
                    borderRadius: 999,
                    background: '#09090B',
                  }}
                />
                <span style={{ fontSize: 10.5, color: '#52525B' }}>公众号预览</span>
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: 11.5,
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: '50%',
                      backgroundColor: getThemeColor(activeThemeObj),
                    }}
                  />
                  <span style={{ fontWeight: 600, color: '#09090B' }}>
                    {stripEmojis(activeThemeObj?.name || '公众号实时预览')}
                  </span>
                </span>
                <span style={{ fontSize: 10.5, color: '#71717A' }}>
                  {activeArticle?.updated_at ? fmtDate(activeArticle.updated_at) : '实时同步'}
                </span>
              </div>
            </div>

            {/* WeChat 2.35:1 Cover Banner or Subtle Generate Cover Prompt Banner */}
            {activeArticle?.cover_url ? (
              <div
                style={{
                  position: 'relative',
                  borderBottom: '1px solid rgba(15, 23, 42, 0.06)',
                }}
              >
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
                <span
                  style={{
                    position: 'absolute',
                    right: 10,
                    bottom: 8,
                    fontSize: 10,
                    fontWeight: 600,
                    padding: '2px 7px',
                    borderRadius: 999,
                    background: 'rgba(9, 9, 11, 0.68)',
                    color: '#FFFFFF',
                    backdropFilter: 'blur(4px)',
                  }}
                >
                  2.35:1 头条首图
                </span>
              </div>
            ) : (
              <button
                type="button"
                disabled={!activeArticle?.id || busyAction === 'cover'}
                onClick={() => void handleGenerateCover()}
                style={{
                  appearance: 'none',
                  border: 'none',
                  borderBottom: '1px dashed rgba(15, 23, 42, 0.1)',
                  width: '100%',
                  padding: '14px 16px',
                  background: '#F8FAFC',
                  color: '#52525B',
                  fontSize: 12,
                  fontWeight: 500,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  cursor: activeArticle?.id ? 'pointer' : 'default',
                }}
              >
                <ImageIcon size={13} color="#71717A" />
                <span>
                  {busyAction === 'cover'
                    ? '正在生成 2.35:1 公众号封面首图...'
                    : '点击左侧「生成公众号封面」配首图'}
                </span>
              </button>
            )}

            <div
              className="wechat-device-preview"
              style={{
                backgroundColor: activeThemeObj?.dark_mode ? '#14181F' : '#FFFFFF',
                maxHeight: 540,
              }}
              dangerouslySetInnerHTML={{
                __html:
                  previewHtml ||
                  '<p style="color:#889096;font-size:13px;margin:0;">选择上方历史稿件或点击「AI 写新稿」，此处实时展示微信公众号排版预览效果。</p>',
              }}
            />

            {/* Clean Footer Handoff Bar */}
            <div
              style={{
                padding: '9px 14px',
                background: '#FAFAFA',
                borderTop: '1px solid rgba(15, 23, 42, 0.06)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <button
                type="button"
                disabled={!activeArticle?.id}
                onClick={() =>
                  navigateTo('video', {
                    mode: 'podcast',
                    article_id: activeArticle?.id,
                    topic: title || activeArticle?.title,
                  })
                }
                style={{
                  appearance: 'none',
                  border: '1px solid rgba(15, 23, 42, 0.08)',
                  background: '#FFFFFF',
                  color: '#27272A',
                  height: 28,
                  padding: '0 10px',
                  borderRadius: 7,
                  fontSize: 12,
                  fontWeight: 550,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  cursor: activeArticle?.id ? 'pointer' : 'not-allowed',
                  whiteSpace: 'nowrap',
                  opacity: activeArticle?.id ? 1 : 0.5,
                }}
              >
                <Mic size={12} />
                转双人播客
              </button>

              <button
                type="button"
                disabled={!activeArticle?.id}
                onClick={() =>
                  navigateTo('publisher', {
                    article_id: activeArticle?.id,
                    topic: title || activeArticle?.title,
                  })
                }
                style={{
                  appearance: 'none',
                  border: 'none',
                  background: '#09090B',
                  color: '#FFFFFF',
                  height: 28,
                  padding: '0 12px',
                  borderRadius: 7,
                  fontSize: 12,
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  cursor: activeArticle?.id ? 'pointer' : 'not-allowed',
                  whiteSpace: 'nowrap',
                  opacity: activeArticle?.id ? 1 : 0.5,
                }}
              >
                <Send size={11} />
                去一键发布
                <ArrowUpRight size={11} />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ===================== BOTTOM VISUAL ASSETS WORKBENCH ===================== */}
      <div
        ref={workbenchRef}
        style={{
          background: '#FFFFFF',
          borderRadius: 14,
          padding: '18px 22px 22px',
          boxShadow: '0 1px 3px rgba(15, 23, 42, 0.03), 0 0 0 1px rgba(15, 23, 42, 0.07)',
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
        }}
      >
        {/* Sleek Segmented Pill Tab Header */}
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
            role="tablist"
            aria-label="视觉配图与多平台改写工具箱"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              padding: 4,
              borderRadius: 10,
              background: '#F4F4F5',
              flexWrap: 'wrap',
            }}
          >
            {(
              [
                { key: 'charts', label: `数据图表 (${charts.length})` },
                { key: 'cards', label: `小红书 3:4 图卡 (${socialCards.length})` },
                { key: 'rewrite', label: `多平台改写 (${Object.keys(rewritesMap).length})` },
                {
                  key: 'hkr',
                  label: `爆款质量评分${hkrScore.hasScore ? ` (${hkrScore.tier})` : ''}`,
                },
              ] as Array<{ key: WorkbenchTabKey; label: string }>
            ).map((item) => {
              const active = craftTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setCraftTab(item.key)}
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

          <span style={{ fontSize: 12, color: '#71717A', whiteSpace: 'nowrap' }}>
            视觉资产自动继承当前激活排版主题色板
          </span>
        </div>

        {/* Tab 1: Airy Data Charts Gallery */}
        {craftTab === 'charts' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                flexWrap: 'wrap',
              }}
            >
              <input
                type="text"
                placeholder="可选图表标题（默认读取当前稿件标题）..."
                value={customChartTitle}
                onChange={(e) => setCustomChartTitle(e.target.value)}
                style={{
                  flex: '1 1 220px',
                  height: 34,
                  padding: '0 12px',
                  borderRadius: 8,
                  border: 'none',
                  outline: 'none',
                  background: '#F4F4F5',
                  fontSize: 12.5,
                  color: '#18181B',
                  fontFamily: 'inherit',
                }}
              />
              <input
                type="text"
                placeholder="金句海报文本（留空自动提取正文高光引用）..."
                value={customQuote}
                onChange={(e) => setCustomQuote(e.target.value)}
                style={{
                  flex: '1 1 220px',
                  height: 34,
                  padding: '0 12px',
                  borderRadius: 8,
                  border: 'none',
                  outline: 'none',
                  background: '#F4F4F5',
                  fontSize: 12.5,
                  color: '#18181B',
                  fontFamily: 'inherit',
                }}
              />

              <button
                type="button"
                disabled={!activeArticle?.id || busyAction !== null}
                onClick={() => void handleBuildChart('auto')}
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
                  gap: 6,
                  cursor: !activeArticle?.id ? 'not-allowed' : 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                <Layers size={13} />
                {busyAction === 'chart-auto' ? '生成套图中...' : '一键配套 4 类图表'}
              </button>

              {(
                [
                  { kind: 'comparison', label: '对比图', Icon: BarChart3 },
                  { kind: 'radar', label: '雷达卡', Icon: Radar },
                  { kind: 'flowchart', label: '流程图', Icon: GitBranch },
                  { kind: 'quote', label: '金句海报', Icon: Quote },
                ] as const
              ).map(({ kind, label, Icon }) => (
                <button
                  key={kind}
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleBuildChart(kind)}
                  style={{
                    appearance: 'none',
                    border: 'none',
                    background: '#F4F4F5',
                    color: '#27272A',
                    height: 34,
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
                  <Icon size={12} />
                  {label}
                </button>
              ))}
            </div>

            {charts.length === 0 ? (
              <div
                style={{
                  padding: '28px 16px',
                  borderRadius: 12,
                  background: '#F8FAFC',
                  textAlign: 'center',
                  fontSize: 13,
                  color: '#71717A',
                }}
              >
                点击上方按钮生成数据对比图、六维雷达图、流程示意图或金句海报，支持一键插入正文。
              </div>
            ) : (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
                  gap: 14,
                }}
              >
                {charts.slice(0, 8).map((ch, idx) => {
                  const imgUrl = ch.url || ch.image_url || ch.svg_url || '';
                  const rawType = String(ch.chart_type || 'chart').toLowerCase();
                  const chartTypeLabel =
                    CHART_TYPE_LABELS[rawType] || stripEmojis(ch.chart_type || '数据配图');
                  const cleanChartTitle = stripEmojis(ch.title || chartTypeLabel);
                  const mdEmbed = ch.markdown_embed || `![${cleanChartTitle}](${imgUrl})`;
                  return (
                    <div
                      key={`${ch.filename || ch.id || idx}`}
                      style={{
                        borderRadius: 12,
                        padding: 12,
                        background: '#F8FAFC',
                        boxShadow: '0 0 0 1px rgba(15, 23, 42, 0.055)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 10,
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
                            fontSize: 10.5,
                            fontWeight: 550,
                            padding: '2px 7px',
                            borderRadius: 6,
                            background: '#FFFFFF',
                            color: '#52525B',
                          }}
                        >
                          {chartTypeLabel}
                        </span>
                        {ch.aspect_ratio ? (
                          <span className="studio-mono" style={{ fontSize: 10.5, color: '#71717A' }}>
                            {ch.aspect_ratio}
                          </span>
                        ) : null}
                      </div>

                      {imgUrl ? (
                        <img
                          src={safeUrl(imgUrl)}
                          alt={cleanChartTitle}
                          loading="lazy"
                          style={{
                            width: '100%',
                            height: 146,
                            objectFit: 'contain',
                            background: '#FFFFFF',
                            borderRadius: 8,
                          }}
                        />
                      ) : null}

                      <div
                        style={{
                          fontSize: 12.5,
                          fontWeight: 550,
                          color: '#09090B',
                          lineHeight: 1.4,
                        }}
                      >
                        {cleanChartTitle}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <button
                          type="button"
                          disabled={!imgUrl}
                          onClick={() =>
                            void insertSnippetIntoMarkdown(mdEmbed, true).then(() =>
                              toast.success('已将图表插入文章正文并同步预览'),
                            )
                          }
                          style={{
                            appearance: 'none',
                            border: 'none',
                            background: '#09090B',
                            color: '#FFFFFF',
                            height: 27,
                            padding: '0 10px',
                            borderRadius: 7,
                            fontSize: 11.5,
                            fontWeight: 550,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            cursor: 'pointer',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          <Plus size={11} />
                          插入正文
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            void copyPlainText(mdEmbed).then(() =>
                              toast.success('已复制配图插入代码'),
                            )
                          }
                          style={{
                            appearance: 'none',
                            border: 'none',
                            background: '#FFFFFF',
                            color: '#3F3F46',
                            height: 27,
                            padding: '0 10px',
                            borderRadius: 7,
                            fontSize: 11.5,
                            fontWeight: 500,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            cursor: 'pointer',
                            whiteSpace: 'nowrap',
                            boxShadow: '0 0 0 1px rgba(15, 23, 42, 0.08)',
                          }}
                        >
                          <Copy size={11} />
                          复制代码
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}

        {/* Tab 2: Airy Xiaohongshu 3:4 Social Cards Gallery */}
        {craftTab === 'cards' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <Select.Root value={maxCards} onValueChange={setMaxCards} size="2">
                <Select.Trigger
                  variant="soft"
                  color="gray"
                  style={{ width: 128, borderRadius: 8 }}
                />
                <Select.Content>
                  <Select.Item value="4">4 张图卡</Select.Item>
                  <Select.Item value="6">6 张图卡</Select.Item>
                  <Select.Item value="8">8 张图卡</Select.Item>
                  <Select.Item value="9">9 张九宫格</Select.Item>
                </Select.Content>
              </Select.Root>

              <input
                type="text"
                placeholder="图卡底部品牌署名..."
                value={cardBrand}
                onChange={(e) => setCardBrand(e.target.value)}
                style={{
                  flex: '1 1 200px',
                  height: 34,
                  padding: '0 12px',
                  borderRadius: 8,
                  border: 'none',
                  outline: 'none',
                  background: '#F4F4F5',
                  fontSize: 12.5,
                  color: '#18181B',
                  fontFamily: 'inherit',
                }}
              />

              <button
                type="button"
                disabled={!activeArticle?.id || busyAction === 'cards'}
                onClick={() => void handleSliceCards()}
                style={{
                  appearance: 'none',
                  border: 'none',
                  background: '#09090B',
                  color: '#FFFFFF',
                  height: 34,
                  padding: '0 15px',
                  borderRadius: 8,
                  fontSize: 12.5,
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  cursor: !activeArticle?.id ? 'not-allowed' : 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                <Layers size={13} />
                {busyAction === 'cards' ? '生成图卡中...' : '生成 3:4 小红书图卡'}
              </button>
            </div>

            {socialCards.length === 0 ? (
              <div
                style={{
                  padding: '28px 16px',
                  borderRadius: 12,
                  background: '#F8FAFC',
                  textAlign: 'center',
                  fontSize: 13,
                  color: '#71717A',
                }}
              >
                将当前公众号长文核心观点与金句自动排版为 1080×1440 (3:4) 小红书知识图卡。
              </div>
            ) : (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(185px, 1fr))',
                  gap: 14,
                }}
              >
                {socialCards.map((card, idx) => (
                  <div
                    key={`${card.url}-${idx}`}
                    style={{
                      borderRadius: 12,
                      padding: 10,
                      background: '#F8FAFC',
                      boxShadow: '0 0 0 1px rgba(15, 23, 42, 0.055)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <img
                      src={safeUrl(card.url)}
                      alt={`图卡 ${card.index || idx + 1}`}
                      loading="lazy"
                      style={{
                        width: '100%',
                        aspectRatio: '3 / 4',
                        objectFit: 'cover',
                        borderRadius: 8,
                        background: '#FFFFFF',
                      }}
                    />
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <span style={{ fontSize: 11, fontWeight: 550, color: '#71717A' }}>
                        图卡 {String(card.index || idx + 1).padStart(2, '0')}
                      </span>
                      <a
                        href={safeUrl(card.url)}
                        download={`xhs_card_${idx + 1}.png`}
                        target="_blank"
                        rel="noreferrer"
                        style={{
                          fontSize: 11.5,
                          fontWeight: 600,
                          color: '#09090B',
                          textDecoration: 'none',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                        }}
                      >
                        <Download size={11} />
                        下载
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {/* Tab 3: Multi-Platform Native Rewrite */}
        {craftTab === 'rewrite' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                {[
                  { key: 'zhihu', label: '知乎' },
                  { key: 'toutiao', label: '今日头条' },
                  { key: 'baijiahao', label: '百家号' },
                  { key: 'xiaohongshu', label: '小红书' },
                  { key: 'weibo', label: '微博' },
                ].map((p) => {
                  const active = rewritePlatform === p.key;
                  return (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => setRewritePlatform(p.key)}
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
                      }}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={!activeArticle?.id || busyAction === 'rewrite'}
                onClick={() => void handleMultiRewrite()}
                style={{
                  appearance: 'none',
                  border: 'none',
                  background: '#09090B',
                  color: '#FFFFFF',
                  height: 32,
                  padding: '0 14px',
                  borderRadius: 8,
                  fontSize: 12.5,
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  cursor: !activeArticle?.id ? 'not-allowed' : 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                <RefreshCw size={12} />
                {busyAction === 'rewrite' ? '多端改写中...' : '生成多平台改写'}
              </button>
            </div>

            {rewritesMap[rewritePlatform] ? (
              <div
                style={{
                  borderRadius: 12,
                  padding: '16px 18px',
                  background: '#F8FAFC',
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
                    gap: 10,
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 600,
                        padding: '2px 8px',
                        borderRadius: 999,
                        background: '#FFFFFF',
                        color: '#09090B',
                      }}
                    >
                      {rewritesMap[rewritePlatform].label}
                    </span>
                    <span style={{ fontSize: 14, fontWeight: 650, color: '#09090B' }}>
                      {rewritesMap[rewritePlatform].title}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      void copyPlainText(
                        `${rewritesMap[rewritePlatform].title}\n\n${rewritesMap[rewritePlatform].content}`,
                      ).then(() => toast.success('已复制该平台改写草稿'))
                    }
                    style={{
                      appearance: 'none',
                      border: 'none',
                      background: '#FFFFFF',
                      color: '#18181B',
                      height: 28,
                      padding: '0 11px',
                      borderRadius: 7,
                      fontSize: 12,
                      fontWeight: 550,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      cursor: 'pointer',
                      boxShadow: '0 1px 2px rgba(15, 23, 42, 0.05), 0 0 0 1px rgba(15, 23, 42, 0.07)',
                    }}
                  >
                    <Copy size={12} />
                    复制全文
                  </button>
                </div>

                <div
                  style={{
                    fontSize: 13.5,
                    lineHeight: 1.72,
                    color: '#27272A',
                    whiteSpace: 'pre-wrap',
                    maxHeight: 280,
                    overflowY: 'auto',
                  }}
                >
                  {rewritesMap[rewritePlatform].content}
                </div>

                {rewritesMap[rewritePlatform].tags.length > 0 ? (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {rewritesMap[rewritePlatform].tags.map((tag) => (
                      <span
                        key={tag}
                        style={{
                          fontSize: 11.5,
                          padding: '2px 8px',
                          borderRadius: 999,
                          background: '#FFFFFF',
                          color: '#52525B',
                        }}
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : (
              <div
                style={{
                  padding: '28px 16px',
                  borderRadius: 12,
                  background: '#F8FAFC',
                  textAlign: 'center',
                  fontSize: 13,
                  color: '#71717A',
                }}
              >
                点击「生成多平台改写」将当前公众号长文同步适配为知乎深度回答、今日头条、百家号专栏、小红书与微博。
              </div>
            )}
          </div>
        ) : null}

        {/* Tab 4: 爆款质量评分 (3-Dimensional Creator Rubric) */}
        {craftTab === 'hkr' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
              }}
            >
              <span style={{ fontSize: 13, color: '#52525B' }}>
                从完读吸引力、干货信息密度、读者情绪共鸣三个维度为文章综合打分，并自动排查模板套话。
              </span>

              <button
                type="button"
                disabled={!activeArticle?.id || busyAction === 'hkr'}
                onClick={() => void handleEvaluateHkr()}
                style={{
                  appearance: 'none',
                  border: 'none',
                  background: '#09090B',
                  color: '#FFFFFF',
                  height: 32,
                  padding: '0 14px',
                  borderRadius: 8,
                  fontSize: 12.5,
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  cursor: !activeArticle?.id ? 'not-allowed' : 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                <ShieldCheck size={13} />
                {busyAction === 'hkr' ? '评分计算中...' : '开始爆款质量评分'}
              </button>
            </div>

            {hkrScore.hasScore ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                    gap: 12,
                  }}
                >
                  <div
                    style={{
                      padding: '14px 16px',
                      borderRadius: 12,
                      background: '#F8FAFC',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    <span style={{ fontSize: 11.5, color: '#71717A' }}>爆款综合得分</span>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                      <span
                        className="studio-mono"
                        style={{ fontSize: 24, fontWeight: 700, color: '#09090B' }}
                      >
                        {hkrScore.total}
                      </span>
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 650,
                          padding: '2px 8px',
                          borderRadius: 999,
                          background: '#09090B',
                          color: '#FFFFFF',
                        }}
                      >
                        {hkrScore.tier} 级
                      </span>
                    </div>
                  </div>

                  {[
                    { label: '完读吸引力', val: hkrScore.happy },
                    { label: '干货信息密度', val: hkrScore.knowledge },
                    { label: '读者情绪共鸣', val: hkrScore.resonance },
                  ].map((metric) => (
                    <div
                      key={metric.label}
                      style={{
                        padding: '14px 16px',
                        borderRadius: 12,
                        background: '#F8FAFC',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        gap: 8,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ fontSize: 12, color: '#52525B' }}>{metric.label}</span>
                        <span
                          className="studio-mono"
                          style={{ fontSize: 12.5, fontWeight: 700, color: '#09090B' }}
                        >
                          {metric.val}
                        </span>
                      </div>
                      <Progress value={metric.val} color="gray" />
                    </div>
                  ))}
                </div>

                {hkrScore.clicheHits.length > 0 ? (
                  <div
                    style={{
                      padding: '10px 14px',
                      borderRadius: 10,
                      background: '#FEF2F2',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      flexWrap: 'wrap',
                    }}
                  >
                    <span style={{ fontSize: 12, fontWeight: 600, color: '#991B1B' }}>
                      命中模板套话 ({hkrScore.clicheHits.length}):
                    </span>
                    {hkrScore.clicheHits.map((w) => (
                      <span
                        key={w}
                        style={{
                          fontSize: 11.5,
                          padding: '1px 8px',
                          borderRadius: 999,
                          background: '#FFFFFF',
                          color: '#B91C1C',
                        }}
                      >
                        {w}
                      </span>
                    ))}
                  </div>
                ) : null}

                {hkrScore.suggestions.length > 0 ? (
                  <div
                    style={{
                      padding: '12px 16px',
                      borderRadius: 12,
                      background: '#F8FAFC',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <span style={{ fontSize: 12, fontWeight: 650, color: '#09090B' }}>
                      审校修订建议
                    </span>
                    {hkrScore.suggestions.map((sug, i) => (
                      <div
                        key={i}
                        style={{
                          display: 'flex',
                          alignItems: 'flex-start',
                          gap: 8,
                          fontSize: 13,
                          color: '#27272A',
                        }}
                      >
                        <CheckCircle2
                          size={14}
                          color="#10B981"
                          style={{ marginTop: 3, flexShrink: 0 }}
                        />
                        <span>{sug}</span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Generate New Article Dialog */}
      <Dialog.Root open={genOpen} onOpenChange={setGenOpen}>
        <Dialog.Content maxWidth="480px">
          <Dialog.Title>AI 写公众号新稿</Dialog.Title>
          <Dialog.Description size="2" color="gray" mb="3">
            输入核心选题与写作切角，自动撰写结构完整的公众号长文并套用所选微信排版主题。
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
                style={{ backgroundColor: '#09090B', color: '#FFFFFF' }}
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
