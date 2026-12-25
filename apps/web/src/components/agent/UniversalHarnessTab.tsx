import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  Dialog,
  Flex,
  SegmentedControl,
  Select,
  Text,
  TextArea,
} from '@radix-ui/themes';
import {
  ArrowRight,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  FileCode2,
  Lock,
  Plug,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Terminal,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  FALLBACK_CLAUDE_SDK_SNIPPET,
  FALLBACK_CORDIS_PATCH_YAML,
  HARNESS_DRIVER_OPTIONS,
  HARNESS_PERMISSION_OPTIONS,
  HARNESS_SLASH_COMMANDS,
} from '@/components/copilot/ontologyHarnessCatalog';
import { api, copyPlainText } from '@/lib/api';
import { stripEmojis } from '@/lib/runtime';
import { useStudioStore } from '@/store/useStudioStore';

function downloadTextArtifact(filename: string, content: string) {
  if (typeof document === 'undefined') return;
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

const DRIVER_SHOWCASE_META: Record<
  string,
  { displayTitle: string; icon: LucideIcon; accentColor: string }
> = {
  claude_agent_sdk: {
    displayTitle: 'Anthropic Claude Agent SDK',
    icon: Sparkles,
    accentColor: '#6366F1',
  },
  deepseek_harness: {
    displayTitle: 'DeepSeek Harness (Cordis dsh)',
    icon: Cpu,
    accentColor: '#0EA5E9',
  },
  universal_openai_mcp: {
    displayTitle: 'Universal OpenAI / Ollama + MCP',
    icon: Plug,
    accentColor: '#10B981',
  },
  local_deterministic: {
    displayTitle: 'Local Deterministic Engine',
    icon: Terminal,
    accentColor: '#09090B',
  },
};

const COMPARISON_MATRIX = [
  {
    dimension: '插件与工具挂载机制',
    claude_sdk: 'create_sdk_mcp_server 进程内 MCP (mcp__omnimedia__*)',
    deepseek_dsh: 'Cordis Everything-is-a-Plugin (cordis.patch.yml)',
    openai_mcp: 'OpenAI Function-Calling JSON Schema + MCP 桥接',
    local_engine: '直接调用 Python 原子工具注册表与 SQLite 本体',
  },
  {
    dimension: '深度思考与规划链',
    claude_sdk: 'Extended Thinking + /plan 分步计划钩子',
    deepseek_dsh: 'DeepSeek R1/V4 reasoning_content 原生思考流采集',
    openai_mcp: '多步 Tool-Calling 规划轨迹与 JSON 参数自修复',
    local_engine: '确定性意图分解 + @Entity:ID 上下文规划链',
  },
  {
    dimension: '安全门禁 (PreToolUse)',
    claude_sdk: 'SDK PreToolUse Hook 拦截只读模式写操作',
    deepseek_dsh: 'UnifiedToolBridge 权限守卫 + Schema 类型自愈',
    openai_mcp: 'UnifiedToolBridge 统一读写分级门禁',
    local_engine: 'UnifiedToolBridge 本地一致权限门禁',
  },
  {
    dimension: '离线零密钥可用性',
    claude_sdk: '缺省 ANTHROPIC_API_KEY 时自动平滑降级本地引擎',
    deepseek_dsh: '缺省 DEEPSEEK_API_KEY / dsh 时自动平滑降级本地引擎',
    openai_mcp: '支持本地 Ollama (11434) 或自动平滑降级本地引擎',
    local_engine: '100% 零外部依赖离线确定性闭环',
  },
];

export function UniversalHarnessTab() {
  const harnessDriver = useStudioStore((s) => s.harnessDriver);
  const harnessPermissionMode = useStudioStore((s) => s.harnessPermissionMode);
  const syncVersion = useStudioStore((s) => s.syncVersion);
  const setHarnessDriver = useStudioStore((s) => s.setHarnessDriver);
  const setHarnessPermissionMode = useStudioStore((s) => s.setHarnessPermissionMode);
  const queueCopilotPrompt = useStudioStore((s) => s.queueCopilotPrompt);

  const [archPayload, setArchPayload] = useState<Record<string, any> | null>(null);
  const [driversList, setDriversList] = useState<Array<Record<string, any>>>([]);
  const [savingConfig, setSavingConfig] = useState<boolean>(false);

  // Wire Export Modal (Claude Agent SDK Config / DeepSeek Cordis Patch / MCP Probe)
  const [exportOpen, setExportOpen] = useState<boolean>(false);
  const [exportKind, setExportKind] = useState<'claude_sdk' | 'cordis' | 'mcp_probe'>('cordis');
  const [cordisContent, setCordisContent] = useState<string>(FALLBACK_CORDIS_PATCH_YAML);
  const [claudeContent, setClaudeContent] = useState<string>(FALLBACK_CLAUDE_SDK_SNIPPET);
  const [mcpProbeJson, setMcpProbeJson] = useState<string>('');
  const [exportBusy, setExportBusy] = useState<boolean>(false);

  const loadHarnessArchitecture = useCallback(async () => {
    const [archRes, drvRes] = await Promise.all([
      api.harness.architecture().catch(() => null),
      api.harness.drivers().catch(() => null),
    ]);
    if (archRes && typeof archRes === 'object') {
      setArchPayload(archRes);
      if (typeof archRes.active_driver === 'string' && archRes.active_driver) {
        setHarnessDriver(archRes.active_driver);
      }
      if (typeof archRes.permission_mode === 'string' && archRes.permission_mode) {
        setHarnessPermissionMode(archRes.permission_mode);
      }
    }
    const remoteDrivers = Array.isArray(drvRes?.drivers)
      ? drvRes.drivers
      : Array.isArray(archRes?.drivers)
        ? archRes.drivers
        : [];
    setDriversList(remoteDrivers);
  }, [setHarnessDriver, setHarnessPermissionMode]);

  useEffect(() => {
    void loadHarnessArchitecture();
  }, [loadHarnessArchitecture, syncVersion]);

  const driverHealthById = useMemo(() => {
    const map = new Map<string, Record<string, any>>();
    for (const d of driversList) {
      const id = String(d.driver_id || d.id || '');
      if (id) map.set(id, d);
    }
    return map;
  }, [driversList]);

  const handleApplyDriver = async (driverId: string) => {
    setHarnessDriver(driverId);
    setSavingConfig(true);
    try {
      await api.harness.saveConfig({
        driver_id: driverId,
        permission_mode: harnessPermissionMode,
      });
      toast.success(`已切换通用 Agent Harness 驱动为 ${driverId}`);
      await loadHarnessArchitecture();
    } catch {
      toast.success(`已在前端会话激活驱动 ${driverId}（支持右侧 AI 助手即时生效）`);
    } finally {
      setSavingConfig(false);
    }
  };

  const handleApplyPermission = async (mode: string) => {
    setHarnessPermissionMode(mode);
    try {
      await api.harness.saveConfig({
        driver_id: harnessDriver,
        permission_mode: mode,
      });
      toast.success(`已更新 PreToolUse 权限档位为 ${mode}`);
    } catch {
      toast.message(`已切换当前会话权限档位为 ${mode}`);
    }
  };

  const handleOpenExport = async (kind: 'claude_sdk' | 'cordis' | 'mcp_probe') => {
    setExportKind(kind);
    setExportOpen(true);
    setExportBusy(true);
    try {
      if (kind === 'cordis') {
        const res = await api.harness.exportCordisPatch().catch(() => null);
        if (res) {
          const yaml =
            res.cordis_patch_yaml ||
            res.yaml ||
            res.patch_yaml ||
            (typeof res === 'string' ? res : JSON.stringify(res, null, 2));
          setCordisContent(String(yaml));
        }
      } else if (kind === 'claude_sdk') {
        const res = await api.harness.exportClaudeSdkConfig().catch(() => null);
        if (res) {
          const snippet =
            res.python_snippet ||
            res.snippet ||
            res.claude_sdk_python ||
            JSON.stringify(res, null, 2);
          setClaudeContent(String(snippet));
        }
      } else {
        const rpcRes = await api.harness
          .mcpRpc({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/list',
            params: {},
          })
          .catch(async () => {
            const fallbackManifest = await api.agent.mcpManifest().catch(() => ({}));
            return {
              jsonrpc: '2.0',
              id: 1,
              endpoint: '/api/harness/mcp',
              result: fallbackManifest,
            };
          });
        setMcpProbeJson(stripEmojis(JSON.stringify(rpcRes, null, 2)));
      }
    } finally {
      setExportBusy(false);
    }
  };

  const bridgedToolCount = Number(
    archPayload?.tool_bridge?.total_tools ?? archPayload?.total_tools ?? 67,
  );

  const activeExportText =
    exportKind === 'cordis'
      ? cordisContent
      : exportKind === 'claude_sdk'
        ? claudeContent
        : mcpProbeJson || '正在握手 /api/harness/mcp ...';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
      {/* Sleek Top Control Bar */}
      <div
        style={{
          background: '#FFFFFF',
          borderRadius: 14,
          padding: '14px 18px',
          boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04), 0 0 0 1px rgba(15, 23, 42, 0.07)',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        {/* Row 1: Identity + Wire Export & Probe Actions */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span
              style={{
                width: 30,
                height: 30,
                borderRadius: 8,
                background: '#F4F4F5',
                color: '#09090B',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Cpu size={15} strokeWidth={1.8} />
            </span>
            <span
              style={{
                fontSize: 15,
                fontWeight: 650,
                letterSpacing: '-0.015em',
                color: '#09090B',
                whiteSpace: 'nowrap',
              }}
            >
              通用 Agent Harness 底座
            </span>
            <span
              className="studio-mono"
              style={{
                fontSize: 11,
                fontWeight: 600,
                padding: '2.5px 8px',
                borderRadius: 999,
                background: '#ECFDF5',
                color: '#047857',
                whiteSpace: 'nowrap',
              }}
            >
              UnifiedToolBridge · {bridgedToolCount} Tools
            </span>
            {harnessPermissionMode === 'read_only' ? (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  fontSize: 11,
                  fontWeight: 500,
                  padding: '2.5px 8px',
                  borderRadius: 999,
                  background: '#FEF3C7',
                  color: '#B45309',
                  whiteSpace: 'nowrap',
                }}
              >
                <Lock size={11} />
                只读沙箱拦截写操作
              </span>
            ) : (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  fontSize: 11,
                  fontWeight: 500,
                  padding: '2.5px 8px',
                  borderRadius: 999,
                  background: '#F4F4F5',
                  color: '#3F3F46',
                  whiteSpace: 'nowrap',
                }}
              >
                <ShieldCheck size={11.5} color="#10B981" />
                PreToolUse 守卫 · 参数自愈
              </span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => void handleOpenExport('claude_sdk')}
              style={{
                appearance: 'none',
                border: '1px solid rgba(15, 23, 42, 0.08)',
                background: '#F8FAFC',
                borderRadius: 8,
                height: 28,
                padding: '0 10px',
                fontSize: 12,
                fontWeight: 500,
                color: '#09090B',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                whiteSpace: 'nowrap',
              }}
            >
              <FileCode2 size={12} color="#52525B" />
              导出 Claude SDK
            </button>
            <button
              type="button"
              onClick={() => void handleOpenExport('cordis')}
              style={{
                appearance: 'none',
                border: '1px solid rgba(15, 23, 42, 0.08)',
                background: '#F8FAFC',
                borderRadius: 8,
                height: 28,
                padding: '0 10px',
                fontSize: 12,
                fontWeight: 500,
                color: '#09090B',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                whiteSpace: 'nowrap',
              }}
            >
              <FileCode2 size={12} color="#52525B" />
              导出 cordis.patch.yml
            </button>
            <button
              type="button"
              onClick={() => void handleOpenExport('mcp_probe')}
              style={{
                appearance: 'none',
                border: '1px solid rgba(15, 23, 42, 0.08)',
                background: '#FFFFFF',
                borderRadius: 8,
                height: 28,
                padding: '0 10px',
                fontSize: 12,
                fontWeight: 500,
                color: '#09090B',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                whiteSpace: 'nowrap',
              }}
            >
              <Plug size={12} color="#10B981" />
              探测 /api/harness/mcp
            </button>
            <button
              type="button"
              onClick={() => void loadHarnessArchitecture()}
              title="刷新驱动健康度"
              style={{
                appearance: 'none',
                border: '1px solid rgba(15, 23, 42, 0.08)',
                background: '#FFFFFF',
                borderRadius: 8,
                width: 28,
                height: 28,
                color: '#52525B',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <RefreshCw size={12} />
            </button>
          </div>
        </div>

        {/* Row 2: Active Driver & PreToolUse Permission Selectors + Unified Slash Protocol */}
        <div
          style={{
            paddingTop: 11,
            borderTop: '1px solid rgba(15, 23, 42, 0.05)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
              <span style={{ fontSize: 12, fontWeight: 500, color: '#52525B', whiteSpace: 'nowrap' }}>
                当前激活驱动
              </span>
              <Select.Root
                size="1"
                value={harnessDriver}
                onValueChange={(v) => void handleApplyDriver(v)}
              >
                <Select.Trigger style={{ minWidth: 175 }} />
                <Select.Content>
                  {HARNESS_DRIVER_OPTIONS.map((d) => (
                    <Select.Item key={d.id} value={d.id}>
                      {d.shortLabel}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select.Root>
            </div>

            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
              <span style={{ fontSize: 12, fontWeight: 500, color: '#52525B', whiteSpace: 'nowrap' }}>
                PreToolUse 权限
              </span>
              <Select.Root
                size="1"
                value={harnessPermissionMode}
                onValueChange={(v) => void handleApplyPermission(v)}
              >
                <Select.Trigger style={{ minWidth: 160 }} />
                <Select.Content>
                  {HARNESS_PERMISSION_OPTIONS.map((pm) => (
                    <Select.Item key={pm.id} value={pm.id}>
                      {pm.label}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select.Root>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span
              style={{
                fontSize: 11.5,
                color: '#71717A',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                whiteSpace: 'nowrap',
              }}
            >
              <Terminal size={12} />
              统一斜杠指令:
            </span>
            {HARNESS_SLASH_COMMANDS.map((sc) => (
              <button
                key={sc.cmd}
                type="button"
                onClick={() =>
                  queueCopilotPrompt(
                    sc.cmd === '/compact'
                      ? sc.template
                      : `${sc.cmd} 围绕当前选题执行多步规划与工具调用`,
                    true,
                  )
                }
                title={sc.description}
                style={{
                  appearance: 'none',
                  border: 'none',
                  background: '#F4F4F5',
                  borderRadius: 6,
                  padding: '3px 9px',
                  fontSize: 11.5,
                  fontFamily: 'var(--studio-font-mono)',
                  color: '#09090B',
                  fontWeight: 500,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                {sc.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 2x2 Vercel / Raycast Integration-Grade Driver Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(440px, 1fr))',
          gap: 14,
          minWidth: 0,
        }}
      >
        {HARNESS_DRIVER_OPTIONS.filter((d) => d.id !== 'auto').map((drv) => {
          const remote = driverHealthById.get(drv.id);
          const meta = DRIVER_SHOWCASE_META[drv.id] || {
            displayTitle: drv.name,
            icon: Cpu,
            accentColor: '#09090B',
          };
          const IconComp = meta.icon;
          const isActive =
            harnessDriver === drv.id ||
            (harnessDriver === 'auto' && archPayload?.resolved_default_driver === drv.id);
          const ready =
            drv.id === 'local_deterministic' ||
            Boolean(remote?.available ?? remote?.healthy ?? remote?.sdk_installed);
          const statusLabel =
            drv.id === 'local_deterministic'
              ? '内置在线 · 零密钥'
              : ready
                ? 'SDK 已就绪'
                : '平滑回退就绪';

          return (
            <div
              key={drv.id}
              style={{
                background: '#FFFFFF',
                borderRadius: 14,
                padding: 18,
                boxShadow: isActive
                  ? '0 8px 24px -6px rgba(15, 23, 42, 0.1), 0 0 0 1.5px #09090B'
                  : '0 1px 3px rgba(15, 23, 42, 0.04), 0 0 0 1px rgba(15, 23, 42, 0.07)',
                display: 'flex',
                flexDirection: 'column',
                gap: 13,
                minWidth: 0,
                transition: 'box-shadow 150ms ease',
              }}
            >
              {/* Card Header */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 11, minWidth: 0 }}>
                  <span
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: 10,
                      background: isActive ? '#09090B' : '#F4F4F5',
                      color: isActive ? '#FFFFFF' : '#09090B',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <IconComp size={17} strokeWidth={1.75} />
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 7,
                        flexWrap: 'wrap',
                      }}
                    >
                      <span
                        style={{
                          fontSize: 14.5,
                          fontWeight: 650,
                          color: '#09090B',
                          letterSpacing: '-0.01em',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {meta.displayTitle}
                      </span>
                      {isActive && (
                        <span
                          style={{
                            fontSize: 10.5,
                            fontWeight: 600,
                            padding: '1.5px 7px',
                            borderRadius: 999,
                            background: '#09090B',
                            color: '#FFFFFF',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          当前启用
                        </span>
                      )}
                    </div>
                    <div
                      className="studio-mono"
                      style={{
                        fontSize: 11,
                        color: '#71717A',
                        marginTop: 2,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {drv.id} · {drv.vendor}
                    </div>
                  </div>
                </div>

                {/* Subtle Status Pulse Dot */}
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 11,
                    fontWeight: 500,
                    color: '#047857',
                    background: '#ECFDF5',
                    padding: '3px 8px',
                    borderRadius: 999,
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                  }}
                >
                  <span
                    style={{
                      width: 6,
                      height: 6,
                      borderRadius: '50%',
                      background: '#10B981',
                      boxShadow: '0 0 0 3px rgba(16, 185, 129, 0.2)',
                    }}
                  />
                  {statusLabel}
                </span>
              </div>

              {/* Concise Description */}
              <div
                style={{
                  fontSize: 12.5,
                  color: '#52525B',
                  lineHeight: 1.55,
                  wordBreak: 'keep-all',
                }}
              >
                {drv.description}
              </div>

              {/* Clean 协议范式 Mono Strip */}
              <div
                style={{
                  padding: '7px 10px',
                  borderRadius: 8,
                  background: '#F8FAFC',
                  border: '1px solid rgba(15, 23, 42, 0.06)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  minWidth: 0,
                }}
              >
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 500,
                    color: '#64748B',
                    whiteSpace: 'nowrap',
                  }}
                >
                  协议范式
                </span>
                <span
                  className="studio-mono"
                  style={{
                    fontSize: 11,
                    fontWeight: 550,
                    color: '#09090B',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                  title={drv.wireFormat}
                >
                  {drv.wireFormat}
                </span>
              </div>

              {/* Crisp Capability Tags */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {drv.capabilities.map((cap) => (
                  <span
                    key={cap}
                    style={{
                      fontSize: 11,
                      fontWeight: 500,
                      padding: '2.5px 8px',
                      borderRadius: 6,
                      background: '#F4F4F5',
                      color: '#3F3F46',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {cap}
                  </span>
                ))}
              </div>

              {/* Card Footer */}
              <div
                style={{
                  marginTop: 'auto',
                  paddingTop: 12,
                  borderTop: '1px solid rgba(15, 23, 42, 0.05)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  flexWrap: 'wrap',
                }}
              >
                <button
                  type="button"
                  disabled={savingConfig}
                  onClick={() => void handleApplyDriver(drv.id)}
                  style={{
                    appearance: 'none',
                    border:
                      harnessDriver === drv.id
                        ? '1px solid rgba(16, 185, 129, 0.25)'
                        : '1px solid rgba(15, 23, 42, 0.09)',
                    background: harnessDriver === drv.id ? '#ECFDF5' : '#FFFFFF',
                    color: harnessDriver === drv.id ? '#047857' : '#18181B',
                    borderRadius: 8,
                    height: 29,
                    padding: '0 11px',
                    fontSize: 12,
                    fontWeight: 550,
                    cursor: savingConfig ? 'wait' : 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {harnessDriver === drv.id ? (
                    <>
                      <CheckCircle2 size={12.5} />
                      已设为当前驱动
                    </>
                  ) : (
                    '切换为此驱动'
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setHarnessDriver(drv.id);
                    queueCopilotPrompt(
                      `/plan 基于 @TrinityCampaign:1 规划一套图文主题切换与日历锁档动作`,
                      true,
                      'react',
                    );
                  }}
                  style={{
                    appearance: 'none',
                    border: 'none',
                    background: '#09090B',
                    color: '#FFFFFF',
                    borderRadius: 8,
                    height: 29,
                    padding: '0 11px',
                    fontSize: 12,
                    fontWeight: 550,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    whiteSpace: 'nowrap',
                  }}
                >
                  <span>实测 /plan</span>
                  <ArrowRight size={12} />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Clean Borderless 4-Driver Paradigm Comparison Matrix */}
      <div
        style={{
          background: '#FFFFFF',
          borderRadius: 14,
          padding: '16px 18px',
          boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04), 0 0 0 1px rgba(15, 23, 42, 0.07)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 12,
            gap: 8,
          }}
        >
          <span
            style={{
              fontSize: 13.5,
              fontWeight: 650,
              color: '#09090B',
              whiteSpace: 'nowrap',
            }}
          >
            四大可插拔 Agent Harness 架构对齐矩阵
          </span>
          <span className="studio-mono" style={{ fontSize: 11, color: '#71717A', whiteSpace: 'nowrap' }}>
            Model + Harness = Agent · Write Once, Bridge 4 Runtimes
          </span>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              fontSize: 12,
              textAlign: 'left',
            }}
          >
            <thead>
              <tr style={{ background: '#F8FAFC', borderBottom: '1px solid rgba(15, 23, 42, 0.06)' }}>
                <th
                  style={{
                    padding: '8px 12px',
                    fontWeight: 600,
                    color: '#52525B',
                    whiteSpace: 'nowrap',
                  }}
                >
                  核心架构维度
                </th>
                <th
                  style={{
                    padding: '8px 12px',
                    fontWeight: 600,
                    color: '#52525B',
                    whiteSpace: 'nowrap',
                  }}
                >
                  Anthropic Claude Agent SDK
                </th>
                <th
                  style={{
                    padding: '8px 12px',
                    fontWeight: 600,
                    color: '#52525B',
                    whiteSpace: 'nowrap',
                  }}
                >
                  DeepSeek Harness (Cordis dsh)
                </th>
                <th
                  style={{
                    padding: '8px 12px',
                    fontWeight: 600,
                    color: '#52525B',
                    whiteSpace: 'nowrap',
                  }}
                >
                  Universal OpenAI / Ollama + MCP
                </th>
                <th
                  style={{
                    padding: '8px 12px',
                    fontWeight: 600,
                    color: '#52525B',
                    whiteSpace: 'nowrap',
                  }}
                >
                  Local Deterministic Engine
                </th>
              </tr>
            </thead>
            <tbody>
              {COMPARISON_MATRIX.map((row, idx) => (
                <tr
                  key={row.dimension}
                  style={{
                    borderBottom:
                      idx < COMPARISON_MATRIX.length - 1
                        ? '1px solid rgba(15, 23, 42, 0.05)'
                        : 'none',
                  }}
                >
                  <td
                    style={{
                      padding: '10px 12px',
                      fontWeight: 600,
                      color: '#09090B',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {row.dimension}
                  </td>
                  <td style={{ padding: '10px 12px', color: '#52525B', minWidth: 180 }}>
                    {row.claude_sdk}
                  </td>
                  <td style={{ padding: '10px 12px', color: '#52525B', minWidth: 180 }}>
                    {row.deepseek_dsh}
                  </td>
                  <td style={{ padding: '10px 12px', color: '#52525B', minWidth: 180 }}>
                    {row.openai_mcp}
                  </td>
                  <td style={{ padding: '10px 12px', color: '#52525B', minWidth: 180 }}>
                    {row.local_engine}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Wire Format & MCP JSON-RPC Exporter Modal */}
      <Dialog.Root open={exportOpen} onOpenChange={setExportOpen}>
        <Dialog.Content maxWidth="680px">
          <Dialog.Title>Universal Tool Bridge 协议清单导出与 MCP 端点验证</Dialog.Title>
          <Dialog.Description size="2" color="gray">
            外部 Claude Code、DeepSeek Harness (`dsh`)、Cursor 或 Dify 可直接挂载 `/api/harness/mcp`
            JSON-RPC 2.0 端点。
          </Dialog.Description>

          <Flex direction="column" gap="3" mt="3">
            <Flex justify="between" align="center" wrap="wrap" gap="2">
              <SegmentedControl.Root
                size="1"
                value={exportKind}
                onValueChange={(v) =>
                  void handleOpenExport(v as 'claude_sdk' | 'cordis' | 'mcp_probe')
                }
              >
                <SegmentedControl.Item value="cordis">
                  DeepSeek cordis.patch.yml
                </SegmentedControl.Item>
                <SegmentedControl.Item value="claude_sdk">
                  Claude Agent SDK 配置
                </SegmentedControl.Item>
                <SegmentedControl.Item value="mcp_probe">MCP JSON-RPC 实测</SegmentedControl.Item>
              </SegmentedControl.Root>

              <Flex gap="2">
                <Button
                  size="1"
                  variant="outline"
                  color="gray"
                  type="button"
                  onClick={() => {
                    void copyPlainText(activeExportText);
                    toast.success('已复制到剪贴板');
                  }}
                >
                  <Copy size={12} />
                  复制
                </Button>
                <Button
                  size="1"
                  type="button"
                  onClick={() => {
                    const fname =
                      exportKind === 'cordis'
                        ? 'cordis.patch.yml'
                        : exportKind === 'claude_sdk'
                          ? 'omnimedia_claude_agent_sdk.py'
                          : 'omnimedia_mcp_rpc_tools.json';
                    downloadTextArtifact(fname, activeExportText);
                  }}
                  style={{ backgroundColor: '#09090B', color: '#FFFFFF', cursor: 'pointer' }}
                >
                  <Download size={12} />
                  下载文件
                </Button>
              </Flex>
            </Flex>

            <TextArea
              rows={15}
              readOnly
              className="studio-mono"
              value={exportBusy ? '正在加载协议配置...' : activeExportText}
            />

            <Flex justify="end">
              <Dialog.Close>
                <Button variant="soft" color="gray" type="button">
                  关闭
                </Button>
              </Dialog.Close>
            </Flex>
          </Flex>
        </Dialog.Content>
      </Dialog.Root>
    </div>
  );
}
