import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  Code,
  Dialog,
  Flex,
  Heading,
  SegmentedControl,
  Select,
  Separator,
  Switch,
  Text,
  TextArea,
  TextField,
} from '@radix-ui/themes';
import {
  Activity,
  Blocks,
  BookOpen,
  Clapperboard,
  Copy,
  Cpu,
  Database,
  Download,
  ExternalLink,
  FileCode2,
  FileText,
  GitBranch,
  Layers,
  Mic,
  Play,
  Plug,
  RefreshCw,
  Rss,
  Scissors,
  Search,
  Settings2,
  Share2,
  UserCheck,
  Video,
  Workflow,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, asList, copyPlainText } from '@/lib/api';
import { safeUrl, stripEmojis } from '@/lib/runtime';

const CLEAN_CONNECTOR_NAMES: Record<string, string> = {
  dify_workflow: 'Dify',
  n8n_automation: 'n8n',
  mcp_protocol_hub: 'Model Context Protocol',
  ollama_vllm_llm: 'Ollama / vLLM',
  moneyprinter_turbo: 'MoneyPrinterTurbo',
  comfyui_workflow: 'ComfyUI',
  cosyvoice_gpt_sovits: 'CosyVoice / GPT-SoVITS',
  musetalk_sadtalker: 'MuseTalk',
  ytdlp_sdk: 'yt-dlp',
  douyin_tiktok_api: 'Douyin Download API',
  mediacrawler_bridge: 'MediaCrawler',
  rsshub_wewerss: 'RSSHub / WeWe-RSS',
  crawl4ai_jina: 'Crawl4AI / Jina',
  storm_gpt_researcher: 'Stanford STORM',
  pyjianying_vectcut: 'pyJianYingDraft / VectCut',
  social_auto_upload_postiz: 'Postiz / social-auto-upload',
};

const CONNECTOR_ICONS: Record<string, LucideIcon> = {
  dify_workflow: Workflow,
  n8n_automation: GitBranch,
  mcp_protocol_hub: Plug,
  ollama_vllm_llm: Cpu,
  moneyprinter_turbo: Clapperboard,
  comfyui_workflow: Layers,
  cosyvoice_gpt_sovits: Mic,
  musetalk_sadtalker: UserCheck,
  ytdlp_sdk: Download,
  douyin_tiktok_api: Video,
  mediacrawler_bridge: Database,
  rsshub_wewerss: Rss,
  crawl4ai_jina: FileText,
  storm_gpt_researcher: BookOpen,
  pyjianying_vectcut: Scissors,
  social_auto_upload_postiz: Share2,
};

const ROUTING_MODE_LABELS: Record<string, string> = {
  auto_hybrid: 'Auto-Hybrid 混合路由',
  embedded_native: '内置原生引擎',
  remote_endpoint: '仅远程接入点',
};

function triggerBlobDownload(filename: string, content: string, mimeType: string) {
  if (typeof document === 'undefined') return;
  const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function ConnectorsPage() {
  const [connectors, setConnectors] = useState<Array<Record<string, any>>>([]);
  const [summary, setSummary] = useState<Record<string, any> | null>(null);
  const [category, setCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [probingAll, setProbingAll] = useState<boolean>(false);
  const [probingSingleId, setProbingSingleId] = useState<string>('');
  const [blueprintLoadingKey, setBlueprintLoadingKey] = useState<string>('');

  // Configuration Modal State
  const [configOpen, setConfigOpen] = useState<boolean>(false);
  const [editingConn, setEditingConn] = useState<Record<string, any> | null>(null);
  const [cfgEndpoint, setCfgEndpoint] = useState<string>('');
  const [cfgApiKey, setCfgApiKey] = useState<string>('');
  const [cfgRoutingMode, setCfgRoutingMode] = useState<string>('auto_hybrid');
  const [cfgEnabled, setCfgEnabled] = useState<boolean>(true);
  const [cfgSaving, setCfgSaving] = useState<boolean>(false);

  // Test Invocation Modal State
  const [invokeOpen, setInvokeOpen] = useState<boolean>(false);
  const [invokingConn, setInvokingConn] = useState<Record<string, any> | null>(null);
  const [invokeAction, setInvokeAction] = useState<string>('default');
  const [invokePayloadJson, setInvokePayloadJson] = useState<string>(
    '{\n  "topic": "AI 一人自媒体工作流"\n}',
  );
  const [invokeBusy, setInvokeBusy] = useState<boolean>(false);
  const [invokeResult, setInvokeResult] = useState<Record<string, any> | null>(null);

  const loadConnectors = useCallback(async () => {
    try {
      const res = await api.connectors.list();
      setConnectors(asList<Record<string, any>>(res));
      if (res?.summary && typeof res.summary === 'object') {
        setSummary(res.summary);
      } else if (res && typeof res === 'object') {
        setSummary(res);
      }
    } catch (err) {
      toast.error(`加载接入点列表失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }, []);

  useEffect(() => {
    void loadConnectors();
  }, [loadConnectors]);

  const handleProbeAll = async () => {
    setProbingAll(true);
    try {
      const res = await api.connectors.probeAll();
      if (Array.isArray(res?.connectors)) {
        setConnectors(res.connectors);
      } else {
        await loadConnectors();
      }
      toast.success(
        `并发探活完成 (${res?.duration_ms ?? 0} ms)：远程在线 ${res?.remote_online ?? 0} / 内置就绪 ${res?.native_ready_count ?? 16}`,
      );
    } catch (err) {
      toast.error(`并发探活失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setProbingAll(false);
    }
  };

  const handleProbeOne = async (conn: Record<string, any>) => {
    const cid = String(conn.connector_id || conn.id);
    const cleanName = CLEAN_CONNECTOR_NAMES[cid] || stripEmojis(conn.name);
    setProbingSingleId(cid);
    try {
      const res = await api.connectors.probe(cid);
      await loadConnectors();
      const routeLabel = res?.remote_reachable ? '远程已连' : '内置就绪';
      toast.success(`${cleanName} 探活完成：${routeLabel} (${res?.latency_ms ?? 0} ms)`);
    } catch (err) {
      toast.error(`探活失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setProbingSingleId('');
    }
  };

  const handleDownloadBlueprint = async (
    key:
      | 'n8n_workflow_json'
      | 'dify_openapi_schema'
      | 'mcp_server_config'
      | 'docker_compose_giants_yaml',
  ) => {
    setBlueprintLoadingKey(key);
    try {
      const bp = await api.connectors.blueprints();
      const meta = bp?.files?.[key] || {};
      if (key === 'docker_compose_giants_yaml') {
        const yamlText = String(bp?.docker_compose_giants_yaml || '');
        triggerBlobDownload(
          String(meta.filename || 'docker-compose.giants.yml'),
          yamlText,
          'text/yaml',
        );
      } else {
        const jsonObj = bp?.[key] || {};
        const fallbackNames: Record<string, string> = {
          n8n_workflow_json: 'omnimedia_n8n_workflow.json',
          dify_openapi_schema: 'omnimedia_dify_openapi.json',
          mcp_server_config: 'omnimedia_mcp_config.json',
        };
        triggerBlobDownload(
          String(meta.filename || fallbackNames[key]),
          JSON.stringify(jsonObj, null, 2),
          'application/json',
        );
      }
      toast.success('已导出集成蓝图配置文件');
    } catch (err) {
      toast.error(`导出蓝图失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBlueprintLoadingKey('');
    }
  };

  const openConfigModal = (conn: Record<string, any>) => {
    setEditingConn(conn);
    setCfgEndpoint(String(conn.endpoint_url || conn.default_endpoint || ''));
    setCfgApiKey('');
    setCfgRoutingMode(String(conn.routing_mode || 'auto_hybrid'));
    setCfgEnabled(conn.enabled !== false);
    setConfigOpen(true);
  };

  const handleSaveConfig = async () => {
    if (!editingConn) return;
    const cid = String(editingConn.connector_id || editingConn.id);
    setCfgSaving(true);
    try {
      const payload: Record<string, unknown> = {
        endpoint_url: cfgEndpoint.trim(),
        routing_mode: cfgRoutingMode,
        enabled: cfgEnabled,
      };
      if (cfgApiKey.trim()) {
        payload.api_key = cfgApiKey.trim();
      }
      await api.connectors.configure(cid, payload);
      toast.success('接入点路由配置已保存');
      setConfigOpen(false);
      await loadConnectors();
    } catch (err) {
      toast.error(`保存配置失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setCfgSaving(false);
    }
  };

  const openInvokeModal = (conn: Record<string, any>) => {
    setInvokingConn(conn);
    const actions = Array.isArray(conn.supported_actions) ? conn.supported_actions : ['default'];
    setInvokeAction(String(actions[0] || 'default'));
    setInvokePayloadJson('{\n  "topic": "AI 一人自媒体工作流"\n}');
    setInvokeResult(null);
    setInvokeOpen(true);
  };

  const handleRunInvoke = async () => {
    if (!invokingConn) return;
    const cid = String(invokingConn.connector_id || invokingConn.id);
    let parsedPayload: Record<string, unknown> = {};
    if (invokePayloadJson.trim()) {
      try {
        const obj = JSON.parse(invokePayloadJson);
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
          parsedPayload = obj as Record<string, unknown>;
        } else {
          toast.error('Payload 必须是合法 JSON 对象');
          return;
        }
      } catch (err) {
        toast.error(`Payload JSON 解析失败：${err instanceof Error ? err.message : String(err)}`);
        return;
      }
    }
    setInvokeBusy(true);
    try {
      const res = await api.connectors.invoke(cid, {
        action: invokeAction,
        payload: parsedPayload,
      });
      setInvokeResult(res);
      const viaLabel = res?.routed_via === 'remote_endpoint' ? '远程接入点' : '内置原生引擎';
      toast.success(`试运行完成 (${viaLabel} · ${res?.duration_ms ?? 0} ms)`);
      await loadConnectors();
    } catch (err) {
      toast.error(`试运行失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setInvokeBusy(false);
    }
  };

  const filteredConnectors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return connectors.filter((c) => {
      if (category !== 'all' && c.category !== category) return false;
      if (!q) return true;
      const cid = String(c.connector_id || c.id || '');
      const cleanName = CLEAN_CONNECTOR_NAMES[cid] || stripEmojis(c.name || '');
      const hay = `${cid} ${cleanName} ${c.upstream_repo || ''} ${c.protocol || ''} ${c.description || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [category, connectors, searchQuery]);

  const totalCount = connectors.length || 16;

  return (
    <section id="view-connectors" className="studio-page" aria-label="开源接入点">
      {/* Header + Probe All & 4 Blueprint Export Outline Buttons */}
      <div className="studio-header">
        <div className="studio-header-main">
          <h1 className="studio-title">
            <Blocks size={18} strokeWidth={1.75} />
            <span>开源引擎接入点目录</span>
          </h1>
          <p className="studio-subtitle">
            统一管理 {totalCount} 个旗舰开源组件接入点，支持 Auto-Hybrid 远程优先路由与内置 Python 引擎无缝回退。
          </p>
        </div>

        <Flex gap="2" align="center" wrap="wrap">
          <Button
            size="2"
            type="button"
            disabled={probingAll}
            onClick={() => void handleProbeAll()}
            style={{ backgroundColor: '#18181B', color: '#FAFAFA', cursor: 'pointer' }}
          >
            <RefreshCw size={13} />
            {probingAll ? '并发探活中...' : '并发探活全部接入点'}
          </Button>
        </Flex>
      </div>

      {/* Category SegmentedControl + Search + 4 Blueprint Outline Buttons */}
      <Card size="2" style={{ border: '1px solid #E4E4E7' }}>
        <Flex direction="column" gap="3">
          <Flex justify="between" align="center" wrap="wrap" gap="3">
            <SegmentedControl.Root value={category} onValueChange={setCategory} size="2">
              <SegmentedControl.Item value="all">全部 ({totalCount})</SegmentedControl.Item>
              <SegmentedControl.Item value="agent_workflow">工作流与 Agent</SegmentedControl.Item>
              <SegmentedControl.Item value="av_voice_avatar">音视频与数字人</SegmentedControl.Item>
              <SegmentedControl.Item value="crawler_harvester">采集与解析</SegmentedControl.Item>
              <SegmentedControl.Item value="editorial_matrix">排版与分发</SegmentedControl.Item>
            </SegmentedControl.Root>

            <TextField.Root
              size="2"
              placeholder="搜索组件 / 协议 / 仓库..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{ minWidth: 220 }}
            >
              <TextField.Slot>
                <Search size={13} />
              </TextField.Slot>
            </TextField.Root>
          </Flex>

          <Separator size="4" />

          <Flex justify="between" align="center" wrap="wrap" gap="2">
            <Flex gap="2" align="center" wrap="wrap">
              <Text size="1" color="gray">
                双向集成蓝图导出：
              </Text>
              <Button
                size="1"
                variant="outline"
                color="gray"
                type="button"
                disabled={blueprintLoadingKey === 'n8n_workflow_json'}
                onClick={() => void handleDownloadBlueprint('n8n_workflow_json')}
              >
                <Download size={12} />
                导出 n8n JSON
              </Button>
              <Button
                size="1"
                variant="outline"
                color="gray"
                type="button"
                disabled={blueprintLoadingKey === 'dify_openapi_schema'}
                onClick={() => void handleDownloadBlueprint('dify_openapi_schema')}
              >
                <FileCode2 size={12} />
                Dify OpenAPI 3.1
              </Button>
              <Button
                size="1"
                variant="outline"
                color="gray"
                type="button"
                disabled={blueprintLoadingKey === 'mcp_server_config'}
                onClick={() => void handleDownloadBlueprint('mcp_server_config')}
              >
                <Plug size={12} />
                MCP Server 配置
              </Button>
              <Button
                size="1"
                variant="outline"
                color="gray"
                type="button"
                disabled={blueprintLoadingKey === 'docker_compose_giants_yaml'}
                onClick={() => void handleDownloadBlueprint('docker_compose_giants_yaml')}
              >
                <Layers size={12} />
                docker-compose.giants.yml
              </Button>
            </Flex>

            <Flex gap="2" align="center">
              <Badge variant="surface" color="gray" className="studio-mono">
                远程已连 {summary?.remote_online_count ?? 0}
              </Badge>
              <Badge variant="surface" color="gray" className="studio-mono">
                内置就绪 {summary?.native_ready_count ?? totalCount}
              </Badge>
            </Flex>
          </Flex>
        </Flex>
      </Card>

      {/* 3-Column Vercel Integrations Directory Card Grid */}
      <div className="studio-grid-3">
        {filteredConnectors.map((conn) => {
          const cid = String(conn.connector_id || conn.id);
          const displayName = CLEAN_CONNECTOR_NAMES[cid] || stripEmojis(conn.name || cid);
          const IconComp = CONNECTOR_ICONS[cid] || Blocks;
          const isEnabled = conn.enabled !== false;
          const isRemoteConnected =
            isEnabled &&
            Boolean(conn.remote_reachable) &&
            conn.routing_mode !== 'embedded_native';
          const statusText = !isEnabled
            ? '已停用'
            : isRemoteConnected
              ? '远程已连'
              : '内置就绪';
          const dotColor = !isEnabled ? '#A1A1AA' : '#16A34A';
          const endpointText = String(conn.endpoint_url || conn.default_endpoint || cid);
          const repoSlug = String(conn.upstream_repo || '');
          const repoHref = conn.upstream_url
            ? safeUrl(conn.upstream_url)
            : repoSlug
              ? safeUrl(`https://github.com/${repoSlug}`)
              : '#';

          return (
            <Card
              key={cid}
              size="2"
              style={{
                border: '1px solid #E4E4E7',
                background: '#FFFFFF',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
              }}
            >
              <Flex direction="column" gap="3" style={{ height: '100%' }}>
                {/* Card Top Header: 32x32 #F4F4F5 Icon Box + Project Name + 6px #16A34A Status Dot */}
                <Flex justify="between" align="start" gap="2">
                  <Flex align="center" gap="3" style={{ minWidth: 0 }}>
                    <div
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 7,
                        background: '#F4F4F5',
                        border: '1px solid #E4E4E7',
                        color: '#18181B',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <IconComp size={16} strokeWidth={1.75} />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <Heading
                        size="3"
                        style={{
                          fontSize: 14.5,
                          color: '#18181B',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {displayName}
                      </Heading>
                      {repoSlug && (
                        <a
                          href={repoHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="studio-mono"
                          style={{
                            fontSize: 11,
                            color: '#71717A',
                            textDecoration: 'none',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 3,
                          }}
                        >
                          <span>{repoSlug}</span>
                          <ExternalLink size={10} />
                        </a>
                      )}
                    </div>
                  </Flex>

                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '2px 8px',
                      borderRadius: 999,
                      border: '1px solid #E4E4E7',
                      background: '#FAFAFA',
                      fontSize: 11,
                      color: '#18181B',
                      whiteSpace: 'nowrap',
                      flexShrink: 0,
                    }}
                  >
                    <span
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: '50%',
                        backgroundColor: dotColor,
                        flexShrink: 0,
                      }}
                    />
                    <span>{statusText}</span>
                  </div>
                </Flex>

                {/* Protocol & Routing Mode Badges */}
                <Flex gap="1" wrap="wrap" align="center">
                  <Badge variant="surface" color="gray" size="1" className="studio-mono">
                    {String(conn.protocol || 'REST-API')}
                  </Badge>
                  <Badge variant="soft" color="gray" size="1">
                    {conn.routing_mode === 'embedded_native'
                      ? 'Embedded'
                      : conn.routing_mode === 'remote_endpoint'
                        ? 'Remote'
                        : 'Auto-Hybrid'}
                  </Badge>
                  {typeof conn.last_probe_ms === 'number' && conn.last_probe_ms > 0 && (
                    <Text size="1" color="gray" className="studio-mono">
                      {conn.last_probe_ms} ms
                    </Text>
                  )}
                </Flex>

                {/* Clean Description */}
                <Text
                  size="2"
                  color="gray"
                  style={{
                    lineHeight: 1.55,
                    fontSize: 12.5,
                    flex: 1,
                  }}
                >
                  {stripEmojis(conn.description || '')}
                </Text>

                {/* Monospace Endpoint Line */}
                <div
                  className="studio-mono"
                  style={{
                    padding: '5px 8px',
                    borderRadius: 6,
                    background: '#FAFAFA',
                    border: '1px solid #F4F4F5',
                    fontSize: 11,
                    color: '#52525B',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                  title={endpointText}
                >
                  {endpointText}
                </div>

                {/* Footer Action Row: 配置 + 探活 + 试运行 */}
                <Flex justify="between" align="center" gap="2">
                  <Button
                    size="1"
                    variant="outline"
                    color="gray"
                    type="button"
                    onClick={() => openConfigModal(conn)}
                  >
                    <Settings2 size={12} />
                    配置
                  </Button>

                  <Flex gap="2">
                    <Button
                      size="1"
                      variant="surface"
                      color="gray"
                      type="button"
                      disabled={probingSingleId === cid}
                      onClick={() => void handleProbeOne(conn)}
                    >
                      <Activity size={12} />
                      {probingSingleId === cid ? '探活中' : '探活'}
                    </Button>
                    <Button
                      size="1"
                      variant="soft"
                      color="gray"
                      type="button"
                      onClick={() => openInvokeModal(conn)}
                    >
                      <Play size={12} />
                      试运行
                    </Button>
                  </Flex>
                </Flex>
              </Flex>
            </Card>
          );
        })}
      </div>

      {/* ======================================================================= */}
      {/* DIALOG 1: Connector Configuration Modal                                 */}
      {/* ======================================================================= */}
      <Dialog.Root open={configOpen} onOpenChange={setConfigOpen}>
        <Dialog.Content maxWidth="520px">
          <Dialog.Title>
            配置接入点：
            {editingConn
              ? CLEAN_CONNECTOR_NAMES[String(editingConn.connector_id || editingConn.id)] ||
                stripEmojis(editingConn.name)
              : ''}
          </Dialog.Title>
          <Dialog.Description size="2" color="gray">
            设置外部服务端点 URL、鉴权密钥与 Auto-Hybrid 混合路由策略。
          </Dialog.Description>

          {editingConn && (
            <Flex direction="column" gap="3" mt="3">
              <Flex justify="between" align="center">
                <Code size="2">{String(editingConn.connector_id || editingConn.id)}</Code>
                <Flex align="center" gap="2">
                  <Text size="2">启用接入点</Text>
                  <Switch checked={cfgEnabled} onCheckedChange={setCfgEnabled} />
                </Flex>
              </Flex>

              <Flex direction="column" gap="1">
                <Text size="1" weight="medium" color="gray">
                  Endpoint URL (默认：{String(editingConn.default_endpoint || '')})
                </Text>
                <TextField.Root
                  className="studio-mono"
                  value={cfgEndpoint}
                  onChange={(e) => setCfgEndpoint(e.target.value)}
                  placeholder={String(editingConn.default_endpoint || 'http://127.0.0.1:8080')}
                />
              </Flex>

              <Flex direction="column" gap="1">
                <Text size="1" weight="medium" color="gray">
                  API Key / Bearer Token{' '}
                  {editingConn.api_key_configured
                    ? `(已保存：${editingConn.api_key_masked || '******'})`
                    : '(留空保持不变)'}
                </Text>
                <TextField.Root
                  type="password"
                  value={cfgApiKey}
                  onChange={(e) => setCfgApiKey(e.target.value)}
                  placeholder={
                    editingConn.env_var_hint
                      ? `环境变量提示：${editingConn.env_var_hint}`
                      : '输入可选鉴权密钥...'
                  }
                />
              </Flex>

              <Flex direction="column" gap="1">
                <Text size="1" weight="medium" color="gray">
                  路由策略 (routing_mode)
                </Text>
                <Select.Root value={cfgRoutingMode} onValueChange={setCfgRoutingMode}>
                  <Select.Trigger />
                  <Select.Content>
                    {Object.entries(ROUTING_MODE_LABELS).map(([mode, label]) => (
                      <Select.Item key={mode} value={mode}>
                        {label}
                      </Select.Item>
                    ))}
                  </Select.Content>
                </Select.Root>
              </Flex>

              <Text size="1" color="gray" className="studio-mono">
                内置回退模块：{String(editingConn.native_fallback_module || '')}
              </Text>

              <Flex justify="end" gap="2" mt="2">
                <Dialog.Close>
                  <Button variant="soft" color="gray" type="button">
                    取消
                  </Button>
                </Dialog.Close>
                <Button
                  type="button"
                  disabled={cfgSaving}
                  onClick={() => void handleSaveConfig()}
                  style={{ backgroundColor: '#18181B', color: '#FAFAFA', cursor: 'pointer' }}
                >
                  {cfgSaving ? '保存中...' : '保存配置'}
                </Button>
              </Flex>
            </Flex>
          )}
        </Dialog.Content>
      </Dialog.Root>

      {/* ======================================================================= */}
      {/* DIALOG 2: Connector Test Invocation Modal                               */}
      {/* ======================================================================= */}
      <Dialog.Root open={invokeOpen} onOpenChange={setInvokeOpen}>
        <Dialog.Content maxWidth="620px">
          <Dialog.Title>
            试运行接入点：
            {invokingConn
              ? CLEAN_CONNECTOR_NAMES[String(invokingConn.connector_id || invokingConn.id)] ||
                stripEmojis(invokingConn.name)
              : ''}
          </Dialog.Title>
          <Dialog.Description size="2" color="gray">
            验证远程接入点或内置原生回退引擎的端到端调用响应与耗时。
          </Dialog.Description>

          {invokingConn && (
            <Flex direction="column" gap="3" mt="3">
              <Flex direction="column" gap="1">
                <Text size="1" weight="medium" color="gray">
                  调用动作 (action)
                </Text>
                <Select.Root value={invokeAction} onValueChange={setInvokeAction}>
                  <Select.Trigger />
                  <Select.Content>
                    {(Array.isArray(invokingConn.supported_actions) &&
                    invokingConn.supported_actions.length > 0
                      ? invokingConn.supported_actions
                      : ['default']
                    ).map((act: string) => (
                      <Select.Item key={act} value={act}>
                        {act}
                      </Select.Item>
                    ))}
                  </Select.Content>
                </Select.Root>
              </Flex>

              <Flex direction="column" gap="1">
                <Text size="1" weight="medium" color="gray">
                  请求载荷 (JSON Payload)
                </Text>
                <TextArea
                  rows={5}
                  className="studio-mono"
                  value={invokePayloadJson}
                  onChange={(e) => setInvokePayloadJson(e.target.value)}
                />
              </Flex>

              {invokeResult && (
                <Flex direction="column" gap="2">
                  <Flex justify="between" align="center" wrap="wrap" gap="2">
                    <Flex gap="2" align="center">
                      <Badge
                        color={invokeResult.ok === false ? 'red' : 'green'}
                        variant="soft"
                      >
                        {invokeResult.ok === false ? '执行异常' : '调用成功'}
                      </Badge>
                      <Badge variant="surface" color="gray" className="studio-mono">
                        routed_via: {String(invokeResult.routed_via || 'embedded_native')}
                      </Badge>
                      <Text size="1" color="gray" className="studio-mono">
                        {invokeResult.duration_ms ?? 0} ms
                      </Text>
                    </Flex>

                    <Button
                      size="1"
                      variant="ghost"
                      color="gray"
                      type="button"
                      onClick={() => {
                        void copyPlainText(JSON.stringify(invokeResult.result, null, 2));
                        toast.success('已复制试运行结果');
                      }}
                    >
                      <Copy size={12} />
                      复制
                    </Button>
                  </Flex>

                  <TextArea
                    rows={8}
                    readOnly
                    className="studio-mono"
                    value={JSON.stringify(invokeResult.result, null, 2)
                      .split('\n')
                      .map((ln) =>
                        ln.replace(
                          /(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}|\uFE0F|\u200D)+/gu,
                          '',
                        ),
                      )
                      .join('\n')}
                  />
                </Flex>
              )}

              <Flex justify="end" gap="2" mt="2">
                <Dialog.Close>
                  <Button variant="soft" color="gray" type="button">
                    关闭
                  </Button>
                </Dialog.Close>
                <Button
                  type="button"
                  disabled={invokeBusy}
                  onClick={() => void handleRunInvoke()}
                  style={{ backgroundColor: '#18181B', color: '#FAFAFA', cursor: 'pointer' }}
                >
                  <Play size={13} />
                  {invokeBusy ? '执行中...' : '发送试运行请求'}
                </Button>
              </Flex>
            </Flex>
          )}
        </Dialog.Content>
      </Dialog.Root>
    </section>
  );
}

export default ConnectorsPage;
