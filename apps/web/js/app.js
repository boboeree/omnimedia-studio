/**
 * OmniMedia Studio · 声浪工坊 — Main Application Bootstrapper
 */

import { api } from './api.js';
import { getState, setState, subscribe, setActiveDossier } from './store.js';
import { toast } from './ui.js';

import * as aihotView from './views/aihot.js';
import * as radarView from './views/radar.js';
import * as replicatorView from './views/replicator.js';
import * as extractorView from './views/extractor.js';
import * as editorialView from './views/editorial.js';
import * as videoView from './views/video_studio.js';
import * as publisherView from './views/publisher.js';
import * as settingsView from './views/settings.js';

const VIEWS = {
  aihot: aihotView,
  radar: radarView,
  replicator: replicatorView,
  extractor: extractorView,
  editorial: editorialView,
  video: videoView,
  publisher: publisherView,
  settings: settingsView,
};

const mounted = new Set();

export async function refreshOverview() {
  try {
    const ov = await api.system.overview();
    if (ov && typeof ov === 'object') {
      const merged = {
        ai_selected: ov.ai_selected ?? ov.ai_items_selected ?? 0,
        ai_total: ov.ai_total ?? ov.ai_items_total ?? 0,
        trends: ov.trends ?? ov.omni_trends ?? 0,
        dossiers: ov.dossiers ?? ov.topic_dossiers ?? 0,
        assets: ov.assets ?? ov.media_assets ?? 0,
        articles: ov.articles ?? 0,
        videos: ov.videos ?? ov.video_projects ?? 0,
        jobs: ov.jobs ?? ov.publish_jobs ?? 0,
      };
      setState({ overview: merged });
      const elAi = document.getElementById('stat-ai-selected');
      const elTrends = document.getElementById('stat-trends');
      const elAssets = document.getElementById('stat-assets');
      const elOutputs = document.getElementById('stat-outputs');
      const elJobs = document.getElementById('stat-jobs');
      if (elAi) elAi.textContent = String(merged.ai_selected);
      if (elTrends) elTrends.textContent = `${merged.trends} / ${merged.dossiers}`;
      if (elAssets) elAssets.textContent = String(merged.assets);
      if (elOutputs) elOutputs.textContent = `${merged.articles} / ${merged.videos}`;
      if (elJobs) elJobs.textContent = String(merged.jobs);
    }
  } catch (err) {
    console.warn('[overview]', err.message);
  }
}

async function checkHealth() {
  try {
    const h = await api.system.health();
    setState({ health: h });
    const dot = document.getElementById('health-dot');
    const lbl = document.getElementById('health-label');
    if (dot) dot.style.background = h.status === 'ok' || h.ok !== false ? 'var(--ok)' : 'var(--warn)';
    if (lbl) lbl.textContent = h.llm_configured ? 'v2 · LLM 已连通' : 'v2 · 离线/混合引擎';
  } catch {
    const dot = document.getElementById('health-dot');
    const lbl = document.getElementById('health-label');
    if (dot) dot.style.background = 'var(--danger)';
    if (lbl) lbl.textContent = '后端未连接';
  }
}

function closeMobileSidebar() {
  document.getElementById('sidebar')?.classList.remove('open');
  document.getElementById('sidebar-backdrop')?.classList.remove('open');
}

export async function goToView(name, payload = null) {
  if (!VIEWS[name]) return;
  setState({ activeView: name });

  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === name);
  });
  document.querySelectorAll('.view').forEach((sec) => {
    sec.classList.toggle('active', sec.id === `view-${name}`);
  });
  closeMobileSidebar();

  const mod = VIEWS[name];
  const container = document.getElementById(`view-${name}`);
  if (!container) return;

  const ctx = { goToView, refreshOverview, getState, setState };
  if (!mounted.has(name)) {
    mounted.add(name);
    await mod.mount(container, ctx, payload);
  } else if (typeof mod.onActivate === 'function') {
    await mod.onActivate(ctx, payload);
  }
  if (window.location.hash !== `#${name}`) {
    history.replaceState(null, '', `#${name}`);
  }
}

function syncTopbar(st) {
  const topicEl = document.getElementById('active-topic-label');
  const dossierEl = document.getElementById('active-dossier-badge');
  if (topicEl) {
    topicEl.textContent = st.activeTopic || '点击任意 AI 情报、全网热点或素材锁定创作选题';
  }
  if (dossierEl) {
    if (st.activeDossierId) {
      dossierEl.textContent = `档案 #${st.activeDossierId}${st.activeDossierTitle ? ' · ' + st.activeDossierTitle.slice(0, 12) : ''}`;
      dossierEl.classList.remove('hidden');
    } else {
      dossierEl.classList.add('hidden');
    }
  }
}

async function handleQuickDossier() {
  const st = getState();
  const topic = st.activeTopic || window.prompt('请输入要建立选题档案的核心主题：', '');
  if (!topic || !topic.trim()) return;
  try {
    const meta = st.activeTopicMeta || {};
    const body = { topic: topic.trim() };
    if (meta.source === 'aihot' && meta.id) body.ai_item_ids = [meta.id];
    if (meta.source === 'trend' && meta.id) body.trend_ids = [meta.id];
    if (meta.source === 'scraped' && meta.id) body.scraped_ids = [meta.id];
    const res = await api.replicator.createDossier(body);
    const d = res.dossier || res;
    if (d && d.id) {
      setActiveDossier(d.id, d.topic || topic.trim());
    }
    toast(`已加入选题档案: ${topic.trim().slice(0, 18)}`, 'ok');
    refreshOverview();
  } catch (err) {
    toast(`建立选题档案失败: ${err.message}`, 'error');
  }
}

function init() {
  subscribe(syncTopbar);

  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      goToView(btn.dataset.view);
    });
  });

  document.getElementById('mobile-menu-btn')?.addEventListener('click', () => {
    document.getElementById('sidebar')?.classList.add('open');
    document.getElementById('sidebar-backdrop')?.classList.add('open');
  });

  document.getElementById('sidebar-backdrop')?.addEventListener('click', closeMobileSidebar);
  document.getElementById('btn-refresh-overview')?.addEventListener('click', async () => {
    await refreshOverview();
    toast('统计已刷新', 'info', 1800);
  });
  document.getElementById('btn-quick-dossier')?.addEventListener('click', handleQuickDossier);

  const hashView = (window.location.hash || '').replace('#', '');
  const initialView = VIEWS[hashView] ? hashView : 'aihot';

  checkHealth();
  refreshOverview();
  goToView(initialView);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
