/**
 * View 02: 全网热榜与订阅源 (16-Platform Omni-Radar + WeWe-RSS/RSSHub Subscription Hub + Pure Reader Extractor)
 */

import { api } from '../api.js';
import { setActiveTopic, setActiveDossier, asList } from '../store.js';
import {
  esc,
  safeUrl,
  toast,
  fmtDate,
  renderEmpty,
  renderLoading,
  normalizeArray,
  renderWorkflowFooter,
  bindWorkflowFooter,
} from '../ui.js';

const DEFAULT_PLATFORMS = [
  ['douyin', '抖音'],
  ['bilibili', 'B站'],
  ['weibo', '微博'],
  ['zhihu', '知乎'],
  ['toutiao', '今日头条'],
  ['baidu', '百度'],
  ['wechat_article', '微信公众号'],
  ['xiaohongshu', '小红书'],
  ['kr36', '36氪'],
  ['sspai', '少数派'],
  ['ithome', 'IT之家'],
  ['juejin', '掘金'],
  ['v2ex', 'V2EX'],
  ['github_trending', 'GitHub'],
  ['hackernews', 'Hacker News'],
  ['huggingface_papers', 'HF/arXiv论文'],
];

const DEFAULT_SUB_TEMPLATES = [
  { name: '微信公众号追踪 (WeWe-RSS)', sub_type: 'wechat_mp', target_id_or_url: 'https://mp.weixin.qq.com/s/... 或 WeWe-RSS feed URL', sample: 'https://hnrss.org/newest?q=LLM', category: '公众号' },
  { name: 'B站 UP主最新投稿', sub_type: 'bilibili_up', target_id_or_url: 'UP主 UID (如 946974) 或 RSSHub 路由', sample: '946974', category: '视频博主' },
  { name: 'GitHub 开源项目 Release', sub_type: 'github_release', target_id_or_url: 'owner/repo (如 deepseek-ai/DeepSeek-V3)', sample: 'deepseek-ai/DeepSeek-V3', category: '开源追踪' },
  { name: 'arXiv CS.AI 每日论文', sub_type: 'arxiv_topic', target_id_or_url: 'https://rss.arxiv.org/rss/cs.AI', sample: 'https://rss.arxiv.org/rss/cs.AI', category: '学术论文' },
  { name: 'Hacker News 关键词订阅', sub_type: 'hn_keyword', target_id_or_url: 'Agent / MCP / Claude', sample: 'AI Agent', category: '海外极客' },
  { name: '通用 RSS / Atom 专栏', sub_type: 'rss_feed', target_id_or_url: 'https://simonwillison.net/atom/everything/', sample: 'https://simonwillison.net/atom/everything/', category: '科技专栏' },
];

let root = null;
let appCtx = null;
let activeSubtab = 'trends';
let activePlatform = '';
let searchQ = '';
let platformsMeta = DEFAULT_PLATFORMS.map(([key, label]) => ({ key, label, count: 0 }));
let subTemplates = [...DEFAULT_SUB_TEMPLATES];
let subscriptions = [];

export async function mount(container, ctx, payload = null) {
  root = container;
  appCtx = ctx;
  root.innerHTML = `
    <div class="view-header">
      <div class="view-header-copy">
        <div class="view-kicker">02 · 16-Platform Radar & Subscription Hub</div>
        <h1>全网热榜与订阅源</h1>
        <p class="view-lead">并发聚合全网 16 大平台实时热榜，并融合 WeWe-RSS / RSSHub 创作者长期订阅池与 Crawl4AI 级网页纯净阅读抽取。</p>
      </div>
      <div class="btn-group">
        <button id="radar-btn-sync-subs-top" class="btn btn-secondary" type="button">↻ 同步订阅池</button>
        <button id="radar-btn-refresh" class="btn btn-primary" type="button">并发抓取 16 平台热榜</button>
      </div>
    </div>

    <div class="subtabs" id="radar-subtabs" role="tablist">
      <button class="subtab active" data-rtab="trends" type="button">🔥 全网 16 源实时热榜 & 全文入库</button>
      <button class="subtab" data-rtab="subscriptions" type="button">📡 订阅池 (WeWe-RSS / RSSHub) & 网页纯净阅读抽取</button>
    </div>

    <!-- Subtab 1: 16-Platform Trends & Scraped Fulltext (100% v2 compatible) -->
    <div id="radar-pane-trends">
      <div class="panel mb-md">
        <div class="panel-head panel-head-plain">
          <h2 class="panel-title">粘贴任意微信公众号 / 网页链接抓取全文 Markdown</h2>
          <span class="badge">trafilatura + #js_content 清洗入库</span>
        </div>
        <form id="radar-scrape-form" class="inline-form">
          <input id="radar-scrape-url" class="input" type="url" placeholder="https://mp.weixin.qq.com/s/... 或任意科技博客文章 URL" required />
          <button id="radar-btn-scrape" class="btn btn-ok" type="submit">抓取全文并入库</button>
        </form>
        <div id="radar-scrape-result" class="mt-sm hidden"></div>
      </div>

      <div class="split-aside">
        <div class="panel stack-sm">
          <div class="row-between">
            <h2 class="panel-title">全网热榜流</h2>
            <div class="row">
              <input id="radar-search-input" class="input input-sm" style="width:190px;" placeholder="搜索热点关键词..." />
              <button id="radar-btn-search" class="btn btn-sm btn-secondary" type="button">搜索</button>
            </div>
          </div>
          <div id="radar-platform-chips" class="chip-bar"></div>
          <div id="radar-trends-box">${renderLoading('正在读取热点缓存...')}</div>
        </div>

        <div class="panel stack-sm">
          <div class="panel-head panel-head-plain">
            <h2 class="panel-title">已抓取全文库 (scraped_articles)</h2>
            <button id="radar-btn-reload-scraped" class="btn btn-xs btn-ghost" type="button">刷新</button>
          </div>
          <div id="radar-scraped-list">${renderLoading('加载已抓取全文...')}</div>
        </div>
      </div>
    </div>

    <!-- Subtab 2: Creator Subscriptions (WeWe-RSS / RSSHub) & Pure Reader Extractor -->
    <div id="radar-pane-subscriptions" class="hidden stack-md">
      <!-- Pure Reader View Extractor -->
      <div class="panel stack-sm">
        <div class="panel-head panel-head-plain">
          <div>
            <h2 class="panel-title">网页纯净阅读抽取器 (Crawl4AI / Readability 引擎)</h2>
            <p class="panel-sub">输入任意杂乱网页或公众号文章，一键剥离广告噪音，提取导语摘要、H2章节大纲、阅读时长与干净 Markdown。</p>
          </div>
          <span class="badge badge-ok">零噪音正文抽取</span>
        </div>
        <form id="reader-extract-form" class="inline-form">
          <input id="reader-url-input" class="input" type="url" placeholder="粘贴任意文章链接，例如 https://mp.weixin.qq.com/s/... 或海外技术博客 URL" required />
          <label class="check-row">
            <input id="reader-save-scraped" type="checkbox" checked />
            <span>同步存入全文库</span>
          </label>
          <button id="reader-btn-extract" class="btn btn-primary" type="submit">纯净抽取阅读视图</button>
        </form>
        <div id="reader-result-box" class="hidden mt-sm"></div>
      </div>

      <!-- Subscription Templates & Add Form -->
      <div class="panel stack-sm">
        <div class="row-between">
          <div>
            <h2 class="panel-title">长期对标账号与信源订阅池 (WeWe-RSS / RSSHub 路由模板)</h2>
            <p class="panel-sub">订阅对标公众号、B站头部 UP 主、GitHub 核心仓库 Release 或垂直 RSS，随时并发拉取最新选题。</p>
          </div>
          <button id="sub-btn-sync-all" class="btn btn-sm btn-ok" type="button">↻ 并发同步全部订阅</button>
        </div>

        <div class="row-wrap" style="gap:6px;">
          <span class="muted small">一键套用模板：</span>
          <div id="sub-templates-bar" class="chip-bar"></div>
        </div>

        <form id="sub-add-form" class="inline-form">
          <input id="sub-name-input" class="input" type="text" placeholder="订阅名称，如：DeepSeek GitHub 动态" required />
          <select id="sub-type-select" class="select select-sm" style="flex:0 1 165px;">
            <option value="rss_feed">RSS / Atom 订阅</option>
            <option value="wechat_mp">公众号 (WeWe-RSS)</option>
            <option value="bilibili_up">B站 UP主投稿</option>
            <option value="github_release">GitHub 仓库动态</option>
            <option value="arxiv_topic">arXiv 论文分类</option>
            <option value="hn_keyword">Hacker News 关键词</option>
          </select>
          <input id="sub-target-input" class="input" type="text" placeholder="RSS URL / owner/repo / UP主 UID / 关键词" required />
          <input id="sub-cat-input" class="input input-sm" type="text" value="科技" style="flex:0 1 90px;" placeholder="分类" />
          <button class="btn btn-primary" type="submit">+ 添加订阅</button>
        </form>
      </div>

      <!-- Active Subscriptions List -->
      <div class="panel stack-sm">
        <div class="panel-head panel-head-plain">
          <h2 class="panel-title">已启用订阅源与最新动态流</h2>
          <span id="sub-count-badge" class="badge badge-mono">0 个订阅</span>
        </div>
        <div id="sub-list-box">${renderLoading('正在读取订阅池...')}</div>
      </div>
    </div>

    <div id="radar-workflow-footer"></div>
  `;

  bindEvents();
  renderFooter();

  await loadPlatforms();
  await Promise.all([loadTrends(), loadScraped(), loadSubscriptionTemplates(), loadSubscriptions()]);
  if (payload?.tab) switchRadarTab(payload.tab);
}

export async function onActivate(ctx, payload = null) {
  if (payload?.tab) switchRadarTab(payload.tab);
  if (activeSubtab === 'subscriptions') {
    await loadSubscriptions();
  } else {
    await loadTrends();
  }
}

function renderFooter() {
  const wfActions = [
    { label: '🎯 一源三端立项（公众号+抖音+B站） →', view: 'trinity', primary: true },
    { label: '03 送去爆款拆解实验室', view: 'replicator' },
    { label: '05 去图文工坊写公众号深度文', view: 'editorial' },
  ];
  const host = root.querySelector('#radar-workflow-footer');
  host.innerHTML = renderWorkflowFooter({
    step: 'STEP 02 · DISCOVER',
    copy: '发现高热话题或抓取对标全文后，可一键送入全自动创作台出齐五端素材，或送入爆款实验室拆解骨架。',
    actions: wfActions,
  });
  bindWorkflowFooter(host, appCtx, wfActions);
}

function switchRadarTab(tab) {
  activeSubtab = tab === 'subscriptions' ? 'subscriptions' : 'trends';
  root.querySelectorAll('#radar-subtabs .subtab').forEach((b) => {
    b.classList.toggle('active', b.dataset.rtab === activeSubtab);
  });
  root.querySelector('#radar-pane-trends').classList.toggle('hidden', activeSubtab !== 'trends');
  root.querySelector('#radar-pane-subscriptions').classList.toggle('hidden', activeSubtab !== 'subscriptions');
}

function bindEvents() {
  root.querySelectorAll('#radar-subtabs .subtab').forEach((btn) => {
    btn.addEventListener('click', () => switchRadarTab(btn.dataset.rtab));
  });

  root.querySelector('#radar-btn-refresh').addEventListener('click', handleRefreshAll);
  root.querySelector('#radar-btn-sync-subs-top').addEventListener('click', handleSyncAllSubscriptions);
  root.querySelector('#radar-scrape-form').addEventListener('submit', handleScrapeUrl);
  root.querySelector('#radar-btn-search').addEventListener('click', () => {
    searchQ = root.querySelector('#radar-search-input').value.trim();
    loadTrends();
  });
  root.querySelector('#radar-search-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      searchQ = e.target.value.trim();
      loadTrends();
    }
  });
  root.querySelector('#radar-btn-reload-scraped').addEventListener('click', loadScraped);

  root.querySelector('#reader-extract-form').addEventListener('submit', handlePureReaderExtract);
  root.querySelector('#sub-add-form').addEventListener('submit', handleAddSubscription);
  root.querySelector('#sub-btn-sync-all').addEventListener('click', handleSyncAllSubscriptions);
}

async function loadPlatforms() {
  try {
    const res = await api.crawlers.platforms();
    const arr = asList(res, ['platforms', 'items', 'data']);
    if (arr.length) {
      platformsMeta = arr.map((p) => ({
        key: p.key || p.platform || p.name,
        label: p.label || p.title || p.name || p.key,
        count: p.count ?? 0,
      }));
    }
  } catch {
    // keep default 16 platform chips
  }
  renderPlatformChips();
}

function renderPlatformChips() {
  const bar = root.querySelector('#radar-platform-chips');
  if (!bar) return;
  bar.innerHTML = [
    `<button type="button" class="chip ${activePlatform === '' ? 'active' : ''}" data-plat="">全部平台</button>`,
    ...platformsMeta.map(
      (p) =>
        `<button type="button" class="chip ${activePlatform === p.key ? 'active' : ''}" data-plat="${esc(p.key)}">${esc(p.label)}${
          p.count ? `<span class="chip-count">${p.count}</span>` : ''
        }</button>`
    ),
  ].join('');
  bar.querySelectorAll('.chip').forEach((c) => {
    c.addEventListener('click', () => {
      activePlatform = c.dataset.plat;
      renderPlatformChips();
      loadTrends();
    });
  });
}

async function handleRefreshAll(e) {
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.textContent = '并发抓取中...';
  try {
    const res = await api.crawlers.refresh(activePlatform ? [activePlatform] : undefined);
    toast(`抓取完成：更新 ${res.total ?? res.count ?? res.saved ?? 0} 条热点`, 'ok');
    await appCtx.refreshOverview();
    await loadPlatforms();
    await loadTrends();
  } catch (err) {
    toast(`抓取失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '并发抓取 16 平台热榜';
  }
}

async function handleScrapeUrl(e) {
  e.preventDefault();
  const url = root.querySelector('#radar-scrape-url').value.trim();
  const btn = root.querySelector('#radar-btn-scrape');
  const box = root.querySelector('#radar-scrape-result');
  if (!url) return;
  btn.disabled = true;
  btn.textContent = '抓取解析中...';
  try {
    const res = await api.crawlers.scrapeUrl(url);
    const art = res.article || res.scraped || res;
    box.classList.remove('hidden');
    box.innerHTML = `
      <div class="inner-tint stack-sm">
        <div class="row-between">
          <strong>${esc(art.title || url)}</strong>
          <div class="btn-group">
            <button id="scrape-to-autopilot" type="button" class="btn btn-xs btn-primary">⚡ 一键出全套</button>
            <button id="scrape-to-dossier" type="button" class="btn btn-xs btn-secondary">加入选题档案</button>
            <button id="scrape-to-disassemble" type="button" class="btn btn-xs btn-secondary">送去拆骨换肉</button>
          </div>
        </div>
        <div class="scraped-preview">${esc((art.markdown_content || art.content || '').slice(0, 1200) || '已入库，但正文为空。')}</div>
      </div>
    `;
    box.querySelector('#scrape-to-autopilot').addEventListener('click', () => {
      setActiveTopic(art.title || url, { source: 'scraped', id: art.id, url: art.url || url });
      appCtx.goToView('autopilot', { topic: art.url || art.title || url, preset: 'url_viral_clone_pack' });
    });
    box.querySelector('#scrape-to-dossier').addEventListener('click', () =>
      addTopicDossier(art.title || '网页素材', { scraped_ids: [art.id] })
    );
    box.querySelector('#scrape-to-disassemble').addEventListener('click', () => {
      appCtx.goToView('replicator', { scraped_id: art.id, url: art.url || url, mode: 'article' });
    });
    toast('已抓取全文 Markdown 并入库', 'ok');
    root.querySelector('#radar-scrape-url').value = '';
    await loadScraped();
  } catch (err) {
    toast(`抓取失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '抓取全文并入库';
  }
}

async function loadTrends() {
  const box = root.querySelector('#radar-trends-box');
  if (!box) return;
  try {
    const res = await api.crawlers.trends({ platform: activePlatform, q: searchQ, limit: 120 });
    const trends = asList(res, ['trends', 'items', 'data']);
    if (!trends.length) {
      box.innerHTML = renderEmpty('暂无热点数据', '点击右上角「并发抓取 16 平台热榜」获取实时全网榜。');
      return;
    }
    box.innerHTML = `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>#</th>
              <th>平台</th>
              <th>标题</th>
              <th>热度</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            ${trends
              .map(
                (t, i) => `
              <tr>
                <td class="col-idx"><span class="trend-rank ${i < 3 ? 'top' : ''}">${t.rank || i + 1}</span></td>
                <td><span class="badge">${esc(t.platform_label || t.platform || '')}</span></td>
                <td>
                  ${
                    t.url
                      ? `<a href="${safeUrl(t.url)}" target="_blank" rel="noopener noreferrer"><strong>${esc(t.title)}</strong></a>`
                      : `<strong>${esc(t.title)}</strong>`
                  }
                </td>
                <td class="mono muted">${esc(
                  t.hot_label || t.hot_value || t.heat || (t.hot_score != null ? t.hot_score : '—')
                )}</td>
                <td>
                  <div class="row" style="gap:4px;">
                    <button type="button" class="btn btn-xs btn-primary" data-trend-trinity="${t.id}" data-title="${esc(t.title)}" data-url="${esc(t.url || '')}">🎯一源三端</button>
                    <button type="button" class="btn btn-xs btn-secondary" data-trend-write="${t.id}" data-title="${esc(t.title)}">创作</button>
                    <button type="button" class="btn btn-xs btn-secondary" data-trend-dossier="${t.id}" data-title="${esc(t.title)}">建档</button>
                    ${t.url ? `<button type="button" class="btn btn-xs btn-ghost" data-trend-extract="${esc(t.url)}">提取</button>` : ''}
                  </div>
                </td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;

    box.querySelectorAll('[data-trend-trinity]').forEach((b) => {
      b.addEventListener('click', () => {
        const title = b.dataset.title;
        const tid = Number(b.dataset.trendTrinity);
        setActiveTopic(title, { source: 'trend', id: tid, url: b.dataset.url || '' });
        appCtx.goToView('trinity', { topic: title, trend_id: tid, benchmark_url: b.dataset.url || '' });
      });
    });
    box.querySelectorAll('[data-trend-dossier]').forEach((b) => {
      b.addEventListener('click', () => addTopicDossier(b.dataset.title, { trend_ids: [Number(b.dataset.trendDossier)] }));
    });
    box.querySelectorAll('[data-trend-write]').forEach((b) => {
      b.addEventListener('click', () => {
        const title = b.dataset.title;
        setActiveTopic(title, { source: 'trend', id: Number(b.dataset.trendWrite) });
        appCtx.goToView('editorial', { topic: title });
      });
    });
    box.querySelectorAll('[data-trend-extract]').forEach((b) => {
      b.addEventListener('click', () => appCtx.goToView('extractor', { url: b.dataset.trendExtract }));
    });
  } catch (err) {
    box.innerHTML = renderEmpty('加载热榜失败', err.message);
  }
}

async function loadScraped() {
  const box = root.querySelector('#radar-scraped-list');
  if (!box) return;
  try {
    const res = await api.crawlers.scraped(40);
    const items = asList(res, ['articles', 'items', 'data']);
    if (!items.length) {
      box.innerHTML = renderEmpty('尚未抓取全文文章', '在上方粘贴任意公众号或博客链接即可提取 Markdown。');
      return;
    }
    box.innerHTML = items
      .map(
        (a) => `
      <div class="inner-section stack-sm">
        <div class="truncate" style="font-weight:600;font-size:13px;" title="${esc(a.title)}">${esc(a.title || a.url)}</div>
        <div class="muted small">${esc(a.source_domain || a.author || '')} · ${fmtDate(a.created_at)} · ${
          (a.markdown_content || a.content || '').length
        } 字</div>
        <div class="row-wrap" style="gap:5px;">
          <button type="button" class="btn btn-xs btn-primary" data-sc-dis="${a.id}" data-url="${esc(a.url || '')}">拆解骨架</button>
          <button type="button" class="btn btn-xs btn-secondary" data-sc-dossier="${a.id}" data-title="${esc(a.title || '')}">加入档案</button>
          <button type="button" class="btn btn-xs btn-danger" data-sc-del="${a.id}">删</button>
        </div>
      </div>
    `
      )
      .join('');

    box.querySelectorAll('[data-sc-dossier]').forEach((b) => {
      b.addEventListener('click', () =>
        addTopicDossier(b.dataset.title || '全文素材', { scraped_ids: [Number(b.dataset.scDossier)] })
      );
    });
    box.querySelectorAll('[data-sc-dis]').forEach((b) => {
      b.addEventListener('click', () =>
        appCtx.goToView('replicator', { scraped_id: Number(b.dataset.scDis), url: b.dataset.url, mode: 'article' })
      );
    });
    box.querySelectorAll('[data-sc-del]').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          await api.crawlers.deleteScraped(b.dataset.scDel);
          toast('已删除抓取文章', 'ok');
          loadScraped();
        } catch (err) {
          toast(`删除失败: ${err.message}`, 'error');
        }
      });
    });
  } catch (err) {
    box.innerHTML = renderEmpty('加载全文库失败', err.message);
  }
}

/* ---------------- Subtab 2: Subscriptions & Pure Reader Extractor ---------------- */
async function loadSubscriptionTemplates() {
  try {
    const res = await api.subscriptions.templates();
    const arr = asList(res, ['templates', 'items', 'data']);
    if (arr.length) {
      subTemplates = arr.map((t) => ({
        name: t.name || t.label || t.title,
        sub_type: t.sub_type || t.type || t.kind || 'rss_feed',
        target_id_or_url: t.placeholder || t.example || t.target_id_or_url || '',
        sample: t.example || t.sample || t.default_target || '',
        category: t.category || '科技',
      }));
    }
  } catch {
    // keep default templates
  }

  const bar = root.querySelector('#sub-templates-bar');
  if (!bar) return;
  bar.innerHTML = subTemplates
    .map(
      (t, idx) => `<button type="button" class="chip" data-sub-tpl="${idx}">${esc(t.name)}</button>`
    )
    .join('');

  bar.querySelectorAll('[data-sub-tpl]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const tpl = subTemplates[Number(chip.dataset.subTpl)];
      if (!tpl) return;
      root.querySelector('#sub-name-input').value = tpl.name;
      const sel = root.querySelector('#sub-type-select');
      if ([...sel.options].some((o) => o.value === tpl.sub_type)) {
        sel.value = tpl.sub_type;
      }
      const targetInp = root.querySelector('#sub-target-input');
      targetInp.placeholder = tpl.target_id_or_url || '输入目标地址或 ID';
      if (tpl.sample) targetInp.value = tpl.sample;
      root.querySelector('#sub-cat-input').value = tpl.category || '科技';
      targetInp.focus();
    });
  });
}

async function loadSubscriptions() {
  const box = root.querySelector('#sub-list-box');
  const badge = root.querySelector('#sub-count-badge');
  if (!box) return;
  try {
    const res = await api.subscriptions.list();
    subscriptions = asList(res, ['subscriptions', 'items', 'data']);
    if (badge) badge.textContent = `${subscriptions.length} 个订阅`;

    if (!subscriptions.length) {
      box.innerHTML = renderEmpty('订阅池暂无订阅项', '点击上方模板芯片快速添加 B站 UP主、公众号或开源项目订阅。');
      return;
    }

    box.innerHTML = subscriptions
      .map((sub) => {
        const enabled = sub.enabled !== false && sub.enabled !== 0;
        const previewItems = normalizeArray(sub.items_preview || sub.items_preview_json || sub.items);
        return `
          <div class="inner-section stack-sm">
            <div class="row-between">
              <div class="row-wrap" style="gap:8px;">
                <label class="toggle-pill">
                  <input type="checkbox" data-sub-toggle="${sub.id}" ${enabled ? 'checked' : ''} />
                  <span><strong>${esc(sub.name)}</strong></span>
                </label>
                <span class="badge badge-mono">${esc(sub.sub_type)}</span>
                <span class="badge">${esc(sub.category || '科技')}</span>
                <span class="muted small mono">${esc((sub.target_id_or_url || '').slice(0, 48))}</span>
              </div>
              <div class="btn-group">
                <span class="muted small">最新 ${sub.last_item_count ?? previewItems.length} 条 · ${fmtDate(sub.last_synced_at)}</span>
                <button type="button" class="btn btn-xs btn-secondary" data-sub-sync="${sub.id}">↻ 同步</button>
                <button type="button" class="btn btn-xs btn-danger" data-sub-del="${sub.id}">删除</button>
              </div>
            </div>

            ${
              previewItems.length
                ? `
              <div class="inner-tint stack-sm">
                ${previewItems
                  .slice(0, 4)
                  .map(
                    (it) => `
                  <div class="row-between" style="font-size:12.5px;">
                    <div class="truncate" style="flex:1;min-width:0;">
                      ${
                        it.url
                          ? `<a href="${safeUrl(it.url)}" target="_blank" rel="noopener noreferrer">${esc(it.title || it.url)}</a>`
                          : esc(it.title || '未命名条目')
                      }
                      ${it.published_at ? `<span class="muted small"> · ${fmtDate(it.published_at)}</span>` : ''}
                    </div>
                    <div class="row" style="gap:4px;">
                      <button type="button" class="btn btn-xs btn-primary" data-sub-item-auto="${esc(it.title || '')}" data-sub-item-url="${esc(it.url || '')}">⚡ 一键生产</button>
                      <button type="button" class="btn btn-xs btn-secondary" data-sub-item-write="${esc(it.title || '')}">写图文</button>
                    </div>
                  </div>
                `
                  )
                  .join('')}
              </div>
            `
                : `<div class="muted small">点击「↻ 同步」拉取该订阅源最新内容。</div>`
            }
          </div>
        `;
      })
      .join('');

    box.querySelectorAll('[data-sub-toggle]').forEach((chk) => {
      chk.addEventListener('change', async () => {
        try {
          await api.subscriptions.toggle(chk.dataset.subToggle, chk.checked);
          toast(chk.checked ? '已启用该订阅' : '已暂停该订阅', 'ok', 1600);
        } catch (err) {
          toast(`操作失败: ${err.message}`, 'error');
        }
      });
    });

    box.querySelectorAll('[data-sub-sync]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        btn.textContent = '同步中...';
        try {
          const out = await api.subscriptions.syncOne(btn.dataset.subSync);
          toast(`同步完成：获取 ${out.item_count ?? out.fetched ?? '最新'} 条动态`, 'ok');
          await loadSubscriptions();
        } catch (err) {
          toast(`同步失败: ${err.message}`, 'error');
          btn.disabled = false;
          btn.textContent = '↻ 同步';
        }
      });
    });

    box.querySelectorAll('[data-sub-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await api.subscriptions.remove(btn.dataset.subDel);
          toast('已移除订阅源', 'ok');
          await loadSubscriptions();
        } catch (err) {
          toast(`删除失败: ${err.message}`, 'error');
        }
      });
    });

    box.querySelectorAll('[data-sub-item-auto]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const title = btn.dataset.subItemAuto || btn.dataset.subItemUrl;
        setActiveTopic(title, { source: 'subscription', url: btn.dataset.subItemUrl });
        appCtx.goToView('autopilot', { topic: title });
      });
    });

    box.querySelectorAll('[data-sub-item-write]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const title = btn.dataset.subItemWrite;
        setActiveTopic(title, { source: 'subscription' });
        appCtx.goToView('editorial', { topic: title });
      });
    });
  } catch (err) {
    box.innerHTML = renderEmpty('读取订阅源失败', err.message);
  }
}

async function handleAddSubscription(e) {
  e.preventDefault();
  const name = root.querySelector('#sub-name-input').value.trim();
  const sub_type = root.querySelector('#sub-type-select').value;
  const target_id_or_url = root.querySelector('#sub-target-input').value.trim();
  const category = root.querySelector('#sub-cat-input').value.trim() || '科技';
  if (!name || !target_id_or_url) return;
  try {
    await api.subscriptions.add({ name, sub_type, target_id_or_url, category });
    root.querySelector('#sub-name-input').value = '';
    root.querySelector('#sub-target-input').value = '';
    toast(`已添加订阅源: ${name}`, 'ok');
    await loadSubscriptions();
  } catch (err) {
    toast(`添加订阅失败: ${err.message}`, 'error');
  }
}

async function handleSyncAllSubscriptions(e) {
  const btn = e.currentTarget;
  btn.disabled = true;
  const orig = btn.textContent;
  btn.textContent = '并发同步中...';
  try {
    const res = await api.subscriptions.syncAll();
    toast(`全部订阅源已同步（共更新 ${res.total_items ?? res.synced ?? '最新'} 条内容）`, 'ok');
    switchRadarTab('subscriptions');
    await loadSubscriptions();
    await loadScraped();
  } catch (err) {
    toast(`同步订阅池失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = orig;
  }
}

async function handlePureReaderExtract(e) {
  e.preventDefault();
  const url = root.querySelector('#reader-url-input').value.trim();
  const save_to_scraped = root.querySelector('#reader-save-scraped').checked;
  const btn = root.querySelector('#reader-btn-extract');
  const box = root.querySelector('#reader-result-box');
  if (!url) return;

  btn.disabled = true;
  btn.textContent = '纯净抽取中...';
  try {
    const res = await api.subscriptions.extractReader({ url, save_to_scraped });
    const doc = res.reader || res.article || res;
    const headings = normalizeArray(doc.headings || doc.outline);
    const md = doc.markdown || doc.markdown_content || doc.content || '';
    const readMin = doc.reading_time_min ?? Math.max(1, Math.round(md.length / 450));

    box.classList.remove('hidden');
    box.innerHTML = `
      <div class="reader-sheet stack-sm">
        <div class="row-between">
          <div class="row-wrap" style="gap:6px;">
            <span class="badge badge-ok">纯净阅读视图</span>
            <span class="badge badge-mono">约 ${readMin} 分钟阅读 · ${md.length} 字</span>
            ${doc.domain || doc.source_domain ? `<span class="badge">${esc(doc.domain || doc.source_domain)}</span>` : ''}
          </div>
          <div class="btn-group">
            <button id="reader-to-autopilot" type="button" class="btn btn-xs btn-primary">⚡ 一键拆骨换肉出全套</button>
            <button id="reader-to-editorial" type="button" class="btn btn-xs btn-secondary">✍️ 去图文工坊重写</button>
          </div>
        </div>
        <h3>${esc(doc.title || url)}</h3>
        ${doc.lead || doc.summary ? `<p class="muted" style="margin:0;"><strong>核心导语：</strong>${esc(doc.lead || doc.summary)}</p>` : ''}
        ${
          headings.length
            ? `<div class="inner-tint small"><strong>章节骨架：</strong>${headings.map((h) => esc(typeof h === 'string' ? h : h.text || h.title)).join(' → ')}</div>`
            : ''
        }
        <div class="scraped-preview">${esc(md.slice(0, 2200) || '未提取到正文')}</div>
      </div>
    `;

    box.querySelector('#reader-to-autopilot').addEventListener('click', () => {
      setActiveTopic(doc.title || url, { source: 'scraped', url });
      appCtx.goToView('autopilot', { topic: url, preset: 'url_viral_clone_pack' });
    });
    box.querySelector('#reader-to-editorial').addEventListener('click', () => {
      setActiveTopic(doc.title || url, { source: 'scraped', url });
      appCtx.goToView('editorial', { topic: doc.title || url });
    });

    toast('网页纯净阅读视图抽取完成', 'ok');
    if (save_to_scraped) await loadScraped();
  } catch (err) {
    toast(`纯净抽取失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '纯净抽取阅读视图';
  }
}

async function addTopicDossier(topic, refs = {}) {
  try {
    setActiveTopic(topic, { source: 'radar' });
    const res = await api.replicator.createDossier({ topic, ...refs });
    const d = res.dossier || res;
    if (d?.id) setActiveDossier(d.id, d.topic || topic);
    toast(`已加入选题档案 #${d?.id || ''}`, 'ok');
    appCtx.refreshOverview();
  } catch (err) {
    toast(`加入档案失败: ${err.message}`, 'error');
  }
}
