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
  dify_workflow: 'Dify 工作流与智能体',
  n8n_automation: 'n8n 自动化工作流',
  mcp_protocol_hub: 'MCP 智能体工具协议',
  ollama_vllm_llm: 'Ollama / vLLM 本地大模型',
  moneyprinter_turbo: 'MoneyPrinterTurbo 短视频合成',
  comfyui_workflow: 'ComfyUI 节点生图工作台',
  cosyvoice_gpt_sovits: 'CosyVoice / GPT-SoVITS 音色克隆',
  musetalk_sadtalker: 'MuseTalk 口型同步数字人',
  ytdlp_sdk: 'yt-dlp 全网视频提取引擎',
  douyin_tiktok_api: '抖音 / 小红书无水印下载',
  mediacrawler_bridge: 'MediaCrawler 社媒热评采集',
  rsshub_wewerss: 'RSSHub / 微信公众号订阅',
  crawl4ai_jina: 'Crawl4AI / Jina 网页正文提取',
  storm_gpt_researcher: '多源交叉深度调研引擎',
  pyjianying_vectcut: '剪映专业版多轨草稿导出',
  social_auto_upload_postiz: 'Postiz / 五平台矩阵自动发布',
};

const CLEAN_CONNECTOR_DESCRIPTIONS: Record<string, string> = {
  dify_workflow:
    '连接外部 Dify 编排工作流与对话应用，支持一键导出本工作台工具包供 Dify 调用；未连接外部服务时自动使用内置批量流水线兜底。',
  n8n_automation:
    '触发外部 n8n 自动化节点流，可导出「追热点 → 公众号写稿 → 短视频 → 多端发布」工作流模板；离线时自动使用内置定时排期引擎。',
  mcp_protocol_hub:
    '提供标准 MCP 双向工具桥接，方便在 Claude Desktop、Cursor 等客户端直接调用全站创作工具库。',
  ollama_vllm_llm:
    '接入本机或局域网私有部署的 Ollama / vLLM 本地大模型服务，未启动外部模型时自动切换内置离线创作引擎。',
  moneyprinter_turbo:
    '对接外部 MoneyPrinterTurbo 短视频批量生成服务；未部署外部实例时无缝切换内置多轨视频合成、运镜与字幕引擎。',
  comfyui_workflow:
    '向外部 ComfyUI 提交高清封面与配图生图工作流；无独立显卡实例时自动使用内置杂志级中文封面与配图引擎。',
  cosyvoice_gpt_sovits:
    '连接阿里 CosyVoice 或 GPT-SoVITS 真人音色克隆服务；离线时自动使用内置中文神经网络主播配音兜底。',
  musetalk_sadtalker:
    '连接腾讯 MuseTalk / SadTalker 真人口型驱动数字人服务；无外部显卡时自动使用内置语音波形驱动主播画中画。',
  ytdlp_sdk:
    '原生内置全球 1,700+ 视频网站音视频提取能力，支持字幕下载、镜头自动切分与免版权高清空镜入库。',
  douyin_tiktok_api:
    '解析抖音、快手、小红书等分享链接并提取无水印高清原片；外部解析服务未开启时自动使用内置口令清洗与解析器。',
  mediacrawler_bridge:
    '导入或同步小红书、抖音、B站、知乎热门笔记与高赞评论素材；未连接外部采集器时自动使用内置全网实时热榜。',
  rsshub_wewerss:
    '接入自建 RSSHub 订阅源与 WeWe-RSS 微信公众号全文订阅；未部署容器时自动使用内置创作者订阅模板与并发同步。',
  crawl4ai_jina:
    '将任意对标文章或复杂网页提取为干净无广告的排版正文；离线时自动使用内置微信公众号与网页智能正文抽取。',
  storm_gpt_researcher:
    '连接外部深度调研服务；未启动外部服务时自动启用内置多视角交叉核验引擎，自动整理选题事实与论据卡片。',
  pyjianying_vectcut:
    '生成剪映专业版可编辑多轨工程压缩包（含画面轨、配音轨、背景音乐轨与对齐字幕轨），解压即可在剪映桌面端精修。',
  social_auto_upload_postiz:
    '融合多平台排期分发、微信公众号内联排版渲染与五平台敏感词格式检查，一键打包合规发布资源包。',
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
  auto_hybrid: '智能切换（优先外部服务，未连接时自动内置兜底）',
  embedded_native: '仅使用本地内置引擎',
  remote_endpoint: '仅连接外部服务地址',
};

const PROTOCOL_CN_LABELS: Record<string, string> = {
  'REST-API': '接口连接',
  Webhook: '自动回调',
  'MCP-JSONRPC': 'MCP 协议',
  'Python-SDK': '内置引擎',
  'Dataset-Bridge': '内置引擎',
};

const ACTION_CN_HINTS: Record<string, string> = {
  default: '默认连通与功能自检 (default)',
  run_workflow: '运行外部编排工作流 (run_workflow)',
  chat_messages: '发送对话请求 (chat_messages)',
  export_openapi: '导出工具接口描述 (export_openapi)',
  trigger_webhook: '触发自动回调工作流 (trigger_webhook)',
  export_workflow: '导出自动化模板 (export_workflow)',
  schedule_rule: '校验定时排期规则 (schedule_rule)',
  tools_list: '列出可用创作工具 (tools_list)',
  tools_call: '执行工具调用测试 (tools_call)',
  export_config: '生成客户端接入配置 (export_config)',
  chat_completion: '大模型对话生成测试 (chat_completion)',
  list_models: '获取可用本地模型列表 (list_models)',
  generate_video: '合成短视频测试 (generate_video)',
  create_project: '初始化视频工程 (create_project)',
  query_task: '查询合成任务状态 (query_task)',
  generate_cover: '生成封面视觉图 (generate_cover)',
  queue_prompt: '提交生图节点任务 (queue_prompt)',
  system_stats: '读取生图引擎状态 (system_stats)',
  synthesize_speech: '合成中文口播语音 (synthesize_speech)',
  zero_shot_clone: '音色克隆试听测试 (zero_shot_clone)',
  list_voices: '查看可用主播音色 (list_voices)',
  apply_avatar_pip: '合成数字人画中画 (apply_avatar_pip)',
  render_talking_head: '渲染口型同步画面 (render_talking_head)',
  list_avatars: '查看数字人形象库 (list_avatars)',
  capabilities: '查看提取引擎支持站点 (capabilities)',
  probe: '解析视频链接信息 (probe)',
  harvest_media: '下载音视频素材 (harvest_media)',
  search_broll: '检索免版权高清空镜 (search_broll)',
  parse_share_url: '清洗短视频分享口令 (parse_share_url)',
  probe_video: '探测无水印原片流 (probe_video)',
  harvest_watermark_free: '提取无水印视频 (harvest_watermark_free)',
  sync_trends: '同步多平台实时热榜 (sync_trends)',
  import_batch: '批量导入社媒热帖 (import_batch)',
  live_crawl: '实时抓取热门话题 (live_crawl)',
  sync_subscriptions: '同步创作者订阅更新 (sync_subscriptions)',
  fetch_route: '拉取订阅源最新文章 (fetch_route)',
  add_subscription: '新增订阅源测试 (add_subscription)',
  extract_clean_markdown: '提取纯净网页正文 (extract_clean_markdown)',
  crawl_url: '抓取对标文章内容 (crawl_url)',
  deep_research: '执行多源交叉深度查资料 (deep_research)',
  list_personas: '查看多视角分析角色 (list_personas)',
  export_jianying_zip: '打包剪映专业版多轨草稿 (export_jianying_zip)',
  inspect_draft: '校验剪映草稿轨道结构 (inspect_draft)',
  list_exports: '查看历史剪映导出包 (list_exports)',
  validate_matrix: '执行五平台格式与敏感词检查 (validate_matrix)',
  publish_matrix: '打包五平台发布资源包 (publish_matrix)',
  render_wechat_html: '渲染公众号内联排版 (render_wechat_html)',
  schedule_post: '创建发布排期任务 (schedule_post)',
  check_cookies: '检测平台账号登录态 (check_cookies)',
};

const CATEGORY_TABS = [
  { key: 'all', label: '全部' },
  { key: 'agent_workflow', label: '工作流与智能体' },
  { key: 'av_voice_avatar', label: '配音生图与数字人' },
  { key: 'crawler_harvester', label: '热榜与视频下载' },
  { key: 'editorial_matrix', label: '排版剪映与发布' },
] as const;

function translateProtocol(raw: unknown): string {
  const s = String(raw || 'REST-API').trim();
  return PROTOCOL_CN_LABELS[s] || '接口连接';
}

function cleanFallbackDescription(cid: string, rawDesc: unknown): string {
  if (CLEAN_CONNECTOR_DESCRIPTIONS[cid]) {
    return CLEAN_CONNECTOR_DESCRIPTIONS[cid];
  }
  return stripEmojis(rawDesc)
    .replace(/\bAuto-Hybrid\b/gi, '智能内置兜底')
    .replace(/\bSTORM\b/gi, '多源深度')
    .replace(/\bAutopilot\b/gi, '批量生成');
}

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
      toast.error(`加载插件列表失败：${err instanceof Error ? err.message : String(err)}`);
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
        `全部连通检测完成（${res?.duration_ms ?? 0} ms）：在线已连接 ${res?.remote_online ?? 0} 项 · 本地内置兜底就绪 ${res?.native_ready_count ?? 16} 项`,
      );
    } catch (err) {
      toast.error(`连通检测失败：${err instanceof Error ? err.message : String(err)}`);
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
      const routeLabel = res?.remote_reachable
        ? '在线已连接'
        : conn.routing_mode === 'embedded_native' || conn.protocol === 'Python-SDK'
          ? '原生内置就绪'
          : '已就绪 · 内置兜底';
      toast.success(`${cleanName} 检测完成：${routeLabel}（${res?.latency_ms ?? 0} ms）`);
    } catch (err) {
      toast.error(`检测失败：${err instanceof Error ? err.message : String(err)}`);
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
      const toastLabels: Record<string, string> = {
        n8n_workflow_json: '已导出 n8n 自动化工作流配置文件',
        dify_openapi_schema: '已导出 Dify 自定义工具包配置文件',
        mcp_server_config: '已导出 MCP 客户端接入配置文件',
        docker_compose_giants_yaml: '已导出 Docker 一键部署栈编排文件',
      };
      toast.success(toastLabels[key] || '配置文件已导出');
    } catch (err) {
      toast.error(`导出配置失败：${err instanceof Error ? err.message : String(err)}`);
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
      toast.success('插件连接地址与切换策略已保存');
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
          toast.error('输入参数必须是合法的 JSON 对象');
          return;
        }
      } catch (err) {
        toast.error(`JSON 格式有误：${err instanceof Error ? err.message : String(err)}`);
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
      const viaLabel = res?.routed_via === 'remote_endpoint' ? '外部在线服务' : '本地内置引擎';
      toast.success(`试运行成功（${viaLabel} · ${res?.duration_ms ?? 0} ms）`);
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
      const cleanDesc = cleanFallbackDescription(cid, c.description);
      const protoCn = translateProtocol(c.protocol);
      const hay = `${cid} ${cleanName} ${cleanDesc} ${protoCn} ${c.upstream_repo || ''}`.toLowerCase();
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
      aria-label="插件与外部引擎中心"
      style={{ gap: 18 }}
    >
      {/* ===================== PLUGIN STORE HEADER & QUICK EXPORT STRIP ===================== */}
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
          {/* Left: Title & Green Status Pill */}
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
              插件与外部引擎中心
            </h1>

            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                height: 25,
                padding: '0 11px',
                borderRadius: 999,
                background: '#ECFDF5',
                color: '#065F46',
                fontSize: 12,
                fontWeight: 600,
                whiteSpace: 'nowrap',
              }}
            >
              <span
                style={{
                  width: 6.5,
                  height: 6.5,
                  borderRadius: '50%',
                  background: '#10B981',
                }}
              />
              {nativeReadyCount} 项引擎全部就绪（支持本地内置兜底）
              {remoteOnlineCount > 0 ? ` · 在线已连 ${remoteOnlineCount}` : ''}
            </span>
          </div>

          {/* Right: 4 Export Blueprint Buttons + Probe All CTA */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {(
              [
                { key: 'n8n_workflow_json', label: '导出 n8n 工作流', Icon: Download },
                { key: 'dify_openapi_schema', label: '导出 Dify 工具包', Icon: FileCode2 },
                { key: 'mcp_server_config', label: 'MCP 接入配置', Icon: Plug },
                { key: 'docker_compose_giants_yaml', label: 'Docker 一键部署栈', Icon: Layers },
              ] as const
            ).map(({ key, label, Icon }) => (
              <button
                key={key}
                type="button"
                disabled={blueprintLoadingKey === key}
                onClick={() => void handleDownloadBlueprint(key)}
                style={{
                  appearance: 'none',
                  border: '1px solid rgba(15, 23, 42, 0.07)',
                  height: 31,
                  padding: '0 11px',
                  borderRadius: 8,
                  background: '#FFFFFF',
                  color: '#27272A',
                  fontSize: 12,
                  fontWeight: 550,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  cursor: blueprintLoadingKey === key ? 'wait' : 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                <Icon size={12.5} />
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
              <RefreshCw size={12.5} />
              {probingAll ? '检测连通中...' : '全部检测连通'}
            </button>
          </div>
        </div>

        {/* Category Filter Pills + Search Input */}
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
            aria-label="插件分类筛选"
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
                    height: 30,
                    padding: '0 13px',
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
              background: '#FFFFFF',
              border: '1px solid rgba(15, 23, 42, 0.08)',
              width: 256,
            }}
          >
            <Search size={13.5} color="#71717A" />
            <input
              type="text"
              placeholder="搜索插件名称或用途..."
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

      {/* ===================== DIFY / COZE STYLE 3-COLUMN PLUGIN CARD GRID ===================== */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))',
          gap: 14,
        }}
      >
        {filteredConnectors.map((conn) => {
          const cid = String(conn.connector_id || conn.id);
          const displayName = CLEAN_CONNECTOR_NAMES[cid] || stripEmojis(conn.name || cid);
          const displayDesc = cleanFallbackDescription(cid, conn.description);
          const IconComp = CONNECTOR_ICONS[cid] || Blocks;
          const isEnabled = conn.enabled !== false;
          const isBuiltinSdk =
            conn.routing_mode === 'embedded_native' || conn.protocol === 'Python-SDK';
          const isRemoteConnected =
            isEnabled && Boolean(conn.remote_reachable) && conn.routing_mode !== 'embedded_native';

          const statusText = !isEnabled
            ? '已停用'
            : isRemoteConnected
              ? '在线已连接'
              : isBuiltinSdk
                ? '原生内置'
                : '已就绪 · 内置兜底';

          const badgeBg = !isEnabled
            ? '#F4F4F5'
            : isRemoteConnected
              ? '#EFF6FF'
              : '#ECFDF5';
          const badgeColor = !isEnabled
            ? '#71717A'
            : isRemoteConnected
              ? '#1D4ED8'
              : '#065F46';
          const dotColor = !isEnabled
            ? '#A1A1AA'
            : isRemoteConnected
              ? '#2563EB'
              : '#10B981';

          const protocolCn = translateProtocol(conn.protocol);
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
                border: isHovered
                  ? '1px solid rgba(15, 23, 42, 0.13)'
                  : '1px solid rgba(15, 23, 42, 0.07)',
                boxShadow: isHovered
                  ? '0 8px 22px -6px rgba(15, 23, 42, 0.08)'
                  : '0 1px 2px rgba(15, 23, 42, 0.02)',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: 14,
                minWidth: 0,
                transition: 'box-shadow 140ms ease, border-color 140ms ease',
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {/* Card Top: Icon Tile + Chinese Plugin Title / Repo + Clear Chinese Status Pill */}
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
                        width: 38,
                        height: 38,
                        borderRadius: 10,
                        background: '#F4F4F5',
                        color: '#09090B',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <IconComp size={17} strokeWidth={1.85} />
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
                        title={displayName}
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

                  {/* Chinese Readiness Status Badge */}
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '3.5px 9px',
                      borderRadius: 999,
                      background: badgeBg,
                      color: badgeColor,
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

                {/* Friendly Chinese Description */}
                <div
                  style={{
                    fontSize: 12.5,
                    lineHeight: 1.58,
                    color: '#52525B',
                  }}
                >
                  {displayDesc}
                </div>

                {/* Localized Protocol Tag + Endpoint URL + Latency Micro-Strip */}
                <div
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
                      padding: '2px 7px',
                      borderRadius: 5,
                      background: '#F4F4F5',
                      color: '#3F3F46',
                      fontWeight: 550,
                      whiteSpace: 'nowrap',
                      flexShrink: 0,
                    }}
                  >
                    {protocolCn}
                  </span>

                  <span
                    className="studio-mono"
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
                    <span
                      className="studio-mono"
                      style={{ color: '#059669', fontWeight: 600, flexShrink: 0 }}
                    >
                      {conn.last_probe_ms}ms
                    </span>
                  ) : null}
                </div>
              </div>

              {/* Card Footer Actions: 配置连接 | 检测 | 试运行 */}
              <div
                style={{
                  paddingTop: 11,
                  borderTop: '1px solid rgba(15, 23, 42, 0.06)',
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
                    border: '1px solid rgba(15, 23, 42, 0.08)',
                    background: '#FFFFFF',
                    color: '#27272A',
                    height: 29,
                    padding: '0 10px',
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
                  配置连接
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
                      height: 29,
                      padding: '0 11px',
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
                    {probingSingleId === cid ? '检测中...' : '检测'}
                  </button>

                  <button
                    type="button"
                    onClick={() => openInvokeModal(conn)}
                    style={{
                      appearance: 'none',
                      border: 'none',
                      background: '#09090B',
                      color: '#FFFFFF',
                      height: 29,
                      padding: '0 12px',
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

      {/* ===================== DIALOG 1: PLUGIN CONNECTION CONFIG MODAL ===================== */}
      <Dialog.Root open={configOpen} onOpenChange={setConfigOpen}>
        <Dialog.Content maxWidth="520px">
          <Dialog.Title>
            配置插件连接：
            {editingConn
              ? CLEAN_CONNECTOR_NAMES[String(editingConn.connector_id || editingConn.id)] ||
                stripEmojis(editingConn.name)
              : ''}
          </Dialog.Title>
          <Dialog.Description size="2" color="gray">
            配置外部引擎服务地址、访问密钥与离线自动兜底策略。
          </Dialog.Description>

          {editingConn ? (
            <Flex direction="column" gap="3" mt="3">
              <Flex justify="between" align="center">
                <Badge variant="soft" color="gray">
                  连接方式：{translateProtocol(editingConn.protocol)}
                </Badge>
                <Flex align="center" gap="2">
                  <Text size="2">启用该插件</Text>
                  <Switch checked={cfgEnabled} onCheckedChange={setCfgEnabled} />
                </Flex>
              </Flex>

              <Flex direction="column" gap="1">
                <Text size="1" weight="medium" color="gray">
                  外部服务地址（默认：{String(editingConn.default_endpoint || '')}）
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
                  访问密钥 / 接口令牌{' '}
                  {editingConn.api_key_configured
                    ? `（已保存：${editingConn.api_key_masked || '******'}）`
                    : '（可选，留空保持不变）'}
                </Text>
                <TextField.Root
                  type="password"
                  value={cfgApiKey}
                  onChange={(e) => setCfgApiKey(e.target.value)}
                  placeholder="如外部服务开启了鉴权可在此填写密钥..."
                />
              </Flex>

              <Flex direction="column" gap="1">
                <Text size="1" weight="medium" color="gray">
                  调用与兜底策略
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

              <Text size="1" color="gray">
                说明：默认开启「智能切换」时，若未启动外部 Docker 或本地端口，系统会自动使用内置功能完成创作，不会报错中断。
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
                  {cfgSaving ? '保存中...' : '保存连接配置'}
                </Button>
              </Flex>
            </Flex>
          ) : null}
        </Dialog.Content>
      </Dialog.Root>

      {/* ===================== DIALOG 2: PLUGIN TEST INVOCATION MODAL ===================== */}
      <Dialog.Root open={invokeOpen} onOpenChange={setInvokeOpen}>
        <Dialog.Content maxWidth="620px">
          <Dialog.Title>
            试运行插件：
            {invokingConn
              ? CLEAN_CONNECTOR_NAMES[String(invokingConn.connector_id || invokingConn.id)] ||
                stripEmojis(invokingConn.name)
              : ''}
          </Dialog.Title>
          <Dialog.Description size="2" color="gray">
            一键验证外部引擎或本地内置兜底引擎的实际调用结果与响应耗时。
          </Dialog.Description>

          {invokingConn ? (
            <Flex direction="column" gap="3" mt="3">
              <Flex direction="column" gap="1">
                <Text size="1" weight="medium" color="gray">
                  选择测试功能动作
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
                        {ACTION_CN_HINTS[act] || act}
                      </Select.Item>
                    ))}
                  </Select.Content>
                </Select.Root>
              </Flex>

              <Flex direction="column" gap="1">
                <Text size="1" weight="medium" color="gray">
                  测试输入参数（JSON 格式）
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
                        {invokeResult.ok === false ? '调用异常' : '试运行成功'}
                      </Badge>
                      <Badge variant="surface" color="gray">
                        执行通道：
                        {invokeResult.routed_via === 'remote_endpoint'
                          ? '外部在线服务'
                          : '本地内置兜底'}
                      </Badge>
                      <Code size="1" color="gray">
                        {invokeResult.duration_ms ?? 0} ms
                      </Code>
                    </Flex>

                    <Button
                      size="1"
                      variant="ghost"
                      color="gray"
                      type="button"
                      onClick={() => {
                        void copyPlainText(JSON.stringify(invokeResult.result, null, 2));
                        toast.success('已复制试运行返回结果');
                      }}
                    >
                      <Copy size={12} />
                      复制结果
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
                  <Play size={13} fill="currentColor" />
                  {invokeBusy ? '试运行中...' : '开始试运行'}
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
