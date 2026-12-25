import { useCallback, useEffect, useRef, useState } from 'react';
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
  TextField,
} from '@radix-ui/themes';
import {
  ClipboardPaste,
  Download,
  Film,
  FlaskConical,
  LayoutGrid,
  List,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  api,
  asList,
  fmtBytes,
  fmtDate,
  fmtDuration,
} from '@/lib/api';
import { getRuntime, safeUrl, stripEmojis } from '@/lib/runtime';
import { useStudioStore } from '@/store/useStudioStore';
import type { MediaAsset } from '@/types/models';

interface ExtendedMediaAsset extends MediaAsset {
  source_platform?: string;
  media_url?: string;
  video_url?: string;
  cover_url?: string;
  width?: number;
  height?: number;
  dewatermarked?: boolean;
  watermark_removed?: number | boolean;
  hamming_dist?: number;
}

interface BilibiliHotItem {
  bvid?: string;
  title: string;
  url: string;
  author?: string;
  cover_url?: string;
  duration_sec?: number;
  view?: number | string;
}

export function ExtractorPage() {
  const syncVersion = useStudioStore((s) => s.syncVersion);
  const navigateTo = useStudioStore((s) => s.navigateTo);
  const setActiveAssetId = useStudioStore((s) => s.setActiveAssetId);
  const refreshOverview = useStudioStore((s) => s.refreshOverview);

  // Extract & Upload controls
  const [urlInput, setUrlInput] = useState('');
  const [maxSeconds, setMaxSeconds] = useState('25');
  const [uploadTitle, setUploadTitle] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // FFmpeg Dewatermark & dHash Clean Parameters
  const [targetAssetId, setTargetAssetId] = useState<string>('');
  const [delogoPreset, setDelogoPreset] = useState('corners');
  const [cropBlackBars, setCropBlackBars] = useState(true);
  const [colorTweak, setColorTweak] = useState(true);
  const [stripMeta, setStripMeta] = useState(true);
  const [hflip, setHflip] = useState(false);
  const [speed, setSpeed] = useState('1.02');

  // Gallery & Hot Picks
  const [assets, setAssets] = useState<ExtendedMediaAsset[]>([]);
  const [assetTypeFilter, setAssetTypeFilter] = useState('all');
  const [viewMode, setViewMode] = useState<'gallery' | 'table'>('gallery');
  const [biliHot, setBiliHot] = useState<BilibiliHotItem[]>([]);

  const [busyKey, setBusyKey] = useState<string | null>(null);

  const loadAssets = useCallback(
    async (preferId?: string | number | null) => {
      try {
        const res = await api.extractor.assets({
          asset_type: assetTypeFilter !== 'all' ? assetTypeFilter : undefined,
          limit: 60,
        });
        const list = asList<ExtendedMediaAsset>(res, ['assets', 'items']);
        setAssets(list);
        if (preferId) {
          setTargetAssetId(String(preferId));
        } else if (!targetAssetId && list[0]) {
          setTargetAssetId(String(list[0].id));
        }
      } catch {
        // ignore offline
      }
    },
    [assetTypeFilter, targetAssetId],
  );

  const loadBiliHot = useCallback(async () => {
    try {
      const res = await api.extractor.bilibiliHot(8);
      setBiliHot(asList<BilibiliHotItem>(res, ['items', 'videos']));
    } catch {
      // ignore offline
    }
  }, []);

  useEffect(() => {
    void loadAssets();
  }, [loadAssets]);

  useEffect(() => {
    void loadBiliHot();
  }, [loadBiliHot]);

  useEffect(() => {
    if (syncVersion > 0) void loadAssets();
  }, [loadAssets, syncVersion]);

  const handlePasteClipboard = async () => {
    try {
      const txt = await getRuntime().readClipboardUrl();
      if (txt && txt.trim()) {
        setUrlInput(txt.trim());
        toast.success('已读取剪贴板链接');
      } else {
        toast.info('剪贴板为空');
      }
    } catch {
      toast.error('无法读取系统剪贴板');
    }
  };

  const handleExtractUrl = async (overrideUrl?: string) => {
    const raw = (overrideUrl !== undefined ? overrideUrl : urlInput).trim();
    if (!raw) {
      toast.error('请粘贴 B站 / 抖音 / 小红书 / YouTube 链接或分享口令');
      return;
    }
    setBusyKey('extract');
    try {
      const res = await api.extractor.extract({
        url: raw,
        max_seconds: Number(maxSeconds) || 25,
      });
      const created: ExtendedMediaAsset = res?.asset || res;
      if (overrideUrl === undefined) setUrlInput('');
      toast.success('无水印素材已提取并归档至画廊');
      await Promise.all([loadAssets(created?.id), refreshOverview()]);
    } catch (err) {
      toast.error(`提取失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleUploadFile = async (file: File | null | undefined) => {
    if (!file) return;
    setBusyKey('upload');
    try {
      const res = await api.extractor.upload(file, stripEmojis(uploadTitle).trim());
      const created: ExtendedMediaAsset = res?.asset || res;
      setUploadTitle('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      toast.success(`本地文件 ${file.name} 已入库并计算初始 dHash 指纹`);
      await Promise.all([loadAssets(created?.id), refreshOverview()]);
    } catch (err) {
      toast.error(`上传失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleCleanAsset = async (assetIdInput?: string | number) => {
    const aid = assetIdInput ?? targetAssetId;
    if (!aid) {
      toast.error('请先选择待精修的媒体资产');
      return;
    }
    setBusyKey(`clean-${aid}`);
    try {
      await api.extractor.clean(aid, {
        delogo_preset: delogoPreset,
        crop_black_bars: cropBlackBars,
        color_tweak: colorTweak,
        strip_metadata: stripMeta,
        hflip,
        speed: Number(speed) || 1.02,
      });
      toast.success('已完成 FFmpeg 去水印精修、元数据剥离与 dHash 指纹重整');
      await loadAssets(aid);
    } catch (err) {
      toast.error(`精修失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteAsset = async (assetId: string | number) => {
    setBusyKey(`del-${assetId}`);
    try {
      await api.extractor.deleteAsset(assetId);
      toast.success('已删除媒体资产');
      await Promise.all([loadAssets(), refreshOverview()]);
    } catch (err) {
      toast.error(`删除失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <section id="view-extractor" className="studio-page" aria-label="去水印精修">
      <div className="studio-header">
        <div className="studio-header-main">
          <h1 className="studio-title">
            <Wand2 size={18} strokeWidth={1.75} />
            <span>无水印媒体提取与 FFmpeg 指纹精修画廊</span>
          </h1>
          <p className="studio-subtitle">
            多平台分享链接直链提取、本地媒体上传、FFmpeg 区域台标抹除、黑边自动裁切与 dHash 汉明距离去重报告。
          </p>
        </div>
        <Button
          size="2"
          variant="surface"
          color="gray"
          type="button"
          onClick={() => void loadAssets()}
        >
          <RefreshCw size={14} />
          刷新画廊
        </Button>
      </div>

      {/* 2-Column Top Workbench: Extraction/Upload | FFmpeg Dewatermark & dHash Parameters */}
      <div className="studio-grid-2">
        {/* Left Card: URL Extract + Local File Upload */}
        <Card size="2">
          <Flex direction="column" gap="3">
            <Heading size="3">1. 无水印直链提取与本地导入</Heading>

            <Flex gap="2" wrap="wrap">
              <TextField.Root
                style={{ flex: 1, minWidth: 200 }}
                placeholder="粘贴 B站 / 抖音 / 小红书 / YouTube 分享链接或口令..."
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleExtractUrl();
                }}
              />
              <Button
                size="2"
                variant="soft"
                color="gray"
                type="button"
                onClick={() => void handlePasteClipboard()}
              >
                <ClipboardPaste size={14} />
              </Button>
            </Flex>

            <Flex justify="between" align="center" gap="2" wrap="wrap">
              <Flex align="center" gap="2">
                <Text size="1" color="gray">
                  截取上限:
                </Text>
                <Select.Root value={maxSeconds} onValueChange={setMaxSeconds}>
                  <Select.Trigger style={{ width: 115 }} />
                  <Select.Content>
                    <Select.Item value="15">前 15 秒</Select.Item>
                    <Select.Item value="25">前 25 秒</Select.Item>
                    <Select.Item value="45">前 45 秒</Select.Item>
                    <Select.Item value="60">前 60 秒</Select.Item>
                  </Select.Content>
                </Select.Root>
              </Flex>

              <Button
                size="2"
                type="button"
                style={{ backgroundColor: '#18181B', color: '#FAFAFA' }}
                disabled={busyKey === 'extract'}
                onClick={() => void handleExtractUrl()}
              >
                <Download size={14} />
                {busyKey === 'extract' ? '解析提取中...' : '无水印提取入库'}
              </Button>
            </Flex>

            <Separator size="4" />

            <Flex gap="2" align="center" wrap="wrap">
              <TextField.Root
                size="1"
                style={{ flex: 1, minWidth: 160 }}
                placeholder="本地素材标题（选填）..."
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
              />
              <input
                ref={fileInputRef}
                type="file"
                accept=".mp4,.mov,.mkv,.webm,.png,.jpg,.jpeg,.webp,.mp3,.wav"
                style={{ display: 'none' }}
                onChange={(e) => void handleUploadFile(e.target.files?.[0])}
              />
              <Button
                size="1"
                variant="surface"
                color="gray"
                type="button"
                disabled={busyKey === 'upload'}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={13} />
                {busyKey === 'upload' ? '上传计算指纹中...' : '上传本地视频 / 图片'}
              </Button>
            </Flex>
          </Flex>
        </Card>

        {/* Right Card: FFmpeg Dewatermark & Perceptual dHash Refiner */}
        <Card size="2">
          <Flex direction="column" gap="3">
            <Heading size="3">2. FFmpeg 去水印与 dHash 指纹重整</Heading>

            <div className="studio-grid-2" style={{ gap: 8 }}>
              <Flex direction="column" gap="1">
                <Text size="1" color="gray">
                  目标资产
                </Text>
                <Select.Root
                  value={targetAssetId || undefined}
                  onValueChange={setTargetAssetId}
                >
                  <Select.Trigger placeholder="选择已提取资产..." />
                  <Select.Content>
                    {assets.length === 0 ? (
                      <Select.Item value="none" disabled>
                        暂无资产
                      </Select.Item>
                    ) : (
                      assets.map((a) => (
                        <Select.Item key={String(a.id)} value={String(a.id)}>
                          #{a.id} · {stripEmojis(a.title).slice(0, 22)}
                        </Select.Item>
                      ))
                    )}
                  </Select.Content>
                </Select.Root>
              </Flex>

              <Flex direction="column" gap="1">
                <Text size="1" color="gray">
                  台标抹除预设 (delogo)
                </Text>
                <Select.Root value={delogoPreset} onValueChange={setDelogoPreset}>
                  <Select.Trigger />
                  <Select.Content>
                    <Select.Item value="corners">四角台标联合抹除</Select.Item>
                    <Select.Item value="top_right">右上角水印区</Select.Item>
                    <Select.Item value="bottom_right">右下角水印区</Select.Item>
                    <Select.Item value="both_diagonal">左上 + 右下对角</Select.Item>
                    <Select.Item value="none">不加 delogo（仅特征重整）</Select.Item>
                  </Select.Content>
                </Select.Root>
              </Flex>
            </div>

            <Flex gap="4" wrap="wrap" align="center">
              <Flex align="center" gap="2">
                <Switch size="1" checked={cropBlackBars} onCheckedChange={setCropBlackBars} />
                <Text size="1" color="gray">
                  自动裁黑边
                </Text>
              </Flex>
              <Flex align="center" gap="2">
                <Switch size="1" checked={colorTweak} onCheckedChange={setColorTweak} />
                <Text size="1" color="gray">
                  色彩微调 (eq)
                </Text>
              </Flex>
              <Flex align="center" gap="2">
                <Switch size="1" checked={stripMeta} onCheckedChange={setStripMeta} />
                <Text size="1" color="gray">
                  剥离元数据
                </Text>
              </Flex>
              <Flex align="center" gap="2">
                <Switch size="1" checked={hflip} onCheckedChange={setHflip} />
                <Text size="1" color="gray">
                  水平镜像
                </Text>
              </Flex>
            </Flex>

            <Flex justify="between" align="center" gap="2" wrap="wrap">
              <Flex align="center" gap="2">
                <Text size="1" color="gray">
                  微变速抗指纹:
                </Text>
                <Select.Root value={speed} onValueChange={setSpeed}>
                  <Select.Trigger style={{ width: 105 }} />
                  <Select.Content>
                    <Select.Item value="1.00">1.00x 原速</Select.Item>
                    <Select.Item value="1.02">1.02x 精微</Select.Item>
                    <Select.Item value="1.05">1.05x 强力</Select.Item>
                  </Select.Content>
                </Select.Root>
              </Flex>

              <Button
                size="2"
                variant="surface"
                color="gray"
                type="button"
                disabled={!targetAssetId || busyKey !== null}
                onClick={() => void handleCleanAsset()}
              >
                <Sparkles size={14} />
                {busyKey === `clean-${targetAssetId}`
                  ? 'FFmpeg 精修中...'
                  : '执行去水印精修与指纹校验'}
              </Button>
            </Flex>
          </Flex>
        </Card>
      </div>

      {/* Quick Bilibili Hot Videos Direct Extraction Strip */}
      {biliHot.length > 0 ? (
        <Card size="2">
          <Flex justify="between" align="center" mb="2">
            <Text size="2" weight="bold">
              B站实时热门视频直采 ({biliHot.length})
            </Text>
            <Button
              size="1"
              variant="ghost"
              color="gray"
              type="button"
              onClick={() => void loadBiliHot()}
            >
              换一批
            </Button>
          </Flex>
          <div className="studio-grid-4">
            {biliHot.slice(0, 4).map((item, idx) => (
              <Card key={`${item.bvid || idx}`} size="1">
                <Flex direction="column" gap="1">
                  <Text
                    size="1"
                    weight="medium"
                    style={{
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                    title={stripEmojis(item.title)}
                  >
                    {stripEmojis(item.title)}
                  </Text>
                  <Flex justify="between" align="center">
                    <Text size="1" color="gray" className="studio-mono">
                      {stripEmojis(item.author || 'UP')} · {fmtDuration(item.duration_sec)}
                    </Text>
                    <Button
                      size="1"
                      variant="surface"
                      color="gray"
                      type="button"
                      disabled={busyKey === 'extract'}
                      onClick={() => void handleExtractUrl(item.url)}
                    >
                      直采
                    </Button>
                  </Flex>
                </Flex>
              </Card>
            ))}
          </div>
        </Card>
      ) : null}

      {/* Media Assets Gallery & Table Switcher */}
      <Card size="2">
        <Tabs.Root
          value={viewMode}
          onValueChange={(v) => setViewMode(v as 'gallery' | 'table')}
        >
          <Flex justify="between" align="center" wrap="wrap" gap="2" mb="3">
            <Flex align="center" gap="3" wrap="wrap">
              <Heading size="3">精修媒体画廊 ({assets.length})</Heading>
              <Select.Root value={assetTypeFilter} onValueChange={setAssetTypeFilter}>
                <Select.Trigger style={{ width: 120 }} />
                <Select.Content>
                  <Select.Item value="all">全部格式</Select.Item>
                  <Select.Item value="video">视频资产</Select.Item>
                  <Select.Item value="image">图片资产</Select.Item>
                  <Select.Item value="audio">音频资产</Select.Item>
                </Select.Content>
              </Select.Root>
            </Flex>

            <Tabs.List size="1">
              <Tabs.Trigger value="gallery">
                <Flex align="center" gap="1">
                  <LayoutGrid size={12} />
                  <span>画廊视图</span>
                </Flex>
              </Tabs.Trigger>
              <Tabs.Trigger value="table">
                <Flex align="center" gap="1">
                  <List size={12} />
                  <span>指纹明细表</span>
                </Flex>
              </Tabs.Trigger>
            </Tabs.List>
          </Flex>

          {/* 3-Column Visual Gallery */}
          <Tabs.Content value="gallery">
            {assets.length === 0 ? (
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
                  暂无提取资产，粘贴上方视频地址或上传本地文件即可归档至此。
                </Text>
              </Flex>
            ) : (
              <div className="studio-grid-3">
                {assets.map((a) => {
                  const mediaUrl =
                    a.cleaned_url || a.media_url || a.video_url || a.file_url || '';
                  const isCleaned = Boolean(
                    a.dewatermarked || a.watermark_removed || a.clean_status === 'cleaned',
                  );
                  const hamming = a.hamming_dist ?? a.hamming_distance;

                  return (
                    <Card key={String(a.id)} size="2">
                      <Flex direction="column" gap="2">
                        <Flex justify="between" align="center" gap="2">
                          <Flex align="center" gap="1" wrap="wrap">
                            <Badge variant="soft" color="gray">
                              {stripEmojis(a.source_platform || a.platform || 'local')}
                            </Badge>
                            <Badge
                              variant={isCleaned ? 'soft' : 'surface'}
                              color={isCleaned ? 'green' : 'gray'}
                            >
                              {isCleaned ? '已去水印' : '原始流'}
                            </Badge>
                          </Flex>
                          <Button
                            size="1"
                            variant="ghost"
                            color="gray"
                            type="button"
                            onClick={() => void handleDeleteAsset(a.id)}
                          >
                            <Trash2 size={12} />
                          </Button>
                        </Flex>

                        {a.asset_type === 'image' && mediaUrl ? (
                          <img
                            src={safeUrl(mediaUrl)}
                            alt={stripEmojis(a.title)}
                            loading="lazy"
                            style={{
                              width: '100%',
                              height: 168,
                              objectFit: 'cover',
                              borderRadius: 6,
                              background: '#F4F4F5',
                            }}
                          />
                        ) : a.asset_type === 'audio' && mediaUrl ? (
                          <audio
                            src={safeUrl(mediaUrl)}
                            controls
                            preload="metadata"
                            style={{ width: '100%' }}
                          />
                        ) : mediaUrl ? (
                          <video
                            src={safeUrl(mediaUrl)}
                            poster={a.cover_url ? safeUrl(a.cover_url) : undefined}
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
                          title={stripEmojis(a.title)}
                        >
                          {stripEmojis(a.title || `媒体资产 #${a.id}`)}
                        </Text>

                        <Flex justify="between" align="center" className="studio-mono">
                          <Text size="1" color="gray">
                            {a.width && a.height ? `${a.width}×${a.height} · ` : ''}
                            {fmtDuration(a.duration_sec)}
                          </Text>
                          <Text size="1" color="gray">
                            {hamming !== undefined && hamming !== null
                              ? `ΔdHash=${hamming}`
                              : a.dhash_before
                                ? `dHash:${a.dhash_before.slice(0, 8)}`
                                : '—'}
                          </Text>
                        </Flex>

                        <Flex gap="1" wrap="wrap">
                          <Button
                            size="1"
                            variant="surface"
                            color="gray"
                            type="button"
                            disabled={busyKey === `clean-${a.id}`}
                            onClick={() => {
                              setTargetAssetId(String(a.id));
                              void handleCleanAsset(a.id);
                            }}
                          >
                            <Sparkles size={11} />
                            {busyKey === `clean-${a.id}` ? '精修中...' : '去水印精修'}
                          </Button>
                          <Button
                            size="1"
                            variant="surface"
                            color="gray"
                            type="button"
                            onClick={() => {
                              setActiveAssetId(a.id);
                              navigateTo('replicator', {
                                asset_id: a.id,
                                topic: stripEmojis(a.title),
                              });
                            }}
                          >
                            <FlaskConical size={11} />
                            去拆解
                          </Button>
                          <Button
                            size="1"
                            variant="surface"
                            color="gray"
                            type="button"
                            onClick={() => {
                              setActiveAssetId(a.id);
                              navigateTo('omnicut', { asset_id: a.id });
                            }}
                          >
                            <Film size={11} />
                            去剪辑
                          </Button>
                        </Flex>
                      </Flex>
                    </Card>
                  );
                })}
              </div>
            )}
          </Tabs.Content>

          {/* Table View: dHash Fingerprint Details */}
          <Tabs.Content value="table">
            <Table.Root variant="surface" size="1">
              <Table.Header>
                <Table.Row>
                  <Table.ColumnHeaderCell style={{ width: 56 }}>ID</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>资产标题</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>类型 / 平台</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>分辨率 / 体积</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>dHash 汉明距离</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>时间</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>操作</Table.ColumnHeaderCell>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {assets.length === 0 ? (
                  <Table.Row>
                    <Table.Cell colSpan={7}>
                      <Text size="2" color="gray">
                        暂无媒体资产。
                      </Text>
                    </Table.Cell>
                  </Table.Row>
                ) : (
                  assets.map((a) => {
                    const hamming = a.hamming_dist ?? a.hamming_distance;
                    return (
                      <Table.Row key={String(a.id)}>
                        <Table.Cell className="studio-mono">#{a.id}</Table.Cell>
                        <Table.Cell>
                          <Text size="2" weight="medium">
                            {stripEmojis(a.title)}
                          </Text>
                        </Table.Cell>
                        <Table.Cell>
                          <Badge variant="soft" color="gray">
                            {a.asset_type || 'video'} ·{' '}
                            {stripEmojis(a.source_platform || a.platform || 'local')}
                          </Badge>
                        </Table.Cell>
                        <Table.Cell className="studio-mono">
                          {a.width && a.height ? `${a.width}×${a.height}` : fmtBytes(a.size_bytes)}
                        </Table.Cell>
                        <Table.Cell className="studio-mono">
                          {hamming !== undefined && hamming !== null
                            ? `ΔdHash = ${hamming}`
                            : a.dhash_before || '—'}
                        </Table.Cell>
                        <Table.Cell className="studio-mono">{fmtDate(a.created_at)}</Table.Cell>
                        <Table.Cell>
                          <Flex gap="1">
                            <Button
                              size="1"
                              variant="surface"
                              color="gray"
                              type="button"
                              disabled={busyKey === `clean-${a.id}`}
                              onClick={() => void handleCleanAsset(a.id)}
                            >
                              精修
                            </Button>
                            <Button
                              size="1"
                              variant="ghost"
                              color="gray"
                              type="button"
                              onClick={() => void handleDeleteAsset(a.id)}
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
          </Tabs.Content>
        </Tabs.Root>
      </Card>
    </section>
  );
}

export default ExtractorPage;
