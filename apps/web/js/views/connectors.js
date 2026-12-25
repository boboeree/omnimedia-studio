/**
 * View: 🔌 巨无霸组件与接入点 (16 Flagship Giant OSS Components & Hybrid Endpoint Hub)
 *
 * Groups 16 flagship 10k-150k+★ open-source giants across 4 tracks:
 *   1) agent_workflow    — Dify, n8n, MCP Protocol Hub, Ollama / vLLM
 *   2) av_voice_avatar   — MoneyPrinterTurbo, ComfyUI, CosyVoice+GPT-SoVITS, MuseTalk+SadTalker
 *   3) crawler_harvester — yt-dlp SDK, Douyin-TikTok-API, MediaCrawler, RSSHub+WeWe-RSS, Crawl4AI+Jina
 *   4) editorial_matrix  — STORM+GPT-Researcher, pyJianYingDraft+VectCutAPI, social-auto-upload+Postiz+doocs-md
 *
 * Supports Auto-Hybrid routing (Remote Endpoint -> seamless Embedded Native Python fallback),
 * concurrent health probing, inline endpoint/key configuration, live test-run invocation,
 * and 1-click blueprint exports (n8n workflow JSON, Dify OpenAPI 3.1 schema, MCP config, docker-compose.giants.yml).
 */

import { api } from '../api.js';
import { getState, asList } from '../store.js';
import {
  esc,
  safeUrl,
  toast,
  copyPlainText,
  renderEmpty,
  renderLoading,
  normalizeArray,
  normalizeObj,
  renderWorkflowFooter,
  bindWorkflowFooter,
} from '../ui.js';

const TRACK_GROUPS = [
  { key: 'agent_workflow', label: 'Agent 与工作流巨无霸', en: 'Dify · n8n · MCP · Ollama' },
  { key: 'av_voice_avatar', label: '音视频与数字人巨无霸', en: 'MoneyPrinter · ComfyUI · CosyVoice · MuseTalk' },
  { key: 'crawler_harvester', label: '爬虫与素材巨无霸', en: 'yt-dlp · TikTok-API · MediaCrawler · RSSHub · Crawl4AI' },
  { key: 'editorial_matrix', label: '排版剪映与矩阵巨无霸', en: 'STORM · pyJianYingDraft · social-auto-upload · Postiz' },
];

const FALLBACK_CONNECTORS = [
  { connector_id: 'dify_workflow', name: 'Dify Workflow & Agent', upstream_repo: 'langgenius/dify', star_badge: '90k+ ★', license: 'Apache-2.0/Dify', category: 'agent_workflow', protocol: 'REST-API', default_endpoint: 'http://127.0.0.1:5001', routing_mode: 'auto_hybrid', supported_actions: ['run_workflow', 'export_openapi'], description: '外部 Dify 工作流编排接入与 OpenAPI 3.1 工具双向集成。' },
  { connector_id: 'n8n_automation', name: 'n8n Node Automation', upstream_repo: 'n8n-io/n8n', star_badge: '80k+ ★', license: 'Sustainable-Use', category: 'agent_workflow', protocol: 'Webhook', default_endpoint: 'http://127.0.0.1:5678/webhook/omnimedia', routing_mode: 'auto_hybrid', supported_actions: ['trigger_webhook', 'export_workflow'], description: '触发 n8n 自动化节点流，或一键导出声浪工坊五端联动模板。' },
  { connector_id: 'mcp_protocol_hub', name: 'Model Context Protocol Hub', upstream_repo: 'modelcontextprotocol/servers', star_badge: '40k+ ★', license: 'MIT', category: 'agent_workflow', protocol: 'MCP-JSONRPC', default_endpoint: 'http://127.0.0.1:8000/api/agent/mcp-manifest', routing_mode: 'auto_hybrid', supported_actions: ['tools_list', 'export_config'], description: '面向 Claude Desktop、Cursor、AnythingLLM 的双向 MCP 工具总线。' },
  { connector_id: 'ollama_vllm_llm', name: 'Ollama / vLLM Local Gateway', upstream_repo: 'ollama/ollama', star_badge: '115k+ ★', license: 'MIT', category: 'agent_workflow', protocol: 'REST-API', default_endpoint: 'http://127.0.0.1:11434/v1', routing_mode: 'auto_hybrid', supported_actions: ['chat_completion', 'list_models'], description: '本地私有化大模型推理接入点，未连接时自动切换混合引擎。' },
  { connector_id: 'moneyprinter_turbo', name: 'MoneyPrinterTurbo Video', upstream_repo: 'harry0703/MoneyPrinterTurbo', star_badge: '35k+ ★', license: 'MIT', category: 'av_voice_avatar', protocol: 'REST-API', default_endpoint: 'http://127.0.0.1:8080', routing_mode: 'auto_hybrid', supported_actions: ['generate_video'], description: '外部短视频生成服务接入点，离线自动回退内置多轨 NLE 视频引擎。' },
  { connector_id: 'comfyui_workflow', name: 'ComfyUI Visual Node Graph', upstream_repo: 'comfyanonymous/ComfyUI', star_badge: '75k+ ★', license: 'GPL-3.0 (HTTP API)', category: 'av_voice_avatar', protocol: 'REST-API', default_endpoint: 'http://127.0.0.1:8188', routing_mode: 'auto_hybrid', supported_actions: ['generate_cover', 'system_stats'], description: '节点式文生图/封面渲染接入，离线自动回退高清 Pillow 播报视觉引擎。' },
  { connector_id: 'cosyvoice_gpt_sovits', name: 'CosyVoice / GPT-SoVITS TTS', upstream_repo: 'FunAudioLLM/CosyVoice', star_badge: '45k+ ★', license: 'Apache-2.0 / MIT', category: 'av_voice_avatar', protocol: 'REST-API', default_endpoint: 'http://127.0.0.1:9880', routing_mode: 'auto_hybrid', supported_actions: ['synthesize_speech'], description: '零样本声音克隆接入点，未连接时自动回退内置 8 主播 Edge-TTS。' },
  { connector_id: 'musetalk_sadtalker', name: 'MuseTalk / SadTalker Lip-Sync', upstream_repo: 'TMElyralab/MuseTalk', star_badge: '20k+ ★', license: 'MIT / Apache-2.0', category: 'av_voice_avatar', protocol: 'REST-API', default_endpoint: 'http://127.0.0.1:7860', routing_mode: 'auto_hybrid', supported_actions: ['apply_avatar_pip'], description: '口型驱动数字人服务接入，未连接时自动回退内置音频响应式动态角标 PiP。' },
  { connector_id: 'ytdlp_sdk', name: 'yt-dlp Native Python SDK', upstream_repo: 'yt-dlp/yt-dlp', star_badge: '110k+ ★', license: 'Unlicense', category: 'crawler_harvester', protocol: 'Python-SDK', default_endpoint: 'embedded://yt_dlp', routing_mode: 'embedded_native', supported_actions: ['capabilities', 'probe'], description: '内嵌原生 Python SDK，直连 1,755+ 全球视频与音频站点提取器。' },
  { connector_id: 'douyin_tiktok_api', name: 'Douyin / TikTok Download API', upstream_repo: 'Evil0ctal/Douyin_TikTok_Download_API', star_badge: '14k+ ★', license: 'Apache-2.0', category: 'crawler_harvester', protocol: 'REST-API', default_endpoint: 'http://127.0.0.1:8090', routing_mode: 'auto_hybrid', supported_actions: ['parse_share_url'], description: '抖音/快手/小红书/TikTok 无水印流解析服务，自带内置国内反爬解析兜底。' },
  { connector_id: 'mediacrawler_bridge', name: 'MediaCrawler Dataset Bridge', upstream_repo: 'NanmiCoder/MediaCrawler', star_badge: '32k+ ★', license: 'Non-Commercial / Bridge', category: 'crawler_harvester', protocol: 'Dataset-Bridge', default_endpoint: 'local://data/mediacrawler_import', routing_mode: 'auto_hybrid', supported_actions: ['sync_trends', 'import_batch'], description: '一键导入 MediaCrawler 社媒帖子与热评 JSON/CSV 批次，或回退内置 16 源雷达。' },
  { connector_id: 'rsshub_wewerss', name: 'RSSHub + WeWe-RSS Gateway', upstream_repo: 'DIYgod/RSSHub', star_badge: '36k+ ★', license: 'MIT / Route-Bridge', category: 'crawler_harvester', protocol: 'REST-API', default_endpoint: 'http://127.0.0.1:1200', routing_mode: 'auto_hybrid', supported_actions: ['sync_subscriptions'], description: '自建 RSSHub / WeWe-RSS 公众号实例接入，离线自动回退内置创作者订阅池。' },
  { connector_id: 'crawl4ai_jina', name: 'Crawl4AI & Jina Reader', upstream_repo: 'unclecode/crawl4ai', star_badge: '40k+ ★', license: 'Apache-2.0', category: 'crawler_harvester', protocol: 'REST-API', default_endpoint: 'http://127.0.0.1:11235', routing_mode: 'auto_hybrid', supported_actions: ['extract_clean_markdown'], description: '网页降噪与 LLM 纯净阅读抽取接入，自带内置 trafilatura + #js_content 引擎。' },
  { connector_id: 'storm_gpt_researcher', name: 'Stanford STORM & GPT-Researcher', upstream_repo: 'stanford-oval/storm', star_badge: '25k+ ★', license: 'MIT / Apache-2.0', category: 'editorial_matrix', protocol: 'REST-API', default_endpoint: 'http://127.0.0.1:8030', routing_mode: 'auto_hybrid', supported_actions: ['deep_research'], description: '多专家交叉提问深度调研接入点，内置三视角 STORM 深研引擎开箱即用。' },
  { connector_id: 'pyjianying_vectcut', name: 'pyJianYingDraft & VectCutAPI', upstream_repo: 'GuanYixuan/pyJianYingDraft', star_badge: '5k+ ★', license: 'MIT / Apache-2.0', category: 'editorial_matrix', protocol: 'REST-API', default_endpoint: 'http://127.0.0.1:9001', routing_mode: 'auto_hybrid', supported_actions: ['export_jianying_zip'], description: '剪映专业版 / CapCut 微秒级多轨草稿生成与直推引擎。' },
  { connector_id: 'social_auto_upload_postiz', name: 'social-auto-upload + Postiz + doocs/md', upstream_repo: 'dreammis/social-auto-upload', star_badge: '28k+ ★', license: 'MIT / API-Bridge', category: 'editorial_matrix', protocol: 'REST-API', default_endpoint: 'http://127.0.0.1:4200', routing_mode: 'auto_hybrid', supported_actions: ['validate_matrix', 'schedule_post'], description: '五端矩阵排期、微信内联 CSS 排版与 Playwright Cookie 兼容分发接入点。' },
];

let root = null;
let appCtx = null;
let connectors = [...FALLBACK_CONNECTORS];
let filterTrack = '';
let openConfigIds = new Set();
let cachedBlueprints = null;

export async function mount(container, ctx) {
  root = container;
  appCtx = ctx;

  root.innerHTML = `
    <div class="view-header">
      <div class="view-header-copy">
        <div class="view-kicker">ECOSYSTEM HUB · 16 FLAGSHIP OPEN-SOURCE GIANTS & AUTO-HYBRID ENDPOINTS</div>
        <h1>巨无霸组件与接入点</h1>
        <p class="view-lead">将业界 16 大顶流开源巨无霸（Dify / n8n / MCP / Ollama / MoneyPrinterTurbo / ComfyUI / CosyVoice / MuseTalk / yt-dlp / MediaCrawler / RSSHub / Crawl4AI / STORM / pyJianYingDraft / Postiz / social-auto-upload）标准化为可热插拔组件：<strong>配了远程地址即走远程集群，未配地址 100% 自动回退内置原生引擎开箱即用</strong>。</p>
      </div>
      <div class="btn-group">
        <button id="conn-btn-go-super" class="btn btn-secondary" type="button">👑 前往超级总控 Agent</button>
        <button id="conn-btn-probe-all" class="btn btn-primary" type="button">🩺 并发探活全部 16 接入点</button>
      </div>
    </div>

    <!-- 1-Click Integration Blueprints Export Bar -->
    <div class="panel panel-warm mb-md stack-sm">
      <div class="row-between">
        <div>
          <strong style="font-size:13.5px;">📦 一键导出外部巨无霸双向联动蓝图 (Blueprints & Sidecar Compose)</strong>
          <div class="muted small">可直接导入 n8n / Dify / Claude MCP 客户端，或使用 Docker Compose 一键拉起外部伴生巨无霸集群。</div>
        </div>
        <div class="btn-group">
          <button class="btn btn-sm btn-secondary" data-bp-key="n8n_workflow_json" data-bp-file="omnimedia_n8n_workflow.json" type="button">导出 n8n 工作流 JSON</button>
          <button class="btn btn-sm btn-secondary" data-bp-key="dify_openapi_schema" data-bp-file="omnimedia_dify_openapi.json" type="button">导出 Dify OpenAPI 工具包</button>
          <button class="btn btn-sm btn-secondary" data-bp-key="mcp_server_config" data-bp-file="omnimedia_mcp_config.json" type="button">导出 MCP 配置</button>
          <button class="btn btn-sm btn-primary" data-bp-key="docker_compose_giants_yaml" data-bp-file="docker-compose.giants.yml" type="button">查看 docker-compose.giants.yml</button>
        </div>
      </div>

      <div id="conn-blueprint-viewer" class="hidden inner-tint stack-sm">
        <div class="row-between">
          <strong id="conn-bp-title" class="mono small">blueprint</strong>
          <div class="btn-group">
            <button id="conn-bp-copy" class="btn btn-xs btn-primary" type="button">复制内容</button>
            <button id="conn-bp-download" class="btn btn-xs btn-ok" type="button">下载文件</button>
            <button id="conn-bp-close" class="btn btn-xs btn-ghost" type="button">收起</button>
          </div>
        </div>
        <pre id="conn-bp-pre" class="scraped-preview mono" style="max-height:220px;margin:0;"></pre>
      </div>
    </div>

    <!-- Track Filter Chips -->
    <div class="panel panel-tight mb-md row-between">
      <div class="chip-bar" id="conn-track-chips">
        <button type="button" class="chip active" data-ctrack="">全部 16 大巨无霸组件</button>
        ${TRACK_GROUPS.map((g) => `<button type="button" class="chip" data-ctrack="${g.key}">${esc(g.label)}</button>`).join('')}
      </div>
      <span id="conn-summary-badge" class="badge badge-ok badge-mono">16/16 Auto-Hybrid 就绪</span>
    </div>

    <!-- Grouped 16 Connector Cards -->
    <div id="conn-groups-container" class="stack-lg">${renderLoading('正在加载 16 大巨无霸组件与接入点状态...')}</div>

    <div id="conn-workflow-footer"></div>
  `;

  bindEvents();
  renderFooter();
  await loadConnectors();
}

export async function onActivate() {
  await loadConnectors();
}

function renderFooter() {
  const wfActions = [
    { label: '👑 启动超级总控 Agent 调度全站组件', view: 'agent', payload: { tab: 'super' }, primary: true },
    { label: '⚡ 返回一键全自动创作台', view: 'autopilot' },
    { label: '08 查看后端架构监控与 28 项开源矩阵', view: 'settings' },
  ];
  const host = root.querySelector('#conn-workflow-footer');
  host.innerHTML = renderWorkflowFooter({
    step: 'PLUGGABLE ECOSYSTEM',
    copy: '所有接入点均支持 Auto-Hybrid 智能混合路由：无需额外部署即可通过内置原生引擎 100% 运行，接入自建 ComfyUI / Dify / n8n / CosyVoice 后自动无缝接管。',
    actions: wfActions,
  });
  bindWorkflowFooter(host, appCtx, wfActions);
}

function bindEvents() {
  root.querySelector('#conn-btn-go-super').addEventListener('click', () => {
    appCtx.goToView('agent', { tab: 'super' });
  });
  root.querySelector('#conn-btn-probe-all').addEventListener('click', handleProbeAll);

  root.querySelectorAll('#conn-track-chips [data-ctrack]').forEach((chip) => {
    chip.addEventListener('click', () => {
      filterTrack = chip.dataset.ctrack;
      root.querySelectorAll('#conn-track-chips [data-ctrack]').forEach((x) => x.classList.toggle('active', x === chip));
      renderConnectors();
    });
  });

  root.querySelectorAll('[data-bp-key]').forEach((btn) => {
    btn.addEventListener('click', () => handleShowBlueprint(btn.dataset.bpKey, btn.dataset.bpFile));
  });
  root.querySelector('#conn-bp-close').addEventListener('click', () => {
    root.querySelector('#conn-blueprint-viewer').classList.add('hidden');
  });
}

async function loadConnectors() {
  try {
    const res = await api.connectors.list();
    const arr = asList(res, ['connectors', 'items', 'data']);
    if (arr.length) {
      connectors = arr;
    }
    const remoteOnline = connectors.filter((c) => c.last_probe_status === 'online' || c.remote_reachable).length;
    const badge = root.querySelector('#conn-summary-badge');
    if (badge) {
      badge.textContent = `${connectors.length} 组件就绪 · ${remoteOnline} 远程直连 / ${connectors.length} 原生兜底`;
    }
  } catch {
    // keep rich 16 fallback specs
  }
  renderConnectors();
}

function renderConnectors() {
  const host = root.querySelector('#conn-groups-container');
  if (!host) return;

  const groupsToShow = filterTrack ? TRACK_GROUPS.filter((g) => g.key === filterTrack) : TRACK_GROUPS;

  host.innerHTML = groupsToShow
    .map((grp) => {
      const items = connectors.filter((c) => (c.category || 'agent_workflow') === grp.key);
      if (!items.length) return '';
      return `
        <section class="stack-sm">
          <div class="row-between" style="border-bottom:1px solid var(--line-subtle);padding-bottom:6px;">
            <h2 class="panel-title">${esc(grp.label)}</h2>
            <span class="muted small mono">${esc(grp.en)} · ${items.length} 个组件</span>
          </div>
          <div class="connector-grid">
            ${items.map(renderConnectorCard).join('')}
          </div>
        </section>
      `;
    })
    .join('');

  // Bind card actions
  host.querySelectorAll('[data-conn-toggle-cfg]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.connToggleCfg;
      if (openConfigIds.has(id)) openConfigIds.delete(id);
      else openConfigIds.add(id);
      renderConnectors();
    });
  });

  host.querySelectorAll('[data-conn-probe]').forEach((btn) => {
    btn.addEventListener('click', () => handleProbeOne(btn.dataset.connProbe, btn));
  });

  host.querySelectorAll('[data-conn-invoke]').forEach((btn) => {
    btn.addEventListener('click', () => handleInvokeOne(btn.dataset.connInvoke, btn));
  });

  host.querySelectorAll('[data-conn-save-form]').forEach((form) => {
    form.addEventListener('submit', (e) => handleSaveConfig(e, form.dataset.connSaveForm));
  });
}

function renderConnectorCard(c) {
  const id = c.connector_id || c.id;
  const isRemoteOnline = c.last_probe_status === 'online' || c.last_probe_status === 'remote_online' || Boolean(c.remote_reachable);
  const mode = c.routing_mode || 'auto_hybrid';
  const endpoint = c.endpoint_url || c.default_endpoint || '';
  const actions = normalizeArray(c.supported_actions);
  const isOpen = openConfigIds.has(id);
  const repoUrl = c.upstream_repo && !c.upstream_repo.startsWith('http') ? `https://github.com/${c.upstream_repo}` : c.upstream_repo;

  return `
    <article class="connector-card ${isRemoteOnline ? 'remote-online' : 'native-ready'}" data-conn-card="${esc(id)}">
      <div class="row-between">
        <div class="row-wrap" style="gap:5px;">
          <span class="badge badge-dark badge-mono">${esc(c.star_badge || '★ OSS')}</span>
          <span class="badge badge-mono">${esc(c.protocol || 'REST-API')}</span>
          <span class="badge">${esc(c.license || 'MIT')}</span>
        </div>
        <span class="badge ${isRemoteOnline ? 'badge-accent' : 'badge-ok'}">
          ${isRemoteOnline ? '⚡ 远程接入点已连接' : '🟢 内置原生引擎就绪'}
        </span>
      </div>

      <div>
        <strong style="font-size:14.5px;font-family:var(--font-serif);">${esc(c.name)}</strong>
        <div class="small mono">
          ${repoUrl ? `<a href="${safeUrl(repoUrl)}" target="_blank" rel="noopener noreferrer">${esc(c.upstream_repo)}</a>` : esc(id)}
        </div>
      </div>

      <div class="muted small" style="line-height:1.48;">${esc(c.description || '')}</div>

      <div class="row-between small muted mono">
        <span class="truncate" style="max-width:190px;" title="${esc(endpoint)}">${esc(endpoint || 'embedded')}</span>
        <span>${c.last_probe_ms ? `${c.last_probe_ms}ms · ` : ''}调用 ${c.total_calls ?? 0}</span>
      </div>

      <div class="row-between" style="margin-top:auto;padding-top:6px;border-top:1px dashed var(--line-subtle);">
        <div class="btn-group">
          <button type="button" class="btn btn-xs btn-secondary" data-conn-probe="${esc(id)}">🩺 探活</button>
          <button type="button" class="btn btn-xs btn-primary" data-conn-invoke="${esc(id)}">▶️ 试运行</button>
        </div>
        <button type="button" class="btn btn-xs btn-ghost" data-conn-toggle-cfg="${esc(id)}">⚙️ ${isOpen ? '收起配置' : '配置接入点'}</button>
      </div>

      ${
        isOpen
          ? `
        <form class="inner-tint stack-sm" data-conn-save-form="${esc(id)}">
          <div class="field">
            <label class="field-label">Endpoint URL</label>
            <input class="input input-sm mono" name="endpoint_url" value="${esc(endpoint)}" placeholder="http://127.0.0.1:..." />
          </div>
          <div class="grid-2">
            <div class="field">
              <label class="field-label">API Key / Token</label>
              <input class="input input-sm" type="password" name="api_key" placeholder="${esc(
                c.api_key_masked ? `已保存 (${c.api_key_masked})` : '可选密钥'
              )}" />
            </div>
            <div class="field">
              <label class="field-label">路由策略</label>
              <select class="select select-sm" name="routing_mode">
                <option value="auto_hybrid" ${mode === 'auto_hybrid' ? 'selected' : ''}>智能混合 (远程→原生兜底)</option>
                <option value="embedded_native" ${mode === 'embedded_native' ? 'selected' : ''}>仅内置原生引擎</option>
                <option value="remote_endpoint" ${mode === 'remote_endpoint' ? 'selected' : ''}>强制远程接入点</option>
              </select>
            </div>
          </div>
          <div class="row-between">
            <label class="check-row">
              <input type="checkbox" name="enabled" ${c.enabled !== false && c.enabled !== 0 ? 'checked' : ''} />
              <span>启用该组件</span>
            </label>
            <button type="submit" class="btn btn-xs btn-ok">保存接入点</button>
          </div>
        </form>
      `
          : ''
      }

      <div class="hidden scraped-preview mono small" data-conn-output="${esc(id)}" style="max-height:150px;"></div>
    </article>
  `;
}

async function handleProbeAll(e) {
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.textContent = '并发探活 16 接入点中...';
  try {
    const res = await api.connectors.probeAll();
    const online = res.remote_online ?? res.online_count ?? 0;
    toast(`探活完成：${online} 个外部远程实例在线，16/16 内置原生引擎全部可用！`, 'ok');
    await loadConnectors();
  } catch (err) {
    toast(`批量探活失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '🩺 并发探活全部 16 接入点';
  }
}

async function handleProbeOne(connectorId, btn) {
  btn.disabled = true;
  btn.textContent = '探活中...';
  try {
    const res = await api.connectors.probe(connectorId);
    const outBox = root.querySelector(`[data-conn-output="${CSS.escape(connectorId)}"]`);
    if (outBox) {
      outBox.classList.remove('hidden');
      outBox.textContent = JSON.stringify(res, null, 2);
    }
    toast(
      `${connectorId}: ${res.remote_reachable || res.status === 'online' ? '⚡ 远程接入点在线' : '🟢 自动走内置原生引擎'} (${
        res.latency_ms ?? res.probe_ms ?? 1
      }ms)`,
      'ok'
    );
    await loadConnectors();
  } catch (err) {
    toast(`探活失败: ${err.message}`, 'error');
    btn.disabled = false;
    btn.textContent = '🩺 探活';
  }
}

async function handleInvokeOne(connectorId, btn) {
  const spec = connectors.find((x) => (x.connector_id || x.id) === connectorId) || {};
  const actions = normalizeArray(spec.supported_actions);
  const action = actions[0] || 'default';
  const topic = getState().activeTopic || 'AI 一人自媒体矩阵自动化实测';

  btn.disabled = true;
  btn.textContent = '运行中...';
  try {
    const res = await api.connectors.invoke(connectorId, {
      action,
      payload: { topic, query: topic, prompt: topic },
    });
    const outBox = root.querySelector(`[data-conn-output="${CSS.escape(connectorId)}"]`);
    if (outBox) {
      outBox.classList.remove('hidden');
      outBox.textContent = `[routed_via: ${res.routed_via || 'embedded_native'} · ${res.duration_ms ?? 0}ms]\n${JSON.stringify(
        res.result ?? res,
        null,
        2
      )}`;
    }
    toast(`组件 [${spec.name || connectorId}] 试运行成功（路由: ${res.routed_via || 'embedded_native'}）`, 'ok');
  } catch (err) {
    toast(`试运行失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '▶️ 试运行';
  }
}

async function handleSaveConfig(e, connectorId) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const body = {
    endpoint_url: String(fd.get('endpoint_url') || '').trim(),
    routing_mode: String(fd.get('routing_mode') || 'auto_hybrid'),
    enabled: e.target.querySelector('input[name="enabled"]').checked,
  };
  const apiKey = String(fd.get('api_key') || '').trim();
  if (apiKey) body.api_key = apiKey;

  try {
    await api.connectors.configure(connectorId, body);
    toast(`已保存接入点配置: ${connectorId}`, 'ok');
    await loadConnectors();
  } catch (err) {
    toast(`保存失败: ${err.message}`, 'error');
  }
}

async function handleShowBlueprint(bpKey, filename) {
  const viewer = root.querySelector('#conn-blueprint-viewer');
  const titleEl = root.querySelector('#conn-bp-title');
  const preEl = root.querySelector('#conn-bp-pre');
  viewer.classList.remove('hidden');
  titleEl.textContent = filename;
  preEl.textContent = '正在导出集成蓝图...';

  try {
    if (!cachedBlueprints) {
      cachedBlueprints = await api.connectors.blueprints();
    }
    const raw = normalizeObj(cachedBlueprints)[bpKey] ?? cachedBlueprints;
    const content = typeof raw === 'string' ? raw : JSON.stringify(raw, null, 2);
    preEl.textContent = content;

    root.querySelector('#conn-bp-copy').onclick = async () => {
      const ok = await copyPlainText(content);
      toast(ok ? `已复制 ${filename}` : '复制失败', ok ? 'ok' : 'error');
    };
    root.querySelector('#conn-bp-download').onclick = () => {
      const mime = filename.endsWith('.yml') ? 'text/yaml' : 'application/json';
      const blob = new Blob([content], { type: mime });
      const u = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = u;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(u);
    };
  } catch (err) {
    preEl.textContent = `导出蓝图失败: ${err.message}`;
  }
}
