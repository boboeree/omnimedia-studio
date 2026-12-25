/**
 * View 00 (Default Home): ⚡ 一键全自动创作台 (Zero-Friction 3-Step Autopilot Wizard)
 *
 * 1) 4 One-Click Scenario Preset Cards
 * 2) Simple Topic/Idea/URL Input Bar + Live AIHOT/Trend Quick-Pick Chips + Angle + Video/Podcast Mode + Big CTA (#btn-run-autopilot)
 * 3) Visual 5-Stage Pipeline Progress Tracker (SSE /api/system/tasks/{id}/stream + polling fallback) + Recent Runs Selector
 * 4) All-in-One Deliverable Showcase: WeChat 375px preview + copy, Data Charts & 3:4 Xiaohongshu cards,
 *    HTML5 <video>/<audio> monitor, JianYing Pro (.zip) & 5-Platform Bundle (.zip) downloads, and one-click studio jumps.
 */

import { api } from '../api.js';
import { getState, setState, setActiveTopic, asList } from '../store.js';
import {
  esc,
  safeUrl,
  toast,
  fmtDate,
  copyRichHtml,
  renderEmpty,
  normalizeArray,
  normalizeObj,
  watchTask,
  renderWorkflowFooter,
  bindWorkflowFooter,
  getRuntime,
} from '../ui.js';

const DEFAULT_PRESETS = [
  {
    key: 'hot_trend_full_pack',
    title: '🔥 追今日热榜一键出全套',
    badge: '热榜起号',
    desc: '自动锚定今日高热话题，产出一手算账深度文、数据对比图、小红书 3:4 组图、竖屏口播成片与剪映草稿。',
    mode: 'trend',
    angle: 'contrarian',
    video_mode: 'single',
  },
  {
    key: 'daily_aihot_brief_pack',
    title: '🤖 今日 AIHOT 早报成文成片',
    badge: '日更早报',
    desc: '聚合今日双评精选 AI 一手情报，自动编撰公众号早报深度解读、多维图表与 60 秒科技快讯视频。',
    mode: 'aihot',
    angle: 'deep_tech',
    video_mode: 'single',
  },
  {
    key: 'url_viral_clone_pack',
    title: '🧬 粘贴爆款链接拆骨换肉',
    badge: '对标重写',
    desc: '粘贴任意公众号/博客/B站链接，逆向提取爆款结构骨架，注入你的真实人设与经历库产出全套原创资产。',
    mode: 'url',
    angle: 'contrarian',
    video_mode: 'single',
  },
  {
    key: 'dual_host_podcast_pack',
    title: '🎙️ 一句话生成双人对话播客',
    badge: '阿泽×知夏',
    desc: '将任意选题转化为「阿泽 × 知夏」双主播犀利追问对谈，合成动态声波视频播客 MP4、独立音频 MP3 与配套图文。',
    mode: 'topic',
    angle: 'industry_debate',
    video_mode: 'podcast',
  },
];

const PIPELINE_STAGES = [
  { idx: '01', key: 'storm', title: '1. STORM 多视角深研', sub: '三专家交叉提问 · 事实建档', threshold: 15 },
  { idx: '02', key: 'editorial', title: '2. 公众号深度文 & 数据图表', sub: '4角色成稿 · 内联排版 · 对比图', threshold: 35 },
  { idx: '03', key: 'cards', title: '3. 小红书 3:4 多图卡', sub: '像素级自动换行 · 高清 PNG 组图', threshold: 52 },
  { idx: '04', key: 'video', title: '4. AI 视频 / 双人播客合成', sub: '多轨口播或阿泽×知夏对谈成片', threshold: 78 },
  { idx: '05', key: 'bundle', title: '5. 剪映草稿 & 五端合规包', sub: '剪映专业版 .zip + 五端发布 .zip', threshold: 95 },
];

let root = null;
let appCtx = null;
let presets = [...DEFAULT_PRESETS];
let activePresetKey = 'hot_trend_full_pack';
let videoMode = 'single';
let quickSeeds = []; // [{ kind: 'aihot'|'trend', id, title, url, label }]
let selectedSeed = null;
let runsList = [];
let activeRun = null;
let stopWatcher = null;
let activeShowcaseTab = 'split';

function toMediaUrl(pathOrUrl) {
  const s = String(pathOrUrl || '').trim();
  if (!s) return '';
  if (s.startsWith('/media/') || s.startsWith('http://') || s.startsWith('https://')) return s;
  const idx = s.indexOf('/storage/');
  if (idx !== -1) return `/media/${s.slice(idx + '/storage/'.length)}`;
  const relIdx = s.indexOf('storage/');
  if (relIdx === 0) return `/media/${s.slice('storage/'.length)}`;
  return s.startsWith('/') ? s : `/${s}`;
}

function sanitizePreviewHtml(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
}

export async function mount(container, ctx, payload = null) {
  root = container;
  appCtx = ctx;

  root.innerHTML = `
    <div class="view-header">
      <div class="view-header-copy">
        <div class="view-kicker">QUICK START · ZERO-FRICTION AUTOPILOT</div>
        <h1>一键全自动创作台</h1>
        <p class="view-lead">单人创作者零门槛主工作台：选一个场景或输入一句话/链接，自动跑通「多视角深研 → 公众号深度文与数据图表 → 小红书 3:4 组图 → 视频/双人播客成片 → 剪映草稿与五端合规包」。</p>
      </div>
      <div class="row-wrap">
        <span class="badge">历史生产批次</span>
        <select id="ap-runs-select" class="select select-sm" style="width:240px;">
          <option value="">加载最近记录...</option>
        </select>
        <button id="ap-btn-refresh-runs" class="btn btn-sm btn-ghost" type="button" title="刷新批次记录">↻</button>
      </div>
    </div>

    <!-- Step 1: 4 One-Click Scenario Preset Cards -->
    <div id="ap-presets-grid" class="preset-grid" role="radiogroup" aria-label="一键创作场景预设"></div>

    <!-- Step 2: Frictionless Input & Launch Composer -->
    <div class="panel stack-sm mb-md">
      <form id="ap-launch-form" class="stack-sm">
        <div class="autopilot-input-row">
          <input
            id="ap-query-input"
            class="autopilot-main-input"
            type="text"
            placeholder="输入想写的选题、核心观点，或直接粘贴公众号 / 网页 / B站视频链接..."
            value="${esc(getState().activeTopic || '')}"
          />
          <button id="btn-run-autopilot" class="btn btn-primary btn-lg" type="submit">⚡ 开始全自动生产</button>
        </div>

        <div class="row-between">
          <div class="row-wrap" style="gap:10px;">
            <div class="row" style="gap:6px;">
              <span class="muted small">切入视角</span>
              <select id="ap-angle" class="select select-sm" style="width:158px;">
                <option value="contrarian">反常识算账切角</option>
                <option value="deep_tech">硬核架构深拆</option>
                <option value="practical_sop">普通人实操 SOP</option>
                <option value="industry_debate">产业博弈多维复盘</option>
              </select>
            </div>

            <div class="seg-control" id="ap-video-mode-seg" role="group" aria-label="成片模式">
              <button type="button" class="seg-btn active" data-vmode="single">🎬 单人口播多轨成片</button>
              <button type="button" class="seg-btn" data-vmode="podcast">🎙️ 双人播客对谈成片 [阿泽×知夏]</button>
            </div>
          </div>

          <div class="row-wrap" style="gap:12px;">
            <label class="check-row">
              <input id="ap-export-jianying" type="checkbox" checked />
              <span>生成剪映专业版草稿 (.zip)</span>
            </label>
            <label class="check-row">
              <input id="ap-create-calendar" type="checkbox" checked />
              <span>自动排入内容日历</span>
            </label>
          </div>
        </div>
      </form>

      <div class="inner-section row-wrap" style="padding-bottom:0;gap:6px;">
        <span class="muted small">实时热点与精选灵感一键填入：</span>
        <div id="ap-quick-chips" class="chip-bar"><span class="muted small">正在读取今日高分情报与热榜...</span></div>
      </div>
    </div>

    <!-- Step 3: Visual 5-Stage Pipeline Progress Tracker -->
    <div class="panel stack-sm mb-md">
      <div class="row-between">
        <div class="row-wrap" style="gap:8px;">
          <h2 class="panel-title">五阶段全自动制片流水线</h2>
          <span id="ap-pipeline-badge" class="badge badge-mono">待命 · Ready</span>
        </div>
        <span id="ap-pipeline-step-text" class="muted small mono">选择预设或输入选题，点击「开始全自动生产」</span>
      </div>
      <div class="progress-track">
        <div id="ap-pipeline-bar" class="progress-fill" style="width:0%;"></div>
      </div>
      <div id="ap-pipeline-stages" class="pipeline-stages mt-sm"></div>
    </div>

    <!-- Step 4: All-in-One Deliverable Showcase -->
    <div id="ap-showcase-wrap" class="stack-md"></div>

    <div id="ap-workflow-footer"></div>
  `;

  renderPresets();
  renderPipelineTracker(0, 'idle', []);
  renderFooter();
  bindEvents();

  await Promise.all([loadPresets(), loadQuickChips(), loadRuns()]);
  if (payload) applyPayload(payload);
}

export async function onActivate(ctx, payload = null) {
  await Promise.all([loadQuickChips(), loadRuns()]);
  if (payload) applyPayload(payload);
}

function applyPayload(payload) {
  if (!payload) return;
  if (payload.topic) {
    const inp = root.querySelector('#ap-query-input');
    if (inp) inp.value = payload.topic;
  }
  if (payload.preset) {
    selectPreset(payload.preset, false);
  }
  if (payload.video_mode) {
    setVideoMode(payload.video_mode);
  }
  if (payload.run_id) {
    selectRunById(payload.run_id);
  }
}

function renderFooter() {
  const wfActions = [
    { label: '📅 打开内容日历排期看板', view: 'calendar' },
    { label: '01 浏览 AIHOT 双评精选情报', view: 'aihot' },
    { label: '07 前往五端合规与发布中心', view: 'publisher', primary: true },
  ];
  const host = root.querySelector('#ap-workflow-footer');
  host.innerHTML = renderWorkflowFooter({
    step: 'CREATOR FLOW',
    copy: '全自动产出后，你可直接下载剪映草稿与五端发布包，或一键跳入任一精修工坊做个性化微调。',
    actions: wfActions,
  });
  bindWorkflowFooter(host, appCtx, wfActions);
}

async function loadPresets() {
  try {
    const res = await api.autopilot.presets();
    const list = asList(res, ['presets', 'items', 'data']);
    if (list.length >= 4) {
      presets = DEFAULT_PRESETS.map((def, idx) => {
        const match = list.find((p) => (p.key || p.id) === def.key) || list[idx] || {};
        return {
          ...def,
          key: match.key || match.id || def.key,
          angle: match.angle || def.angle,
          video_mode: match.video_mode || def.video_mode,
          mode: match.mode || def.mode,
        };
      });
      renderPresets();
    }
  } catch {
    // keep default 4 presets
  }
}

function renderPresets() {
  const grid = root.querySelector('#ap-presets-grid');
  if (!grid) return;
  grid.innerHTML = presets
    .map(
      (p) => `
    <button
      type="button"
      class="preset-card ${p.key === activePresetKey ? 'active' : ''}"
      data-preset-key="${esc(p.key)}"
      role="radio"
      aria-checked="${p.key === activePresetKey ? 'true' : 'false'}"
    >
      <div class="preset-card-head">
        <span class="preset-card-title">${esc(p.title)}</span>
        <span class="badge ${p.key === activePresetKey ? 'badge-accent' : ''}">${esc(p.badge)}</span>
      </div>
      <div class="preset-card-desc">${esc(p.desc)}</div>
    </button>
  `
    )
    .join('');

  grid.querySelectorAll('[data-preset-key]').forEach((card) => {
    card.addEventListener('click', () => selectPreset(card.dataset.presetKey, true));
  });
}

function selectPreset(key, autoFillSample = true) {
  const found = presets.find((p) => p.key === key) || presets[0];
  if (!found) return;
  activePresetKey = found.key;
  renderPresets();

  const angleEl = root.querySelector('#ap-angle');
  if (angleEl && found.angle) angleEl.value = found.angle;
  setVideoMode(found.video_mode || 'single');

  const inp = root.querySelector('#ap-query-input');
  if (!inp) return;
  if (found.key === 'url_viral_clone_pack') {
    inp.placeholder = '粘贴对标公众号文章 URL、科技博客链接或 B站视频链接（留空将使用热门精选素材）...';
  } else if (found.key === 'dual_host_podcast_pack') {
    inp.placeholder = '输入想让「阿泽 × 知夏」深度对谈的话题或争议观点...';
  } else {
    inp.placeholder = '输入想写的选题、核心观点，或直接粘贴公众号 / 网页 / B站视频链接...';
  }

  if (autoFillSample && !inp.value.trim() && quickSeeds.length) {
    const preferred =
      found.mode === 'aihot'
        ? quickSeeds.find((s) => s.kind === 'aihot') || quickSeeds[0]
        : found.mode === 'url'
        ? quickSeeds.find((s) => s.url) || quickSeeds[0]
        : quickSeeds.find((s) => s.kind === 'trend') || quickSeeds[0];
    if (preferred) {
      selectedSeed = preferred;
      inp.value = found.mode === 'url' && preferred.url ? preferred.url : preferred.title;
      setActiveTopic(preferred.title, { source: preferred.kind, id: preferred.id, url: preferred.url });
    }
  }
}

function setVideoMode(mode) {
  videoMode = mode === 'podcast' ? 'podcast' : 'single';
  root.querySelectorAll('#ap-video-mode-seg .seg-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.vmode === videoMode);
  });
}

async function loadQuickChips() {
  const bar = root.querySelector('#ap-quick-chips');
  if (!bar) return;
  try {
    const [aiRes, trRes] = await Promise.all([
      api.aihot.items({ selected_only: 'true', limit: 4 }).catch(() => []),
      api.crawlers.trends({ limit: 4 }).catch(() => []),
    ]);
    const aiItems = asList(aiRes, ['items', 'data']).slice(0, 3);
    const trItems = asList(trRes, ['trends', 'items', 'data']).slice(0, 3);

    quickSeeds = [
      ...aiItems.map((a) => ({
        kind: 'aihot',
        id: a.id,
        title: a.zh_title || a.original_title || 'AI 前沿精选',
        url: a.url || '',
        tag: 'AI精选',
      })),
      ...trItems.map((t) => ({
        kind: 'trend',
        id: t.id,
        title: t.title || '全网热榜话题',
        url: t.url || '',
        tag: t.platform_label || t.platform || '热榜',
      })),
    ];

    if (!quickSeeds.length) {
      bar.innerHTML = `<span class="muted small">可直接输入任意主题词启动</span>`;
      return;
    }

    bar.innerHTML = quickSeeds
      .map(
        (s, idx) => `
      <button type="button" class="chip" data-seed-idx="${idx}" title="${esc(s.title)}">
        <span class="badge badge-mono" style="padding:0 4px;font-size:10px;">${esc(s.tag)}</span>
        <span class="truncate" style="max-width:195px;">${esc(s.title)}</span>
      </button>
    `
      )
      .join('');

    bar.querySelectorAll('[data-seed-idx]').forEach((chip) => {
      chip.addEventListener('click', () => {
        const seed = quickSeeds[Number(chip.dataset.seedIdx)];
        if (!seed) return;
        selectedSeed = seed;
        const presetObj = presets.find((p) => p.key === activePresetKey);
        const inp = root.querySelector('#ap-query-input');
        inp.value = presetObj?.mode === 'url' && seed.url ? seed.url : seed.title;
        setActiveTopic(seed.title, { source: seed.kind, id: seed.id, url: seed.url });
        toast(`已填入选题: ${seed.title.slice(0, 20)}`, 'info', 2000);
      });
    });
  } catch {
    bar.innerHTML = `<span class="muted small">输入任意主题或链接即可启动</span>`;
  }
}

function bindEvents() {
  root.querySelectorAll('#ap-video-mode-seg .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => setVideoMode(btn.dataset.vmode));
  });

  root.querySelector('#ap-launch-form').addEventListener('submit', handleStartAutopilot);
  root.querySelector('#ap-runs-select').addEventListener('change', (e) => {
    const val = e.target.value;
    if (val === 'demo_latest') {
      loadFallbackShowcaseFromExistingAssets();
    } else if (val) {
      selectRunById(Number(val));
    }
  });
  root.querySelector('#ap-btn-refresh-runs').addEventListener('click', () => loadRuns());
}

function renderPipelineTracker(progress = 0, status = 'idle', stagesLog = [], stepLabel = '') {
  const bar = root.querySelector('#ap-pipeline-bar');
  const badge = root.querySelector('#ap-pipeline-badge');
  const stepText = root.querySelector('#ap-pipeline-step-text');
  const box = root.querySelector('#ap-pipeline-stages');
  if (!box) return;

  const pct = Math.max(0, Math.min(100, Number(progress || 0)));
  const st = String(status || 'idle').toLowerCase();
  const isDone = st === 'completed' || st === 'done' || st === 'success' || pct >= 100;
  const isErr = st === 'failed' || st === 'error';
  const isRunning = st === 'running' || st === 'pending' || (pct > 0 && !isDone && !isErr);

  if (bar) {
    bar.style.width = `${isDone ? 100 : pct}%`;
    bar.classList.toggle('ok', isDone);
  }
  if (badge) {
    badge.textContent = isDone
      ? '100% · 全链路交付完成'
      : isErr
      ? '异常中断'
      : isRunning
      ? `${Math.round(pct)}% · 生产进行中`
      : '待命 · Ready';
    badge.className = `badge badge-mono ${isDone ? 'badge-ok' : isErr ? 'badge-danger' : isRunning ? 'badge-accent' : ''}`;
  }
  if (stepText && stepLabel) {
    stepText.textContent = stepLabel;
  }

  const logArr = normalizeArray(stagesLog);

  box.innerHTML = PIPELINE_STAGES.map((stg, idx) => {
    const prevThreshold = idx === 0 ? 0 : PIPELINE_STAGES[idx - 1].threshold;
    const logMatch = logArr[idx] || logArr.find((l) => String(l.stage || l.key || '').includes(stg.key));
    let cls = '';
    let stateText = '待执行';

    if (isDone || pct >= stg.threshold || logMatch?.status === 'done' || logMatch?.status === 'completed') {
      cls = 'is-done';
      stateText = logMatch?.duration_ms ? `✓ ${logMatch.duration_ms}ms` : '✓ 已完成';
    } else if (isErr && pct >= prevThreshold && pct < stg.threshold) {
      cls = 'is-error';
      stateText = '× 失败';
    } else if (isRunning && pct >= prevThreshold && pct < stg.threshold) {
      cls = 'is-running';
      stateText = '● 执行中';
    }

    return `
      <div class="stage-step ${cls}">
        <div class="stage-step-top">
          <span>STAGE ${stg.idx}</span>
          <span>${esc(stateText)}</span>
        </div>
        <div class="stage-step-title">${esc(stg.title)}</div>
        <div class="stage-step-sub">${esc(logMatch?.summary || logMatch?.message || stg.sub)}</div>
      </div>
    `;
  }).join('');
}

async function handleStartAutopilot(e) {
  e.preventDefault();
  const btn = root.querySelector('#btn-run-autopilot');
  const inp = root.querySelector('#ap-query-input');
  let query = inp.value.trim();

  if (!query && quickSeeds.length) {
    const first = quickSeeds[0];
    selectedSeed = first;
    query = first.title;
    inp.value = query;
  }
  if (!query) {
    query = '开源大模型降价潮下，单人创作者如何搭建高信噪比 AI 内容流水线';
    inp.value = query;
  }

  setActiveTopic(query, { source: 'autopilot' });

  const presetMeta = presets.find((p) => p.key === activePresetKey) || DEFAULT_PRESETS[0];
  const isUrl = /^https?:\/\//i.test(query);
  const mode = isUrl ? 'url' : presetMeta.mode || 'topic';

  const body = {
    preset: activePresetKey,
    mode,
    query_or_url: query,
    topic: query,
    trend_id: selectedSeed?.kind === 'trend' ? selectedSeed.id : 0,
    aihot_item_id: selectedSeed?.kind === 'aihot' ? selectedSeed.id : 0,
    angle: root.querySelector('#ap-angle').value,
    video_mode: videoMode,
    export_jianying: root.querySelector('#ap-export-jianying').checked,
    create_calendar: root.querySelector('#ap-create-calendar').checked,
  };

  if (stopWatcher) {
    stopWatcher();
    stopWatcher = null;
  }

  btn.disabled = true;
  btn.textContent = '⚡ 正在全自动生产...';
  renderPipelineTracker(6, 'running', [], '正在启动 STORM 多视角深研与全链路 DAG...');

  try {
    const res = await api.autopilot.start(body);
    const run = res.run || res;
    const runId = res.run_id || run?.id;
    const taskId = res.task_id || run?.task_id;

    if (taskId) {
      toast(`全自动流水线 #${runId || taskId} 已启动`, 'info');
      stopWatcher = watchTask(api, taskId, {
        onProgress: async (task) => {
          let stages = [];
          if (runId) {
            const latestRun = await api.autopilot.getRun(runId).catch(() => null);
            const rObj = latestRun?.run || latestRun;
            if (rObj) {
              activeRun = rObj;
              stages = normalizeArray(rObj.stages_log || rObj.stages_log_json);
            }
          }
          renderPipelineTracker(task.progress ?? 20, task.status || 'running', stages, task.step || '正在生产...');
        },
        onDone: async () => {
          btn.disabled = false;
          btn.textContent = '⚡ 开始全自动生产';
          toast('全套图文、图表、3:4组图、成片、剪映草稿与五端包已生成！', 'ok');
          await appCtx.refreshOverview();
          await loadRuns(runId);
        },
        onError: (err) => {
          btn.disabled = false;
          btn.textContent = '⚡ 开始全自动生产';
          renderPipelineTracker(activeRun?.progress || 30, 'failed', activeRun?.stages_log, err.message);
          toast(`流水线异常: ${err.message}`, 'error');
        },
      });
    } else if (runId) {
      btn.disabled = false;
      btn.textContent = '⚡ 开始全自动生产';
      toast('全自动生产完成！', 'ok');
      await appCtx.refreshOverview();
      await loadRuns(runId);
    } else {
      btn.disabled = false;
      btn.textContent = '⚡ 开始全自动生产';
      activeRun = run;
      renderPipelineTracker(100, 'completed', run?.stages_log, '全链路生产已完成');
      await hydrateAndRenderShowcase(run);
    }
  } catch (err) {
    btn.disabled = false;
    btn.textContent = '⚡ 开始全自动生产';
    renderPipelineTracker(0, 'failed', [], `启动失败: ${err.message}`);
    toast(`启动全自动创作失败: ${err.message}`, 'error');
  }
}

async function loadRuns(preferRunId = null) {
  const sel = root.querySelector('#ap-runs-select');
  if (!sel) return;
  try {
    const res = await api.autopilot.runs(25);
    runsList = asList(res, ['runs', 'items', 'data']);
    if (runsList.length) {
      sel.innerHTML = runsList
        .map(
          (r) =>
            `<option value="${r.id}">#${r.id} ${esc((r.input_summary || r.query || '全自动任务').slice(0, 22))} (${esc(r.status || 'done')})</option>`
        )
        .join('');
      const targetId = preferRunId || activeRun?.id || runsList[0].id;
      sel.value = String(targetId);
      await selectRunById(targetId);
      return;
    }
  } catch {
    runsList = [];
  }

  // Graceful showcase fallback using existing studio deliverables when no autopilot run has been triggered yet
  sel.innerHTML = `<option value="demo_latest">现有工坊最新成稿与成片预览</option>`;
  await loadFallbackShowcaseFromExistingAssets();
}

async function selectRunById(runId) {
  try {
    const res = await api.autopilot.getRun(runId);
    const run = res.run || res;
    if (!run) return;
    activeRun = run;
    setState({ activeAutopilotRunId: run.id });
    const stages = normalizeArray(run.stages_log || run.stages_log_json);
    renderPipelineTracker(
      run.status === 'completed' || run.status === 'done' ? 100 : run.progress ?? 100,
      run.status || 'completed',
      stages,
      run.current_stage ? `当前阶段: ${run.current_stage}` : `批次 #${run.id} · ${fmtDate(run.updated_at || run.created_at)}`
    );
    await hydrateAndRenderShowcase(run);
  } catch (err) {
    toast(`读取批次 #${runId} 失败: ${err.message}`, 'error');
  }
}

async function loadFallbackShowcaseFromExistingAssets() {
  const wrap = root.querySelector('#ap-showcase-wrap');
  if (!wrap) return;
  try {
    const [artRes, vidRes, jobRes] = await Promise.all([
      api.editorial.articles(5).catch(() => []),
      api.video.projects(5).catch(() => []),
      api.publish.jobs(5).catch(() => []),
    ]);
    const arts = asList(artRes, ['articles', 'items', 'data']);
    const vids = asList(vidRes, ['projects', 'items', 'data']);
    const jobs = asList(jobRes, ['jobs', 'items', 'data']);

    const bestArt = arts[0] ? await api.editorial.getArticle(arts[0].id).then((r) => r.article || r).catch(() => arts[0]) : null;
    const bestVid = vids.find((v) => v.output_video_url || v.video_url) || vids[0] || null;
    const fullVid = bestVid ? await api.video.getProject(bestVid.id).then((r) => r.project || r).catch(() => bestVid) : null;
    const bestJob = jobs.find((j) => j.bundle_url) || jobs[0] || null;

    if (!bestArt && !fullVid) {
      wrap.innerHTML = renderEmpty(
        '一切就绪，等待你的第一个全自动生产指令',
        '点击上方 4 张场景卡片之一或输入选题，点击「⚡ 开始全自动生产」即可在此一站式预览公众号排版、数据图表、小红书 3:4 组图、成片与剪映草稿。'
      );
      return;
    }

    await hydrateAndRenderShowcase({
      id: 0,
      is_sample_preview: true,
      input_summary: bestArt?.title || fullVid?.title || '工作台最新成稿与成片样片',
      article_id: bestArt?.id || 0,
      article: bestArt,
      video_project_id: fullVid?.id || 0,
      video_project: fullVid,
      bundle_url: bestJob?.bundle_url || '',
      stages_log: [],
    });
  } catch {
    wrap.innerHTML = renderEmpty('输入选题并点击「开始全自动生产」即可一站式获得全套跨平台内容资产');
  }
}

async function hydrateAndRenderShowcase(run) {
  const wrap = root.querySelector('#ap-showcase-wrap');
  if (!wrap) return;

  let article = run.article || null;
  let videoProj = run.video_project || run.project || null;

  if (!article && run.article_id) {
    article = await api.editorial.getArticle(run.article_id).then((r) => r.article || r).catch(() => null);
  }
  if (!videoProj && run.video_project_id) {
    videoProj = await api.video.getProject(run.video_project_id).then((r) => r.project || r).catch(() => null);
  }

  let charts = normalizeArray(run.charts || run.charts_json);
  if (!charts.length && article?.id) {
    const chRes = await api.charts.list({ article_id: article.id }).catch(() => null);
    charts = asList(chRes, ['charts', 'items', 'data']);
  }

  const cards = normalizeArray(article?.social_cards || article?.social_cards_json || run.social_cards);
  const stagesLog = normalizeArray(run.stages_log || run.stages_log_json);

  const podcastOrVideoUrl = toMediaUrl(
    run.podcast_video_url ||
      (String(run.podcast_path || '').endsWith('.mp4') ? run.podcast_path : '') ||
      videoProj?.output_video_url ||
      videoProj?.video_url ||
      ''
  );
  const audioUrl = toMediaUrl(
    run.podcast_audio_url ||
      (String(run.podcast_path || '').endsWith('.mp3') ? run.podcast_path : '') ||
      videoProj?.voiceover_url ||
      videoProj?.audio_url ||
      ''
  );
  const coverUrl = toMediaUrl(videoProj?.cover_url || article?.cover_url || '');
  const jianyingUrl = toMediaUrl(run.jianying_zip_url || run.jianying_url || run.jianying_zip_path || '');
  const bundleUrl = toMediaUrl(run.bundle_zip_url || run.bundle_url || run.bundle_zip_path || '');

  const title = article?.title || videoProj?.title || run.input_summary || '全自动创作成果';
  const wechatHtml = article?.wechat_html || article?.html_content || '';
  const articleMd = article?.markdown_content || article?.content_md || '';

  wrap.innerHTML = `
    <div class="panel stack-md">
      <!-- Top Deliverable Action Bar -->
      <div class="deliverable-bar">
        <div style="min-width:0;flex:1 1 260px;">
          <div class="row-wrap" style="gap:6px;margin-bottom:3px;">
            <span class="badge ${run.is_sample_preview ? 'badge-info' : 'badge-ok'}">${run.is_sample_preview ? '当前工坊最新样片预览' : `全自动交付批次 #${run.id}`}</span>
            ${article?.id ? `<span class="badge badge-mono">图文 #${article.id}</span>` : ''}
            ${videoProj?.id ? `<span class="badge badge-mono">视频 #${videoProj.id}</span>` : ''}
            ${cards.length ? `<span class="badge badge-mono">3:4 卡片 ×${cards.length}</span>` : ''}
            ${charts.length ? `<span class="badge badge-mono">数据图 ×${charts.length}</span>` : ''}
          </div>
          <strong style="font-size:15px;font-family:var(--font-serif);">${esc(title)}</strong>
        </div>

        <div class="btn-group">
          ${
            jianyingUrl
              ? `
                <a id="ap-btn-dl-jianying" class="btn btn-sm btn-primary" href="${safeUrl(jianyingUrl)}" download>✂️ 下载剪映草稿 (.zip)</a>
                <button id="ap-btn-install-jianying" class="btn btn-sm btn-secondary" type="button">🖥️ 直装本地剪映目录</button>
              `
              : videoProj?.id
              ? `<button id="ap-btn-export-jianying" class="btn btn-sm btn-primary" type="button">✂️ 导出剪映草稿 (.zip)</button>`
              : ''
          }
          ${
            bundleUrl
              ? `<a id="ap-btn-dl-bundle" class="btn btn-sm btn-ok" href="${safeUrl(bundleUrl)}" download>📦 下载五端发布包 (.zip)</a>`
              : `<button id="ap-btn-pack-bundle" class="btn btn-sm btn-ok" type="button">📦 生成五端发布包 (.zip)</button>`
          }
          <button id="ap-btn-go-editorial" class="btn btn-sm btn-secondary" type="button">去图文工坊微调 →</button>
          <button id="ap-btn-go-video" class="btn btn-sm btn-secondary" type="button">去视频制片厂精修 →</button>
          <button id="ap-btn-go-calendar" class="btn btn-sm btn-secondary" type="button">排入内容日历 →</button>
        </div>
      </div>

      <!-- Showcase Tabs -->
      <div class="subtabs" id="ap-showcase-tabs" style="margin-bottom:0;">
        <button class="subtab ${activeShowcaseTab === 'split' ? 'active' : ''}" data-ap-tab="split" type="button">双栏总览（成片 + 公众号 375px + 图卡）</button>
        <button class="subtab ${activeShowcaseTab === 'visuals' ? 'active' : ''}" data-ap-tab="visuals" type="button">数据图表 & 小红书 3:4 组图 (${charts.length + cards.length})</button>
        <button class="subtab ${activeShowcaseTab === 'log' ? 'active' : ''}" data-ap-tab="log" type="button">STORM 多视角深研与耗时日志</button>
      </div>

      <!-- Tab 1: Split Instant Preview -->
      <div id="ap-tab-split" class="${activeShowcaseTab === 'split' ? '' : 'hidden'}">
        <div class="split-phone">
          <!-- Left: Video/Podcast Monitor + Charts & 3:4 Card Strip -->
          <div class="stack-md">
            <div class="cinema-frame">
              <div class="cinema-meta">
                <span>🎬 AI 视频 / 双人播客成片监视器</span>
                <span>${esc(videoProj?.aspect_ratio || '9:16')} · H.264 / AAC</span>
              </div>
              ${
                podcastOrVideoUrl
                  ? `<video controls preload="metadata" ${coverUrl ? `poster="${safeUrl(coverUrl)}"` : ''} src="${safeUrl(podcastOrVideoUrl)}"></video>`
                  : `<div class="cinema-empty">当前批次视频尚未渲染完成，可点击「去视频制片厂精修 →」合成</div>`
              }
              ${audioUrl ? `<audio controls preload="metadata" src="${safeUrl(audioUrl)}"></audio>` : ''}
            </div>

            <div class="inner-section stack-sm">
              <div class="row-between">
                <strong style="font-size:13.5px;">配套数据图表 & 小红书 3:4 图卡速览</strong>
                <span class="muted small">${charts.length} 张数据图 · ${cards.length} 张 3:4 切片</span>
              </div>
              ${
                charts.length || cards.length
                  ? `
                <div class="cards-gallery">
                  ${charts
                    .slice(0, 3)
                    .map((ch, idx) => {
                      const u = toMediaUrl(typeof ch === 'string' ? ch : ch.url || ch.image_url || ch.media_url || ch.path);
                      return `
                        <div class="social-card-tile">
                          <img src="${safeUrl(u)}" alt="数据图表 #${idx + 1}" style="aspect-ratio:4/3;object-fit:contain;background:#fff;" loading="lazy" />
                          <div class="row-between">
                            <span class="badge badge-accent">${esc(ch.kind || ch.chart_type || '数据图')}</span>
                            <a class="btn btn-xs btn-secondary" href="${safeUrl(u)}" download>下载</a>
                          </div>
                        </div>
                      `;
                    })
                    .join('')}
                  ${cards
                    .slice(0, 6)
                    .map((c, idx) => {
                      const u = toMediaUrl(typeof c === 'string' ? c : c.url || c.image_url || c.media_url);
                      return `
                        <div class="social-card-tile">
                          <img src="${safeUrl(u)}" alt="小红书 3:4 图卡 P${idx + 1}" loading="lazy" />
                          <div class="row-between">
                            <span class="badge badge-mono">P${idx + 1}</span>
                            <a class="btn btn-xs btn-secondary" href="${safeUrl(u)}" download="xhs_card_${idx + 1}.png">PNG</a>
                          </div>
                        </div>
                      `;
                    })
                    .join('')}
                </div>
              `
                  : renderEmpty('暂无图表或 3:4 切片', '启动一次全自动生产即可自动生成全套视觉图卡')
              }
            </div>
          </div>

          <!-- Right: 375px WeChat Phone Preview + Copy -->
          <aside class="stack-sm">
            <div class="row-between">
              <strong style="font-size:12.5px;">微信公众号 375px 即时排版</strong>
              <button id="ap-btn-copy-wechat" class="btn btn-xs btn-primary" type="button" ${wechatHtml ? '' : 'disabled'}>一键复制微信富文本</button>
            </div>
            <div class="phone-shell">
              <div class="phone-notch">375 × 812</div>
              <div id="ap-phone-screen" class="phone-screen">
                ${
                  wechatHtml
                    ? sanitizePreviewHtml(wechatHtml)
                    : `<div style="color:#697280;font-size:13px;text-align:center;padding:70px 14px;">成稿后此处实时呈现 100% 内联 CSS 微信公众号排版，可直接粘贴到公众号后台。</div>`
                }
              </div>
            </div>
          </aside>
        </div>
      </div>

      <!-- Tab 2: Full Visual Charts & 3:4 Cards Gallery -->
      <div id="ap-tab-visuals" class="${activeShowcaseTab === 'visuals' ? '' : 'hidden'} stack-md">
        ${
          charts.length
            ? `
          <div>
            <h3 class="panel-title mb-sm">高分辨率数据图表 / SOP 流程图 / 金句海报</h3>
            <div class="charts-gallery">
              ${charts
                .map((ch, i) => {
                  const u = toMediaUrl(typeof ch === 'string' ? ch : ch.url || ch.image_url || ch.media_url || ch.path);
                  return `
                    <div class="chart-tile">
                      <img src="${safeUrl(u)}" alt="${esc(ch.title || `图表 ${i + 1}`)}" loading="lazy" />
                      <div class="row-between">
                        <span class="truncate small"><strong>${esc(ch.title || ch.kind || `图表 #${i + 1}`)}</strong></span>
                        <a class="btn btn-xs btn-secondary" href="${safeUrl(u)}" download>下载 PNG</a>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          </div>
        `
            : ''
        }
        <div>
          <h3 class="panel-title mb-sm">小红书 / 小绿书 3:4 组图（1080×1440）</h3>
          ${
            cards.length
              ? `
            <div class="cards-gallery">
              ${cards
                .map((c, idx) => {
                  const u = toMediaUrl(typeof c === 'string' ? c : c.url || c.image_url || c.media_url);
                  return `
                    <div class="social-card-tile">
                      <img src="${safeUrl(u)}" alt="3:4 卡片 P${idx + 1}" loading="lazy" />
                      <div class="row-between">
                        <span class="badge badge-mono">P${idx + 1}</span>
                        <a class="btn btn-xs btn-secondary" href="${safeUrl(u)}" download="card_${idx + 1}.png">下载 PNG</a>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          `
              : renderEmpty('尚未生成 3:4 图卡')
          }
        </div>
      </div>

      <!-- Tab 3: STORM Multi-Perspective Research & Stage Timing Log -->
      <div id="ap-tab-log" class="${activeShowcaseTab === 'log' ? '' : 'hidden'} stack-sm">
        ${
          stagesLog.length
            ? stagesLog
                .map(
                  (st, i) => `
              <div class="agent-log-item ${i % 2 === 0 ? 'role-researcher' : 'role-polisher'}">
                <div class="row-between">
                  <strong>${esc(st.label || st.stage || `阶段 ${i + 1}`)}</strong>
                  <span class="badge badge-mono">${st.duration_ms ? `${st.duration_ms} ms` : esc(st.status || 'done')}</span>
                </div>
                <div class="muted small mt-sm">${esc(st.summary || st.detail || st.message || '')}</div>
              </div>
            `
                )
                .join('')
            : renderEmpty('当前为工坊样片预览', '执行一次「开始全自动生产」即可查看完整 STORM 三视角深研与各阶段毫秒级耗时日志。')
        }
      </div>
    </div>
  `;

  // Bind Showcase Tabs & Action Buttons
  wrap.querySelectorAll('#ap-showcase-tabs .subtab').forEach((tab) => {
    tab.addEventListener('click', () => {
      activeShowcaseTab = tab.dataset.apTab;
      hydrateAndRenderShowcase(run);
    });
  });

  wrap.querySelector('#ap-btn-copy-wechat')?.addEventListener('click', async () => {
    const mode = await copyRichHtml(wechatHtml, articleMd);
    toast(mode === 'plain' ? '已复制纯文本' : '已复制微信公众号富文本 HTML（可直接粘贴后台）', 'ok');
  });

  wrap.querySelector('#ap-btn-install-jianying')?.addEventListener('click', async () => {
    try {
      const rt = getRuntime();
      const out = await rt.installJianyingDraft({
        zipUrl: jianyingUrl,
        zipPath: run.jianying_zip_path || '',
        projectTitle: title,
      });
      if (out?.installed_dir) {
        toast(`已直装至本地剪映目录: ${out.installed_dir}`, 'ok');
      } else {
        toast('Web 模式下已触发 .zip 下载（在 Electron 桌面端可一键直装至本地剪映草稿目录）', 'info');
      }
    } catch (err) {
      toast(`直装剪映草稿失败: ${err.message}`, 'error');
    }
  });

  wrap.querySelector('#ap-btn-export-jianying')?.addEventListener('click', async (e) => {
    if (!videoProj?.id) return;
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = '打包剪映草稿中...';
    try {
      const out = await api.jianying.exportProject(videoProj.id);
      const zUrl = toMediaUrl(out.zip_url || out.url || out.jianying_zip_path);
      if (zUrl) {
        run.jianying_zip_url = zUrl;
        toast('剪映专业版多轨草稿 (.zip) 已生成！', 'ok');
        await hydrateAndRenderShowcase(run);
      }
    } catch (err) {
      toast(`导出剪映草稿失败: ${err.message}`, 'error');
      btn.disabled = false;
      btn.textContent = '✂️ 导出剪映草稿 (.zip)';
    }
  });

  wrap.querySelector('#ap-btn-pack-bundle')?.addEventListener('click', () => {
    appCtx.goToView('publisher', { article_id: article?.id, video_id: videoProj?.id });
  });

  wrap.querySelector('#ap-btn-go-editorial')?.addEventListener('click', () => {
    appCtx.goToView('editorial', article?.id ? { article_id: article.id } : { topic: title });
  });

  wrap.querySelector('#ap-btn-go-video')?.addEventListener('click', () => {
    appCtx.goToView('video', videoProj?.id ? { project_id: videoProj.id } : { topic: title });
  });

  wrap.querySelector('#ap-btn-go-calendar')?.addEventListener('click', async () => {
    try {
      await api.calendar.createItem({
        title,
        stage: 'review',
        target_platforms: ['wechat_mp', 'xiaohongshu', 'douyin', 'wechat_channels', 'bilibili'],
        article_id: article?.id || 0,
        video_project_id: videoProj?.id || 0,
        autopilot_run_id: run.id || 0,
        priority: 'high',
      });
      toast('已加入内容日历「待审校」列', 'ok');
    } catch {
      // navigate even if calendar item already exists
    }
    appCtx.goToView('calendar');
  });
}
