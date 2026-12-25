/**
 * View 08: 模型路由与架构全景
 * Live Backend Architecture Health, API Latency & EventBus Monitor |
 * LLM / TTS / Image / Stock API Keys | Blogger Persona & Real-Experience Notes |
 * 28-Row v3 Open-Source Architecture Matrix Table.
 */

import { api } from '../api.js';
import { asList } from '../store.js';
import {
  esc,
  safeUrl,
  toast,
  fmtDate,
  fmtNum,
  renderEmpty,
  renderLoading,
  normalizeArray,
  normalizeObj,
  renderWorkflowFooter,
  bindWorkflowFooter,
  getRuntime,
} from '../ui.js';

let root = null;
let appCtx = null;
let ossRows = [];
let activeOssTrack = '';

export async function mount(container, ctx) {
  root = container;
  appCtx = ctx;
  root.innerHTML = `
    <div class="view-header">
      <div class="view-header-copy">
        <div class="view-kicker">08 · Architecture Observability, Web + Electron Monorepo & 28-OSS Blueprint</div>
        <h1>模型路由与架构全景</h1>
        <p class="view-lead">实时观测后端分层架构健康度、<code>X-Process-Time-Ms</code> API 延迟、<code>EventBus</code> 领域事件流与<strong>同构 Web + Electron 桌面端打包能力</strong>；统一管理模型路由密钥、去 AI 味经历库与 28 项开源融合矩阵。</p>
      </div>
      <div class="btn-group">
        <button id="set-btn-refresh-arch" class="btn btn-secondary" type="button">↻ 刷新架构与桌面端状态</button>
      </div>
    </div>

    <!-- NEW v3: Live Backend Architecture Health, API Latency & EventBus Monitor -->
    <div class="panel stack-md mb-md">
      <div class="panel-head panel-head-plain" style="margin-bottom:0;">
        <div>
          <h2 class="panel-title">🩺 后端架构健康度 · API 延迟 · EventBus 事件总线监控</h2>
          <p class="panel-sub">观测 SQLite WAL 版本化迁移、HTTP 中间件耗时统计、异步 SSE 任务通道与最近领域事件。</p>
        </div>
        <span id="arch-status-badge" class="badge badge-ok">检查中...</span>
      </div>
      <div id="arch-monitor-box">${renderLoading('正在采集后端架构与 EventBus 指标...')}</div>
    </div>

    <!-- NEW v3: Web + Electron Monorepo Packaging & Desktop Capability Card -->
    <div class="panel stack-sm mb-md">
      <div class="panel-head panel-head-plain" style="margin-bottom:0;">
        <div>
          <h2 class="panel-title">🖥️ Web + Electron 同构 Monorepo 打包与桌面端能力全景</h2>
          <p class="panel-sub">一套前端代码同时运行于 Web 浏览器与 Electron 桌面端（<code>.dmg</code> / <code>.exe</code> / <code>.AppImage</code> / <code>.deb</code>），支持本地剪映草稿目录直装与持久化浏览器扫码提取 Cookie。</p>
        </div>
        <span id="desktop-mode-badge" class="badge badge-mono">检测中...</span>
      </div>
      <div id="desktop-info-box">${renderLoading('正在读取桌面端桥接与 Monorepo 打包状态...')}</div>
    </div>

    <div class="grid-2 mb-md">
      <!-- LLM / TTS / Image / Stock Keys -->
      <div class="panel stack-sm">
        <div class="panel-head panel-head-plain">
          <h2 class="panel-title">模型路由与外部 API Key</h2>
          <span class="badge">密钥自动脱敏回显</span>
        </div>
        <form id="set-keys-form" class="stack-sm">
          <div class="field">
            <label class="field-label">LLM Base URL（兼容 OpenAI 格式）</label>
            <input id="set-llm-base" class="input input-sm" name="llm_base_url" placeholder="https://api.deepseek.com/v1" />
          </div>
          <div class="grid-2">
            <div class="field">
              <label class="field-label">LLM 模型名</label>
              <input id="set-llm-model" class="input input-sm" name="llm_model" placeholder="deepseek-chat / gpt-4o-mini" />
            </div>
            <div class="field">
              <label class="field-label">LLM API Key</label>
              <input id="set-llm-key" class="input input-sm" type="password" name="llm_api_key" placeholder="sk-...（留空不修改）" />
            </div>
          </div>
          <div class="grid-2">
            <div class="field">
              <label class="field-label">TTS API Key（CosyVoice/OpenAI）</label>
              <input id="set-tts-key" class="input input-sm" type="password" name="tts_api_key" placeholder="可选，默认使用免费 edge-tts" />
            </div>
            <div class="field">
              <label class="field-label">文生图 API Key（SiliconFlow/OpenAI）</label>
              <input id="set-img-key" class="input input-sm" type="password" name="image_api_key" placeholder="可选，默认高清 Pillow 信息卡" />
            </div>
          </div>
          <div class="grid-2">
            <div class="field">
              <label class="field-label">Pexels Stock API Key</label>
              <input id="set-pexels-key" class="input input-sm" type="password" name="pexels_api_key" placeholder="可选，视频 B-Roll 检索" />
            </div>
            <div class="field">
              <label class="field-label">Pixabay Stock API Key</label>
              <input id="set-pixabay-key" class="input input-sm" type="password" name="pixabay_api_key" placeholder="可选" />
            </div>
          </div>
          <div class="grid-2">
            <div class="field">
              <label class="field-label">公众号 AppID</label>
              <input id="set-wx-appid" class="input input-sm" name="wechat_appid" placeholder="wx..." />
            </div>
            <div class="field">
              <label class="field-label">公众号 AppSecret</label>
              <input id="set-wx-secret" class="input input-sm" type="password" name="wechat_secret" placeholder="留空不修改" />
            </div>
          </div>
          <div class="row-end mt-sm">
            <button class="btn btn-primary btn-sm" type="submit">保存模型路由与密钥</button>
          </div>
        </form>
      </div>

      <!-- Blogger Persona & Real-Experience Notes -->
      <div class="panel stack-sm">
        <div class="panel-head panel-head-plain">
          <h2 class="panel-title">博主真实人设与一手经历库</h2>
          <span class="badge badge-ok">去 AI 味注入源</span>
        </div>
        <form id="set-persona-form" class="stack-sm">
          <div class="grid-2">
            <div class="field">
              <label class="field-label">博主昵称 / 专栏名</label>
              <input id="per-name" class="input input-sm" placeholder="例如：声浪观察室" />
            </div>
            <div class="field">
              <label class="field-label">语言调性 / 风格定位</label>
              <input id="per-tone" class="input input-sm" placeholder="犀利、克制、重算账与实证" />
            </div>
          </div>
          <div class="field">
            <label class="field-label">目标读者画像</label>
            <input id="per-audience" class="input input-sm" placeholder="关注 AI 落地的一线产品经理、独立开发者与创作者" />
          </div>
          <div class="field">
            <label class="field-label">签名观点 / 禁用套话</label>
            <input id="per-signature" class="input input-sm" placeholder="例如：先算成本账，再谈颠覆性；禁用“赋能/抓手/综上所述”" />
          </div>
          <div class="field">
            <label class="field-label">真实踩坑与一手经历备忘录（每条一行）</label>
            <textarea id="per-notes" class="textarea" style="min-height:132px;" placeholder="2026-10 实测把周报从 4 小时压缩到 18 分钟&#10;踩坑：盲目上大参数模型反而让批处理超时率升到 12%..."></textarea>
          </div>
          <div class="row-end mt-sm">
            <button class="btn btn-ok btn-sm" type="submit">保存人设与经历库</button>
          </div>
        </form>
      </div>
    </div>

    <!-- 28-Row v3 Open-Source Architecture Matrix -->
    <div class="panel stack-sm">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">28 项开源架构选型与能力复用全景矩阵 (v3)</h2>
          <p class="panel-sub">完整开源致谢与工程拆解见 <code>THIRD_PARTY_NOTICES.md</code>、<code>docs/OSS_DEEP_RESEARCH_V3.md</code> 与 <code>docs/BACKEND_AND_UX_ARCHITECTURE_V3.md</code>。</p>
        </div>
        <span id="oss-count-badge" class="badge badge-mono">0</span>
      </div>
      <div id="oss-track-chips" class="chip-bar"></div>
      <div id="oss-matrix-box">${renderLoading('加载开源架构矩阵...')}</div>
    </div>

    <div id="set-workflow-footer"></div>
  `;

  root.querySelector('#set-keys-form').addEventListener('submit', handleSaveKeys);
  root.querySelector('#set-persona-form').addEventListener('submit', handleSavePersona);
  root.querySelector('#set-btn-refresh-arch').addEventListener('click', () => {
    loadArchitectureMonitor();
    loadDesktopInfo();
  });

  renderFooter();
  await Promise.all([loadArchitectureMonitor(), loadDesktopInfo(), loadSettings(), loadPersona(), loadOssMatrix()]);
}

export async function onActivate() {
  await Promise.all([loadArchitectureMonitor(), loadDesktopInfo(), loadSettings(), loadPersona()]);
}

async function loadDesktopInfo() {
  const box = root.querySelector('#desktop-info-box');
  const badge = root.querySelector('#desktop-mode-badge');
  if (!box) return;
  try {
    const rt = getRuntime();
    const [srvInfo, rtInfo] = await Promise.all([
      api.system.desktopInfo().catch(() => ({})),
      rt.getInfo().catch(() => ({})),
    ]);
    const isElec = rt.isElectron();
    if (badge) {
      badge.textContent = isElec ? '🖥️ Electron 桌面端激活' : '🌐 Web 同构模式';
      badge.className = `badge badge-mono ${isElec ? 'badge-ok' : 'badge-accent'}`;
    }

    const targets = normalizeArray(srvInfo?.targets || srvInfo?.build_targets);
    const displayTargets = targets.length
      ? targets.join(' · ')
      : 'macOS (.dmg / .zip) · Windows (.exe NSIS) · Linux (.AppImage / .deb)';
    const jyPath =
      rtInfo?.jianyingDraftRoot ||
      srvInfo?.jianying_draft_dir ||
      srvInfo?.jianying_default_path ||
      '~/Movies/JianyingPro/.../com.lveditor.draft (macOS) | %LOCALAPPDATA%\\JianyingPro (Win)';
    const unpackedReady = Boolean(srvInfo?.unpacked_bundle_exists || srvInfo?.desktop_packaged || srvInfo?.electron_ready);

    box.innerHTML = `
      <div class="grid-2">
        <div class="inner-tint stack-sm">
          <div class="row-between">
            <strong style="font-size:12.5px;">同构运行时与本地剪映桥接</strong>
            <span class="badge ${unpackedReady || isElec ? 'badge-ok' : ''} badge-mono">${
              isElec ? 'IPC 已连接' : unpackedReady ? '桌面包已构建' : 'OmniRuntime SDK 就绪'
            }</span>
          </div>
          <div class="small"><strong>当前宿主：</strong>${isElec ? 'Electron Desktop BrowserWindow (Preload IPC + Python Supervisor)' : 'Web 浏览器（自动启用 .zip 下载与 Web 引导回退）'}</div>
          <div class="small"><strong>剪映草稿目录：</strong><code class="mono">${esc(String(jyPath))}</code></div>
          <div class="small"><strong>桌面专属解锁：</strong>一键解压改写剪映草稿占位路径、内置持久化窗口扫码提取五端 Cookie + <code>yt-dlp cookies.txt</code>、本地文件夹定位。</div>
        </div>

        <div class="inner-tint stack-sm">
          <div class="row-between">
            <strong style="font-size:12.5px;">Monorepo 工程拓扑与构建目标</strong>
            <span class="badge badge-mono">electron-builder</span>
          </div>
          <div class="small"><strong>工作区包：</strong><code>apps/web</code> · <code>apps/api</code> · <code>apps/desktop</code> · <code>packages/desktop-bridge</code> · <code>packages/*</code></div>
          <div class="small"><strong>跨平台安装包：</strong>${esc(displayTargets)}</div>
          <div class="small mono muted">启动与打包: <code>npm run dev:web</code> | <code>npm run dev:desktop</code> | <code>npm run pack:desktop</code></div>
        </div>
      </div>
    `;
  } catch (err) {
    box.innerHTML = renderEmpty('读取桌面端信息失败', err.message);
  }
}

function renderFooter() {
  const wfActions = [
    { label: '📅 配置 Cron 定时自动化规则', view: 'calendar' },
    { label: '⚡ 返回一键全自动创作台开始生产 →', view: 'autopilot', primary: true },
  ];
  const host = root.querySelector('#set-workflow-footer');
  host.innerHTML = renderWorkflowFooter({
    step: 'SYSTEM READY',
    copy: '配置好人设经历库与模型路由（未填 API Key 亦可全程离线混合双引擎运行）后，即可回到全自动创作台一键出稿出片。',
    actions: wfActions,
  });
  bindWorkflowFooter(host, appCtx, wfActions);
}

/* ---------------- Live Backend Architecture & EventBus Monitor ---------------- */
async function loadArchitectureMonitor() {
  const box = root.querySelector('#arch-monitor-box');
  const badge = root.querySelector('#arch-status-badge');
  if (!box) return;

  const t0 = performance.now();
  try {
    const [archRes, evRes, healthRes] = await Promise.all([
      api.system.architecture().catch(() => null),
      api.system.events(16).catch(() => null),
      api.system.health().catch(() => null),
    ]);
    const clientRttMs = Math.round(performance.now() - t0);

    const arch = archRes || {};
    const health = arch.health || healthRes || {};
    const metrics = normalizeObj(arch.api_metrics || arch.metrics);
    const dbInfo = normalizeObj(arch.database || arch.db);
    const schedInfo = normalizeObj(arch.scheduler || arch.cron);
    const events = asList(evRes || arch.recent_events || arch.events, ['events', 'items', 'data']);
    const layers = normalizeArray(arch.layers || arch.modules);
    const topRoutes = normalizeArray(metrics.top_routes || metrics.routes);

    const isHealthy = health.status === 'ok' || health.ok !== false;
    if (badge) {
      badge.textContent = isHealthy ? `运行正常 · RTT ${clientRttMs}ms` : '部分降级';
      badge.className = `badge ${isHealthy ? 'badge-ok' : 'badge-warn'} badge-mono`;
    }

    const avgMs = metrics.avg_latency_ms ?? metrics.avg_ms ?? clientRttMs;
    const rawReqs = metrics.total_requests ?? metrics.requests ?? 0;
    const totalReqs = typeof rawReqs === 'object' ? rawReqs.total ?? 0 : rawReqs;
    const tableCount =
      typeof dbInfo.table_count === 'number'
        ? dbInfo.table_count
        : Array.isArray(dbInfo.tables)
        ? dbInfo.tables.length
        : typeof dbInfo.tables === 'object' && dbInfo.tables
        ? Object.keys(dbInfo.tables).length
        : 25;
    const rawSchema = dbInfo.schema_version ?? dbInfo.migration_version ?? arch.migrations?.current_version ?? 'v3';
    const schemaVer =
      typeof rawSchema === 'object' && rawSchema
        ? rawSchema.current_version ?? rawSchema.latest_version ?? rawSchema.version ?? 'v3'
        : rawSchema;
    const rawEventsCount = arch.total_events ?? arch.event_bus?.total_published ?? events.length;
    const eventCount = typeof rawEventsCount === 'object' ? events.length : rawEventsCount;
    const rawRules = schedInfo.enabled_rules ?? schedInfo.active_rules ?? schedInfo.rules_count ?? '就绪';
    const activeRules = Array.isArray(rawRules) ? rawRules.length : typeof rawRules === 'object' ? '就绪' : rawRules;

    const defaultLayers = [
      { name: 'SQLite WAL + Versioned Migrations', status: 'ok', detail: `${tableCount} 张归一化表 · Schema ${schemaVer}` },
      { name: 'EventBus + Async SSE Stream', status: 'ok', detail: `/api/system/tasks/{id}/stream 实时推送` },
      { name: 'Autopilot 5-Stage DAG Engine', status: 'ok', detail: 'STORM深研 → 图文图表 → 3:4卡 → 视频/播客 → 剪映&五端包' },
      { name: 'JianYing Pro & Dual-Host Podcast', status: 'ok', detail: '微秒级多轨草稿 .zip + 阿泽×知夏双人声波成片' },
      { name: 'Cron Scheduler & Title A/B Scorer', status: 'ok', detail: `定时自动化规则 (${activeRules}) + 五维 CTR 预测` },
    ];
    const displayLayers = layers.length ? layers : defaultLayers;

    box.innerHTML = `
      <div class="kpi-strip" style="margin-bottom:12px;">
        <div class="kpi-cell">
          <div class="kpi-label">存储引擎与版本迁移</div>
          <div class="kpi-value ok">${esc(String(schemaVer))} · ${esc(String(tableCount))} 表</div>
        </div>
        <div class="kpi-cell">
          <div class="kpi-label">API 平均响应延迟</div>
          <div class="kpi-value accent">${fmtNum(avgMs, 1)} ms</div>
        </div>
        <div class="kpi-cell">
          <div class="kpi-label">累计请求 / 错误率</div>
          <div class="kpi-value">${esc(String(totalReqs))} <span class="muted small">(${metrics.error_count ?? 0} err)</span></div>
        </div>
        <div class="kpi-cell">
          <div class="kpi-label">EventBus 领域事件 / Cron</div>
          <div class="kpi-value">${esc(String(eventCount))} <span class="muted small">events</span></div>
        </div>
      </div>

      <div class="grid-2">
        <div class="inner-tint stack-sm">
          <div class="row-between">
            <strong style="font-size:12.5px;">核心子系统与路由状态</strong>
            <span class="badge badge-mono">${health.llm_configured ? 'LLM 在线路由' : '离线+混合高可用模式'}</span>
          </div>
          ${displayLayers
            .slice(0, 6)
            .map(
              (l) => `
            <div class="row-between small" style="padding:4px 0;border-bottom:1px dashed var(--line-subtle);">
              <span><strong>${esc(l.name || l.module)}</strong></span>
              <span class="muted">${esc(l.detail || l.description || l.status || 'ok')}</span>
            </div>
          `
            )
            .join('')}
          ${
            topRoutes.length
              ? `<div class="muted small mono">热点路由: ${topRoutes
                  .slice(0, 3)
                  .map((r) => `${r.path || r.route} (${fmtNum(r.avg_ms ?? r.latency_ms ?? 0, 1)}ms)`)
                  .join(' · ')}</div>`
              : ''
          }
        </div>

        <div class="inner-tint stack-sm">
          <div class="row-between">
            <strong style="font-size:12.5px;">EventBus 最近领域事件流 (domain_events)</strong>
            <span class="badge badge-mono">${events.length} 条最近记录</span>
          </div>
          ${
            events.length
              ? `
            <div class="event-stream">
              ${events
                .slice(0, 12)
                .map(
                  (ev) => `
                <div class="event-row">
                  <span class="mono muted small">${esc(fmtDate(ev.created_at))}</span>
                  <span class="badge badge-mono">${esc(ev.source_module || 'core')}</span>
                  <span class="truncate" title="${esc(ev.event_type)}"><strong>${esc(ev.event_type)}</strong> ${
                    ev.entity_id ? `<span class="muted mono">#${esc(ev.entity_id)}</span>` : ''
                  }</span>
                </div>
              `
                )
                .join('')}
            </div>
          `
              : `<div class="muted small" style="padding:18px 4px;">暂无新领域事件，执行任一创作、日历排期或全自动流水线后将在此实时记录。</div>`
          }
        </div>
      </div>
    `;
  } catch (err) {
    if (badge) {
      badge.textContent = '连接异常';
      badge.className = 'badge badge-danger';
    }
    box.innerHTML = renderEmpty('读取架构监控指标失败', err.message);
  }
}

/* ---------------- Settings & Persona ---------------- */
async function loadSettings() {
  try {
    const res = await api.system.getSettings();
    const s = res.settings || res || {};
    const map = {
      '#set-llm-base': s.llm_base_url,
      '#set-llm-model': s.llm_model,
      '#set-wx-appid': s.wechat_appid,
    };
    Object.entries(map).forEach(([sel, val]) => {
      if (val !== undefined && val !== null) root.querySelector(sel).value = String(val);
    });
    ['#set-llm-key', '#set-tts-key', '#set-img-key', '#set-pexels-key', '#set-pixabay-key', '#set-wx-secret'].forEach((sel) => {
      const el = root.querySelector(sel);
      const k = el.name;
      if (s[k] && String(s[k]).includes('*')) {
        el.placeholder = `已配置 (${s[k]})，留空保持不变`;
      }
    });
  } catch (err) {
    toast(`读取设置失败: ${err.message}`, 'error');
  }
}

async function handleSaveKeys(e) {
  e.preventDefault();
  const payload = {};
  e.target.querySelectorAll('input').forEach((inp) => {
    const v = inp.value.trim();
    if (inp.type === 'password') {
      if (v) payload[inp.name] = v;
    } else {
      payload[inp.name] = v;
    }
  });
  try {
    await api.system.saveSettings(payload);
    toast('模型路由与密钥已保存', 'ok');
    e.target.querySelectorAll('input[type="password"]').forEach((i) => {
      i.value = '';
    });
    await Promise.all([loadSettings(), loadArchitectureMonitor()]);
  } catch (err) {
    toast(`保存设置失败: ${err.message}`, 'error');
  }
}

async function loadPersona() {
  try {
    const res = await api.system.getPersona();
    const p = res.persona || res || {};
    root.querySelector('#per-name').value = p.name || '';
    root.querySelector('#per-tone').value = p.tone || '';
    root.querySelector('#per-audience').value = p.audience || '';
    root.querySelector('#per-signature').value = p.signature_view || p.signature || '';
    const notes = p.experience_notes || p.experiences || [];
    root.querySelector('#per-notes').value = Array.isArray(notes) ? notes.join('\n') : String(notes || '');
  } catch {
    // ignore if empty
  }
}

async function handleSavePersona(e) {
  e.preventDefault();
  const notes = root
    .querySelector('#per-notes')
    .value.split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  try {
    await api.system.savePersona({
      name: root.querySelector('#per-name').value.trim(),
      tone: root.querySelector('#per-tone').value.trim(),
      audience: root.querySelector('#per-audience').value.trim(),
      signature_view: root.querySelector('#per-signature').value.trim(),
      experience_notes: notes,
    });
    toast('博主真实人设与经历库已更新', 'ok');
  } catch (err) {
    toast(`保存人设失败: ${err.message}`, 'error');
  }
}

/* ---------------- 28-Row v3 Open-Source Architecture Matrix ---------------- */
async function loadOssMatrix() {
  const box = root.querySelector('#oss-matrix-box');
  try {
    const res = await api.system.ossMatrix();
    ossRows = asList(res, ['matrix', 'projects', 'items', 'data']);
    root.querySelector('#oss-count-badge').textContent = `${ossRows.length} 个项目`;
    renderOssTrackChips();
    renderOssTable();
  } catch (err) {
    box.innerHTML = renderEmpty('加载开源矩阵失败', err.message);
  }
}

function renderOssTrackChips() {
  const bar = root.querySelector('#oss-track-chips');
  if (!bar || !ossRows.length) return;
  const tracks = [...new Set(ossRows.map((r) => r.track || r.layer || r.category || r.module).filter(Boolean))];
  bar.innerHTML = [
    `<button type="button" class="chip ${activeOssTrack === '' ? 'active' : ''}" data-oss-track="">全部环节 (${ossRows.length})</button>`,
    ...tracks.map(
      (t) => `<button type="button" class="chip ${activeOssTrack === t ? 'active' : ''}" data-oss-track="${esc(t)}">${esc(t)}</button>`
    ),
  ].join('');
  bar.querySelectorAll('[data-oss-track]').forEach((c) => {
    c.addEventListener('click', () => {
      activeOssTrack = c.dataset.ossTrack;
      renderOssTrackChips();
      renderOssTable();
    });
  });
}

function renderOssTable() {
  const box = root.querySelector('#oss-matrix-box');
  if (!ossRows.length) {
    box.innerHTML = renderEmpty('暂无开源矩阵数据');
    return;
  }
  const visible = activeOssTrack
    ? ossRows.filter((r) => (r.track || r.layer || r.category || r.module) === activeOssTrack)
    : ossRows;

  box.innerHTML = `
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>#</th>
            <th>项目名称</th>
            <th>分类 / 环节</th>
            <th>协议</th>
            <th>借鉴 / 集成方式</th>
          </tr>
        </thead>
        <tbody>
          ${visible
            .map(
              (r, i) => `
            <tr>
              <td class="col-idx mono muted">${i + 1}</td>
              <td>
                ${
                  r.url || r.repo
                    ? `<a href="${safeUrl(r.url || `https://github.com/${r.repo}`)}" target="_blank" rel="noopener noreferrer"><strong>${esc(
                        r.project || r.name || r.repo
                      )}</strong></a>`
                    : `<strong>${esc(r.project || r.name)}</strong>`
                }
              </td>
              <td><span class="badge">${esc(r.track || r.layer || r.category || r.module || '—')}</span></td>
              <td class="mono small" style="white-space:nowrap;">${esc(r.license || 'MIT')}</td>
              <td class="small muted">${esc(r.adoption || r.role || r.note || r.description || '')}</td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}
