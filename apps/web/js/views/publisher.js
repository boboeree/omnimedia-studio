/**
 * View 07: 五端合规与发布中心 (5-Platform Compliance + Viral Title A/B CTR Predictor + Playwright Cookie & .zip Bundle)
 */

import { api } from '../api.js';
import { getState, asList } from '../store.js';
import {
  esc,
  safeUrl,
  toast,
  fmtDate,
  fmtBytes,
  renderEmpty,
  renderLoading,
  normalizeArray,
  normalizeObj,
  renderWorkflowFooter,
  bindWorkflowFooter,
  getRuntime,
} from '../ui.js';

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
let selectedPublishTitle = '';
let abCandidates = [];

export async function mount(container, ctx, payload = null) {
  root = container;
  appCtx = ctx;
  root.innerHTML = `
    <div class="view-header">
      <div class="view-header-copy">
        <div class="view-kicker">07 · 5-Platform Compliance, Title A/B CTR & Playwright Hub</div>
        <h1>五端合规与发布中心</h1>
        <p class="view-lead">内置<strong>爆款标题 A/B 点击率预测评分器</strong>，一键质检并修复公众号、小红书、抖音、视频号（严格 6–16 字短标题）、B站（16:9 派生 + 分区 + <code>00:00</code> 章节）规范与违禁词，导出五端全量 <code>.zip</code> 发布包。</p>
      </div>
      <div class="btn-group">
        <button id="pub-btn-validate" class="btn btn-secondary" type="button">合规体检</button>
        <button id="pub-btn-autofix" class="btn btn-secondary" type="button">一键修复与画幅派生</button>
        <button id="pub-btn-execute" class="btn btn-primary" type="button">五端打包并生成发布任务</button>
      </div>
    </div>

    <!-- Asset Bindings & Channels Short Title -->
    <div class="panel mb-md stack-sm">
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
      <div class="field">
        <label class="field-label">
          <span>五端主分发标题（可在下方 A/B 评分器一键优选填入）</span>
          <span class="muted small mono" id="pub-main-title-len"></span>
        </label>
        <input id="pub-main-title" class="input input-sm" placeholder="分发主标题（留空则自动读取所绑定的视频或文章标题）" />
      </div>
      <div id="pub-bundle-banner" class="inner-tint hidden row-between"></div>
    </div>

    <!-- NEW v3: Viral Title A/B CTR & Hook Virality Scorer -->
    <div id="pub-ab-panel" class="panel mb-md stack-sm">
      <div class="panel-head panel-head-plain">
        <div>
          <h2 class="panel-title">🎯 爆款标题 A/B 点击率预测评分器</h2>
          <p class="panel-sub">综合好奇心缺口、数字具体度、读者情绪共鸣、平台字数安全线与反标题党广告法合规五维打分。</p>
        </div>
        <div class="btn-group">
          <button id="pub-btn-toggle-custom-ab" class="btn btn-xs btn-ghost" type="button">手动输入多标题对比</button>
          <button id="pub-btn-ab-gen" class="btn btn-sm btn-primary" type="button">⚡ 一键生成 4 类高点击 A/B 标题</button>
        </div>
      </div>

      <div id="pub-ab-custom-box" class="inner-tint stack-sm hidden">
        <textarea id="pub-ab-custom-input" class="textarea" style="min-height:72px;" placeholder="每行输入一个候选标题（2–5 个），点击下方按钮对比点击率预期与违禁词风险..."></textarea>
        <div class="row-end">
          <button id="pub-btn-ab-score" class="btn btn-xs btn-ok" type="button">执行多标题 A/B 对比评分</button>
        </div>
      </div>

      <div id="pub-ab-results">${renderEmpty('尚未运行标题 A/B 预测', '点击右上角「⚡ 一键生成 4 类高点击 A/B 标题」自动为当前稿件生成悬念反常识、数字账单、身份痛点与对比实测四类标题并排序。')}</div>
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

    <div id="pub-workflow-footer"></div>
  `;

  root.querySelector('#pub-btn-validate').addEventListener('click', handleValidate);
  root.querySelector('#pub-btn-autofix').addEventListener('click', handleAutofix);
  root.querySelector('#pub-btn-execute').addEventListener('click', handleExecute);
  root.querySelector('#pub-btn-reload-jobs').addEventListener('click', loadJobs);
  root.querySelector('#pub-channels-short-title').addEventListener('input', updateShortTitleCounter);
  root.querySelector('#pub-main-title').addEventListener('input', (e) => {
    selectedPublishTitle = e.target.value.trim();
    root.querySelector('#pub-main-title-len').textContent = selectedPublishTitle ? `${[...selectedPublishTitle].length} 字` : '';
  });
  root.querySelector('#pub-article-select').addEventListener('change', (e) => {
    selectedArticleId = Number(e.target.value || 0);
    syncDefaultTitles();
  });
  root.querySelector('#pub-video-select').addEventListener('change', (e) => {
    selectedVideoId = Number(e.target.value || 0);
    syncDefaultTitles();
  });

  // A/B Scorer events
  root.querySelector('#pub-btn-toggle-custom-ab').addEventListener('click', () => {
    root.querySelector('#pub-ab-custom-box').classList.toggle('hidden');
  });
  root.querySelector('#pub-btn-ab-gen').addEventListener('click', handleGenerateAbTitles);
  root.querySelector('#pub-btn-ab-score').addEventListener('click', handleScoreCustomTitles);

  renderFooter();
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
  syncDefaultTitles();
  if (payload.focusAb) {
    root.querySelector('#pub-ab-panel')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

function renderFooter() {
  const wfActions = [
    { label: '📅 将本次发布登记到内容日历', view: 'calendar' },
    { label: '⚡ 开启下一期全自动创作 →', view: 'autopilot', primary: true },
  ];
  const host = root.querySelector('#pub-workflow-footer');
  host.innerHTML = renderWorkflowFooter({
    step: 'STEP 07 · PUBLISH',
    copy: '五端合规打包完成后，解压 ZIP 即可获得五端适配封面、画幅成片、内联 HTML 及 Playwright 一键上传脚本。',
    actions: wfActions,
  });
  bindWorkflowFooter(host, appCtx, wfActions);
}

function toCompliantShortTitle(raw) {
  const cleaned = String(raw || '').replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, '');
  if ([...cleaned].length >= 6) return [...cleaned].slice(0, 14).join('');
  return `${cleaned}深度实测解读`.slice(0, 14);
}

function syncDefaultTitles() {
  const art = articles.find((a) => Number(a.id) === Number(selectedArticleId));
  const vid = videos.find((v) => Number(v.id) === Number(selectedVideoId));
  const refTitle = vid?.title || art?.title || getState().activeTopic || 'AI热点速览精粹';

  const mainInp = root.querySelector('#pub-main-title');
  if (mainInp && !selectedPublishTitle) {
    mainInp.value = refTitle;
    root.querySelector('#pub-main-title-len').textContent = `${[...refTitle].length} 字`;
  }

  const stInput = root.querySelector('#pub-channels-short-title');
  if (stInput && !stInput.value) {
    stInput.value = toCompliantShortTitle(refTitle);
  }
  updateShortTitleCounter();
}

function updateShortTitleCounter() {
  const val = root.querySelector('#pub-channels-short-title').value.trim();
  const len = [...val].length;
  const ok = len >= 6 && len <= 16 && !/[!?！？。，,、；;：:]/.test(val);
  const el = root.querySelector('#pub-short-title-counter');
  el.textContent = `${len} / 6–16${ok ? ' 合规' : ''}`;
  el.className = `char-counter ${ok ? 'ok' : 'bad'}`;
}

/* ---------------- Title A/B CTR Predictor ---------------- */
async function handleGenerateAbTitles(e) {
  const btn = e.currentTarget;
  const art = articles.find((a) => Number(a.id) === Number(selectedArticleId));
  const vid = videos.find((v) => Number(v.id) === Number(selectedVideoId));
  const topic =
    root.querySelector('#pub-main-title').value.trim() ||
    vid?.title ||
    art?.title ||
    getState().activeTopic ||
    '开源大模型降价潮下，内容团队如何构建高信噪比 AI 工作流';

  btn.disabled = true;
  btn.textContent = '测算 4 类爆款标题 CTR 中...';
  try {
    const res = await api.publish.generateAbTitles({
      topic,
      article_id: selectedArticleId || undefined,
      video_id: selectedVideoId || undefined,
    });
    abCandidates = asList(res, ['candidates', 'variants', 'titles', 'items', 'data']);
    renderAbCandidates();
    toast('已生成 4 类高点击率备选标题并完成 CTR 评分', 'ok');
  } catch (err) {
    toast(`生成 A/B 标题失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '⚡ 一键生成 4 类高点击 A/B 标题';
  }
}

async function handleScoreCustomTitles(e) {
  const raw = root.querySelector('#pub-ab-custom-input').value;
  const titles = raw.split('\n').map((s) => s.trim()).filter(Boolean);
  if (titles.length < 2) {
    toast('请至少输入 2 行候选标题进行 A/B 对比', 'warn');
    return;
  }
  const btn = e.currentTarget;
  btn.disabled = true;
  try {
    const res = await api.publish.scoreAbTitles({ titles });
    abCandidates = asList(res, ['candidates', 'results', 'titles', 'items', 'data']);
    renderAbCandidates();
    toast('自定义标题 A/B 评分完成', 'ok');
  } catch (err) {
    toast(`评分失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
  }
}

function renderAbCandidates() {
  const box = root.querySelector('#pub-ab-results');
  if (!box) return;
  if (!abCandidates.length) {
    box.innerHTML = renderEmpty('暂无候选标题评分结果');
    return;
  }

  const sorted = [...abCandidates].sort(
    (a, b) => Number(b.ctr_score ?? b.score ?? b.total_score ?? 0) - Number(a.ctr_score ?? a.score ?? a.total_score ?? 0)
  );

  box.innerHTML = sorted
    .map((item, idx) => {
      const title = item.title || item.text || '';
      const score = Math.round(Number(item.ctr_score ?? item.score ?? item.total_score ?? 82));
      const styleLabel = item.archetype || item.style || item.category || `方案 ${String.fromCharCode(65 + idx)}`;
      const dims = normalizeObj(item.dimensions || item.breakdown || item.metrics);
      const isTop = idx === 0;

      const dimBadges = [
        dims.curiosity !== undefined ? `好奇心 ${dims.curiosity}` : null,
        dims.specificity !== undefined ? `具体度 ${dims.specificity}` : null,
        dims.emotional_resonance !== undefined || dims.emotion !== undefined
          ? `共鸣 ${dims.emotional_resonance ?? dims.emotion}`
          : null,
        dims.platform_length_safety !== undefined || dims.length_safety !== undefined || dims.safety !== undefined
          ? `字数安全 ${dims.platform_length_safety ?? dims.length_safety ?? dims.safety}`
          : null,
        dims.anti_clickbait_compliance !== undefined || dims.compliance !== undefined
          ? `合规 ${dims.anti_clickbait_compliance ?? dims.compliance}`
          : null,
      ].filter(Boolean);

      return `
        <div class="ab-row">
          <div class="ab-score-pill ${score >= 85 || isTop ? 'high' : ''}">
            <strong style="font-size:17px;line-height:1.1;">${score}</strong>
            <span style="font-size:9.5px;">CTR分</span>
          </div>

          <div class="stack-sm" style="gap:5px;">
            <div class="row-wrap" style="gap:6px;">
              ${isTop ? '<span class="badge badge-ok">冠军首选</span>' : ''}
              <span class="badge badge-accent">${esc(styleLabel)}</span>
              <strong style="font-size:13.5px;">${esc(title)}</strong>
            </div>
            <div class="row-wrap" style="gap:8px;">
              <div class="ctr-meter"><div class="ctr-meter-fill ${score >= 85 ? 'ok' : ''}" style="width:${Math.min(100, score)}%;"></div></div>
              <span class="muted small mono">${[...title].length} 字</span>
              ${dimBadges.map((d) => `<span class="muted small mono">${esc(d)}</span>`).join(' · ')}
              ${item.reason || item.note ? `<span class="muted small">${esc(item.reason || item.note)}</span>` : ''}
            </div>
          </div>

          <button type="button" class="btn btn-xs ${isTop ? 'btn-primary' : 'btn-secondary'}" data-apply-ab-title="${esc(title)}">一键采用</button>
        </div>
      `;
    })
    .join('');

  box.querySelectorAll('[data-apply-ab-title]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const chosen = btn.dataset.applyAbTitle;
      selectedPublishTitle = chosen;
      root.querySelector('#pub-main-title').value = chosen;
      root.querySelector('#pub-main-title-len').textContent = `${[...chosen].length} 字`;
      root.querySelector('#pub-channels-short-title').value = toCompliantShortTitle(chosen);
      updateShortTitleCounter();
      toast(`已采用高点击标题并同步修正视频号短标题`, 'ok');
    });
  });
}

/* ---------------- Core 5-Platform Compliance & Publisher ---------------- */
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
  accList.forEach((a) => {
    accountsMap[a.platform] = a;
  });

  const artSel = root.querySelector('#pub-article-select');
  artSel.innerHTML =
    `<option value="0">不绑定图文</option>` +
    articles.map((a) => `<option value="${a.id}">#${a.id} ${esc(a.title || '未命名文章')}</option>`).join('');
  const vidSel = root.querySelector('#pub-video-select');
  vidSel.innerHTML =
    `<option value="0">不绑定视频</option>` +
    videos.map((v) => `<option value="${v.id}">#${v.id} ${esc(v.title || '未命名视频')} (${esc(v.aspect_ratio || '9:16')})</option>`).join('');

  if (!selectedArticleId) selectedArticleId = getState().activeArticleId || articles[0]?.id || 0;
  if (!selectedVideoId) selectedVideoId = getState().activeVideoId || videos[0]?.id || 0;
  artSel.value = String(selectedArticleId);
  vidSel.value = String(selectedVideoId);

  syncDefaultTitles();
}

function buildPayloads() {
  const shortTitle = root.querySelector('#pub-channels-short-title').value.trim();
  const art = articles.find((a) => Number(a.id) === Number(selectedArticleId));
  const vid = videos.find((v) => Number(v.id) === Number(selectedVideoId));
  const manualMain = root.querySelector('#pub-main-title')?.value.trim();
  const baseTitle = manualMain || selectedPublishTitle || vid?.title || art?.title || 'AI 前沿观察';
  return {
    wechat_channels: { short_title: shortTitle },
    bilibili: { title: baseTitle, partition_tid: 231, tags: ['AI', '科技', '效率工具'] },
    xiaohongshu: { title: [...baseTitle].slice(0, 20).join('') },
    douyin: { title: baseTitle, hashtags: ['AI工具', '科技热点', '效率提升'] },
    wechat_mp: { title: manualMain || art?.title || baseTitle },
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

        ${
          checks.length || issues.length
            ? `
          <ul class="check-list">
            ${checks
              .slice(0, 4)
              .map((c) => `<li class="${c.passed !== false ? 'pass' : 'fail'}">${esc(c.label || c.message || c)}</li>`)
              .join('')}
            ${issues
              .slice(0, 4)
              .map((e) => `<li class="fail">${esc(typeof e === 'string' ? e : e.message || e.detail || JSON.stringify(e))}</li>`)
              .join('')}
          </ul>
        `
            : ''
        }

        <div class="inner-section stack-sm" style="margin-top:auto;padding-top:10px;">
          <div class="row-between">
            <span class="small muted">Playwright Cookie</span>
            <span class="badge ${hasCookie ? 'badge-ok' : 'badge-warn'}">${
              hasCookie ? (acc.cookie_status === 'valid' ? '已校验' : '已上传') : '未配置'
            }</span>
          </div>
          <div class="row-wrap" style="gap:5px;">
            <button type="button" class="btn btn-xs btn-primary" data-cookie-login="${p.key}" title="在 Electron 桌面端唤起内置持久化浏览器扫码自动提取 Cookie">🖥️ 扫码提取</button>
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

  grid.querySelectorAll('[data-cookie-login]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const plat = btn.dataset.cookieLogin;
      try {
        const out = await getRuntime().openCreatorLogin(plat);
        if (out && out.fallback) {
          toast(`Web 模式下请点击「上传 JSON」导入 Playwright Cookie；在 Electron 桌面端可一键弹出内置浏览器扫码自动提取`, 'info', 4600);
        } else {
          toast(`已保存 ${plat} 登录态 Cookie（含 Playwright JSON 与 yt-dlp cookies.txt）`, 'ok');
          await loadSourcesAndAccounts();
          renderPlatformCards();
        }
      } catch (err) {
        toast(`扫码提取 Cookie 失败: ${err.message}`, 'error');
      }
    });
  });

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
    raw.forEach((r) => {
      if (r.platform) map[r.platform] = r;
    });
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
    const fixedShort =
      res.payloads?.wechat_channels?.short_title || normalizeObj(res.fixed_payloads).wechat_channels?.short_title;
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
          <span class="muted small mono">（含 cli_upload.py / publish_manifest.json / 5 端媒体 · ${fmtBytes(
            res.bundle_size_bytes || 0
          )}）</span>
        </div>
        <div class="btn-group">
          <a class="btn btn-sm btn-ok" href="${safeUrl(res.bundle_url)}" download>下载 .zip 发布包</a>
          <button id="pub-btn-reveal-bundle" type="button" class="btn btn-sm btn-secondary">📂 在本地文件夹显示</button>
        </div>
      `;
      banner.querySelector('#pub-btn-reveal-bundle')?.addEventListener('click', () => {
        getRuntime().revealFile(res.bundle_path || res.bundle_url);
      });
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
            ${jobs
              .map(
                (j) => `
              <tr>
                <td class="col-idx mono muted">${j.id}</td>
                <td><span class="badge">${esc(j.platform || 'all')}</span></td>
                <td><span class="badge ${
                  j.status === 'passed' || j.status === 'completed' || j.status === 'packaged' ? 'badge-ok' : 'badge-warn'
                }">${esc(j.status || 'done')}</span></td>
                <td>${esc(j.title || j.message || '五端发布任务')}</td>
                <td class="mono small muted">${fmtDate(j.created_at)}</td>
                <td>${
                  j.bundle_url
                    ? `<a class="btn btn-xs btn-secondary" href="${safeUrl(j.bundle_url)}" download>ZIP</a>`
                    : '—'
                }</td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  } catch (err) {
    box.innerHTML = renderEmpty('加载发布记录失败', err.message);
  }
}
