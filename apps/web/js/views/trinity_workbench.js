/**
 * View 00 (Hero First-Principles Landing): 🎯 一源三端·创作主航道
 *
 * Designed from Chief-Product-Manager First-Principles around the creator's true North Star:
 *   Step ① 🎯 选热点·立对标   — Live Hot/AIHOT chips, Benchmark Viral DNA & 4 Anti-Homogenization Counter-Angles
 *   Step ② 📝 微信公众号深度好文 — 3 A/B CTR titles, 3-Theme Inline-CSS Switcher (极客深潜/商业内参/温润人文), 375px WeChat Phone, 900×383 + 383×383 dual covers, embedded charts & 1-click rich copy
 *   Step ③ 📱 精良抖音 9:16 短视频 — Vertical 9:16 Phone Player + Interactive Douyin UI Safe-Zone Overlay toggle, 0-3s Golden Hook & shot pacing strip, 3:4 cover, caption+hashtags copy & 9:16 JianYing .zip
 *   Step ④ 📺 B站 16:9 分章节深度长视频 — Widescreen 16:9 HD Player + Clickable Chapter Seek Pills (video.currentTime), 1146×717 cover, 1-click 00:00 timeline intro copy, native .bcc + .srt & 16:9 JianYing .zip
 */

import { api } from '../api.js';
import { getState, setActiveTopic, asList } from '../store.js';
import {
  esc,
  safeUrl,
  toast,
  fmtDate,
  fmtDuration,
  copyPlainText,
  copyRichHtml,
  renderEmpty,
  normalizeArray,
  normalizeObj,
  watchTask,
  getRuntime,
  renderWorkflowFooter,
  bindWorkflowFooter,
} from '../ui.js';

const COUNTER_ANGLES = [
  {
    key: 'roi_teardown',
    badge: '高转化首选',
    title: '💰 真实算账实测',
    desc: '用真金白银的成本账、耗时对比与量化数据图表击穿空洞概念吹捧。',
  },
  {
    key: 'counter_consensus',
    badge: '高讨论度',
    title: '⚡ 反共识深扒',
    desc: '拆穿热闹表象背后的隐藏门槛与竞品盲区，建立犀利独立观点人设。',
  },
  {
    key: 'pitfall_sop',
    badge: '高收藏率',
    title: '🛠️ 一线踩坑 SOP',
    desc: '零废话直给普通人今天就能照抄跑通的四步实操流程与避坑红线。',
  },
  {
    key: 'macro_demystify',
    badge: '破圈涨粉',
    title: '🔭 降维全景科普',
    desc: '把硬核架构翻译为通俗生活类比与清晰章节脉络，兼顾深度与完播率。',
  },
];

const WECHAT_THEMES = [
  { key: 'wenyan_orangeheart', label: '文颜·橙心(开源)', color: '#ef7060' },
  { key: 'wenyan_lapis', label: '文颜·青金石(开源)', color: '#386797' },
  { key: 'tech_insider', label: '极客深潜', color: '#1b2028' },
  { key: 'business_brief', label: '商业内参', color: '#146c4e' },
  { key: 'warm_editorial', label: '温润人文', color: '#e34d1c' },
];

let root = null;
let appCtx = null;
let activeStep = 1; // 1 | 2 | 3 | 4
let selectedAngle = 'roi_teardown';
let activeWechatTheme = 'wenyan_orangeheart';
let showDouyinSafeZone = true;
let quickSeeds = [];
let selectedSeed = null;
let campaignsList = [];
let activeCampaign = null;
let stopWatcher = null;

function toMediaUrl(pathOrUrl) {
  const s = String(pathOrUrl || '').trim();
  if (!s) return '';
  if (s.startsWith('/media/') || s.startsWith('/storage/') || s.startsWith('http://') || s.startsWith('https://')) {
    return s;
  }
  const idx = s.indexOf('/storage/');
  if (idx !== -1) return `/media/${s.slice(idx + '/storage/'.length)}`;
  if (s.startsWith('storage/')) return `/media/${s.slice('storage/'.length)}`;
  return s.startsWith('/') ? s : `/${s}`;
}

function sanitizePreviewHtml(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
}

function parseTimestampSec(tsOrSec) {
  if (typeof tsOrSec === 'number' && Number.isFinite(tsOrSec)) return Math.max(0, tsOrSec);
  const s = String(tsOrSec || '').trim();
  const parts = s.split(':').map((n) => Number(n));
  if (parts.length === 2 && parts.every((n) => Number.isFinite(n))) {
    return Math.max(0, parts[0] * 60 + parts[1]);
  }
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
    return Math.max(0, parts[0] * 3600 + parts[1] * 60 + parts[2]);
  }
  return 0;
}

export async function mount(container, ctx, payload = null) {
  root = container;
  appCtx = ctx;

  root.innerHTML = `
    <div class="view-header">
      <div class="view-header-copy">
        <div class="view-kicker">FIRST-PRINCIPLES CREATOR RUNWAY · ONE SOURCE, THREE FLAGSHIP MASTERPIECES</div>
        <h1>一源三端·创作主航道</h1>
        <p class="view-lead">围绕一个对标热点立项，遵循三大平台注意力第一性原理，同步精制：<strong>微信公众号深度长文（内联三主题+双封面+数据图表）</strong> → <strong>精良抖音 9:16 短视频（前3秒钩子+UI安全区字幕）</strong> → <strong>B站 16:9 分章节深度长视频（顶部章节条+.bcc字幕+剪映草稿）</strong>。</p>
      </div>
      <div class="row-wrap">
        <span class="badge">历史立项作品</span>
        <select id="tri-campaign-select" class="select select-sm" style="width:248px;">
          <option value="">正在加载立项作品...</option>
        </select>
        <button id="tri-btn-reload" class="btn btn-sm btn-ghost" type="button" title="刷新作品列表">↻</button>
      </div>
    </div>

    <!-- Live Execution Progress Banner -->
    <div id="tri-progress-panel" class="panel panel-tight mb-md hidden">
      <div class="row-between mb-sm">
        <strong id="tri-progress-label" style="font-size:12.5px;">正在一源三端同步精制...</strong>
        <span id="tri-progress-pct" class="badge badge-accent badge-mono">0%</span>
      </div>
      <div class="progress-track">
        <div id="tri-progress-bar" class="progress-fill" style="width:0%;"></div>
      </div>
    </div>

    <!-- 4-Stage Horizontal Interactive Stepper -->
    <div id="tri-stepper" class="trinity-stepper" role="tablist" aria-label="一源三端四步主航道"></div>

    <!-- Active Stage Workspace -->
    <div id="tri-stage-host" class="stack-md"></div>

    <div id="tri-workflow-footer"></div>
  `;

  renderStepper();
  renderActiveStage();
  renderFooter();
  bindTopEvents();

  await Promise.all([loadHotChips(), loadCampaigns()]);
  if (payload) applyPayload(payload);
}

export async function onActivate(ctx, payload = null) {
  await Promise.all([loadHotChips(), loadCampaigns(activeCampaign?.id)]);
  if (payload) applyPayload(payload);
}

function applyPayload(payload) {
  if (!payload) return;
  if (payload.step) {
    activeStep = Number(payload.step) || 1;
    renderStepper();
    renderActiveStage();
  }
  if (payload.topic) {
    activeStep = 1;
    selectedSeed = {
      kind: payload.trend_id ? 'trend' : payload.aihot_item_id ? 'aihot' : 'custom',
      id: payload.trend_id || payload.aihot_item_id || 0,
      title: payload.topic,
      url: payload.benchmark_url || '',
    };
    renderStepper();
    renderActiveStage();
    const inp = root.querySelector('#tri-topic-input');
    if (inp) inp.value = payload.topic;
    const urlInp = root.querySelector('#tri-benchmark-url');
    if (urlInp && payload.benchmark_url) urlInp.value = payload.benchmark_url;
  }
  if (payload.campaign_id) {
    selectCampaignById(payload.campaign_id);
  }
}

function renderFooter() {
  const wfActions = [
    { label: '📡 去热点雷达挑新对标选题', view: 'radar' },
    { label: '📅 排入五阶段内容日历', view: 'calendar' },
    { label: '🚀 前往五端合规与发布中心 →', view: 'publisher', primary: true },
  ];
  const host = root.querySelector('#tri-workflow-footer');
  host.innerHTML = renderWorkflowFooter({
    step: 'ONE SOURCE · THREE PLATFORMS',
    copy: '三端作品生成后可直接复制公众号富文本、下载抖音与B站高清 MP4 及各自剪映专业版多轨草稿 (.zip)，或切换右上角「🔧 专业全量」进入单项工坊深度微调。',
    actions: wfActions,
  });
  bindWorkflowFooter(host, appCtx, wfActions);
}

function bindTopEvents() {
  root.querySelector('#tri-campaign-select').addEventListener('change', (e) => {
    const id = Number(e.target.value);
    if (id) selectCampaignById(id);
  });
  root.querySelector('#tri-btn-reload').addEventListener('click', () => loadCampaigns(activeCampaign?.id));
}

function getCampaignParts(c = activeCampaign) {
  if (!c) return { dna: {}, evidence: {}, wx: {}, dy: {}, bili: {} };
  const dna = normalizeObj(c.viral_dna || c.viral_dna_json);
  const evidence = normalizeObj(c.evidence || c.evidence_json);
  const wx = normalizeObj(c.wechat || c.wechat_json);
  const dy = normalizeObj(c.douyin || c.douyin_json);
  const bili = normalizeObj(c.bilibili || c.bilibili_long || c.bilibili_json);
  return { dna, evidence, wx, dy, bili };
}

function renderStepper() {
  const box = root.querySelector('#tri-stepper');
  if (!box) return;
  const { dna, wx, dy, bili } = getCampaignParts();
  const hasDna = Boolean(activeCampaign?.id || Object.keys(dna).length);
  const hasWx = Boolean(wx.title || wx.wechat_html || wx.html || wx.themes_html);
  const hasDy = Boolean(dy.video_url || dy.mp4_url || dy.video_path);
  const hasBili = Boolean(bili.video_url || bili.mp4_url || bili.video_path);

  const steps = [
    {
      num: 1,
      kicker: 'STEP 01 · BENCHMARK',
      title: '① 🎯 选热点·立对标',
      ready: hasDna,
      sub: hasDna ? `已立项：${activeCampaign?.counter_angle || selectedAngle}` : '提取爆款基因 · 选差异化切角',
    },
    {
      num: 2,
      kicker: 'STEP 02 · WECHAT MP',
      title: '② 📝 微信公众号深度好文',
      ready: hasWx,
      sub: hasWx ? `${wx.char_count || (wx.markdown || '').length || '2600+'} 字 · 3套内联主题+双封面` : '3套内联CSS主题 · 900×383封面 · 图表',
    },
    {
      num: 3,
      kicker: 'STEP 03 · DOUYIN 9:16',
      title: '③ 📱 精良抖音 9:16 短视频',
      ready: hasDy,
      sub: hasDy ? `${fmtDuration(dy.duration_sec || 40)} · UI安全区高亮字幕` : '前3秒钩子 · UI安全区字幕 · 剪映草稿',
    },
    {
      num: 4,
      kicker: 'STEP 04 · BILIBILI 16:9',
      title: '④ 📺 B站 16:9 分章节长视频',
      ready: hasBili,
      sub: hasBili ? `${fmtDuration(bili.duration_sec || 90)} · ${(bili.chapters || []).length || 5}章节+.bcc` : '顶部章节条 · 图表分屏 · 00:00时间轴',
    },
  ];

  box.innerHTML = steps
    .map(
      (s) => `
    <button
      type="button"
      class="trinity-step-btn ${activeStep === s.num ? 'active' : ''} ${s.ready ? 'is-ready' : ''}"
      data-tri-step="${s.num}"
      role="tab"
      aria-selected="${activeStep === s.num ? 'true' : 'false'}"
    >
      <div class="trinity-step-head">
        <span>${esc(s.kicker)}</span>
        <span class="badge ${s.ready ? 'badge-ok' : ''}" style="font-size:10px;padding:1px 5px;">${s.ready ? '✓ 已就绪' : '待生成'}</span>
      </div>
      <div class="trinity-step-title">${esc(s.title)}</div>
      <div class="trinity-step-sub">${esc(s.sub)}</div>
    </button>
  `
    )
    .join('');

  box.querySelectorAll('[data-tri-step]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeStep = Number(btn.dataset.triStep);
      renderStepper();
      renderActiveStage();
    });
  });
}

async function loadHotChips() {
  try {
    const [trRes, aiRes] = await Promise.all([
      api.crawlers.trends({ limit: 5 }).catch(() => []),
      api.aihot.items({ selected_only: 'true', limit: 4 }).catch(() => []),
    ]);
    const trList = asList(trRes, ['trends', 'items', 'data']).slice(0, 4);
    const aiList = asList(aiRes, ['items', 'data']).slice(0, 3);

    quickSeeds = [
      ...trList.map((t) => ({
        kind: 'trend',
        id: t.id,
        title: t.title,
        url: t.url || '',
        tag: t.platform_label || t.platform || '热榜',
      })),
      ...aiList.map((a) => ({
        kind: 'aihot',
        id: a.id,
        title: a.zh_title || a.original_title,
        url: a.url || '',
        tag: 'AI精选',
      })),
    ];
    if (activeStep === 1) renderHotChipsInStage1();
  } catch {
    // ignore
  }
}

function renderHotChipsInStage1() {
  const bar = root.querySelector('#tri-hot-chips');
  if (!bar) return;
  if (!quickSeeds.length) {
    bar.innerHTML = `<span class="muted small">可直接输入任意热点主题或粘贴对标链接</span>`;
    return;
  }
  bar.innerHTML = quickSeeds
    .map(
      (s, i) => `
    <button type="button" class="chip" data-tri-seed="${i}" title="${esc(s.title)}">
      <span class="badge badge-mono" style="font-size:10px;padding:0 4px;">${esc(s.tag)}</span>
      <span class="truncate" style="max-width:210px;">${esc(s.title)}</span>
    </button>
  `
    )
    .join('');

  bar.querySelectorAll('[data-tri-seed]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const seed = quickSeeds[Number(chip.dataset.triSeed)];
      if (!seed) return;
      selectedSeed = seed;
      const inp = root.querySelector('#tri-topic-input');
      if (inp) inp.value = seed.title;
      const urlInp = root.querySelector('#tri-benchmark-url');
      if (urlInp && seed.url) urlInp.value = seed.url;
      setActiveTopic(seed.title, { source: seed.kind, id: seed.id, url: seed.url });
      toast(`已选定对标热点: ${seed.title.slice(0, 20)}`, 'ok', 1800);
    });
  });
}

async function loadCampaigns(preferId = null) {
  const sel = root.querySelector('#tri-campaign-select');
  if (!sel) return;
  try {
    const res = await api.trinity.campaigns(25);
    campaignsList = asList(res, ['campaigns', 'items', 'data']);
    if (!campaignsList.length) {
      sel.innerHTML = `<option value="">-- 尚无历史立项（在下方一键创建） --</option>`;
      return;
    }
    sel.innerHTML = campaignsList
      .map(
        (c) =>
          `<option value="${c.id}">#${c.id} ${esc((c.title || c.source_trend_title || '一源三端作品').slice(0, 22))} (${esc(
            c.status || 'done'
          )})</option>`
      )
      .join('');
    const targetId = preferId || activeCampaign?.id || campaignsList[0].id;
    sel.value = String(targetId);
    await selectCampaignById(targetId, false);
  } catch {
    sel.innerHTML = `<option value="">-- 输入选题一键出三端精品 --</option>`;
  }
}

async function selectCampaignById(id, jumpStep = false) {
  try {
    const res = await api.trinity.getCampaign(id);
    const camp = res.campaign || res;
    if (!camp || !camp.id) return;
    activeCampaign = camp;
    if (camp.counter_angle) selectedAngle = camp.counter_angle;
    if (camp.title || camp.source_trend_title) {
      setActiveTopic(camp.title || camp.source_trend_title, { source: 'trinity', id: camp.id });
    }
    const sel = root.querySelector('#tri-campaign-select');
    if (sel) sel.value = String(camp.id);
    if (jumpStep) activeStep = 2;
    renderStepper();
    renderActiveStage();
  } catch (err) {
    toast(`读取作品 #${id} 失败: ${err.message}`, 'error');
  }
}

function renderActiveStage() {
  const host = root.querySelector('#tri-stage-host');
  if (!host) return;
  if (activeStep === 1) return renderStage1Benchmark(host);
  if (activeStep === 2) return renderStage2Wechat(host);
  if (activeStep === 3) return renderStage3Douyin(host);
  return renderStage4Bilibili(host);
}

/* =========================================================
   Stage ①: 🎯 选热点·立对标
   ========================================================= */
function renderStage1Benchmark(host) {
  const { dna, evidence, wx, dy, bili } = getCampaignParts();
  const defaultTopic =
    getState().activeTopic ||
    activeCampaign?.source_trend_title ||
    activeCampaign?.title ||
    'AI时代一人自媒体如何靠差异化破局';

  host.innerHTML = `
    <div class="panel stack-md">
      <div class="row-between">
        <div>
          <h2 class="panel-title">① 🎯 选热点 · 拆对标基因 · 定差异化破局切角</h2>
          <p class="panel-sub">点选今日高热话题或输入你想做的选题，选定 4 种破局切角之一，即可一键同步产出三端旗舰作品，或分步精细打磨。</p>
        </div>
        ${
          activeCampaign?.id && (wx.title || dy.video_url || bili.video_url)
            ? `<div class="btn-group">
                <button type="button" class="btn btn-xs btn-ok" data-quick-step="2">查看已生成公众号好文 →</button>
                <button type="button" class="btn btn-xs btn-secondary" data-quick-step="3">抖音 9:16 →</button>
                <button type="button" class="btn btn-xs btn-secondary" data-quick-step="4">B站 16:9 长视频 →</button>
              </div>`
            : ''
        }
      </div>

      <div class="row-wrap" style="gap:6px;">
        <span class="muted small">今日热榜与 AI 情报一键对标：</span>
        <div id="tri-hot-chips" class="chip-bar"><span class="muted small">加载实时热点芯片...</span></div>
      </div>

      <div class="grid-2">
        <div class="field">
          <label class="field-label">核心选题 / 对标热点标题</label>
          <input id="tri-topic-input" class="input" type="text" value="${esc(defaultTopic)}" placeholder="输入核心选题或热点标题..." />
        </div>
        <div class="field">
          <label class="field-label">对标爆款文章或视频链接（可选）</label>
          <input id="tri-benchmark-url" class="input" type="url" value="${esc(activeCampaign?.benchmark_url || '')}" placeholder="https://mp.weixin.qq.com/s/...（留空自动聚合本地热榜与情报库）" />
        </div>
      </div>

      <div>
        <div class="field-label mb-sm">
          <span>选择差异化破局切角（拒绝同质化洗稿）</span>
          <span class="field-hint">决定公众号论证骨架、抖音前3秒钩子与B站5章节脉络</span>
        </div>
        <div class="preset-grid" style="margin-bottom:0;">
          ${COUNTER_ANGLES.map(
            (a) => `
            <button type="button" class="preset-card ${selectedAngle === a.key ? 'active' : ''}" data-angle-key="${a.key}">
              <div class="preset-card-head">
                <span class="preset-card-title">${esc(a.title)}</span>
                <span class="badge ${selectedAngle === a.key ? 'badge-accent' : ''}">${esc(a.badge)}</span>
              </div>
              <div class="preset-card-desc">${esc(a.desc)}</div>
            </button>
          `
          ).join('')}
        </div>
      </div>

      <div class="deliverable-bar">
        <div class="row-wrap" style="gap:10px;">
          <span class="muted small">B站长视频规格：</span>
          <select id="tri-bili-depth" class="select select-sm" style="width:205px;">
            <option value="standard" selected>标准 5 章节深度长视频 (推荐)</option>
            <option value="deep_essay">长篇 6-8 章节深度专题</option>
          </select>
        </div>
        <div class="btn-group">
          <button id="tri-btn-benchmark" class="btn btn-secondary" type="button">🔍 仅先拆解对标基因立项</button>
          <button id="tri-btn-run-full" class="btn btn-primary btn-lg" type="button">⚡ 一键全出三端精品 (公众号+抖音短视频+B站长视频)</button>
        </div>
      </div>
    </div>

    ${renderDnaAndEvidenceCard(dna, evidence)}
  `;

  renderHotChipsInStage1();

  host.querySelectorAll('[data-quick-step]').forEach((b) => {
    b.addEventListener('click', () => {
      activeStep = Number(b.dataset.quickStep);
      renderStepper();
      renderActiveStage();
    });
  });

  host.querySelectorAll('[data-angle-key]').forEach((card) => {
    card.addEventListener('click', () => {
      selectedAngle = card.dataset.angleKey;
      renderStage1Benchmark(host);
    });
  });

  host.querySelector('#tri-btn-benchmark').addEventListener('click', handleCreateBenchmarkOnly);
  host.querySelector('#tri-btn-run-full').addEventListener('click', handleRunFullTrinity);
  host.querySelector('#tri-btn-goto-step2')?.addEventListener('click', () => {
    activeStep = 2;
    renderStepper();
    renderActiveStage();
  });
}

function renderDnaAndEvidenceCard(dna, evidence) {
  if (!Object.keys(dna).length && !Object.keys(evidence).length) return '';
  const hookFormula = dna.hook_formula || dna.headline_formula || dna.hook || '反常识痛点切入 + 真实成本/效率账单对比';
  const emotion = dna.core_emotion || dna.emotion_trigger || dna.emotion || '焦虑消解与确定性实操获得感';
  const blindspot = dna.competitor_blindspot || dna.controversy || dna.anti_homogenization_redline || '竞品只堆砌概念名词，缺乏一线真实耗时/成本数据与可复制SOP';
  const quote = evidence.golden_quote || evidence.core_thesis || dna.golden_quote || '';
  const sopSteps = normalizeArray(evidence.sop_steps || evidence.steps);

  return `
    <div class="panel stack-sm">
      <div class="row-between">
        <div class="row-wrap" style="gap:6px;">
          <span class="badge badge-ok">对标爆款基因 & 事实弹药库已就绪</span>
          ${activeCampaign?.id ? `<span class="badge badge-mono">Campaign #${activeCampaign.id}</span>` : ''}
        </div>
        <button id="tri-btn-goto-step2" class="btn btn-sm btn-primary" type="button">下一步：进入 ② 微信公众号深度好文 →</button>
      </div>
      <div class="grid-3">
        <div class="inner-tint stack-sm">
          <span class="badge badge-accent">爆款钩子公式</span>
          <div class="small">${esc(hookFormula)}</div>
        </div>
        <div class="inner-tint stack-sm">
          <span class="badge badge-info">核心情绪共鸣点</span>
          <div class="small">${esc(emotion)}</div>
        </div>
        <div class="inner-tint stack-sm">
          <span class="badge badge-ok">竞品盲区 & 破局红线</span>
          <div class="small">${esc(blindspot)}</div>
        </div>
      </div>
      ${
        quote || sopSteps.length
          ? `
        <div class="inner-tint small">
          ${quote ? `<div><strong>核心金句锚点：</strong>“${esc(quote)}”</div>` : ''}
          ${sopSteps.length ? `<div class="mt-sm"><strong>四步实操骨架：</strong>${sopSteps.map((s) => esc(s)).join(' → ')}</div>` : ''}
        </div>
      `
          : ''
      }
    </div>
  `;
}

function setProgressBanner(visible, pct = 0, label = '') {
  const panel = root.querySelector('#tri-progress-panel');
  if (!panel) return;
  panel.classList.toggle('hidden', !visible);
  if (visible) {
    root.querySelector('#tri-progress-label').textContent = label || '正在生产...';
    root.querySelector('#tri-progress-pct').textContent = `${Math.round(pct)}%`;
    root.querySelector('#tri-progress-bar').style.width = `${Math.max(5, Math.min(100, pct))}%`;
  }
}

async function handleCreateBenchmarkOnly(e) {
  const btn = e.currentTarget;
  const topic_or_trend = root.querySelector('#tri-topic-input').value.trim();
  const benchmark_url = root.querySelector('#tri-benchmark-url').value.trim();
  if (!topic_or_trend && !benchmark_url) {
    toast('请先输入选题或粘贴对标链接', 'warn');
    return;
  }
  btn.disabled = true;
  btn.textContent = '拆解对标爆款基因中...';
  try {
    const res = await api.trinity.benchmark({
      topic_or_trend,
      benchmark_url,
      trend_id: selectedSeed?.kind === 'trend' ? selectedSeed.id : undefined,
      aihot_item_id: selectedSeed?.kind === 'aihot' ? selectedSeed.id : undefined,
      counter_angle: selectedAngle,
    });
    activeCampaign = res.campaign || res;
    setActiveTopic(topic_or_trend || activeCampaign.title, { source: 'trinity', id: activeCampaign.id });
    toast('已完成对标爆款基因拆解与事实弹药库立项！', 'ok');
    await loadCampaigns(activeCampaign.id);
    renderStepper();
    renderActiveStage();
  } catch (err) {
    toast(`立项拆解失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '🔍 仅先拆解对标基因立项';
  }
}

async function handleRunFullTrinity(e) {
  const btn = e.currentTarget;
  const topic_or_trend = root.querySelector('#tri-topic-input').value.trim() || 'AI时代一人自媒体如何靠差异化破局';
  const benchmark_url = root.querySelector('#tri-benchmark-url').value.trim();
  const bilibili_depth = root.querySelector('#tri-bili-depth').value;

  setActiveTopic(topic_or_trend, { source: 'trinity' });
  btn.disabled = true;
  btn.textContent = '⚡ 正在同步精制公众号 + 抖音短视频 + B站长视频...';
  setProgressBanner(true, 15, '1/4 拆解对标爆款基因与量化事实弹药库...');

  if (stopWatcher) {
    stopWatcher();
    stopWatcher = null;
  }

  try {
    const res = await api.trinity.runFull({
      topic_or_trend,
      benchmark_url,
      trend_id: selectedSeed?.kind === 'trend' ? selectedSeed.id : undefined,
      aihot_item_id: selectedSeed?.kind === 'aihot' ? selectedSeed.id : undefined,
      counter_angle: selectedAngle,
      bilibili_depth,
    });

    if (res.task_id) {
      stopWatcher = watchTask(api, res.task_id, {
        onProgress: (task) => {
          setProgressBanner(true, task.progress ?? 40, task.step || '正在精制三端旗舰作品...');
        },
        onDone: async (task) => {
          setProgressBanner(false);
          btn.disabled = false;
          btn.textContent = '⚡ 一键全出三端精品 (公众号+抖音短视频+B站长视频)';
          const cid = res.campaign_id || task.result?.campaign_id || task.result?.id;
          toast('公众号深度长文 + 抖音 9:16 短视频 + B站 16:9 分章节长视频已全部生成！', 'ok');
          await appCtx.refreshOverview();
          await loadCampaigns(cid);
          activeStep = 2;
          renderStepper();
          renderActiveStage();
        },
        onError: (err) => {
          setProgressBanner(false);
          btn.disabled = false;
          btn.textContent = '⚡ 一键全出三端精品 (公众号+抖音短视频+B站长视频)';
          toast(`生产失败: ${err.message}`, 'error');
        },
      });
    } else {
      setProgressBanner(false);
      const camp = res.campaign || res;
      activeCampaign = camp;
      toast('一源三端全部旗舰作品精制完成！', 'ok');
      await appCtx.refreshOverview();
      await loadCampaigns(camp.id);
      activeStep = 2;
      renderStepper();
      renderActiveStage();
      btn.disabled = false;
      btn.textContent = '⚡ 一键全出三端精品 (公众号+抖音短视频+B站长视频)';
    }
  } catch (err) {
    setProgressBanner(false);
    btn.disabled = false;
    btn.textContent = '⚡ 一键全出三端精品 (公众号+抖音短视频+B站长视频)';
    toast(`启动失败: ${err.message}`, 'error');
  }
}

/* =========================================================
   Stage ②: 📝 微信公众号深度好文
   ========================================================= */
function renderStage2Wechat(host) {
  const { wx } = getCampaignParts();
  const themesMap = normalizeObj(wx.themes_html || wx.html_themes || wx.rendered_themes);
  const currentHtml =
    themesMap[activeWechatTheme] ||
    wx.wechat_html ||
    wx.inline_html ||
    wx.html ||
    '';
  const candidates = asList(wx.candidate_titles || wx.ab_titles || wx.titles, ['titles', 'items']);
  const charts = normalizeArray(wx.charts || wx.embedded_charts);
  const cover235 = toMediaUrl(wx.cover_235_url || wx.cover_900x383_url || wx.headline_cover_url || wx.cover_url || '');
  const cover1x1 = toMediaUrl(wx.cover_1x1_url || wx.cover_383x383_url || wx.square_cover_url || wx.thumb_cover_url || '');
  const qualityScore = wx.quality_score ?? wx.rubric_score ?? wx.score ?? 92;
  const charCount = wx.char_count ?? (wx.markdown || wx.markdown_content || '').length;

  host.innerHTML = `
    <div class="panel stack-md">
      <div class="deliverable-bar">
        <div>
          <div class="row-wrap" style="gap:6px;margin-bottom:3px;">
            <span class="badge badge-ok">微信公众号深度好文</span>
            ${charCount ? `<span class="badge badge-mono">${charCount} 字</span>` : ''}
            <span class="badge badge-accent badge-mono">主编质检 ${qualityScore} 分</span>
            <span class="badge">零 AI 套话清洗</span>
          </div>
          <strong style="font-size:15px;font-family:var(--font-serif);">${esc(wx.title || activeCampaign?.title || '尚未生成公众号文章')}</strong>
        </div>
        <div class="btn-group">
          <button id="tri-btn-gen-wx" class="btn btn-sm btn-secondary" type="button">✍️ ${currentHtml ? '重新精修此文' : '立即生成公众号深度文'}</button>
          ${
            wx.article_id
              ? `<button id="tri-btn-open-ed" class="btn btn-sm btn-secondary" type="button">打开图文工坊微调 →</button>`
              : ''
          }
          <button id="tri-btn-copy-wx" class="btn btn-sm btn-primary" type="button" ${currentHtml ? '' : 'disabled'}>📋 一键带内联样式复制（直贴公众号后台）</button>
          <button id="tri-btn-to-step3" class="btn btn-sm btn-ok" type="button">下一步：③ 抖音 9:16 短视频 →</button>
        </div>
      </div>

      ${
        !currentHtml && !activeCampaign?.id
          ? renderEmpty('请先在第 ① 步选定热点并点击「一键全出三端精品」或立项后点击上方生成按钮')
          : `
        <div class="split-phone">
          <!-- Left: 3 CTR Titles + Dual Official Covers + Embedded Data Charts -->
          <div class="stack-md">
            ${
              candidates.length
                ? `
              <div class="inner-tint stack-sm">
                <strong class="small">🎯 3 组高点击率 A/B 备选标题（点击即可切换主标题）：</strong>
                ${candidates
                  .map((t, idx) => {
                    const tText = typeof t === 'string' ? t : t.title || t.text || '';
                    const tScore = typeof t === 'object' ? Math.round(Number(t.ctr_score ?? t.score ?? 88)) : 88;
                    const isCur = tText === wx.title || (idx === 0 && !wx.title);
                    return `
                      <div class="row-between small" style="padding:5px 8px;background:var(--bg-surface);border-radius:6px;border:1px solid ${
                        isCur ? 'var(--accent)' : 'var(--line-subtle)'
                      };">
                        <div class="row-wrap" style="gap:6px;">
                          <span class="badge ${idx === 0 ? 'badge-ok' : ''} badge-mono">CTR ${tScore}</span>
                          <strong>${esc(tText)}</strong>
                        </div>
                        <button type="button" class="btn btn-xs ${isCur ? 'btn-primary' : 'btn-ghost'}" data-pick-wx-title="${esc(tText)}">${
                      isCur ? '当前使用' : '切换'
                    }</button>
                      </div>
                    `;
                  })
                  .join('')}
              </div>
            `
                : ''
            }

            <!-- Dual Official WeChat Covers (900x383 + 383x383) -->
            <div class="inner-section stack-sm">
              <strong class="small">🖼️ 微信公众号官方双尺寸封面（2.35:1 头条首图 900×383 + 1:1 转发方图 383×383）：</strong>
              <div class="split-aside">
                <div class="chart-tile">
                  ${
                    cover235
                      ? `<img src="${safeUrl(cover235)}" alt="900×383 公众号头条首图" />`
                      : `<div class="muted small" style="padding:24px;text-align:center;">900×383 首图待生成</div>`
                  }
                  <div class="row-between">
                    <span class="badge badge-mono">900 × 383 (2.35:1)</span>
                    ${cover235 ? `<a class="btn btn-xs btn-secondary" href="${safeUrl(cover235)}" download="wechat_cover_900x383.png">下载首图</a>` : ''}
                  </div>
                </div>
                <div class="chart-tile">
                  ${
                    cover1x1
                      ? `<img src="${safeUrl(cover1x1)}" alt="383×383 分享次图" style="max-height:145px;" />`
                      : `<div class="muted small" style="padding:24px;text-align:center;">383×383 方图待生成</div>`
                  }
                  <div class="row-between">
                    <span class="badge badge-mono">383 × 383 (1:1)</span>
                    ${cover1x1 ? `<a class="btn btn-xs btn-secondary" href="${safeUrl(cover1x1)}" download="wechat_cover_383x383.png">下载方图</a>` : ''}
                  </div>
                </div>
              </div>
            </div>

            <!-- Embedded Data Charts -->
            ${
              charts.length
                ? `
              <div class="inner-section stack-sm">
                <strong class="small">📊 已自动嵌入正文的量化数据对比图与 SOP 流程图：</strong>
                <div class="charts-gallery">
                  ${charts
                    .map((ch, i) => {
                      const u = toMediaUrl(typeof ch === 'string' ? ch : ch.url || ch.web_url || ch.image_url || ch.path);
                      return `
                        <div class="chart-tile">
                          <img src="${safeUrl(u)}" alt="正文内嵌数据图 #${i + 1}" loading="lazy" />
                          <div class="row-between">
                            <span class="badge">${esc(ch.title || ch.kind || `图表 #${i + 1}`)}</span>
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
          </div>

          <!-- Right: 3-Theme Switcher + 375px WeChat Phone Preview -->
          <aside class="stack-sm">
            <div class="row-between" style="flex-wrap:wrap;gap:6px;">
              <strong style="font-size:12.5px;">5 套内联主题 (开源文颜 Wenyan + doocs/md)</strong>
              <div class="seg-control" style="flex-wrap:wrap;">
                ${WECHAT_THEMES.map(
                  (t) =>
                    `<button type="button" class="seg-btn ${activeWechatTheme === t.key ? 'active' : ''}" data-wx-theme="${t.key}">${esc(
                      t.label
                    )}</button>`
                ).join('')}
              </div>
            </div>
            <div class="phone-shell">
              <div class="phone-notch">微信公众号 · 375 × 812</div>
              <div id="tri-wx-phone" class="phone-screen">
                ${
                  currentHtml
                    ? sanitizePreviewHtml(currentHtml)
                    : `<div style="padding:70px 14px;text-align:center;color:#697280;font-size:13px;">点击「立即生成公众号深度文」渲染 100% 内联 CSS 排版。</div>`
                }
              </div>
            </div>
          </aside>
        </div>
      `
      }
    </div>
  `;

  host.querySelectorAll('[data-wx-theme]').forEach((b) => {
    b.addEventListener('click', async () => {
      activeWechatTheme = b.dataset.wxTheme;
      if (themesMap[activeWechatTheme]) {
        renderStage2Wechat(host);
      } else if (activeCampaign?.id) {
        try {
          const res = await api.trinity.wechat(activeCampaign.id, { theme: activeWechatTheme });
          activeCampaign = res.campaign || { ...activeCampaign, wechat: res.wechat || res };
          renderStage2Wechat(host);
        } catch (err) {
          toast(`切换主题失败: ${err.message}`, 'error');
        }
      }
    });
  });

  host.querySelectorAll('[data-pick-wx-title]').forEach((b) => {
    b.addEventListener('click', () => {
      if (activeCampaign) {
        const nextWx = { ...normalizeObj(activeCampaign.wechat || activeCampaign.wechat_json), title: b.dataset.pickWxTitle };
        activeCampaign.wechat = nextWx;
        renderStage2Wechat(host);
        toast('已切换公众号主标题', 'ok', 1600);
      }
    });
  });

  host.querySelector('#tri-btn-copy-wx')?.addEventListener('click', async () => {
    const mode = await copyRichHtml(currentHtml, wx.markdown || wx.markdown_content || '');
    toast(mode === 'plain' ? '已复制纯文本' : '已带 100% 内联 CSS 样式复制！可直接 Ctrl+V 粘贴至微信公众号后台', 'ok');
  });

  host.querySelector('#tri-btn-open-ed')?.addEventListener('click', () => {
    appCtx.goToView('editorial', { article_id: wx.article_id });
  });

  host.querySelector('#tri-btn-to-step3')?.addEventListener('click', () => {
    activeStep = 3;
    renderStepper();
    renderActiveStage();
  });

  host.querySelector('#tri-btn-gen-wx')?.addEventListener('click', async (e) => {
    if (!activeCampaign?.id) {
      toast('请先在第 ① 步立项或点击一键全出三端精品', 'warn');
      activeStep = 1;
      renderStepper();
      renderActiveStage();
      return;
    }
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = '精修公众号长文中...';
    try {
      const res = await api.trinity.wechat(activeCampaign.id, { theme: activeWechatTheme });
      await selectCampaignById(activeCampaign.id);
      if (res.wechat && activeCampaign) activeCampaign.wechat = res.wechat;
      renderStepper();
      renderStage2Wechat(host);
      toast('微信公众号深度好文已生成！', 'ok');
    } catch (err) {
      toast(`生成失败: ${err.message}`, 'error');
      btn.disabled = false;
      btn.textContent = '✍️ 重新精修此文';
    }
  });
}

/* =========================================================
   Stage ③: 📱 精良抖音 9:16 短视频
   ========================================================= */
function renderStage3Douyin(host) {
  const { dy } = getCampaignParts();
  const videoUrl = toMediaUrl(dy.video_url || dy.mp4_url || dy.output_video_url || dy.video_path || '');
  const coverUrl = toMediaUrl(dy.cover_url || dy.cover_3x4_url || dy.cover_1080x1440_url || '');
  const jyUrl = toMediaUrl(dy.jianying_zip_url || dy.jianying_url || dy.jianying_zip_path || '');
  const shots = normalizeArray(dy.shots || dy.storyboard || dy.scenes);
  const hashtags = normalizeArray(dy.hashtags || dy.tags);
  const captionFull = [
    dy.caption || dy.description || activeCampaign?.title || '',
    hashtags.map((h) => (String(h).startsWith('#') ? h : `#${h}`)).join(' '),
  ]
    .filter(Boolean)
    .join('\n');

  host.innerHTML = `
    <div class="panel stack-md">
      <div class="deliverable-bar">
        <div>
          <div class="row-wrap" style="gap:6px;margin-bottom:3px;">
            <span class="badge badge-accent">抖音 9:16 竖屏精品成片</span>
            <span class="badge badge-mono">720 × 1280 · ${fmtDuration(dy.duration_sec || 40)}</span>
            <span class="badge badge-ok">前3秒黄金钩子 + UI安全区高亮字幕</span>
          </div>
          <strong style="font-size:15px;font-family:var(--font-serif);">${esc(dy.title || activeCampaign?.title || '精良抖音 9:16 短视频')}</strong>
        </div>

        <div class="btn-group">
          <button id="tri-btn-gen-dy" class="btn btn-sm btn-secondary" type="button">🎬 ${videoUrl ? '重新合成抖音成片' : '立即合成抖音 9:16 短视频'}</button>
          <button id="tri-btn-nle-dy" class="btn btn-sm btn-primary" type="button">🎞️ 进入内置时间轴精剪 →</button>
          ${videoUrl ? `<a class="btn btn-sm btn-secondary" href="${safeUrl(videoUrl)}" download>⬇️ 下载抖音 MP4</a>` : ''}
          ${
            jyUrl
              ? `
                <a class="btn btn-sm btn-ok" href="${safeUrl(jyUrl)}" download>✂️ 导出抖音 9:16 剪映草稿 (.zip)</a>
                <button id="tri-btn-install-dy-jy" class="btn btn-sm btn-secondary" type="button">🖥️ 直装剪映</button>
              `
              : ''
          }
          <button id="tri-btn-to-step4" class="btn btn-sm btn-ok" type="button">下一步：④ B站 16:9 长视频 →</button>
        </div>
      </div>

      <div class="split-aside">
        <!-- Left: Vertical 9:16 Phone Player + Interactive Douyin UI Safe-Zone Overlay Toggle -->
        <div class="stack-sm">
          <div class="row-between">
            <strong style="font-size:12.5px;">抖音 9:16 竖屏真机监视器</strong>
            <label class="toggle-pill">
              <input id="tri-dy-safezone-chk" type="checkbox" ${showDouyinSafeZone ? 'checked' : ''} />
              <span>👁️ 预览抖音 UI 安全区遮罩</span>
            </label>
          </div>

          <div class="douyin-phone-wrap">
            <div class="douyin-viewport">
              ${
                videoUrl
                  ? `<video controls preload="metadata" ${coverUrl ? `poster="${safeUrl(coverUrl)}"` : ''} src="${safeUrl(videoUrl)}"></video>`
                  : `<div class="cinema-empty" style="height:100%;border:none;">点击右上角「立即合成抖音 9:16 短视频」生成含前3秒视觉钩子与关键词高亮字幕的竖屏成片</div>`
              }
              <div id="tri-dy-overlay" class="douyin-safe-overlay ${showDouyinSafeZone ? '' : 'hidden'}">
                <div class="douyin-safe-subband">y=66% 字幕黄金安全带 (零遮挡)</div>
                <div class="douyin-safe-right">
                  <span>头像</span>
                  <span>♥ 赞</span>
                  <span>💬 评</span>
                  <span>★ 藏</span>
                  <span>↱ 转</span>
                  <span>右侧14%禁区</span>
                </div>
                <div class="douyin-safe-bottom">
                  <strong>@声浪工坊 · 底部 20% 文案遮挡区</strong>
                  <span>字幕已严格避开此底部文案区与右侧图标栏</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Right: Shot-by-Shot Fast Pacing Strip + 3:4 Cover + Caption/Hashtags Copy -->
        <div class="stack-md">
          <div class="inner-tint stack-sm">
            <div class="row-between">
              <strong class="small">📋 抖音发布文案 + 5 大流量话题标签 + 置顶互动神评</strong>
              <button id="tri-btn-copy-dy" class="btn btn-xs btn-primary" type="button">一键复制文案与置顶神评</button>
            </div>
            <div class="scraped-preview" style="max-height:110px;">${esc(captionFull || '合成后自动生成高完播文案与话题标签')}</div>
            ${
              dy.pinned_comment || dy.top_comment
                ? `<div class="small muted"><strong>💬 建议置顶评论引导互动：</strong>${esc(dy.pinned_comment || dy.top_comment)}</div>`
                : ''
            }
          </div>

          <div class="inner-section stack-sm">
            <div class="row-between">
              <strong class="small">⚡ 快节奏分镜时间轴（0-2.8s 黄金钩子卡 + ~4s 动态切镜）：</strong>
              <span class="badge badge-mono">${shots.length} 镜</span>
            </div>
            ${
              shots.length
                ? `
              <div class="stack-sm" style="max-height:280px;overflow-y:auto;">
                ${shots
                  .map(
                    (s, idx) => `
                  <div class="trace-step">
                    <div class="row-between">
                      <div class="row-wrap" style="gap:6px;">
                        <span class="badge ${idx === 0 ? 'badge-accent' : 'badge-dark'} badge-mono">#${idx + 1} ${
                      idx === 0 ? '0-3s 黄金钩子' : esc(s.role || s.kind || '动态B-Roll')
                    }</span>
                        ${s.visual_title || s.headline ? `<strong>${esc(s.visual_title || s.headline)}</strong>` : ''}
                      </div>
                      <span class="muted small mono">${
                        s.duration_sec ? `${Number(s.duration_sec).toFixed(1)}s` : ''
                      }</span>
                    </div>
                    <div class="small">${esc(s.narration || s.subtitle || s.text || '')}</div>
                  </div>
                `
                  )
                  .join('')}
              </div>
            `
                : renderEmpty('合成后在此查看逐镜节奏拆解')
            }
          </div>

          ${
            coverUrl
              ? `
            <div class="row-between inner-tint">
              <div class="row" style="gap:10px;">
                <img src="${safeUrl(coverUrl)}" alt="抖音 3:4 封面" style="width:54px;height:72px;object-fit:cover;border-radius:6px;border:1px solid var(--line-subtle);" />
                <div>
                  <strong class="small">抖音 3:4 高点击竖版封面 (1080×1440)</strong>
                  <div class="muted small">信息流双列宫格醒目大字排版</div>
                </div>
              </div>
              <a class="btn btn-xs btn-secondary" href="${safeUrl(coverUrl)}" download="douyin_cover_1080x1440.png">下载封面</a>
            </div>
          `
              : ''
          }
        </div>
      </div>
    </div>
  `;

  host.querySelector('#tri-dy-safezone-chk')?.addEventListener('change', (e) => {
    showDouyinSafeZone = e.target.checked;
    host.querySelector('#tri-dy-overlay')?.classList.toggle('hidden', !showDouyinSafeZone);
  });

  host.querySelector('#tri-btn-copy-dy')?.addEventListener('click', async () => {
    const full = `${captionFull}${dy.pinned_comment ? `\n\n【置顶评论】${dy.pinned_comment}` : ''}`;
    const ok = await copyPlainText(full);
    toast(ok ? '已复制抖音发布文案、话题标签与置顶评论' : '复制失败', ok ? 'ok' : 'error');
  });

  host.querySelector('#tri-btn-install-dy-jy')?.addEventListener('click', async () => {
    const out = await getRuntime().installJianyingDraft({
      zipUrl: jyUrl,
      zipPath: dy.jianying_zip_path || '',
      projectTitle: `抖音9x16_${activeCampaign?.title || '草稿'}`,
    });
    toast(out?.installed_dir ? `已直装至剪映: ${out.installed_dir}` : '已触发剪映草稿 .zip 下载', 'ok');
  });

  host.querySelector('#tri-btn-nle-dy')?.addEventListener('click', async (e) => {
    if (!activeCampaign?.id) {
      appCtx.goToView('omnicut');
      return;
    }
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = '导入 5 轨时间轴中...';
    try {
      const res = await api.nle.importSource({
        source_type: 'trinity_douyin',
        source_id: activeCampaign.id,
        target: 'douyin',
      });
      const proj = res.project || res;
      appCtx.goToView('omnicut', { project_id: proj?.id });
    } catch (err) {
      toast(`导入时间轴失败: ${err.message}`, 'error');
      btn.disabled = false;
      btn.textContent = '🎞️ 进入内置时间轴精剪 →';
    }
  });

  host.querySelector('#tri-btn-to-step4')?.addEventListener('click', () => {
    activeStep = 4;
    renderStepper();
    renderActiveStage();
  });

  host.querySelector('#tri-btn-gen-dy')?.addEventListener('click', async (e) => {
    if (!activeCampaign?.id) {
      toast('请先在第 ① 步立项', 'warn');
      activeStep = 1;
      renderStepper();
      renderActiveStage();
      return;
    }
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = '合成精良抖音短视频中...';
    try {
      await api.trinity.douyin(activeCampaign.id, { export_jianying: true });
      await selectCampaignById(activeCampaign.id);
      renderStepper();
      renderStage3Douyin(host);
      toast('精良抖音 9:16 短视频与剪映草稿已生成！', 'ok');
    } catch (err) {
      toast(`合成失败: ${err.message}`, 'error');
      btn.disabled = false;
      btn.textContent = '🎬 重新合成抖音成片';
    }
  });
}

/* =========================================================
   Stage ④: 📺 B站 16:9 分章节深度长视频
   ========================================================= */
function renderStage4Bilibili(host) {
  const { bili } = getCampaignParts();
  const videoUrl = toMediaUrl(bili.video_url || bili.mp4_url || bili.output_video_url || bili.video_path || '');
  const coverUrl = toMediaUrl(bili.cover_url || bili.cover_16x9_url || bili.cover_1146x717_url || '');
  const bccUrl = toMediaUrl(bili.bcc_url || bili.subtitle_bcc_url || bili.bcc_path || '');
  const srtUrl = toMediaUrl(bili.srt_url || bili.subtitle_srt_url || bili.srt_path || '');
  const jyUrl = toMediaUrl(bili.jianying_zip_url || bili.jianying_url || bili.jianying_zip_path || '');
  const chapters = normalizeArray(bili.chapters);

  const timelineText =
    bili.chapter_timeline_text ||
    bili.description_timeline ||
    bili.bilibili_intro ||
    chapters
      .map((c) => `${c.timestamp || c.time || c.mmss || '00:00'} ${c.title || c.heading || ''}`)
      .join('\n');

  host.innerHTML = `
    <div class="panel stack-md">
      <div class="deliverable-bar">
        <div>
          <div class="row-wrap" style="gap:6px;margin-bottom:3px;">
            <span class="badge badge-info">B站 16:9 分章节深度长视频</span>
            <span class="badge badge-mono">1280 × 720 · ${fmtDuration(bili.duration_sec || 90)} · ${chapters.length || 5} 大章节</span>
            <span class="badge badge-ok">顶部常驻章节导航条 + 图表/UP主PiP分屏 + .bcc 原生字幕</span>
          </div>
          <strong style="font-size:15px;font-family:var(--font-serif);">${esc(bili.title || activeCampaign?.title || 'B站 16:9 分章节深度长视频')}</strong>
        </div>

        <div class="btn-group">
          <select id="tri-bili-stage4-depth" class="select select-sm" style="width:142px;">
            <option value="standard">5章节标准版</option>
            <option value="deep_essay">6-8章节深潜版</option>
          </select>
          <button id="tri-btn-gen-bili" class="btn btn-sm btn-secondary" type="button">📺 ${videoUrl ? '重新渲染B站长视频' : '立即合成B站分章节长视频'}</button>
          <button id="tri-btn-nle-bili" class="btn btn-sm btn-primary" type="button">🎞️ 进入内置时间轴精剪 →</button>
          ${videoUrl ? `<a class="btn btn-sm btn-secondary" href="${safeUrl(videoUrl)}" download>⬇️ 下载 16:9 MP4</a>` : ''}
          ${bccUrl ? `<a class="btn btn-sm btn-secondary" href="${safeUrl(bccUrl)}" download>下载 .bcc B站字幕</a>` : ''}
          ${srtUrl ? `<a class="btn btn-sm btn-secondary" href="${safeUrl(srtUrl)}" download>下载 .srt</a>` : ''}
          ${
            jyUrl
              ? `
                <a class="btn btn-sm btn-ok" href="${safeUrl(jyUrl)}" download>✂️ 导出B站 16:9 剪映多轨草稿 (.zip)</a>
                <button id="tri-btn-install-bili-jy" class="btn btn-sm btn-secondary" type="button">🖥️ 直装剪映</button>
              `
              : ''
          }
        </div>
      </div>

      <!-- Widescreen 16:9 Bilibili Cinema Player + Clickable Chapter Seek Pills -->
      <div class="bili-player-box">
        <div class="cinema-meta">
          <span>📺 Bilibili 16:9 Widescreen Multi-Chapter Monitor（点击下方章节胶囊可直接跳播）</span>
          <span>阿泽 × 知夏 · 四种宽屏版式轮转 · 一键三连片尾</span>
        </div>
        ${
          videoUrl
            ? `<video id="tri-bili-video" controls preload="metadata" ${coverUrl ? `poster="${safeUrl(coverUrl)}"` : ''} src="${safeUrl(
                videoUrl
              )}"></video>`
            : `<div class="cinema-empty">点击上方「立即合成B站分章节长视频」生成带顶部常驻章节进度条、左图右结论分屏与 .bcc 字幕的 16:9 深度中长视频</div>`
        }
        ${
          chapters.length
            ? `
          <div id="tri-bili-chapter-pills" class="bili-chapter-bar" aria-label="B站章节跳播导航">
            ${chapters
              .map((ch, idx) => {
                const ts = ch.timestamp || ch.time || ch.mmss || '00:00';
                const sec = ch.start_sec !== undefined ? Number(ch.start_sec) : parseTimestampSec(ts);
                return `
                  <button type="button" class="bili-chapter-pill ${idx === 0 ? 'active' : ''}" data-seek-sec="${sec}">
                    <span class="mono" style="opacity:0.85;">${esc(ts)}</span>
                    <span>${esc(ch.title || `章节 ${idx + 1}`)}</span>
                  </button>
                `;
              })
              .join('')}
          </div>
        `
            : ''
        }
      </div>

      <!-- Below Player: 1146x717 Bilibili Cover + 00:00 Auto-Chapter Timeline Intro Copy -->
      <div class="grid-2">
        <div class="inner-tint stack-sm">
          <div class="row-between">
            <strong class="small">🖼️ B站官方 16:9 高点击封面 (1146 × 717)</strong>
            ${coverUrl ? `<a class="btn btn-xs btn-secondary" href="${safeUrl(coverUrl)}" download="bilibili_cover_1146x717.png">下载 B站封面</a>` : ''}
          </div>
          ${
            coverUrl
              ? `<img src="${safeUrl(coverUrl)}" alt="B站 1146×717 封面" style="width:100%;max-height:220px;object-fit:contain;border-radius:8px;border:1px solid var(--line-subtle);background:#15181e;" />`
              : `<div class="muted small" style="padding:32px;text-align:center;">封面待渲染</div>`
          }
        </div>

        <div class="inner-tint stack-sm">
          <div class="row-between">
            <div>
              <strong class="small">📋 B站播放器自动分段章节时间轴简介 (00:00 规范)</strong>
              <div class="muted small">直接粘贴到 B站投稿简介，播放器进度条将自动激活分段章节节点！</div>
            </div>
            <button id="tri-btn-copy-bili-intro" class="btn btn-xs btn-primary" type="button">📋 一键复制章节时间轴简介</button>
          </div>
          <pre class="scraped-preview mono" style="max-height:195px;margin:0;">${esc(
            timelineText || '00:00 序章：核心结论先行\n（生成后自动按实测音频毫秒对齐每章时间戳）'
          )}</pre>
        </div>
      </div>
    </div>
  `;

  // Clickable Chapter Pills -> seek videoEl.currentTime!
  const videoEl = host.querySelector('#tri-bili-video');
  host.querySelectorAll('[data-seek-sec]').forEach((pill) => {
    pill.addEventListener('click', () => {
      const sec = Number(pill.dataset.seekSec || 0);
      host.querySelectorAll('[data-seek-sec]').forEach((x) => x.classList.toggle('active', x === pill));
      if (videoEl) {
        videoEl.currentTime = sec;
        videoEl.play().catch(() => {});
      }
      toast(`已跳转至章节 ${pill.textContent.trim().slice(0, 24)}`, 'info', 1600);
    });
  });

  host.querySelector('#tri-btn-nle-bili')?.addEventListener('click', async (e) => {
    if (!activeCampaign?.id) {
      appCtx.goToView('omnicut');
      return;
    }
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = '导入 5 轨时间轴中...';
    try {
      const res = await api.nle.importSource({
        source_type: 'trinity_bilibili',
        source_id: activeCampaign.id,
        target: 'bilibili',
      });
      const proj = res.project || res;
      appCtx.goToView('omnicut', { project_id: proj?.id });
    } catch (err) {
      toast(`导入时间轴失败: ${err.message}`, 'error');
      btn.disabled = false;
      btn.textContent = '🎞️ 进入内置时间轴精剪 →';
    }
  });

  host.querySelector('#tri-btn-copy-bili-intro')?.addEventListener('click', async () => {
    const ok = await copyPlainText(timelineText);
    toast(ok ? '已复制 B站 00:00 自动分段章节时间轴简介！' : '复制失败', ok ? 'ok' : 'error');
  });

  host.querySelector('#tri-btn-install-bili-jy')?.addEventListener('click', async () => {
    const out = await getRuntime().installJianyingDraft({
      zipUrl: jyUrl,
      zipPath: bili.jianying_zip_path || '',
      projectTitle: `B站16x9长视频_${activeCampaign?.title || '草稿'}`,
    });
    toast(out?.installed_dir ? `已直装至剪映: ${out.installed_dir}` : '已触发 B站 16:9 剪映草稿 .zip 下载', 'ok');
  });

  host.querySelector('#tri-btn-gen-bili')?.addEventListener('click', async (e) => {
    if (!activeCampaign?.id) {
      toast('请先在第 ① 步立项', 'warn');
      activeStep = 1;
      renderStepper();
      renderActiveStage();
      return;
    }
    const btn = e.currentTarget;
    const depth_mode = host.querySelector('#tri-bili-stage4-depth').value;
    btn.disabled = true;
    btn.textContent = '渲染 B站 16:9 分章节长视频中...';
    try {
      await api.trinity.bilibiliLong(activeCampaign.id, {
        chapter_count: depth_mode === 'deep_essay' ? 6 : 5,
        depth_mode,
        export_jianying: true,
      });
      await selectCampaignById(activeCampaign.id);
      renderStepper();
      renderStage4Bilibili(host);
      toast('B站 16:9 分章节深度长视频、.bcc 字幕与剪映草稿已生成！', 'ok');
    } catch (err) {
      toast(`生成失败: ${err.message}`, 'error');
      btn.disabled = false;
      btn.textContent = '📺 重新渲染B站长视频';
    }
  });
}
