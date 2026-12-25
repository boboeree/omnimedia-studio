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
  Tabs,
  Text,
  TextArea,
  TextField,
} from '@radix-ui/themes';
import {
  ClipboardPaste,
  Cpu,
  Download,
  FileAudio,
  FileVideo,
  Film,
  FlaskConical,
  Layers,
  RefreshCw,
  Scissors,
  Search,
  Sparkles,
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

const BROLL_PRESETS = ['算力机房', '代码终端', '城市延时', '芯片电路', '商业数据'];

function parseFfmpegShort(ver?: string): string {
  if (!ver) return 'FFmpeg 6.1';
  const match = ver.match(/ffmpeg version\s+([0-9]+\.[0-9]+(?:\.[0-9]+)?)/i);
  return match ? `FFmpeg ${match[1]}` : 'FFmpeg 6.1';
}

export function HarvesterPage() {
  const syncVersion = useStudioStore((s) => s.syncVersion);
  const navigateTo = useStudioStore((s) => s.navigateTo);
  const setActiveAssetId = useStudioStore((s) => s.setActiveAssetId);
  const refreshOverview = useStudioStore((s) => s.refreshOverview);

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

  // Zone 2: Keyword B-Roll Search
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
      toast.error('请先粘贴视频分享口令或 URL');
      return;
    }
    setBusyKey('probe');
    try {
      const res = await api.harvester.probe({ raw_input: urlInput.trim() });
      setProbeResult(normalizeObj(res?.probe || res));
      toast.success('已完成媒体流与画质格式探测');
    } catch (err) {
      toast.error(`探测失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleSingleDownload = async () => {
    if (!urlInput.trim()) {
      toast.error('请先粘贴待采集的视频链接或口令');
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
      toast.success(isAudioOnly ? '音频 MP3 已提取并归档入库' : '无水印视频已下载入库');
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
      toast.success(`批量采集完成，成功入库 ${okCount} 条素材`);
      await Promise.all([loadLibrary(), refreshOverview()]);
    } catch (err) {
      toast.error(`批量采集失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleSearchBroll = async (overrideQuery?: string) => {
    const q = (overrideQuery !== undefined ? overrideQuery : brollQuery).trim();
    if (!q) {
      toast.error('请输入空镜搜索关键词');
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
      toast.error(`空镜检索失败：${err instanceof Error ? err.message : String(err)}`);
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
        title: stripEmojis(item.title || `${brollQuery} 空镜`),
        source: String(item.source || item.provider || 'wikimedia'),
        tags: [stripEmojis(brollQuery)],
        max_seconds: 12,
      });
      toast.success('免版权 B-Roll 空镜已归档至素材库');
      await Promise.all([loadLibrary(), refreshOverview()]);
    } catch (err) {
      toast.error(`下载空镜失败：${err instanceof Error ? err.message : String(err)}`);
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
      toast.success(`智能转场切分完成，已生成 ${shotCount || '多段'} 个独立镜头素材`);
      await loadLibrary();
    } catch (err) {
      toast.error(`智能切镜头失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleExtractAudioSubs = async (item: ExtendedHarvesterItem) => {
    const assetId = resolveAssetId(item);
    setBusyKey(`subs-${item.id}`);
    try {
      await api.harvester.extractAudioSubs({ asset_id: assetId });
      toast.success('已提取独立音轨与 SRT 字幕文件');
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
        title: `${stripEmojis(item.title).slice(0, 24)} · 剪辑工程`,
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
      toast.success('已移除素材记录');
      await loadLibrary();
    } catch (err) {
      toast.error(`删除失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const extractorCountLabel = useMemo(() => {
    const count =
      capabilities?.total_supported_extractors || capabilities?.extractor_count || 1755;
    return `${Number(count).toLocaleString()}+ 站点解析器`;
  }, [capabilities]);

  return (
    <section id="view-harvester" className="studio-page" aria-label="视频与 B-Roll 素材库">
      <div className="studio-header">
        <div className="studio-header-main">
          <h1 className="studio-title">
            <FileVideo size={18} strokeWidth={1.75} />
            <span>视频采集与 B-Roll 素材库</span>
          </h1>
          <p className="studio-subtitle">
            多平台分享链接探测与免水印下载、免版权空镜 B-Roll 检索、FFmpeg 智能切镜头与音轨字幕提取。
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
            批量多链接采集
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

      {/* Quiet Engine Capability Bar */}
      <div
        style={{
          padding: '8px 14px',
          borderRadius: 8,
          background: '#F9F9FB',
          border: '1px solid var(--gray-a5)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 10,
        }}
      >
        <Flex align="center" gap="3" wrap="wrap">
          <Flex align="center" gap="1">
            <Cpu size={13} color="#52525B" />
            <Text size="1" className="studio-mono" color="gray">
              yt-dlp SDK {capabilities?.yt_dlp_version || '2025.x'}
            </Text>
          </Flex>
          <Separator orientation="vertical" style={{ height: 12 }} />
          <Text size="1" className="studio-mono" color="gray">
            {extractorCountLabel}
          </Text>
          <Separator orientation="vertical" style={{ height: 12 }} />
          <Text size="1" className="studio-mono" color="gray">
            {capabilities?.domestic_resolver_count || 15} 平台国内免水印直解
          </Text>
          <Separator orientation="vertical" style={{ height: 12 }} />
          <Text size="1" className="studio-mono" color="gray">
            {parseFfmpegShort(capabilities?.ffmpeg_version)}
          </Text>
        </Flex>
        <Badge variant="surface" color="gray" className="studio-mono">
          库存资产 {library.length}
        </Badge>
      </div>

      {/* 2-Zone Acquisition Workspace */}
      <Card size="2">
        <Tabs.Root value={zoneTab} onValueChange={setZoneTab}>
          <Tabs.List size="2">
            <Tabs.Trigger value="url">链接探测与无水印下载</Tabs.Trigger>
            <Tabs.Trigger value="broll">免版权 B-Roll 关键词搜索</Tabs.Trigger>
          </Tabs.List>

          {/* Tab 1: Share Link Probe & Download */}
          <Tabs.Content value="url" style={{ paddingTop: 14 }}>
            <Flex direction="column" gap="3">
              <Flex gap="2" wrap="wrap">
                <TextField.Root
                  style={{ flex: 1, minWidth: 260 }}
                  placeholder="粘贴抖音 / B站 / 小红书 / 视频号 / YouTube 分享口令或视频 URL..."
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                />
                <Button
                  size="2"
                  variant="soft"
                  color="gray"
                  type="button"
                  onClick={() => void handlePasteClipboard()}
                >
                  <ClipboardPaste size={14} />
                  剪贴板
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
                  {busyKey === 'probe' ? '探测中...' : '探测画质格式'}
                </Button>
              </Flex>

              <Flex justify="between" align="center" gap="3" wrap="wrap">
                <Flex align="center" gap="3" wrap="wrap">
                  <Select.Root value={quality} onValueChange={setQuality}>
                    <Select.Trigger style={{ width: 175 }} />
                    <Select.Content>
                      <Select.Item value="1080p">1080p 超清 MP4</Select.Item>
                      <Select.Item value="720p">720p 高清 MP4</Select.Item>
                      <Select.Item value="480p">480p 轻量速采</Select.Item>
                      <Select.Item value="audio_mp3">仅音频 MP3 (192k)</Select.Item>
                    </Select.Content>
                  </Select.Root>

                  <Flex align="center" gap="2">
                    <Switch
                      size="1"
                      checked={autoDewatermark}
                      onCheckedChange={setAutoDewatermark}
                    />
                    <Text size="1" color="gray">
                      自动去水印
                    </Text>
                  </Flex>

                  <Flex align="center" gap="2">
                    <Switch size="1" checked={extractSubs} onCheckedChange={setExtractSubs} />
                    <Text size="1" color="gray">
                      提取字幕轨
                    </Text>
                  </Flex>

                  <TextField.Root
                    size="1"
                    style={{ width: 170 }}
                    placeholder="入库标签（逗号分隔）"
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                  />
                </Flex>

                <Button
                  size="2"
                  type="button"
                  style={{ backgroundColor: '#18181B', color: '#FAFAFA' }}
                  disabled={busyKey !== null}
                  onClick={() => void handleSingleDownload()}
                >
                  <Download size={14} />
                  {busyKey === 'download' ? '下载入库中...' : '下载并归档入库'}
                </Button>
              </Flex>

              {probeResult ? (
                <Card size="1" style={{ background: '#F9F9FB' }}>
                  <Flex justify="between" align="center" wrap="wrap" gap="2">
                    <Flex direction="column" gap="1" style={{ minWidth: 0, flex: 1 }}>
                      <Flex align="center" gap="2" wrap="wrap">
                        <Badge variant="surface" color="gray">
                          {stripEmojis(probeResult.platform || 'detected')}
                        </Badge>
                        <Text size="2" weight="bold">
                          {stripEmojis(probeResult.title || '已解析媒体资源')}
                        </Text>
                      </Flex>
                      <Text size="1" color="gray" className="studio-mono">
                        作者: {stripEmojis(probeResult.uploader || probeResult.author || '—')} · 时长:{' '}
                        {fmtDuration(probeResult.duration_sec || probeResult.duration)} · 分辨率:{' '}
                        {probeResult.width && probeResult.height
                          ? `${probeResult.width}×${probeResult.height}`
                          : String(probeResult.resolution || '自动最优流')}
                      </Text>
                    </Flex>
                    <Badge variant="soft" color="green">
                      可直采
                    </Badge>
                  </Flex>
                </Card>
              ) : null}
            </Flex>
          </Tabs.Content>

          {/* Tab 2: Royalty-Free B-Roll Search */}
          <Tabs.Content value="broll" style={{ paddingTop: 14 }}>
            <Flex direction="column" gap="3">
              <Flex gap="2" wrap="wrap" align="center">
                <TextField.Root
                  style={{ flex: 1, minWidth: 220 }}
                  placeholder="输入中英文空镜关键词（如：算力机房、城市延时、server rack）..."
                  value={brollQuery}
                  onChange={(e) => setBrollQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleSearchBroll();
                  }}
                />
                <Select.Root value={brollOrientation} onValueChange={setBrollOrientation}>
                  <Select.Trigger style={{ width: 140 }} />
                  <Select.Content>
                    <Select.Item value="all">全部画幅</Select.Item>
                    <Select.Item value="landscape">横屏 16:9</Select.Item>
                    <Select.Item value="portrait">竖屏 9:16</Select.Item>
                  </Select.Content>
                </Select.Root>
                <Button
                  size="2"
                  type="button"
                  style={{ backgroundColor: '#18181B', color: '#FAFAFA' }}
                  disabled={busyKey === 'broll-search'}
                  onClick={() => void handleSearchBroll()}
                >
                  <Search size={14} />
                  {busyKey === 'broll-search' ? '检索中...' : '搜索免版权空镜'}
                </Button>
              </Flex>

              <Flex gap="1" align="center" wrap="wrap">
                <Text size="1" color="gray" style={{ marginRight: 4 }}>
                  高频场景:
                </Text>
                {BROLL_PRESETS.map((kw) => (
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
                    const srcLabel = stripEmojis(
                      bItem.source || bItem.provider || 'wikimedia',
                    );
                    return (
                      <Card key={idx} size="1">
                        <Flex direction="column" gap="2">
                          <Flex justify="between" align="center">
                            <Badge variant="soft" color="gray">
                              {srcLabel}
                            </Badge>
                            <Text size="1" color="gray" className="studio-mono">
                              {stripEmojis(bItem.license || 'CC0 / Free')}
                            </Text>
                          </Flex>

                          {previewVid && previewVid.startsWith('http') ? (
                            <video
                              src={safeUrl(previewVid)}
                              poster={thumb ? safeUrl(thumb) : undefined}
                              controls
                              preload="none"
                              style={{
                                width: '100%',
                                height: 136,
                                objectFit: 'cover',
                                borderRadius: 6,
                                background: '#12151A',
                              }}
                            />
                          ) : thumb ? (
                            <img
                              src={safeUrl(thumb)}
                              alt={stripEmojis(bItem.title || 'B-Roll')}
                              loading="lazy"
                              style={{
                                width: '100%',
                                height: 136,
                                objectFit: 'cover',
                                borderRadius: 6,
                                background: '#F4F4F5',
                              }}
                            />
                          ) : (
                            <Flex
                              align="center"
                              justify="center"
                              style={{
                                height: 136,
                                borderRadius: 6,
                                background: '#18181B',
                                color: '#E4E4E7',
                              }}
                            >
                              <Sparkles size={16} />
                            </Flex>
                          )}

                          <Text
                            size="2"
                            weight="medium"
                            style={{
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {stripEmojis(bItem.title || `${brollQuery} 空镜 #${idx + 1}`)}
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
                            {busyKey === `broll-dl-${idx}` ? '下载入库中...' : '一键下载入库'}
                          </Button>
                        </Flex>
                      </Card>
                    );
                  })}
                </div>
              ) : null}
            </Flex>
          </Tabs.Content>
        </Tabs.Root>
      </Card>

      {/* Unified 3-Column Video Material Library Grid */}
      <Card size="2">
        <Flex justify="between" align="center" gap="3" wrap="wrap" mb="3">
          <Heading size="3">本地素材资产库 ({library.length})</Heading>

          <Flex gap="2" align="center" wrap="wrap">
            <TextField.Root
              size="1"
              placeholder="搜索素材标题或标签..."
              value={libSearch}
              onChange={(e) => setLibSearch(e.target.value)}
            />
            <Select.Root value={libType} onValueChange={setLibType}>
              <Select.Trigger style={{ width: 120 }} />
              <Select.Content>
                <Select.Item value="all">全部类型</Select.Item>
                <Select.Item value="video">视频素材</Select.Item>
                <Select.Item value="broll">空镜 B-Roll</Select.Item>
                <Select.Item value="shot">镜头切片</Select.Item>
                <Select.Item value="audio">音频轨</Select.Item>
              </Select.Content>
            </Select.Root>
            <Select.Root value={libOrientation} onValueChange={setLibOrientation}>
              <Select.Trigger style={{ width: 115 }} />
              <Select.Content>
                <Select.Item value="all">全部画幅</Select.Item>
                <Select.Item value="landscape">横屏素材</Select.Item>
                <Select.Item value="portrait">竖屏素材</Select.Item>
              </Select.Content>
            </Select.Root>
          </Flex>
        </Flex>

        {library.length === 0 ? (
          <Flex
            align="center"
            justify="center"
            style={{
              padding: '36px 16px',
              borderRadius: 8,
              background: '#F9F9FB',
              border: '1px dashed var(--gray-a5)',
            }}
          >
            <Text size="2" color="gray">
              素材库暂空，通过上方链接解析或免版权 B-Roll 搜索下载后将自动归档至此。
            </Text>
          </Flex>
        ) : (
          <div className="studio-grid-3">
            {library.map((item) => {
              const mediaUrl = item.media_url || item.file_url || '';
              const coverUrl = item.cover_url || item.thumbnail_url || '';
              const tags = normalizeArray<string>(item.tags).map((t) => stripEmojis(t));
              const isAudio = item.asset_type === 'audio' || mediaUrl.endsWith('.mp3');
              const resolutionLabel =
                item.width && item.height
                  ? `${item.width}×${item.height}`
                  : item.resolution || '';
              const assetId = resolveAssetId(item);

              return (
                <Card key={String(item.id)} size="2">
                  <Flex direction="column" gap="2">
                    <Flex justify="between" align="center" gap="2">
                      <Flex align="center" gap="1" wrap="wrap">
                        <Badge variant="soft" color="gray">
                          {stripEmojis(item.source_platform || item.platform || 'local')}
                        </Badge>
                        {resolutionLabel ? (
                          <Badge variant="surface" color="gray" className="studio-mono">
                            {resolutionLabel}
                          </Badge>
                        ) : null}
                      </Flex>
                      <Flex align="center" gap="2">
                        <Text size="1" color="gray" className="studio-mono">
                          {fmtDuration(item.duration_sec)}
                        </Text>
                        <Button
                          size="1"
                          variant="ghost"
                          color="gray"
                          type="button"
                          onClick={() => void handleDeleteMaterial(item)}
                          title="移除素材"
                        >
                          <Trash2 size={12} />
                        </Button>
                      </Flex>
                    </Flex>

                    {isAudio && mediaUrl ? (
                      <audio
                        src={safeUrl(mediaUrl)}
                        controls
                        preload="metadata"
                        style={{ width: '100%' }}
                      />
                    ) : mediaUrl ? (
                      <video
                        src={safeUrl(mediaUrl)}
                        poster={coverUrl ? safeUrl(coverUrl) : undefined}
                        controls
                        preload="metadata"
                        style={{
                          width: '100%',
                          height: 168,
                          objectFit: 'cover',
                          borderRadius: 6,
                          background: '#0F1115',
                          border: '1px solid var(--gray-a4)',
                        }}
                      />
                    ) : null}

                    <Text
                      size="2"
                      weight="medium"
                      style={{
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                      title={stripEmojis(item.title)}
                    >
                      {stripEmojis(item.title || `素材 #${item.id}`)}
                    </Text>

                    {/* Tags & Metadata */}
                    <Flex justify="between" align="center" gap="2" wrap="wrap">
                      <Flex gap="1" wrap="wrap" align="center">
                        {tags.slice(0, 3).map((t) => (
                          <Badge key={t} variant="surface" color="gray">
                            #{t}
                          </Badge>
                        ))}
                        <Button
                          size="1"
                          variant="ghost"
                          color="gray"
                          type="button"
                          onClick={() => {
                            setTagTarget(item);
                            setTagDraft(tags.join(', '));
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

                    <Separator size="4" />

                    {/* 4 Crisp Outline Action Buttons */}
                    <div className="studio-grid-2" style={{ gap: 6 }}>
                      <Button
                        size="1"
                        variant="surface"
                        color="gray"
                        type="button"
                        disabled={busyKey === `slice-${item.id}`}
                        onClick={() => void handleSliceShots(item)}
                      >
                        <Scissors size={12} />
                        {busyKey === `slice-${item.id}` ? '切分中...' : '智能切镜头'}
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
                            topic: stripEmojis(item.title),
                          });
                        }}
                      >
                        <FlaskConical size={12} />
                        去拆解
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
                        去剪辑
                      </Button>
                    </div>
                  </Flex>
                </Card>
              );
            })}
          </div>
        )}
      </Card>

      {/* Batch Multi-URL Acquisition Modal */}
      <Dialog.Root open={batchOpen} onOpenChange={setBatchOpen}>
        <Dialog.Content maxWidth="500px">
          <Dialog.Title>批量多链接并发采集</Dialog.Title>
          <Dialog.Description size="2" color="gray" mb="3">
            每行粘贴一条视频链接或分享口令，自动并发解析、去水印并统一归档至本地素材库。
          </Dialog.Description>
          <Flex direction="column" gap="3">
            <TextArea
              rows={7}
              className="studio-mono"
              placeholder="https://www.bilibili.com/video/BV1...&#10;https://v.douyin.com/...&#10;https://www.youtube.com/watch?v=..."
              value={batchLines}
              onChange={(e) => setBatchLines(e.target.value)}
            />

            <Flex justify="between" align="center" wrap="wrap" gap="2">
              <Select.Root value={batchQuality} onValueChange={setBatchQuality}>
                <Select.Trigger style={{ width: 170 }} />
                <Select.Content>
                  <Select.Item value="1080p">1080p 超清 MP4</Select.Item>
                  <Select.Item value="720p">720p 高清 MP4</Select.Item>
                  <Select.Item value="480p">480p 轻量速采</Select.Item>
                  <Select.Item value="audio_mp3">仅音频 MP3</Select.Item>
                </Select.Content>
              </Select.Root>

              <Flex align="center" gap="2">
                <Switch
                  size="1"
                  checked={batchDewatermark}
                  onCheckedChange={setBatchDewatermark}
                />
                <Text size="1" color="gray">
                  批量自动去水印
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
                style={{ backgroundColor: '#18181B', color: '#FAFAFA' }}
                disabled={busyKey === 'batch'}
                onClick={() => void handleBatchDownload()}
              >
                {busyKey === 'batch' ? '并发采集中...' : '开始批量采集'}
              </Button>
            </Flex>
          </Flex>
        </Dialog.Content>
      </Dialog.Root>

      {/* Edit Material Tags Modal */}
      <Dialog.Root
        open={Boolean(tagTarget)}
        onOpenChange={(o) => {
          if (!o) setTagTarget(null);
        }}
      >
        <Dialog.Content maxWidth="400px">
          <Dialog.Title>编辑素材标签</Dialog.Title>
          <Flex direction="column" gap="3" mt="2">
            <TextField.Root
              placeholder="输入标签，以逗号分隔..."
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
                style={{ backgroundColor: '#18181B', color: '#FAFAFA' }}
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
