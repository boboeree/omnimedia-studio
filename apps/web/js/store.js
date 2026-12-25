/**
 * OmniMedia Studio · 声浪工坊 — Lightweight Reactive State Store (v3)
 */

const initialState = {
  activeView: 'trinity',
  activeTopic: '',
  activeTopicMeta: null, // { source: 'aihot'|'trend'|'scraped'|'subscription'|'custom', id, url, title }
  activeDossierId: null,
  activeDossierTitle: '',
  activeArticleId: null,
  activeVideoId: null,
  activeAssetId: null,
  activeDisassemblyId: null,
  activeAutopilotRunId: null,
  comfortMode: 'guided', // 'guided' | 'pro'
  overview: {
    ai_selected: 0,
    ai_total: 0,
    trends: 0,
    dossiers: 0,
    assets: 0,
    articles: 0,
    videos: 0,
    jobs: 0,
    autopilot_runs: 0,
    calendar_items: 0,
    subscriptions: 0,
  },
  health: null,
};

const state = { ...initialState };
const listeners = new Set();

export function getState() {
  return state;
}

export function setState(patch) {
  Object.assign(state, patch);
  listeners.forEach((fn) => {
    try {
      fn(state, patch);
    } catch (err) {
      console.error('[store listener error]', err);
    }
  });
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function setActiveTopic(title, meta = null) {
  setState({
    activeTopic: String(title || '').trim(),
    activeTopicMeta: meta,
  });
}

export function setActiveDossier(id, title = '') {
  setState({
    activeDossierId: id || null,
    activeDossierTitle: String(title || '').trim(),
  });
}

export function asList(res, keys = ['items', 'data', 'rows', 'results', 'list']) {
  if (Array.isArray(res)) return res;
  if (!res || typeof res !== 'object') return [];
  for (const k of keys) {
    if (Array.isArray(res[k])) return res[k];
  }
  return [];
}

export function unwrap(res, key) {
  if (!res || typeof res !== 'object') return res;
  if (key && res[key] !== undefined) return res[key];
  return res;
}
