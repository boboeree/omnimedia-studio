import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Button,
  Code,
  Dialog,
  Flex,
  Select,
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
import { useStudioStore } from '@/store/useStudioStore';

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

const CATEGORY_TABS = [
  { key: 'all', label: '全部' },
  { key: 'agent_workflow', label: '工作流与 Agent' },
  { key: 'av_voice_avatar', label: '音视频与数字人' },
  { key: 'crawler_harvester', label: '采集与解析' },
  { key: 'editorial_matrix', label: '排版与分发' },
] as const;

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
  const syncVersion = useStudioStore((s) => s.syncVersion);
  const [connectors, setConnectors] = useState<Array<Record<string, any>>>([]);
  const [summary, setSummary] = useState<Record<string, any> | null>(null);
  const [category, setCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [probingAll, setProbingAll] = useState<boolean>(false);
  const [probingSingleId, setProbingSingleId] = useState<string>('');
  const [blueprintLoadingKey, setBlueprintLoadingKey] = useState<string>('');
  const [hoveredCid, setHoveredCid] = useState<string | null>(null);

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

  useEffect(() => {
    if (syncVersion > 0) void loadConnectors();
  }, [loadConnectors, syncVersion]);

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
        `并发探活完成 (${res?.duration_ms ?? 0} ms)：远程在线 ${res?.remote_online ?? 0} / Auto-Hybrid 就绪 ${res?.native_ready_count ?? 16}`,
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
      const routeLabel = res?.remote_reachable ? '远程已连' : 'Auto-Hybrid 就绪';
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
  const remoteOnlineCount = Number(summary?.remote_online_count ?? 0);
  const nativeReadyCount = Number(summary?.native_ready_count ?? totalCount);

  return (
    <section
      id="view-connectors"
      className="studio-page"
      aria-label="开源接入点"
      style={{ gap: 18 }}
    >
      {/* ===================== VERCEL MARKETPLACE HEADER & BLUEPRINT STRIP ===================== */}
      <header style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          {/* Left: Title & Live Status Pill */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div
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
              <Blocks size={15} strokeWidth={2} />
            </div>

            <h1
              style={{
                margin: 0,
                fontSize: 18,
                fontWeight: 650,
                letterSpacing: '-0.02em',
                color: '#09090B',
                whiteSpace: 'nowrap',
              }}
            >
              开源引擎接入点目录
            </h1>

            <span
              className="studio-mono"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                height: 24,
                padding: '0 10px',
                borderRadius: 999,
                background: '#ECFDF5',
                color: '#065F46',
                fontSize: 11.5,
                fontWeight: 600,
                whiteSpace: 'nowrap',
              }}
            >
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  background: '#10B981',
                }}
              />
              {nativeReadyCount}/{totalCount} Auto-Hybrid 就绪 · 远程在线 {remoteOnlineCount}
            </span>
          </div>

          {/* Right: Blueprint Quick Export Pills + Probe All CTA */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {(
              [
                { key: 'n8n_workflow_json', label: 'n8n JSON', Icon: Download },
                { key: 'dify_openapi_schema', label: 'Dify OpenAPI', Icon: FileCode2 },
                { key: 'mcp_server_config', label: 'MCP 配置', Icon: Plug },
                { key: 'docker_compose_giants_yaml', label: 'Docker Compose', Icon: Layers },
              ] as const
            ).map(({ key, label, Icon }) => (
              <button
                key={key}
                type="button"
                disabled={blueprintLoadingKey === key}
                onClick={() => void handleDownloadBlueprint(key)}
                style={{
                  appearance: 'none',
                  border: 'none',
                  height: 30,
                  padding: '0 10px',
                  borderRadius: 8,
                  background: '#F4F4F5',
                  color: '#3F3F46',
                  fontSize: 12,
                  fontWeight: 500,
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

            <button
              type="button"
              disabled={probingAll}
              onClick={() => void handleProbeAll()}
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
                cursor: probingAll ? 'wait' : 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              <RefreshCw size={12} />
              {probingAll ? '并发探活中...' : '并发探活全部'}
            </button>
          </div>
        </div>

        {/* Airy Category Segmented Pill Bar + Search */}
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
            aria-label="接入点分类筛选"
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
            {CATEGORY_TABS.map((item) => {
              const active = category === item.key;
              const labelText = item.key === 'all' ? `全部 (${totalCount})` : item.label;
              return (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setCategory(item.key)}
                  style={{
                    appearance: 'none',
                    border: 'none',
                    height: 29,
                    padding: '0 12px',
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
                  {labelText}
                </button>
              );
            })}
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 7,
              height: 34,
              padding: '0 12px',
              borderRadius: 9,
              background: '#F4F4F5',
              width: 240,
            }}
          >
            <Search size={13} color="#71717A" />
            <input
              type="text"
              placeholder="搜索组件 / 协议 / 仓库..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                width: '100%',
                border: 'none',
                outline: 'none',
                background: 'transparent',
                fontSize: 12.5,
                color: '#09090B',
                fontFamily: 'inherit',
              }}
            />
          </div>
        </div>
      </header>

      {/* ===================== VERCEL MARKETPLACE 3-COLUMN INTEGRATION GRID ===================== */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))',
          gap: 14,
        }}
      >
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
              : conn.routing_mode === 'embedded_native'
                ? '内置就绪'
                : 'Auto-Hybrid 就绪';
          const dotColor = !isEnabled ? '#A1A1AA' : '#10B981';

          const endpointText = String(conn.endpoint_url || conn.default_endpoint || cid);
          const repoSlug = String(conn.upstream_repo || '');
          const repoHref = conn.upstream_url
            ? safeUrl(conn.upstream_url)
            : repoSlug
              ? safeUrl(`https://github.com/${repoSlug}`)
              : '#';
          const isHovered = hoveredCid === cid;

          return (
            <article
              key={cid}
              onMouseEnter={() => setHoveredCid(cid)}
              onMouseLeave={() => setHoveredCid(null)}
              style={{
                borderRadius: 14,
                padding: 18,
                background: '#FFFFFF',
                boxShadow: isHovered
                  ? '0 6px 20px -6px rgba(15, 23, 42, 0.08), 0 0 0 1px rgba(15, 23, 42, 0.11)'
                  : '0 1px 3px rgba(15, 23, 42, 0.03), 0 0 0 1px rgba(15, 23, 42, 0.065)',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: 14,
                minWidth: 0,
                transition: 'box-shadow 140ms ease',
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {/* Card Top: 36x36 #F4F4F5 Icon Tile + Title/Repo + Green Auto-Hybrid Status Dot */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    gap: 10,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 11, minWidth: 0 }}>
                    <div
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: 10,
                        background: '#F4F4F5',
                        color: '#09090B',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <IconComp size={17} strokeWidth={1.8} />
                    </div>

                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: 14.5,
                          fontWeight: 650,
                          letterSpacing: '-0.01em',
                          color: '#09090B',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {displayName}
                      </div>

                      {repoSlug ? (
                        <a
                          href={repoHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="studio-mono"
                          style={{
                            marginTop: 2,
                            fontSize: 11,
                            color: '#71717A',
                            textDecoration: 'none',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 3,
                            maxWidth: '100%',
                          }}
                        >
                          <span
                            style={{
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {repoSlug}
                          </span>
                          <ExternalLink size={10} style={{ flexShrink: 0 }} />
                        </a>
                      ) : null}
                    </div>
                  </div>

                  {/* Green Auto-Hybrid 就绪 Status Dot Pill */}
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '3px 9px',
                      borderRadius: 999,
                      background: !isEnabled ? '#F4F4F5' : '#F0FDF4',
                      color: !isEnabled ? '#71717A' : '#166534',
                      fontSize: 11,
                      fontWeight: 600,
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
                  </span>
                </div>

                {/* Concise Description */}
                <div
                  style={{
                    fontSize: 12.5,
                    lineHeight: 1.58,
                    color: '#52525B',
                  }}
                >
                  {stripEmojis(conn.description || '')}
                </div>

                {/* Whisper-Clean Protocol & Endpoint Micro-Strip */}
                <div
                  className="studio-mono"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 11,
                    color: '#71717A',
                    minWidth: 0,
                  }}
                  title={endpointText}
                >
                  <span
                    style={{
                      padding: '1px 6px',
                      borderRadius: 5,
                      background: '#F4F4F5',
                      color: '#3F3F46',
                      fontWeight: 550,
                      whiteSpace: 'nowrap',
                      flexShrink: 0,
                    }}
                  >
                    {String(conn.protocol || 'REST-API')}
                  </span>

                  <span
                    style={{
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      flex: 1,
                    }}
                  >
                    {endpointText}
                  </span>

                  {typeof conn.last_probe_ms === 'number' && conn.last_probe_ms > 0 ? (
                    <span style={{ color: '#10B981', fontWeight: 600, flexShrink: 0 }}>
                      {conn.last_probe_ms}ms
                    </span>
                  ) : null}
                </div>
              </div>

              {/* Clean Footer Actions */}
              <div
                style={{
                  paddingTop: 11,
                  borderTop: '1px solid rgba(15, 23, 42, 0.055)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <button
                  type="button"
                  onClick={() => openConfigModal(conn)}
                  style={{
                    appearance: 'none',
                    border: 'none',
                    background: 'transparent',
                    color: '#52525B',
                    height: 28,
                    padding: '0 8px',
                    borderRadius: 7,
                    fontSize: 12,
                    fontWeight: 550,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <Settings2 size={12} />
                  配置
                </button>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button
                    type="button"
                    disabled={probingSingleId === cid}
                    onClick={() => void handleProbeOne(conn)}
                    style={{
                      appearance: 'none',
                      border: 'none',
                      background: '#F4F4F5',
                      color: '#27272A',
                      height: 28,
                      padding: '0 10px',
                      borderRadius: 7,
                      fontSize: 12,
                      fontWeight: 550,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      cursor: probingSingleId === cid ? 'wait' : 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <Activity size={12} />
                    {probingSingleId === cid ? '探活中' : '探活'}
                  </button>

                  <button
                    type="button"
                    onClick={() => openInvokeModal(conn)}
                    style={{
                      appearance: 'none',
                      border: 'none',
                      background: '#09090B',
                      color: '#FFFFFF',
                      height: 28,
                      padding: '0 11px',
                      borderRadius: 7,
                      fontSize: 12,
                      fontWeight: 550,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <Play size={11} fill="currentColor" />
                    试运行
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {/* ===================== DIALOG 1: CONNECTOR CONFIGURATION MODAL ===================== */}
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

          {editingConn ? (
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
                  style={{ backgroundColor: '#09090B', color: '#FFFFFF', cursor: 'pointer' }}
                >
                  {cfgSaving ? '保存中...' : '保存配置'}
                </Button>
              </Flex>
            </Flex>
          ) : null}
        </Dialog.Content>
      </Dialog.Root>

      {/* ===================== DIALOG 2: CONNECTOR TEST INVOCATION MODAL ===================== */}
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

          {invokingConn ? (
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

              {invokeResult ? (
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
                      .map((ln) => stripEmojis(ln))
                      .join('\n')}
                  />
                </Flex>
              ) : null}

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
                  style={{ backgroundColor: '#09090B', color: '#FFFFFF', cursor: 'pointer' }}
                >
                  <Play size={13} />
                  {invokeBusy ? '执行中...' : '发送试运行请求'}
                </Button>
              </Flex>
            </Flex>
          ) : null}
        </Dialog.Content>
      </Dialog.Root>
    </section>
  );
}

export default ConnectorsPage;
