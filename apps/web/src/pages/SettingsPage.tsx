import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  Code,
  Flex,
  Heading,
  ScrollArea,
  Select,
  Separator,
  Table,
  Tabs,
  Text,
  TextArea,
  TextField,
} from '@radix-ui/themes';
import {
  Activity,
  CheckCircle2,
  Cpu,
  Database,
  ExternalLink,
  FolderOpen,
  GitMerge,
  KeyRound,
  Laptop,
  Layers,
  RefreshCw,
  Save,
  Search,
  SlidersHorizontal,
  User,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, asList, fmtBytes, fmtDate } from '@/lib/api';
import { getRuntime, safeUrl, stripEmojis } from '@/lib/runtime';
import { useStudioStore } from '@/store/useStudioStore';

export function SettingsPage() {
  const viewPayload = useStudioStore((s) => s.viewPayload);
  const syncVersion = useStudioStore((s) => s.syncVersion);
  const checkHealth = useStudioStore((s) => s.checkHealth);

  const [tab, setTab] = useState<string>(
    typeof viewPayload?.tab === 'string' ? viewPayload.tab : 'arch',
  );

  // Architecture & Observability State
  const [arch, setArch] = useState<Record<string, any> | null>(null);
  const [domainEvents, setDomainEvents] = useState<Array<Record<string, any>>>([]);
  const [tableSearch, setTableSearch] = useState<string>('');

  // Models, Keys & Creator Persona State
  const [settingsForm, setSettingsForm] = useState<Record<string, string>>({
    llm_provider: 'openai_compatible',
    llm_base_url: '',
    llm_model: 'gpt-4o-mini',
    llm_api_key: '',
    tts_provider: 'edge_tts',
    tts_default_voice: 'zh-CN-YunxiNeural',
    tts_api_base_url: '',
    tts_api_key: '',
    pexels_api_key: '',
    pixabay_api_key: '',
    image_api_base_url: '',
    image_api_key: '',
    default_wechat_theme: 'vermilion_editorial',
  });
  const [maskedHints, setMaskedHints] = useState<Record<string, string>>({});
  const [voices, setVoices] = useState<Array<Record<string, any>>>([]);
  const [themes, setThemes] = useState<Array<Record<string, any>>>([]);
  const [savingSettings, setSavingSettings] = useState<boolean>(false);

  const [personaForm, setPersonaForm] = useState<Record<string, string>>({
    name: '',
    handle: '',
    positioning: '',
    tone: '',
    experience_bank: '',
    signature_cta: '',
    forbidden_topics: '',
  });
  const [savingPersona, setSavingPersona] = useState<boolean>(false);

  // Desktop & Monorepo State
  const [desktopInfo, setDesktopInfo] = useState<Record<string, any> | null>(null);

  // 28-item OSS Matrix State
  const [ossRows, setOssRows] = useState<Array<Record<string, any>>>([]);
  const [ossSearch, setOssSearch] = useState<string>('');

  const loadAll = useCallback(async () => {
    const [archRes, evRes, setRes, perRes, deskRes, ossRes, voiceRes, themeRes] =
      await Promise.all([
        api.system.architecture().catch(() => null),
        api.system.events(30).catch(() => null),
        api.system.getSettings().catch(() => null),
        api.system.getPersona().catch(() => null),
        api.system.desktopInfo().catch(() => null),
        api.system.ossMatrix().catch(() => null),
        api.system.voices().catch(() => null),
        api.system.themes().catch(() => null),
      ]);

    if (archRes && typeof archRes === 'object') {
      setArch(archRes);
    }
    const loadedEvents = asList<Record<string, any>>(evRes);
    if (loadedEvents.length > 0) {
      setDomainEvents(loadedEvents);
    } else if (Array.isArray(archRes?.recent_events)) {
      setDomainEvents(archRes.recent_events);
    }

    if (setRes && typeof setRes === 'object') {
      const cfg = (setRes as Record<string, any>).settings || setRes;
      const hints: Record<string, string> = {};
      const secretKeys = [
        'llm_api_key',
        'tts_api_key',
        'pexels_api_key',
        'pixabay_api_key',
        'image_api_key',
      ];
      for (const sk of secretKeys) {
        const val = String(cfg[sk] || '');
        if (val.includes('*')) {
          hints[sk] = val;
        }
      }
      setMaskedHints(hints);
      setSettingsForm((prev) => ({
        ...prev,
        llm_provider: String(cfg.llm_provider || prev.llm_provider || 'openai_compatible'),
        llm_base_url: String(cfg.llm_base_url || ''),
        llm_model: String(cfg.llm_model || 'gpt-4o-mini'),
        llm_api_key: '',
        tts_provider: String(cfg.tts_provider || 'edge_tts'),
        tts_default_voice: String(cfg.tts_default_voice || 'zh-CN-YunxiNeural'),
        tts_api_base_url: String(cfg.tts_api_base_url || ''),
        tts_api_key: '',
        pexels_api_key: '',
        pixabay_api_key: '',
        image_api_base_url: String(cfg.image_api_base_url || ''),
        image_api_key: '',
        default_wechat_theme: String(cfg.default_wechat_theme || 'vermilion_editorial'),
      }));
    }

    if (perRes && typeof perRes === 'object') {
      const p = (perRes as Record<string, any>).persona || perRes;
      setPersonaForm({
        name: stripEmojis(p.name || ''),
        handle: stripEmojis(p.handle || ''),
        positioning: stripEmojis(p.positioning || p.audience || ''),
        tone: stripEmojis(p.tone || ''),
        experience_bank: String(p.experience_bank || ''),
        signature_cta: stripEmojis(p.signature_cta || ''),
        forbidden_topics: stripEmojis(p.forbidden_topics || ''),
      });
    }

    if (deskRes && typeof deskRes === 'object') {
      setDesktopInfo(deskRes);
    }

    const matrixList = asList<Record<string, any>>(ossRes, ['matrix', 'items', 'data']);
    if (matrixList.length > 0) {
      setOssRows(matrixList);
    } else if (Array.isArray(archRes?.oss_matrix)) {
      setOssRows(archRes.oss_matrix);
    }

    setVoices(asList<Record<string, any>>(voiceRes));
    setThemes(asList<Record<string, any>>(themeRes));
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (syncVersion > 0) void loadAll();
  }, [loadAll, syncVersion]);

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
      const payload: Record<string, string> = {
        llm_provider: settingsForm.llm_provider,
        llm_base_url: settingsForm.llm_base_url.trim(),
        llm_model: settingsForm.llm_model.trim(),
        tts_provider: settingsForm.tts_provider,
        tts_default_voice: settingsForm.tts_default_voice,
        tts_api_base_url: settingsForm.tts_api_base_url.trim(),
        image_api_base_url: settingsForm.image_api_base_url.trim(),
        default_wechat_theme: settingsForm.default_wechat_theme,
      };
      // Only send secret fields when non-empty so existing stored keys are preserved
      for (const secretKey of [
        'llm_api_key',
        'tts_api_key',
        'pexels_api_key',
        'pixabay_api_key',
        'image_api_key',
      ]) {
        const val = (settingsForm[secretKey] || '').trim();
        if (val) {
          payload[secretKey] = val;
        }
      }
      await api.system.saveSettings({ settings: payload });
      await Promise.all([checkHealth(), loadAll()]);
      toast.success('模型网关、语音 TTS 与视觉素材密钥已保存');
    } catch (err) {
      toast.error(`保存失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSavePersona = async () => {
    setSavingPersona(true);
    try {
      await api.system.savePersona(personaForm);
      toast.success('创作者人设与经历语料库已更新');
      await loadAll();
    } catch (err) {
      toast.error(`保存人设失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSavingPersona(false);
    }
  };

  const sqliteTableEntries = useMemo(() => {
    const rawTables =
      arch?.database?.tables && typeof arch.database.tables === 'object'
        ? (arch.database.tables as Record<string, number>)
        : {};
    const q = tableSearch.trim().toLowerCase();
    return Object.entries(rawTables).filter(([tname]) =>
      q ? tname.toLowerCase().includes(q) : true,
    );
  }, [arch, tableSearch]);

  const topRoutes = useMemo<Array<Record<string, any>>>(() => {
    return Array.isArray(arch?.api_metrics?.top_routes) ? arch.api_metrics.top_routes : [];
  }, [arch]);

  const archLayers = useMemo<Array<Record<string, any>>>(() => {
    return Array.isArray(arch?.layers) ? arch.layers : [];
  }, [arch]);

  const filteredOssRows = useMemo(() => {
    const q = ossSearch.trim().toLowerCase();
    if (!q) return ossRows;
    return ossRows.filter((row) => {
      const hay = `${row.project || row.name || ''} ${row.track || row.category || ''} ${row.license || ''} ${row.adoption || row.role || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [ossRows, ossSearch]);

  const tableCount = Number(arch?.database?.table_count || sqliteTableEntries.length || 33);
  const ossCount = ossRows.length || 28;
  const runtimeMode = getRuntime().getMode();

  return (
    <section id="view-settings" className="studio-page" aria-label="系统设置">
      {/* Studio Header */}
      <div className="studio-header">
        <div className="studio-header-main">
          <h1 className="studio-title">
            <SlidersHorizontal size={18} strokeWidth={1.75} />
            <span>系统架构可观测与模型配置中心</span>
          </h1>
          <p className="studio-subtitle">
            实时监控 SQLite WAL {tableCount} 张归一化表、版本化迁移、API 延迟与 EventBus 领域事件，管理模型密钥与桌面端环境。
          </p>
        </div>

        <Flex gap="2" align="center" wrap="wrap">
          <Badge variant="surface" color="gray" className="studio-mono">
            Runtime: {runtimeMode === 'electron' ? 'Electron Desktop' : 'Web Workspace'}
          </Badge>
          <Button
            size="2"
            variant="outline"
            color="gray"
            type="button"
            onClick={() => void loadAll()}
          >
            <RefreshCw size={13} />
            刷新监控指标
          </Button>
        </Flex>
      </div>

      {/* 4 Crisp Radix Tabs */}
      <Tabs.Root value={tab} onValueChange={setTab}>
        <Tabs.List size="2">
          <Tabs.Trigger value="arch">架构与可观测监控</Tabs.Trigger>
          <Tabs.Trigger value="models">模型与密钥配置</Tabs.Trigger>
          <Tabs.Trigger value="desktop">桌面端与 Monorepo</Tabs.Trigger>
          <Tabs.Trigger value="oss">{ossCount} 项开源技术矩阵</Tabs.Trigger>
        </Tabs.List>

        {/* ===================================================================== */}
        {/* TAB 1: 架构与可观测监控                                                */}
        {/* ===================================================================== */}
        <Tabs.Content value="arch" style={{ paddingTop: 16 }}>
          <Flex direction="column" gap="4">
            {/* 4 KPI Telemetry Cards */}
            <div className="studio-grid-4">
              <Card size="2" style={{ border: '1px solid #E4E4E7' }}>
                <Flex direction="column" gap="1">
                  <Flex justify="between" align="center">
                    <Text size="1" color="gray">
                      SQLite WAL 存储引擎
                    </Text>
                    <Database size={14} color="#71717A" />
                  </Flex>
                  <Heading size="5" className="studio-mono">
                    {tableCount} Tables
                  </Heading>
                  <Text size="1" color="gray" className="studio-mono">
                    {arch?.database?.total_rows ?? 0} rows ·{' '}
                    {fmtBytes(arch?.database?.db_size_bytes)} (
                    {String(arch?.database?.journal_mode || 'WAL')})
                  </Text>
                </Flex>
              </Card>

              <Card size="2" style={{ border: '1px solid #E4E4E7' }}>
                <Flex direction="column" gap="1">
                  <Flex justify="between" align="center">
                    <Text size="1" color="gray">
                      版本化 Schema 迁移
                    </Text>
                    <GitMerge size={14} color="#71717A" />
                  </Flex>
                  <Heading size="5" className="studio-mono">
                    {String(arch?.database?.schema_version || 'v3')}
                  </Heading>
                  <Flex align="center" gap="1">
                    <span
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: '50%',
                        backgroundColor:
                          arch?.migrations?.up_to_date !== false ? '#16A34A' : '#D97706',
                      }}
                    />
                    <Text size="1" color="gray">
                      Migration #{arch?.migrations?.current_version ?? 3} 已同步
                    </Text>
                  </Flex>
                </Flex>
              </Card>

              <Card size="2" style={{ border: '1px solid #E4E4E7' }}>
                <Flex direction="column" gap="1">
                  <Flex justify="between" align="center">
                    <Text size="1" color="gray">
                      HTTP API 延迟遥测
                    </Text>
                    <Activity size={14} color="#71717A" />
                  </Flex>
                  <Heading size="5" className="studio-mono">
                    {arch?.api_metrics?.avg_latency_ms ?? 0} ms
                  </Heading>
                  <Text size="1" color="gray" className="studio-mono">
                    请求 {arch?.api_metrics?.total_requests ?? 0} · P95{' '}
                    {arch?.api_metrics?.p95_latency_ms ?? 0} ms · 错误{' '}
                    {arch?.api_metrics?.error_count ?? 0}
                  </Text>
                </Flex>
              </Card>

              <Card size="2" style={{ border: '1px solid #E4E4E7' }}>
                <Flex direction="column" gap="1">
                  <Flex justify="between" align="center">
                    <Text size="1" color="gray">
                      EventBus 领域事件流
                    </Text>
                    <Layers size={14} color="#71717A" />
                  </Flex>
                  <Heading size="5" className="studio-mono">
                    {arch?.event_bus?.persisted_total ?? arch?.total_events ?? domainEvents.length}
                  </Heading>
                  <Text size="1" color="gray" className="studio-mono">
                    Tools {arch?.agent_runtime?.total_tools ?? 48} · Connectors{' '}
                    {arch?.ecosystem?.total_connectors ?? 16}
                  </Text>
                </Flex>
              </Card>
            </div>

            {/* 6-Layer Architecture Health Cards */}
            {archLayers.length > 0 && (
              <Card size="2" style={{ border: '1px solid #E4E4E7' }}>
                <Heading size="3" mb="3">
                  分层架构健康状态
                </Heading>
                <div className="studio-grid-3">
                  {archLayers.map((layer, idx) => (
                    <div
                      key={`${layer.name}-${idx}`}
                      style={{
                        padding: '10px 12px',
                        borderRadius: 7,
                        border: '1px solid #E4E4E7',
                        background: '#FAFAFA',
                      }}
                    >
                      <Flex justify="between" align="center" gap="2" mb="1">
                        <Text size="2" weight="medium">
                          {stripEmojis(layer.name)}
                        </Text>
                        <span
                          style={{
                            width: 6,
                            height: 6,
                            borderRadius: '50%',
                            backgroundColor: layer.status === 'ok' ? '#16A34A' : '#D97706',
                            flexShrink: 0,
                          }}
                        />
                      </Flex>
                      <Text size="1" color="gray">
                        {stripEmojis(layer.detail).replace(/\u2605/g, '')}
                      </Text>
                    </div>
                  ))}
                </div>
              </Card>
            )}

            {/* 2-Column Deep Tables: SQLite 33 Tables + API Latency & EventBus Stream */}
            <div className="studio-grid-2">
              {/* SQLite WAL 33 Tables Breakdown */}
              <Card size="2" style={{ border: '1px solid #E4E4E7' }}>
                <Flex justify="between" align="center" mb="2" gap="2" wrap="wrap">
                  <Heading size="3">SQLite WAL 归一化表清单 ({tableCount})</Heading>
                  <TextField.Root
                    size="1"
                    placeholder="检索表名..."
                    value={tableSearch}
                    onChange={(e) => setTableSearch(e.target.value)}
                  >
                    <TextField.Slot>
                      <Search size={12} />
                    </TextField.Slot>
                  </TextField.Root>
                </Flex>

                <ScrollArea type="auto" scrollbars="vertical" style={{ maxHeight: 380 }}>
                  <Table.Root variant="surface" size="1">
                    <Table.Header>
                      <Table.Row>
                        <Table.ColumnHeaderCell>数据表名 (Table)</Table.ColumnHeaderCell>
                        <Table.ColumnHeaderCell>记录行数 (Rows)</Table.ColumnHeaderCell>
                      </Table.Row>
                    </Table.Header>
                    <Table.Body>
                      {sqliteTableEntries.map(([tname, count]) => (
                        <Table.Row key={tname}>
                          <Table.Cell>
                            <Code size="1" color="gray">
                              {tname}
                            </Code>
                          </Table.Cell>
                          <Table.Cell className="studio-mono">{count}</Table.Cell>
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </Table.Root>
                </ScrollArea>
              </Card>

              {/* API Latency Top Routes + EventBus Domain Events */}
              <Flex direction="column" gap="3">
                <Card size="2" style={{ border: '1px solid #E4E4E7' }}>
                  <Heading size="3" mb="2">
                    HTTP API 路由延迟统计
                  </Heading>
                  <ScrollArea type="auto" scrollbars="vertical" style={{ maxHeight: 165 }}>
                    <Table.Root variant="surface" size="1">
                      <Table.Header>
                        <Table.Row>
                          <Table.ColumnHeaderCell>路由端点</Table.ColumnHeaderCell>
                          <Table.ColumnHeaderCell>调用次数</Table.ColumnHeaderCell>
                          <Table.ColumnHeaderCell>平均耗时</Table.ColumnHeaderCell>
                        </Table.Row>
                      </Table.Header>
                      <Table.Body>
                        {topRoutes.length === 0 ? (
                          <Table.Row>
                            <Table.Cell colSpan={3}>
                              <Text size="1" color="gray">
                                正在采集请求延迟样本...
                              </Text>
                            </Table.Cell>
                          </Table.Row>
                        ) : (
                          topRoutes.slice(0, 10).map((rt, idx) => (
                            <Table.Row key={`${rt.route || rt.path}-${idx}`}>
                              <Table.Cell className="studio-mono">
                                <Text size="1">{String(rt.path || rt.route || '')}</Text>
                              </Table.Cell>
                              <Table.Cell className="studio-mono">
                                {rt.count ?? rt.hits ?? 1}
                              </Table.Cell>
                              <Table.Cell className="studio-mono">
                                {Number(rt.avg_ms ?? rt.avg_latency_ms ?? 0).toFixed(1)} ms
                              </Table.Cell>
                            </Table.Row>
                          ))
                        )}
                      </Table.Body>
                    </Table.Root>
                  </ScrollArea>
                </Card>

                <Card size="2" style={{ border: '1px solid #E4E4E7' }}>
                  <Heading size="3" mb="2">
                    EventBus 最近领域事件 ({domainEvents.length})
                  </Heading>
                  <ScrollArea type="auto" scrollbars="vertical" style={{ maxHeight: 185 }}>
                    <Table.Root variant="surface" size="1">
                      <Table.Header>
                        <Table.Row>
                          <Table.ColumnHeaderCell>事件类型</Table.ColumnHeaderCell>
                          <Table.ColumnHeaderCell>来源模块</Table.ColumnHeaderCell>
                          <Table.ColumnHeaderCell>时间</Table.ColumnHeaderCell>
                        </Table.Row>
                      </Table.Header>
                      <Table.Body>
                        {domainEvents.length === 0 ? (
                          <Table.Row>
                            <Table.Cell colSpan={3}>
                              <Text size="1" color="gray">
                                暂无领域事件记录。
                              </Text>
                            </Table.Cell>
                          </Table.Row>
                        ) : (
                          domainEvents.map((ev, idx) => (
                            <Table.Row key={String(ev.id || idx)}>
                              <Table.Cell>
                                <Code size="1" color="gray">
                                  {stripEmojis(ev.event_type || ev.topic || 'domain.event')}
                                </Code>
                              </Table.Cell>
                              <Table.Cell className="studio-mono">
                                <Text size="1" color="gray">
                                  {stripEmojis(ev.source_module || ev.source || 'core')}
                                </Text>
                              </Table.Cell>
                              <Table.Cell className="studio-mono">
                                <Text size="1" color="gray">
                                  {fmtDate(ev.created_at)}
                                </Text>
                              </Table.Cell>
                            </Table.Row>
                          ))
                        )}
                      </Table.Body>
                    </Table.Root>
                  </ScrollArea>
                </Card>
              </Flex>
            </div>
          </Flex>
        </Tabs.Content>

        {/* ===================================================================== */}
        {/* TAB 2: 模型与密钥配置 (LLM / TTS / Pexels + Creator Persona)          */}
        {/* ===================================================================== */}
        <Tabs.Content value="models" style={{ paddingTop: 16 }}>
          <div className="studio-grid-2">
            {/* Left: LLM, TTS, Image & Pexels Settings */}
            <Card size="2" style={{ border: '1px solid #E4E4E7' }}>
              <Flex direction="column" gap="3">
                <Flex align="center" gap="2">
                  <KeyRound size={15} />
                  <Heading size="3">LLM / 语音 TTS / 视觉与素材网关配置</Heading>
                </Flex>

                <div className="studio-grid-2">
                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium" color="gray">
                      LLM 服务协议
                    </Text>
                    <Select.Root
                      value={settingsForm.llm_provider}
                      onValueChange={(v) => setSettingsForm((s) => ({ ...s, llm_provider: v }))}
                    >
                      <Select.Trigger />
                      <Select.Content>
                        <Select.Item value="openai_compatible">OpenAI 兼容接口</Select.Item>
                        <Select.Item value="deepseek">DeepSeek API</Select.Item>
                        <Select.Item value="ollama">Ollama 本地网关</Select.Item>
                        <Select.Item value="gemini">Google Gemini</Select.Item>
                      </Select.Content>
                    </Select.Root>
                  </Flex>

                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium" color="gray">
                      主力模型标识
                    </Text>
                    <TextField.Root
                      placeholder="deepseek-chat / gpt-4o-mini / qwen-max"
                      value={settingsForm.llm_model}
                      onChange={(e) =>
                        setSettingsForm((s) => ({ ...s, llm_model: e.target.value }))
                      }
                    />
                  </Flex>
                </div>

                <Flex direction="column" gap="1">
                  <Text size="1" weight="medium" color="gray">
                    LLM API Base URL
                  </Text>
                  <TextField.Root
                    className="studio-mono"
                    placeholder="https://api.deepseek.com/v1 或 http://127.0.0.1:11434/v1"
                    value={settingsForm.llm_base_url}
                    onChange={(e) =>
                      setSettingsForm((s) => ({ ...s, llm_base_url: e.target.value }))
                    }
                  />
                </Flex>

                <Flex direction="column" gap="1">
                  <Text size="1" weight="medium" color="gray">
                    LLM API Key{' '}
                    {maskedHints.llm_api_key ? `(已配置：${maskedHints.llm_api_key})` : ''}
                  </Text>
                  <TextField.Root
                    type="password"
                    placeholder={maskedHints.llm_api_key || 'sk-... (留空保持现有密钥)'}
                    value={settingsForm.llm_api_key}
                    onChange={(e) =>
                      setSettingsForm((s) => ({ ...s, llm_api_key: e.target.value }))
                    }
                  />
                </Flex>

                <Separator size="4" />

                <div className="studio-grid-2">
                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium" color="gray">
                      语音合成引擎 (TTS)
                    </Text>
                    <Select.Root
                      value={settingsForm.tts_provider}
                      onValueChange={(v) => setSettingsForm((s) => ({ ...s, tts_provider: v }))}
                    >
                      <Select.Trigger />
                      <Select.Content>
                        <Select.Item value="edge_tts">Edge-TTS 中文神经网络</Select.Item>
                        <Select.Item value="cosyvoice">CosyVoice / GPT-SoVITS 端点</Select.Item>
                        <Select.Item value="openai_tts">OpenAI Audio Speech</Select.Item>
                      </Select.Content>
                    </Select.Root>
                  </Flex>

                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium" color="gray">
                      默认主播音色
                    </Text>
                    <Select.Root
                      value={settingsForm.tts_default_voice}
                      onValueChange={(v) =>
                        setSettingsForm((s) => ({ ...s, tts_default_voice: v }))
                      }
                    >
                      <Select.Trigger />
                      <Select.Content>
                        {(voices.length > 0
                          ? voices
                          : [
                              { id: 'zh-CN-YunxiNeural', name: '云希 (男声·科普)' },
                              { id: 'zh-CN-XiaoxiaoNeural', name: '晓晓 (女声·知性)' },
                            ]
                        ).map((vc) => (
                          <Select.Item key={String(vc.id)} value={String(vc.id)}>
                            {stripEmojis(vc.name || vc.id)}
                          </Select.Item>
                        ))}
                      </Select.Content>
                    </Select.Root>
                  </Flex>
                </div>

                <div className="studio-grid-2">
                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium" color="gray">
                      自定义 TTS 端点 URL (可选)
                    </Text>
                    <TextField.Root
                      className="studio-mono"
                      placeholder="http://127.0.0.1:9880/v1"
                      value={settingsForm.tts_api_base_url}
                      onChange={(e) =>
                        setSettingsForm((s) => ({ ...s, tts_api_base_url: e.target.value }))
                      }
                    />
                  </Flex>
                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium" color="gray">
                      TTS API Key{' '}
                      {maskedHints.tts_api_key ? `(${maskedHints.tts_api_key})` : ''}
                    </Text>
                    <TextField.Root
                      type="password"
                      placeholder="可选鉴权密钥"
                      value={settingsForm.tts_api_key}
                      onChange={(e) =>
                        setSettingsForm((s) => ({ ...s, tts_api_key: e.target.value }))
                      }
                    />
                  </Flex>
                </div>

                <Separator size="4" />

                <div className="studio-grid-2">
                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium" color="gray">
                      Pexels B-Roll API Key{' '}
                      {maskedHints.pexels_api_key ? `(${maskedHints.pexels_api_key})` : ''}
                    </Text>
                    <TextField.Root
                      type="password"
                      placeholder="免版权高清空镜检索密钥"
                      value={settingsForm.pexels_api_key}
                      onChange={(e) =>
                        setSettingsForm((s) => ({ ...s, pexels_api_key: e.target.value }))
                      }
                    />
                  </Flex>

                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium" color="gray">
                      Pixabay B-Roll API Key{' '}
                      {maskedHints.pixabay_api_key ? `(${maskedHints.pixabay_api_key})` : ''}
                    </Text>
                    <TextField.Root
                      type="password"
                      placeholder="多源视频空镜补充密钥"
                      value={settingsForm.pixabay_api_key}
                      onChange={(e) =>
                        setSettingsForm((s) => ({ ...s, pixabay_api_key: e.target.value }))
                      }
                    />
                  </Flex>
                </div>

                {themes.length > 0 && (
                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium" color="gray">
                      默认公众号内联排版主题
                    </Text>
                    <Select.Root
                      value={settingsForm.default_wechat_theme}
                      onValueChange={(v) =>
                        setSettingsForm((s) => ({ ...s, default_wechat_theme: v }))
                      }
                    >
                      <Select.Trigger />
                      <Select.Content>
                        {themes.map((th) => (
                          <Select.Item key={String(th.id)} value={String(th.id)}>
                            {stripEmojis(th.name || th.id)}
                          </Select.Item>
                        ))}
                      </Select.Content>
                    </Select.Root>
                  </Flex>
                )}

                <Flex justify="end" mt="1">
                  <Button
                    size="2"
                    type="button"
                    disabled={savingSettings}
                    onClick={() => void handleSaveSettings()}
                    style={{ backgroundColor: '#18181B', color: '#FAFAFA', cursor: 'pointer' }}
                  >
                    <Save size={14} />
                    {savingSettings ? '保存中...' : '保存模型与密钥配置'}
                  </Button>
                </Flex>
              </Flex>
            </Card>

            {/* Right: Creator Persona & Anti-Homogenization Corpus */}
            <Card size="2" style={{ border: '1px solid #E4E4E7' }}>
              <Flex direction="column" gap="3">
                <Flex align="center" gap="2">
                  <User size={15} />
                  <Heading size="3">创作者人设与一手经历语料库</Heading>
                </Flex>

                <div className="studio-grid-2">
                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium" color="gray">
                      创作者署名
                    </Text>
                    <TextField.Root
                      value={personaForm.name}
                      onChange={(e) => setPersonaForm((p) => ({ ...p, name: e.target.value }))}
                      placeholder="声浪观察员"
                    />
                  </Flex>
                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium" color="gray">
                      账号标识 (Handle)
                    </Text>
                    <TextField.Root
                      value={personaForm.handle}
                      onChange={(e) => setPersonaForm((p) => ({ ...p, handle: e.target.value }))}
                      placeholder="@OmniMediaStudio"
                    />
                  </Flex>
                </div>

                <Flex direction="column" gap="1">
                  <Text size="1" weight="medium" color="gray">
                    栏目定位与核心受众
                  </Text>
                  <TextField.Root
                    value={personaForm.positioning}
                    onChange={(e) =>
                      setPersonaForm((p) => ({ ...p, positioning: e.target.value }))
                    }
                    placeholder="专注 AI 工程落地与自媒体工作流提效..."
                  />
                </Flex>

                <Flex direction="column" gap="1">
                  <Text size="1" weight="medium" color="gray">
                    叙事语态与文风准则
                  </Text>
                  <TextField.Root
                    value={personaForm.tone}
                    onChange={(e) => setPersonaForm((p) => ({ ...p, tone: e.target.value }))}
                    placeholder="直给判断与具体数字，禁用空泛黑话..."
                  />
                </Flex>

                <Flex direction="column" gap="1">
                  <Text size="1" weight="medium" color="gray">
                    一手实测经历库 (每行一条，供写作 Agent 注入真实细节)
                  </Text>
                  <TextArea
                    rows={5}
                    value={personaForm.experience_bank}
                    onChange={(e) =>
                      setPersonaForm((p) => ({ ...p, experience_bank: e.target.value }))
                    }
                  />
                </Flex>

                <Flex direction="column" gap="1">
                  <Text size="1" weight="medium" color="gray">
                    文末固定互动签名 (Signature CTA)
                  </Text>
                  <TextField.Root
                    value={personaForm.signature_cta}
                    onChange={(e) =>
                      setPersonaForm((p) => ({ ...p, signature_cta: e.target.value }))
                    }
                  />
                </Flex>

                <Flex direction="column" gap="1">
                  <Text size="1" weight="medium" color="gray">
                    禁碰话题边界
                  </Text>
                  <TextField.Root
                    value={personaForm.forbidden_topics}
                    onChange={(e) =>
                      setPersonaForm((p) => ({ ...p, forbidden_topics: e.target.value }))
                    }
                  />
                </Flex>

                <Flex justify="end" mt="1">
                  <Button
                    size="2"
                    variant="outline"
                    color="gray"
                    type="button"
                    disabled={savingPersona}
                    onClick={() => void handleSavePersona()}
                  >
                    <Save size={14} />
                    {savingPersona ? '保存中...' : '保存创作者人设'}
                  </Button>
                </Flex>
              </Flex>
            </Card>
          </div>
        </Tabs.Content>

        {/* ===================================================================== */}
        {/* TAB 3: 桌面端与 Monorepo (api.system.desktopInfo())                   */}
        {/* ===================================================================== */}
        <Tabs.Content value="desktop" style={{ paddingTop: 16 }}>
          <Flex direction="column" gap="3">
            <div className="studio-grid-2">
              {/* Monorepo Topology Card */}
              <Card size="2" style={{ border: '1px solid #E4E4E7' }}>
                <Flex direction="column" gap="3">
                  <Flex align="center" gap="2">
                    <Cpu size={15} />
                    <Heading size="3">Web + Electron Monorepo 拓扑</Heading>
                  </Flex>

                  <Flex direction="column" gap="2">
                    <Flex justify="between" align="center">
                      <Text size="2" color="gray">
                        Monorepo 工程标识
                      </Text>
                      <Code size="2">
                        {String(desktopInfo?.monorepo?.name || 'omnimedia-studio-monorepo')} v
                        {String(desktopInfo?.version || '3.0.0')}
                      </Code>
                    </Flex>
                    <Flex justify="between" align="center">
                      <Text size="2" color="gray">
                        前端工作区栈
                      </Text>
                      <Text size="2">
                        {stripEmojis(
                          desktopInfo?.frontend_stack ||
                            'TypeScript 5 + React 18 + Vite 6 + Radix UI Themes',
                        )}
                      </Text>
                    </Flex>
                    <Flex justify="between" align="center">
                      <Text size="2" color="gray">
                        桌面端 Sidecar 栈
                      </Text>
                      <Text size="2">
                        {stripEmojis(
                          desktopInfo?.desktop_stack || 'Electron + FastAPI + SQLite WAL',
                        )}
                      </Text>
                    </Flex>
                    <Flex justify="between" align="center">
                      <Text size="2" color="gray">
                        Python 领域包数量
                      </Text>
                      <Badge variant="surface" color="gray" className="studio-mono">
                        {desktopInfo?.monorepo?.python_packages_count ?? 16} packages
                      </Badge>
                    </Flex>
                  </Flex>

                  <Separator size="4" />

                  <Flex gap="2" wrap="wrap">
                    {(Array.isArray(desktopInfo?.monorepo?.workspaces)
                      ? desktopInfo.monorepo.workspaces
                      : ['apps/web', 'apps/desktop', 'packages/desktop-bridge']
                    ).map((ws: string) => (
                      <Code key={ws} size="1" color="gray">
                        {ws}
                      </Code>
                    ))}
                  </Flex>

                  <Flex gap="2" wrap="wrap">
                    <Badge
                      color={desktopInfo?.bridge_sdk_exists ? 'green' : 'gray'}
                      variant="soft"
                    >
                      Bridge SDK: {desktopInfo?.bridge_sdk_exists ? 'Ready' : 'Source'}
                    </Badge>
                    <Badge
                      color={desktopInfo?.web_dist_built ? 'green' : 'gray'}
                      variant="soft"
                    >
                      Web Dist: {desktopInfo?.web_dist_built ? 'Built' : 'Dev Server'}
                    </Badge>
                    <Badge
                      color={desktopInfo?.desktop_dist_built ? 'green' : 'gray'}
                      variant="soft"
                    >
                      Electron Main: {desktopInfo?.desktop_dist_built ? 'Compiled' : 'TS Source'}
                    </Badge>
                  </Flex>
                </Flex>
              </Card>

              {/* Electron Build Targets & Runtime Bridge Card */}
              <Card size="2" style={{ border: '1px solid #E4E4E7' }}>
                <Flex direction="column" gap="3">
                  <Flex align="center" gap="2">
                    <Laptop size={15} />
                    <Heading size="3">跨平台桌面端打包目标</Heading>
                  </Flex>

                  <Flex direction="column" gap="2">
                    <Flex justify="between" align="center">
                      <Text size="2" color="gray">
                        App ID
                      </Text>
                      <Code size="2">
                        {String(desktopInfo?.app_id || 'com.omnimedia.studio')}
                      </Code>
                    </Flex>
                    <Flex justify="between" align="center">
                      <Text size="2" color="gray">
                        Electron / Builder 版本
                      </Text>
                      <Text size="2" className="studio-mono">
                        Electron {String(desktopInfo?.electron_version || '33.x')} · Builder{' '}
                        {String(desktopInfo?.electron_builder_version || '25.x')}
                      </Text>
                    </Flex>
                    <Flex justify="between" align="center">
                      <Text size="2" color="gray">
                        当前激活剪映草稿目录
                      </Text>
                      <Code size="1">
                        {String(desktopInfo?.jianying_draft_dir || '~/JianyingPro/Drafts')}
                      </Code>
                    </Flex>
                  </Flex>

                  <Separator size="4" />

                  <Flex gap="2" wrap="wrap">
                    {(Array.isArray(desktopInfo?.targets)
                      ? desktopInfo.targets
                      : [
                          'macOS (.dmg / .zip)',
                          'Windows (.exe NSIS)',
                          'Linux (.AppImage / .deb)',
                        ]
                    ).map((tgt: string) => (
                      <Badge key={tgt} variant="surface" color="gray">
                        <CheckCircle2 size={11} />
                        {stripEmojis(tgt)}
                      </Badge>
                    ))}
                  </Flex>
                </Flex>
              </Card>
            </div>

            {/* Cross-OS JianYing Draft Directory Mapping Table */}
            <Card size="2" style={{ border: '1px solid #E4E4E7' }}>
              <Flex align="center" gap="2" mb="2">
                <FolderOpen size={15} />
                <Heading size="3">剪映专业版 (JianYing Pro) 跨系统草稿目录自动探测规范</Heading>
              </Flex>
              <Table.Root variant="surface" size="1">
                <Table.Header>
                  <Table.Row>
                    <Table.ColumnHeaderCell>操作系统平台</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>标准草稿工程根目录</Table.ColumnHeaderCell>
                  </Table.Row>
                </Table.Header>
                <Table.Body>
                  {Object.entries(
                    (desktopInfo?.jianying_os_paths as Record<string, string>) || {
                      macos: '~/Movies/JianyingPro/User Data/Projects/com.lveditor.draft',
                      macos_mas:
                        '~/Library/Containers/com.lemon.lvpro/Data/Movies/JianyingPro/User Data/Projects/com.lveditor.draft',
                      windows:
                        '%LOCALAPPDATA%\\JianyingPro\\User Data\\Projects\\com.lveditor.draft',
                      linux: '~/JianyingPro/Drafts',
                    },
                  ).map(([osKey, pathStr]) => (
                    <Table.Row key={osKey}>
                      <Table.Cell>
                        <Badge variant="soft" color="gray" className="studio-mono">
                          {osKey}
                        </Badge>
                      </Table.Cell>
                      <Table.Cell>
                        <Code size="1" color="gray">
                          {String(pathStr)}
                        </Code>
                      </Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table.Root>
            </Card>
          </Flex>
        </Tabs.Content>

        {/* ===================================================================== */}
        {/* TAB 4: 28 项开源技术矩阵                                              */}
        {/* ===================================================================== */}
        <Tabs.Content value="oss" style={{ paddingTop: 16 }}>
          <Flex direction="column" gap="3">
            <Card size="2" style={{ border: '1px solid #E4E4E7' }}>
              <Flex justify="between" align="center" wrap="wrap" gap="2">
                <Text size="2" color="gray">
                  全栈集成与参考的 {ossCount} 项开源项目架构矩阵与开源许可证合规说明
                </Text>
                <TextField.Root
                  size="2"
                  placeholder="检索开源项目 / 赛道 / 许可证..."
                  value={ossSearch}
                  onChange={(e) => setOssSearch(e.target.value)}
                  style={{ minWidth: 250 }}
                >
                  <TextField.Slot>
                    <Search size={13} />
                  </TextField.Slot>
                </TextField.Root>
              </Flex>
            </Card>

            <Card size="2" style={{ border: '1px solid #E4E4E7' }}>
              <Table.Root variant="surface" size="1">
                <Table.Header>
                  <Table.Row>
                    <Table.ColumnHeaderCell>#</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>开源项目 (Repository)</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>技术赛道</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>许可证 (License)</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>架构集成与合规实现方式</Table.ColumnHeaderCell>
                  </Table.Row>
                </Table.Header>
                <Table.Body>
                  {filteredOssRows.map((row, idx) => {
                    const projectName = stripEmojis(row.project || row.name || '');
                    const trackName = stripEmojis(row.track || row.category || '');
                    const adoptionDesc = stripEmojis(row.adoption || row.role || '');
                    const repoHref = row.url ? safeUrl(row.url) : '';

                    return (
                      <Table.Row key={`${projectName}-${idx}`}>
                        <Table.Cell className="studio-mono">{idx + 1}</Table.Cell>
                        <Table.Cell>
                          {repoHref && repoHref !== '#' ? (
                            <a
                              href={repoHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="studio-mono"
                              style={{
                                color: '#18181B',
                                fontWeight: 600,
                                textDecoration: 'none',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                              }}
                            >
                              <span>{projectName}</span>
                              <ExternalLink size={11} color="#71717A" />
                            </a>
                          ) : (
                            <Text weight="medium" className="studio-mono">
                              {projectName}
                            </Text>
                          )}
                        </Table.Cell>
                        <Table.Cell>
                          <Badge variant="soft" color="gray" size="1">
                            {trackName}
                          </Badge>
                        </Table.Cell>
                        <Table.Cell className="studio-mono">
                          <Code size="1" color="gray">
                            {stripEmojis(row.license || 'MIT')}
                          </Code>
                        </Table.Cell>
                        <Table.Cell style={{ maxWidth: 460 }}>
                          <Text size="1" color="gray" style={{ lineHeight: 1.5 }}>
                            {adoptionDesc}
                          </Text>
                        </Table.Cell>
                      </Table.Row>
                    );
                  })}
                </Table.Body>
              </Table.Root>
            </Card>
          </Flex>
        </Tabs.Content>
      </Tabs.Root>
    </section>
  );
}

export default SettingsPage;
