/**
 * View 05: 公众号与小红书切片 (Editorial Studio + Visual Data Charts / SOP Flowchart / Quote Poster + 3:4 Card Slicer)
 */

import { api } from '../api.js';
import { getState, setState, asList } from '../store.js';
import {
  esc,
  safeUrl,
  toast,
  copyRichHtml,
  copyPlainText,
  renderEmpty,
  normalizeArray,
  normalizeObj,
  renderWorkflowFooter,
  bindWorkflowFooter,
} from '../ui.js';

const DEFAULT_THEMES = [
  { key: 'vermilion_editorial', label: '朱红社论', color: '#e34d1c' },
  { key: 'emerald_biz', label: '翠绿商业', color: '#1d8559' },
  { key: 'warm_essay', label: '暖纸随笔', color: '#9a6b3e' },
  { key: 'swiss_minimal', label: '瑞士极简', color: '#1b2028' },
  { key: 'midnight_tech', label: '深蓝科技', color: '#1e3a5f' },
  { key: 'ocean_brief', label: '海蓝简报', color: '#1e568d' },
  { key: 'bamboo_note', label: '竹青笔记', color: '#3b7a57' },
  { key: 'amber_journal', label: '琥珀周刊', color: '#b45309' },
];

let root = null;
let appCtx = null;
let themes = DEFAULT_THEMES;
let articles = [];
let activeArticle = null;
let activeRewriteTab = 'zhihu';
let activeChartMode = 'comparison';
let generatedCharts = [];

function sanitizePreviewHtml(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
}

function toMediaUrl(pathOrUrl) {
  const s = String(pathOrUrl || '').trim();
  if (!s) return '';
  if (s.startsWith('/media/') || s.startsWith('http://') || s.startsWith('https://')) return s;
  const idx = s.indexOf('/storage/');
  if (idx !== -1) return `/media/${s.slice(idx + '/storage/'.length)}`;
  if (s.startsWith('storage/')) return `/media/${s.slice('storage/'.length)}`;
  return s.startsWith('/') ? s : `/${s}`;
}

export async function mount(container, ctx, payload = null) {
  root = container;
  appCtx = ctx;
  root.innerHTML = `
    <div class="view-header">
      <div class="view-header-copy">
        <div class="view-kicker">05 · Editorial, Visual Charts & 3:4 Card Slicer</div>
        <h1>公众号与小红书切片</h1>
        <p class="view-lead">直接实装集成开源微信公众号排版核心 <code>@wenyan-md/core</code>（文颜 v3.0.14 · 橙心/青金石/少数派/物理猫等）+ Rust <code>css-inline</code> + <code>doocs/md</code> 级双排版内核（共 14 套 100% 内联 CSS 主题），支持一键插图与小红书 <code>3:4</code> 切片。</p>
      </div>
      <div class="btn-group">
        <button id="ed-btn-save" class="btn btn-secondary" type="button" disabled>保存草稿</button>
        <button id="ed-btn-copy-rich" class="btn btn-primary" type="button" disabled>一键复制微信富文本</button>
      </div>
    </div>

    <!-- Generator Bar -->
    <div class="panel mb-md">
      <form id="ed-gen-form" class="inline-form">
        <input id="ed-gen-topic" class="input" type="text" placeholder="输入创作选题，例如：OpenAI 最新推理模型给开发者带来哪些真变量" value="${esc(getState().activeTopic || '')}" required />
        <label class="toggle-pill" title="启用后，正文中的外部链接自动提取为文末 [1] 参考资料角标">
          <input id="ed-footnotes-toggle" type="checkbox" checked />
          <span>外链转文末参考角标</span>
        </label>
        <button id="ed-btn-generate" class="btn btn-primary" type="submit">启动 4 角色成稿</button>
      </form>
    </div>

    <div class="split-phone">
      <!-- Left: Editor, History, HKR, Themes, Visual Charts, Agent-Cast Log, 3:4 Cards, Rewrites -->
      <div class="stack-md">
        <!-- Saved Articles Selector -->
        <div class="panel panel-tight row-between">
          <div class="row" style="flex:1;min-width:0;">
            <span class="badge">草稿库</span>
            <select id="ed-article-select" class="select select-sm" style="max-width:360px;"></select>
          </div>
          <div class="btn-group">
            <button id="ed-btn-cover" class="btn btn-xs btn-secondary" type="button" disabled>生成 900×383 首图</button>
            <button id="ed-btn-hkr" class="btn btn-xs btn-secondary" type="button" disabled>重评 HKR</button>
            <button id="ed-btn-send-publish" class="btn btn-xs btn-ok" type="button" disabled>送去五端发布</button>
          </div>
        </div>

        <!-- HKR Score Card -->
        <div id="ed-hkr-panel" class="panel hidden"></div>

        <!-- 14 WeChat Inline CSS Themes (Wenyan OSS + doocs/md) -->
        <div class="panel stack-sm">
          <div class="row-between">
            <h2 class="panel-title">14 套微信公众号开源内联主题（文颜 Wenyan + doocs/md 双内核）</h2>
            <button id="ed-btn-rerender" class="btn btn-xs btn-secondary" type="button" disabled>重新排版预览</button>
          </div>
          <div id="ed-theme-swatches" class="theme-swatches"></div>
        </div>

        <!-- Markdown Editor -->
        <div class="panel stack-sm">
          <div class="grid-2">
            <div class="field">
              <label class="field-label">主标题</label>
              <input id="ed-title-input" class="input" placeholder="文章主标题" />
            </div>
            <div class="field">
              <label class="field-label">副标题 / 导语</label>
              <input id="ed-subtitle-input" class="input" placeholder="可选：导语或分享摘要" />
            </div>
          </div>
          <div class="field">
            <label class="field-label"><span>Markdown 正文</span><span id="ed-char-count" class="muted small mono">0 字</span></label>
            <textarea id="ed-md-area" class="textarea textarea-mono" style="min-height:250px;" placeholder="在上方启动 4 角色成稿，或在此直接撰写 Markdown..."></textarea>
          </div>
          <div id="ed-cover-preview" class="hidden"></div>
        </div>

        <!-- NEW v3: One-Click Visual Data Charts, SOP Flowchart & Golden Quote Poster -->
        <div id="ed-charts-panel" class="panel stack-sm">
          <div class="panel-head panel-head-plain">
            <div>
              <h2 class="panel-title">📊 一键生成数据对比图 · SOP 流程图 · 金句海报（直插正文）</h2>
              <p class="panel-sub">高分辨率中文字体渲染 PNG，点击「插入正文」即可嵌入微信长文并实时刷新右侧 375px 预览。</p>
            </div>
            <button id="ed-btn-auto-charts" class="btn btn-sm btn-primary" type="button" disabled>⚡ 自动配齐本文图表组</button>
          </div>

          <div class="subtabs" id="ed-chart-tabs" style="margin-bottom:8px;">
            <button class="subtab active" data-cmode="comparison" type="button">📊 数据对比柱状图</button>
            <button class="subtab" data-cmode="flowchart" type="button">🔀 SOP 步骤流程图</button>
            <button class="subtab" data-cmode="quote" type="button">❝ 3:4 金句分享海报</button>
            <button class="subtab" data-cmode="radar" type="button">🧭 多维能力雷达图</button>
          </div>

          <div id="ed-chart-form-box" class="inner-tint stack-sm"></div>
          <div id="ed-charts-gallery">${renderEmpty('尚未生成配套数据图', '点击右上角「⚡ 自动配齐本文图表组」或在上方分栏一键生成。')}</div>
        </div>

        <!-- agent-cast 4-role pipeline critique log -->
        <div id="ed-agent-log-panel" class="panel stack-sm hidden">
          <h2 class="panel-title">agent-cast 四角色创作与审校日志</h2>
          <div id="ed-agent-log-list" class="stack-sm"></div>
        </div>

        <!-- 3:4 Social Card Slicer -->
        <div class="panel stack-sm">
          <div class="panel-head panel-head-plain">
            <div>
              <h2 class="panel-title">一鱼多吃 · 小红书 / 小绿书 3:4 图文切片（1080×1440）</h2>
              <p class="panel-sub">自动按像素宽度换行排版，导出高清 PNG 组图供图文笔记直发。</p>
            </div>
            <button id="ed-btn-slice-cards" class="btn btn-sm btn-primary" type="button" disabled>一键切 3:4 组图</button>
          </div>
          <div id="ed-cards-gallery">${renderEmpty('尚未生成 3:4 图文切片', '选中文章后点击「一键切 3:4 组图」。')}</div>
        </div>

        <!-- Multi-Platform Rewrites -->
        <div class="panel stack-sm">
          <div class="panel-head panel-head-plain">
            <h2 class="panel-title">多平台原生改写（知乎 / 小红书 / 头条 / 微博）</h2>
            <button id="ed-btn-rewrite" class="btn btn-sm btn-secondary" type="button" disabled>一键生成四端改写</button>
          </div>
          <div class="subtabs" id="ed-rewrite-tabs" style="margin-bottom:10px;">
            <button class="subtab active" data-rw="zhihu" type="button">知乎长回答</button>
            <button class="subtab" data-rw="xiaohongshu" type="button">小红书笔记</button>
            <button class="subtab" data-rw="toutiao" type="button">今日头条</button>
            <button class="subtab" data-rw="weibo" type="button">微博长文</button>
          </div>
          <div id="ed-rewrite-content" class="scraped-preview" style="max-height:220px;">点击「一键生成四端改写」生成平台原生口吻版本。</div>
        </div>
      </div>

      <!-- Right: 375px Live Phone Preview -->
      <aside class="stack-sm">
        <div class="row-between">
          <strong style="font-size:12.5px;">公众号 375px 真机预览</strong>
          <span id="ed-active-theme-badge" class="badge badge-accent">朱红社论</span>
        </div>
        <div class="phone-shell">
          <div class="phone-notch">375 × 812</div>
          <div id="ed-phone-screen" class="phone-screen">
            <div style="color:#697280;font-size:13px;text-align:center;padding:80px 16px;">选择或生成一篇文章后，这里将实时呈现 100% 内联 CSS 微信公众号排版预览。</div>
          </div>
        </div>
        <button id="ed-btn-copy-md" class="btn btn-sm btn-secondary" type="button" style="width:100%;" disabled>复制纯 Markdown</button>
      </aside>
    </div>

    <div id="ed-workflow-footer"></div>
  `;

  await loadThemes();
  renderChartForm();
  renderFooter();
  bindEvents();
  await loadArticles();
  if (payload) await applyPayload(payload);
}

export async function onActivate(ctx, payload = null) {
  await loadArticles();
  if (payload) await applyPayload(payload);
}

async function applyPayload(payload) {
  if (payload.topic) root.querySelector('#ed-gen-topic').value = payload.topic;
  if (payload.article_id) {
    await selectArticleById(payload.article_id);
  }
  if (payload.focusCharts) {
    root.querySelector('#ed-charts-panel')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

function renderFooter() {
  const wfActions = [
    {
      label: '🎙️ 把本文转为双人对话播客 [阿泽×知夏]',
      onClick: () =>
        appCtx.goToView('video', {
          mode: 'podcast',
          article_id: activeArticle?.id,
          topic: activeArticle?.title || getState().activeTopic,
        }),
    },
    {
      label: '🎬 去多轨视频制片厂生成口播成片',
      onClick: () => appCtx.goToView('video', { mode: 'multitrack', topic: activeArticle?.title }),
    },
    {
      label: '🚀 送去五端合规与发布中心 →',
      primary: true,
      onClick: () => appCtx.goToView('publisher', activeArticle ? { article_id: activeArticle.id } : null),
    },
  ];
  const host = root.querySelector('#ed-workflow-footer');
  host.innerHTML = renderWorkflowFooter({
    step: 'STEP 05 · EDITORIAL',
    copy: '已完成公众号内联排版、图表插图与小红书 3:4 切片 → 下一步可一键转化为双人播客/短视频，或进入五端发布体检。',
    actions: wfActions,
  });
  bindWorkflowFooter(host, appCtx, wfActions);
}

async function loadThemes() {
  try {
    const res = await api.editorial.themes();
    const arr = asList(res, ['themes', 'items', 'data']);
    if (arr.length) {
      themes = arr.map((t) => ({
        key: t.key || t.id || t.name,
        label: t.label || t.title || t.display_name || t.key,
        color: t.accent || t.primary || t.color || '#e34d1c',
      }));
    }
  } catch {
    // keep default 8 themes
  }
  renderThemeSwatches();
}

function renderThemeSwatches(selectedKey = 'vermilion_editorial') {
  const box = root.querySelector('#ed-theme-swatches');
  box.innerHTML = themes
    .map(
      (t) => `
    <button type="button" class="theme-swatch-btn ${t.key === selectedKey ? 'active' : ''}" data-theme-key="${esc(t.key)}">
      <span class="swatch-dot" style="background:${esc(t.color)};"></span>
      <span class="truncate">${esc(t.label)}</span>
    </button>
  `
    )
    .join('');
  const activeMeta = themes.find((t) => t.key === selectedKey) || themes[0];
  root.querySelector('#ed-active-theme-badge').textContent = activeMeta?.label || selectedKey;

  box.querySelectorAll('.theme-swatch-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const key = btn.dataset.themeKey;
      renderThemeSwatches(key);
      if (activeArticle) {
        activeArticle.theme = key;
        await rerenderArticle(key);
      }
    });
  });
}

function bindEvents() {
  root.querySelector('#ed-gen-form').addEventListener('submit', handleGenerate);
  root.querySelector('#ed-article-select').addEventListener('change', (e) => {
    const id = Number(e.target.value);
    if (id) selectArticleById(id);
  });
  root.querySelector('#ed-btn-save').addEventListener('click', handleSave);
  root.querySelector('#ed-btn-rerender').addEventListener('click', () => rerenderArticle());
  root.querySelector('#ed-footnotes-toggle').addEventListener('change', () => {
    if (activeArticle) rerenderArticle();
  });
  root.querySelector('#ed-btn-copy-rich').addEventListener('click', handleCopyRich);
  root.querySelector('#ed-btn-copy-md').addEventListener('click', async () => {
    const ok = await copyPlainText(root.querySelector('#ed-md-area').value);
    toast(ok ? '已复制 Markdown 正文' : '复制失败', ok ? 'ok' : 'error');
  });
  root.querySelector('#ed-btn-cover').addEventListener('click', handleGenerateCover);
  root.querySelector('#ed-btn-hkr').addEventListener('click', handleEvalHkr);
  root.querySelector('#ed-btn-slice-cards').addEventListener('click', handleSliceCards);
  root.querySelector('#ed-btn-rewrite').addEventListener('click', handleRewrite);
  root.querySelector('#ed-btn-auto-charts').addEventListener('click', handleAutoCharts);
  root.querySelector('#ed-btn-send-publish').addEventListener('click', () => {
    if (activeArticle) appCtx.goToView('publisher', { article_id: activeArticle.id });
  });
  root.querySelector('#ed-md-area').addEventListener('input', (e) => {
    root.querySelector('#ed-char-count').textContent = `${e.target.value.length} 字`;
  });
  root.querySelectorAll('#ed-rewrite-tabs .subtab').forEach((tab) => {
    tab.addEventListener('click', () => {
      activeRewriteTab = tab.dataset.rw;
      root.querySelectorAll('#ed-rewrite-tabs .subtab').forEach((b) => b.classList.toggle('active', b.dataset.rw === activeRewriteTab));
      renderRewriteText();
    });
  });
  root.querySelectorAll('#ed-chart-tabs .subtab').forEach((tab) => {
    tab.addEventListener('click', () => {
      activeChartMode = tab.dataset.cmode;
      root.querySelectorAll('#ed-chart-tabs .subtab').forEach((b) => b.classList.toggle('active', b.dataset.cmode === activeChartMode));
      renderChartForm();
    });
  });
}

/* ---------------- Visual Data Charts, SOP Flowcharts & Quote Posters ---------------- */
function extractBestQuoteFromMd(md) {
  const lines = String(md || '').split('\n').map((s) => s.trim());
  const bq = lines.find((l) => l.startsWith('>') && l.length > 10);
  if (bq) return bq.replace(/^>\s*/, '').replace(/\*\*/g, '').slice(0, 110);
  const bold = String(md || '').match(/\*\*([^*]{12,90})\*\*/);
  if (bold) return bold[1];
  return (activeArticle?.title || '真正拉开差距的不是工具多寡，而是把复杂工作流沉淀为高信噪比闭环的能力。').slice(0, 100);
}

function extractH2StepsFromMd(md) {
  const matches = [...String(md || '').matchAll(/^##\s+(.+)$/gm)].map((m) => m[1].replace(/[*#`]/g, '').trim()).filter(Boolean);
  if (matches.length >= 3) return matches.slice(0, 5).join(' | ');
  return '一手信源抓取与降噪 | 多视角事实交叉审校 | 数据化深度长文排版 | 多轨成片与五端分发';
}

function renderChartForm() {
  const box = root.querySelector('#ed-chart-form-box');
  if (!box) return;
  const md = root.querySelector('#ed-md-area')?.value || activeArticle?.markdown_content || '';
  const artTitle = (root.querySelector('#ed-title-input')?.value || activeArticle?.title || 'AI 工作流效率实测').slice(0, 32);

  if (activeChartMode === 'comparison') {
    box.innerHTML = `
      <div class="grid-2">
        <div class="field">
          <label class="field-label">对比图标题</label>
          <input id="ch-comp-title" class="input input-sm" value="${esc(`${artTitle} · 关键指标对比`)}" />
        </div>
        <div class="field">
          <label class="field-label">维度标签（逗号分隔）</label>
          <input id="ch-comp-labels" class="input input-sm" value="选题调研(分),成稿排版(分),切片制片(分),五端适配(分)" />
        </div>
      </div>
      <div class="inline-form">
        <input id="ch-comp-a" class="input input-sm" value="90,120,150,60" placeholder="传统方式数值，如 90,120,150,60" />
        <input id="ch-comp-b" class="input input-sm" value="12,18,22,8" placeholder="新方案数值，如 12,18,22,8" />
        <button id="ch-btn-submit" type="button" class="btn btn-sm btn-ok">生成数据对比图</button>
      </div>
    `;
  } else if (activeChartMode === 'flowchart') {
    box.innerHTML = `
      <div class="field">
        <label class="field-label">SOP 流程图标题</label>
        <input id="ch-flow-title" class="input input-sm" value="${esc(`${artTitle} · 落地执行 SOP`)}" />
      </div>
      <div class="inline-form">
        <input id="ch-flow-steps" class="input input-sm" value="${esc(extractH2StepsFromMd(md))}" placeholder="用 | 分隔 3-5 个核心步骤" />
        <button id="ch-btn-submit" type="button" class="btn btn-sm btn-ok">生成 SOP 流程图</button>
      </div>
    `;
  } else if (activeChartMode === 'quote') {
    box.innerHTML = `
      <div class="field">
        <label class="field-label">海报核心金句（自动提取自文章引用块）</label>
        <textarea id="ch-quote-text" class="textarea" style="min-height:58px;">${esc(extractBestQuoteFromMd(md))}</textarea>
      </div>
      <div class="row-between">
        <input id="ch-quote-author" class="input input-sm" style="max-width:260px;" value="${esc(activeArticle?.author || '声浪工坊 · 深度精粹')}" placeholder="署名 / 出处" />
        <button id="ch-btn-submit" type="button" class="btn btn-sm btn-ok">生成 3:4 金句分享海报</button>
      </div>
    `;
  } else {
    box.innerHTML = `
      <div class="inline-form">
        <input id="ch-radar-title" class="input input-sm" value="${esc(`${artTitle} · 五维评估雷达`)}" />
        <input id="ch-radar-dims" class="input input-sm" value="信息密度,一手实证,原创度,情绪共鸣,行动价值" />
        <input id="ch-radar-vals" class="input input-sm" style="flex:0 1 160px;" value="88,85,94,82,90" />
        <button id="ch-btn-submit" type="button" class="btn btn-sm btn-ok">生成能力雷达图</button>
      </div>
    `;
  }

  box.querySelector('#ch-btn-submit')?.addEventListener('click', handleCreateSingleChart);
}

async function handleCreateSingleChart(e) {
  const btn = e.currentTarget;
  btn.disabled = true;
  const orig = btn.textContent;
  btn.textContent = '渲染高清 PNG 中...';
  try {
    let res = null;
    const article_id = activeArticle?.id || undefined;
    if (activeChartMode === 'comparison') {
      const title = root.querySelector('#ch-comp-title').value.trim();
      const labels = root.querySelector('#ch-comp-labels').value.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
      const series_a = root.querySelector('#ch-comp-a').value.split(/[,，]/).map((s) => Number(s.trim()) || 0);
      const series_b = root.querySelector('#ch-comp-b').value.split(/[,，]/).map((s) => Number(s.trim()) || 0);
      res = await api.charts.comparison({
        title,
        labels,
        series_a,
        series_b,
        series_a_name: '传统手工作业',
        series_b_name: 'AI 协同工作流',
        article_id,
      });
    } else if (activeChartMode === 'flowchart') {
      const title = root.querySelector('#ch-flow-title').value.trim();
      const steps = root.querySelector('#ch-flow-steps').value.split(/[|\n]/).map((s) => s.trim()).filter(Boolean);
      res = await api.charts.flowchart({ title, steps, article_id });
    } else if (activeChartMode === 'quote') {
      const quote = root.querySelector('#ch-quote-text').value.trim();
      const author = root.querySelector('#ch-quote-author').value.trim();
      res = await api.charts.quotePoster({
        quote,
        author,
        source_title: activeArticle?.title || '',
        article_id,
      });
    } else {
      const title = root.querySelector('#ch-radar-title').value.trim();
      const dimensions = root.querySelector('#ch-radar-dims').value.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
      const values = root.querySelector('#ch-radar-vals').value.split(/[,，]/).map((s) => Number(s.trim()) || 80);
      res = await api.charts.radar({ title, dimensions, values, article_id });
    }

    const item = res?.chart || res;
    if (item) {
      generatedCharts = [item, ...generatedCharts];
      renderChartsGallery();
      toast('高清图表已生成！点击「插入正文」即可嵌入微信长文', 'ok');
    }
  } catch (err) {
    toast(`生成图表失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = orig;
  }
}

async function handleAutoCharts(e) {
  if (!activeArticle) return;
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.textContent = '自动生成图表组中...';
  try {
    const res = await api.charts.autoForArticle(activeArticle.id);
    const list = asList(res, ['charts', 'items', 'data']);
    if (list.length) {
      generatedCharts = [...list, ...generatedCharts];
    } else if (res?.url || res?.image_url) {
      generatedCharts = [res, ...generatedCharts];
    }
    renderChartsGallery();
    toast(`已自动生成 ${list.length || 1} 张配套图表与海报`, 'ok');
  } catch (err) {
    toast(`自动配图失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '⚡ 自动配齐本文图表组';
  }
}

async function loadArticleCharts(articleId) {
  try {
    const res = await api.charts.list({ article_id: articleId });
    const list = asList(res, ['charts', 'items', 'data']);
    generatedCharts = list;
  } catch {
    generatedCharts = normalizeArray(activeArticle?.charts || activeArticle?.charts_json);
  }
  renderChartsGallery();
}

function renderChartsGallery() {
  const box = root.querySelector('#ed-charts-gallery');
  if (!box) return;
  if (!generatedCharts.length) {
    box.innerHTML = renderEmpty('尚未生成配套数据图', '点击「⚡ 自动配齐本文图表组」或使用上方 4 种图表生成器。');
    return;
  }

  box.innerHTML = `
    <div class="charts-gallery">
      ${generatedCharts
        .map((ch, idx) => {
          const url = toMediaUrl(typeof ch === 'string' ? ch : ch.url || ch.image_url || ch.media_url || ch.path);
          const title = (typeof ch === 'object' && (ch.title || ch.kind || ch.chart_type)) || `数据图 #${idx + 1}`;
          return `
            <div class="chart-tile">
              <img src="${safeUrl(url)}" alt="${esc(title)}" loading="lazy" />
              <div class="truncate small"><strong>${esc(title)}</strong></div>
              <div class="row-between">
                <button type="button" class="btn btn-xs btn-primary" data-insert-chart-url="${esc(url)}" data-insert-chart-title="${esc(title)}">➕ 插入正文</button>
                <a class="btn btn-xs btn-secondary" href="${safeUrl(url)}" download="chart_${idx + 1}.png">下载 PNG</a>
              </div>
            </div>
          `;
        })
        .join('')}
    </div>
  `;

  box.querySelectorAll('[data-insert-chart-url]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const url = btn.dataset.insertChartUrl;
      const title = btn.dataset.insertChartTitle || '核心数据图表';
      await insertChartIntoArticle(title, url);
    });
  });
}

async function insertChartIntoArticle(title, url) {
  const ta = root.querySelector('#ed-md-area');
  if (!ta) return;
  const snippet = `\n\n![${title}](${url})\n\n`;
  const cur = ta.value;

  if (document.activeElement === ta && typeof ta.selectionStart === 'number') {
    const start = ta.selectionStart;
    ta.value = cur.slice(0, start) + snippet + cur.slice(ta.selectionEnd);
  } else {
    // Smartly insert right after the first H2 paragraph or opening block
    const secondH2 = [...cur.matchAll(/^##\s+/gm)][1];
    if (secondH2 && typeof secondH2.index === 'number') {
      ta.value = cur.slice(0, secondH2.index) + snippet + cur.slice(secondH2.index);
    } else {
      ta.value = cur + snippet;
    }
  }
  root.querySelector('#ed-char-count').textContent = `${ta.value.length} 字`;

  if (activeArticle) {
    await handleSave();
    toast('图表已插入正文并同步刷新右侧 375px 微信预览！', 'ok');
  } else {
    toast('图表 Markdown 已插入编辑区', 'ok');
  }
}

/* ---------------- Core Editorial v2 Methods ---------------- */
async function loadArticles() {
  try {
    const res = await api.editorial.articles(40);
    articles = asList(res, ['articles', 'items', 'data']);
    const sel = root.querySelector('#ed-article-select');
    if (!articles.length) {
      sel.innerHTML = `<option value="">-- 暂无文章草稿 --</option>`;
      return;
    }
    sel.innerHTML = articles.map((a) => `<option value="${a.id}">#${a.id} ${esc(a.title || '未命名文章')}</option>`).join('');
    const targetId = activeArticle?.id || articles[0].id;
    sel.value = String(targetId);
    await selectArticleById(targetId);
  } catch (err) {
    toast(`加载文章列表失败: ${err.message}`, 'error');
  }
}

async function selectArticleById(id) {
  try {
    const res = await api.editorial.getArticle(id);
    const art = res.article || res;
    if (!art || !art.id) return;
    activeArticle = art;
    setState({ activeArticleId: art.id });
    const sel = root.querySelector('#ed-article-select');
    if (sel) sel.value = String(art.id);

    [
      '#ed-btn-save',
      '#ed-btn-copy-rich',
      '#ed-btn-copy-md',
      '#ed-btn-cover',
      '#ed-btn-hkr',
      '#ed-btn-rerender',
      '#ed-btn-slice-cards',
      '#ed-btn-rewrite',
      '#ed-btn-send-publish',
      '#ed-btn-auto-charts',
    ].forEach((s) => {
      const b = root.querySelector(s);
      if (b) b.disabled = false;
    });

    root.querySelector('#ed-title-input').value = art.title || '';
    root.querySelector('#ed-subtitle-input').value = art.subtitle || '';
    const md = art.markdown_content || art.content_md || '';
    root.querySelector('#ed-md-area').value = md;
    root.querySelector('#ed-char-count').textContent = `${md.length} 字`;
    if (art.link_footnotes_enabled !== undefined) {
      root.querySelector('#ed-footnotes-toggle').checked = Boolean(art.link_footnotes_enabled);
    }

    renderThemeSwatches(art.theme || art.wechat_theme || 'vermilion_editorial');

    const html = art.wechat_html || art.html_content || '';
    root.querySelector('#ed-phone-screen').innerHTML = html
      ? sanitizePreviewHtml(html)
      : `<div style="color:#697280;font-size:13px;padding:40px 12px;text-align:center;">点击「重新排版预览」编译 100% 内联 CSS 微信排版。</div>`;

    const coverBox = root.querySelector('#ed-cover-preview');
    const coverUrl = art.cover_url || art.cover_2p35_url || '';
    if (coverUrl) {
      coverBox.classList.remove('hidden');
      coverBox.innerHTML = `<div class="muted small mb-sm">微信标准首图 (900×383)</div><img src="${safeUrl(coverUrl)}" alt="文章首图" style="width:100%;max-width:460px;border-radius:8px;border:1px solid var(--line-subtle);" />`;
    } else {
      coverBox.classList.add('hidden');
    }

    renderChartForm();
    await loadArticleCharts(art.id);
    renderHkr(normalizeObj(art.hkr_score || art.hkr_json));
    renderAgentLog(normalizeArray(art.agent_cast_log || art.agent_log_json));
    renderCardsGallery(normalizeArray(art.social_cards || art.social_cards_json));
    renderRewriteText();
  } catch (err) {
    toast(`读取文章详情失败: ${err.message}`, 'error');
  }
}

function renderHkr(hkr) {
  const box = root.querySelector('#ed-hkr-panel');
  if (!hkr || (!hkr.tier && hkr.total === undefined && hkr.happy === undefined)) {
    box.classList.add('hidden');
    return;
  }
  const tier = String(hkr.tier || 'A').toUpperCase();
  const tips = normalizeArray(hkr.suggestions || hkr.tips);
  box.classList.remove('hidden');
  box.innerHTML = `
    <div class="hkr-grid">
      <div class="hkr-tier ${tier === 'S' ? 'tier-s' : ''}">${esc(tier)}</div>
      <div><div class="kpi-label">Happy 情绪获得</div><div class="kpi-value">${esc(hkr.happy ?? '—')}</div></div>
      <div><div class="kpi-label">Knowledge 信息密度</div><div class="kpi-value">${esc(hkr.knowledge ?? '—')}</div></div>
      <div><div class="kpi-label">Resonance 社交共鸣</div><div class="kpi-value accent">${esc(hkr.resonance ?? '—')}</div></div>
    </div>
    ${tips.length ? `<div class="muted small mt-sm">优化建议：${tips.map((t) => esc(t)).join(' · ')}</div>` : ''}
  `;
}

function renderAgentLog(logs) {
  const panel = root.querySelector('#ed-agent-log-panel');
  const list = root.querySelector('#ed-agent-log-list');
  if (!logs.length) {
    panel.classList.add('hidden');
    return;
  }
  panel.classList.remove('hidden');
  list.innerHTML = logs
    .map((step) => {
      const role = String(step.role || step.agent || 'writer');
      const cls = role.includes('review')
        ? 'role-reviewer'
        : role.includes('polish')
        ? 'role-polisher'
        : role.includes('research')
        ? 'role-researcher'
        : 'role-writer';
      return `
        <div class="agent-log-item ${cls}">
          <div class="row-between mb-sm" style="margin-bottom:3px;">
            <strong>${esc(step.label || step.role || step.agent)}</strong>
            ${step.status ? `<span class="badge">${esc(step.status)}</span>` : ''}
          </div>
          <div class="muted small">${esc(step.summary || step.critique || step.note || step.output || '')}</div>
        </div>
      `;
    })
    .join('');
}

function renderCardsGallery(cards) {
  const box = root.querySelector('#ed-cards-gallery');
  if (!cards.length) {
    box.innerHTML = renderEmpty('尚未生成 3:4 图文切片', '点击上方「一键切 3:4 组图」生成 4–8 张 1080×1440 小红书/小绿书 PNG 卡片。');
    return;
  }
  box.innerHTML = `
    <div class="cards-gallery">
      ${cards
        .map((c, idx) => {
          const url = typeof c === 'string' ? c : c.url || c.image_url || c.media_url || '';
          return `
            <div class="social-card-tile">
              <img src="${safeUrl(url)}" alt="3:4 切片图 #${idx + 1}" loading="lazy" />
              <div class="row-between">
                <span class="badge badge-mono">P${idx + 1}</span>
                <a class="btn btn-xs btn-secondary" href="${safeUrl(url)}" download="card_${idx + 1}.png">下载 PNG</a>
              </div>
            </div>
          `;
        })
        .join('')}
    </div>
  `;
}

function renderRewriteText() {
  const box = root.querySelector('#ed-rewrite-content');
  const rw = normalizeObj(activeArticle?.rewrites || activeArticle?.platform_rewrites || activeArticle?.rewrites_json);
  const entry = rw[activeRewriteTab];
  if (!entry) {
    box.textContent = '尚未生成该平台改写版本，点击右上角「一键生成四端改写」。';
    return;
  }
  box.textContent =
    typeof entry === 'string'
      ? entry
      : `${entry.title ? entry.title + '\n\n' : ''}${entry.content || entry.body || JSON.stringify(entry, null, 2)}`;
}

async function handleGenerate(e) {
  e.preventDefault();
  const topic = root.querySelector('#ed-gen-topic').value.trim();
  const btn = root.querySelector('#ed-btn-generate');
  if (!topic) return;
  btn.disabled = true;
  btn.textContent = '4 角色协作创作中...';
  try {
    const activeSwatch = root.querySelector('.theme-swatch-btn.active')?.dataset.themeKey || 'vermilion_editorial';
    const res = await api.editorial.generate({
      topic,
      dossier_id: getState().activeDossierId || undefined,
      theme: activeSwatch,
      link_footnotes_enabled: root.querySelector('#ed-footnotes-toggle').checked,
    });
    const art = res.article || res;
    toast(`成稿完成: ${art.title || ''}`, 'ok');
    await appCtx.refreshOverview();
    activeArticle = art;
    await loadArticles();
  } catch (err) {
    toast(`创作失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '启动 4 角色成稿';
  }
}

async function handleSave() {
  if (!activeArticle) return;
  const activeSwatch = root.querySelector('.theme-swatch-btn.active')?.dataset.themeKey || activeArticle.theme;
  try {
    const res = await api.editorial.update(activeArticle.id, {
      title: root.querySelector('#ed-title-input').value.trim(),
      subtitle: root.querySelector('#ed-subtitle-input').value.trim(),
      markdown_content: root.querySelector('#ed-md-area').value,
      theme: activeSwatch,
      link_footnotes_enabled: root.querySelector('#ed-footnotes-toggle').checked,
    });
    activeArticle = res.article || res;
    if (activeArticle.wechat_html) {
      root.querySelector('#ed-phone-screen').innerHTML = sanitizePreviewHtml(activeArticle.wechat_html);
    } else {
      await rerenderArticle(activeSwatch);
    }
    toast('文章已保存并同步排版', 'ok');
  } catch (err) {
    toast(`保存失败: ${err.message}`, 'error');
  }
}

async function rerenderArticle(themeOverride) {
  if (!activeArticle) return;
  const theme = themeOverride || root.querySelector('.theme-swatch-btn.active')?.dataset.themeKey || 'vermilion_editorial';
  try {
    const res = await api.editorial.render(activeArticle.id, {
      theme,
      link_footnotes_enabled: root.querySelector('#ed-footnotes-toggle').checked,
    });
    const html = res.wechat_html || res.html || res.article?.wechat_html || '';
    if (html) {
      activeArticle.wechat_html = html;
      root.querySelector('#ed-phone-screen').innerHTML = sanitizePreviewHtml(html);
    }
    toast('已切换主题并重新编译内联 HTML', 'ok', 2000);
  } catch (err) {
    toast(`重排失败: ${err.message}`, 'error');
  }
}

async function handleCopyRich() {
  if (!activeArticle) return;
  const html = activeArticle.wechat_html || root.querySelector('#ed-phone-screen').innerHTML;
  const mode = await copyRichHtml(html, root.querySelector('#ed-md-area').value);
  toast(mode === 'plain' ? '浏览器限制富文本，已复制纯文本' : '已复制微信公众号富文本 HTML（直贴后台）', 'ok');
}

async function handleGenerateCover() {
  if (!activeArticle) return;
  try {
    const res = await api.editorial.generateCover(activeArticle.id);
    const url = res.cover_url || res.url || res.article?.cover_url;
    if (url) {
      activeArticle.cover_url = url;
      const box = root.querySelector('#ed-cover-preview');
      box.classList.remove('hidden');
      box.innerHTML = `<div class="muted small mb-sm">微信标准首图 (900×383)</div><img src="${safeUrl(url)}?t=${Date.now()}" alt="文章首图" style="width:100%;max-width:460px;border-radius:8px;border:1px solid var(--line-subtle);" />`;
    }
    toast('900×383 首图已生成', 'ok');
  } catch (err) {
    toast(`生成首图失败: ${err.message}`, 'error');
  }
}

async function handleEvalHkr() {
  if (!activeArticle) return;
  try {
    const res = await api.editorial.evaluateHkr(activeArticle.id);
    renderHkr(res.hkr_score || res.hkr || res);
    toast('HKR 评分已刷新', 'ok');
  } catch (err) {
    toast(`评估失败: ${err.message}`, 'error');
  }
}

async function handleSliceCards(e) {
  if (!activeArticle) return;
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.textContent = '切图中...';
  try {
    const res = await api.editorial.sliceCards(activeArticle.id, { max_cards: 6 });
    const cards = asList(res, ['cards', 'social_cards', 'urls', 'items']);
    activeArticle.social_cards = cards;
    renderCardsGallery(cards);
    toast(`已切出 ${cards.length} 张 3:4 高清卡片`, 'ok');
  } catch (err) {
    toast(`切图失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '一键切 3:4 组图';
  }
}

async function handleRewrite(e) {
  if (!activeArticle) return;
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.textContent = '改写中...';
  try {
    const res = await api.editorial.rewrite(activeArticle.id, {
      platforms: ['zhihu', 'xiaohongshu', 'toutiao', 'weibo'],
    });
    activeArticle.rewrites = res.rewrites || res.platform_rewrites || res;
    renderRewriteText();
    toast('四端原生改写完成', 'ok');
  } catch (err) {
    toast(`改写失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '一键生成四端改写';
  }
}
