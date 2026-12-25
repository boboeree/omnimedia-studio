/**
 * View 01: AIHOT 情报与成刊站
 * Subtabs: 双评精选流 | 事件热度聚簇 | 日·周·月报成刊 | 模型评测价格榜 | Prompt 与 SelectBench | 信源与 RSS/llms.txt
 */

import { api, FEED_LINKS } from '../api.js';
import { setActiveTopic, setActiveDossier, asList } from '../store.js';
import { esc, safeUrl, toast, fmtDate, fmtNum, renderEmpty, renderLoading, normalizeArray, normalizeObj, renderWorkflowFooter, bindWorkflowFooter } from '../ui.js';

const CATEGORIES = [
  ['', '全部分类'],
  ['ai-models', 'AI 模型'],
  ['ai-products', 'AI 产品'],
  ['paper', '论文研究'],
  ['industry', '产业动态'],
  ['tip', '技巧实践'],
  ['opinion', '观点洞察'],
];

const SOURCE_KINDS = [
  ['rss', 'RSS 2.0'],
  ['atom', 'Atom'],
  ['web_list', '网页列表'],
  ['json_api', 'JSON API'],
  ['wechat_mp', '公众号'],
  ['x_syndication', 'X / 推特'],
  ['webhook', 'Webhook'],
];

let root = null;
let appCtx = null;
let activeTab = 'feed';
let selectedOnly = false;
let filterCategory = '';
let filterTier = '';
let filterQuery = '';
let activePromptName = '';

export async function mount(container, ctx) {
  root = container;
  appCtx = ctx;
  root.innerHTML = `
    <div class="view-header">
      <div class="view-header-copy">
        <div class="view-kicker">01 · Intelligence & Periodicals</div>
        <h1>AIHOT 情报与成刊站</h1>
        <p class="view-lead">六步精选管线：多源聚合 → 预筛 → 双次独立评分（T1 60 / T1.5 65 / T2 76）→ 实体防幻觉与中文答案先行摘要 → 事件热度聚簇 → 日/周/月报成刊与一键分发。</p>
      </div>
      <div class="btn-group">
        <button id="aihot-btn-ingest" class="btn btn-secondary" type="button">抓取并评分最新信源</button>
        <button id="aihot-btn-compile-daily" class="btn btn-primary" type="button">一键生成今日日报</button>
      </div>
    </div>

    <div class="subtabs" role="tablist">
      <button class="subtab active" data-tab="feed" type="button">双评精选流</button>
      <button class="subtab" data-tab="clusters" type="button">事件热度聚簇</button>
      <button class="subtab" data-tab="periodicals" type="button">日·周·月报成刊</button>
      <button class="subtab" data-tab="leaderboard" type="button">AI 模型评测价格榜</button>
      <button class="subtab" data-tab="prompts" type="button">27份 Prompt 与 SelectBench</button>
      <button class="subtab" data-tab="sources" type="button">6类信源与 RSS / llms.txt</button>
    </div>

    <div id="aihot-panel-body"></div>
    <div id="aihot-workflow-footer"></div>
  `;

  const wfActions = [
    { label: '🎯 一源三端立项（公众号+抖音+B站） →', view: 'trinity', primary: true },
    { label: '05 去图文工坊写公众号深度文', view: 'editorial' },
    { label: '06 转阿泽×知夏双人科技播客', view: 'video', payload: { mode: 'podcast' } },
  ];
  const wfHost = root.querySelector('#aihot-workflow-footer');
  wfHost.innerHTML = renderWorkflowFooter({
    step: 'STEP 01 · AIHOT INTEL',
    copy: '锁定高分 AI 情报或编撰日报后，可一键送入全自动创作台出齐图文与视频，或转双人科技播客。',
    actions: wfActions,
  });
  bindWorkflowFooter(wfHost, appCtx, wfActions);

  root.querySelectorAll('.subtab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  root.querySelector('#aihot-btn-ingest')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = '抓取评分中...';
    try {
      const res = await api.aihot.ingest({});
      const count = res.ingested ?? res.added ?? res.count ?? 0;
      const sel = res.selected ?? res.selected_count ?? 0;
      toast(`抓取完成：新增 ${count} 条，入选精选 ${sel} 条`, 'ok');
      await appCtx.refreshOverview();
      await switchTab(activeTab);
    } catch (err) {
      toast(`抓取失败: ${err.message}`, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = '抓取并评分最新信源';
    }
  });

  root.querySelector('#aihot-btn-compile-daily')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = '正在编撰...';
    try {
      await api.aihot.compilePeriodical({ period_type: 'daily' });
      toast('今日 AI 前沿精选日报已成刊', 'ok');
      await appCtx.refreshOverview();
      await switchTab('periodicals');
    } catch (err) {
      toast(`成刊失败: ${err.message}`, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = '一键生成今日日报';
    }
  });

  await switchTab('feed');
}

export async function onActivate() {
  if (activeTab === 'feed') await loadFeed();
}

async function switchTab(tab) {
  activeTab = tab;
  root.querySelectorAll('.subtab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  if (tab === 'feed') return loadFeed();
  if (tab === 'clusters') return loadClusters();
  if (tab === 'periodicals') return loadPeriodicals();
  if (tab === 'leaderboard') return loadLeaderboard();
  if (tab === 'prompts') return loadPromptsAndBench();
  if (tab === 'sources') return loadSources();
}

/* ---------------- Tab 1: Dual-Score Feed ---------------- */
async function loadFeed() {
  const host = root.querySelector('#aihot-panel-body');
  host.innerHTML = `
    <div class="panel panel-tight mb-md">
      <div class="row-between">
        <div class="chip-bar" id="aihot-cat-chips">
          ${CATEGORIES.map(([k, lbl]) => `<button type="button" class="chip ${filterCategory === k ? 'active' : ''}" data-cat="${k}">${lbl}</button>`).join('')}
        </div>
        <div class="row-wrap">
          <select id="aihot-tier-filter" class="select select-sm" style="width:128px;">
            <option value="" ${filterTier === '' ? 'selected' : ''}>全部层级</option>
            <option value="T1" ${filterTier === 'T1' ? 'selected' : ''}>T1 (≥60)</option>
            <option value="T1_5" ${filterTier === 'T1_5' ? 'selected' : ''}>T1.5 (≥65)</option>
            <option value="T2" ${filterTier === 'T2' ? 'selected' : ''}>T2 (≥76)</option>
          </select>
          <input id="aihot-q" class="input input-sm" style="width:180px;" placeholder="搜索标题 / 实体 / 标签" value="${esc(filterQuery)}" />
          <label class="toggle-pill">
            <input id="aihot-selected-only" type="checkbox" ${selectedOnly ? 'checked' : ''} />
            <span>仅看双评入选</span>
          </label>
          <button id="aihot-btn-search" class="btn btn-sm btn-secondary" type="button">筛选</button>
        </div>
      </div>
    </div>
    <div id="aihot-feed-container">${renderLoading('正在加载 AI 情报流...')}</div>
  `;

  host.querySelectorAll('#aihot-cat-chips .chip').forEach((c) => {
    c.addEventListener('click', () => {
      filterCategory = c.dataset.cat;
      loadFeed();
    });
  });
  host.querySelector('#aihot-tier-filter').addEventListener('change', (e) => {
    filterTier = e.target.value;
    fetchAndRenderItems();
  });
  host.querySelector('#aihot-selected-only').addEventListener('change', (e) => {
    selectedOnly = e.target.checked;
    fetchAndRenderItems();
  });
  host.querySelector('#aihot-btn-search').addEventListener('click', () => {
    filterQuery = host.querySelector('#aihot-q').value.trim();
    fetchAndRenderItems();
  });
  host.querySelector('#aihot-q').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      filterQuery = e.target.value.trim();
      fetchAndRenderItems();
    }
  });

  await fetchAndRenderItems();
}

async function fetchAndRenderItems() {
  const box = root.querySelector('#aihot-feed-container');
  if (!box) return;
  try {
    const res = await api.aihot.items({
      selected_only: selectedOnly ? 'true' : 'false',
      category: filterCategory,
      tier: filterTier,
      q: filterQuery,
      limit: 60,
    });
    const items = asList(res, ['items', 'data']);
    if (!items.length) {
      box.innerHTML = renderEmpty('暂无符合条件的 AI 情报', '点击右上角「抓取并评分最新信源」从官方一手 RSS/Atom 拉取并双次评分。');
      return;
    }

    box.innerHTML = `<div class="intel-list">${items.map(renderIntelRow).join('')}</div>`;
    box.querySelectorAll('[data-action="lock"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.dataset.id);
        const item = items.find((x) => Number(x.id) === id);
        if (!item) return;
        setActiveTopic(item.zh_title || item.original_title, { source: 'aihot', id: item.id, url: item.url });
        toast(`已锁定选题: ${(item.zh_title || item.original_title).slice(0, 20)}`, 'ok');
      });
    });
    box.querySelectorAll('[data-action="to-trinity"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.dataset.id);
        const item = items.find((x) => Number(x.id) === id);
        if (!item) return;
        const t = item.zh_title || item.original_title;
        setActiveTopic(t, { source: 'aihot', id: item.id, url: item.url });
        appCtx.goToView('trinity', { topic: t, aihot_item_id: item.id, benchmark_url: item.url || '' });
      });
    });
    box.querySelectorAll('[data-action="to-article"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.dataset.id);
        const item = items.find((x) => Number(x.id) === id);
        if (!item) return;
        const t = item.zh_title || item.original_title;
        setActiveTopic(t, { source: 'aihot', id: item.id, url: item.url });
        appCtx.goToView('editorial', { topic: t, ai_item_id: item.id });
      });
    });
    box.querySelectorAll('[data-action="to-dossier"]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.dataset.id);
        const item = items.find((x) => Number(x.id) === id);
        if (!item) return;
        const t = item.zh_title || item.original_title;
        try {
          const dRes = await api.replicator.createDossier({ topic: t, ai_item_ids: [item.id] });
          const d = dRes.dossier || dRes;
          if (d?.id) setActiveDossier(d.id, d.topic || t);
          toast(`已创建选题档案 #${d?.id || ''}`, 'ok');
          appCtx.refreshOverview();
        } catch (err) {
          toast(`建档失败: ${err.message}`, 'error');
        }
      });
    });
  } catch (err) {
    box.innerHTML = renderEmpty('加载 AI 情报失败', err.message);
  }
}

function renderIntelRow(item) {
  const title = item.zh_title || item.original_title || '未命名情报';
  const score = Number(item.final_score ?? item.score_1 ?? 0);
  const s1 = item.score_1 ?? '-';
  const s2 = item.score_2 ?? '-';
  const isSel = Boolean(item.selected);
  const tags = normalizeArray(item.tags || item.tags_json).slice(0, 4);
  const entities = normalizeArray(item.entities || item.entities_json).slice(0, 4);
  const dims = normalizeObj(item.dim_scores || item.dim_scores_json);
  const dimText = Object.keys(dims).length
    ? ['sig', 'nov', 'cred', 'reson', 'act'].filter((k) => dims[k] !== undefined).map((k) => `${k}:${dims[k]}`).join(' · ')
    : '';

  return `
    <article class="intel-row">
      <div class="score-dial ${isSel ? 'selected' : ''}" title="双评得分: ${esc(s1)} / ${esc(s2)}">
        <div class="score-main">${Math.round(score)}</div>
        <div class="score-sub">${esc(s1)}/${esc(s2)}</div>
      </div>
      <div class="intel-body">
        <div class="row-wrap mb-sm" style="gap:5px;">
          <span class="badge ${item.tier === 'T1' ? 'badge-accent' : item.tier === 'T1_5' ? 'badge-info' : ''}">${esc(item.tier || 'T2')}</span>
          ${isSel ? '<span class="badge badge-ok">精选入选</span>' : ''}
          ${item.category ? `<span class="badge">${esc(item.category)}</span>` : ''}
          ${item.item_type ? `<span class="badge badge-mono">${esc(item.item_type)}</span>` : ''}
          <span class="muted small">${esc(item.source_name || '')} · ${fmtDate(item.published_at || item.created_at)}</span>
        </div>
        <h3 class="intel-title">
          ${item.url ? `<a href="${safeUrl(item.url)}" target="_blank" rel="noopener noreferrer">${esc(title)}</a>` : esc(title)}
        </h3>
        ${item.answer_summary || item.raw_summary ? `<p class="intel-summary line-clamp-3">${esc(item.answer_summary || item.raw_summary)}</p>` : ''}
        ${item.recommend_reason ? `<p class="intel-reason">${esc(item.recommend_reason)}</p>` : ''}
        <div class="row-wrap mt-sm" style="gap:5px;">
          ${entities.map((e) => `<span class="badge badge-info">${esc(e)}</span>`).join('')}
          ${tags.map((t) => `<span class="badge">#${esc(t)}</span>`).join('')}
          ${dimText ? `<span class="muted small mono">${esc(dimText)}</span>` : ''}
        </div>
      </div>
      <div class="intel-actions">
        <button type="button" class="btn btn-xs btn-primary" data-action="to-trinity" data-id="${item.id}">🎯 一源三端立项</button>
        <button type="button" class="btn btn-xs btn-secondary" data-action="to-article" data-id="${item.id}">写深度图文</button>
        <button type="button" class="btn btn-xs btn-ghost" data-action="lock" data-id="${item.id}">锁定选题</button>
        <button type="button" class="btn btn-xs btn-ghost" data-action="to-dossier" data-id="${item.id}">加入档案</button>
      </div>
    </article>
  `;
}

/* ---------------- Tab 2: Event Heat Clusters ---------------- */
async function loadClusters() {
  const host = root.querySelector('#aihot-panel-body');
  host.innerHTML = `
    <div class="panel panel-tight mb-md row-between">
      <span class="muted">14 天窗口 BM25 + 字符 n-gram 余弦聚簇；48h 独立信源投票、24h 半衰期衰减、6h 增量飙升判定。</span>
      <button id="aihot-btn-rebuild-clusters" class="btn btn-sm btn-secondary" type="button">重算事件聚簇与热度</button>
    </div>
    <div id="aihot-clusters-box">${renderLoading('正在加载事件热度聚簇...')}</div>
  `;

  host.querySelector('#aihot-btn-rebuild-clusters').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      await api.aihot.rebuildClusters();
      toast('事件热度聚簇已重新计算', 'ok');
      await loadClusters();
    } catch (err) {
      toast(`重算失败: ${err.message}`, 'error');
    } finally {
      btn.disabled = false;
    }
  });

  try {
    const res = await api.aihot.clusters({ hours: 168, limit: 40 });
    const clusters = asList(res, ['clusters', 'items', 'data']);
    const box = host.querySelector('#aihot-clusters-box');
    if (!clusters.length) {
      box.innerHTML = renderEmpty('暂无事件聚簇', '先抓取多条 AI 情报后点击「重算事件聚簇与热度」。');
      return;
    }
    box.innerHTML = `<div class="grid-2">${clusters.map((c) => {
      const members = normalizeArray(c.items || c.members);
      const locked = Boolean(c.manual_locked);
      return `
        <div class="cluster-card stack-sm">
          <div class="row-between">
            <div class="row-wrap" style="gap:5px;">
              ${c.is_rising ? '<span class="badge badge-accent">热度飙升</span>' : ''}
              ${c.is_new ? '<span class="badge badge-ok">新事件</span>' : ''}
              ${locked ? '<span class="badge badge-dark">已手动锁定</span>' : ''}
              <span class="badge badge-mono">${c.unique_sources ?? c.source_count ?? 1} 信源</span>
              <span class="badge badge-mono">Δ6h ${fmtNum(c.delta_6h ?? 0, 1)}</span>
            </div>
            <div class="heat-meter">${fmtNum(c.heat_score ?? c.heat ?? 0, 1)}</div>
          </div>
          <h3 class="intel-title">${esc(c.title || c.canonical_title || `事件簇 #${c.id}`)}</h3>
          ${c.story_digest ? `<p class="intel-summary">${esc(c.story_digest)}</p>` : ''}
          ${members.length ? `<div class="inner-section small muted">包含 ${members.length} 条报道：${members.slice(0, 3).map((m) => esc(m.zh_title || m.original_title || m)).join(' / ')}</div>` : ''}
          <div class="row-end">
            <button type="button" class="btn btn-xs btn-secondary" data-cluster-lock="${c.id}" data-locked="${locked ? '1' : '0'}">${locked ? '解除锁定' : '锁定聚簇'}</button>
            <button type="button" class="btn btn-xs btn-primary" data-cluster-topic="${esc(c.title || c.canonical_title || '')}">写该事件</button>
          </div>
        </div>
      `;
    }).join('')}</div>`;

    box.querySelectorAll('[data-cluster-lock]').forEach((b) => {
      b.addEventListener('click', async () => {
        const id = b.dataset.clusterLock;
        const next = b.dataset.locked !== '1';
        try {
          await api.aihot.lockCluster(id, next);
          toast(next ? '已锁定事件簇' : '已解除锁定', 'ok');
          loadClusters();
        } catch (err) {
          toast(`操作失败: ${err.message}`, 'error');
        }
      });
    });
    box.querySelectorAll('[data-cluster-topic]').forEach((b) => {
      b.addEventListener('click', () => {
        const t = b.dataset.clusterTopic;
        setActiveTopic(t, { source: 'aihot-cluster' });
        appCtx.goToView('editorial', { topic: t });
      });
    });
  } catch (err) {
    host.querySelector('#aihot-clusters-box').innerHTML = renderEmpty('加载聚簇失败', err.message);
  }
}

/* ---------------- Tab 3: Periodicals (Daily/Weekly/Monthly) ---------------- */
async function loadPeriodicals() {
  const host = root.querySelector('#aihot-panel-body');
  host.innerHTML = `
    <div class="panel panel-tight mb-md row-between">
      <div class="btn-group">
        <button class="btn btn-sm btn-primary" data-compile="daily" type="button">生成日报 (Daily)</button>
        <button class="btn btn-sm btn-secondary" data-compile="weekly" type="button">生成周报 (Weekly)</button>
        <button class="btn btn-sm btn-secondary" data-compile="monthly" type="button">生成月报 (Monthly)</button>
      </div>
      <span class="muted">每期成刊支持一键转化为微信公众号长文草稿或 60 秒 AI 早报短视频工程。</span>
    </div>
    <div id="aihot-periodicals-box">${renderLoading('正在加载期刊存档...')}</div>
  `;

  host.querySelectorAll('[data-compile]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ptype = btn.dataset.compile;
      btn.disabled = true;
      try {
        await api.aihot.compilePeriodical({ period_type: ptype });
        toast(`${ptype.toUpperCase()} 成刊完成`, 'ok');
        await appCtx.refreshOverview();
        await loadPeriodicals();
      } catch (err) {
        toast(`成刊失败: ${err.message}`, 'error');
      } finally {
        btn.disabled = false;
      }
    });
  });

  try {
    const res = await api.aihot.periodicals('');
    const list = asList(res, ['periodicals', 'items', 'data']);
    const box = host.querySelector('#aihot-periodicals-box');
    if (!list.length) {
      box.innerHTML = renderEmpty('暂无期刊成刊记录', '点击上方按钮生成首期 AI 日报、周报或月报。');
      return;
    }

    const first = list[0];
    box.innerHTML = `
      <div class="split-left-rail">
        <div class="panel panel-tight stack-sm">
          <div class="panel-title">历史刊期（${list.length}）</div>
          ${list.map((p, idx) => `
            <button type="button" class="prompt-item ${idx === 0 ? 'active' : ''}" data-period-idx="${idx}">
              <div class="row-between">
                <span class="badge ${p.period_type === 'daily' ? 'badge-accent' : p.period_type === 'weekly' ? 'badge-ok' : 'badge-info'}">${esc(p.period_type || 'daily')}</span>
                <span class="muted small mono">${esc(p.issue_key || '')}</span>
              </div>
              <div class="truncate" style="font-size:12.5px;font-weight:600;margin-top:3px;">${esc(p.title || '未命名期刊')}</div>
              <div class="muted small">${p.item_count ?? 0} 条精选 · ${fmtDate(p.created_at)}</div>
            </button>
          `).join('')}
        </div>
        <div id="periodical-preview" class="periodical-paper"></div>
      </div>
    `;

    const renderPreview = (p) => {
      const target = box.querySelector('#periodical-preview');
      target.innerHTML = `
        <div class="row-between">
          <div>
            <span class="badge badge-accent">${esc(p.period_type)} · ${esc(p.issue_key)}</span>
            <h2>${esc(p.title)}</h2>
            ${p.lead_summary ? `<p class="muted">${esc(p.lead_summary)}</p>` : ''}
          </div>
          <div class="btn-group">
            <button id="btn-period-to-article" class="btn btn-sm btn-primary" type="button">一键转图文草稿</button>
            <button id="btn-period-to-video" class="btn btn-sm btn-ok" type="button">一键转早报视频</button>
          </div>
        </div>
        <div class="periodical-md">${esc(p.markdown_content || '（无正文内容）')}</div>
      `;
      target.querySelector('#btn-period-to-article').addEventListener('click', async (e) => {
        e.currentTarget.disabled = true;
        try {
          const out = await api.aihot.periodicalToArticle(p.id);
          const art = out.article || out;
          toast(`已生成图文草稿 #${art.id || ''}`, 'ok');
          appCtx.refreshOverview();
          appCtx.goToView('editorial', { article_id: art.id });
        } catch (err) {
          toast(`转换失败: ${err.message}`, 'error');
        } finally {
          e.currentTarget.disabled = false;
        }
      });
      target.querySelector('#btn-period-to-video').addEventListener('click', async (e) => {
        e.currentTarget.disabled = true;
        try {
          const out = await api.aihot.periodicalToVideo(p.id);
          const vid = out.project || out.video || out;
          toast(`已生成视频工程 #${vid.id || ''}`, 'ok');
          appCtx.refreshOverview();
          appCtx.goToView('video', { project_id: vid.id });
        } catch (err) {
          toast(`转换失败: ${err.message}`, 'error');
        } finally {
          e.currentTarget.disabled = false;
        }
      });
    };

    renderPreview(first);
    box.querySelectorAll('[data-period-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        box.querySelectorAll('[data-period-idx]').forEach((x) => x.classList.remove('active'));
        btn.classList.add('active');
        renderPreview(list[Number(btn.dataset.periodIdx)]);
      });
    });
  } catch (err) {
    host.querySelector('#aihot-periodicals-box').innerHTML = renderEmpty('加载期刊失败', err.message);
  }
}

/* ---------------- Tab 4: Model Capability & Pricing Leaderboard ---------------- */
async function loadLeaderboard() {
  const host = root.querySelector('#aihot-panel-body');
  host.innerHTML = renderLoading('正在加载 AI 模型评测与官方 API 价格榜...');
  try {
    const res = await api.aihot.leaderboard();
    const models = asList(res, ['models', 'entries', 'items', 'data']);
    const groups = normalizeObj(res.categories || res.boards);

    if (!models.length && !Object.keys(groups).length) {
      host.innerHTML = renderEmpty('暂无评测榜数据', '请检查 industry/seeds/lb-*.json 种子文件。');
      return;
    }

    const rows = models.length
      ? models
      : Object.entries(groups).flatMap(([cat, arr]) => (Array.isArray(arr) ? arr.map((x) => ({ ...x, category: x.category || cat })) : []));

    host.innerHTML = `
      <div class="panel">
        <div class="panel-head">
          <div>
            <h2 class="panel-title">AI 大模型能力与官方 API 价格榜</h2>
            <p class="panel-sub">数据来源：<code>industry/seeds/lb-*.json</code>（共 ${rows.length} 条记录）</p>
          </div>
          <input id="lb-filter-input" class="input input-sm" style="width:220px;" placeholder="筛选模型 / 厂商 / 类别" />
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>模型名称</th>
                <th>厂商</th>
                <th>类别</th>
                <th>综合/评分</th>
                <th>输入 ($/1M)</th>
                <th>输出 ($/1M)</th>
                <th>上下文</th>
              </tr>
            </thead>
            <tbody id="lb-tbody"></tbody>
          </table>
        </div>
      </div>
    `;

    const draw = (q = '') => {
      const needle = q.toLowerCase();
      const filtered = needle
        ? rows.filter((r) => JSON.stringify(r).toLowerCase().includes(needle))
        : rows;
      host.querySelector('#lb-tbody').innerHTML = filtered.slice(0, 120).map((m, i) => `
        <tr>
          <td class="mono muted">${i + 1}</td>
          <td><strong>${esc(m.name || m.model || m.id || '—')}</strong></td>
          <td>${esc(m.provider || m.vendor || m.org || '—')}</td>
          <td><span class="badge">${esc(m.category || m.board || 'general')}</span></td>
          <td class="mono"><strong>${esc(m.score ?? m.elo ?? m.index ?? m.overall ?? '—')}</strong></td>
          <td class="mono">${esc(m.input_price ?? m.price_input ?? m.input_usd ?? '—')}</td>
          <td class="mono">${esc(m.output_price ?? m.price_output ?? m.output_usd ?? '—')}</td>
          <td class="mono muted">${esc(m.context_window || m.context || '—')}</td>
        </tr>
      `).join('') || `<tr><td colspan="8" class="muted">没有匹配的模型记录</td></tr>`;
    };
    draw();
    host.querySelector('#lb-filter-input').addEventListener('input', (e) => draw(e.target.value));
  } catch (err) {
    host.innerHTML = renderEmpty('加载评测榜失败', err.message);
  }
}

/* ---------------- Tab 5: 26 Prompts Hot-Editor & SelectBench ---------------- */
async function loadPromptsAndBench() {
  const host = root.querySelector('#aihot-panel-body');
  host.innerHTML = `
    <div class="split-left-rail mb-md">
      <div class="panel panel-tight">
        <div class="panel-head panel-head-plain">
          <h2 class="panel-title">Prompt 注册表</h2>
          <span id="prompt-count-badge" class="badge badge-mono">0</span>
        </div>
        <div id="prompt-list-box" class="prompt-list">${renderLoading('加载中...')}</div>
      </div>

      <div class="panel stack-sm">
        <div class="row-between">
          <div>
            <h2 id="prompt-editor-title" class="panel-title mono">选择左侧 Prompt 文件</h2>
            <div id="prompt-editor-meta" class="muted small mono">SHA-256 哈希会在保存后实时刷新</div>
          </div>
          <button id="btn-save-prompt" class="btn btn-sm btn-primary" type="button" disabled>热保存 Prompt</button>
        </div>
        <textarea id="prompt-editor-area" class="textarea textarea-mono" style="min-height:380px;" placeholder="点击左侧任意 .md 文件在线检视与热保存..."></textarea>
      </div>
    </div>

    <div class="panel stack-sm">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">SelectBench 门槛标定评测（40 → 90，步长 2）</h2>
          <p class="panel-sub">基于 <code>industry/gold.example.jsonl</code> 扫描最佳入选阈值，对比 F1 / Precision / Recall。</p>
        </div>
        <button id="btn-run-selectbench" class="btn btn-sm btn-primary" type="button">运行 SelectBench 评测</button>
      </div>
      <div id="selectbench-box">${renderLoading('加载历史评测...')}</div>
    </div>
  `;

  try {
    const res = await api.aihot.prompts();
    const prompts = asList(res, ['prompts', 'items', 'data']);
    host.querySelector('#prompt-count-badge').textContent = `${prompts.length} 份`;
    const listBox = host.querySelector('#prompt-list-box');
    if (!prompts.length) {
      listBox.innerHTML = renderEmpty('未找到 Prompt 文件');
    } else {
      listBox.innerHTML = prompts.map((p) => {
        const name = p.name || p.filename || p;
        const hash = String(p.hash || p.sha256 || '').slice(0, 10);
        return `
          <button type="button" class="prompt-item ${activePromptName === name ? 'active' : ''}" data-prompt-name="${esc(name)}">
            <div class="prompt-item-name">${esc(name)}</div>
            <div class="muted small mono">${hash ? `sha256:${hash}` : ''}${p.size ? ` · ${p.size}B` : ''}</div>
          </button>
        `;
      }).join('');

      const openPrompt = async (name) => {
        activePromptName = name;
        listBox.querySelectorAll('.prompt-item').forEach((x) => x.classList.toggle('active', x.dataset.promptName === name));
        try {
          const detail = await api.aihot.getPrompt(name);
          host.querySelector('#prompt-editor-title').textContent = detail.name || name;
          host.querySelector('#prompt-editor-meta').textContent = `sha256: ${detail.hash || detail.sha256 || '—'} · ${detail.path || ''}`;
          host.querySelector('#prompt-editor-area').value = detail.content || '';
          host.querySelector('#btn-save-prompt').disabled = false;
        } catch (err) {
          toast(`读取 Prompt 失败: ${err.message}`, 'error');
        }
      };

      listBox.querySelectorAll('.prompt-item').forEach((btn) => {
        btn.addEventListener('click', () => openPrompt(btn.dataset.promptName));
      });
      await openPrompt(activePromptName || (prompts[0].name || prompts[0].filename || prompts[0]));
    }
  } catch (err) {
    host.querySelector('#prompt-list-box').innerHTML = renderEmpty('加载 Prompt 列表失败', err.message);
  }

  host.querySelector('#btn-save-prompt').addEventListener('click', async (e) => {
    if (!activePromptName) return;
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const content = host.querySelector('#prompt-editor-area').value;
      const saved = await api.aihot.savePrompt(activePromptName, content);
      host.querySelector('#prompt-editor-meta').textContent = `sha256: ${saved.hash || saved.sha256 || 'updated'} · 已热保存`;
      toast(`已热保存 ${activePromptName}`, 'ok');
    } catch (err) {
      toast(`保存失败: ${err.message}`, 'error');
    } finally {
      btn.disabled = false;
    }
  });

  const drawBench = async () => {
    const box = host.querySelector('#selectbench-box');
    try {
      const res = await api.aihot.selectBenchRuns();
      const runs = asList(res, ['runs', 'items', 'data']);
      if (!runs.length) {
        box.innerHTML = renderEmpty('尚无 SelectBench 运行记录', '点击「运行 SelectBench 评测」自动扫描阈值 40–90。');
        return;
      }
      const latest = runs[0];
      const curve = normalizeArray(latest.curve || latest.results || latest.curve_json);
      box.innerHTML = `
        <div class="kpi-strip">
          <div class="kpi-cell"><div class="kpi-label">最优阈值</div><div class="kpi-value accent">${esc(latest.best_threshold ?? '—')}</div></div>
          <div class="kpi-cell"><div class="kpi-label">最优 F1</div><div class="kpi-value ok">${fmtNum((latest.best_f1 ?? 0), 3)}</div></div>
          <div class="kpi-cell"><div class="kpi-label">Precision</div><div class="kpi-value">${fmtNum(latest.best_precision ?? latest.precision ?? 0, 3)}</div></div>
          <div class="kpi-cell"><div class="kpi-label">Recall / 样本数</div><div class="kpi-value">${fmtNum(latest.best_recall ?? latest.recall ?? 0, 3)} / ${latest.sample_count ?? '—'}</div></div>
        </div>
        ${curve.length ? renderBenchSvg(curve) : ''}
        <div class="muted small mt-sm">历史运行：${runs.slice(0, 5).map((r) => `#${r.id} (T=${r.best_threshold}, F1=${fmtNum(r.best_f1 ?? 0, 3)}, ${fmtDate(r.created_at)})`).join(' · ')}</div>
      `;
    } catch (err) {
      box.innerHTML = renderEmpty('加载 SelectBench 失败', err.message);
    }
  };

  host.querySelector('#btn-run-selectbench').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = '扫描评测中...';
    try {
      await api.aihot.runSelectBench({ threshold_min: 40, threshold_max: 90, step: 2 });
      toast('SelectBench 评测完成', 'ok');
      await drawBench();
    } catch (err) {
      toast(`评测失败: ${err.message}`, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = '运行 SelectBench 评测';
    }
  });

  await drawBench();
}

function renderBenchSvg(curve) {
  const w = 680;
  const h = 150;
  const pad = 28;
  const xs = curve.map((p, i) => pad + (i / Math.max(1, curve.length - 1)) * (w - pad * 2));
  const yOf = (v) => h - pad - Math.max(0, Math.min(1, Number(v || 0))) * (h - pad * 2);
  const pathF1 = curve.map((p, i) => `${i === 0 ? 'M' : 'L'}${xs[i].toFixed(1)},${yOf(p.f1).toFixed(1)}`).join(' ');
  const pathP = curve.map((p, i) => `${i === 0 ? 'M' : 'L'}${xs[i].toFixed(1)},${yOf(p.precision).toFixed(1)}`).join(' ');
  const pathR = curve.map((p, i) => `${i === 0 ? 'M' : 'L'}${xs[i].toFixed(1)},${yOf(p.recall).toFixed(1)}`).join(' ');
  return `
    <div class="bench-chart-box">
      <svg viewBox="0 0 ${w} ${h}" width="100%" height="150" role="img" aria-label="SelectBench F1 阈值曲线">
        <line x1="${pad}" y1="${h - pad}" x2="${w - pad}" y2="${h - pad}" stroke="#d4cbbe" stroke-width="1" />
        <line x1="${pad}" y1="${pad}" x2="${pad}" y2="${h - pad}" stroke="#d4cbbe" stroke-width="1" />
        <path d="${pathP}" fill="none" stroke="#1e568d" stroke-width="1.6" stroke-dasharray="4 3" />
        <path d="${pathR}" fill="none" stroke="#1d8559" stroke-width="1.6" stroke-dasharray="4 3" />
        <path d="${pathF1}" fill="none" stroke="#e34d1c" stroke-width="2.4" />
        <text x="${pad}" y="16" font-size="11" fill="#434b57" font-family="monospace">F1 (朱红) · Precision (蓝虚线) · Recall (翠绿虚线)</text>
        <text x="${pad}" y="${h - 8}" font-size="10" fill="#697280" font-family="monospace">${esc(curve[0].threshold ?? 40)}</text>
        <text x="${w - pad - 14}" y="${h - 8}" font-size="10" fill="#697280" font-family="monospace">${esc(curve[curve.length - 1].threshold ?? 90)}</text>
      </svg>
    </div>
  `;
}

/* ---------------- Tab 6: 6-Kind Source Manager & RSS/llms.txt ---------------- */
async function loadSources() {
  const host = root.querySelector('#aihot-panel-body');
  host.innerHTML = `
    <div class="panel panel-warm mb-md row-between">
      <div>
        <strong style="font-size:13px;">开放订阅与 AI Agent 可读出口</strong>
        <div class="muted small">可直接喂给 RSS 阅读器或外部 Agent / RAG 索引。</div>
      </div>
      <div class="btn-group">
        <a class="btn btn-sm btn-secondary" href="${FEED_LINKS.selectedRss}" target="_blank" rel="noopener">精选 RSS (selected.xml)</a>
        <a class="btn btn-sm btn-secondary" href="${FEED_LINKS.dailyRss}" target="_blank" rel="noopener">日报 RSS (daily.xml)</a>
        <a class="btn btn-sm btn-primary" href="${FEED_LINKS.llmsTxt}" target="_blank" rel="noopener">llms.txt</a>
      </div>
    </div>

    <div class="panel mb-md">
      <h2 class="panel-title mb-sm">添加信源（支持 6+ 类连接器）</h2>
      <form id="aihot-add-source-form" class="inline-form">
        <input id="src-name" class="input" type="text" placeholder="信源名称，例如 Simon Willison" required />
        <input id="src-url" class="input" type="url" placeholder="https://example.com/feed.xml" required />
        <select id="src-kind" class="select">
          ${SOURCE_KINDS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}
        </select>
        <select id="src-tier" class="select" style="flex:0 1 175px;">
          <option value="T1">T1 一手 (≥60)</option>
          <option value="T1_5">T1.5 准一手 (≥65)</option>
          <option value="T2" selected>T2 媒体/个人 (≥76)</option>
        </select>
        <button class="btn btn-primary" type="submit">添加信源</button>
      </form>
    </div>

    <div class="panel">
      <div class="panel-head panel-head-plain">
        <h2 class="panel-title">当前信源池</h2>
        <span id="src-total-badge" class="badge badge-mono">0</span>
      </div>
      <div id="aihot-sources-table">${renderLoading('加载信源列表...')}</div>
    </div>
  `;

  host.querySelector('#aihot-add-source-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api.aihot.addSource({
        name: host.querySelector('#src-name').value.trim(),
        url: host.querySelector('#src-url').value.trim(),
        kind: host.querySelector('#src-kind').value,
        tier: host.querySelector('#src-tier').value,
        enabled: true,
      });
      toast('信源已添加', 'ok');
      e.target.reset();
      await loadSources();
    } catch (err) {
      toast(`添加信源失败: ${err.message}`, 'error');
    }
  });

  try {
    const res = await api.aihot.sources();
    const sources = asList(res, ['sources', 'items', 'data']);
    host.querySelector('#src-total-badge').textContent = `${sources.length} 个`;
    const box = host.querySelector('#aihot-sources-table');
    if (!sources.length) {
      box.innerHTML = renderEmpty('暂无信源配置');
      return;
    }
    box.innerHTML = `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>启用</th>
              <th>名称</th>
              <th>连接器类型</th>
              <th>层级</th>
              <th>地址</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            ${sources.map((s) => `
              <tr>
                <td><input type="checkbox" data-src-toggle="${s.id}" ${s.enabled !== false && s.enabled !== 0 ? 'checked' : ''} /></td>
                <td><strong>${esc(s.name)}</strong></td>
                <td><span class="badge badge-mono">${esc(s.kind || 'rss')}</span></td>
                <td><span class="badge ${s.tier === 'T1' ? 'badge-accent' : ''}">${esc(s.tier || 'T2')}</span></td>
                <td class="small muted">${esc(s.url || '')}</td>
                <td><button type="button" class="btn btn-xs btn-danger" data-src-del="${s.id}">删除</button></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
    box.querySelectorAll('[data-src-toggle]').forEach((chk) => {
      chk.addEventListener('change', async () => {
        try {
          await api.aihot.updateSource(chk.dataset.srcToggle, { enabled: chk.checked });
          toast('信源状态已更新', 'ok', 1800);
        } catch (err) {
          toast(`更新失败: ${err.message}`, 'error');
        }
      });
    });
    box.querySelectorAll('[data-src-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await api.aihot.deleteSource(btn.dataset.srcDel);
          toast('已删除信源', 'ok');
          loadSources();
        } catch (err) {
          toast(`删除失败: ${err.message}`, 'error');
        }
      });
    });
  } catch (err) {
    host.querySelector('#aihot-sources-table').innerHTML = renderEmpty('加载信源失败', err.message);
  }
}
