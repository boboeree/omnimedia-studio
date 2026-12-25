/**
 * OmniMedia Studio · 声浪工坊 — Unified REST API Client (v3)
 *
 * Preserves 100% of v2 endpoints across the 8 foundational routers while adding
 * v3 endpoints for Autopilot DAG, Content Calendar & Cron Rules, Subscriptions &
 * Pure Reader, Visual Data Charts & Posters, Dual-Host Podcast [阿泽×知夏],
 * JianYing Pro Draft Export, Digital Human PiP, Title A/B CTR Scorer, and SSE/Observability:
 *
 *   /api/system/*         Overview, health, architecture metrics, desktop-info, EventBus events, async tasks + SSE stream, settings, persona, 28-row OSS matrix
 *   /api/agent/*          Dual-Mode Capability-as-Tool & Skill Registry (30+ Tools, MCP/OpenAI manifest, SKILL.md CRUD/exec, ReAct Agent sessions & chat)
 *   /api/autopilot/*      4 scenario presets, 5-stage DAG start/sync, autopilot runs history & detail
 *   /api/calendar/*       5-stage Kanban items CRUD & Cron automation rules CRUD/toggle/trigger
 *   /api/subscriptions/*  WeWe-RSS / RSSHub templates, creator subscriptions CRUD/sync, Crawl4AI clean reader extraction
 *   /api/charts/*         Comparison bar chart, radar card, SOP flowchart, 3:4 quote poster, auto chart suite for article
 *   /api/podcast/*        [阿泽×知夏] 2-host dialogue script generator, neural MP3 + waveform MP4 episode synthesis, episodes list
 *   /api/jianying/*       JianYing Pro / CapCut microsecond multi-track .zip draft exporter, list & structure inspector
 *   /api/harvester/*      yt-dlp Python SDK + 14-platform share URL probe/download/batch, keyword B-Roll search, FFmpeg smart shot slicer & unified library
 *   /api/aihot/*          Dual-score feed, clusters, periodicals, leaderboard, 27 prompts, SelectBench, sources, RSS/llms.txt
 *   /api/crawlers/*       16-platform trends & arbitrary URL full-text scraper
 *   /api/replicator/*     Topic dossiers, video/article disassembly, 拆骨换肉 clone, originality audit
 *   /api/extractor/*      Extract, local upload, Bilibili hot quick-pick, FFmpeg dewatermark & dHash report
 *   /api/editorial/*      Articles, agent-cast 4-role pipeline, 8 WeChat themes, HKR, 3:4 cards, multi-platform rewrite
 *   /api/video/*          Multi-track video projects, voices, subtitle/BGM styles, async render, Digital Human PiP avatars
 *   /api/publish/*        5-platform specs, Playwright cookies, compliance validate, autofix, publish & .zip, history, Title A/B CTR scorer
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
  // ---------------- 00. System & Architecture Observability ----------------
  system: {
    overview: () => request('/api/system/overview'),
    health: () => request('/api/system/health'),
    architecture: () => request('/api/system/architecture'),
    desktopInfo: () => request('/api/system/desktop-info'),
    events: (limit = 30) => request(`/api/system/events${qs({ limit })}`),
    tasks: (limit = 25) => request(`/api/system/tasks${qs({ limit })}`),
    task: (taskId) => request(`/api/system/tasks/${encodeURIComponent(taskId)}`),
    taskStreamUrl: (taskId) => `/api/system/tasks/${encodeURIComponent(taskId)}/stream`,
    getSettings: () => request('/api/system/settings'),
    saveSettings: (data) => request('/api/system/settings', { method: 'PUT', body: data }),
    getPersona: () => request('/api/system/persona'),
    savePersona: (data) => request('/api/system/persona', { method: 'PUT', body: data }),
    ossMatrix: () => request('/api/system/oss-matrix'),
    voices: () => request('/api/system/voices'),
    themes: () => request('/api/system/themes'),
  },

  // ---------------- v3. First-Principles Flagship Trinity (WeChat + Douyin 9:16 + Bilibili 16:9 Long) ----------------
  trinity: {
    principles: () => request('/api/trinity/principles'),
    campaigns: (limit = 25) => request(`/api/trinity/campaigns${qs({ limit })}`),
    getCampaign: (campaignId) => request(`/api/trinity/campaigns/${encodeURIComponent(campaignId)}`),
    benchmark: (body) => request('/api/trinity/benchmark', { method: 'POST', body }),
    wechat: (campaignId, body = {}) =>
      request(`/api/trinity/campaigns/${encodeURIComponent(campaignId)}/wechat`, { method: 'POST', body }),
    douyin: (campaignId, body = {}) =>
      request(`/api/trinity/campaigns/${encodeURIComponent(campaignId)}/douyin`, { method: 'POST', body }),
    bilibiliLong: (campaignId, body = {}) =>
      request(`/api/trinity/campaigns/${encodeURIComponent(campaignId)}/bilibili-long`, { method: 'POST', body }),
    runFull: (body) => request('/api/trinity/run-full', { method: 'POST', body }),
  },

  // ---------------- v3. Dual-Mode Agent, Super Agent & Skill Runtime ----------------
  agent: {
    summary: () => request('/api/agent/summary'),
    superRoster: () => request('/api/agent/super-roster'),
    superMission: (body) => request('/api/agent/super-mission', { method: 'POST', body }),
    tools: (params = {}) => request(`/api/agent/tools${qs(params)}`),
    invokeTool: (toolName, body = {}) =>
      request(`/api/agent/tools/${encodeURIComponent(toolName)}/invoke`, { method: 'POST', body }),
    mcpManifest: () => request('/api/agent/mcp-manifest'),
    skills: (params = {}) => request(`/api/agent/skills${qs(params)}`),
    getSkill: (name) => request(`/api/agent/skills/${encodeURIComponent(name)}`),
    saveSkill: (body) => request('/api/agent/skills', { method: 'POST', body }),
    deleteSkill: (name) => request(`/api/agent/skills/${encodeURIComponent(name)}`, { method: 'DELETE' }),
    executeSkill: (name, body = {}) =>
      request(`/api/agent/skills/${encodeURIComponent(name)}/execute`, { method: 'POST', body }),
    sessions: (limit = 30) => request(`/api/agent/sessions${qs({ limit })}`),
    createSession: (body = {}) => request('/api/agent/sessions', { method: 'POST', body }),
    getSession: (sessionId) => request(`/api/agent/sessions/${encodeURIComponent(sessionId)}`),
    chat: (body) => request('/api/agent/chat', { method: 'POST', body }),
    logs: (limit = 40) => request(`/api/agent/logs${qs({ limit })}`),
  },

  // ---------------- v3. 16 Flagship Giant OSS Components & Connectors ----------------
  connectors: {
    list: (category = '') => request(`/api/connectors${qs({ category })}`),
    configure: (connectorId, body) =>
      request(`/api/connectors/${encodeURIComponent(connectorId)}/configure`, { method: 'POST', body }),
    probe: (connectorId) =>
      request(`/api/connectors/${encodeURIComponent(connectorId)}/probe`, { method: 'POST' }),
    probeAll: () => request('/api/connectors/probe-all', { method: 'POST' }),
    invoke: (connectorId, body = {}) =>
      request(`/api/connectors/${encodeURIComponent(connectorId)}/invoke`, { method: 'POST', body }),
    blueprints: () => request('/api/connectors/blueprints'),
  },

  // ---------------- v3. One-Click Full-Pipeline Autopilot ----------------
  autopilot: {
    presets: () => request('/api/autopilot/presets'),
    runs: (limit = 25) => request(`/api/autopilot/runs${qs({ limit })}`),
    getRun: (runId) => request(`/api/autopilot/runs/${encodeURIComponent(runId)}`),
    start: (body) => request('/api/autopilot/start', { method: 'POST', body }),
    runSync: (body) => request('/api/autopilot/run-sync', { method: 'POST', body }),
  },

  // ---------------- v3. Content Calendar & Cron Automation ----------------
  calendar: {
    items: (params = {}) => request(`/api/calendar/items${qs(params)}`),
    createItem: (body) => request('/api/calendar/items', { method: 'POST', body }),
    updateItem: (itemId, body) =>
      request(`/api/calendar/items/${encodeURIComponent(itemId)}`, { method: 'PATCH', body }),
    deleteItem: (itemId) =>
      request(`/api/calendar/items/${encodeURIComponent(itemId)}`, { method: 'DELETE' }),
    rules: () => request('/api/calendar/rules'),
    createRule: (body) => request('/api/calendar/rules', { method: 'POST', body }),
    toggleRule: (ruleId, enabled) =>
      request(`/api/calendar/rules/${encodeURIComponent(ruleId)}/toggle`, {
        method: 'PATCH',
        body: { enabled },
      }),
    triggerRule: (ruleId) =>
      request(`/api/calendar/rules/${encodeURIComponent(ruleId)}/trigger`, { method: 'POST' }),
    deleteRule: (ruleId) =>
      request(`/api/calendar/rules/${encodeURIComponent(ruleId)}`, { method: 'DELETE' }),
  },

  // ---------------- v3. Creator Subscriptions & Clean Reader ----------------
  subscriptions: {
    templates: () => request('/api/subscriptions/templates'),
    list: () => request('/api/subscriptions'),
    add: (body) => request('/api/subscriptions', { method: 'POST', body }),
    toggle: (subId, enabled) =>
      request(`/api/subscriptions/${encodeURIComponent(subId)}/toggle`, {
        method: 'PATCH',
        body: { enabled },
      }),
    remove: (subId) =>
      request(`/api/subscriptions/${encodeURIComponent(subId)}`, { method: 'DELETE' }),
    syncOne: (subId) =>
      request(`/api/subscriptions/${encodeURIComponent(subId)}/sync`, { method: 'POST' }),
    syncAll: () => request('/api/subscriptions/sync-all', { method: 'POST' }),
    extractReader: (body) =>
      request('/api/subscriptions/reader-extract', { method: 'POST', body }),
  },

  // ---------------- v3. Editorial Visual Charts, Flowcharts & Quote Posters ----------------
  charts: {
    list: (params = {}) => request(`/api/charts${qs(params)}`),
    comparison: (body) => request('/api/charts/comparison', { method: 'POST', body }),
    radar: (body) => request('/api/charts/radar', { method: 'POST', body }),
    flowchart: (body) => request('/api/charts/flowchart', { method: 'POST', body }),
    quotePoster: (body) => request('/api/charts/quote-poster', { method: 'POST', body }),
    autoForArticle: (articleId, body = {}) =>
      request(`/api/charts/auto-for-article/${encodeURIComponent(articleId)}`, {
        method: 'POST',
        body,
      }),
  },

  // ---------------- v3. Dual-Host Conversational Podcast [阿泽 × 知夏] ----------------
  podcast: {
    list: (limit = 30) => request(`/api/podcast/episodes${qs({ limit })}`),
    generateScript: (body) => request('/api/podcast/script', { method: 'POST', body }),
    renderEpisode: (body) => request('/api/podcast/render', { method: 'POST', body }),
  },

  // ---------------- v3. JianYing Pro / CapCut Draft Exporter ----------------
  jianying: {
    list: () => request('/api/jianying/exports'),
    exportProject: (projectId) =>
      request(`/api/jianying/export/${encodeURIComponent(projectId)}`, { method: 'POST' }),
    inspect: (body) => request('/api/jianying/inspect', { method: 'POST', body }),
  },

  // ---------------- v3. OmniCut Built-in 5-Track JianYing/AE NLE & Keyframe Studio ----------------
  nle: {
    capabilities: () => request('/api/nle/capabilities'),
    projects: (limit = 30) => request(`/api/nle/projects${qs({ limit })}`),
    createProject: (body) => request('/api/nle/projects', { method: 'POST', body }),
    getProject: (projectId) => request(`/api/nle/projects/${encodeURIComponent(projectId)}`),
    saveProject: (projectId, body) =>
      request(`/api/nle/projects/${encodeURIComponent(projectId)}`, { method: 'PUT', body }),
    importSource: (body) => request('/api/nle/import', { method: 'POST', body }),
    aiEdit: (projectId, body) =>
      request(`/api/nle/projects/${encodeURIComponent(projectId)}/ai-edit`, { method: 'POST', body }),
    render: (projectId, body = { resolution: '720p', backend_engine: 'mlt_melt' }) =>
      request(`/api/nle/projects/${encodeURIComponent(projectId)}/render`, { method: 'POST', body }),
    exportJianying: (projectId) =>
      request(`/api/nle/projects/${encodeURIComponent(projectId)}/export-jianying`, { method: 'POST' }),
    exportInterchange: (projectId, body) =>
      request(`/api/nle/projects/${encodeURIComponent(projectId)}/export-interchange`, { method: 'POST', body }),
  },

  // ---------------- v3. Multi-Platform Video & B-Roll Harvester ----------------
  harvester: {
    capabilities: () => request('/api/harvester/capabilities'),
    probe: (body) => request('/api/harvester/probe', { method: 'POST', body }),
    download: (body) => request('/api/harvester/download', { method: 'POST', body }),
    batch: (body) => request('/api/harvester/batch', { method: 'POST', body }),
    searchBroll: (params = {}) => request(`/api/harvester/broll/search${qs(params)}`),
    downloadBroll: (body) => request('/api/harvester/broll/download', { method: 'POST', body }),
    sliceShots: (body) => request('/api/harvester/slice-shots', { method: 'POST', body }),
    extractAudioSubs: (body) => request('/api/harvester/extract-audio-subs', { method: 'POST', body }),
    library: (params = {}) => request(`/api/harvester/library${qs(params)}`),
    tagItem: (itemId, body) =>
      request(`/api/harvester/library/${encodeURIComponent(itemId)}/tags`, { method: 'PATCH', body }),
    deleteItem: (itemId) =>
      request(`/api/harvester/library/${encodeURIComponent(itemId)}`, { method: 'DELETE' }),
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

  // ---------------- 06. AI Video Studio & Digital Human PiP ----------------
  video: {
    voices: () => request('/api/video/voices'),
    subtitleStyles: () => request('/api/video/subtitle-styles'),
    bgmStyles: () => request('/api/video/bgm-styles'),
    avatars: () => request('/api/video/avatars'),
    projects: (limit = 40) => request(`/api/video/projects${qs({ limit })}`),
    getProject: (projectId) => request(`/api/video/projects/${encodeURIComponent(projectId)}`),
    createProject: (body) => request('/api/video/projects', { method: 'POST', body }),
    updateProject: (projectId, body) =>
      request(`/api/video/projects/${encodeURIComponent(projectId)}`, { method: 'PUT', body }),
    renderProject: (projectId) =>
      request(`/api/video/projects/${encodeURIComponent(projectId)}/render`, { method: 'POST' }),
    generateCover: (projectId) =>
      request(`/api/video/projects/${encodeURIComponent(projectId)}/cover`, { method: 'POST' }),
    applyPip: (projectId, body = {}) =>
      request(`/api/video/projects/${encodeURIComponent(projectId)}/pip`, {
        method: 'POST',
        body,
      }),
    deleteProject: (projectId) =>
      request(`/api/video/projects/${encodeURIComponent(projectId)}`, { method: 'DELETE' }),
  },

  // ---------------- 07. Five-Platform Compliance, Title A/B Scorer & Publisher ----------------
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
    generateAbTitles: (body) =>
      request('/api/publish/ab-titles/generate', { method: 'POST', body }),
    scoreAbTitles: (body) =>
      request('/api/publish/ab-titles/score', { method: 'POST', body }),
  },
};
