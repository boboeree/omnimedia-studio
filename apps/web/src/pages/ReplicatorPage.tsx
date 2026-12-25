import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  Flex,
  Heading,
  Progress,
  Select,
  Separator,
  Table,
  Tabs,
  Text,
  TextArea,
  TextField,
} from '@radix-ui/themes';
import {
  ArrowUpRight,
  CheckCircle2,
  Clapperboard,
  Copy,
  FileText,
  FlaskConical,
  FolderPlus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  api,
  asList,
  copyPlainText,
  fmtDate,
  fmtDuration,
  normalizeArray,
  normalizeObj,
} from '@/lib/api';
import { safeUrl, stripEmojis } from '@/lib/runtime';
import { useStudioStore } from '@/store/useStudioStore';
import type {
  DisassemblyReport,
  MediaAsset,
  TopicDossier,
} from '@/types/models';

interface PersonaPreset {
  id: string;
  label: string;
  tagline: string;
  angle: string;
}

const ANTI_HOMOGENIZATION_PERSONAS: PersonaPreset[] = [
  {
    id: 'tech_architect',
    label: '硬核架构拆解派',
    tagline: '工程实测与单位成本账本',
    angle: '从底层架构机制、实测延迟吞吐与单位成本账本切入，剔除空洞概念渲染',
  },
  {
    id: 'biz_strategist',
    label: '商业纵横观察家',
    tagline: '纵轴演进史 + 横轴竞品终局',
    angle: '拉长时间纵轴复盘产业拐点，横向对比主流路线护城河与商业化留存率',
  },
  {
    id: 'contrarian_critic',
    label: '犀利反常识评论员',
    tagline: '拆穿伪命题与集体盲区',
    angle: '直击行业跟风伪命题与表面繁荣背后的真实痛点，短句高节奏输出独立判断',
  },
  {
    id: 'practitioner_sop',
    label: '一线实战方法论派',
    tagline: '最小闭环 SOP 与避坑清单',
    angle: '聚焦一线团队今天就能跑通的 3 步最小验证闭环、踩坑实录与量化复盘模板',
  },
];

interface ExtendedDisassembly extends DisassemblyReport {
  title?: string;
  kind?: 'video' | 'article' | string;
  target_type?: string;
  skeleton?: Record<string, unknown>;
  pacing_dna?: Record<string, unknown>;
  shots?: Array<Record<string, unknown>>;
  duration_sec?: number;
}

interface ExtendedDossier extends TopicDossier {
  core_angle?: string;
  keywords?: string[] | string;
  evidence_items?: Array<Record<string, unknown>>;
}

function stripMultiline(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val)
    .split('\n')
    .map((ln) => stripEmojis(ln))
    .join('\n')
    .trim();
}

export function ReplicatorPage() {
  const activeTopic = useStudioStore((s) => s.activeTopic);
  const activeAssetId = useStudioStore((s) => s.activeAssetId);
  const viewPayload = useStudioStore((s) => s.viewPayload);
  const syncVersion = useStudioStore((s) => s.syncVersion);
  const setActiveDossier = useStudioStore((s) => s.setActiveDossier);
  const navigateTo = useStudioStore((s) => s.navigateTo);
  const refreshOverview = useStudioStore((s) => s.refreshOverview);

  const [mainTab, setMainTab] = useState('workbench');

  // Left Column: Viral Disassembly Workbench
  const [disMode, setDisMode] = useState<'article' | 'video'>(() =>
    viewPayload?.asset_id || activeAssetId ? 'video' : 'article',
  );
  const [articleUrl, setArticleUrl] = useState(
    typeof viewPayload?.benchmark_url === 'string' ? viewPayload.benchmark_url : '',
  );
  const [sourceText, setSourceText] = useState('');
  const [videoAssetId, setVideoAssetId] = useState<string>(
    viewPayload?.asset_id
      ? String(viewPayload.asset_id)
      : activeAssetId
        ? String(activeAssetId)
        : '',
  );
  const [videoUrlInput, setVideoUrlInput] = useState('');

  const [assets, setAssets] = useState<MediaAsset[]>([]);
  const [disassemblies, setDisassemblies] = useState<ExtendedDisassembly[]>([]);
  const [activeDis, setActiveDis] = useState<ExtendedDisassembly | null>(null);

  // Right Column: 4-Persona Anti-Homogenization Rewrite & Originality Audit
  const [selectedPersonaId, setSelectedPersonaId] = useState('tech_architect');
  const [targetTopic, setTargetTopic] = useState(activeTopic || '');
  const [selectedDossierId, setSelectedDossierId] = useState<string>('auto');
  const [draftText, setDraftText] = useState('');
  const [clonedArticleId, setClonedArticleId] = useState<string | number | null>(null);
  const [clonedVideoId, setClonedVideoId] = useState<string | number | null>(null);
  const [auditReport, setAuditReport] = useState<Record<string, unknown> | null>(null);

  // Tab 2: Dossiers
  const [dossiers, setDossiers] = useState<ExtendedDossier[]>([]);
  const [newDossierTopic, setNewDossierTopic] = useState(activeTopic || '');
  const [newDossierAngle, setNewDossierAngle] = useState('');

  const [busyKey, setBusyKey] = useState<string | null>(null);

  const loadAll = useCallback(async (preferDisId?: string | number | null) => {
    const [disRes, dosRes, astRes] = await Promise.all([
      api.replicator.disassemblies({ limit: 40 }).catch(() => null),
      api.replicator.dossiers(40).catch(() => null),
      api.extractor.assets({ asset_type: 'video', limit: 40 }).catch(() => null),
    ]);

    const disList = asList<ExtendedDisassembly>(disRes, ['disassemblies', 'items']);
    setDisassemblies(disList);
    if (disList.length > 0) {
      const matched =
        preferDisId !== undefined && preferDisId !== null
          ? disList.find((d) => String(d.id) === String(preferDisId)) || disList[0]
          : disList[0];
      if (matched) {
        setActiveDis((prev) => (preferDisId ? matched : prev || matched));
      }
    }

    setDossiers(asList<ExtendedDossier>(dosRes, ['dossiers', 'items']));
    const astList = asList<MediaAsset>(astRes, ['assets', 'items']);
    setAssets(astList);
    if (!videoAssetId && astList[0]) {
      setVideoAssetId(String(astList[0].id));
    }
  }, [videoAssetId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (syncVersion > 0) void loadAll();
  }, [loadAll, syncVersion]);

  useEffect(() => {
    if (viewPayload?.asset_id) {
      setDisMode('video');
      setVideoAssetId(String(viewPayload.asset_id));
    }
    if (typeof viewPayload?.benchmark_url === 'string' && viewPayload.benchmark_url) {
      setArticleUrl(viewPayload.benchmark_url);
    }
    const incomingTopic =
      (typeof viewPayload?.topic === 'string' && viewPayload.topic.trim()) || activeTopic;
    if (incomingTopic) {
      setTargetTopic(stripEmojis(incomingTopic));
      setNewDossierTopic(stripEmojis(incomingTopic));
    }
  }, [activeTopic, viewPayload]);

  const activePersona = useMemo(
    () =>
      ANTI_HOMOGENIZATION_PERSONAS.find((p) => p.id === selectedPersonaId) ||
      ANTI_HOMOGENIZATION_PERSONAS[0],
    [selectedPersonaId],
  );

  const handleDisassembleArticle = async () => {
    if (!articleUrl.trim() && !sourceText.trim()) {
      toast.error('请粘贴对标爆款文章 URL 或原文正文');
      return;
    }
    setBusyKey('dis-article');
    try {
      const res = await api.replicator.disassembleArticle({
        url: articleUrl.trim() || undefined,
        raw_text: sourceText.trim() || undefined,
        title: sourceText.trim().slice(0, 32) || undefined,
        use_llm: true,
      });
      const created: ExtendedDisassembly = res?.disassembly || res;
      setActiveDis(created);
      await loadAll(created?.id);
      toast.success('已完成爆款长文标题公式、开篇钩子与 H2 叙事骨架拆解');
    } catch (err) {
      toast.error(`文章拆解失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleDisassembleVideo = async () => {
    if (!videoAssetId && !videoUrlInput.trim()) {
      toast.error('请选择本地视频素材或输入视频链接');
      return;
    }
    setBusyKey('dis-video');
    try {
      const res = await api.replicator.disassembleVideo({
        asset_id: videoAssetId ? Number(videoAssetId) : undefined,
        source_url: videoUrlInput.trim() || undefined,
        scene_threshold: 0.28,
        use_llm: true,
      });
      const created: ExtendedDisassembly = res?.disassembly || res;
      setActiveDis(created);
      await loadAll(created?.id);
      toast.success('已完成视频分镜转场切点与节奏 DNA 拆解');
    } catch (err) {
      toast.error(`视频拆解失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handlePersonaRewriteArticle = async () => {
    if (!activeDis?.id) {
      toast.error('请先在左侧执行一次拆解或选择一份历史拆解报告');
      return;
    }
    const cleanTopic = stripEmojis(targetTopic).trim();
    if (!cleanTopic) {
      toast.error('请输入重构新稿的目标主题');
      return;
    }

    setBusyKey('clone-article');
    try {
      let dossierIdNum = selectedDossierId !== 'auto' ? Number(selectedDossierId) : 0;
      if (!dossierIdNum) {
        const dRes = await api.replicator
          .createDossier({
            topic: cleanTopic,
            core_angle: `【${activePersona.label}】${activePersona.angle}`,
            use_llm: true,
          })
          .catch(() => null);
        const dCreated = dRes?.dossier || dRes;
        if (dCreated?.id) {
          dossierIdNum = Number(dCreated.id);
        }
      }

      const res = await api.replicator.cloneArticle({
        disassembly_id: Number(activeDis.id),
        dossier_id: dossierIdNum || undefined,
        topic: cleanTopic,
        topic_prompt: `${cleanTopic}（切角要求：${activePersona.angle}）`,
        theme_id: 'vermilion_editorial',
        use_llm: true,
      });

      const art = res?.article || res;
      const md = stripMultiline(art?.markdown_content || art?.markdown || '');
      if (md) setDraftText(md);
      if (art?.id) setClonedArticleId(art.id);
      if (res?.originality && typeof res.originality === 'object') {
        setAuditReport(normalizeObj(res.originality));
      }
      await Promise.all([loadAll(activeDis.id), refreshOverview()]);
      toast.success(`已按「${activePersona.label}」视角完成反同质化重构`);
    } catch (err) {
      toast.error(`重构新稿失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleCloneVideo = async () => {
    if (!activeDis?.id) {
      toast.error('请先选择一份拆解报告');
      return;
    }
    const cleanTopic = stripEmojis(targetTopic).trim() || stripEmojis(activeDis.title || '新选题');
    setBusyKey('clone-video');
    try {
      const res = await api.replicator.cloneVideo({
        disassembly_id: Number(activeDis.id),
        dossier_id: selectedDossierId !== 'auto' ? Number(selectedDossierId) : undefined,
        topic: cleanTopic,
        target_platform: 'douyin',
        use_llm: true,
      });
      const proj = res?.project || res?.video || res;
      if (proj?.id) setClonedVideoId(proj.id);
      if (res?.originality) setAuditReport(normalizeObj(res.originality));
      await refreshOverview();
      toast.success('已复用爆款分镜节奏生成全新短视频工程');
    } catch (err) {
      toast.error(`克隆视频工程失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleRunAudit = async () => {
    if (!draftText.trim()) {
      toast.error('请在右侧文本框中输入或生成待审计的新稿');
      return;
    }
    setBusyKey('audit');
    try {
      const res = await api.replicator.audit({
        draft_text: draftText.trim(),
        source_text: sourceText.trim(),
      });
      setAuditReport(normalizeObj(res?.audit || res));
      toast.success('已完成 3-gram / 5-gram 重合率与敏感违禁词审计');
    } catch (err) {
      toast.error(`原创度审计失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleCreateDossier = async () => {
    const cleanTopic = stripEmojis(newDossierTopic).trim();
    if (!cleanTopic) {
      toast.error('请输入证据档案主题');
      return;
    }
    setBusyKey('create-dossier');
    try {
      const res = await api.replicator.createDossier({
        topic: cleanTopic,
        core_angle: stripEmojis(newDossierAngle).trim(),
        use_llm: true,
      });
      const created = res?.dossier || res;
      if (created?.id) {
        setActiveDossier(created.id, cleanTopic);
        setSelectedDossierId(String(created.id));
      }
      setNewDossierAngle('');
      await Promise.all([loadAll(), refreshOverview()]);
      toast.success('已构建纵横对比选题证据档案');
    } catch (err) {
      toast.error(`创建档案失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const skeleton = useMemo(() => normalizeObj(activeDis?.skeleton), [activeDis]);
  const pacingDna = useMemo(() => normalizeObj(activeDis?.pacing_dna), [activeDis]);
  const disShots = useMemo(
    () => (Array.isArray(activeDis?.shots) ? activeDis.shots : []),
    [activeDis],
  );
  const activeKind = String(activeDis?.kind || activeDis?.target_type || activeDis?.media_type || 'article');

  const auditScore = Number(auditReport?.score ?? auditReport?.originality_score ?? 0);
  const auditRisk = String(auditReport?.risk || 'low');

  return (
    <section id="view-replicator" className="studio-page" aria-label="爆款拆解">
      <div className="studio-header">
        <div className="studio-header-main">
          <h1 className="studio-title">
            <FlaskConical size={18} strokeWidth={1.75} />
            <span>爆款结构拆解与反同质化重构台</span>
          </h1>
          <p className="studio-subtitle">
            提取高传播长文叙事骨架与短视频分镜节奏 DNA，结合四大人设视角差异化换题重构并执行 n-gram 原创度审计。
          </p>
        </div>
        <Button
          size="2"
          variant="surface"
          color="gray"
          type="button"
          onClick={() => void loadAll()}
        >
          <RefreshCw size={14} />
          刷新数据
        </Button>
      </div>

      <Tabs.Root value={mainTab} onValueChange={setMainTab}>
        <Tabs.List size="2">
          <Tabs.Trigger value="workbench">
            双栏结构拆解与四大人设改写 ({disassemblies.length})
          </Tabs.Trigger>
          <Tabs.Trigger value="dossiers">选题证据档案库 ({dossiers.length})</Tabs.Trigger>
        </Tabs.List>

        {/* ==================== TAB 1: 2-COLUMN DISASSEMBLY + 4-PERSONA REWRITE ==================== */}
        <Tabs.Content value="workbench" style={{ paddingTop: 16 }}>
          <div className="studio-grid-2" style={{ alignItems: 'start' }}>
            {/* LEFT COLUMN: Viral Structure & Pacing Disassembler */}
            <Card size="2">
              <Flex direction="column" gap="3">
                <Flex justify="between" align="center" wrap="wrap" gap="2">
                  <Heading size="3">1. 对标样本结构拆解</Heading>
                  <Flex gap="1">
                    <Button
                      size="1"
                      variant={disMode === 'article' ? 'solid' : 'surface'}
                      color="gray"
                      highContrast={disMode === 'article'}
                      type="button"
                      onClick={() => setDisMode('article')}
                    >
                      <FileText size={12} />
                      深度长文拆解
                    </Button>
                    <Button
                      size="1"
                      variant={disMode === 'video' ? 'solid' : 'surface'}
                      color="gray"
                      highContrast={disMode === 'video'}
                      type="button"
                      onClick={() => setDisMode('video')}
                    >
                      <Clapperboard size={12} />
                      视频分镜拆解
                    </Button>
                  </Flex>
                </Flex>

                {disMode === 'article' ? (
                  <Flex direction="column" gap="2">
                    <TextField.Root
                      placeholder="粘贴对标公众号 / 知乎 / 科技长文 URL（选填）..."
                      value={articleUrl}
                      onChange={(e) => setArticleUrl(e.target.value)}
                    />
                    <TextArea
                      rows={6}
                      placeholder="或直接粘贴对标爆款原文 / 口播文稿，自动提取标题公式、开篇钩子、H2 推进弧线与数据故事比..."
                      value={sourceText}
                      onChange={(e) => setSourceText(e.target.value)}
                    />
                    <Button
                      size="2"
                      type="button"
                      style={{ backgroundColor: '#18181B', color: '#FAFAFA' }}
                      disabled={busyKey === 'dis-article'}
                      onClick={() => void handleDisassembleArticle()}
                    >
                      <Sparkles size={14} />
                      {busyKey === 'dis-article' ? '提取叙事骨架中...' : '拆解长文叙事骨架'}
                    </Button>
                  </Flex>
                ) : (
                  <Flex direction="column" gap="2">
                    <Select.Root
                      value={videoAssetId || undefined}
                      onValueChange={setVideoAssetId}
                    >
                      <Select.Trigger placeholder="选择已入库的本地视频素材..." />
                      <Select.Content>
                        {assets.length === 0 ? (
                          <Select.Item value="none" disabled>
                            暂无本地视频资产（可粘贴下方链接直采）
                          </Select.Item>
                        ) : (
                          assets.map((a) => (
                            <Select.Item key={String(a.id)} value={String(a.id)}>
                              #{a.id} · {stripEmojis(a.title).slice(0, 28)}
                            </Select.Item>
                          ))
                        )}
                      </Select.Content>
                    </Select.Root>
                    <TextField.Root
                      placeholder="或粘贴视频 URL 直接拉取并执行 FFmpeg 分镜切点拆解..."
                      value={videoUrlInput}
                      onChange={(e) => setVideoUrlInput(e.target.value)}
                    />
                    <Button
                      size="2"
                      type="button"
                      style={{ backgroundColor: '#18181B', color: '#FAFAFA' }}
                      disabled={busyKey === 'dis-video'}
                      onClick={() => void handleDisassembleVideo()}
                    >
                      <Clapperboard size={14} />
                      {busyKey === 'dis-video' ? '抽帧分析节奏中...' : '拆解视频分镜与节奏 DNA'}
                    </Button>
                  </Flex>
                )}

                <Separator size="4" />

                {/* Historical Disassembly Selector */}
                <Flex justify="between" align="center" gap="2">
                  <Text size="1" weight="bold" color="gray">
                    当前绑定骨架报告
                  </Text>
                  <Select.Root
                    value={activeDis?.id ? String(activeDis.id) : undefined}
                    onValueChange={(idStr) => {
                      const found = disassemblies.find((d) => String(d.id) === idStr);
                      if (found) setActiveDis(found);
                    }}
                  >
                    <Select.Trigger placeholder="切换拆解报告..." style={{ minWidth: 210 }} />
                    <Select.Content>
                      {disassemblies.map((d) => (
                        <Select.Item key={String(d.id)} value={String(d.id)}>
                          #{d.id} [{d.kind || d.media_type}] ·{' '}
                          {stripEmojis(d.title || d.source_title || '报告').slice(0, 20)}
                        </Select.Item>
                      ))}
                    </Select.Content>
                  </Select.Root>
                </Flex>

                {/* Structural DNA Card */}
                {activeDis ? (
                  <Card size="1" style={{ background: '#F9F9FB' }}>
                    <Flex direction="column" gap="2">
                      <Flex justify="between" align="center">
                        <Text size="2" weight="bold">
                          {stripEmojis(activeDis.title || activeDis.source_title || '结构拆解报告')}
                        </Text>
                        <Badge variant="surface" color="gray" className="studio-mono">
                          {activeKind.toUpperCase()}
                        </Badge>
                      </Flex>

                      {activeKind === 'video' ? (
                        <Flex direction="column" gap="2">
                          <Text size="1" color="gray" className="studio-mono">
                            总时长: {fmtDuration(activeDis.duration_sec || pacingDna.total_duration)}{' '}
                            · 镜头数: {disShots.length || String(pacingDna.shot_count ?? 0)} · 均镜长:{' '}
                            {String(pacingDna.avg_shot_sec ?? '—')}s
                          </Text>
                          {disShots.length > 0 ? (
                            <Table.Root variant="surface" size="1">
                              <Table.Header>
                                <Table.Row>
                                  <Table.ColumnHeaderCell style={{ width: 44 }}>
                                    镜号
                                  </Table.ColumnHeaderCell>
                                  <Table.ColumnHeaderCell style={{ width: 95 }}>
                                    时间区间
                                  </Table.ColumnHeaderCell>
                                  <Table.ColumnHeaderCell>画面与节奏描述</Table.ColumnHeaderCell>
                                </Table.Row>
                              </Table.Header>
                              <Table.Body>
                                {disShots.slice(0, 8).map((sh, i) => (
                                  <Table.Row key={i}>
                                    <Table.Cell className="studio-mono">
                                      {String(i + 1).padStart(2, '0')}
                                    </Table.Cell>
                                    <Table.Cell className="studio-mono">
                                      {Number(sh.start_sec ?? 0).toFixed(1)}s -{' '}
                                      {Number(sh.end_sec ?? 0).toFixed(1)}s
                                    </Table.Cell>
                                    <Table.Cell>
                                      <Flex align="center" gap="2">
                                        {sh.keyframe_url ? (
                                          <img
                                            src={safeUrl(sh.keyframe_url)}
                                            alt=""
                                            style={{
                                              width: 44,
                                              height: 28,
                                              objectFit: 'cover',
                                              borderRadius: 4,
                                            }}
                                          />
                                        ) : null}
                                        <Text size="1">
                                          {stripEmojis(
                                            sh.description || sh.function || sh.shot_type || '核心镜头',
                                          )}
                                        </Text>
                                      </Flex>
                                    </Table.Cell>
                                  </Table.Row>
                                ))}
                              </Table.Body>
                            </Table.Root>
                          ) : null}
                        </Flex>
                      ) : (
                        <Flex direction="column" gap="2">
                          <div className="studio-grid-2" style={{ gap: 8 }}>
                            <Card size="1">
                              <Text size="1" color="gray">
                                标题公式
                              </Text>
                              <Text size="2" weight="medium" style={{ display: 'block' }}>
                                {stripEmojis(
                                  skeleton.headline_formula ||
                                    activeDis.hook_formula ||
                                    '冲突设问 + 结论锚点',
                                )}
                              </Text>
                            </Card>
                            <Card size="1">
                              <Text size="1" color="gray">
                                开篇钩子
                              </Text>
                              <Text size="2" weight="medium" style={{ display: 'block' }}>
                                {stripEmojis(skeleton.opening_hook_type || '硬数据对比切入')}
                              </Text>
                            </Card>
                            <Card size="1">
                              <Text size="1" color="gray">
                                段落呼吸节奏
                              </Text>
                              <Text size="1" weight="medium" style={{ display: 'block' }}>
                                {stripEmojis(skeleton.paragraph_rhythm || '均衡短段叙事')}
                              </Text>
                            </Card>
                            <Card size="1">
                              <Text size="1" color="gray">
                                数据 : 故事比 / 收尾 CTA
                              </Text>
                              <Text size="1" className="studio-mono" style={{ display: 'block' }}>
                                {String(skeleton.data_story_ratio || '4:2')} ·{' '}
                                {stripEmojis(skeleton.cta_type || '互动提问')}
                              </Text>
                            </Card>
                          </div>

                          {normalizeArray<string>(skeleton.h2_arc).length > 0 ? (
                            <Flex direction="column" gap="1">
                              <Text size="1" weight="bold" color="gray">
                                H2 章节推进弧线
                              </Text>
                              {normalizeArray<string>(skeleton.h2_arc).map((h, idx) => (
                                <Text key={idx} size="1" className="studio-mono">
                                  {String(idx + 1).padStart(2, '0')}. {stripEmojis(h)}
                                </Text>
                              ))}
                            </Flex>
                          ) : null}
                        </Flex>
                      )}
                    </Flex>
                  </Card>
                ) : (
                  <Text size="2" color="gray">
                    粘贴对标样本点击上方按钮，提取可复用的叙事骨架。
                  </Text>
                )}
              </Flex>
            </Card>

            {/* RIGHT COLUMN: 4-Persona Anti-Homogenization Rewrite & Originality Audit */}
            <Card size="2">
              <Flex direction="column" gap="3">
                <Heading size="3">2. 四大人设反同质化改写与原创审计</Heading>

                {/* 4 Persona Cards */}
                <div className="studio-grid-2" style={{ gap: 8 }}>
                  {ANTI_HOMOGENIZATION_PERSONAS.map((persona) => {
                    const active = persona.id === selectedPersonaId;
                    return (
                      <button
                        key={persona.id}
                        type="button"
                        onClick={() => setSelectedPersonaId(persona.id)}
                        style={{
                          appearance: 'none',
                          textAlign: 'left',
                          padding: '10px 12px',
                          borderRadius: 8,
                          border: active
                            ? '1px solid #18181B'
                            : '1px solid var(--gray-a5)',
                          background: active ? '#18181B' : '#FFFFFF',
                          color: active ? '#FAFAFA' : '#18181B',
                          cursor: 'pointer',
                        }}
                      >
                        <Text
                          size="2"
                          weight="bold"
                          style={{ display: 'block', color: active ? '#FAFAFA' : '#18181B' }}
                        >
                          {persona.label}
                        </Text>
                        <Text
                          size="1"
                          style={{
                            display: 'block',
                            marginTop: 2,
                            color: active ? '#D4D4D8' : '#71717A',
                          }}
                        >
                          {persona.tagline}
                        </Text>
                      </button>
                    );
                  })}
                </div>

                {/* New Topic & Evidence Dossier Binding */}
                <div className="studio-grid-2" style={{ gap: 8 }}>
                  <TextField.Root
                    placeholder="输入换题重构的新主题..."
                    value={targetTopic}
                    onChange={(e) => setTargetTopic(e.target.value)}
                  />
                  <Select.Root value={selectedDossierId} onValueChange={setSelectedDossierId}>
                    <Select.Trigger />
                    <Select.Content>
                      <Select.Item value="auto">自动构建新证据档案</Select.Item>
                      {dossiers.map((d) => (
                        <Select.Item key={String(d.id)} value={String(d.id)}>
                          #{d.id} · {stripEmojis(d.topic).slice(0, 20)}
                        </Select.Item>
                      ))}
                    </Select.Content>
                  </Select.Root>
                </div>

                <Flex gap="2" wrap="wrap">
                  <Button
                    size="2"
                    type="button"
                    style={{ backgroundColor: '#18181B', color: '#FAFAFA' }}
                    disabled={busyKey !== null}
                    onClick={() => void handlePersonaRewriteArticle()}
                  >
                    <Sparkles size={14} />
                    {busyKey === 'clone-article'
                      ? '按人设重构中...'
                      : `按「${activePersona.label}」生成新长文`}
                  </Button>

                  <Button
                    size="2"
                    variant="surface"
                    color="gray"
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => void handleCloneVideo()}
                  >
                    <Clapperboard size={14} />
                    {busyKey === 'clone-video' ? '克隆分镜中...' : '克隆短视频分镜工程'}
                  </Button>
                </Flex>

                {(clonedArticleId || clonedVideoId) ? (
                  <Flex gap="2" wrap="wrap">
                    {clonedArticleId ? (
                      <Button
                        size="1"
                        variant="soft"
                        color="gray"
                        type="button"
                        onClick={() =>
                          navigateTo('editorial', {
                            article_id: clonedArticleId,
                            topic: targetTopic,
                          })
                        }
                      >
                        在公众号排版台打开 #{clonedArticleId}
                        <ArrowUpRight size={12} />
                      </Button>
                    ) : null}
                    {clonedVideoId ? (
                      <Button
                        size="1"
                        variant="soft"
                        color="gray"
                        type="button"
                        onClick={() =>
                          navigateTo('video', {
                            project_id: clonedVideoId,
                            topic: targetTopic,
                          })
                        }
                      >
                        在视频制片台打开 #{clonedVideoId}
                        <ArrowUpRight size={12} />
                      </Button>
                    ) : null}
                  </Flex>
                ) : null}

                <TextArea
                  rows={10}
                  className="studio-mono"
                  style={{ fontSize: 12.5, lineHeight: 1.65 }}
                  placeholder="此处显示按所选人设重构的全新草稿，也可直接粘贴任意草稿执行原创度与违禁词审计..."
                  value={draftText}
                  onChange={(e) => setDraftText(e.target.value)}
                />

                <Flex justify="between" align="center" wrap="wrap" gap="2">
                  <Button
                    size="2"
                    variant="surface"
                    color="gray"
                    type="button"
                    disabled={busyKey === 'audit'}
                    onClick={() => void handleRunAudit()}
                  >
                    <ShieldCheck size={14} />
                    {busyKey === 'audit' ? '审计中...' : '执行 n-gram 原创度与合规审计'}
                  </Button>

                  {draftText ? (
                    <Button
                      size="1"
                      variant="ghost"
                      color="gray"
                      type="button"
                      onClick={() =>
                        void copyPlainText(draftText).then(() =>
                          toast.success('已复制重构新稿 Markdown'),
                        )
                      }
                    >
                      <Copy size={12} />
                      复制新稿
                    </Button>
                  ) : null}
                </Flex>

                {/* Originality Audit Report */}
                {auditReport ? (
                  <Card size="1" style={{ background: '#F9F9FB' }}>
                    <Flex direction="column" gap="2">
                      <Flex justify="between" align="center">
                        <Flex align="center" gap="2">
                          <Text size="2" weight="bold">
                            原创度得分
                          </Text>
                          <Heading size="4" className="studio-mono">
                            {auditScore}/100
                          </Heading>
                        </Flex>
                        <Badge
                          variant="soft"
                          color={
                            auditRisk === 'low'
                              ? 'green'
                              : auditRisk === 'medium'
                                ? 'amber'
                                : 'red'
                          }
                        >
                          {auditRisk === 'low'
                            ? '低重合 · 安全'
                            : auditRisk === 'medium'
                              ? '中等风险'
                              : '高重合警告'}
                        </Badge>
                      </Flex>

                      <Progress value={auditScore} color="gray" />

                      <Text size="1" color="gray" className="studio-mono">
                        3-gram 重合: {String(auditReport.overlap_3gram_pct ?? 0)}% · 5-gram 重合:{' '}
                        {String(auditReport.overlap_5gram_pct ?? 0)}% · 结构差异度:{' '}
                        {Number(auditReport.structure_delta ?? 1).toFixed(2)}
                      </Text>

                      {normalizeArray<string>(auditReport.forbidden_hits).length > 0 ? (
                        <Flex gap="1" wrap="wrap" align="center">
                          <Text size="1" color="red" weight="bold">
                            敏感违禁词:
                          </Text>
                          {normalizeArray<string>(auditReport.forbidden_hits).map((w) => (
                            <Badge key={w} color="red" variant="surface">
                              {stripEmojis(w)}
                            </Badge>
                          ))}
                        </Flex>
                      ) : null}

                      {normalizeArray<string>(auditReport.tips).map((tip, i) => (
                        <Flex key={i} align="start" gap="2">
                          <CheckCircle2 size={13} style={{ marginTop: 2, flexShrink: 0 }} />
                          <Text size="1">{stripEmojis(tip)}</Text>
                        </Flex>
                      ))}
                    </Flex>
                  </Card>
                ) : null}
              </Flex>
            </Card>
          </div>
        </Tabs.Content>

        {/* ==================== TAB 2: TOPIC EVIDENCE DOSSIERS ==================== */}
        <Tabs.Content value="dossiers" style={{ paddingTop: 16 }}>
          <Flex direction="column" gap="3">
            <Card size="2">
              <Flex gap="2" wrap="wrap" align="center">
                <TextField.Root
                  style={{ flex: 1, minWidth: 220 }}
                  placeholder="输入研究选题，自动聚合热榜与情报构建纵横对比证据库..."
                  value={newDossierTopic}
                  onChange={(e) => setNewDossierTopic(e.target.value)}
                />
                <TextField.Root
                  style={{ flex: 1, minWidth: 220 }}
                  placeholder="可选核心论证切角..."
                  value={newDossierAngle}
                  onChange={(e) => setNewDossierAngle(e.target.value)}
                />
                <Button
                  size="2"
                  type="button"
                  style={{ backgroundColor: '#18181B', color: '#FAFAFA' }}
                  disabled={busyKey === 'create-dossier'}
                  onClick={() => void handleCreateDossier()}
                >
                  <FolderPlus size={14} />
                  {busyKey === 'create-dossier' ? '构建档案中...' : '新建选题证据档案'}
                </Button>
              </Flex>
            </Card>

            <Card size="2">
              <Table.Root variant="surface" size="1">
                <Table.Header>
                  <Table.Row>
                    <Table.ColumnHeaderCell style={{ width: 64 }}>编号</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>档案主题</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>核心论证切角</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell style={{ width: 110 }}>创建时间</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell style={{ width: 150 }}>操作</Table.ColumnHeaderCell>
                  </Table.Row>
                </Table.Header>
                <Table.Body>
                  {dossiers.length === 0 ? (
                    <Table.Row>
                      <Table.Cell colSpan={5}>
                        <Text size="2" color="gray">
                          暂无选题档案，在上方输入主题即可建立一手证据库。
                        </Text>
                      </Table.Cell>
                    </Table.Row>
                  ) : (
                    dossiers.map((d) => (
                      <Table.Row key={String(d.id)}>
                        <Table.Cell className="studio-mono">#{d.id}</Table.Cell>
                        <Table.Cell>
                          <Text size="2" weight="medium">
                            {stripEmojis(d.topic)}
                          </Text>
                        </Table.Cell>
                        <Table.Cell>
                          <Text size="1" color="gray">
                            {stripEmojis(d.core_angle || d.notes || '纵横双轴实证对比')}
                          </Text>
                        </Table.Cell>
                        <Table.Cell className="studio-mono">{fmtDate(d.created_at)}</Table.Cell>
                        <Table.Cell>
                          <Flex gap="1">
                            <Button
                              size="1"
                              variant="surface"
                              color="gray"
                              type="button"
                              onClick={() => {
                                setSelectedDossierId(String(d.id));
                                setTargetTopic(stripEmojis(d.topic));
                                setActiveDossier(d.id, d.topic);
                                setMainTab('workbench');
                              }}
                            >
                              用于改写
                            </Button>
                            <Button
                              size="1"
                              variant="ghost"
                              color="gray"
                              type="button"
                              onClick={() =>
                                void api.replicator
                                  .deleteDossier(d.id)
                                  .then(() => loadAll())
                              }
                            >
                              <Trash2 size={12} />
                            </Button>
                          </Flex>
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
    </section>
  );
}

export default ReplicatorPage;
