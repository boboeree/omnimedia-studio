/**
 * View 07: 五端合规与 Playwright 发布中心
 * 5 platform cards: wechat_mp | xiaohongshu | douyin | wechat_channels (strict 6-16 char short title) | bilibili (16:9 + partition + tags + 00:00)
 * One-click auto-fix & aspect transcode | Playwright Cookie upload/check | 5-platform publish & .zip download | History table.
 */

import { api } from '../api.js';
import { getState, asList } from '../store.js';
import { esc, safeUrl, toast, fmtDate, fmtBytes, renderEmpty, renderLoading, normalizeArray, normalizeObj } from '../ui.js';

const PLATFORM_META = [
  { key: 'wechat_mp', label: '微信公众号', desc: '内联 CSS · 无脚本 · 900×383 首图' },
  { key: 'xiaohongshu', label: '小红书', desc: '标题 ≤20 字 · 3:4 图文组图' },
  { key: 'douyin', label: '抖音', desc: '9:16 竖屏 · 3–5 话题标签' },
  { key: 'wechat_channels', label: '微信视频号', desc: '严格 6–16 字短标题（禁特殊标点）' },
  { key: 'bilibili', label: 'B站', desc: '16:9 横屏 · 分区 TID · 3–10 标签 · 00:00 章节' },
];

let root = null;
let appCtx = null;
let articles = [];
let videos = [];
let accountsMap = {};
let lastReports = {};
let selectedArticleId = 0;
let selectedVideoId = 0;

export async function mount(container, ctx, payload = null) {
  root = container;
  appCtx = ctx;
  root.innerHTML = `
    <div class="view-header">
      <div class="view-header-copy">
        <div class="view-kicker">07 · 5-Platform Compliance & Playwright Hub</div>
        <h1>五端合规与发布中心</h1>
        <p class="view-lead">一键质检并自动修复公众号、小红书、抖音、视频号（严格 6–16 字短标题）、B站（16:9 横屏派生 + 分区 + <code>00:00</code> 章节）规范与广告法违禁词；支持 Playwright Cookie 管理与五端全量 <code>.zip</code> 发布包导出。</p>
      </div>
      <div class="btn-group">
        <button id="pub-btn-validate" class="btn btn-secondary" type="button">合规体检</button>
        <button id="pub-btn-autofix" class="btn btn-secondary" type="button">一键修复与画幅派生</button>
        <button id="pub-btn-execute" class="btn btn-primary" type="button">五端打包并生成发布任务</button>
      </div>
    </div>

    <!-- Asset Bindings & Channels Short Title -->
    <div class="panel mb-md">
      <div class="grid-3">
        <div class="field">
          <label class="field-label">绑定图文稿（公众号 / 小红书）</label>
          <select id="pub-article-select" class="select select-sm"></select>
        </div>
        <div class="field">
          <label class="field-label">绑定视频工程（抖音 / 视频号 / B站）</label>
          <select id="pub-video-select" class="select select-sm"></select>
        </div>
        <div class="field">
          <label class="field-label">
            <span>视频号短标题（6–16 字）</span>
            <span id="pub-short-title-counter" class="char-counter bad">0 / 6–16</span>
          </label>
          <input id="pub-channels-short-title" class="input input-sm" maxlength="24" placeholder="不含特殊标点的精炼短标题" />
        </div>
      </div>
      <div id="pub-bundle-banner" class="inner-tint mt-md hidden row-between"></div>
    </div>

    <!-- 5 Platform Compliance & Cookie Cards -->
    <div id="pub-platform-cards" class="platform-cards-grid mb-md">${renderLoading('加载五端平台规范与账号状态...')}</div>

    <!-- Publish History Table -->
    <div class="panel stack-sm">
      <div class="panel-head panel-head-plain">
        <h2 class="panel-title">发布与打包历史记录 (publish_jobs)</h2>
        <button id="pub-btn-reload-jobs" class="btn btn-xs btn-ghost" type="button">刷新</button>
      </div>
      <div id="pub-jobs-table">${renderLoading('加载历史记录...')}</div>
    </div>
  `;

  root.querySelector('#pub-btn-validate').addEventListener('click', handleValidate);
  root.querySelector('#pub-btn-autofix').addEventListener('click', handleAutofix);
  root.querySelector('#pub-btn-execute').addEventListener('click', handleExecute);
  root.querySelector('#pub-btn-reload-jobs').addEventListener('click', loadJobs);
  root.querySelector('#pub-channels-short-title').addEventListener('input', updateShortTitleCounter);
  root.querySelector('#pub-article-select').addEventListener('change', (e) => { selectedArticleId = Number(e.target.value || 0); });
  root.querySelector('#pub-video-select').addEventListener('change', (e) => { selectedVideoId = Number(e.target.value || 0); });

  await loadSourcesAndAccounts();
  if (payload) applyPayload(payload);
  renderPlatformCards();
  await loadJobs();
}

export async function onActivate(ctx, payload = null) {
  await loadSourcesAndAccounts();
  if (payload) applyPayload(payload);
  renderPlatformCards();
  await loadJobs();
}

function applyPayload(payload) {
  if (payload.article_id) {
    selectedArticleId = Number(payload.article_id);
    root.querySelector('#pub-article-select').value = String(selectedArticleId);
  }
  if (payload.video_id) {
    selectedVideoId = Number(payload.video_id);
    root.querySelector('#pub-video-select').value = String(selectedVideoId);
  }
}

function updateShortTitleCounter() {
  const val = root.querySelector('#pub-channels-short-title').value.trim();
  const len = [...val].length;
  const ok = len >= 6 && len <= 16 && !/[!?！？。，,、；;：:]/.test(val);
  const el = root.querySelector('#pub-short-title-counter');
  el.textContent = `${len} / 6–16${ok ? ' 合规' : ''}`;
  el.className = `char-counter ${ok ? 'ok' : 'bad'}`;
}

async function loadSourcesAndAccounts() {
  const [aRes, vRes, accRes] = await Promise.all([
    api.editorial.articles(40).catch(() => []),
    api.video.projects(40).catch(() => []),
    api.publish.accounts().catch(() => []),
  ]);
  articles = asList(aRes, ['articles', 'items', 'data']);
  videos = asList(vRes, ['projects', 'items', 'data']);
  const accList = asList(accRes, ['accounts', 'items', 'data']);
  accountsMap = {};
  accList.forEach((a) => { accountsMap[a.platform] = a; });

  const artSel = root.querySelector('#pub-article-select');
  artSel.innerHTML = `<option value="0">不绑定图文</option>` + articles.map((a) => `<option value="${a.id}">#${a.id} ${esc(a.title || '未命名文章')}</option>`).join('');
  const vidSel = root.querySelector('#pub-video-select');
  vidSel.innerHTML = `<option value="0">不绑定视频</option>` + videos.map((v) => `<option value="${v.id}">#${v.id} ${esc(v.title || '未命名视频')} (${esc(v.aspect_ratio || '9:16')})</option>`).join('');

  if (!selectedArticleId) selectedArticleId = getState().activeArticleId || articles[0]?.id || 0;
  if (!selectedVideoId) selectedVideoId = getState().activeVideoId || videos[0]?.id || 0;
  artSel.value = String(selectedArticleId);
  vidSel.value = String(selectedVideoId);

  const stInput = root.querySelector('#pub-channels-short-title');
  if (!stInput.value) {
    const refTitle = (videos.find((v) => v.id === selectedVideoId)?.title || articles.find((a) => a.id === selectedArticleId)?.title || 'AI热点速览精粹');
    stInput.value = refTitle.replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, '').slice(0, 14);
  }
  updateShortTitleCounter();
}

function buildPayloads() {
  const shortTitle = root.querySelector('#pub-channels-short-title').value.trim();
  const art = articles.find((a) => Number(a.id) === Number(selectedArticleId));
  const vid = videos.find((v) => Number(v.id) === Number(selectedVideoId));
  const baseTitle = vid?.title || art?.title || 'AI 前沿观察';
  return {
    wechat_channels: { short_title: shortTitle },
    bilibili: { title: baseTitle, partition_tid: 231, tags: ['AI', '科技', '效率工具'] },
    xiaohongshu: { title: baseTitle.slice(0, 20) },
    douyin: { title: baseTitle, hashtags: ['AI工具', '科技热点', '效率提升'] },
    wechat_mp: { title: art?.title || baseTitle },
  };
}

function renderPlatformCards() {
  const grid = root.querySelector('#pub-platform-cards');
  grid.innerHTML = PLATFORM_META.map((p) => {
    const acc = accountsMap[p.key] || {};
    const rep = lastReports[p.key] || {};
    const passed = rep.passed ?? rep.ok;
    const issues = normalizeArray(rep.errors || rep.issues);
    const checks = normalizeArray(rep.checks);
    const statusCls = passed === true ? 'ok' : passed === false ? 'fail' : '';
    const hasCookie = Boolean(acc.has_cookie || acc.cookie_status === 'valid');

    return `
      <div class="platform-card ${statusCls}">
        <div class="row-between">
          <div>
            <strong style="font-size:14.5px;">${esc(p.label)}</strong>
            <div class="muted small mono">${esc(p.key)}</div>
          </div>
          <span class="badge ${passed === true ? 'badge-ok' : passed === false ? 'badge-danger' : ''}">
            ${passed === true ? '合规通过' : passed === false ? `${issues.length || 1} 项待修` : '待体检'}
          </span>
        </div>
        <div class="muted small">${esc(p.desc)}</div>

        ${checks.length || issues.length ? `
          <ul class="check-list">
            ${checks.slice(0, 4).map((c) => `<li class="${c.passed !== false ? 'pass' : 'fail'}">${esc(c.label || c.message || c)}</li>`).join('')}
            ${issues.slice(0, 4).map((e) => `<li class="fail">${esc(typeof e === 'string' ? e : (e.message || e.detail || JSON.stringify(e)))}</li>`).join('')}
          </ul>
        ` : ''}

        <div class="inner-section stack-sm" style="margin-top:auto;padding-top:10px;">
          <div class="row-between">
            <span class="small muted">Playwright Cookie</span>
            <span class="badge ${hasCookie ? 'badge-ok' : 'badge-warn'}">${hasCookie ? (acc.cookie_status === 'valid' ? '已校验' : '已上传') : '未配置'}</span>
          </div>
          <div class="row-wrap" style="gap:5px;">
            <label class="btn btn-xs btn-secondary" style="cursor:pointer;">
              上传 JSON
              <input type="file" accept=".json,application/json" class="hidden" data-cookie-upload="${p.key}" />
            </label>
            <button type="button" class="btn btn-xs btn-ghost" data-cookie-check="${p.key}">校验状态</button>
          </div>
        </div>
      </div>
    `;
  }).join('');

  grid.querySelectorAll('[data-cookie-upload]').forEach((inp) => {
    inp.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      const plat = inp.dataset.cookieUpload;
      if (!file) return;
      try {
        await api.publish.uploadCookieFile(plat, file);
        toast(`已上传 ${plat} Cookie`, 'ok');
        await loadSourcesAndAccounts();
        renderPlatformCards();
      } catch (err) {
        toast(`上传 Cookie 失败: ${err.message}`, 'error');
      } finally {
        e.target.value = '';
      }
    });
  });

  grid.querySelectorAll('[data-cookie-check]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const plat = btn.dataset.cookieCheck;
      try {
        const res = await api.publish.checkAccount(plat);
        toast(`${plat} 状态: ${res.status || (res.valid ? '有效' : '未验证')}`, res.valid ? 'ok' : 'warn');
        await loadSourcesAndAccounts();
        renderPlatformCards();
      } catch (err) {
        toast(`校验失败: ${err.message}`, 'error');
      }
    });
  });
}

function normalizeReports(res) {
  const map = {};
  const raw = res.reports || res.results || res.platforms || res;
  if (Array.isArray(raw)) {
    raw.forEach((r) => { if (r.platform) map[r.platform] = r; });
  } else if (raw && typeof raw === 'object') {
    PLATFORM_META.forEach((p) => {
      if (raw[p.key]) map[p.key] = raw[p.key];
    });
  }
  return map;
}

async function handleValidate(e) {
  const btn = e.currentTarget;
  btn.disabled = true;
  try {
    const res = await api.publish.validate({
      article_id: selectedArticleId || undefined,
      video_id: selectedVideoId || undefined,
      platforms: PLATFORM_META.map((p) => p.key),
      payloads: buildPayloads(),
    });
    lastReports = normalizeReports(res);
    renderPlatformCards();
    toast(res.all_passed ? '五端全部通过合规体检！' : '体检完成，请查看红标修复项', res.all_passed ? 'ok' : 'warn');
  } catch (err) {
    toast(`体检失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
  }
}

async function handleAutofix(e) {
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.textContent = '自动修复与转码派生中...';
  try {
    const res = await api.publish.autofix({
      article_id: selectedArticleId || undefined,
      video_id: selectedVideoId || undefined,
      platforms: PLATFORM_META.map((p) => p.key),
      payloads: buildPayloads(),
    });
    lastReports = normalizeReports(res);
    const fixedShort = res.payloads?.wechat_channels?.short_title || normalizeObj(res.fixed_payloads).wechat_channels?.short_title;
    if (fixedShort) {
      root.querySelector('#pub-channels-short-title').value = fixedShort;
      updateShortTitleCounter();
    }
    renderPlatformCards();
    toast('已完成违禁词清洗、短标题修正与多画幅派生', 'ok');
  } catch (err) {
    toast(`自动修复失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '一键修复与画幅派生';
  }
}

async function handleExecute(e) {
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.textContent = '打包五端素材中...';
  try {
    const res = await api.publish.execute({
      article_id: selectedArticleId || undefined,
      video_id: selectedVideoId || undefined,
      platforms: PLATFORM_META.map((p) => p.key),
      payloads: buildPayloads(),
      auto_fix: true,
      live_mode: false,
    });
    lastReports = normalizeReports(res);
    renderPlatformCards();
    const banner = root.querySelector('#pub-bundle-banner');
    if (res.bundle_url) {
      banner.classList.remove('hidden');
      banner.innerHTML = `
        <div>
          <strong>五端全量发布包已就绪</strong>
          <span class="muted small mono">（含 cli_upload.py / publish_manifest.json / 5 端媒体 · ${fmtBytes(res.bundle_size_bytes || 0)}）</span>
        </div>
        <a class="btn btn-sm btn-ok" href="${safeUrl(res.bundle_url)}" download>下载 .zip 发布包</a>
      `;
    }
    toast('五端合规发布包已生成！', 'ok');
    await appCtx.refreshOverview();
    await loadJobs();
  } catch (err) {
    toast(`打包发布失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '五端打包并生成发布任务';
  }
}

async function loadJobs() {
  const box = root.querySelector('#pub-jobs-table');
  try {
    const res = await api.publish.jobs(40);
    const jobs = asList(res, ['jobs', 'items', 'data']);
    if (!jobs.length) {
      box.innerHTML = renderEmpty('暂无发布历史', '点击右上角「五端打包并生成发布任务」生成首个全量包。');
      return;
    }
    box.innerHTML = `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>#</th>
              <th>平台</th>
              <th>状态</th>
              <th>标题 / 说明</th>
              <th>时间</th>
              <th>下载</th>
            </tr>
          </thead>
          <tbody>
            ${jobs.map((j) => `
              <tr>
                <td class="mono muted">${j.id}</td>
                <td><span class="badge">${esc(j.platform || 'all')}</span></td>
                <td><span class="badge ${j.status === 'passed' || j.status === 'completed' || j.status === 'packaged' ? 'badge-ok' : 'badge-warn'}">${esc(j.status || 'done')}</span></td>
                <td>${esc(j.title || j.message || '五端发布任务')}</td>
                <td class="mono small muted">${fmtDate(j.created_at)}</td>
                <td>${j.bundle_url ? `<a class="btn btn-xs btn-secondary" href="${safeUrl(j.bundle_url)}" download>ZIP</a>` : '—'}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  } catch (err) {
    box.innerHTML = renderEmpty('加载发布记录失败', err.message);
  }
}
