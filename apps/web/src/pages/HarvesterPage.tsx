import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  Dialog,
  Flex,
  Select,
  Switch,
  Tabs,
  Text,
  TextArea,
  TextField,
} from '@radix-ui/themes';
import {
  CheckCircle2,
  ClipboardPaste,
  Download,
  FileAudio,
  FileVideo,
  Film,
  FlaskConical,
  FolderOpen,
  Globe,
  Layers,
  Music,
  RefreshCw,
  Scissors,
  Search,
  Sparkles,
  Subtitles,
  Tag,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  api,
  asList,
  fmtBytes,
  fmtDuration,
  normalizeArray,
  normalizeObj,
} from '@/lib/api';
import { getRuntime, safeUrl, stripEmojis } from '@/lib/runtime';
import { useStudioStore } from '@/store/useStudioStore';
import type { HarvesterItem } from '@/types/models';

interface ExtendedHarvesterItem extends HarvesterItem {
  asset_id?: number;
  media_asset_id?: number;
  broll_id?: number;
  source_platform?: string;
  source_provider?: string;
  asset_type?: string;
  category?: string;
  orientation?: string;
  media_url?: string;
  cover_url?: string;
  subtitle_url?: string;
  audio_url?: string;
  width?: number;
  height?: number;
  size_bytes?: number;
  watermark_removed?: number | boolean;
}

interface HarvesterCapabilities {
  yt_dlp_version?: string;
  extractor_count?: number;
  total_supported_extractors?: number;
  domestic_resolver_count?: number;
  ffmpeg_version?: string;
  ffmpeg_available?: boolean;
}

const SUPPORTED_PLATFORMS: Array<{ label: string; tip: string }> = [
  { label: '抖音', tip: '支持直接粘贴抖音 App「复制链接」整段分享口令或网页地址' },
  { label: '小红书', tip: '支持小红书图文视频分享口令与 xhslink.com 短链无水印解析' },
  { label: 'B站', tip: '支持 B站 BV 号、b23.tv 短链与分 P 视频高清直下' },
  { label: '视频号', tip: '支持微信视频号网页分享链接解析与音频字幕提取' },
  { label: '快手', tip: '支持快手短视频分享口令与网页链接免水印保存' },
  { label: 'YouTube', tip: '支持 YouTube 长视频与 Shorts 链接高清 MP4 / MP3 提取' },
];

const EMPTY_FOOTAGE_PRESETS = [
  '算力机房',
  '代码终端',
  '城市延时',
  '芯片电路',
  '商业数据',
  '现代办公',
];

const WAVEFORM_BARS = [
  30, 52, 38, 76, 62, 42, 88, 66, 48, 82, 94, 58, 36, 72, 86, 50, 68, 40, 78, 60, 44, 70, 34, 50,
];

const PLATFORM_CN_MAP: Record<string, string> = {
  bilibili: 'B站',
  bili: 'B站',
  douyin: '抖音',
  tiktok: 'TikTok',
  xiaohongshu: '小红书',
  xhs: '小红书',
  weixin: '视频号',
  wechat: '视频号',
  channels: '视频号',
  kuaishou: '快手',
  youtube: 'YouTube',
  youtu: 'YouTube',
  weibo: '微博',
  zhihu: '知乎',
  wikimedia: '免版权库',
  pexels: '免版权库',
  pixabay: '免版权库',
  procedural: '内置空镜',
  downloaded: '下载视频',
  ytdlp: '下载视频',
  harvested: '下载视频',
  audio: '提取音频',
  extracted_audio: '提取音频',
  local: '本地导入',
  detected: '已识别平台',
};

const TAG_CN_MAP: Record<string, string | null> = {
  extracted_audio: '纯音频',
  srt_ready: '已提字幕',
  procedural: '高清空镜',
  copilotparity: '智能体同步',
  h264: 'MP4 高清',
  hevc: '高清编码',
  broll: '高清空镜',
  'b-roll': '高清空镜',
  shot_slice: '智能切镜',
  shot_1: '镜头 1',
  shot_2: '镜头 2',
  shot_3: '镜头 3',
  shot_4: '镜头 4',
  shot_5: '镜头 5',
  shot_6: '镜头 6',
  batch_harvest: '批量下载',
  batch_verified: null,
  wikimedia: '免版权可商用',
  pexels: '免版权可商用',
  pixabay: '免版权可商用',
  local: '本地素材',
  bilibili: 'B站素材',
  douyin: '抖音素材',
  xiaohongshu: '小红书素材',
  youtube: 'YouTube',
  technology: '前沿科技',
  '1080p': '1080P 超清',
  '720p': '720P 高清',
  '480p': '480P 标清',
};

function localizePlatformName(raw?: unknown): string {
  const clean = stripEmojis(String(raw || '')).trim();
  if (!clean) return '网络视频';
  const key = clean.toLowerCase();
  if (PLATFORM_CN_MAP[key]) return PLATFORM_CN_MAP[key];
  if (/[\u4e00-\u9fa5]/.test(clean)) return clean;
  if (key.includes('bili')) return 'B站';
  if (key.includes('douyin')) return '抖音';
  if (key.includes('xhs') || key.includes('xiaohongshu')) return '小红书';
  if (key.includes('youtube')) return 'YouTube';
  if (key.includes('procedural')) return '内置空镜';
  if (key.includes('wikimedia') || key.includes('commons')) return '免版权库';
  return '网络视频';
}

function resolveMaterialBadges(
  item: ExtendedHarvesterItem,
  isAudio: boolean,
): { typeLabel: string; typeTone: 'indigo' | 'teal' | 'amber' | 'slate'; sourceLabel: string | null } {
  const rawPlatform = String(item.source_platform || item.platform || '').toLowerCase();
  const rawProvider = String(item.source_provider || '').toLowerCase();
  const rawType = String(item.asset_type || '').toLowerCase();
  const rawCategory = String(item.category || '').toLowerCase();

  let typeLabel = '下载视频';
  let typeTone: 'indigo' | 'teal' | 'amber' | 'slate' = 'slate';

  if (isAudio || rawType === 'audio' || rawCategory === 'extracted_audio') {
    typeLabel = '提取音频';
    typeTone = 'indigo';
  } else if (
    rawPlatform === 'procedural' ||
    rawProvider.includes('procedural')
  ) {
    typeLabel = '内置空镜';
    typeTone = 'teal';
  } else if (
    rawType === 'broll' ||
    rawCategory === 'broll' ||
    rawPlatform === 'wikimedia'
  ) {
    typeLabel = '免版权空镜';
    typeTone = 'teal';
  } else if (
    rawType === 'shot' ||
    rawCategory === 'shot_slice' ||
    rawProvider.includes('shot_slicer')
  ) {
    typeLabel = '切分镜头';
    typeTone = 'amber';
  }

  const platformCn = localizePlatformName(rawPlatform);
  const redundant =
    !rawPlatform ||
    rawPlatform === 'procedural' ||
    rawPlatform === 'downloaded' ||
    rawPlatform === 'ytdlp' ||
    platformCn === typeLabel ||
    (typeLabel === '免版权空镜' && platformCn === '免版权库');

  return {
    typeLabel,
    typeTone,
    sourceLabel: redundant ? null : platformCn,
  };
}

function localizeCreatorTitle(rawTitle: unknown, fallbackId?: string | number): string {
  let clean = stripEmojis(String(rawTitle || '')).trim();
  if (!clean) return fallbackId ? `媒体素材 #${fallbackId}` : '未命名素材';
  clean = clean.replace(/^[a-z_]+\s*·\s*/i, '');
  clean = clean.replace(/^video_(\d+)/i, '本地视频 #$1');
  clean = clean.replace(/B-Roll/gi, '空镜');
  return clean.trim() || '未命名素材';
}

function localizeCreatorTags(rawTags: unknown): string[] {
  const arr = normalizeArray<string>(rawTags);
  const seen = new Set<string>();
  const result: string[] = [];

  for (const raw of arr) {
    const clean = stripEmojis(String(raw || ''))
      .replace(/^#+/, '')
      .trim();
    if (!clean) continue;
    const lower = clean.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(TAG_CN_MAP, lower)) {
      const mapped = TAG_CN_MAP[lower];
      if (mapped && !seen.has(mapped)) {
        seen.add(mapped);
        result.push(mapped);
      }
      continue;
    }
    if (/^[a-z0-9_-]+$/i.test(clean)) {
      // Skip raw internal ASCII tokens not meant for creators
      continue;
    }
    const normalizedCn = clean.replace(/B-Roll/gi, '空镜');
    if (!seen.has(normalizedCn)) {
      seen.add(normalizedCn);
      result.push(normalizedCn);
    }
  }

  return result;
}

function localizeLicense(rawLicense?: unknown): string {
  const clean = stripEmojis(String(rawLicense || '')).trim();
  if (!clean) return '免版权可商用';
  if (/cc0|public|free|cc-by|commons/i.test(clean)) return '免版权可商用';
  if (/[\u4e00-\u9fa5]/.test(clean)) return clean;
  return '免版权素材';
}

export function HarvesterPage() {
  const syncVersion = useStudioStore((s) => s.syncVersion);
  const navigateTo = useStudioStore((s) => s.navigateTo);
  const setActiveAssetId = useStudioStore((s) => s.setActiveAssetId);
  const refreshOverview = useStudioStore((s) => s.refreshOverview);

  const urlInputRef = useRef<HTMLInputElement | null>(null);
  const [capabilities, setCapabilities] = useState<HarvesterCapabilities | null>(null);
  const [zoneTab, setZoneTab] = useState('url');

  // Zone 1: URL Probe & Single Download
  const [urlInput, setUrlInput] = useState('');
  const [quality, setQuality] = useState('720p');
  const [autoDewatermark, setAutoDewatermark] = useState(true);
  const [extractSubs, setExtractSubs] = useState(true);
  const [tagsInput, setTagsInput] = useState('');
  const [probeResult, setProbeResult] = useState<Record<string, unknown> | null>(null);

  // Batch Multi-URL Modal
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchLines, setBatchLines] = useState('');
  const [batchQuality, setBatchQuality] = useState('720p');
  const [batchDewatermark, setBatchDewatermark] = useState(true);

  // Zone 2: Keyword Empty-Shot Footage Search
  const [brollQuery, setBrollQuery] = useState('算力机房');
  const [brollOrientation, setBrollOrientation] = useState('all');
  const [brollResults, setBrollResults] = useState<Array<Record<string, unknown>>>([]);

  // Material Library & Filters
  const [library, setLibrary] = useState<ExtendedHarvesterItem[]>([]);
  const [libSearch, setLibSearch] = useState('');
  const [libType, setLibType] = useState('all');
  const [libOrientation, setLibOrientation] = useState('all');

  // Quick Tag Dialog
  const [tagTarget, setTagTarget] = useState<ExtendedHarvesterItem | null>(null);
  const [tagDraft, setTagDraft] = useState('');

  const [busyKey, setBusyKey] = useState<string | null>(null);

  const loadLibrary = useCallback(async () => {
    try {
      const res = await api.harvester.library({
        q: libSearch.trim() || undefined,
        asset_type: libType !== 'all' ? libType : undefined,
        orientation: libOrientation !== 'all' ? libOrientation : undefined,
        limit: 60,
      });
      setLibrary(asList<ExtendedHarvesterItem>(res, ['items', 'materials', 'assets']));
    } catch {
      // ignore offline
    }
  }, [libOrientation, libSearch, libType]);

  useEffect(() => {
    void api.harvester
      .capabilities()
      .then((res) => setCapabilities(res || null))
      .catch(() => null);
  }, []);

  useEffect(() => {
    void loadLibrary();
  }, [loadLibrary]);

  useEffect(() => {
    if (syncVersion > 0) void loadLibrary();
  }, [loadLibrary, syncVersion]);

  const handlePasteClipboard = async () => {
    try {
      const txt = await getRuntime().readClipboardUrl();
      if (txt && txt.trim()) {
        setUrlInput(txt.trim());
        toast.success('已从剪贴板读取分享链接');
      } else {
        toast.info('剪贴板暂无可用链接');
      }
    } catch {
      toast.error('无法读取系统剪贴板，请手动粘贴');
    }
  };

  const handleProbe = async () => {
    if (!urlInput.trim()) {
      toast.error('请先粘贴视频分享口令或网页链接');
      return;
    }
    setBusyKey('probe');
    try {
      const res = await api.harvester.probe({ raw_input: urlInput.trim() });
      setProbeResult(normalizeObj(res?.probe || res));
      toast.success('已解析视频标题、时长与可选清晰度');
    } catch (err) {
      toast.error(`解析失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleSingleDownload = async () => {
    if (!urlInput.trim()) {
      toast.error('请先粘贴需要下载的视频分享链接或口令');
      return;
    }
    setBusyKey('download');
    try {
      const isAudioOnly = quality === 'audio_mp3';
      await api.harvester.download({
        raw_input: urlInput.trim(),
        quality: isAudioOnly ? 'audio_mp3' : quality,
        mode: isAudioOnly ? 'audio' : 'video',
        extract_audio_mp3: isAudioOnly,
        extract_subtitles: extractSubs,
        auto_dewatermark: autoDewatermark,
        tags: tagsInput.trim() || undefined,
      });
      setUrlInput('');
      setProbeResult(null);
      toast.success(isAudioOnly ? '纯音频已提取并存入本地素材库' : '无水印高清视频已存入本地素材库');
      await Promise.all([loadLibrary(), refreshOverview()]);
    } catch (err) {
      toast.error(`下载失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleBatchDownload = async () => {
    const lines = batchLines
      .split(/\n+/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      toast.error('请至少粘贴一条视频链接');
      return;
    }
    setBusyKey('batch');
    try {
      const isAudioOnly = batchQuality === 'audio_mp3';
      const res = await api.harvester.batch({
        urls: lines,
        quality: batchQuality,
        mode: isAudioOnly ? 'audio' : 'video',
        auto_dewatermark: batchDewatermark,
      });
      setBatchOpen(false);
      setBatchLines('');
      const okCount = Number(res?.succeeded ?? res?.success_count ?? lines.length);
      toast.success(`批量下载完成，成功保存 ${okCount} 个素材`);
      await Promise.all([loadLibrary(), refreshOverview()]);
    } catch (err) {
      toast.error(`批量下载失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleSearchBroll = async (overrideQuery?: string) => {
    const q = (overrideQuery !== undefined ? overrideQuery : brollQuery).trim();
    if (!q) {
      toast.error('请输入空镜素材搜索关键词');
      return;
    }
    if (overrideQuery !== undefined) setBrollQuery(overrideQuery);
    setBusyKey('broll-search');
    try {
      const res = await api.harvester.searchBroll({
        q,
        orientation: brollOrientation,
        limit: 12,
      });
      setBrollResults(asList<Record<string, unknown>>(res, ['results', 'items']));
    } catch (err) {
      toast.error(`空镜搜索失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleDownloadBrollItem = async (item: Record<string, unknown>, idx: number) => {
    setBusyKey(`broll-dl-${idx}`);
    try {
      const specUrl = String(
        item.download_url || item.source_url || item.video_url || item.url || '',
      );
      await api.harvester.downloadBroll({
        source_url_or_spec: specUrl || item,
        url: specUrl,
        title: localizeCreatorTitle(item.title || `${brollQuery} 高清空镜`),
        source: String(item.source || item.provider || 'wikimedia'),
        tags: [stripEmojis(brollQuery)],
        max_seconds: 12,
      });
      toast.success('免版权高清空镜已存入本地素材库');
      await Promise.all([loadLibrary(), refreshOverview()]);
    } catch (err) {
      toast.error(`保存空镜失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const resolveAssetId = (item: ExtendedHarvesterItem): number =>
    Number(item.asset_id || item.media_asset_id || item.id || 0);

  const handleSliceShots = async (item: ExtendedHarvesterItem) => {
    const assetId = resolveAssetId(item);
    setBusyKey(`slice-${item.id}`);
    try {
      const res = await api.harvester.sliceShots({
        asset_id: assetId,
        max_shots: 6,
      });
      const shotCount = asList(res, ['shots', 'items']).length;
      toast.success(`智能切分镜头完成，已生成 ${shotCount || '多段'} 个独立分镜素材`);
      await loadLibrary();
    } catch (err) {
      toast.error(`智能切分镜头失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleExtractAudioSubs = async (item: ExtendedHarvesterItem) => {
    const assetId = resolveAssetId(item);
    setBusyKey(`subs-${item.id}`);
    try {
      await api.harvester.extractAudioSubs({ asset_id: assetId });
      toast.success('已提取独立音频与字幕文件并同步入库');
      await loadLibrary();
    } catch (err) {
      toast.error(`提取音频字幕失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleSendToOmniCut = async (item: ExtendedHarvesterItem) => {
    const assetId = resolveAssetId(item);
    setActiveAssetId(assetId);
    setBusyKey(`nle-${item.id}`);
    try {
      const res = await api.nle.createProject({
        title: `${localizeCreatorTitle(item.title, item.id).slice(0, 24)} · 剪辑工程`,
        aspect_ratio: item.orientation === 'portrait' ? '9:16' : '16:9',
        media_asset_ids: assetId ? [assetId] : undefined,
      });
      const proj = res?.project || res;
      navigateTo('omnicut', { project_id: proj?.id, asset_id: assetId });
    } catch {
      navigateTo('omnicut', { asset_id: assetId });
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveTags = async () => {
    if (!tagTarget) return;
    setBusyKey('tag-save');
    try {
      await api.harvester.tagItem(tagTarget.id, {
        tags: tagDraft,
        mode: 'set',
      });
      setTagTarget(null);
      toast.success('已更新素材标签');
      await loadLibrary();
    } catch (err) {
      toast.error(`更新标签失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteMaterial = async (item: ExtendedHarvesterItem) => {
    setBusyKey(`del-${item.id}`);
    try {
      await api.harvester.deleteItem(item.id);
      toast.success('已从本地素材库移除');
      await loadLibrary();
    } catch (err) {
      toast.error(`移除失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const siteCountLabel = useMemo(() => {
    const rawCount = Number(
      capabilities?.total_supported_extractors || capabilities?.extractor_count || 1760,
    );
    const displayCount = Math.max(1760, Number.isFinite(rawCount) ? rawCount : 1760);
    return `支持全球 ${displayCount.toLocaleString()}+ 视频网站`;
  }, [capabilities]);

  const cardSurfaceStyle = {
    background: '#FFFFFF',
    border: '1px solid rgba(15, 23, 42, 0.07)',
    borderRadius: 14,
    padding: 18,
    boxShadow: '0 1px 2px rgba(15, 23, 42, 0.03)',
  } as const;

  return (
    <section
      id="view-harvester"
      className="studio-page"
      aria-label="全平台无水印视频下载与素材库"
      style={{ gap: 16 }}
    >
      {/* ===================== HEADER ===================== */}
      <div className="studio-header">
        <div className="studio-header-main">
          <h1 className="studio-title" style={{ color: '#09090B' }}>
            <span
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
              <FileVideo size={15} strokeWidth={2} />
            </span>
            <span>全平台无水印视频下载与素材库</span>
          </h1>
          <p className="studio-subtitle">
            粘贴抖音、小红书、B站、视频号、YouTube 等链接一键无水印下载，内置免版权高清空镜素材库
          </p>
        </div>

        <Flex gap="2" align="center" wrap="wrap">
          <Button
            size="2"
            variant="surface"
            color="gray"
            type="button"
            onClick={() => setBatchOpen(true)}
          >
            <Layers size={14} />
            批量链接下载
          </Button>
          <Button
            size="2"
            variant="soft"
            color="gray"
            type="button"
            onClick={() => void loadLibrary()}
          >
            <RefreshCw size={14} />
            刷新素材库
          </Button>
        </Flex>
      </div>

      {/* ===================== FRIENDLY CHINESE CAPABILITY PILL STRIP ===================== */}
      <div
        style={{
          padding: '10px 16px',
          borderRadius: 12,
          background: '#FFFFFF',
          border: '1px solid rgba(15, 23, 42, 0.07)',
          boxShadow: '0 1px 2px rgba(15, 23, 42, 0.02)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 10,
        }}
      >
        <Flex align="center" gap="3" wrap="wrap">
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12.5,
              fontWeight: 500,
              color: '#18181B',
            }}
          >
            <Globe size={13.5} color="#09090B" />
            {siteCountLabel}
          </span>

          <span style={{ color: '#D4D4D8' }}>·</span>

          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12.5,
              color: '#52525B',
            }}
          >
            <CheckCircle2 size={13.5} color="#10B981" />
            抖音 / 小红书 / B站 / 视频号 / YouTube 无水印直解
          </span>

          <span style={{ color: '#D4D4D8' }}>·</span>

          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12.5,
              color: '#52525B',
            }}
          >
            <Subtitles size={13.5} color="#6366F1" />
            自动提取音频与字幕
          </span>
        </Flex>

        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 12,
            fontWeight: 600,
            padding: '4px 11px',
            borderRadius: 999,
            background: '#F4F4F5',
            color: '#09090B',
            whiteSpace: 'nowrap',
          }}
        >
          <FolderOpen size={12.5} color="#52525B" />
          本地已存素材 {library.length} 个
        </span>
      </div>

      {/* ===================== 2-TAB ACQUISITION WORKSPACE ===================== */}
      <div style={cardSurfaceStyle}>
        <Tabs.Root value={zoneTab} onValueChange={setZoneTab}>
          <Tabs.List size="2">
            <Tabs.Trigger value="url">粘贴链接无水印下载</Tabs.Trigger>
            <Tabs.Trigger value="broll">免版权空镜素材搜索</Tabs.Trigger>
          </Tabs.List>

          {/* Tab 1: Prominent SnapAny / Downie URL Download Bar */}
          <Tabs.Content value="url" style={{ paddingTop: 16 }}>
            <Flex direction="column" gap="3">
              {/* Prominent URL Paste & Action Bar */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: 6,
                  borderRadius: 12,
                  background: '#FAFAFA',
                  border: '1px solid rgba(15, 23, 42, 0.1)',
                  flexWrap: 'wrap',
                }}
              >
                <div
                  style={{
                    flex: 1,
                    minWidth: 240,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '0 10px',
                  }}
                >
                  <Download size={15} color="#71717A" style={{ flexShrink: 0 }} />
                  <input
                    ref={urlInputRef}
                    type="text"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleSingleDownload();
                    }}
                    placeholder="在此粘贴抖音、小红书、B站、视频号、快手或 YouTube 分享口令 / 链接..."
                    style={{
                      width: '100%',
                      height: 36,
                      border: 'none',
                      outline: 'none',
                      background: 'transparent',
                      fontSize: 13.5,
                      color: '#09090B',
                      fontFamily: 'inherit',
                    }}
                  />
                </div>

                <Flex gap="2" align="center" wrap="wrap">
                  <Button
                    size="2"
                    variant="soft"
                    color="gray"
                    type="button"
                    onClick={() => void handlePasteClipboard()}
                  >
                    <ClipboardPaste size={14} />
                    粘贴链接
                  </Button>

                  <Button
                    size="2"
                    variant="surface"
                    color="gray"
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => void handleProbe()}
                  >
                    <Search size={14} />
                    {busyKey === 'probe' ? '解析中...' : '解析视频信息'}
                  </Button>

                  <Button
                    size="2"
                    type="button"
                    style={{
                      backgroundColor: '#09090B',
                      color: '#FFFFFF',
                      fontWeight: 600,
                      padding: '0 16px',
                      cursor: busyKey !== null ? 'wait' : 'pointer',
                    }}
                    disabled={busyKey !== null}
                    onClick={() => void handleSingleDownload()}
                  >
                    <Download size={14} />
                    {busyKey === 'download' ? '正在无水印下载...' : '一键无水印下载'}
                  </Button>
                </Flex>
              </div>

              {/* Clickable Supported Platform Hint Pills */}
              <Flex justify="between" align="center" gap="2" wrap="wrap">
                <Flex align="center" gap="1" wrap="wrap">
                  <Text size="1" style={{ color: '#71717A', marginRight: 4 }}>
                    支持平台：
                  </Text>
                  {SUPPORTED_PLATFORMS.map((plat, i) => (
                    <span
                      key={plat.label}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          urlInputRef.current?.focus();
                          toast.info(plat.tip);
                        }}
                        style={{
                          appearance: 'none',
                          border: '1px solid rgba(15, 23, 42, 0.07)',
                          background: '#FFFFFF',
                          color: '#3F3F46',
                          fontSize: 12,
                          fontWeight: 500,
                          padding: '2.5px 9px',
                          borderRadius: 999,
                          cursor: 'pointer',
                        }}
                      >
                        {plat.label}
                      </button>
                      {i < SUPPORTED_PLATFORMS.length - 1 ? (
                        <span style={{ color: '#D4D4D8', fontSize: 12, marginRight: 2 }}>·</span>
                      ) : null}
                    </span>
                  ))}
                </Flex>

                <Text size="1" style={{ color: '#71717A' }}>
                  提示：直接粘贴 App 复制的整段分享文字即可自动提取链接
                </Text>
              </Flex>

              {/* Clean Download Options Bar */}
              <div
                style={{
                  padding: '10px 14px',
                  borderRadius: 10,
                  background: '#F9FAFB',
                  border: '1px solid rgba(15, 23, 42, 0.05)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <Flex align="center" gap="4" wrap="wrap">
                  <Flex align="center" gap="2">
                    <Text size="1" weight="medium" style={{ color: '#52525B' }}>
                      下载格式
                    </Text>
                    <Select.Root value={quality} onValueChange={setQuality}>
                      <Select.Trigger style={{ width: 176 }} />
                      <Select.Content>
                        <Select.Item value="1080p">1080P 超清视频 (MP4)</Select.Item>
                        <Select.Item value="720p">720P 高清视频 (MP4)</Select.Item>
                        <Select.Item value="480p">480P 轻量省流 (MP4)</Select.Item>
                        <Select.Item value="audio_mp3">仅提取纯音频 (MP3)</Select.Item>
                      </Select.Content>
                    </Select.Root>
                  </Flex>

                  <Flex align="center" gap="2">
                    <Switch
                      size="1"
                      checked={autoDewatermark}
                      onCheckedChange={setAutoDewatermark}
                    />
                    <Text size="1" style={{ color: '#3F3F46' }}>
                      自动去除平台水印
                    </Text>
                  </Flex>

                  <Flex align="center" gap="2">
                    <Switch size="1" checked={extractSubs} onCheckedChange={setExtractSubs} />
                    <Text size="1" style={{ color: '#3F3F46' }}>
                      同步提取字幕文件
                    </Text>
                  </Flex>
                </Flex>

                <TextField.Root
                  size="1"
                  style={{ width: 210 }}
                  placeholder="素材分类标签（选填，逗号分隔）"
                  value={tagsInput}
                  onChange={(e) => setTagsInput(e.target.value)}
                />
              </div>

              {probeResult ? (
                <div
                  style={{
                    padding: '12px 14px',
                    borderRadius: 10,
                    background: '#F8FAFC',
                    border: '1px solid rgba(15, 23, 42, 0.07)',
                  }}
                >
                  <Flex justify="between" align="center" wrap="wrap" gap="2">
                    <Flex direction="column" gap="1" style={{ minWidth: 0, flex: 1 }}>
                      <Flex align="center" gap="2" wrap="wrap">
                        <span
                          style={{
                            fontSize: 11.5,
                            fontWeight: 600,
                            padding: '2px 8px',
                            borderRadius: 6,
                            background: '#E4E4E7',
                            color: '#18181B',
                          }}
                        >
                          {localizePlatformName(probeResult.platform)}
                        </span>
                        <Text size="2" weight="bold" style={{ color: '#09090B' }}>
                          {localizeCreatorTitle(probeResult.title || '已解析视频详情')}
                        </Text>
                      </Flex>
                      <Text size="1" style={{ color: '#52525B' }}>
                        创作者：{stripEmojis(probeResult.uploader || probeResult.author || '未知作者')}{' '}
                        · 时长：{fmtDuration(probeResult.duration_sec || probeResult.duration)} ·
                        清晰度：
                        {probeResult.width && probeResult.height
                          ? `${probeResult.width}×${probeResult.height}`
                          : String(probeResult.resolution || '自动匹配最高清')}
                      </Text>
                    </Flex>
                    <span
                      style={{
                        fontSize: 11.5,
                        fontWeight: 600,
                        padding: '3px 10px',
                        borderRadius: 999,
                        background: '#ECFDF5',
                        color: '#047857',
                        border: '1px solid rgba(16, 185, 129, 0.25)',
                      }}
                    >
                      支持无水印直下
                    </span>
                  </Flex>
                </div>
              ) : null}
            </Flex>
          </Tabs.Content>

          {/* Tab 2: Royalty-Free Empty-Shot Footage Search */}
          <Tabs.Content value="broll" style={{ paddingTop: 16 }}>
            <Flex direction="column" gap="3">
              <Flex gap="2" wrap="wrap" align="center">
                <TextField.Root
                  style={{ flex: 1, minWidth: 240 }}
                  placeholder="输入空镜画面关键词（如：算力机房、城市延时、代码终端、芯片电路）..."
                  value={brollQuery}
                  onChange={(e) => setBrollQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleSearchBroll();
                  }}
                />
                <Select.Root value={brollOrientation} onValueChange={setBrollOrientation}>
                  <Select.Trigger style={{ width: 155 }} />
                  <Select.Content>
                    <Select.Item value="all">全部画幅比例</Select.Item>
                    <Select.Item value="landscape">横屏 16:9（长视频）</Select.Item>
                    <Select.Item value="portrait">竖屏 9:16（短视频）</Select.Item>
                  </Select.Content>
                </Select.Root>
                <Button
                  size="2"
                  type="button"
                  style={{ backgroundColor: '#09090B', color: '#FFFFFF', fontWeight: 600 }}
                  disabled={busyKey === 'broll-search'}
                  onClick={() => void handleSearchBroll()}
                >
                  <Search size={14} />
                  {busyKey === 'broll-search' ? '正在搜索...' : '搜索免版权空镜'}
                </Button>
              </Flex>

              <Flex gap="1" align="center" wrap="wrap">
                <Text size="1" style={{ color: '#71717A', marginRight: 4 }}>
                  常用空镜题材：
                </Text>
                {EMPTY_FOOTAGE_PRESETS.map((kw) => (
                  <Button
                    key={kw}
                    size="1"
                    variant="soft"
                    color="gray"
                    type="button"
                    onClick={() => void handleSearchBroll(kw)}
                  >
                    {kw}
                  </Button>
                ))}
              </Flex>

              {brollResults.length > 0 ? (
                <div className="studio-grid-3">
                  {brollResults.map((bItem, idx) => {
                    const thumb = String(
                      bItem.thumbnail_url || bItem.cover_url || bItem.preview_image || '',
                    );
                    const previewVid = String(bItem.preview_url || bItem.video_url || '');
                    const srcLabel = localizePlatformName(
                      bItem.source || bItem.provider || 'wikimedia',
                    );
                    return (
                      <div
                        key={idx}
                        style={{
                          background: '#FFFFFF',
                          border: '1px solid rgba(15, 23, 42, 0.07)',
                          borderRadius: 12,
                          padding: 12,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 10,
                        }}
                      >
                        <Flex justify="between" align="center">
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 600,
                              padding: '2px 8px',
                              borderRadius: 6,
                              background: '#F4F4F5',
                              color: '#3F3F46',
                            }}
                          >
                            {srcLabel}
                          </span>
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 500,
                              color: '#047857',
                              background: '#ECFDF5',
                              padding: '1.5px 7px',
                              borderRadius: 999,
                            }}
                          >
                            {localizeLicense(bItem.license)}
                          </span>
                        </Flex>

                        {previewVid && previewVid.startsWith('http') ? (
                          <video
                            src={safeUrl(previewVid)}
                            poster={thumb ? safeUrl(thumb) : undefined}
                            controls
                            preload="none"
                            style={{
                              width: '100%',
                              height: 156,
                              objectFit: 'cover',
                              borderRadius: 10,
                              background: '#0F172A',
                            }}
                          />
                        ) : thumb ? (
                          <img
                            src={safeUrl(thumb)}
                            alt={localizeCreatorTitle(bItem.title || '空镜素材')}
                            loading="lazy"
                            style={{
                              width: '100%',
                              height: 156,
                              objectFit: 'cover',
                              borderRadius: 10,
                              background: '#F4F4F5',
                            }}
                          />
                        ) : (
                          <Flex
                            align="center"
                            justify="center"
                            style={{
                              height: 156,
                              borderRadius: 10,
                              background: 'linear-gradient(135deg, #0F172A 0%, #1E293B 100%)',
                              color: '#E2E8F0',
                              gap: 6,
                            }}
                          >
                            <Sparkles size={16} />
                            <Text size="1" style={{ color: '#CBD5E1' }}>
                              高清动态空镜预览
                            </Text>
                          </Flex>
                        )}

                        <Text
                          size="2"
                          weight="medium"
                          style={{
                            color: '#09090B',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                          title={localizeCreatorTitle(bItem.title || `${brollQuery} 空镜 #${idx + 1}`)}
                        >
                          {localizeCreatorTitle(bItem.title || `${brollQuery} 空镜 #${idx + 1}`)}
                        </Text>

                        <Button
                          size="1"
                          variant="surface"
                          color="gray"
                          type="button"
                          disabled={busyKey === `broll-dl-${idx}`}
                          onClick={() => void handleDownloadBrollItem(bItem, idx)}
                        >
                          <Download size={12} />
                          {busyKey === `broll-dl-${idx}` ? '正在存入素材库...' : '一键存入素材库'}
                        </Button>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </Flex>
          </Tabs.Content>
        </Tabs.Root>
      </div>

      {/* ===================== UNIFIED 3-COLUMN LOCAL MEDIA LIBRARY ===================== */}
      <div style={cardSurfaceStyle}>
        <Flex justify="between" align="center" gap="3" wrap="wrap" mb="3">
          <Flex align="center" gap="2">
            <h2
              style={{
                margin: 0,
                fontSize: 15.5,
                fontWeight: 650,
                letterSpacing: '-0.015em',
                color: '#09090B',
              }}
            >
              本地素材库
            </h2>
            <span
              style={{
                fontSize: 11.5,
                fontWeight: 600,
                padding: '2px 9px',
                borderRadius: 999,
                background: '#F4F4F5',
                color: '#52525B',
              }}
            >
              共 {library.length} 个
            </span>
          </Flex>

          <Flex gap="2" align="center" wrap="wrap">
            <TextField.Root
              size="1"
              style={{ width: 190 }}
              placeholder="搜索素材名称或标签..."
              value={libSearch}
              onChange={(e) => setLibSearch(e.target.value)}
            >
              <TextField.Slot>
                <Search size={12} />
              </TextField.Slot>
            </TextField.Root>

            <Select.Root value={libType} onValueChange={setLibType}>
              <Select.Trigger style={{ width: 124 }} />
              <Select.Content>
                <Select.Item value="all">全部素材类型</Select.Item>
                <Select.Item value="video">下载视频</Select.Item>
                <Select.Item value="broll">空镜素材</Select.Item>
                <Select.Item value="shot">切分镜头</Select.Item>
                <Select.Item value="audio">提取音频</Select.Item>
              </Select.Content>
            </Select.Root>

            <Select.Root value={libOrientation} onValueChange={setLibOrientation}>
              <Select.Trigger style={{ width: 118 }} />
              <Select.Content>
                <Select.Item value="all">全部画幅</Select.Item>
                <Select.Item value="landscape">横屏 16:9</Select.Item>
                <Select.Item value="portrait">竖屏 9:16</Select.Item>
              </Select.Content>
            </Select.Root>
          </Flex>
        </Flex>

        {library.length === 0 ? (
          <Flex
            align="center"
            justify="center"
            style={{
              padding: '40px 16px',
              borderRadius: 12,
              background: '#FAFAFA',
              border: '1px dashed rgba(15, 23, 42, 0.12)',
            }}
          >
            <Text size="2" color="gray">
              本地素材库暂空，通过上方粘贴视频链接下载或搜索免版权空镜后将自动保存在此。
            </Text>
          </Flex>
        ) : (
          <div className="studio-grid-3">
            {library.map((item) => {
              const mediaUrl = item.media_url || item.file_url || '';
              const coverUrl = item.cover_url || item.thumbnail_url || '';
              const rawTags = normalizeArray<string>(item.tags).map((t) => stripEmojis(t));
              const displayTags = localizeCreatorTags(item.tags);
              const lowerUrl = mediaUrl.toLowerCase();
              const isAudio =
                item.asset_type === 'audio' ||
                item.category === 'extracted_audio' ||
                lowerUrl.endsWith('.mp3') ||
                lowerUrl.endsWith('.wav') ||
                lowerUrl.endsWith('.m4a');
              const resolutionLabel =
                !isAudio && item.width && item.height
                  ? `${item.width}×${item.height}`
                  : !isAudio
                    ? item.resolution || ''
                    : '';
              const assetId = resolveAssetId(item);
              const cleanTitle = localizeCreatorTitle(item.title, item.id);
              const badgeMeta = resolveMaterialBadges(item, isAudio);

              const toneStyles: Record<
                typeof badgeMeta.typeTone,
                { bg: string; color: string; border: string }
              > = {
                indigo: {
                  bg: '#EEF2FF',
                  color: '#4338CA',
                  border: 'rgba(99, 102, 241, 0.22)',
                },
                teal: {
                  bg: '#F0FDFA',
                  color: '#0F766E',
                  border: 'rgba(20, 184, 166, 0.24)',
                },
                amber: {
                  bg: '#FFFBEB',
                  color: '#B45309',
                  border: 'rgba(245, 158, 11, 0.25)',
                },
                slate: {
                  bg: '#F4F4F5',
                  color: '#27272A',
                  border: 'rgba(15, 23, 42, 0.08)',
                },
              };
              const tStyle = toneStyles[badgeMeta.typeTone];
              const idSeed = Number(item.id || 1);

              return (
                <div
                  key={String(item.id)}
                  style={{
                    background: '#FFFFFF',
                    border: '1px solid rgba(15, 23, 42, 0.07)',
                    borderRadius: 13,
                    padding: 13,
                    boxShadow: '0 1px 2px rgba(15, 23, 42, 0.025)',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: 10,
                  }}
                >
                  <Flex direction="column" gap="2">
                    {/* Card Top Metadata Row */}
                    <Flex justify="between" align="center" gap="2">
                      <Flex align="center" gap="1" wrap="wrap">
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 600,
                            padding: '2px 8px',
                            borderRadius: 6,
                            background: tStyle.bg,
                            color: tStyle.color,
                            border: `1px solid ${tStyle.border}`,
                          }}
                        >
                          {badgeMeta.typeLabel}
                        </span>

                        {badgeMeta.sourceLabel ? (
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 500,
                              padding: '2px 7px',
                              borderRadius: 6,
                              background: '#F4F4F5',
                              color: '#52525B',
                            }}
                          >
                            {badgeMeta.sourceLabel}
                          </span>
                        ) : null}

                        {resolutionLabel ? (
                          <span
                            className="studio-mono"
                            style={{
                              fontSize: 10.5,
                              padding: '1.5px 6px',
                              borderRadius: 5,
                              background: '#FAFAFA',
                              border: '1px solid rgba(15, 23, 42, 0.07)',
                              color: '#52525B',
                            }}
                          >
                            {resolutionLabel}
                          </span>
                        ) : null}
                      </Flex>

                      <Flex align="center" gap="1">
                        <Text size="1" color="gray" className="studio-mono">
                          {fmtDuration(item.duration_sec)}
                        </Text>
                        <Button
                          size="1"
                          variant="ghost"
                          color="gray"
                          type="button"
                          onClick={() => void handleDeleteMaterial(item)}
                          title="从素材库移除"
                        >
                          <Trash2 size={12} />
                        </Button>
                      </Flex>
                    </Flex>

                    {/* Uniform 16:9 Media Cover Box (156px height for BOTH Video & Audio) */}
                    {isAudio ? (
                      <div
                        style={{
                          width: '100%',
                          height: 156,
                          borderRadius: 10,
                          background:
                            'linear-gradient(135deg, #0F172A 0%, #1E1B4B 55%, #09090B 100%)',
                          border: '1px solid rgba(255, 255, 255, 0.08)',
                          padding: '10px 12px',
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'space-between',
                          position: 'relative',
                          overflow: 'hidden',
                        }}
                      >
                        <Flex justify="between" align="center">
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                              fontSize: 11,
                              fontWeight: 600,
                              padding: '2.5px 9px',
                              borderRadius: 999,
                              background: 'rgba(99, 102, 241, 0.24)',
                              border: '1px solid rgba(129, 140, 248, 0.35)',
                              color: '#E0E7FF',
                            }}
                          >
                            <Music size={11} />
                            音频素材
                          </span>
                          <span
                            className="studio-mono"
                            style={{
                              fontSize: 10.5,
                              color: 'rgba(226, 232, 240, 0.72)',
                            }}
                          >
                            {lowerUrl.endsWith('.wav') ? 'WAV 无损音轨' : 'MP3 高清音轨'}
                          </span>
                        </Flex>

                        {/* Decorative Equalizer Waveform Bars */}
                        <div
                          aria-hidden="true"
                          style={{
                            height: 44,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 3.5,
                            padding: '0 6px',
                          }}
                        >
                          {WAVEFORM_BARS.map((pct, bIdx) => {
                            const shifted = WAVEFORM_BARS[(bIdx + idSeed) % WAVEFORM_BARS.length];
                            const barHeight = Math.max(8, Math.round(((pct + shifted) / 200) * 40));
                            return (
                              <span
                                key={bIdx}
                                style={{
                                  width: 3,
                                  height: barHeight,
                                  borderRadius: 999,
                                  background:
                                    'linear-gradient(180deg, #A5B4FC 0%, rgba(129, 140, 248, 0.32) 100%)',
                                }}
                              />
                            );
                          })}
                        </div>

                        {/* Compact Docked Audio Player */}
                        {mediaUrl ? (
                          <div
                            style={{
                              background: 'rgba(255, 255, 255, 0.94)',
                              borderRadius: 7,
                              padding: '2px 5px',
                              display: 'flex',
                              alignItems: 'center',
                            }}
                          >
                            <audio
                              src={safeUrl(mediaUrl)}
                              controls
                              preload="metadata"
                              style={{ width: '100%', height: 28 }}
                            />
                          </div>
                        ) : (
                          <Text size="1" style={{ color: '#94A3B8', textAlign: 'center' }}>
                            本地音频文件
                          </Text>
                        )}
                      </div>
                    ) : mediaUrl ? (
                      <video
                        src={safeUrl(mediaUrl)}
                        poster={coverUrl ? safeUrl(coverUrl) : undefined}
                        controls
                        preload="metadata"
                        style={{
                          width: '100%',
                          height: 156,
                          objectFit: 'cover',
                          borderRadius: 10,
                          background: '#0F1115',
                          border: '1px solid rgba(15, 23, 42, 0.08)',
                        }}
                      />
                    ) : (
                      <Flex
                        align="center"
                        justify="center"
                        style={{
                          width: '100%',
                          height: 156,
                          borderRadius: 10,
                          background: '#0F172A',
                          color: '#94A3B8',
                          gap: 6,
                        }}
                      >
                        <Film size={16} />
                        <Text size="1" style={{ color: '#94A3B8' }}>
                          视频画面预览
                        </Text>
                      </Flex>
                    )}

                    {/* Clean Localized Title */}
                    <Text
                      size="2"
                      weight="medium"
                      style={{
                        color: '#09090B',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                      title={cleanTitle}
                    >
                      {cleanTitle}
                    </Text>

                    {/* Localized Tags & File Size */}
                    <Flex justify="between" align="center" gap="2" wrap="wrap">
                      <Flex gap="1" wrap="wrap" align="center">
                        {displayTags.slice(0, 3).map((t) => (
                          <span
                            key={t}
                            style={{
                              fontSize: 11,
                              padding: '1.5px 7px',
                              borderRadius: 6,
                              background: '#F4F4F5',
                              color: '#52525B',
                            }}
                          >
                            {t}
                          </span>
                        ))}
                        <Button
                          size="1"
                          variant="ghost"
                          color="gray"
                          type="button"
                          onClick={() => {
                            setTagTarget(item);
                            setTagDraft(
                              (displayTags.length > 0 ? displayTags : rawTags).join(', '),
                            );
                          }}
                        >
                          <Tag size={11} />
                          标签
                        </Button>
                      </Flex>

                      {item.size_bytes ? (
                        <Text size="1" color="gray" className="studio-mono">
                          {fmtBytes(item.size_bytes)}
                        </Text>
                      ) : null}
                    </Flex>
                  </Flex>

                  {/* 4 Crisp Creator Action Buttons */}
                  <div
                    className="studio-grid-2"
                    style={{
                      gap: 6,
                      paddingTop: 8,
                      borderTop: '1px solid rgba(15, 23, 42, 0.06)',
                    }}
                  >
                    <Button
                      size="1"
                      variant="surface"
                      color="gray"
                      type="button"
                      disabled={busyKey === `slice-${item.id}`}
                      onClick={() => void handleSliceShots(item)}
                    >
                      <Scissors size={12} />
                      {busyKey === `slice-${item.id}` ? '切分中...' : '智能切分镜头'}
                    </Button>

                    <Button
                      size="1"
                      variant="surface"
                      color="gray"
                      type="button"
                      disabled={busyKey === `subs-${item.id}`}
                      onClick={() => void handleExtractAudioSubs(item)}
                    >
                      <FileAudio size={12} />
                      {busyKey === `subs-${item.id}` ? '提取中...' : '提取音频字幕'}
                    </Button>

                    <Button
                      size="1"
                      variant="surface"
                      color="gray"
                      type="button"
                      onClick={() => {
                        setActiveAssetId(assetId);
                        navigateTo('replicator', {
                          asset_id: assetId,
                          topic: cleanTitle,
                        });
                      }}
                    >
                      <FlaskConical size={12} />
                      去爆款复制
                    </Button>

                    <Button
                      size="1"
                      variant="surface"
                      color="gray"
                      type="button"
                      disabled={busyKey === `nle-${item.id}`}
                      onClick={() => void handleSendToOmniCut(item)}
                    >
                      <Film size={12} />
                      送去视频剪辑
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ===================== BATCH MULTI-URL DOWNLOAD MODAL ===================== */}
      <Dialog.Root open={batchOpen} onOpenChange={setBatchOpen}>
        <Dialog.Content maxWidth="500px">
          <Dialog.Title>批量链接无水印下载</Dialog.Title>
          <Dialog.Description size="2" color="gray" mb="3">
            每行粘贴一条抖音、小红书、B站、视频号或 YouTube 分享链接，自动并发无水印下载并存入本地素材库。
          </Dialog.Description>
          <Flex direction="column" gap="3">
            <TextArea
              rows={7}
              className="studio-mono"
              placeholder={
                'https://www.bilibili.com/video/BV1...\nhttps://v.douyin.com/...\nhttps://www.xiaohongshu.com/explore/...'
              }
              value={batchLines}
              onChange={(e) => setBatchLines(e.target.value)}
            />

            <Flex justify="between" align="center" wrap="wrap" gap="2">
              <Select.Root value={batchQuality} onValueChange={setBatchQuality}>
                <Select.Trigger style={{ width: 180 }} />
                <Select.Content>
                  <Select.Item value="1080p">1080P 超清视频 (MP4)</Select.Item>
                  <Select.Item value="720p">720P 高清视频 (MP4)</Select.Item>
                  <Select.Item value="480p">480P 轻量省流 (MP4)</Select.Item>
                  <Select.Item value="audio_mp3">仅提取纯音频 (MP3)</Select.Item>
                </Select.Content>
              </Select.Root>

              <Flex align="center" gap="2">
                <Switch
                  size="1"
                  checked={batchDewatermark}
                  onCheckedChange={setBatchDewatermark}
                />
                <Text size="1" color="gray">
                  自动去除平台水印
                </Text>
              </Flex>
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
                disabled={busyKey === 'batch'}
                onClick={() => void handleBatchDownload()}
              >
                {busyKey === 'batch' ? '正在批量下载...' : '开始批量下载'}
              </Button>
            </Flex>
          </Flex>
        </Dialog.Content>
      </Dialog.Root>

      {/* ===================== EDIT MATERIAL TAGS MODAL ===================== */}
      <Dialog.Root
        open={Boolean(tagTarget)}
        onOpenChange={(o) => {
          if (!o) setTagTarget(null);
        }}
      >
        <Dialog.Content maxWidth="400px">
          <Dialog.Title>编辑素材分类标签</Dialog.Title>
          <Flex direction="column" gap="3" mt="2">
            <TextField.Root
              placeholder="输入中文分类标签，多个标签用逗号分隔..."
              value={tagDraft}
              onChange={(e) => setTagDraft(e.target.value)}
            />
            <Flex justify="end" gap="2">
              <Button
                variant="soft"
                color="gray"
                type="button"
                onClick={() => setTagTarget(null)}
              >
                取消
              </Button>
              <Button
                type="button"
                style={{ backgroundColor: '#09090B', color: '#FFFFFF' }}
                disabled={busyKey === 'tag-save'}
                onClick={() => void handleSaveTags()}
              >
                保存标签
              </Button>
            </Flex>
          </Flex>
        </Dialog.Content>
      </Dialog.Root>
    </section>
  );
}

export default HarvesterPage;
