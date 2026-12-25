/**
 * OmniMedia Studio (声浪工坊) — Strictly-Typed Unified REST API Client (v3)
 *
 * 1:1 complete TypeScript contract across all 160+ FastAPI endpoints:
 *   /api/system/*         Overview, health, architecture, desktop-info, events, tasks + SSE, settings, persona, oss-matrix, voices, themes
 *   /api/trinity/*        Principles, campaigns, benchmark, wechat, douyin, bilibili-long, run-full
 *   /api/agent/*          Summary, super-roster, super-mission, tools, invoke, mcp-manifest, skills CRUD/execute, sessions, chat, logs
 *   /api/connectors/*     16 flagship OSS connectors list, get, configure, probe, probe-all, invoke, blueprints
 *   /api/autopilot/*      Presets, runs, detail, async start, sync run
 *   /api/calendar/*       5-stage Kanban items CRUD & Cron rules CRUD/toggle/trigger
 *   /api/subscriptions/*  RSS templates, creator subscriptions CRUD/toggle/sync, clean reader extract
 *   /api/charts/*         Comparison, radar, flowchart, quote-poster, auto-for-article
 *   /api/podcast/*        Dual-host [阿泽 × 知夏] episodes, script generator, episode render
 *   /api/jianying/*       JianYing Pro / CapCut microsecond draft export, list & inspect
 *   /api/nle/*            OmniCut 5-track NLE capabilities, projects CRUD, import, ai-edit, render, export-jianying, export-interchange, auto-scene-cut, keyframes
 *   /api/harvester/*      Multi-platform video probe/download/batch, B-Roll search/download, shot slicer, audio/subs, library CRUD
 *   /api/aihot/*          Dual-score items, ingest, clusters, periodicals, leaderboard, prompts, SelectBench, sources, RSS/llms.txt
 *   /api/crawlers/*       16-platform trends, refresh, URL full-text scraper
 *   /api/replicator/*     Topic dossiers, video/article disassembly, clone, originality audit
 *   /api/extractor/*      Assets, Bilibili hot pick, extract, upload, FFmpeg dewatermark & dHash clean
 *   /api/editorial/*      Themes, articles CRUD, generate, render, HKR evaluation, cover, 3:4 social cards, 4-platform rewrite
 *   /api/video/*          Voices, subtitle/BGM styles, avatars, video projects CRUD, render, cover, Digital Human PiP
 *   /api/publish/*        5-platform specs, accounts, Playwright cookies, check, compliance validate, autofix, execute, jobs, Title A/B CTR scorer
 */

import type {
  AsyncTaskRecord,
  CreatorPersona,
  SystemArchitecture,
  SystemHealth,
  SystemSettings,
  TrinityBenchmarkInput,
  TrinityRunFullInput,
} from '@/types/models';

export type QueryParams = Record<string, string | number | boolean | null | undefined>;

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  formData?: FormData;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export class ApiError extends Error {
  status: number;
  payload: unknown;

  constructor(message: string, status = 500, payload: unknown = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
  }
}

export function qs(params: QueryParams = {}): string {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') {
      sp.set(k, String(v));
    }
  });
  const s = sp.toString();
  return s ? `?${s}` : '';
}

export async function request<T = any>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, formData, headers = {}, signal } = options;
  const fetchHeaders: Record<string, string> = { ...headers };
  const fetchOpts: RequestInit = {
    method,
    headers: fetchHeaders,
    signal,
  };

  if (formData) {
    fetchOpts.body = formData;
  } else if (body !== undefined) {
    fetchHeaders['Content-Type'] = 'application/json';
    fetchOpts.body = JSON.stringify(body);
  }

  let res: Response;
  try {
    res = await fetch(path, fetchOpts);
  } catch (err) {
    const msg = err instanceof Error ? err.message : '无法连接后端服务';
    throw new ApiError(`网络请求失败: ${msg}`, 0);
  }

  const contentType = res.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  const payload: any = isJson
    ? await res.json().catch(() => null)
    : await res.text().catch(() => '');

  if (!res.ok) {
    const detail =
      (payload && typeof payload === 'object' && (payload.detail || payload.error || payload.message)) ||
      (typeof payload === 'string' && payload.slice(0, 200)) ||
      `HTTP ${res.status}`;
    throw new ApiError(
      typeof detail === 'string' ? detail : JSON.stringify(detail),
      res.status,
      payload,
    );
  }

  return payload as T;
}

export const FEED_LINKS = {
  selectedRss: '/api/aihot/feeds/selected.xml',
  dailyRss: '/api/aihot/feeds/daily.xml',
  llmsTxt: '/api/aihot/llms.txt',
} as const;

export const api = {
  // ---------------- 00. System & Architecture Observability ----------------
  system: {
    overview: () => request<Record<string, any>>('/api/system/overview'),
    health: () => request<SystemHealth>('/api/system/health'),
    architecture: () => request<SystemArchitecture>('/api/system/architecture'),
    desktopInfo: () => request<Record<string, any>>('/api/system/desktop-info'),
    events: (limit = 30) => request<any>(`/api/system/events${qs({ limit })}`),
    tasks: (limit = 25) => request<any>(`/api/system/tasks${qs({ limit })}`),
    task: (taskId: string | number) =>
      request<any>(`/api/system/tasks/${encodeURIComponent(String(taskId))}`),
    taskStreamUrl: (taskId: string | number) =>
      `/api/system/tasks/${encodeURIComponent(String(taskId))}/stream`,
    getSettings: () => request<SystemSettings>('/api/system/settings'),
    saveSettings: (data: Record<string, unknown>) =>
      request<any>('/api/system/settings', { method: 'PUT', body: data }),
    getPersona: () => request<CreatorPersona>('/api/system/persona'),
    savePersona: (data: Record<string, unknown>) =>
      request<any>('/api/system/persona', { method: 'PUT', body: data }),
    ossMatrix: () => request<any>('/api/system/oss-matrix'),
    voices: () => request<any>('/api/system/voices'),
    themes: () => request<any>('/api/system/themes'),
  },

  // ---------------- v3. First-Principles Flagship Trinity ----------------
  trinity: {
    principles: () => request<any>('/api/trinity/principles'),
    campaigns: (limit = 25) => request<any>(`/api/trinity/campaigns${qs({ limit })}`),
    getCampaign: (campaignId: string | number) =>
      request<any>(`/api/trinity/campaigns/${encodeURIComponent(String(campaignId))}`),
    benchmark: (body: TrinityBenchmarkInput | Record<string, unknown>) =>
      request<any>('/api/trinity/benchmark', { method: 'POST', body }),
    wechat: (campaignId: string | number, body: Record<string, unknown> = {}) =>
      request<any>(`/api/trinity/campaigns/${encodeURIComponent(String(campaignId))}/wechat`, {
        method: 'POST',
        body,
      }),
    douyin: (campaignId: string | number, body: Record<string, unknown> = {}) =>
      request<any>(`/api/trinity/campaigns/${encodeURIComponent(String(campaignId))}/douyin`, {
        method: 'POST',
        body,
      }),
    bilibiliLong: (campaignId: string | number, body: Record<string, unknown> = {}) =>
      request<any>(
        `/api/trinity/campaigns/${encodeURIComponent(String(campaignId))}/bilibili-long`,
        {
          method: 'POST',
          body,
        },
      ),
    runFull: (body: TrinityRunFullInput | Record<string, unknown>) =>
      request<any>('/api/trinity/run-full', { method: 'POST', body }),
  },

  // ---------------- v3. Dual-Mode Agent, Super Agent & Skill Runtime ----------------
  agent: {
    summary: () => request<any>('/api/agent/summary'),
    superRoster: () => request<any>('/api/agent/super-roster'),
    superMission: (body: Record<string, unknown>) =>
      request<any>('/api/agent/super-mission', { method: 'POST', body }),
    tools: (params: QueryParams = {}) => request<any>(`/api/agent/tools${qs(params)}`),
    invokeTool: (toolName: string, body: Record<string, unknown> = {}) =>
      request<any>(`/api/agent/tools/${encodeURIComponent(toolName)}/invoke`, {
        method: 'POST',
        body,
      }),
    mcpManifest: () => request<any>('/api/agent/mcp-manifest'),
    skills: (params: QueryParams = {}) => request<any>(`/api/agent/skills${qs(params)}`),
    getSkill: (name: string) => request<any>(`/api/agent/skills/${encodeURIComponent(name)}`),
    saveSkill: (body: Record<string, unknown>) =>
      request<any>('/api/agent/skills', { method: 'POST', body }),
    deleteSkill: (name: string) =>
      request<any>(`/api/agent/skills/${encodeURIComponent(name)}`, { method: 'DELETE' }),
    executeSkill: (name: string, body: Record<string, unknown> = {}) =>
      request<any>(`/api/agent/skills/${encodeURIComponent(name)}/execute`, {
        method: 'POST',
        body,
      }),
    sessions: (limit = 30) => request<any>(`/api/agent/sessions${qs({ limit })}`),
    createSession: (body: Record<string, unknown> = {}) =>
      request<any>('/api/agent/sessions', { method: 'POST', body }),
    getSession: (sessionId: string | number) =>
      request<any>(`/api/agent/sessions/${encodeURIComponent(String(sessionId))}`),
    chat: (
      body: {
        prompt: string;
        session_id?: string;
        skill_name?: string;
        allowed_tools?: string[];
        max_steps?: number;
        task_id?: string | number;
        ui_context?: Record<string, unknown>;
        harness_driver?: string;
        permission_mode?: string;
        entity_refs?: string[];
      } & Record<string, unknown>,
    ) => request<any>('/api/agent/chat', { method: 'POST', body }),
    copilot: (body: Record<string, unknown>) =>
      request<any>('/api/agent/copilot', { method: 'POST', body }),
    parityMatrix: () => request<any>('/api/agent/parity-matrix'),
    logs: (limit = 40) => request<any>(`/api/agent/logs${qs({ limit })}`),
  },

  // ---------------- v4. Business Domain · Entity · Live Instance Ontology ----------------
  ontology: {
    overview: () => request<any>('/api/ontology/overview'),
    domains: () => request<any>('/api/ontology/domains'),
    entities: () => request<any>('/api/ontology/entities'),
    getEntity: (entityKey: string) =>
      request<any>(`/api/ontology/entities/${encodeURIComponent(entityKey)}`),
    instances: (entityKey: string, params: QueryParams = {}) =>
      request<any>(`/api/ontology/entities/${encodeURIComponent(entityKey)}/instances${qs(params)}`),
    getInstance: (entityKey: string, instanceId: string | number) =>
      request<any>(
        `/api/ontology/instances/${encodeURIComponent(entityKey)}/${encodeURIComponent(String(instanceId))}`,
      ),
    actOnInstance: (
      entityKey: string,
      instanceId: string | number,
      body: { tool_name: string; arguments?: Record<string, unknown> },
    ) =>
      request<any>(
        `/api/ontology/instances/${encodeURIComponent(entityKey)}/${encodeURIComponent(String(instanceId))}/act`,
        {
          method: 'POST',
          body,
        },
      ),
    resolveMentions: (body: { text?: string; refs?: string[]; active_view?: string }) =>
      request<any>('/api/ontology/resolve-mentions', { method: 'POST', body }),
  },

  // ---------------- v4. Universal Agent Harness (Claude SDK / DeepSeek dsh / OpenAI+MCP / Local) ----------------
  harness: {
    architecture: () => request<any>('/api/harness/architecture'),
    drivers: () => request<any>('/api/harness/drivers'),
    saveConfig: (body: Record<string, unknown>) =>
      request<any>('/api/harness/config', { method: 'POST', body }),
    run: (body: Record<string, unknown>) =>
      request<any>('/api/harness/run', { method: 'POST', body }),
    mcpRpc: (body: Record<string, unknown>) =>
      request<any>('/api/harness/mcp', { method: 'POST', body }),
    exportCordisPatch: () => request<any>('/api/harness/export/cordis-patch'),
    exportClaudeSdkConfig: () => request<any>('/api/harness/export/claude-sdk-config'),
  },

  // ---------------- v3. 16 Flagship Giant OSS Components & Connectors ----------------
  connectors: {
    list: (category = '') => request<any>(`/api/connectors${qs({ category })}`),
    get: (connectorId: string) =>
      request<any>(`/api/connectors/${encodeURIComponent(connectorId)}`),
    configure: (connectorId: string, body: Record<string, unknown>) =>
      request<any>(`/api/connectors/${encodeURIComponent(connectorId)}/configure`, {
        method: 'POST',
        body,
      }),
    probe: (connectorId: string) =>
      request<any>(`/api/connectors/${encodeURIComponent(connectorId)}/probe`, { method: 'POST' }),
    probeAll: () => request<any>('/api/connectors/probe-all', { method: 'POST' }),
    invoke: (connectorId: string, body: Record<string, unknown> = {}) =>
      request<any>(`/api/connectors/${encodeURIComponent(connectorId)}/invoke`, {
        method: 'POST',
        body,
      }),
    blueprints: () => request<any>('/api/connectors/blueprints'),
  },

  // ---------------- v3. One-Click Full-Pipeline Autopilot ----------------
  autopilot: {
    presets: () => request<any>('/api/autopilot/presets'),
    runs: (limit = 25) => request<any>(`/api/autopilot/runs${qs({ limit })}`),
    getRun: (runId: string | number) =>
      request<any>(`/api/autopilot/runs/${encodeURIComponent(String(runId))}`),
    start: (body: Record<string, unknown>) =>
      request<any>('/api/autopilot/start', { method: 'POST', body }),
    runSync: (body: Record<string, unknown>) =>
      request<any>('/api/autopilot/run-sync', { method: 'POST', body }),
  },

  // ---------------- v3. Content Calendar & Cron Automation ----------------
  calendar: {
    items: (params: QueryParams = {}) => request<any>(`/api/calendar/items${qs(params)}`),
    createItem: (body: Record<string, unknown>) =>
      request<any>('/api/calendar/items', { method: 'POST', body }),
    updateItem: (itemId: string | number, body: Record<string, unknown>) =>
      request<any>(`/api/calendar/items/${encodeURIComponent(String(itemId))}`, {
        method: 'PATCH',
        body,
      }),
    deleteItem: (itemId: string | number) =>
      request<any>(`/api/calendar/items/${encodeURIComponent(String(itemId))}`, {
        method: 'DELETE',
      }),
    rules: () => request<any>('/api/calendar/rules'),
    createRule: (body: Record<string, unknown>) =>
      request<any>('/api/calendar/rules', { method: 'POST', body }),
    toggleRule: (ruleId: string | number, enabled: boolean) =>
      request<any>(`/api/calendar/rules/${encodeURIComponent(String(ruleId))}/toggle`, {
        method: 'PATCH',
        body: { enabled },
      }),
    triggerRule: (ruleId: string | number) =>
      request<any>(`/api/calendar/rules/${encodeURIComponent(String(ruleId))}/trigger`, {
        method: 'POST',
      }),
    deleteRule: (ruleId: string | number) =>
      request<any>(`/api/calendar/rules/${encodeURIComponent(String(ruleId))}`, {
        method: 'DELETE',
      }),
  },

  // ---------------- v3. Creator Subscriptions & Clean Reader ----------------
  subscriptions: {
    templates: () => request<any>('/api/subscriptions/templates'),
    list: () => request<any>('/api/subscriptions'),
    add: (body: Record<string, unknown>) =>
      request<any>('/api/subscriptions', { method: 'POST', body }),
    toggle: (subId: string | number, enabled: boolean) =>
      request<any>(`/api/subscriptions/${encodeURIComponent(String(subId))}/toggle`, {
        method: 'PATCH',
        body: { enabled },
      }),
    remove: (subId: string | number) =>
      request<any>(`/api/subscriptions/${encodeURIComponent(String(subId))}`, {
        method: 'DELETE',
      }),
    syncOne: (subId: string | number) =>
      request<any>(`/api/subscriptions/${encodeURIComponent(String(subId))}/sync`, {
        method: 'POST',
      }),
    syncAll: () => request<any>('/api/subscriptions/sync-all', { method: 'POST' }),
    extractReader: (body: Record<string, unknown>) =>
      request<any>('/api/subscriptions/reader-extract', { method: 'POST', body }),
  },

  // ---------------- v3. Editorial Visual Charts, Flowcharts & Quote Posters ----------------
  charts: {
    list: (params: QueryParams = {}) => request<any>(`/api/charts${qs(params)}`),
    comparison: (body: Record<string, unknown>) =>
      request<any>('/api/charts/comparison', { method: 'POST', body }),
    radar: (body: Record<string, unknown>) =>
      request<any>('/api/charts/radar', { method: 'POST', body }),
    flowchart: (body: Record<string, unknown>) =>
      request<any>('/api/charts/flowchart', { method: 'POST', body }),
    quotePoster: (body: Record<string, unknown>) =>
      request<any>('/api/charts/quote-poster', { method: 'POST', body }),
    autoForArticle: (articleId: string | number, body: Record<string, unknown> = {}) =>
      request<any>(`/api/charts/auto-for-article/${encodeURIComponent(String(articleId))}`, {
        method: 'POST',
        body,
      }),
  },

  // ---------------- v3. Dual-Host Conversational Podcast [阿泽 × 知夏] ----------------
  podcast: {
    list: (limit = 30) => request<any>(`/api/podcast/episodes${qs({ limit })}`),
    generateScript: (body: Record<string, unknown>) =>
      request<any>('/api/podcast/script', { method: 'POST', body }),
    renderEpisode: (body: Record<string, unknown>) =>
      request<any>('/api/podcast/render', { method: 'POST', body }),
  },

  // ---------------- v3. JianYing Pro / CapCut Draft Exporter ----------------
  jianying: {
    list: () => request<any>('/api/jianying/exports'),
    exportProject: (projectId: string | number) =>
      request<any>(`/api/jianying/export/${encodeURIComponent(String(projectId))}`, {
        method: 'POST',
      }),
    inspect: (body: Record<string, unknown>) =>
      request<any>('/api/jianying/inspect', { method: 'POST', body }),
  },

  // ---------------- v3. OmniCut Built-in 5-Track NLE & Keyframe Studio ----------------
  nle: {
    capabilities: () => request<any>('/api/nle/capabilities'),
    projects: (limit = 30) => request<any>(`/api/nle/projects${qs({ limit })}`),
    createProject: (body: Record<string, unknown>) =>
      request<any>('/api/nle/projects', { method: 'POST', body }),
    getProject: (projectId: string | number) =>
      request<any>(`/api/nle/projects/${encodeURIComponent(String(projectId))}`),
    saveProject: (projectId: string | number, body: Record<string, unknown>) =>
      request<any>(`/api/nle/projects/${encodeURIComponent(String(projectId))}`, {
        method: 'PUT',
        body,
      }),
    deleteProject: (projectId: string | number) =>
      request<any>(`/api/nle/projects/${encodeURIComponent(String(projectId))}`, {
        method: 'DELETE',
      }),
    importSource: (body: Record<string, unknown>) =>
      request<any>('/api/nle/import', { method: 'POST', body }),
    aiEdit: (projectId: string | number, body: Record<string, unknown>) =>
      request<any>(`/api/nle/projects/${encodeURIComponent(String(projectId))}/ai-edit`, {
        method: 'POST',
        body,
      }),
    render: (
      projectId: string | number,
      body: Record<string, unknown> = { resolution: '720p', backend_engine: 'mlt_melt' },
    ) =>
      request<any>(`/api/nle/projects/${encodeURIComponent(String(projectId))}/render`, {
        method: 'POST',
        body,
      }),
    exportJianying: (projectId: string | number) =>
      request<any>(`/api/nle/projects/${encodeURIComponent(String(projectId))}/export-jianying`, {
        method: 'POST',
      }),
    exportInterchange: (projectId: string | number, body: Record<string, unknown>) =>
      request<any>(
        `/api/nle/projects/${encodeURIComponent(String(projectId))}/export-interchange`,
        {
          method: 'POST',
          body,
        },
      ),
    autoSceneCut: (projectId: string | number, body: Record<string, unknown> = {}) =>
      request<any>(`/api/nle/projects/${encodeURIComponent(String(projectId))}/auto-scene-cut`, {
        method: 'POST',
        body,
      }),
    evaluateKeyframes: (body: Record<string, unknown>) =>
      request<any>('/api/nle/keyframes/evaluate', { method: 'POST', body }),
  },

  // ---------------- v3. Multi-Platform Video & B-Roll Harvester ----------------
  harvester: {
    capabilities: () => request<any>('/api/harvester/capabilities'),
    probe: (body: Record<string, unknown>) =>
      request<any>('/api/harvester/probe', { method: 'POST', body }),
    download: (body: Record<string, unknown>) =>
      request<any>('/api/harvester/download', { method: 'POST', body }),
    batch: (body: Record<string, unknown>) =>
      request<any>('/api/harvester/batch', { method: 'POST', body }),
    searchBroll: (params: QueryParams = {}) =>
      request<any>(`/api/harvester/broll/search${qs(params)}`),
    downloadBroll: (body: Record<string, unknown>) =>
      request<any>('/api/harvester/broll/download', { method: 'POST', body }),
    sliceShots: (body: Record<string, unknown>) =>
      request<any>('/api/harvester/slice-shots', { method: 'POST', body }),
    extractAudioSubs: (body: Record<string, unknown>) =>
      request<any>('/api/harvester/extract-audio-subs', { method: 'POST', body }),
    library: (params: QueryParams = {}) => request<any>(`/api/harvester/library${qs(params)}`),
    tagItem: (itemId: string | number, body: Record<string, unknown>) =>
      request<any>(`/api/harvester/library/${encodeURIComponent(String(itemId))}/tags`, {
        method: 'PATCH',
        body,
      }),
    deleteItem: (itemId: string | number) =>
      request<any>(`/api/harvester/library/${encodeURIComponent(String(itemId))}`, {
        method: 'DELETE',
      }),
  },

  // ---------------- 01. AIHOT ----------------
  aihot: {
    items: (params: QueryParams = {}) => request<any>(`/api/aihot/items${qs(params)}`),
    ingest: (body: Record<string, unknown> = {}) =>
      request<any>('/api/aihot/ingest', { method: 'POST', body }),
    clusters: (params: QueryParams = {}) => request<any>(`/api/aihot/clusters${qs(params)}`),
    rebuildClusters: () => request<any>('/api/aihot/clusters/rebuild', { method: 'POST' }),
    lockCluster: (clusterId: string | number, locked: boolean) =>
      request<any>(`/api/aihot/clusters/${encodeURIComponent(String(clusterId))}/lock`, {
        method: 'PATCH',
        body: { locked },
      }),
    periodicals: (period_type = '') =>
      request<any>(`/api/aihot/periodicals${qs({ period_type })}`),
    compilePeriodical: (body: Record<string, unknown>) =>
      request<any>('/api/aihot/periodicals/compile', { method: 'POST', body }),
    periodicalToArticle: (periodicalId: string | number) =>
      request<any>(
        `/api/aihot/periodicals/${encodeURIComponent(String(periodicalId))}/to-article`,
        { method: 'POST' },
      ),
    periodicalToVideo: (periodicalId: string | number) =>
      request<any>(`/api/aihot/periodicals/${encodeURIComponent(String(periodicalId))}/to-video`, {
        method: 'POST',
      }),
    leaderboard: (category = '') => request<any>(`/api/aihot/leaderboard${qs({ category })}`),
    prompts: () => request<any>('/api/aihot/prompts'),
    getPrompt: (name: string) => request<any>(`/api/aihot/prompts/${encodeURIComponent(name)}`),
    savePrompt: (name: string, content: string) =>
      request<any>(`/api/aihot/prompts/${encodeURIComponent(name)}`, {
        method: 'PUT',
        body: { content },
      }),
    selectBenchRuns: () => request<any>('/api/aihot/selectbench/runs'),
    runSelectBench: (body: Record<string, unknown> = {}) =>
      request<any>('/api/aihot/selectbench/run', { method: 'POST', body }),
    sources: () => request<any>('/api/aihot/sources'),
    addSource: (body: Record<string, unknown>) =>
      request<any>('/api/aihot/sources', { method: 'POST', body }),
    updateSource: (sourceId: string | number, body: Record<string, unknown>) =>
      request<any>(`/api/aihot/sources/${encodeURIComponent(String(sourceId))}`, {
        method: 'PATCH',
        body,
      }),
    deleteSource: (sourceId: string | number) =>
      request<any>(`/api/aihot/sources/${encodeURIComponent(String(sourceId))}`, {
        method: 'DELETE',
      }),
  },

  // ---------------- 02. Omni Crawlers ----------------
  crawlers: {
    platforms: () => request<any>('/api/crawlers/platforms'),
    trends: (params: QueryParams = {}) => request<any>(`/api/crawlers/trends${qs(params)}`),
    refresh: (platforms?: string[]) =>
      request<any>('/api/crawlers/refresh', {
        method: 'POST',
        body: platforms && platforms.length ? { platforms } : {},
      }),
    scraped: (limit = 40) => request<any>(`/api/crawlers/scraped${qs({ limit })}`),
    scrapeUrl: (url: string) =>
      request<any>('/api/crawlers/scrape', { method: 'POST', body: { url } }),
    deleteScraped: (scrapedId: string | number) =>
      request<any>(`/api/crawlers/scraped/${encodeURIComponent(String(scrapedId))}`, {
        method: 'DELETE',
      }),
  },

  // ---------------- 03. Viral Replicator Lab ----------------
  replicator: {
    dossiers: (limit = 40) => request<any>(`/api/replicator/dossiers${qs({ limit })}`),
    getDossier: (dossierId: string | number) =>
      request<any>(`/api/replicator/dossiers/${encodeURIComponent(String(dossierId))}`),
    createDossier: (body: Record<string, unknown>) =>
      request<any>('/api/replicator/dossiers', { method: 'POST', body }),
    deleteDossier: (dossierId: string | number) =>
      request<any>(`/api/replicator/dossiers/${encodeURIComponent(String(dossierId))}`, {
        method: 'DELETE',
      }),
    disassemblies: (params: QueryParams = {}) =>
      request<any>(`/api/replicator/disassemblies${qs(params)}`),
    disassembleVideo: (body: Record<string, unknown>) =>
      request<any>('/api/replicator/disassemble/video', { method: 'POST', body }),
    disassembleArticle: (body: Record<string, unknown>) =>
      request<any>('/api/replicator/disassemble/article', { method: 'POST', body }),
    cloneVideo: (body: Record<string, unknown>) =>
      request<any>('/api/replicator/clone/video', { method: 'POST', body }),
    cloneArticle: (body: Record<string, unknown>) =>
      request<any>('/api/replicator/clone/article', { method: 'POST', body }),
    audit: (body: Record<string, unknown>) =>
      request<any>('/api/replicator/audit', { method: 'POST', body }),
  },

  // ---------------- 04. Extractor & Dewatermark ----------------
  extractor: {
    assets: (params: QueryParams = {}) => request<any>(`/api/extractor/assets${qs(params)}`),
    bilibiliHot: (limit = 12) => request<any>(`/api/extractor/bilibili-hot${qs({ limit })}`),
    extract: (body: Record<string, unknown>) =>
      request<any>('/api/extractor/extract', { method: 'POST', body }),
    upload: (file: File, title = '') => {
      const fd = new FormData();
      fd.append('file', file);
      if (title) fd.append('title', title);
      return request<any>('/api/extractor/upload', { method: 'POST', formData: fd });
    },
    clean: (assetId: string | number, body: Record<string, unknown>) =>
      request<any>(`/api/extractor/assets/${encodeURIComponent(String(assetId))}/clean`, {
        method: 'POST',
        body,
      }),
    deleteAsset: (assetId: string | number) =>
      request<any>(`/api/extractor/assets/${encodeURIComponent(String(assetId))}`, {
        method: 'DELETE',
      }),
  },

  // ---------------- 05. Editorial Studio ----------------
  editorial: {
    themes: () => request<any>('/api/editorial/themes'),
    articles: (limit = 40) => request<any>(`/api/editorial/articles${qs({ limit })}`),
    getArticle: (articleId: string | number) =>
      request<any>(`/api/editorial/articles/${encodeURIComponent(String(articleId))}`),
    generate: (body: Record<string, unknown>) =>
      request<any>('/api/editorial/articles/generate', { method: 'POST', body }),
    update: (articleId: string | number, body: Record<string, unknown>) =>
      request<any>(`/api/editorial/articles/${encodeURIComponent(String(articleId))}`, {
        method: 'PUT',
        body,
      }),
    render: (articleId: string | number, body: Record<string, unknown>) =>
      request<any>(`/api/editorial/articles/${encodeURIComponent(String(articleId))}/render`, {
        method: 'POST',
        body,
      }),
    evaluateHkr: (articleId: string | number) =>
      request<any>(`/api/editorial/articles/${encodeURIComponent(String(articleId))}/hkr`, {
        method: 'POST',
      }),
    generateCover: (articleId: string | number) =>
      request<any>(`/api/editorial/articles/${encodeURIComponent(String(articleId))}/cover`, {
        method: 'POST',
      }),
    sliceCards: (articleId: string | number, body: Record<string, unknown> = {}) =>
      request<any>(`/api/editorial/articles/${encodeURIComponent(String(articleId))}/slice-cards`, {
        method: 'POST',
        body,
      }),
    rewrite: (articleId: string | number, body: Record<string, unknown> = {}) =>
      request<any>(`/api/editorial/articles/${encodeURIComponent(String(articleId))}/rewrite`, {
        method: 'POST',
        body,
      }),
    deleteArticle: (articleId: string | number) =>
      request<any>(`/api/editorial/articles/${encodeURIComponent(String(articleId))}`, {
        method: 'DELETE',
      }),
  },

  // ---------------- 06. AI Video Studio & Digital Human PiP ----------------
  video: {
    voices: () => request<any>('/api/video/voices'),
    subtitleStyles: () => request<any>('/api/video/subtitle-styles'),
    bgmStyles: () => request<any>('/api/video/bgm-styles'),
    avatars: () => request<any>('/api/video/avatars'),
    projects: (limit = 40) => request<any>(`/api/video/projects${qs({ limit })}`),
    getProject: (projectId: string | number) =>
      request<any>(`/api/video/projects/${encodeURIComponent(String(projectId))}`),
    createProject: (body: Record<string, unknown>) =>
      request<any>('/api/video/projects', { method: 'POST', body }),
    updateProject: (projectId: string | number, body: Record<string, unknown>) =>
      request<any>(`/api/video/projects/${encodeURIComponent(String(projectId))}`, {
        method: 'PUT',
        body,
      }),
    renderProject: (projectId: string | number) =>
      request<any>(`/api/video/projects/${encodeURIComponent(String(projectId))}/render`, {
        method: 'POST',
      }),
    generateCover: (projectId: string | number) =>
      request<any>(`/api/video/projects/${encodeURIComponent(String(projectId))}/cover`, {
        method: 'POST',
      }),
    applyPip: (projectId: string | number, body: Record<string, unknown> = {}) =>
      request<any>(`/api/video/projects/${encodeURIComponent(String(projectId))}/pip`, {
        method: 'POST',
        body,
      }),
    deleteProject: (projectId: string | number) =>
      request<any>(`/api/video/projects/${encodeURIComponent(String(projectId))}`, {
        method: 'DELETE',
      }),
  },

  // ---------------- 07. Five-Platform Compliance, Title A/B Scorer & Publisher ----------------
  publish: {
    specs: () => request<any>('/api/publish/specs'),
    accounts: () => request<any>('/api/publish/accounts'),
    uploadCookieFile: (platform: string, file: File) => {
      const fd = new FormData();
      fd.append('file', file);
      return request<any>(`/api/publish/accounts/${encodeURIComponent(platform)}/cookie`, {
        method: 'POST',
        formData: fd,
      });
    },
    saveCookieJson: (platform: string, storage_state_json: string) =>
      request<any>(`/api/publish/accounts/${encodeURIComponent(platform)}/cookie`, {
        method: 'POST',
        body: { storage_state_json },
      }),
    checkAccount: (platform: string) =>
      request<any>(`/api/publish/accounts/${encodeURIComponent(platform)}/check`, {
        method: 'POST',
      }),
    validate: (body: Record<string, unknown>) =>
      request<any>('/api/publish/validate', { method: 'POST', body }),
    autofix: (body: Record<string, unknown>) =>
      request<any>('/api/publish/autofix', { method: 'POST', body }),
    execute: (body: Record<string, unknown>) =>
      request<any>('/api/publish/execute', { method: 'POST', body }),
    jobs: (limit = 40) => request<any>(`/api/publish/jobs${qs({ limit })}`),
    generateAbTitles: (body: Record<string, unknown>) =>
      request<any>('/api/publish/ab-titles/generate', { method: 'POST', body }),
    scoreAbTitles: (body: Record<string, unknown>) =>
      request<any>('/api/publish/ab-titles/score', { method: 'POST', body }),
  },
} as const;

/* ---------------- Typed Response Normalizers & SSE Task Watcher ---------------- */

export function asList<T = any>(
  res: unknown,
  keys: string[] = [
    'items',
    'data',
    'rows',
    'results',
    'list',
    'campaigns',
    'projects',
    'articles',
    'assets',
    'dossiers',
    'disassemblies',
    'trends',
    'scraped',
    'runs',
    'presets',
    'rules',
    'subscriptions',
    'templates',
    'charts',
    'episodes',
    'exports',
    'connectors',
    'tools',
    'skills',
    'sessions',
    'logs',
    'roster',
    'clusters',
    'periodicals',
    'sources',
    'prompts',
    'voices',
    'themes',
    'avatars',
    'specs',
    'accounts',
    'jobs',
    'events',
    'tasks',
    'candidates',
    'titles',
    'studios',
    'matrix',
    'domains',
    'entities',
    'instances',
    'drivers',
  ],
): T[] {
  if (Array.isArray(res)) return res as T[];
  if (!res || typeof res !== 'object') return [];
  const obj = res as Record<string, unknown>;
  for (const k of keys) {
    if (Array.isArray(obj[k])) return obj[k] as T[];
  }
  return [];
}

export function unwrap<T = any>(res: unknown, key?: string): T {
  if (!res || typeof res !== 'object') return res as T;
  const obj = res as Record<string, unknown>;
  if (key && obj[key] !== undefined) return obj[key] as T;
  return res as T;
}

export function normalizeArray<T = string>(val: unknown): T[] {
  if (Array.isArray(val)) return val as T[];
  if (typeof val === 'string' && val.trim()) {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return val
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean) as unknown as T[];
    }
  }
  return [];
}

export function normalizeObj<T extends Record<string, any> = Record<string, any>>(
  val: unknown,
): T {
  if (val && typeof val === 'object' && !Array.isArray(val)) return val as T;
  if (typeof val === 'string' && val.trim()) {
    try {
      const parsed = JSON.parse(val);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as T)
        : ({} as T);
    } catch {
      return {} as T;
    }
  }
  return {} as T;
}

export function fmtDate(iso: unknown): string {
  if (!iso) return '—';
  const d = new Date(String(iso));
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 16);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
}

export function fmtDuration(sec: unknown): string {
  const n = Number(sec || 0);
  if (!Number.isFinite(n) || n <= 0) return '0:00';
  const m = Math.floor(n / 60);
  const s = Math.floor(n % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function fmtBytes(bytes: unknown): string {
  const n = Number(bytes || 0);
  if (!n) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export async function copyPlainText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(String(text ?? ''));
    return true;
  } catch {
    if (typeof document === 'undefined') return false;
    const ta = document.createElement('textarea');
    ta.value = String(text ?? '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  }
}

export async function copyRichHtml(html: string, plainText = ''): Promise<string> {
  const fallbackText =
    plainText || html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (
    typeof window !== 'undefined' &&
    typeof ClipboardItem !== 'undefined' &&
    navigator.clipboard?.write
  ) {
    try {
      const item = new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([fallbackText], { type: 'text/plain' }),
      });
      await navigator.clipboard.write([item]);
      return 'rich';
    } catch {
      // fall through
    }
  }
  await copyPlainText(fallbackText);
  return 'plain';
}

export interface WatchTaskCallbacks {
  onProgress?: (task: AsyncTaskRecord) => void;
  onDone?: (task: AsyncTaskRecord) => void;
  onError?: (err: Error, task?: AsyncTaskRecord) => void;
  intervalMs?: number;
}

export function watchTask(
  taskId: string | number,
  { onProgress, onDone, onError, intervalMs = 1100 }: WatchTaskCallbacks = {},
): () => void {
  let stopped = false;
  let es: EventSource | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  const stop = () => {
    stopped = true;
    if (es) {
      try {
        es.close();
      } catch {
        // ignore
      }
      es = null;
    }
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  };

  const handleTaskPayload = (task: AsyncTaskRecord | null | undefined) => {
    if (stopped || !task || typeof task !== 'object') return;
    onProgress?.(task);
    const st = String(task.status || '').toLowerCase();
    if (st === 'completed' || st === 'done' || st === 'success') {
      stop();
      onDone?.(task);
    } else if (st === 'failed' || st === 'error') {
      stop();
      onError?.(new Error(task.error || task.step || '任务执行失败'), task);
    }
  };

  if (typeof window !== 'undefined' && typeof EventSource !== 'undefined') {
    try {
      es = new EventSource(api.system.taskStreamUrl(taskId));
      const parseEvt = (e: MessageEvent) => {
        try {
          const data = JSON.parse(e.data);
          handleTaskPayload(data.task || data);
        } catch {
          // ignore keepalive frames
        }
      };
      es.addEventListener('message', parseEvt);
      es.addEventListener('task_update', parseEvt as EventListener);
      es.addEventListener('error', () => {
        if (es) {
          try {
            es.close();
          } catch {
            // ignore
          }
          es = null;
        }
      });
    } catch {
      es = null;
    }
  }

  const poll = async () => {
    if (stopped) return;
    try {
      const res = await api.system.task(taskId);
      handleTaskPayload(res?.task || res);
    } catch (err) {
      if (!stopped) {
        stop();
        onError?.(err instanceof Error ? err : new Error(String(err)));
      }
    }
  };

  void poll();
  timer = setInterval(() => {
    void poll();
  }, intervalMs);

  return stop;
}
