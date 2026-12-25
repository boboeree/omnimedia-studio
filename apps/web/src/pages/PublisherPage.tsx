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
import { api, asList, fmtBytes, fmtDate } from '@/lib/api';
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

const PLATFORM_META: Record<
  FivePlatformKey,
  {
    name: string;
    ratio: string;
    ruleHint: string;
    creatorUrl: string;
    maxTitle: number;
  }
> = {
  wechat_mp: {
    name: '微信公众号',
    ratio: '2.35:1 (900×383)',
    ruleHint: '4-64 字标题 · 100% 内联 CSS · 禁 <script>',
    creatorUrl: 'https://mp.weixin.qq.com/',
    maxTitle: 64,
  },
  xiaohongshu: {
    name: '小红书',
    ratio: '3:4 (1080×1440)',
    ruleHint: '标题严格 ≤20 字 · 3:4 图卡切片 · 2-10 话题',
    creatorUrl: 'https://creator.xiaohongshu.com/publish/publish',
    maxTitle: 20,
  },
  douyin: {
    name: '抖音',
    ratio: '9:16 (720×1280)',
    ruleHint: '标题 ≤30 字 · 9:16 竖屏成片 · 3-5 话题标签',
    creatorUrl: 'https://creator.douyin.com/creator-micro/content/upload',
    maxTitle: 30,
  },
  bilibili: {
    name: '哔哩哔哩 B站',
    ratio: '16:9 (1280×720)',
    ruleHint: '标题 ≤80 字 · 分区 TID · 3-10 标签 · 00:00 章节时间戳',
    creatorUrl: 'https://member.bilibili.com/platform/upload/video/frame',
    maxTitle: 80,
  },
  wechat_channels: {
    name: '微信视频号',
    ratio: '3:4 / 9:16',
    ruleHint: '短标题严格 6-16 字且无特殊标点 · 1-6 话题',
    creatorUrl: 'https://channels.weixin.qq.com/platform/post/create',
    maxTitle: 60,
  },
};

const CTR_DIMENSION_META: Array<{ key: string; label: string }> = [
  { key: 'curiosity', label: '悬念与反差钩子张力' },
  { key: 'specificity', label: '量化数字与实体锚点' },
  { key: 'emotional_resonance', label: '受众身份与痛点共鸣' },
  { key: 'platform_length_safety', label: '目标平台字数安全度' },
  { key: 'anti_clickbait_compliance', label: '反标题党与广告法合规' },
];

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
    '从多源情报去噪、深度排版到多轨短视频合成，一套可落地的实战拆解与避坑清单。',
  );
  const [channelsShortTitle, setChannelsShortTitle] = useState<string>('AI工作流实测日省3小时');
  const [hashtagsInput, setHashtagsInput] = useState<string>('AI工作流, 效率工具, 深度拆解, 自媒体');
  const [bilibiliTid, setBilibiliTid] = useState<string>('231');
  const [bilibiliPartitions, setBilibiliPartitions] = useState<Record<string, string>>({
    '231': '科技 · 计算机技术',
    '230': '科技 · 软件应用',
    '95': '科技 · 数码',
    '208': '知识 · 校园学习',
    '207': '知识 · 财经商业',
  });

  // Compliance Reports & Bundle Output
  const [platformReports, setPlatformReports] = useState<Record<string, Record<string, any>>>({});
  const [platformPayloads, setPlatformPayloads] = useState<Record<string, Record<string, any>>>({});
  const [allPassed, setAllPassed] = useState<boolean | null>(null);
  const [bundleResult, setBundleResult] = useState<Record<string, any> | null>(null);
  const [complianceBusy, setComplianceBusy] = useState<boolean>(false);

  // Title A/B CTR 5-Dimension Predictor State
  const [abMode, setAbMode] = useState<string>('generate');
  const [abPlatform, setAbPlatform] = useState<FivePlatformKey>('wechat_mp');
  const [abTopic, setAbTopic] = useState<string>(
    activeTopic ? stripEmojis(activeTopic) : 'AI 一人自媒体高信噪比内容流水线',
  );
  const [abKeyPoints, setAbKeyPoints] = useState<string>('量化时间成本对比、避坑清单、可复现步骤');
  const [customAbLines, setCustomAbLines] = useState<string>(
    '大家都在追AI工具，实测后我却发现了反常识真相\n算完这笔账：用AI流水线跑通日更，每周省下6小时\n给独立创作者的AI自动化避坑复盘：少走3个月弯路',
  );
  const [abBusy, setAbBusy] = useState<boolean>(false);
  const [abCandidates, setAbCandidates] = useState<Array<Record<string, any>>>([]);
  const [abRecommendation, setAbRecommendation] = useState<string>('');

  // Accounts, Cookie Modal & Publish Jobs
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

  const buildRequestPayload = () => {
    const tags = hashtagsInput
      .split(/[,，#]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const aid = selectedArticleId !== 'none' ? Number(selectedArticleId) : undefined;
    const vid = selectedVideoId !== 'none' ? Number(selectedVideoId) : undefined;

    const cleanTitle = baseTitle.trim() || 'AI 流水线多端合规发布实战';
    const cleanSummary = baseSummary.trim();
    const bilibiliDesc = cleanSummary.includes('00:00')
      ? cleanSummary
      : `${cleanSummary}\n\n章节导航：\n00:00 核心结论\n00:15 方案拆解\n00:35 落地清单`;

    const overrides: Record<string, Record<string, unknown>> = {
      wechat_mp: {
        ...(platformPayloads.wechat_mp || {}),
        title: (platformPayloads.wechat_mp?.title as string) || cleanTitle.slice(0, 64),
        summary: cleanSummary.slice(0, 120),
      },
      xiaohongshu: {
        ...(platformPayloads.xiaohongshu || {}),
        title: (platformPayloads.xiaohongshu?.title as string) || cleanTitle.slice(0, 20),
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
        short_title: channelsShortTitle.trim(),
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
        `已完成五平台规范校验：通过 ${res?.passed_count ?? 0}/${res?.total_count ?? 5} 端`,
      );
    } catch (err) {
      toast.error(`合规校验失败：${err instanceof Error ? err.message : String(err)}`);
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
      toast.success('已自动修复广告法敏感词、字数上限与视频号短标题标点');
    } catch (err) {
      toast.error(`自动修复失败：${err instanceof Error ? err.message : String(err)}`);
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
      toast.success('已生成五端合规发布资源包 .zip');
      await Promise.all([loadAll(), refreshOverview()]);
    } catch (err) {
      toast.error(`打包失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setComplianceBusy(false);
    }
  };

  const handleGenerateAbTitles = async () => {
    const cleanTopic = abTopic.trim() || baseTitle.trim();
    if (!cleanTopic) {
      toast.error('请填写主题或先绑定文章/视频');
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
      toast.success('已生成四原型 A/B 候选标题并完成五维 CTR 评分');
    } catch (err) {
      toast.error(`生成 A/B 标题失败：${err instanceof Error ? err.message : String(err)}`);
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
      toast.error('请至少输入 1 行待评分候选标题');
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
      toast.success(`已完成 ${lines.length} 个候选标题的五维 CTR 预测对比`);
    } catch (err) {
      toast.error(`评分失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setAbBusy(false);
    }
  };

  const handleAdoptCandidateTitle = (cand: Record<string, any>) => {
    const clean = stripEmojis(cand.title || '');
    if (!clean) return;
    if (abPlatform === 'wechat_channels') {
      setChannelsShortTitle(clean.slice(0, 16));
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
    toast.success(`已将「${clean}」采纳至 ${PLATFORM_META[abPlatform].name}`);
  };

  const handleCreatorDesktopLogin = async (platform: FivePlatformKey) => {
    try {
      const res = await getRuntime().openCreatorLogin(platform);
      if (res && !res.fallback) {
        toast.success(`已在桌面端打开 ${PLATFORM_META[platform].name} 创作者登录窗口`);
        await loadAll();
      } else {
        const creatorUrl = PLATFORM_META[platform].creatorUrl;
        if (typeof window !== 'undefined') {
          window.open(safeUrl(creatorUrl), '_blank', 'noopener,noreferrer');
        }
        toast.message(
          `当前为 Web 模式：已打开 ${PLATFORM_META[platform].name} 创作者后台，也可直接导入 Playwright storage_state.json`,
        );
      }
    } catch (err) {
      toast.error(`启动登录失败：${err instanceof Error ? err.message : String(err)}`);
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
      toast.success(`已导入 ${PLATFORM_META[platform].name} Cookie 凭证文件`);
      await loadAll();
    } catch (err) {
      toast.error(`上传 Cookie 失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleSaveCookieJson = async () => {
    if (!cookieJsonText.trim()) {
      toast.error('请粘贴 Playwright storage_state.json 内容');
      return;
    }
    setCookieSaving(true);
    try {
      await api.publish.saveCookieJson(cookiePlatform, cookieJsonText.trim());
      toast.success(`已保存 ${PLATFORM_META[cookiePlatform].name} Cookie JSON`);
      setCookieDialogOpen(false);
      setCookieJsonText('');
      await loadAll();
    } catch (err) {
      toast.error(`保存 Cookie 失败：${err instanceof Error ? err.message : String(err)}`);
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
        toast.success(`${PLATFORM_META[platform].name} Cookie 会话有效`);
      } else {
        toast.message(
          `${PLATFORM_META[platform].name}：${stripEmojis(res?.reason || '未检测到有效 Cookie 文件')}`,
        );
      }
      await loadAll();
    } catch (err) {
      toast.error(`校验失败：${err instanceof Error ? err.message : String(err)}`);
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

  return (
    <section id="view-publisher" className="studio-page" aria-label="多端分发">
      {/* Header */}
      <div className="studio-header">
        <div className="studio-header-main">
          <h1 className="studio-title">
            <Send size={18} strokeWidth={1.75} />
            <span>五平台格式合规、标题 A/B 预测与发布中心</span>
          </h1>
          <p className="studio-subtitle">
            绑定图文与视频成片，执行标题点击率五维评分、五平台规格与广告法合规校验，一键打包标准发布资源 .zip。
          </p>
        </div>

        <Flex gap="2" align="center" wrap="wrap">
          <Button
            size="2"
            variant="outline"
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
            style={{ backgroundColor: '#18181B', color: '#FAFAFA', cursor: 'pointer' }}
          >
            <Archive size={14} />
            {complianceBusy ? '正在打包...' : '打包五端发布资源 .zip'}
          </Button>
        </Flex>
      </div>

      {/* Bound Article & Video Selectors + Master Metadata Bar */}
      <Card size="2" style={{ border: '1px solid #E4E4E7' }}>
        <Flex direction="column" gap="3">
          <div className="studio-grid-2">
            <Flex direction="column" gap="1">
              <Flex align="center" gap="1">
                <FileText size={13} />
                <Text size="1" weight="medium" color="gray">
                  绑定公众号图文主稿 (Article)
                </Text>
              </Flex>
              <Select.Root value={selectedArticleId} onValueChange={handleSelectArticle}>
                <Select.Trigger />
                <Select.Content>
                  <Select.Item value="none">不绑定已有文章（使用下方手动草稿）</Select.Item>
                  {articles.map((a) => (
                    <Select.Item key={String(a.id)} value={String(a.id)}>
                      #{String(a.id)} · {stripEmojis(a.title || a.topic || '未命名专栏')}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select.Root>
            </Flex>

            <Flex direction="column" gap="1">
              <Flex align="center" gap="1">
                <Video size={13} />
                <Text size="1" weight="medium" color="gray">
                  绑定多轨视频工程 (Video Project)
                </Text>
              </Flex>
              <Select.Root value={selectedVideoId} onValueChange={handleSelectVideo}>
                <Select.Trigger />
                <Select.Content>
                  <Select.Item value="none">不绑定已有视频（仅导出文案与清单）</Select.Item>
                  {videos.map((v) => (
                    <Select.Item key={String(v.id)} value={String(v.id)}>
                      #{String(v.id)} · {stripEmojis(v.title || v.topic || '未命名视频')} (
                      {String(v.aspect_ratio || '9:16')})
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select.Root>
            </Flex>
          </div>

          <div className="studio-grid-3">
            <Flex direction="column" gap="1">
              <Text size="1" weight="medium" color="gray">
                通用主标题 ({baseTitle.length} 字)
              </Text>
              <TextField.Root
                value={baseTitle}
                onChange={(e) => setBaseTitle(e.target.value)}
                placeholder="输入分发主标题..."
              />
            </Flex>

            <Flex direction="column" gap="1">
              <Text size="1" weight="medium" color="gray">
                微信视频号短标题 (6-16 字无标点 · 当前 {channelsShortTitle.length} 字)
              </Text>
              <TextField.Root
                value={channelsShortTitle}
                onChange={(e) => setChannelsShortTitle(e.target.value)}
                placeholder="6-16字纯文字短标题"
              />
            </Flex>

            <Flex direction="column" gap="1">
              <Text size="1" weight="medium" color="gray">
                B站投稿分区 (TID) & 话题标签
              </Text>
              <Flex gap="2">
                <Select.Root value={bilibiliTid} onValueChange={setBilibiliTid}>
                  <Select.Trigger style={{ minWidth: 145 }} />
                  <Select.Content>
                    {Object.entries(bilibiliPartitions).map(([tid, pname]) => (
                      <Select.Item key={tid} value={tid}>
                        TID {tid} · {pname}
                      </Select.Item>
                    ))}
                  </Select.Content>
                </Select.Root>
                <TextField.Root
                  style={{ flex: 1 }}
                  value={hashtagsInput}
                  onChange={(e) => setHashtagsInput(e.target.value)}
                  placeholder="逗号分隔话题标签..."
                />
              </Flex>
            </Flex>
          </div>

          <Flex direction="column" gap="1">
            <Text size="1" weight="medium" color="gray">
              摘要简介 / 视频章节描述
            </Text>
            <TextArea
              rows={2}
              value={baseSummary}
              onChange={(e) => setBaseSummary(e.target.value)}
              placeholder="输入五端通用简介或 B站 00:00 章节导航说明..."
            />
          </Flex>

          {/* Bundle Download Banner when packaged */}
          {bundleResult?.bundle_url && (
            <div
              style={{
                padding: '10px 14px',
                borderRadius: 8,
                border: '1px solid #E4E4E7',
                background: '#FAFAFA',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 10,
              }}
            >
              <Flex align="center" gap="2">
                <CheckCircle2 size={16} color="#16A34A" />
                <Text size="2" weight="medium">
                  五端发布资源包已归档 ({String(bundleResult.batch_id || '')} ·{' '}
                  {fmtBytes(bundleResult.bundle_size_bytes)})
                </Text>
                <Text size="1" color="gray">
                  内含各端文案/HTML/封面/字幕与 cli_upload.py 执行器
                </Text>
              </Flex>

              <a
                href={safeUrl(bundleResult.bundle_url)}
                download
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '6px 12px',
                  borderRadius: 6,
                  background: '#18181B',
                  color: '#FAFAFA',
                  fontSize: 12.5,
                  fontWeight: 500,
                  textDecoration: 'none',
                }}
              >
                <Download size={13} />
                下载 .zip 发布包
              </a>
            </div>
          )}
        </Flex>
      </Card>

      {/* Main Workspace Tabs */}
      <Tabs.Root value={tab} onValueChange={setTab}>
        <Tabs.List size="2">
          <Tabs.Trigger value="compliance">五平台合规矩阵校验 (5 Platforms)</Tabs.Trigger>
          <Tabs.Trigger value="ab_ctr">标题 A/B 点击率五维预测器</Tabs.Trigger>
          <Tabs.Trigger value="accounts">
            创作者账号 Cookie 与发布记录 ({jobs.length})
          </Tabs.Trigger>
        </Tabs.List>

        {/* ===================================================================== */}
        {/* TAB 1: 5-Platform Format Compliance Card Grid                         */}
        {/* ===================================================================== */}
        <Tabs.Content value="compliance" style={{ paddingTop: 16 }}>
          <Flex direction="column" gap="3">
            <Card size="2" style={{ border: '1px solid #E4E4E7' }}>
              <Flex justify="between" align="center" wrap="wrap" gap="2">
                <Flex align="center" gap="2">
                  <ShieldCheck size={16} />
                  <Text size="2" weight="medium">
                    广告法极限词、字数红线、画幅比例与平台专属字段合规审计
                  </Text>
                  {allPassed !== null && (
                    <Badge color={allPassed ? 'green' : 'gray'} variant="soft">
                      {allPassed ? '五平台核心文本规范通过' : '存在待补齐素材或格式提示'}
                    </Badge>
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
                    执行五端合规校验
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
                    一键修复违禁词与字数
                  </Button>
                  <Button
                    size="2"
                    type="button"
                    disabled={complianceBusy}
                    onClick={() => void handlePackageBundleZip()}
                    style={{ backgroundColor: '#18181B', color: '#FAFAFA', cursor: 'pointer' }}
                  >
                    <Archive size={14} />
                    打包五端发布资源 .zip
                  </Button>
                </Flex>
              </Flex>
            </Card>

            {/* 5-Platform Compliance Cards Grid */}
            <div className="studio-grid-3">
              {FIVE_PLATFORMS.map((plat) => {
                const meta = PLATFORM_META[plat];
                const rep = platformReports[plat];
                const pl = platformPayloads[plat] || {};
                const checks = Array.isArray(rep?.checks) ? rep.checks : [];
                const effectiveTitle =
                  plat === 'wechat_channels'
                    ? String(pl.short_title || channelsShortTitle)
                    : String(pl.title || baseTitle.slice(0, meta.maxTitle));

                return (
                  <Card key={plat} size="2" style={{ border: '1px solid #E4E4E7' }}>
                    <Flex direction="column" gap="2">
                      <Flex justify="between" align="start" gap="2">
                        <div>
                          <Heading size="3" style={{ fontSize: 14.5 }}>
                            {meta.name}
                          </Heading>
                          <Text size="1" color="gray" className="studio-mono">
                            画幅 {meta.ratio}
                          </Text>
                        </div>

                        {rep ? (
                          <Badge
                            color={rep.passed ? 'green' : 'gray'}
                            variant="soft"
                            size="1"
                          >
                            {rep.passed ? '合规通过' : `${rep.error_count || 0} 项待处理`}
                          </Badge>
                        ) : (
                          <Badge color="gray" variant="surface" size="1">
                            待校验
                          </Badge>
                        )}
                      </Flex>

                      <Text size="1" color="gray">
                        {meta.ruleHint}
                      </Text>

                      <div
                        style={{
                          padding: '6px 8px',
                          borderRadius: 6,
                          background: '#FAFAFA',
                          border: '1px solid #F4F4F5',
                          fontSize: 12,
                          color: '#18181B',
                        }}
                      >
                        <Text size="1" color="gray" as="div">
                          {plat === 'wechat_channels' ? '生效短标题' : '生效标题'} (
                          {effectiveTitle.length} 字)
                        </Text>
                        <Text size="2" weight="medium">
                          {stripEmojis(effectiveTitle)}
                        </Text>
                      </div>

                      <Separator size="4" />

                      {checks.length === 0 ? (
                        <Text size="1" color="gray">
                          点击上方「执行五端合规校验」查看逐项检查明细。
                        </Text>
                      ) : (
                        <Flex direction="column" gap="1">
                          {checks.map((chk: Record<string, any>, idx: number) => (
                            <Flex key={`${chk.rule || idx}`} align="start" gap="2">
                              <Box mt="1" style={{ flexShrink: 0 }}>
                                {chk.passed ? (
                                  <Check size={12} color="#16A34A" />
                                ) : (
                                  <AlertCircle size={12} color="#71717A" />
                                )}
                              </Box>
                              <Text
                                size="1"
                                style={{
                                  color: chk.passed ? '#3F3F46' : '#18181B',
                                  lineHeight: 1.45,
                                }}
                              >
                                {stripEmojis(chk.message)}
                              </Text>
                            </Flex>
                          ))}
                        </Flex>
                      )}
                    </Flex>
                  </Card>
                );
              })}
            </div>
          </Flex>
        </Tabs.Content>

        {/* ===================================================================== */}
        {/* TAB 2: Title A/B CTR 5-Dimension Predictor                            */}
        {/* ===================================================================== */}
        <Tabs.Content value="ab_ctr" style={{ paddingTop: 16 }}>
          <div className="studio-split-sidebar">
            {/* Left Control Panel */}
            <Card size="2" style={{ border: '1px solid #E4E4E7' }}>
              <Flex direction="column" gap="3">
                <Heading size="3">A/B 标题实验配置</Heading>

                <SegmentedControl.Root value={abMode} onValueChange={setAbMode} size="1">
                  <SegmentedControl.Item value="generate">生成四原型标题</SegmentedControl.Item>
                  <SegmentedControl.Item value="score">评测自定义标题</SegmentedControl.Item>
                </SegmentedControl.Root>

                <Flex direction="column" gap="1">
                  <Text size="1" weight="medium" color="gray">
                    目标平台字数与CTR模型
                  </Text>
                  <Select.Root
                    value={abPlatform}
                    onValueChange={(v) => setAbPlatform(v as FivePlatformKey)}
                  >
                    <Select.Trigger />
                    <Select.Content>
                      {FIVE_PLATFORMS.map((p) => (
                        <Select.Item key={p} value={p}>
                          {PLATFORM_META[p].name} (上限{' '}
                          {p === 'wechat_channels' ? '16' : PLATFORM_META[p].maxTitle} 字)
                        </Select.Item>
                      ))}
                    </Select.Content>
                  </Select.Root>
                </Flex>

                <Flex direction="column" gap="1">
                  <Text size="1" weight="medium" color="gray">
                    核心选题
                  </Text>
                  <TextField.Root
                    value={abTopic}
                    onChange={(e) => setAbTopic(e.target.value)}
                    placeholder="输入文章或视频核心主题..."
                  />
                </Flex>

                {abMode === 'generate' ? (
                  <>
                    <Flex direction="column" gap="1">
                      <Text size="1" weight="medium" color="gray">
                        核心数据或痛点锚点
                      </Text>
                      <TextArea
                        rows={3}
                        value={abKeyPoints}
                        onChange={(e) => setAbKeyPoints(e.target.value)}
                        placeholder="补充具体耗时节省、实测结论或读者痛点..."
                      />
                    </Flex>
                    <Button
                      size="2"
                      type="button"
                      disabled={abBusy}
                      onClick={() => void handleGenerateAbTitles()}
                      style={{ backgroundColor: '#18181B', color: '#FAFAFA', cursor: 'pointer' }}
                    >
                      <Sparkles size={14} />
                      {abBusy ? '正在生成与评分...' : '生成并预测四原型 A/B 标题'}
                    </Button>
                  </>
                ) : (
                  <>
                    <Flex direction="column" gap="1">
                      <Text size="1" weight="medium" color="gray">
                        候选标题列表 (每行 1 个，支持 2-6 组对比)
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
                      style={{ backgroundColor: '#18181B', color: '#FAFAFA', cursor: 'pointer' }}
                    >
                      <Sparkles size={14} />
                      {abBusy ? '评分中...' : '执行五维 CTR 预测对比'}
                    </Button>
                  </>
                )}
              </Flex>
            </Card>

            {/* Right 5-Dimension Scored Candidates Grid */}
            <Flex direction="column" gap="3">
              {abRecommendation && (
                <Card size="2" style={{ border: '1px solid #E4E4E7', background: '#FAFAFA' }}>
                  <Flex align="center" gap="2">
                    <CheckCircle2 size={15} color="#16A34A" />
                    <Text size="2" weight="medium">
                      {abRecommendation}
                    </Text>
                  </Flex>
                </Card>
              )}

              {abCandidates.length === 0 ? (
                <Card size="2" style={{ border: '1px solid #E4E4E7' }}>
                  <Box py="6" style={{ textAlign: 'center' }}>
                    <Text size="2" color="gray">
                      点击左侧按钮生成悬念反常识型、数字账单型、身份痛点型、对比实测型 A/B 标题并查看五维 CTR 进度条。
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
                          border: isWinner ? '1.5px solid #18181B' : '1px solid #E4E4E7',
                        }}
                      >
                        <Flex direction="column" gap="3">
                          <Flex justify="between" align="center" wrap="wrap" gap="1">
                            <Flex gap="1" align="center">
                              {isWinner && (
                                <Badge variant="solid" color="gray" size="1">
                                  优选冠军
                                </Badge>
                              )}
                              <Badge variant="surface" color="gray" size="1">
                                {stripEmojis(
                                  cand.archetype || cand.variant_label || `方案 ${idx + 1}`,
                                )}
                              </Badge>
                              {cand.grade && (
                                <Code size="1" color="gray">
                                  Grade {String(cand.grade)}
                                </Code>
                              )}
                            </Flex>

                            <Flex gap="2" align="center" className="studio-mono">
                              <Text size="2" weight="bold">
                                {score} 分
                              </Text>
                              {estCtr !== undefined && (
                                <Badge variant="soft" color="green" size="1">
                                  CTR {estCtr}%
                                </Badge>
                              )}
                            </Flex>
                          </Flex>

                          <Text size="2" weight="medium" style={{ color: '#18181B' }}>
                            {stripEmojis(cand.title)}
                          </Text>

                          {/* 5 Clean Monochrome Progress Bars */}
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
                              {cand.char_count ?? String(cand.title || '').length} 字
                            </Text>
                            <Button
                              size="1"
                              variant="outline"
                              color="gray"
                              type="button"
                              onClick={() => handleAdoptCandidateTitle(cand)}
                            >
                              <Check size={12} />
                              采纳此标题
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
        {/* TAB 3: Creator Accounts (Desktop Cookie Login) & Publish Jobs         */}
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
                  <Card key={plat} size="2" style={{ border: '1px solid #E4E4E7' }}>
                    <Flex direction="column" gap="3">
                      <Flex justify="between" align="center">
                        <Heading size="3" style={{ fontSize: 14.5 }}>
                          {meta.name}
                        </Heading>
                        <div
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            fontSize: 11.5,
                            color: '#18181B',
                          }}
                        >
                          <span
                            style={{
                              width: 6,
                              height: 6,
                              borderRadius: '50%',
                              backgroundColor: hasCookie ? '#16A34A' : '#A1A1AA',
                            }}
                          />
                          <span>{hasCookie ? '凭证已就绪' : '未绑定 Cookie'}</span>
                        </div>
                      </Flex>

                      <Text size="1" color="gray">
                        支持桌面端内置浏览器一键登录捕获 Cookie，或导入 Playwright{' '}
                        <Code size="1">storage_state.json</Code>。
                      </Text>

                      <Flex gap="2" wrap="wrap">
                        <Button
                          size="1"
                          type="button"
                          onClick={() => void handleCreatorDesktopLogin(plat)}
                          style={{ backgroundColor: '#18181B', color: '#FAFAFA', cursor: 'pointer' }}
                        >
                          <LogIn size={12} />
                          桌面端登录授权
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
                          粘贴 JSON
                        </Button>

                        <label
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            padding: '0 8px',
                            height: 24,
                            borderRadius: 4,
                            border: '1px solid #D4D4D8',
                            fontSize: 12,
                            color: '#3F3F46',
                            cursor: 'pointer',
                            background: '#FFFFFF',
                          }}
                        >
                          <Upload size={11} />
                          <span>上传文件</span>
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
                          {checkingPlat === plat ? '校验中...' : '校验'}
                        </Button>
                      </Flex>
                    </Flex>
                  </Card>
                );
              })}
            </div>

            {/* Publish Jobs Archive Table */}
            <Card size="2" style={{ border: '1px solid #E4E4E7' }}>
              <Heading size="3" mb="3">
                五端分发打包归档记录 ({jobs.length})
              </Heading>
              <Table.Root variant="surface" size="1">
                <Table.Header>
                  <Table.Row>
                    <Table.ColumnHeaderCell>ID / 批次</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>平台</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>发布标题</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>状态</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>创建时间</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>发布包</Table.ColumnHeaderCell>
                  </Table.Row>
                </Table.Header>
                <Table.Body>
                  {jobs.length === 0 ? (
                    <Table.Row>
                      <Table.Cell colSpan={6}>
                        <Text size="2" color="gray">
                          暂无分发归档记录，点击右上角「打包五端发布资源 .zip」生成首个发布批次。
                        </Text>
                      </Table.Cell>
                    </Table.Row>
                  ) : (
                    jobs.map((job) => {
                      const platKey = String(job.platform || '') as FivePlatformKey;
                      const zipHref = job.bundle_url ? safeUrl(job.bundle_url) : '';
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
                              {PLATFORM_META[platKey]?.name || stripEmojis(job.platform || '多端')}
                            </Badge>
                          </Table.Cell>
                          <Table.Cell>{stripEmojis(job.title)}</Table.Cell>
                          <Table.Cell>
                            <Badge
                              variant="soft"
                              color={job.passed || job.status === 'packaged' ? 'green' : 'gray'}
                              size="1"
                            >
                              {String(job.status || 'packaged')}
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
                                  color: '#18181B',
                                  textDecoration: 'none',
                                }}
                              >
                                <Download size={12} />
                                <span>下载 .zip</span>
                                <ExternalLink size={10} />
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

      {/* Paste Playwright Cookie JSON Dialog */}
      <Dialog.Root open={cookieDialogOpen} onOpenChange={setCookieDialogOpen}>
        <Dialog.Content maxWidth="540px">
          <Dialog.Title>
            导入 {PLATFORM_META[cookiePlatform]?.name} Playwright Cookie JSON
          </Dialog.Title>
          <Dialog.Description size="2" color="gray">
            粘贴 <Code size="1">playwright codegen --save-storage=state.json</Code> 导出的 JSON
            会话状态。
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
                style={{ backgroundColor: '#18181B', color: '#FAFAFA', cursor: 'pointer' }}
              >
                {cookieSaving ? '保存中...' : '保存 Cookie 凭证'}
              </Button>
            </Flex>
          </Flex>
        </Dialog.Content>
      </Dialog.Root>
    </section>
  );
}

export default PublisherPage;
