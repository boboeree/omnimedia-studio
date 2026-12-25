import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Button,
  Flex,
  Select,
  Switch,
  Table,
  Tabs,
  Text,
  TextField,
} from '@radix-ui/themes';
import {
  CheckCircle2,
  ClipboardPaste,
  Download,
  Film,
  FlaskConical,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Music,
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

const WAVEFORM_BARS = [
  30, 52, 38, 76, 62, 42, 88, 66, 48, 82, 94, 58, 36, 72, 86, 50, 68, 40, 78, 60, 44, 70, 34, 50,
];

const PLATFORM_CN_MAP: Record<string, string> = {
  procedural: '本地素材',
  local: '本地素材',
  uploaded: '本地素材',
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
  wikimedia: '免版权素材',
  pexels: '免版权素材',
  pixabay: '免版权素材',
};

const ASSET_TYPE_CN_MAP: Record<string, string> = {
  video: '视频',
  image: '图片',
  audio: '音频',
};

function localizeAssetSource(raw?: unknown): string {
  const clean = stripEmojis(String(raw || '')).trim();
  if (!clean) return '本地素材';
  const key = clean.toLowerCase();
  if (PLATFORM_CN_MAP[key]) return PLATFORM_CN_MAP[key];
  if (/[\u4e00-\u9fa5]/.test(clean)) return clean;
  if (key.includes('procedural') || key.includes('local')) return '本地素材';
  if (key.includes('bili')) return 'B站';
  if (key.includes('douyin')) return '抖音';
  if (key.includes('xhs') || key.includes('xiaohongshu')) return '小红书';
  if (key.includes('youtube')) return 'YouTube';
  if (key.includes('wikimedia')) return '免版权素材';
  return '网络视频';
}

function cleanAssetTitle(rawTitle: unknown, fallbackId?: string | number): string {
  let clean = stripEmojis(String(rawTitle || '')).trim();
  if (!clean) return fallbackId ? `视频素材 ${fallbackId}` : '未命名素材';
  clean = clean.replace(/^[a-z_]+\s*·\s*/i, '');
  clean = clean.replace(/^video_(\d+)/i, '本地视频 $1');
  clean = clean.replace(/B-Roll/gi, '空镜');
  clean = clean.replace(/\s*\[深度去重\]/g, ' · 已精修');
  clean = clean.replace(/\s*\[提取音频\]/g, ' · 纯音频');
  return clean.trim() || '未命名素材';
}

function formatDropdownTitle(asset: ExtendedMediaAsset): string {
  let base = stripEmojis(String(asset.title || '')).trim();
  base = base.replace(/^[a-z_]+\s*·\s*/i, '');
  base = base.replace(/^video_(\d+)/i, '本地视频 $1');
  base = base.replace(/\s*\[提取音频[^\]]*\]/g, '');
  base = base.replace(/\s*\[深度去重[^\]]*\]/g, '');
  base = base.replace(/B-Roll/gi, '空镜').trim();
  if (!base) base = `视频素材 ${asset.id}`;
  const clipped = base.length > 24 ? `${base.slice(0, 24)}…` : base;
  const src = localizeAssetSource(asset.source_platform || asset.platform);
  const suffix = asset.asset_type === 'audio' ? `${src} · 音频` : src;
  return `${clipped}（${suffix}）`;
}

function formatOriginalityStatus(
  isCleaned: boolean,
  hamming?: number | null,
): { text: string; highlighted: boolean } {
  const dist = hamming !== undefined && hamming !== null ? Number(hamming) : NaN;
  if (Number.isFinite(dist) && dist > 0) {
    return {
      text: `已精修 · 防重差异度 ${dist}`,
      highlighted: true,
    };
  }
  if (isCleaned) {
    return {
      text: '已精修',
      highlighted: true,
    };
  }
  return {
    text: '原始画面',
    highlighted: false,
  };
}

export function ExtractorPage() {
  const syncVersion = useStudioStore((s) => s.syncVersion);
  const navigateTo = useStudioStore((s) => s.navigateTo);
  const setActiveAssetId = useStudioStore((s) => s.setActiveAssetId);
  const refreshOverview = useStudioStore((s) => s.refreshOverview);

  // Step 1: Extract & Upload controls
  const [urlInput, setUrlInput] = useState('');
  const [maxSeconds, setMaxSeconds] = useState('25');
  const [uploadTitle, setUploadTitle] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Step 2: Watermark Removal & Anti-Duplicate Refinement Parameters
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
        } else if (!targetAssetId && list.length > 0) {
          const preferredVideo = list.find((a) => a.asset_type !== 'audio') || list[0];
          setTargetAssetId(String(preferredVideo.id));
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
        toast.success('已读取剪贴板分享链接');
      } else {
        toast.info('剪贴板暂无链接');
      }
    } catch {
      toast.error('无法读取系统剪贴板，请手动粘贴');
    }
  };

  const handleExtractUrl = async (overrideUrl?: string) => {
    const raw = (overrideUrl !== undefined ? overrideUrl : urlInput).trim();
    if (!raw) {
      toast.error('请粘贴抖音、小红书、B站、视频号或 YouTube 分享链接');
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
      toast.success('视频已无水印提取并加入下方素材库');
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
      toast.success(`本地文件「${file.name}」已成功导入素材库`);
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
      toast.error('请先选择需要去水印处理的目标视频');
      return;
    }
    setBusyKey(`clean-${aid}`);
    try {
      const isSubtitleBar = delogoPreset === 'subtitle_bar';
      await api.extractor.clean(aid, {
        delogo_preset: isSubtitleBar ? 'bottom_right' : delogoPreset,
        delogo_regions: isSubtitleBar
          ? [{ x: 0.12, y: 0.82, w: 0.76, h: 0.12 }]
          : undefined,
        crop_black_bars: cropBlackBars,
        color_tweak: colorTweak,
        strip_metadata: stripMeta,
        hflip,
        speed: Number(speed) || 1.02,
      });
      toast.success('已完成视频去水印精修与原创防重处理');
      await loadAssets(aid);
    } catch (err) {
      toast.error(`去水印处理失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteAsset = async (assetId: string | number) => {
    setBusyKey(`del-${assetId}`);
    try {
      await api.extractor.deleteAsset(assetId);
      toast.success('已从素材列表中移除');
      await Promise.all([loadAssets(), refreshOverview()]);
    } catch (err) {
      toast.error(`移除失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const cardSurfaceStyle = {
    background: '#FFFFFF',
    border: '1px solid rgba(15, 23, 42, 0.07)',
    borderRadius: 14,
    padding: 18,
    boxShadow: '0 1px 2px rgba(15, 23, 42, 0.03)',
  } as const;

  return (
    <section
      id="view-extractor"
      className="studio-page"
      aria-label="视频去水印与防搬运精修"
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
              <Wand2 size={15} strokeWidth={2} />
            </span>
            <span>视频去水印与防搬运精修</span>
          </h1>
          <p className="studio-subtitle">
            一键抹除视频四角平台水印与字幕遮罩，支持自动裁黑边、画质微调与原创防重处理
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
          刷新列表
        </Button>
      </div>

      {/* ===================== 2-COLUMN WORKBENCH: STEP 1 & STEP 2 ===================== */}
      <div className="studio-grid-2">
        {/* Step 1 Card: Import Video via Link or Local Upload + Bilibili Quick Demo */}
        <div style={cardSurfaceStyle}>
          <Flex direction="column" gap="3">
            <Flex justify="between" align="center" gap="2">
              <h2
                style={{
                  margin: 0,
                  fontSize: 15,
                  fontWeight: 650,
                  letterSpacing: '-0.015em',
                  color: '#09090B',
                }}
              >
                第一步：导入需要处理的视频
              </h2>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 500,
                  padding: '2px 8px',
                  borderRadius: 999,
                  background: '#F4F4F5',
                  color: '#52525B',
                }}
              >
                链接直提 / 本地上传
              </span>
            </Flex>

            <Flex gap="2" wrap="wrap">
              <TextField.Root
                style={{ flex: 1, minWidth: 200 }}
                placeholder="粘贴抖音、小红书、B站、视频号、YouTube 分享链接或口令..."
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
                粘贴
              </Button>
            </Flex>

            <Flex justify="between" align="center" gap="2" wrap="wrap">
              <Flex align="center" gap="2">
                <Text size="1" style={{ color: '#52525B' }}>
                  截取时长
                </Text>
                <Select.Root value={maxSeconds} onValueChange={setMaxSeconds}>
                  <Select.Trigger style={{ width: 116 }} />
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
                style={{ backgroundColor: '#09090B', color: '#FFFFFF', fontWeight: 600 }}
                disabled={busyKey === 'extract'}
                onClick={() => void handleExtractUrl()}
              >
                <Download size={14} />
                {busyKey === 'extract' ? '正在无水印提取...' : '无水印提取视频'}
              </Button>
            </Flex>

            {/* Local File Upload Row */}
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 10,
                background: '#FAFAFA',
                border: '1px dashed rgba(15, 23, 42, 0.12)',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                flexWrap: 'wrap',
              }}
            >
              <TextField.Root
                size="1"
                style={{ flex: 1, minWidth: 150 }}
                placeholder="自定义素材名称（选填）..."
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
                {busyKey === 'upload' ? '正在上传导入...' : '上传本地视频 / 图片'}
              </Button>
            </div>

            {/* Bilibili Hot Videos One-Click Demo Strip right inside Step 1 */}
            {biliHot.length > 0 ? (
              <div
                style={{
                  paddingTop: 6,
                  borderTop: '1px solid rgba(15, 23, 42, 0.06)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <Flex justify="between" align="center">
                  <Text size="1" weight="bold" style={{ color: '#3F3F46' }}>
                    B站热门视频一键导入试玩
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

                <div className="studio-grid-2" style={{ gap: 8 }}>
                  {biliHot.slice(0, 4).map((item, idx) => (
                    <div
                      key={`${item.bvid || idx}`}
                      style={{
                        padding: '8px 10px',
                        borderRadius: 9,
                        background: '#F9FAFB',
                        border: '1px solid rgba(15, 23, 42, 0.06)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 5,
                        minWidth: 0,
                      }}
                    >
                      <Text
                        size="1"
                        weight="medium"
                        style={{
                          color: '#09090B',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                        title={stripEmojis(item.title)}
                      >
                        {stripEmojis(item.title)}
                      </Text>
                      <Flex justify="between" align="center" gap="2">
                        <Text
                          size="1"
                          style={{
                            color: '#71717A',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {stripEmojis(item.author || 'UP主')} · {fmtDuration(item.duration_sec)}
                        </Text>
                        <Button
                          size="1"
                          variant="surface"
                          color="gray"
                          type="button"
                          disabled={busyKey === 'extract'}
                          onClick={() => void handleExtractUrl(item.url)}
                        >
                          导入
                        </Button>
                      </Flex>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </Flex>
        </div>

        {/* Step 2 Card: Watermark Position Preset & Frame Refinement */}
        <div style={cardSurfaceStyle}>
          <Flex direction="column" gap="3" style={{ height: '100%', justifyContent: 'space-between' }}>
            <Flex direction="column" gap="3">
              <Flex justify="between" align="center" gap="2">
                <h2
                  style={{
                    margin: 0,
                    fontSize: 15,
                    fontWeight: 650,
                    letterSpacing: '-0.015em',
                    color: '#09090B',
                  }}
                >
                  第二步：选择去水印位置与画面精修
                </h2>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 500,
                    padding: '2px 8px',
                    borderRadius: 999,
                    background: '#ECFDF5',
                    color: '#047857',
                  }}
                >
                  智能抹除与原创防重
                </span>
              </Flex>

              <div className="studio-grid-2" style={{ gap: 10 }}>
                <Flex direction="column" gap="1">
                  <Text size="1" weight="medium" style={{ color: '#52525B' }}>
                    选择目标视频
                  </Text>
                  <Select.Root
                    value={targetAssetId || undefined}
                    onValueChange={setTargetAssetId}
                  >
                    <Select.Trigger placeholder="请选择需要处理的视频..." />
                    <Select.Content>
                      {assets.length === 0 ? (
                        <Select.Item value="none" disabled>
                          请先在左侧导入视频
                        </Select.Item>
                      ) : (
                        assets.map((a) => (
                          <Select.Item key={String(a.id)} value={String(a.id)}>
                            {formatDropdownTitle(a)}
                          </Select.Item>
                        ))
                      )}
                    </Select.Content>
                  </Select.Root>
                </Flex>

                <Flex direction="column" gap="1">
                  <Text size="1" weight="medium" style={{ color: '#52525B' }}>
                    水印位置预设
                  </Text>
                  <Select.Root value={delogoPreset} onValueChange={setDelogoPreset}>
                    <Select.Trigger />
                    <Select.Content>
                      <Select.Item value="corners">四角平台水印自动抹除</Select.Item>
                      <Select.Item value="top_right">右上角台标水印抹除</Select.Item>
                      <Select.Item value="bottom_right">右下角账号水印抹除</Select.Item>
                      <Select.Item value="subtitle_bar">底部固定字幕条柔化</Select.Item>
                    </Select.Content>
                  </Select.Root>
                </Flex>
              </div>

              {/* 4 Clean Chinese Switches in a 2x2 Ergonomic Tile Grid */}
              <div className="studio-grid-2" style={{ gap: 8 }}>
                <label
                  style={{
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: '#FAFAFA',
                    border: '1px solid rgba(15, 23, 42, 0.06)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    cursor: 'pointer',
                  }}
                >
                  <Flex direction="column" gap="0">
                    <Text size="2" weight="medium" style={{ color: '#09090B' }}>
                      自动裁剪黑边
                    </Text>
                    <Text size="1" style={{ color: '#71717A' }}>
                      智能识别并切除上下左右黑边
                    </Text>
                  </Flex>
                  <Switch
                    size="1"
                    checked={cropBlackBars}
                    onCheckedChange={setCropBlackBars}
                  />
                </label>

                <label
                  style={{
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: '#FAFAFA',
                    border: '1px solid rgba(15, 23, 42, 0.06)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    cursor: 'pointer',
                  }}
                >
                  <Flex direction="column" gap="0">
                    <Text size="2" weight="medium" style={{ color: '#09090B' }}>
                      画质色彩增强
                    </Text>
                    <Text size="1" style={{ color: '#71717A' }}>
                      微调通透度与对比度防画面查重
                    </Text>
                  </Flex>
                  <Switch size="1" checked={colorTweak} onCheckedChange={setColorTweak} />
                </label>

                <label
                  style={{
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: '#FAFAFA',
                    border: '1px solid rgba(15, 23, 42, 0.06)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    cursor: 'pointer',
                  }}
                >
                  <Flex direction="column" gap="0">
                    <Text size="2" weight="medium" style={{ color: '#09090B' }}>
                      清理文件元信息
                    </Text>
                    <Text size="1" style={{ color: '#71717A' }}>
                      清除原视频拍摄与平台导出痕迹
                    </Text>
                  </Flex>
                  <Switch size="1" checked={stripMeta} onCheckedChange={setStripMeta} />
                </label>

                <label
                  style={{
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: '#FAFAFA',
                    border: '1px solid rgba(15, 23, 42, 0.06)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    cursor: 'pointer',
                  }}
                >
                  <Flex direction="column" gap="0">
                    <Text size="2" weight="medium" style={{ color: '#09090B' }}>
                      画面水平镜像
                    </Text>
                    <Text size="1" style={{ color: '#71717A' }}>
                      适合无文字空镜，含字幕画面慎开
                    </Text>
                  </Flex>
                  <Switch size="1" checked={hflip} onCheckedChange={setHflip} />
                </label>
              </div>
            </Flex>

            <div
              style={{
                paddingTop: 12,
                borderTop: '1px solid rgba(15, 23, 42, 0.06)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
              }}
            >
              <Flex align="center" gap="2">
                <Text size="1" weight="medium" style={{ color: '#52525B' }}>
                  防重微变速
                </Text>
                <Select.Root value={speed} onValueChange={setSpeed}>
                  <Select.Trigger style={{ width: 152 }} />
                  <Select.Content>
                    <Select.Item value="1.02">1.02倍无感微调</Select.Item>
                    <Select.Item value="1.05">1.05倍轻快节奏</Select.Item>
                    <Select.Item value="1.00">保持原速</Select.Item>
                  </Select.Content>
                </Select.Root>
              </Flex>

              <Button
                size="2"
                type="button"
                style={{
                  backgroundColor: '#09090B',
                  color: '#FFFFFF',
                  fontWeight: 600,
                  padding: '0 18px',
                }}
                disabled={!targetAssetId || busyKey !== null}
                onClick={() => void handleCleanAsset()}
              >
                <Sparkles size={14} />
                {busyKey === `clean-${targetAssetId}` ? '正在去水印精修...' : '开始去水印处理'}
              </Button>
            </div>
          </Flex>
        </div>
      </div>

      {/* ===================== BOTTOM GALLERY: 已处理视频与素材库 ===================== */}
      <div style={cardSurfaceStyle}>
        <Tabs.Root
          value={viewMode}
          onValueChange={(v) => setViewMode(v as 'gallery' | 'table')}
        >
          <Flex justify="between" align="center" wrap="wrap" gap="2" mb="3">
            <Flex align="center" gap="3" wrap="wrap">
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
                  已处理视频与素材库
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
                  共 {assets.length} 个
                </span>
              </Flex>

              <Select.Root value={assetTypeFilter} onValueChange={setAssetTypeFilter}>
                <Select.Trigger style={{ width: 122 }} />
                <Select.Content>
                  <Select.Item value="all">全部素材</Select.Item>
                  <Select.Item value="video">视频素材</Select.Item>
                  <Select.Item value="image">图片素材</Select.Item>
                  <Select.Item value="audio">音频素材</Select.Item>
                </Select.Content>
              </Select.Root>
            </Flex>

            <Tabs.List size="1">
              <Tabs.Trigger value="gallery">
                <Flex align="center" gap="1">
                  <LayoutGrid size={12} />
                  <span>卡片视图</span>
                </Flex>
              </Tabs.Trigger>
              <Tabs.Trigger value="table">
                <Flex align="center" gap="1">
                  <List size={12} />
                  <span>处理对比明细</span>
                </Flex>
              </Tabs.Trigger>
            </Tabs.List>
          </Flex>

          {/* 3-Column Visual Card Gallery */}
          <Tabs.Content value="gallery">
            {assets.length === 0 ? (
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
                  暂无待处理视频，在上方粘贴视频分享链接或上传本地文件即可开始去水印精修。
                </Text>
              </Flex>
            ) : (
              <div className="studio-grid-3">
                {assets.map((a) => {
                  const mediaUrl =
                    a.cleaned_url || a.media_url || a.video_url || a.file_url || '';
                  const lowerUrl = mediaUrl.toLowerCase();
                  const isAudio =
                    a.asset_type === 'audio' ||
                    lowerUrl.endsWith('.mp3') ||
                    lowerUrl.endsWith('.wav') ||
                    lowerUrl.endsWith('.m4a');
                  const isImage =
                    a.asset_type === 'image' ||
                    lowerUrl.endsWith('.png') ||
                    lowerUrl.endsWith('.jpg') ||
                    lowerUrl.endsWith('.jpeg') ||
                    lowerUrl.endsWith('.webp');
                  const isCleaned = Boolean(
                    a.dewatermarked || a.watermark_removed || a.clean_status === 'cleaned',
                  );
                  const hamming = a.hamming_dist ?? a.hamming_distance;
                  const statusMeta = formatOriginalityStatus(isCleaned, hamming);
                  const displayTitle = cleanAssetTitle(a.title, a.id);
                  const sourceLabel = localizeAssetSource(a.source_platform || a.platform);
                  const idSeed = Number(a.id || 1);

                  return (
                    <div
                      key={String(a.id)}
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
                        {/* Card Header Badges */}
                        <Flex justify="between" align="center" gap="2">
                          <Flex align="center" gap="1" wrap="wrap">
                            <span
                              style={{
                                fontSize: 11,
                                fontWeight: 500,
                                padding: '2px 8px',
                                borderRadius: 6,
                                background: '#F4F4F5',
                                color: '#3F3F46',
                              }}
                            >
                              {sourceLabel}
                            </span>

                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                                fontSize: 11,
                                fontWeight: 600,
                                padding: '2px 8px',
                                borderRadius: 6,
                                background: isCleaned ? '#ECFDF5' : '#F4F4F5',
                                color: isCleaned ? '#047857' : '#52525B',
                                border: isCleaned
                                  ? '1px solid rgba(16, 185, 129, 0.24)'
                                  : '1px solid rgba(15, 23, 42, 0.06)',
                              }}
                            >
                              {isCleaned ? <CheckCircle2 size={11} /> : null}
                              {isCleaned ? '已去水印' : '原素材'}
                            </span>
                          </Flex>

                          <Button
                            size="1"
                            variant="ghost"
                            color="gray"
                            type="button"
                            onClick={() => void handleDeleteAsset(a.id)}
                            title="移除素材"
                          >
                            <Trash2 size={12} />
                          </Button>
                        </Flex>

                        {/* Uniform 16:9 (156px) Preview Area for Video / Image / Audio */}
                        {isImage && mediaUrl ? (
                          <img
                            src={safeUrl(mediaUrl)}
                            alt={displayTitle}
                            loading="lazy"
                            style={{
                              width: '100%',
                              height: 156,
                              objectFit: 'cover',
                              borderRadius: 10,
                              background: '#F4F4F5',
                              border: '1px solid rgba(15, 23, 42, 0.07)',
                            }}
                          />
                        ) : isAudio ? (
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
                                const shifted =
                                  WAVEFORM_BARS[(bIdx + idSeed) % WAVEFORM_BARS.length];
                                const barHeight = Math.max(
                                  8,
                                  Math.round(((pct + shifted) / 200) * 40),
                                );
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
                            poster={a.cover_url ? safeUrl(a.cover_url) : undefined}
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
                            {isImage ? <ImageIcon size={16} /> : <Film size={16} />}
                            <Text size="1" style={{ color: '#94A3B8' }}>
                              媒体画面预览
                            </Text>
                          </Flex>
                        )}

                        {/* Clean Asset Title */}
                        <Text
                          size="2"
                          weight="medium"
                          style={{
                            color: '#09090B',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                          title={displayTitle}
                        >
                          {displayTitle}
                        </Text>

                        {/* Friendly Chinese Resolution/Duration & Originality Status */}
                        <Flex justify="between" align="center" gap="2">
                          <Text size="1" color="gray" className="studio-mono">
                            {!isAudio && a.width && a.height ? `${a.width}×${a.height} · ` : ''}
                            {fmtDuration(a.duration_sec)}
                          </Text>
                          <span
                            style={{
                              fontSize: 11.5,
                              fontWeight: statusMeta.highlighted ? 600 : 450,
                              color: statusMeta.highlighted ? '#047857' : '#71717A',
                            }}
                          >
                            {statusMeta.text}
                          </span>
                        </Flex>
                      </Flex>

                      {/* 3 Crisp Creator Action Buttons */}
                      <Flex
                        gap="1"
                        wrap="wrap"
                        style={{
                          paddingTop: 8,
                          borderTop: '1px solid rgba(15, 23, 42, 0.06)',
                        }}
                      >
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
                              topic: displayTitle,
                            });
                          }}
                        >
                          <FlaskConical size={11} />
                          去爆款复制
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
                          送去视频剪辑
                        </Button>
                      </Flex>
                    </div>
                  );
                })}
              </div>
            )}
          </Tabs.Content>

          {/* Table View: Friendly Chinese Processing Comparison Details */}
          <Tabs.Content value="table">
            <Table.Root variant="surface" size="1">
              <Table.Header>
                <Table.Row>
                  <Table.ColumnHeaderCell style={{ width: 56 }}>序号</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>视频 / 素材名称</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>来源与类型</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>分辨率 / 大小</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>去水印状态</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>原创防重效果</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>导入时间</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>操作</Table.ColumnHeaderCell>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {assets.length === 0 ? (
                  <Table.Row>
                    <Table.Cell colSpan={8}>
                      <Text size="2" color="gray">
                        暂无视频或图片素材记录。
                      </Text>
                    </Table.Cell>
                  </Table.Row>
                ) : (
                  assets.map((a, idx) => {
                    const isCleaned = Boolean(
                      a.dewatermarked || a.watermark_removed || a.clean_status === 'cleaned',
                    );
                    const hamming = a.hamming_dist ?? a.hamming_distance;
                    const statusMeta = formatOriginalityStatus(isCleaned, hamming);
                    const typeCn = ASSET_TYPE_CN_MAP[String(a.asset_type || 'video')] || '视频';
                    const sourceCn = localizeAssetSource(a.source_platform || a.platform);
                    const displayTitle = cleanAssetTitle(a.title, a.id);

                    return (
                      <Table.Row key={String(a.id)}>
                        <Table.Cell className="studio-mono">
                          {String(idx + 1).padStart(2, '0')}
                        </Table.Cell>
                        <Table.Cell>
                          <Text size="2" weight="medium" style={{ color: '#09090B' }}>
                            {displayTitle}
                          </Text>
                        </Table.Cell>
                        <Table.Cell>
                          <span
                            style={{
                              fontSize: 11.5,
                              padding: '2px 8px',
                              borderRadius: 6,
                              background: '#F4F4F5',
                              color: '#3F3F46',
                            }}
                          >
                            {sourceCn} · {typeCn}
                          </span>
                        </Table.Cell>
                        <Table.Cell className="studio-mono">
                          {a.width && a.height ? `${a.width}×${a.height}` : fmtBytes(a.size_bytes)}
                        </Table.Cell>
                        <Table.Cell>
                          <span
                            style={{
                              fontSize: 11.5,
                              fontWeight: 600,
                              padding: '2px 8px',
                              borderRadius: 6,
                              background: isCleaned ? '#ECFDF5' : '#F4F4F5',
                              color: isCleaned ? '#047857' : '#52525B',
                            }}
                          >
                            {isCleaned ? '已去水印' : '原素材'}
                          </span>
                        </Table.Cell>
                        <Table.Cell>
                          <Text
                            size="1"
                            weight={statusMeta.highlighted ? 'medium' : 'regular'}
                            style={{
                              color: statusMeta.highlighted ? '#047857' : '#71717A',
                            }}
                          >
                            {statusMeta.text}
                          </Text>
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
                              去水印精修
                            </Button>
                            <Button
                              size="1"
                              variant="ghost"
                              color="gray"
                              type="button"
                              onClick={() => void handleDeleteAsset(a.id)}
                              title="移除"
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
      </div>
    </section>
  );
}

export default ExtractorPage;
