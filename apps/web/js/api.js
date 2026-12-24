/**
 * OmniMedia Studio · 声浪工坊 — Unified REST API Client (v2)
 *
 * All FastAPI routers align 1:1 to these 8 clean prefixes:
 *   /api/system/*      Overview, health, async tasks, settings, persona, OSS matrix
 *   /api/aihot/*       Dual-score feed, clusters, periodicals, leaderboard, prompts, SelectBench, sources, RSS/llms.txt
 *   /api/crawlers/*    16-platform trends & arbitrary URL full-text scraper
 *   /api/replicator/*  Topic dossiers, video/article disassembly, 拆骨换肉 clone, originality audit
 *   /api/extractor/*   Extract, local upload, Bilibili hot quick-pick, FFmpeg dewatermark & dHash report
 *   /api/editorial/*   Articles, agent-cast 4-role pipeline, 8 WeChat themes, HKR, 3:4 cards, multi-platform rewrite
 *   /api/video/*       Multi-track video projects, voices, subtitle/BGM styles, async render
 *   /api/publish/*     5-platform specs, Playwright cookies, compliance validate, autofix, publish & .zip, history
 */

const qs = (params = {}) => {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') {
      sp.set(k, String(v));
    }
  });
  const s = sp.toString();
  return s ? `?${s}` : '';
};

async function request(path, options = {}) {
  const { method = 'GET', body, formData, headers = {}, signal } = options;
  const fetchOpts = {
    method,
    headers: { ...headers },
    signal,
  };

  if (formData) {
    fetchOpts.body = formData;
  } else if (body !== undefined) {
    fetchOpts.headers['Content-Type'] = 'application/json';
    fetchOpts.body = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(path, fetchOpts);
  } catch (err) {
    throw new Error(`网络请求失败: ${err.message || '无法连接后端服务'}`);
  }

  const contentType = res.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  const payload = isJson ? await res.json().catch(() => null) : await res.text().catch(() => '');

  if (!res.ok) {
    const detail =
      (payload && (payload.detail || payload.error || payload.message)) ||
      (typeof payload === 'string' && payload.slice(0, 200)) ||
      `HTTP ${res.status}`;
    const err = new Error(typeof detail === 'string' ? detail : JSON.stringify(detail));
    err.status = res.status;
    err.payload = payload;
    throw err;
  }

  return payload;
}

export const FEED_LINKS = {
  selectedRss: '/api/aihot/feeds/selected.xml',
  dailyRss: '/api/aihot/feeds/daily.xml',
  llmsTxt: '/api/aihot/llms.txt',
};

export const api = {
  // ---------------- 00. System ----------------
  system: {
    overview: () => request('/api/system/overview'),
    health: () => request('/api/system/health'),
    tasks: (limit = 25) => request(`/api/system/tasks${qs({ limit })}`),
    task: (taskId) => request(`/api/system/tasks/${encodeURIComponent(taskId)}`),
    getSettings: () => request('/api/system/settings'),
    saveSettings: (data) => request('/api/system/settings', { method: 'PUT', body: data }),
    getPersona: () => request('/api/system/persona'),
    savePersona: (data) => request('/api/system/persona', { method: 'PUT', body: data }),
    ossMatrix: () => request('/api/system/oss-matrix'),
    voices: () => request('/api/system/voices'),
    themes: () => request('/api/system/themes'),
  },

  // ---------------- 01. AIHOT ----------------
  aihot: {
    items: (params = {}) => request(`/api/aihot/items${qs(params)}`),
    ingest: (body = {}) => request('/api/aihot/ingest', { method: 'POST', body }),
    clusters: (params = {}) => request(`/api/aihot/clusters${qs(params)}`),
    rebuildClusters: () => request('/api/aihot/clusters/rebuild', { method: 'POST' }),
    lockCluster: (clusterId, locked) =>
      request(`/api/aihot/clusters/${encodeURIComponent(clusterId)}/lock`, {
        method: 'PATCH',
        body: { locked },
      }),
    periodicals: (period_type = '') => request(`/api/aihot/periodicals${qs({ period_type })}`),
    compilePeriodical: (body) => request('/api/aihot/periodicals/compile', { method: 'POST', body }),
    periodicalToArticle: (periodicalId) =>
      request(`/api/aihot/periodicals/${encodeURIComponent(periodicalId)}/to-article`, { method: 'POST' }),
    periodicalToVideo: (periodicalId) =>
      request(`/api/aihot/periodicals/${encodeURIComponent(periodicalId)}/to-video`, { method: 'POST' }),
    leaderboard: (category = '') => request(`/api/aihot/leaderboard${qs({ category })}`),
    prompts: () => request('/api/aihot/prompts'),
    getPrompt: (name) => request(`/api/aihot/prompts/${encodeURIComponent(name)}`),
    savePrompt: (name, content) =>
      request(`/api/aihot/prompts/${encodeURIComponent(name)}`, {
        method: 'PUT',
        body: { content },
      }),
    selectBenchRuns: () => request('/api/aihot/selectbench/runs'),
    runSelectBench: (body = {}) => request('/api/aihot/selectbench/run', { method: 'POST', body }),
    sources: () => request('/api/aihot/sources'),
    addSource: (body) => request('/api/aihot/sources', { method: 'POST', body }),
    updateSource: (sourceId, body) =>
      request(`/api/aihot/sources/${encodeURIComponent(sourceId)}`, { method: 'PATCH', body }),
    deleteSource: (sourceId) =>
      request(`/api/aihot/sources/${encodeURIComponent(sourceId)}`, { method: 'DELETE' }),
  },

  // ---------------- 02. Omni Crawlers ----------------
  crawlers: {
    platforms: () => request('/api/crawlers/platforms'),
    trends: (params = {}) => request(`/api/crawlers/trends${qs(params)}`),
    refresh: (platforms) =>
      request('/api/crawlers/refresh', {
        method: 'POST',
        body: platforms && platforms.length ? { platforms } : {},
      }),
    scraped: (limit = 40) => request(`/api/crawlers/scraped${qs({ limit })}`),
    scrapeUrl: (url) => request('/api/crawlers/scrape', { method: 'POST', body: { url } }),
    deleteScraped: (scrapedId) =>
      request(`/api/crawlers/scraped/${encodeURIComponent(scrapedId)}`, { method: 'DELETE' }),
  },

  // ---------------- 03. Viral Replicator Lab ----------------
  replicator: {
    dossiers: (limit = 40) => request(`/api/replicator/dossiers${qs({ limit })}`),
    getDossier: (dossierId) => request(`/api/replicator/dossiers/${encodeURIComponent(dossierId)}`),
    createDossier: (body) => request('/api/replicator/dossiers', { method: 'POST', body }),
    deleteDossier: (dossierId) =>
      request(`/api/replicator/dossiers/${encodeURIComponent(dossierId)}`, { method: 'DELETE' }),
    disassemblies: (params = {}) => request(`/api/replicator/disassemblies${qs(params)}`),
    disassembleVideo: (body) => request('/api/replicator/disassemble/video', { method: 'POST', body }),
    disassembleArticle: (body) => request('/api/replicator/disassemble/article', { method: 'POST', body }),
    cloneVideo: (body) => request('/api/replicator/clone/video', { method: 'POST', body }),
    cloneArticle: (body) => request('/api/replicator/clone/article', { method: 'POST', body }),
    audit: (body) => request('/api/replicator/audit', { method: 'POST', body }),
  },

  // ---------------- 04. Extractor & Dewatermark ----------------
  extractor: {
    assets: (params = {}) => request(`/api/extractor/assets${qs(params)}`),
    bilibiliHot: (limit = 12) => request(`/api/extractor/bilibili-hot${qs({ limit })}`),
    extract: (body) => request('/api/extractor/extract', { method: 'POST', body }),
    upload: (file, title = '') => {
      const fd = new FormData();
      fd.append('file', file);
      if (title) fd.append('title', title);
      return request('/api/extractor/upload', { method: 'POST', formData: fd });
    },
    clean: (assetId, body) =>
      request(`/api/extractor/assets/${encodeURIComponent(assetId)}/clean`, {
        method: 'POST',
        body,
      }),
    deleteAsset: (assetId) =>
      request(`/api/extractor/assets/${encodeURIComponent(assetId)}`, { method: 'DELETE' }),
  },

  // ---------------- 05. Editorial Studio ----------------
  editorial: {
    themes: () => request('/api/editorial/themes'),
    articles: (limit = 40) => request(`/api/editorial/articles${qs({ limit })}`),
    getArticle: (articleId) => request(`/api/editorial/articles/${encodeURIComponent(articleId)}`),
    generate: (body) => request('/api/editorial/articles/generate', { method: 'POST', body }),
    update: (articleId, body) =>
      request(`/api/editorial/articles/${encodeURIComponent(articleId)}`, { method: 'PUT', body }),
    render: (articleId, body) =>
      request(`/api/editorial/articles/${encodeURIComponent(articleId)}/render`, { method: 'POST', body }),
    evaluateHkr: (articleId) =>
      request(`/api/editorial/articles/${encodeURIComponent(articleId)}/hkr`, { method: 'POST' }),
    generateCover: (articleId) =>
      request(`/api/editorial/articles/${encodeURIComponent(articleId)}/cover`, { method: 'POST' }),
    sliceCards: (articleId, body = {}) =>
      request(`/api/editorial/articles/${encodeURIComponent(articleId)}/slice-cards`, {
        method: 'POST',
        body,
      }),
    rewrite: (articleId, body = {}) =>
      request(`/api/editorial/articles/${encodeURIComponent(articleId)}/rewrite`, {
        method: 'POST',
        body,
      }),
    deleteArticle: (articleId) =>
      request(`/api/editorial/articles/${encodeURIComponent(articleId)}`, { method: 'DELETE' }),
  },

  // ---------------- 06. AI Video Studio ----------------
  video: {
    voices: () => request('/api/video/voices'),
    subtitleStyles: () => request('/api/video/subtitle-styles'),
    bgmStyles: () => request('/api/video/bgm-styles'),
    projects: (limit = 40) => request(`/api/video/projects${qs({ limit })}`),
    getProject: (projectId) => request(`/api/video/projects/${encodeURIComponent(projectId)}`),
    createProject: (body) => request('/api/video/projects', { method: 'POST', body }),
    updateProject: (projectId, body) =>
      request(`/api/video/projects/${encodeURIComponent(projectId)}`, { method: 'PUT', body }),
    renderProject: (projectId) =>
      request(`/api/video/projects/${encodeURIComponent(projectId)}/render`, { method: 'POST' }),
    generateCover: (projectId) =>
      request(`/api/video/projects/${encodeURIComponent(projectId)}/cover`, { method: 'POST' }),
    deleteProject: (projectId) =>
      request(`/api/video/projects/${encodeURIComponent(projectId)}`, { method: 'DELETE' }),
  },

  // ---------------- 07. Five-Platform Compliance & Publisher ----------------
  publish: {
    specs: () => request('/api/publish/specs'),
    accounts: () => request('/api/publish/accounts'),
    uploadCookieFile: (platform, file) => {
      const fd = new FormData();
      fd.append('file', file);
      return request(`/api/publish/accounts/${encodeURIComponent(platform)}/cookie`, {
        method: 'POST',
        formData: fd,
      });
    },
    saveCookieJson: (platform, storage_state_json) =>
      request(`/api/publish/accounts/${encodeURIComponent(platform)}/cookie`, {
        method: 'POST',
        body: { storage_state_json },
      }),
    checkAccount: (platform) =>
      request(`/api/publish/accounts/${encodeURIComponent(platform)}/check`, { method: 'POST' }),
    validate: (body) => request('/api/publish/validate', { method: 'POST', body }),
    autofix: (body) => request('/api/publish/autofix', { method: 'POST', body }),
    execute: (body) => request('/api/publish/execute', { method: 'POST', body }),
    jobs: (limit = 40) => request(`/api/publish/jobs${qs({ limit })}`),
  },
};
