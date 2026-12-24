/**
 * View 02: 全网 16 源热点雷达 & 任意网页/公众号全文抓取
 */

import { api } from '../api.js';
import { setActiveTopic, setActiveDossier, asList } from '../store.js';
import { esc, safeUrl, toast, fmtDate, renderEmpty, renderLoading } from '../ui.js';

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

let root = null;
let appCtx = null;
let activePlatform = '';
let searchQ = '';
let platformsMeta = DEFAULT_PLATFORMS.map(([key, label]) => ({ key, label, count: 0 }));

export async function mount(container, ctx) {
  root = container;
  appCtx = ctx;
  root.innerHTML = `
    <div class="view-header">
      <div class="view-header-copy">
        <div class="view-kicker">02 · 16-Platform Omni-Radar</div>
        <h1>全网 16 源热点雷达</h1>
        <p class="view-lead">并发聚合抖音、B站、微博、知乎、头条、百度、小红书、36氪、少数派、IT之家、掘金、V2EX、GitHub、HN、HF 论文与任意微信/网页全文。</p>
      </div>
      <div class="btn-group">
        <button id="radar-btn-refresh" class="btn btn-primary" type="button">并发抓取 16 平台热榜</button>
      </div>
    </div>

    <!-- URL Full-Text Scraper -->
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
      <!-- Left: 16-Platform Trends -->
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

      <!-- Right: Scraped Articles Library -->
      <div class="panel stack-sm">
        <div class="panel-head panel-head-plain">
          <h2 class="panel-title">已抓取全文库 (scraped_articles)</h2>
          <button id="radar-btn-reload-scraped" class="btn btn-xs btn-ghost" type="button">刷新</button>
        </div>
        <div id="radar-scraped-list">${renderLoading('加载已抓取全文...')}</div>
      </div>
    </div>
  `;

  root.querySelector('#radar-btn-refresh').addEventListener('click', handleRefreshAll);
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

  await loadPlatforms();
  await Promise.all([loadTrends(), loadScraped()]);
}

export async function onActivate() {
  await loadTrends();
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
      (p) => `<button type="button" class="chip ${activePlatform === p.key ? 'active' : ''}" data-plat="${esc(p.key)}">${esc(p.label)}${p.count ? `<span class="chip-count">${p.count}</span>` : ''}</button>`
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
            <button id="scrape-to-dossier" type="button" class="btn btn-xs btn-secondary">加入选题档案</button>
            <button id="scrape-to-disassemble" type="button" class="btn btn-xs btn-primary">送去拆骨换肉</button>
          </div>
        </div>
        <div class="scraped-preview">${esc((art.markdown_content || art.content || '').slice(0, 1200) || '已入库，但正文为空。')}</div>
      </div>
    `;
    box.querySelector('#scrape-to-dossier').addEventListener('click', () => addTopicDossier(art.title || '网页素材', { scraped_ids: [art.id] }));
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
            ${trends.map((t, i) => `
              <tr>
                <td><span class="trend-rank ${i < 3 ? 'top' : ''}">${t.rank || i + 1}</span></td>
                <td><span class="badge">${esc(t.platform_label || t.platform || '')}</span></td>
                <td>
                  ${t.url ? `<a href="${safeUrl(t.url)}" target="_blank" rel="noopener noreferrer"><strong>${esc(t.title)}</strong></a>` : `<strong>${esc(t.title)}</strong>`}
                </td>
                <td class="mono muted">${esc(t.hot_label || t.hot_value || t.heat || (t.hot_score != null ? t.hot_score : '—'))}</td>
                <td>
                  <div class="row" style="gap:4px;">
                    <button type="button" class="btn btn-xs btn-secondary" data-trend-dossier="${t.id}" data-title="${esc(t.title)}">建档</button>
                    <button type="button" class="btn btn-xs btn-primary" data-trend-write="${t.id}" data-title="${esc(t.title)}">创作</button>
                    ${t.url ? `<button type="button" class="btn btn-xs btn-ghost" data-trend-extract="${esc(t.url)}">提取</button>` : ''}
                  </div>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;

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
    box.innerHTML = items.map((a) => `
      <div class="inner-section stack-sm">
        <div class="truncate" style="font-weight:600;font-size:13px;" title="${esc(a.title)}">${esc(a.title || a.url)}</div>
        <div class="muted small">${esc(a.source_domain || a.author || '')} · ${fmtDate(a.created_at)} · ${(a.markdown_content || a.content || '').length} 字</div>
        <div class="row-wrap" style="gap:5px;">
          <button type="button" class="btn btn-xs btn-secondary" data-sc-dossier="${a.id}" data-title="${esc(a.title || '')}">加入档案</button>
          <button type="button" class="btn btn-xs btn-primary" data-sc-dis="${a.id}" data-url="${esc(a.url || '')}">拆解骨架</button>
          <button type="button" class="btn btn-xs btn-danger" data-sc-del="${a.id}">删</button>
        </div>
      </div>
    `).join('');

    box.querySelectorAll('[data-sc-dossier]').forEach((b) => {
      b.addEventListener('click', () => addTopicDossier(b.dataset.title || '全文素材', { scraped_ids: [Number(b.dataset.scDossier)] }));
    });
    box.querySelectorAll('[data-sc-dis]').forEach((b) => {
      b.addEventListener('click', () => appCtx.goToView('replicator', { scraped_id: Number(b.dataset.scDis), url: b.dataset.url, mode: 'article' }));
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
