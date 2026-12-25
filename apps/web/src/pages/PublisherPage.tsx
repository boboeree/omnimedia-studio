import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react';
import {
  Badge,
  Box,
  Button,
  Card,
  Code,
  Dialog,
  Flex,
  Heading,
  Progress,
  SegmentedControl,
  Select,
  Separator,
  Table,
  Tabs,
  Text,
  TextArea,
  TextField,
} from '@radix-ui/themes';
import {
  AlertCircle,
  Archive,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileText,
  KeyRound,
  LogIn,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Upload,
  Video,
  Wand2,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, asList, copyPlainText, fmtBytes, fmtDate } from '@/lib/api';
import { getRuntime, safeUrl, stripEmojis } from '@/lib/runtime';
import { useStudioStore } from '@/store/useStudioStore';

type FivePlatformKey =
  | 'wechat_mp'
  | 'xiaohongshu'
  | 'douyin'
  | 'bilibili'
  | 'wechat_channels';

const FIVE_PLATFORMS: FivePlatformKey[] = [
  'wechat_mp',
  'xiaohongshu',
  'douyin',
  'bilibili',
  'wechat_channels',
];

interface PlatformMetaSpec {
  name: string;
  shortBadge: string;
  brandColor: string;
  brandTint: string;
  ratio: string;
  lengthRule: string;
  exclusiveRule: string;
  creatorUrl: string;
  maxTitle: number;
}

const PLATFORM_META: Record<FivePlatformKey, PlatformMetaSpec> = {
  wechat_mp: {
    name: '微信公众号',
    shortBadge: '公众号',
    brandColor: '#07C160',
    brandTint: '#ECFDF5',
    ratio: '2.35:1 横版大图（900×383）',
    lengthRule: '标题 4–64 字 · 摘要 ≤ 120 字',
    exclusiveRule: '微信富文本内联排版，自动过滤外链与极限词',
    creatorUrl: 'https://mp.weixin.qq.com/',
    maxTitle: 64,
  },
  xiaohongshu: {
    name: '小红书',
    shortBadge: '小红书',
    brandColor: '#FF2442',
    brandTint: '#FFF1F2',
    ratio: '3:4 竖版图文首图（1080×1440）',
    lengthRule: '标题严格 ≤ 20 字 · 正文 ≤ 1000 字',
    exclusiveRule: '自动附 2–10 个 #话题标签，严查夸大功效词',
    creatorUrl: 'https://creator.xiaohongshu.com/publish/publish',
    maxTitle: 20,
  },
  douyin: {
    name: '抖音',
    shortBadge: '抖音',
    brandColor: '#0F172A',
    brandTint: '#F1F5F9',
    ratio: '9:16 竖屏高清封面（1080×1920）',
    lengthRule: '标题 ≤ 30 字 · 含话题简介 ≤ 55 字',
    exclusiveRule: '前 3 秒黄金钩子字幕对齐，附 3–5 个垂直话题',
    creatorUrl: 'https://creator.douyin.com/creator-micro/content/upload',
    maxTitle: 30,
  },
  bilibili: {
    name: '哔哩哔哩 B站',
    shortBadge: 'B站',
    brandColor: '#00AEEC',
    brandTint: '#F0F9FF',
    ratio: '16:9 横屏高清封面（1280×720）',
    lengthRule: '标题 ≤ 80 字 · 简介 ≤ 2000 字',
    exclusiveRule: '自动匹配投稿分区、标签与 00:00 章节时间轴',
    creatorUrl: 'https://member.bilibili.com/platform/upload/video/frame',
    maxTitle: 80,
  },
  wechat_channels: {
    name: '微信视频号',
    shortBadge: '视频号',
    brandColor: '#FA9D3B',
    brandTint: '#FFFBEB',
    ratio: '3:4 或 9:16 竖版封面',
    lengthRule: '短标题严格 6–16 字（纯文字无特殊标点）',
    exclusiveRule: '支持挂载公众号文章扩展链接与 1–6 个 #话题',
    creatorUrl: 'https://channels.weixin.qq.com/platform/post/create',
    maxTitle: 60,
  },
};

const CTR_DIMENSION_META: Array<{ key: string; label: string }> = [
  { key: 'curiosity', label: '悬念与反差吸引力' },
  { key: 'specificity', label: '数字与真实案例感' },
  { key: 'emotional_resonance', label: '读者痛点与共鸣度' },
  { key: 'platform_length_safety', label: '平台字数适配度' },
  { key: 'anti_clickbait_compliance', label: '广告法与社区合规度' },
];

const JOB_STATUS_LABELS: Record<string, string> = {
  packaged: '已导出发布包',
  published: '已发布',
  completed: '已完成',
  done: '已完成',
  success: '已完成',
  pending: '待处理',
  running: '处理中',
  failed: '需检查',
  error: '需微调',
};

function localizeCheckMessage(msg: unknown): string {
  return stripEmojis(msg)
    .replace(/\bTID\b/gi, '投稿分区')
    .replace(/<script>/gi, '动态脚本标签')
    .replace(/\bCSS\b/gi, '排版样式')
    .replace(/\bHTML\b/gi, '富文本正文');
}

export function PublisherPage() {
  const activeTopic = useStudioStore((s) => s.activeTopic);
  const activeArticleId = useStudioStore((s) => s.activeArticleId);
  const activeVideoId = useStudioStore((s) => s.activeVideoId);
  const syncVersion = useStudioStore((s) => s.syncVersion);
  const setActiveArticleId = useStudioStore((s) => s.setActiveArticleId);
  const setActiveVideoId = useStudioStore((s) => s.setActiveVideoId);
  const refreshOverview = useStudioStore((s) => s.refreshOverview);

  const [tab, setTab] = useState<string>('compliance');

  // Bound Article & Video Catalogs
  const [articles, setArticles] = useState<Array<Record<string, any>>>([]);
  const [videos, setVideos] = useState<Array<Record<string, any>>>([]);
  const [selectedArticleId, setSelectedArticleId] = useState<string>(
    activeArticleId ? String(activeArticleId) : 'none',
  );
  const [selectedVideoId, setSelectedVideoId] = useState<string>(
    activeVideoId ? String(activeVideoId) : 'none',
  );

  // Master Draft Inputs & Per-Platform Overrides
  const [baseTitle, setBaseTitle] = useState<string>(
    activeTopic ? stripEmojis(activeTopic) : '算完这笔账：用 AI 流水线跑通日更，每周省下 6 小时',
  );
  const [baseSummary, setBaseSummary] = useState<string>(
    '从热点选题筛选、公众号深度排版到短视频一键成片，一套可落地的实战复盘与避坑清单。',
  );
  const [channelsShortTitle, setChannelsShortTitle] = useState<string>('AI创作实测每周省下6小时');
  const [hashtagsInput, setHashtagsInput] = useState<string>(
    'AI创作工具, 效率提升, 自媒体实战, 内容运营',
  );
  const [bilibiliTid, setBilibiliTid] = useState<string>('231');
  const [bilibiliPartitions, setBilibiliPartitions] = useState<Record<string, string>>({
    '231': '科技 · 计算机技术',
    '230': '科技 · 软件应用',
    '95': '科技 · 数码测评',
    '208': '知识 · 职场技能',
    '207': '知识 · 财经商业',
  });

  // Compliance Reports & Bundle Output
  const [platformReports, setPlatformReports] = useState<Record<string, Record<string, any>>>({});
  const [platformPayloads, setPlatformPayloads] = useState<Record<string, Record<string, any>>>({});
  const [allPassed, setAllPassed] = useState<boolean | null>(null);
  const [bundleResult, setBundleResult] = useState<Record<string, any> | null>(null);
  const [complianceBusy, setComplianceBusy] = useState<boolean>(false);

  // Title A/B Click-Through Predictor State
  const [abMode, setAbMode] = useState<string>('generate');
  const [abPlatform, setAbPlatform] = useState<FivePlatformKey>('wechat_mp');
  const [abTopic, setAbTopic] = useState<string>(
    activeTopic ? stripEmojis(activeTopic) : 'AI 一人自媒体高效创作流水线实战',
  );
  const [abKeyPoints, setAbKeyPoints] = useState<string>('量化时间成本对比、避坑清单、可照抄步骤');
  const [customAbLines, setCustomAbLines] = useState<string>(
    '大家都在追AI工具，实测一个月后我发现了反常识真相\n算完这笔账：用AI流水线跑通日更，每周省下6小时\n给独立创作者的内容提效复盘：少走3个月弯路',
  );
  const [abBusy, setAbBusy] = useState<boolean>(false);
  const [abCandidates, setAbCandidates] = useState<Array<Record<string, any>>>([]);
  const [abRecommendation, setAbRecommendation] = useState<string>('');

  // Accounts, Credential Modal & Publish Jobs
  const [accounts, setAccounts] = useState<Array<Record<string, any>>>([]);
  const [jobs, setJobs] = useState<Array<Record<string, any>>>([]);
  const [cookieDialogOpen, setCookieDialogOpen] = useState<boolean>(false);
  const [cookiePlatform, setCookiePlatform] = useState<FivePlatformKey>('douyin');
  const [cookieJsonText, setCookieJsonText] = useState<string>('');
  const [cookieSaving, setCookieSaving] = useState<boolean>(false);
  const [checkingPlat, setCheckingPlat] = useState<string>('');

  const loadAll = useCallback(async () => {
    const [artRes, vidRes, specRes, accRes, jobRes] = await Promise.all([
      api.editorial.articles(40).catch(() => null),
      api.video.projects(40).catch(() => null),
      api.publish.specs().catch(() => null),
      api.publish.accounts().catch(() => null),
      api.publish.jobs(30).catch(() => null),
    ]);

    const artList = asList<Record<string, any>>(artRes);
    const vidList = asList<Record<string, any>>(vidRes);
    setArticles(artList);
    setVideos(vidList);
    setAccounts(asList<Record<string, any>>(accRes));
    setJobs(asList<Record<string, any>>(jobRes));

    if (specRes?.bilibili_partitions && typeof specRes.bilibili_partitions === 'object') {
      const nextParts: Record<string, string> = {};
      Object.entries(specRes.bilibili_partitions).forEach(([k, v]) => {
        nextParts[String(k)] = stripEmojis(v);
      });
      if (Object.keys(nextParts).length > 0) {
        setBilibiliPartitions(nextParts);
      }
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (syncVersion > 0) void loadAll();
  }, [loadAll, syncVersion]);

  const parsedTags = useMemo(
    () =>
      hashtagsInput
        .split(/[,，#]+/)
        .map((s) => s.trim())
        .filter(Boolean),
    [hashtagsInput],
  );

  const handleSelectArticle = (val: string) => {
    setSelectedArticleId(val);
    if (val === 'none') {
      setActiveArticleId(null);
      return;
    }
    setActiveArticleId(val);
    const found = articles.find((a) => String(a.id) === val);
    if (found) {
      if (found.title) {
        const cleaned = stripEmojis(found.title);
        setBaseTitle(cleaned);
        setAbTopic(cleaned);
      }
      if (found.subtitle) {
        setBaseSummary(stripEmojis(found.subtitle));
      }
    }
  };

  const handleSelectVideo = (val: string) => {
    setSelectedVideoId(val);
    if (val === 'none') {
      setActiveVideoId(null);
      return;
    }
    setActiveVideoId(val);
    const found = videos.find((v) => String(v.id) === val);
    if (found) {
      if (found.title && selectedArticleId === 'none') {
        const cleaned = stripEmojis(found.title);
        setBaseTitle(cleaned);
        setAbTopic(cleaned);
      }
      if (found.short_title) {
        setChannelsShortTitle(stripEmojis(found.short_title));
      }
    }
  };

  const buildBilibiliDescription = (summaryText: string) => {
    const clean = summaryText.trim();
    return clean.includes('00:00')
      ? clean
      : `${clean}\n\n章节时间轴：\n00:00 核心看点\n00:15 深度拆解\n00:35 实操清单`;
  };

  const buildRequestPayload = () => {
    const tags = parsedTags;
    const aid = selectedArticleId !== 'none' ? Number(selectedArticleId) : undefined;
    const vid = selectedVideoId !== 'none' ? Number(selectedVideoId) : undefined;

    const cleanTitle = baseTitle.trim() || 'AI 创作流水线多平台发布实战';
    const cleanSummary = baseSummary.trim();
    const bilibiliDesc = buildBilibiliDescription(cleanSummary);
    const cleanShort = channelsShortTitle.trim();

    const overrides: Record<string, Record<string, unknown>> = {
      wechat_mp: {
        ...(platformPayloads.wechat_mp || {}),
        title: (platformPayloads.wechat_mp?.title as string) || cleanTitle.slice(0, 64),
        summary: cleanSummary.slice(0, 120),
      },
      xiaohongshu: {
        ...(platformPayloads.xiaohongshu || {}),
        title:
          (platformPayloads.xiaohongshu?.title as string) ||
          (cleanShort ? cleanShort.slice(0, 20) : cleanTitle.slice(0, 20)),
        description: cleanSummary,
        hashtags: tags,
      },
      douyin: {
        ...(platformPayloads.douyin || {}),
        title: (platformPayloads.douyin?.title as string) || cleanTitle.slice(0, 30),
        description: cleanSummary,
        hashtags: tags.slice(0, 5),
      },
      bilibili: {
        ...(platformPayloads.bilibili || {}),
        title: (platformPayloads.bilibili?.title as string) || cleanTitle.slice(0, 80),
        description: bilibiliDesc,
        tid: Number(bilibiliTid) || 231,
        tags: tags.slice(0, 10),
      },
      wechat_channels: {
        ...(platformPayloads.wechat_channels || {}),
        title: (platformPayloads.wechat_channels?.title as string) || cleanTitle.slice(0, 60),
        short_title: cleanShort,
        description: cleanSummary,
        hashtags: tags.slice(0, 6),
      },
    };

    return {
      article_id: aid,
      video_id: vid,
      platforms: FIVE_PLATFORMS,
      payloads: overrides,
    };
  };

  const handleCopyPlatformCopy = async (plat: FivePlatformKey) => {
    const meta = PLATFORM_META[plat];
    const pl = platformPayloads[plat] || {};
    const cleanTitle = baseTitle.trim() || '未命名标题';
    const cleanShort = channelsShortTitle.trim();

    const effectiveTitle =
      plat === 'wechat_channels'
        ? String(pl.short_title || cleanShort || cleanTitle.slice(0, 16))
        : plat === 'xiaohongshu'
          ? String(pl.title || cleanShort.slice(0, 20) || cleanTitle.slice(0, 20))
          : String(pl.title || cleanTitle.slice(0, meta.maxTitle));

    const effectiveDesc =
      plat === 'bilibili'
        ? String(pl.description || buildBilibiliDescription(baseSummary))
        : plat === 'wechat_mp'
          ? String(pl.summary || baseSummary.trim().slice(0, 120))
          : String(pl.description || baseSummary.trim());

    const tagLimit = plat === 'douyin' ? 5 : plat === 'wechat_channels' ? 6 : 10;
    const hashLine =
      plat === 'wechat_mp' || parsedTags.length === 0
        ? ''
        : `\n\n${parsedTags
            .slice(0, tagLimit)
            .map((t) => `#${t}`)
            .join(' ')}`;

    const composed = `【${meta.name}】${stripEmojis(effectiveTitle)}\n\n${stripEmojis(
      effectiveDesc,
    )}${hashLine}`;

    await copyPlainText(composed);
    toast.success(`已复制「${meta.name}」专属标题与简介`);
  };

  const handleValidateAll = async () => {
    setComplianceBusy(true);
    try {
      const res = await api.publish.validate(buildRequestPayload());
      if (res?.reports && typeof res.reports === 'object') {
        setPlatformReports(res.reports);
      }
      if (res?.payloads && typeof res.payloads === 'object') {
        setPlatformPayloads(res.payloads);
      }
      setAllPassed(Boolean(res?.all_passed));
      toast.success(
        `已完成五平台规范检查：通过 ${res?.passed_count ?? 0}/${res?.total_count ?? 5} 个平台`,
      );
    } catch (err) {
      toast.error(`规范检查失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setComplianceBusy(false);
    }
  };

  const handleAutofixAll = async () => {
    setComplianceBusy(true);
    try {
      const res = await api.publish.autofix(buildRequestPayload());
      const fixed = res?.fixed_payloads || res?.payloads;
      if (fixed && typeof fixed === 'object') {
        setPlatformPayloads(fixed);
        if (fixed.wechat_mp?.title) {
          setBaseTitle(stripEmojis(fixed.wechat_mp.title));
        }
        if (fixed.wechat_channels?.short_title) {
          setChannelsShortTitle(stripEmojis(fixed.wechat_channels.short_title));
        }
      }
      if (res?.reports && typeof res.reports === 'object') {
        setPlatformReports(res.reports);
      }
      setAllPassed(Boolean(res?.all_passed));
      toast.success('已自动修正广告法违禁词、字数上限与短标题特殊标点');
    } catch (err) {
      toast.error(`自动修正失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setComplianceBusy(false);
    }
  };

  const handlePackageBundleZip = async () => {
    setComplianceBusy(true);
    try {
      const reqBody = {
        ...buildRequestPayload(),
        auto_fix: true,
        live_mode: false,
      };
      const res = await api.publish.execute(reqBody);
      setBundleResult(res);
      if (res?.reports && typeof res.reports === 'object') {
        setPlatformReports(res.reports);
      }
      setAllPassed(Boolean(res?.all_passed));
      toast.success('已导出五平台标准发布包 (.zip)');
      await Promise.all([loadAll(), refreshOverview()]);
    } catch (err) {
      toast.error(`导出发布包失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setComplianceBusy(false);
    }
  };

  const handleGenerateAbTitles = async () => {
    const cleanTopic = abTopic.trim() || baseTitle.trim();
    if (!cleanTopic) {
      toast.error('请填写核心选题或先选择要发布的文章/视频');
      return;
    }
    setAbBusy(true);
    try {
      const res = await api.publish.generateAbTitles({
        topic: cleanTopic,
        article_id: selectedArticleId !== 'none' ? Number(selectedArticleId) : undefined,
        video_id: selectedVideoId !== 'none' ? Number(selectedVideoId) : undefined,
        platform: abPlatform,
        key_points: abKeyPoints.trim(),
      });
      setAbCandidates(asList<Record<string, any>>(res));
      setAbRecommendation(stripEmojis(res?.recommendation || ''));
      toast.success('已生成多组爆款候选标题并完成点击率预测');
    } catch (err) {
      toast.error(`生成候选标题失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setAbBusy(false);
    }
  };

  const handleScoreCustomTitles = async () => {
    const lines = customAbLines
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!lines.length) {
      toast.error('请至少输入 1 行待评测的候选标题');
      return;
    }
    setAbBusy(true);
    try {
      const res = await api.publish.scoreAbTitles({
        titles: lines,
        platform: abPlatform,
        topic: abTopic.trim() || baseTitle.trim(),
      });
      setAbCandidates(asList<Record<string, any>>(res));
      setAbRecommendation(stripEmojis(res?.recommendation || ''));
      toast.success(`已完成 ${lines.length} 组候选标题的点击率预测对比`);
    } catch (err) {
      toast.error(`标题评分失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setAbBusy(false);
    }
  };

  const handleAdoptCandidateTitle = (cand: Record<string, any>) => {
    const clean = stripEmojis(cand.title || '');
    if (!clean) return;
    if (abPlatform === 'wechat_channels' || abPlatform === 'xiaohongshu') {
      setChannelsShortTitle(clean.slice(0, 20));
    } else {
      setBaseTitle(clean);
    }
    setPlatformPayloads((prev) => ({
      ...prev,
      [abPlatform]: {
        ...(prev[abPlatform] || {}),
        ...(abPlatform === 'wechat_channels' ? { short_title: clean } : { title: clean }),
      },
    }));
    toast.success(`已将「${clean}」应用至 ${PLATFORM_META[abPlatform].name}`);
  };

  const handleCreatorDesktopLogin = async (platform: FivePlatformKey) => {
    try {
      const res = await getRuntime().openCreatorLogin(platform);
      if (res && !res.fallback) {
        toast.success(`已在桌面端打开 ${PLATFORM_META[platform].name} 创作者扫码授权窗口`);
        await loadAll();
      } else {
        const creatorUrl = PLATFORM_META[platform].creatorUrl;
        if (typeof window !== 'undefined') {
          window.open(safeUrl(creatorUrl), '_blank', 'noopener,noreferrer');
        }
        toast.message(
          `已在新标签页打开 ${PLATFORM_META[platform].name} 创作者后台，也可直接导入登录凭证文件 (.json)`,
        );
      }
    } catch (err) {
      toast.error(`打开授权窗口失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleUploadCookieFile = async (
    platform: FivePlatformKey,
    e: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      await api.publish.uploadCookieFile(platform, file);
      toast.success(`已成功导入 ${PLATFORM_META[platform].name} 账号登录凭证`);
      await loadAll();
    } catch (err) {
      toast.error(`导入登录凭证失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleSaveCookieJson = async () => {
    if (!cookieJsonText.trim()) {
      toast.error('请粘贴导出的账号登录凭证内容 (.json)');
      return;
    }
    setCookieSaving(true);
    try {
      await api.publish.saveCookieJson(cookiePlatform, cookieJsonText.trim());
      toast.success(`已保存 ${PLATFORM_META[cookiePlatform].name} 账号授权凭证`);
      setCookieDialogOpen(false);
      setCookieJsonText('');
      await loadAll();
    } catch (err) {
      toast.error(`保存授权凭证失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setCookieSaving(false);
    }
  };

  const handleCheckAccount = async (platform: FivePlatformKey) => {
    setCheckingPlat(platform);
    try {
      const res = await api.publish.checkAccount(platform);
      const ok = Boolean(res?.valid || res?.configured);
      if (ok) {
        toast.success(`${PLATFORM_META[platform].name} 账号授权状态有效`);
      } else {
        toast.message(
          `${PLATFORM_META[platform].name}：${stripEmojis(res?.reason || '暂未绑定有效账号凭证')}`,
        );
      }
      await loadAll();
    } catch (err) {
      toast.error(`检测状态失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setCheckingPlat('');
    }
  };

  const accountByPlatform = useMemo(() => {
    const map: Record<string, Record<string, any>> = {};
    for (const acc of accounts) {
      if (acc.platform) {
        map[String(acc.platform)] = acc;
      }
    }
    return map;
  }, [accounts]);

  const shortTitleLen = channelsShortTitle.trim().length;
  const shortTitleValid = shortTitleLen >= 6 && shortTitleLen <= 20;

  return (
    <section id="view-publisher" className="studio-page" aria-label="一键发布">
      {/* Studio Header */}
      <div className="studio-header">
        <div className="studio-header-main">
          <h1 className="studio-title">
            <Send size={18} strokeWidth={1.75} />
            <span>多平台一键发布与规范检查</span>
          </h1>
          <p className="studio-subtitle">
            自动适配微信公众号、小红书、抖音、B站、微信视频号五端标题字数、画幅比例与广告法违禁词规范，一键导出全套发布包
          </p>
        </div>

        <Flex gap="2" align="center" wrap="wrap">
          <Button
            size="2"
            variant="surface"
            color="gray"
            type="button"
            onClick={() => void loadAll()}
          >
            <RefreshCw size={13} />
            刷新
          </Button>
          <Button
            size="2"
            type="button"
            disabled={complianceBusy}
            onClick={() => void handlePackageBundleZip()}
            style={{
              backgroundColor: '#09090B',
              color: '#FFFFFF',
              cursor: 'pointer',
              fontWeight: 550,
            }}
          >
            <Archive size={14} />
            {complianceBusy ? '正在导出发布包...' : '一键导出五平台发布包 (.zip)'}
          </Button>
        </Flex>
      </div>

      {/* Top Draft & Metadata Card — Spacious 2-Column Rows */}
      <Card
        size="2"
        style={{
          background: '#FFFFFF',
          border: '1px solid rgba(15, 23, 42, 0.07)',
          borderRadius: 14,
        }}
      >
        <Flex direction="column" gap="3">
          {/* Row 1 (2 columns): Article Selector + Video Selector */}
          <div className="studio-grid-2">
            <Flex direction="column" gap="1">
              <Flex align="center" gap="1">
                <FileText size={13} color="#52525B" />
                <Text size="1" weight="medium" style={{ color: '#3F3F46' }}>
                  选择要发布的公众号文章
                </Text>
              </Flex>
              <Select.Root value={selectedArticleId} onValueChange={handleSelectArticle}>
                <Select.Trigger />
                <Select.Content>
                  <Select.Item value="none">不绑定已有文章（使用下方填写的标题与简介）</Select.Item>
                  {articles.map((a) => (
                    <Select.Item key={String(a.id)} value={String(a.id)}>
                      文章 #{String(a.id)} · {stripEmojis(a.title || a.topic || '未命名文章')}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select.Root>
            </Flex>

            <Flex direction="column" gap="1">
              <Flex align="center" gap="1">
                <Video size={13} color="#52525B" />
                <Text size="1" weight="medium" style={{ color: '#3F3F46' }}>
                  选择要发布的视频成片
                </Text>
              </Flex>
              <Select.Root value={selectedVideoId} onValueChange={handleSelectVideo}>
                <Select.Trigger />
                <Select.Content>
                  <Select.Item value="none">不绑定已有视频（仅导出五平台图文与文案包）</Select.Item>
                  {videos.map((v) => (
                    <Select.Item key={String(v.id)} value={String(v.id)}>
                      视频 #{String(v.id)} · {stripEmojis(v.title || v.topic || '未命名视频')}（
                      {String(v.aspect_ratio || '9:16')}）
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select.Root>
            </Flex>
          </div>

          {/* Row 2 (2 spacious columns!): Master Title + Short Title */}
          <div className="studio-grid-2">
            <Flex direction="column" gap="1">
              <Flex justify="between" align="center" gap="2">
                <Text size="1" weight="medium" style={{ color: '#3F3F46' }}>
                  通用主标题（自动适配公众号 / 抖音 / B站）
                </Text>
                <Text size="1" color="gray" className="studio-mono">
                  {baseTitle.length} 字
                </Text>
              </Flex>
              <TextField.Root
                value={baseTitle}
                onChange={(e) => setBaseTitle(e.target.value)}
                placeholder="输入作品主标题，系统会自动按各平台字数上限智能截断适配..."
              />
            </Flex>

            <Flex direction="column" gap="1">
              <Flex justify="between" align="center" gap="2">
                <Text size="1" weight="medium" style={{ color: '#3F3F46' }}>
                  视频号与小红书短标题（严格 6–20 字无特殊标点）
                </Text>
                <Text
                  size="1"
                  className="studio-mono"
                  style={{ color: shortTitleValid ? '#047857' : '#D97706', fontWeight: 500 }}
                >
                  {shortTitleLen}/20 字
                </Text>
              </Flex>
              <TextField.Root
                value={channelsShortTitle}
                onChange={(e) => setChannelsShortTitle(e.target.value)}
                placeholder="输入 6–20 字纯文字吸睛短标题（勿带书名号或感叹号）..."
              />
            </Flex>
          </div>

          {/* Row 3 (2 spacious columns!): Bilibili Partition + Wide Hashtags Input */}
          <div className="studio-grid-2">
            <Flex direction="column" gap="1">
              <Text size="1" weight="medium" style={{ color: '#3F3F46' }}>
                B站投稿分区选择
              </Text>
              <Select.Root value={bilibiliTid} onValueChange={setBilibiliTid}>
                <Select.Trigger />
                <Select.Content>
                  {Object.entries(bilibiliPartitions).map(([tid, pname]) => (
                    <Select.Item key={tid} value={tid}>
                      {pname}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select.Root>
            </Flex>

            <Flex direction="column" gap="1">
              <Flex justify="between" align="center" gap="2">
                <Text size="1" weight="medium" style={{ color: '#3F3F46' }}>
                  通用话题标签（逗号分隔，自动转为 #话题）
                </Text>
                <Text size="1" color="gray">
                  已设 {parsedTags.length} 个话题
                </Text>
              </Flex>
              <TextField.Root
                value={hashtagsInput}
                onChange={(e) => setHashtagsInput(e.target.value)}
                placeholder="例如：AI创作工具, 效率提升, 自媒体实战, 副业干货..."
              />
            </Flex>
          </div>

          {/* Row 4: Full-width Summary & Bilibili Chapter Timestamps */}
          <Flex direction="column" gap="1">
            <Text size="1" weight="medium" style={{ color: '#3F3F46' }}>
              文章摘要 / 视频简介与 B站章节时间轴
            </Text>
            <TextArea
              rows={2}
              value={baseSummary}
              onChange={(e) => setBaseSummary(e.target.value)}
              placeholder="输入作品核心看点简介，B站发布时会自动补充 00:00 章节时间轴导航..."
            />
          </Flex>

          {/* Bundle Download Banner when packaged */}
          {bundleResult?.bundle_url && (
            <div
              style={{
                padding: '11px 14px',
                borderRadius: 10,
                border: '1px solid rgba(16, 185, 129, 0.25)',
                background: '#ECFDF5',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 10,
              }}
            >
              <Flex align="center" gap="2" wrap="wrap">
                <CheckCircle2 size={16} color="#059669" />
                <Text size="2" weight="bold" style={{ color: '#065F46' }}>
                  五平台发布包已准备就绪（{fmtBytes(bundleResult.bundle_size_bytes)}）
                </Text>
                <Text size="1" style={{ color: '#047857' }}>
                  内含五端适配文案、公众号排版网页、各尺寸封面与字幕文件
                </Text>
              </Flex>

              <a
                href={safeUrl(bundleResult.bundle_url)}
                download
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '6px 13px',
                  borderRadius: 8,
                  background: '#09090B',
                  color: '#FFFFFF',
                  fontSize: 12.5,
                  fontWeight: 550,
                  textDecoration: 'none',
                }}
              >
                <Download size={13} />
                下载五平台发布包 (.zip)
              </a>
            </div>
          )}
        </Flex>
      </Card>

      {/* Main Workspace Tabs — Zero English Parentheticals */}
      <Tabs.Root value={tab} onValueChange={setTab}>
        <Tabs.List size="2">
          <Tabs.Trigger value="compliance">五平台规范检查与分发</Tabs.Trigger>
          <Tabs.Trigger value="ab_ctr">爆款标题 A/B 点击率预测</Tabs.Trigger>
          <Tabs.Trigger value="accounts">平台账号授权与发布记录</Tabs.Trigger>
        </Tabs.List>

        {/* ===================================================================== */}
        {/* TAB 1: 5-Platform Format Compliance Matrix                            */}
        {/* ===================================================================== */}
        <Tabs.Content value="compliance" style={{ paddingTop: 16 }}>
          <Flex direction="column" gap="3">
            <Card
              size="2"
              style={{
                background: '#FFFFFF',
                border: '1px solid rgba(15, 23, 42, 0.07)',
                borderRadius: 14,
              }}
            >
              <Flex justify="between" align="center" wrap="wrap" gap="2">
                <Flex align="center" gap="2" wrap="wrap">
                  <ShieldCheck size={16} color="#09090B" />
                  <Text size="2" weight="medium" style={{ color: '#09090B' }}>
                    一键扫描五端标题字数上限、封面画幅比例、敏感违禁词与平台专属规范
                  </Text>
                  {allPassed !== null && (
                    <span
                      style={{
                        padding: '2px 9px',
                        borderRadius: 999,
                        fontSize: 11.5,
                        fontWeight: 600,
                        background: allPassed ? '#ECFDF5' : '#FEF3C7',
                        color: allPassed ? '#047857' : '#B45309',
                      }}
                    >
                      {allPassed ? '五平台规范全部通过' : '部分平台存在待微调项'}
                    </span>
                  )}
                </Flex>

                <Flex gap="2" wrap="wrap">
                  <Button
                    size="2"
                    variant="outline"
                    color="gray"
                    type="button"
                    disabled={complianceBusy}
                    onClick={() => void handleValidateAll()}
                  >
                    <ShieldCheck size={14} />
                    开始五平台规范检查
                  </Button>
                  <Button
                    size="2"
                    variant="surface"
                    color="gray"
                    type="button"
                    disabled={complianceBusy}
                    onClick={() => void handleAutofixAll()}
                  >
                    <Wand2 size={14} />
                    自动修正违禁词与字数
                  </Button>
                </Flex>
              </Flex>
            </Card>

            {/* 5-Platform Matrix Cards Grid */}
            <div className="studio-grid-3">
              {FIVE_PLATFORMS.map((plat) => {
                const meta = PLATFORM_META[plat];
                const rep = platformReports[plat];
                const pl = platformPayloads[plat] || {};
                const checks = Array.isArray(rep?.checks) ? rep.checks : [];

                const effectiveTitle =
                  plat === 'wechat_channels'
                    ? String(pl.short_title || channelsShortTitle)
                    : plat === 'xiaohongshu'
                      ? String(
                          pl.title ||
                            channelsShortTitle.slice(0, 20) ||
                            baseTitle.slice(0, meta.maxTitle),
                        )
                      : String(pl.title || baseTitle.slice(0, meta.maxTitle));

                const titleLimit = plat === 'wechat_channels' ? 16 : meta.maxTitle;

                const statusState: 'passed' | 'warn' | 'pending' = !rep
                  ? 'pending'
                  : rep.passed
                    ? 'passed'
                    : 'warn';

                return (
                  <Card
                    key={plat}
                    size="2"
                    style={{
                      background: '#FFFFFF',
                      border: '1px solid rgba(15, 23, 42, 0.07)',
                      borderRadius: 14,
                    }}
                  >
                    <Flex direction="column" gap="3" style={{ height: '100%' }}>
                      {/* Brand Header + Status Pill */}
                      <Flex justify="between" align="center" gap="2">
                        <Flex align="center" gap="2">
                          <span
                            style={{
                              width: 10,
                              height: 10,
                              borderRadius: '50%',
                              backgroundColor: meta.brandColor,
                              boxShadow: `0 0 0 3px ${meta.brandTint}`,
                              flexShrink: 0,
                            }}
                          />
                          <Heading size="3" style={{ fontSize: 15, color: '#09090B' }}>
                            {meta.name}
                          </Heading>
                        </Flex>

                        {statusState === 'passed' ? (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              padding: '2.5px 9px',
                              borderRadius: 999,
                              fontSize: 11.5,
                              fontWeight: 600,
                              background: '#ECFDF5',
                              color: '#047857',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            <CheckCircle2 size={11} />
                            <span>已通过检查</span>
                          </span>
                        ) : statusState === 'warn' ? (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              padding: '2.5px 9px',
                              borderRadius: 999,
                              fontSize: 11.5,
                              fontWeight: 600,
                              background: '#FEF3C7',
                              color: '#B45309',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            <AlertCircle size={11} />
                            <span>需微调</span>
                          </span>
                        ) : (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              padding: '2.5px 9px',
                              borderRadius: 999,
                              fontSize: 11.5,
                              fontWeight: 500,
                              background: '#F1F5F9',
                              color: '#475569',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            待检查
                          </span>
                        )}
                      </Flex>

                      {/* Clear Format Checklist */}
                      <div
                        style={{
                          padding: '9px 11px',
                          borderRadius: 10,
                          background: '#F8FAFC',
                          border: '1px solid rgba(15, 23, 42, 0.05)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 5,
                          fontSize: 12,
                        }}
                      >
                        <Flex justify="between" align="baseline" gap="2">
                          <Text size="1" color="gray" style={{ flexShrink: 0 }}>
                            封面比例
                          </Text>
                          <Text size="1" weight="medium" style={{ color: '#18181B', textAlign: 'right' }}>
                            {meta.ratio}
                          </Text>
                        </Flex>
                        <Flex justify="between" align="baseline" gap="2">
                          <Text size="1" color="gray" style={{ flexShrink: 0 }}>
                            字数要求
                          </Text>
                          <Text size="1" weight="medium" style={{ color: '#18181B', textAlign: 'right' }}>
                            {meta.lengthRule}
                          </Text>
                        </Flex>
                        <Flex justify="between" align="baseline" gap="2">
                          <Text size="1" color="gray" style={{ flexShrink: 0 }}>
                            专属规范
                          </Text>
                          <Text size="1" style={{ color: '#52525B', textAlign: 'right' }}>
                            {meta.exclusiveRule}
                          </Text>
                        </Flex>
                      </div>

                      {/* Effective Title Preview */}
                      <div
                        style={{
                          padding: '8px 10px',
                          borderRadius: 10,
                          background: '#FFFFFF',
                          border: '1px solid rgba(15, 23, 42, 0.07)',
                        }}
                      >
                        <Flex justify="between" align="center" mb="1">
                          <Text size="1" color="gray">
                            {plat === 'wechat_channels' ? '适配短标题' : '适配发布标题'}
                          </Text>
                          <Text
                            size="1"
                            className="studio-mono"
                            style={{
                              color:
                                effectiveTitle.length <= titleLimit ? '#71717A' : '#D97706',
                            }}
                          >
                            {effectiveTitle.length}/{titleLimit} 字
                          </Text>
                        </Flex>
                        <Text
                          size="2"
                          weight="medium"
                          style={{ color: '#09090B', lineHeight: 1.45, display: 'block' }}
                        >
                          {stripEmojis(effectiveTitle)}
                        </Text>
                      </div>

                      {/* Per-item Check Results if Audited */}
                      {checks.length > 0 ? (
                        <Flex direction="column" gap="1">
                          {checks.map((chk: Record<string, any>, idx: number) => (
                            <Flex key={`${chk.rule || idx}`} align="start" gap="2">
                              <Box mt="1" style={{ flexShrink: 0 }}>
                                {chk.passed ? (
                                  <Check size={12} color="#10B981" />
                                ) : (
                                  <AlertCircle size={12} color="#D97706" />
                                )}
                              </Box>
                              <Text
                                size="1"
                                style={{
                                  color: chk.passed ? '#52525B' : '#92400E',
                                  lineHeight: 1.45,
                                }}
                              >
                                {localizeCheckMessage(chk.message)}
                              </Text>
                            </Flex>
                          ))}
                        </Flex>
                      ) : null}

                      <Separator size="4" style={{ marginTop: 'auto' }} />

                      {/* Quick Per-Platform Convenience Actions */}
                      <Flex justify="between" align="center" gap="2" wrap="wrap">
                        <Button
                          size="1"
                          variant="surface"
                          color="gray"
                          type="button"
                          onClick={() => void handleCopyPlatformCopy(plat)}
                        >
                          <Copy size={12} />
                          复制专属标题与简介
                        </Button>

                        <a
                          href={safeUrl(meta.creatorUrl)}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            fontSize: 12,
                            color: '#52525B',
                            textDecoration: 'none',
                            fontWeight: 500,
                          }}
                        >
                          <span>发布后台</span>
                          <ExternalLink size={11} />
                        </a>
                      </Flex>
                    </Flex>
                  </Card>
                );
              })}
            </div>
          </Flex>
        </Tabs.Content>

        {/* ===================================================================== */}
        {/* TAB 2: Viral Title A/B Click-Through Rate Predictor                   */}
        {/* ===================================================================== */}
        <Tabs.Content value="ab_ctr" style={{ paddingTop: 16 }}>
          <div className="studio-split-sidebar">
            {/* Left Control Panel */}
            <Card
              size="2"
              style={{
                background: '#FFFFFF',
                border: '1px solid rgba(15, 23, 42, 0.07)',
                borderRadius: 14,
              }}
            >
              <Flex direction="column" gap="3">
                <Heading size="3" style={{ color: '#09090B' }}>
                  爆款标题测试配置
                </Heading>

                <SegmentedControl.Root value={abMode} onValueChange={setAbMode} size="1">
                  <SegmentedControl.Item value="generate">智能生成多套标题</SegmentedControl.Item>
                  <SegmentedControl.Item value="score">自拟标题对比打分</SegmentedControl.Item>
                </SegmentedControl.Root>

                <Flex direction="column" gap="1">
                  <Text size="1" weight="medium" color="gray">
                    目标发布平台与字数规范
                  </Text>
                  <Select.Root
                    value={abPlatform}
                    onValueChange={(v) => setAbPlatform(v as FivePlatformKey)}
                  >
                    <Select.Trigger />
                    <Select.Content>
                      {FIVE_PLATFORMS.map((p) => (
                        <Select.Item key={p} value={p}>
                          {PLATFORM_META[p].name}（上限{' '}
                          {p === 'wechat_channels' ? '16' : PLATFORM_META[p].maxTitle} 字）
                        </Select.Item>
                      ))}
                    </Select.Content>
                  </Select.Root>
                </Flex>

                <Flex direction="column" gap="1">
                  <Text size="1" weight="medium" color="gray">
                    作品核心选题
                  </Text>
                  <TextField.Root
                    value={abTopic}
                    onChange={(e) => setAbTopic(e.target.value)}
                    placeholder="输入文章或视频想表达的核心话题..."
                  />
                </Flex>

                {abMode === 'generate' ? (
                  <>
                    <Flex direction="column" gap="1">
                      <Text size="1" weight="medium" color="gray">
                        核心亮点数据或读者痛点
                      </Text>
                      <TextArea
                        rows={3}
                        value={abKeyPoints}
                        onChange={(e) => setAbKeyPoints(e.target.value)}
                        placeholder="补充具体省时数字、实测结论或目标受众痛点..."
                      />
                    </Flex>
                    <Button
                      size="2"
                      type="button"
                      disabled={abBusy}
                      onClick={() => void handleGenerateAbTitles()}
                      style={{
                        backgroundColor: '#09090B',
                        color: '#FFFFFF',
                        cursor: 'pointer',
                        fontWeight: 550,
                      }}
                    >
                      <Sparkles size={14} />
                      {abBusy ? '正在生成并预测点击率...' : '生成爆款标题并预测点击率'}
                    </Button>
                  </>
                ) : (
                  <>
                    <Flex direction="column" gap="1">
                      <Text size="1" weight="medium" color="gray">
                        输入备选标题（每行 1 个，支持 2–6 个对比）
                      </Text>
                      <TextArea
                        rows={6}
                        value={customAbLines}
                        onChange={(e) => setCustomAbLines(e.target.value)}
                      />
                    </Flex>
                    <Button
                      size="2"
                      type="button"
                      disabled={abBusy}
                      onClick={() => void handleScoreCustomTitles()}
                      style={{
                        backgroundColor: '#09090B',
                        color: '#FFFFFF',
                        cursor: 'pointer',
                        fontWeight: 550,
                      }}
                    >
                      <Sparkles size={14} />
                      {abBusy ? '正在对比评分...' : '开始预测点击率得分'}
                    </Button>
                  </>
                )}
              </Flex>
            </Card>

            {/* Right 5-Dimension Scored Candidates Grid */}
            <Flex direction="column" gap="3">
              {abRecommendation && (
                <Card
                  size="2"
                  style={{
                    border: '1px solid rgba(16, 185, 129, 0.25)',
                    background: '#ECFDF5',
                    borderRadius: 14,
                  }}
                >
                  <Flex align="center" gap="2">
                    <CheckCircle2 size={15} color="#059669" />
                    <Text size="2" weight="medium" style={{ color: '#065F46' }}>
                      {abRecommendation}
                    </Text>
                  </Flex>
                </Card>
              )}

              {abCandidates.length === 0 ? (
                <Card
                  size="2"
                  style={{
                    background: '#FFFFFF',
                    border: '1px solid rgba(15, 23, 42, 0.07)',
                    borderRadius: 14,
                  }}
                >
                  <Box py="6" style={{ textAlign: 'center' }}>
                    <Text size="2" color="gray">
                      在左侧输入选题点击生成，即可对比「反常识悬念型 / 数字账单型 / 痛点共鸣型 / 硬核实测型」四套标题的预计点击率得分。
                    </Text>
                  </Box>
                </Card>
              ) : (
                <div className="studio-grid-2">
                  {abCandidates.map((cand, idx) => {
                    const dims =
                      cand.dimensions && typeof cand.dimensions === 'object'
                        ? cand.dimensions
                        : cand.breakdown || {};
                    const score = Number(cand.overall_score ?? cand.ctr_score ?? cand.score ?? 80);
                    const estCtr = cand.estimated_ctr_pct;
                    const isWinner = Boolean(cand.is_winner || cand.rank === 1);

                    return (
                      <Card
                        key={`${cand.title}-${idx}`}
                        size="2"
                        style={{
                          background: '#FFFFFF',
                          border: isWinner
                            ? '1.5px solid #09090B'
                            : '1px solid rgba(15, 23, 42, 0.07)',
                          borderRadius: 14,
                        }}
                      >
                        <Flex direction="column" gap="3">
                          <Flex justify="between" align="center" wrap="wrap" gap="1">
                            <Flex gap="1" align="center">
                              {isWinner && (
                                <Badge variant="solid" color="gray" size="1">
                                  推荐首选
                                </Badge>
                              )}
                              <Badge variant="surface" color="gray" size="1">
                                {stripEmojis(
                                  cand.archetype || cand.variant_label || `候选方案 ${idx + 1}`,
                                )}
                              </Badge>
                              {cand.grade && (
                                <Badge variant="soft" color="gray" size="1">
                                  {String(cand.grade)} 级
                                </Badge>
                              )}
                            </Flex>

                            <Flex gap="2" align="center" className="studio-mono">
                              <Text size="2" weight="bold" style={{ color: '#09090B' }}>
                                {score} 分
                              </Text>
                              {estCtr !== undefined && (
                                <Badge variant="soft" color="green" size="1">
                                  预估点击率 {estCtr}%
                                </Badge>
                              )}
                            </Flex>
                          </Flex>

                          <Text size="2" weight="bold" style={{ color: '#09090B', lineHeight: 1.5 }}>
                            {stripEmojis(cand.title)}
                          </Text>

                          {/* 5 Dimension Score Bars */}
                          <Flex direction="column" gap="2">
                            {CTR_DIMENSION_META.map((dm) => {
                              const val = Math.max(
                                0,
                                Math.min(100, Number(dims[dm.key] ?? score)),
                              );
                              return (
                                <Flex key={dm.key} direction="column" gap="1">
                                  <Flex justify="between" align="center">
                                    <Text size="1" color="gray">
                                      {dm.label}
                                    </Text>
                                    <Text size="1" color="gray" className="studio-mono">
                                      {val}
                                    </Text>
                                  </Flex>
                                  <Progress value={val} color="gray" size="1" />
                                </Flex>
                              );
                            })}
                          </Flex>

                          <Flex justify="between" align="center" mt="1">
                            <Text size="1" color="gray" className="studio-mono">
                              共 {cand.char_count ?? String(cand.title || '').length} 字
                            </Text>
                            <Button
                              size="1"
                              variant="outline"
                              color="gray"
                              type="button"
                              onClick={() => handleAdoptCandidateTitle(cand)}
                            >
                              <Check size={12} />
                              使用这个标题
                            </Button>
                          </Flex>
                        </Flex>
                      </Card>
                    );
                  })}
                </div>
              )}
            </Flex>
          </div>
        </Tabs.Content>

        {/* ===================================================================== */}
        {/* TAB 3: Creator Platform Accounts & Publish Archive                    */}
        {/* ===================================================================== */}
        <Tabs.Content value="accounts" style={{ paddingTop: 16 }}>
          <Flex direction="column" gap="4">
            {/* 5 Platform Account Cards */}
            <div className="studio-grid-3">
              {FIVE_PLATFORMS.map((plat) => {
                const meta = PLATFORM_META[plat];
                const acc = accountByPlatform[plat] || {};
                const hasCookie = Boolean(
                  acc.has_cookie || acc.configured || acc.api_configured || acc.cookie_valid,
                );

                return (
                  <Card
                    key={plat}
                    size="2"
                    style={{
                      background: '#FFFFFF',
                      border: '1px solid rgba(15, 23, 42, 0.07)',
                      borderRadius: 14,
                    }}
                  >
                    <Flex direction="column" gap="3">
                      <Flex justify="between" align="center">
                        <Flex align="center" gap="2">
                          <span
                            style={{
                              width: 9,
                              height: 9,
                              borderRadius: '50%',
                              backgroundColor: meta.brandColor,
                              boxShadow: `0 0 0 3px ${meta.brandTint}`,
                            }}
                          />
                          <Heading size="3" style={{ fontSize: 14.5, color: '#09090B' }}>
                            {meta.name}
                          </Heading>
                        </Flex>

                        <div
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            fontSize: 11.5,
                            padding: '2px 8px',
                            borderRadius: 999,
                            background: hasCookie ? '#ECFDF5' : '#F4F4F5',
                            color: hasCookie ? '#047857' : '#52525B',
                            fontWeight: 500,
                          }}
                        >
                          <span
                            style={{
                              width: 6,
                              height: 6,
                              borderRadius: '50%',
                              backgroundColor: hasCookie ? '#10B981' : '#A1A1AA',
                            }}
                          />
                          <span>{hasCookie ? '已授权连接' : '未连接账号'}</span>
                        </div>
                      </Flex>

                      <Text size="1" color="gray">
                        支持桌面端内置窗口一键扫码登录授权，或导入已保存的网页登录凭证文件（.json）。
                      </Text>

                      <Flex gap="2" wrap="wrap">
                        <Button
                          size="1"
                          type="button"
                          onClick={() => void handleCreatorDesktopLogin(plat)}
                          style={{
                            backgroundColor: '#09090B',
                            color: '#FFFFFF',
                            cursor: 'pointer',
                          }}
                        >
                          <LogIn size={12} />
                          扫码登录授权
                        </Button>

                        <Button
                          size="1"
                          variant="outline"
                          color="gray"
                          type="button"
                          onClick={() => {
                            setCookiePlatform(plat);
                            setCookieJsonText('');
                            setCookieDialogOpen(true);
                          }}
                        >
                          <KeyRound size={12} />
                          粘贴登录凭证
                        </Button>

                        <label
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            padding: '0 8px',
                            height: 24,
                            borderRadius: 6,
                            border: '1px solid rgba(15, 23, 42, 0.14)',
                            fontSize: 12,
                            color: '#3F3F46',
                            cursor: 'pointer',
                            background: '#FFFFFF',
                          }}
                        >
                          <Upload size={11} />
                          <span>导入凭证文件</span>
                          <input
                            type="file"
                            accept=".json,application/json"
                            style={{ display: 'none' }}
                            onChange={(e) => void handleUploadCookieFile(plat, e)}
                          />
                        </label>

                        <Button
                          size="1"
                          variant="ghost"
                          color="gray"
                          type="button"
                          disabled={checkingPlat === plat}
                          onClick={() => void handleCheckAccount(plat)}
                        >
                          {checkingPlat === plat ? '检测中...' : '检测状态'}
                        </Button>
                      </Flex>
                    </Flex>
                  </Card>
                );
              })}
            </div>

            {/* Publish Jobs Archive Table */}
            <Card
              size="2"
              style={{
                background: '#FFFFFF',
                border: '1px solid rgba(15, 23, 42, 0.07)',
                borderRadius: 14,
              }}
            >
              <Heading size="3" mb="3" style={{ color: '#09090B' }}>
                历史导出与发布记录（共 {jobs.length} 条）
              </Heading>
              <Table.Root variant="surface" size="1">
                <Table.Header>
                  <Table.Row>
                    <Table.ColumnHeaderCell>批次编号</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>目标平台</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>作品标题</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>发布状态</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>导出时间</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>下载发布包</Table.ColumnHeaderCell>
                  </Table.Row>
                </Table.Header>
                <Table.Body>
                  {jobs.length === 0 ? (
                    <Table.Row>
                      <Table.Cell colSpan={6}>
                        <Text size="2" color="gray">
                          暂无历史发布记录，点击页面右上角「一键导出五平台发布包 (.zip)」即可生成首套多平台发布包。
                        </Text>
                      </Table.Cell>
                    </Table.Row>
                  ) : (
                    jobs.map((job) => {
                      const platKey = String(job.platform || '') as FivePlatformKey;
                      const zipHref = job.bundle_url ? safeUrl(job.bundle_url) : '';
                      const rawStatus = String(job.status || 'packaged').toLowerCase();
                      const statusLabel = JOB_STATUS_LABELS[rawStatus] || '已导出发布包';
                      const isOk =
                        Boolean(job.passed) ||
                        rawStatus === 'packaged' ||
                        rawStatus === 'published' ||
                        rawStatus === 'completed';

                      return (
                        <Table.Row key={String(job.id)}>
                          <Table.Cell className="studio-mono">
                            #{String(job.id)}{' '}
                            {job.batch_id ? (
                              <Text size="1" color="gray">
                                ({String(job.batch_id)})
                              </Text>
                            ) : null}
                          </Table.Cell>
                          <Table.Cell>
                            <Badge variant="surface" color="gray" size="1">
                              {PLATFORM_META[platKey]?.name ||
                                (String(job.platform || '').toLowerCase() === 'all'
                                  ? '五平台全套'
                                  : stripEmojis(job.platform || '五平台全套'))}
                            </Badge>
                          </Table.Cell>
                          <Table.Cell>
                            <Text size="2" weight="medium" style={{ color: '#09090B' }}>
                              {stripEmojis(job.title)}
                            </Text>
                          </Table.Cell>
                          <Table.Cell>
                            <Badge variant="soft" color={isOk ? 'green' : 'amber'} size="1">
                              {statusLabel}
                            </Badge>
                          </Table.Cell>
                          <Table.Cell className="studio-mono">
                            {fmtDate(job.created_at)}
                          </Table.Cell>
                          <Table.Cell>
                            {zipHref && zipHref !== '#' ? (
                              <a
                                href={zipHref}
                                download
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                  fontSize: 12,
                                  color: '#09090B',
                                  fontWeight: 500,
                                  textDecoration: 'none',
                                }}
                              >
                                <Download size={12} />
                                <span>下载发布包 (.zip)</span>
                              </a>
                            ) : (
                              <Text size="1" color="gray">
                                —
                              </Text>
                            )}
                          </Table.Cell>
                        </Table.Row>
                      );
                    })
                  )}
                </Table.Body>
              </Table.Root>
            </Card>
          </Flex>
        </Tabs.Content>
      </Tabs.Root>

      {/* Paste Creator Account Credential JSON Dialog */}
      <Dialog.Root open={cookieDialogOpen} onOpenChange={setCookieDialogOpen}>
        <Dialog.Content maxWidth="540px">
          <Dialog.Title>导入 {PLATFORM_META[cookiePlatform]?.name} 账号登录凭证</Dialog.Title>
          <Dialog.Description size="2" color="gray">
            粘贴从浏览器导出的登录会话凭证（<Code size="1">.json</Code> 格式），仅保存在本地工作台用于辅助自动填稿。
          </Dialog.Description>

          <Flex direction="column" gap="3" mt="3">
            <TextArea
              rows={9}
              className="studio-mono"
              placeholder={'{\n  "cookies": [...],\n  "origins": [...]\n}'}
              value={cookieJsonText}
              onChange={(e) => setCookieJsonText(e.target.value)}
            />
            <Flex justify="end" gap="2">
              <Dialog.Close>
                <Button variant="soft" color="gray" type="button">
                  取消
                </Button>
              </Dialog.Close>
              <Button
                type="button"
                disabled={cookieSaving}
                onClick={() => void handleSaveCookieJson()}
                style={{
                  backgroundColor: '#09090B',
                  color: '#FFFFFF',
                  cursor: 'pointer',
                  fontWeight: 550,
                }}
              >
                {cookieSaving ? '正在保存...' : '保存账号凭证'}
              </Button>
            </Flex>
          </Flex>
        </Dialog.Content>
      </Dialog.Root>
    </section>
  );
}

export default PublisherPage;
