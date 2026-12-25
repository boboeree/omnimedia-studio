/**
 * OmniMedia Studio · 声浪工坊 v3 — Main Application Bootstrapper,
 * First-Principles Progressive Disclosure (`✨ 极简起号模式` ↔ `🔧 专业全量模式`),
 * Dual-Mode Switcher (`🎛️ 传统工作台` ↔ `🤖 Agent 模式`) & Ctrl+K Command Palette.
 */

import { api } from './api.js';
import { getState, setState, subscribe, setActiveDossier } from './store.js';
import { esc, toast, getRuntime } from './ui.js';

import * as trinityView from './views/trinity_workbench.js';
import * as omnicutView from './views/omnicut_nle.js';
import * as autopilotView from './views/autopilot.js';
import * as agentView from './views/agent_studio.js';
import * as calendarView from './views/calendar.js';
import * as aihotView from './views/aihot.js';
import * as radarView from './views/radar.js';
import * as harvesterView from './views/harvester.js';
import * as replicatorView from './views/replicator.js';
import * as extractorView from './views/extractor.js';
import * as editorialView from './views/editorial.js';
import * as videoView from './views/video_studio.js';
import * as publisherView from './views/publisher.js';
import * as connectorsView from './views/connectors.js';
import * as settingsView from './views/settings.js';

const VIEWS = {
  trinity: trinityView,
  omnicut: omnicutView,
  autopilot: autopilotView,
  agent: agentView,
  calendar: calendarView,
  aihot: aihotView,
  radar: radarView,
  harvester: harvesterView,
  replicator: replicatorView,
  extractor: extractorView,
  editorial: editorialView,
  video: videoView,
  publisher: publisherView,
  connectors: connectorsView,
  settings: settingsView,
};

const LITE_CORE_VIEWS = new Set(['trinity', 'omnicut', 'radar', 'agent', 'calendar', 'settings']);
const mounted = new Set();
let lastTraditionalView = 'trinity';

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
        autopilot_runs: ov.autopilot_runs ?? 0,
        calendar_items: ov.calendar_items ?? ov.content_calendar ?? 0,
        subscriptions: ov.subscriptions ?? ov.creator_subscriptions ?? 0,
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
    if (lbl) lbl.textContent = h.llm_configured ? 'v3 · LLM 已连通' : 'v3 · 混合双引擎就绪';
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

export function setNavDisclosure(isProFull, persist = true) {
  const sidebar = document.getElementById('sidebar');
  const topBtn = document.getElementById('btn-mode-toggle');
  const expLbl = document.getElementById('nav-expand-label');
  const expArr = document.getElementById('nav-expand-arrow');
  if (sidebar) sidebar.classList.toggle('pro-open', isProFull);
  if (topBtn) topBtn.textContent = isProFull ? '🔧 专业全量 (15)' : '✨ 极简模式 (6)';
  if (expLbl) expLbl.textContent = isProFull ? '收起为 6 项极简起号导航' : '展开全部 15 个专业工坊';
  if (expArr) expArr.textContent = isProFull ? '▴' : '▾';
  setState({ comfortMode: isProFull ? 'pro' : 'lite' });
  if (persist) {
    try {
      window.localStorage.setItem('omnimedia_nav_mode', isProFull ? 'pro' : 'lite');
    } catch {
      // ignore
    }
  }
}

export async function goToView(name, payload = null) {
  if (!VIEWS[name]) return;
  if (name !== 'agent') {
    lastTraditionalView = name;
  }
  setState({ activeView: name });

  // Automatically reveal full 14-view rail if user jumps to an advanced studio so active nav is visible
  if (!LITE_CORE_VIEWS.has(name)) {
    const sidebar = document.getElementById('sidebar');
    if (sidebar && !sidebar.classList.contains('pro-open')) {
      setNavDisclosure(true, false);
    }
  }

  document.getElementById('btn-mode-traditional')?.classList.toggle('active', name !== 'agent');
  document.getElementById('btn-mode-agent')?.classList.toggle('active', name === 'agent');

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

  const ctx = { goToView, refreshOverview, getState, setState, setNavDisclosure };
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
    topicEl.textContent = st.activeTopic || '选一个热点或输入主题，一源产出公众号深文 + 抖音短视频 + B站长视频';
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

function initProgressiveDisclosure() {
  let saved = 'lite';
  try {
    saved = window.localStorage.getItem('omnimedia_nav_mode') || 'lite';
  } catch {
    saved = 'lite';
  }
  setNavDisclosure(saved === 'pro', false);

  const toggle = () => {
    const isCurrentlyPro = document.getElementById('sidebar')?.classList.contains('pro-open');
    const next = !isCurrentlyPro;
    setNavDisclosure(next, true);
    toast(next ? '已展开全部 15 个专业工坊（专业全量模式）' : '已切换为 6 项核心导航（极简起号模式）', 'info', 2200);
  };

  document.getElementById('btn-mode-toggle')?.addEventListener('click', toggle);
  document.getElementById('btn-expand-all-studios')?.addEventListener('click', toggle);
}

/* ---------------- Ctrl+K / ⌘K Quick Command Palette (All 15 Studios) ---------------- */
function initCommandPalette() {
  const modal = document.getElementById('cmd-palette-modal');
  const input = document.getElementById('cmd-palette-input');
  const listEl = document.getElementById('cmd-palette-list');
  const openBtn = document.getElementById('btn-open-cmd');
  const closeBtn = document.getElementById('cmd-palette-close');
  if (!modal || !input || !listEl) return;

  const commands = [
    { icon: '🎯', title: '一源三端·创作主航道（对标热点 → 公众号深文 → 抖音短视频 → B站长视频）', hint: '第一性原理主航道 · 默认首页', keywords: 'trinity 一源三端 主航道 公众号 抖音短视频 B站长视频 对标', run: () => goToView('trinity', { topic: getState().activeTopic || '' }) },
    { icon: '🎞️', title: '剪映 / AE 级多轨时间轴与关键帧非线性剪辑台 (OmniCut NLE)', hint: '5轨时间轴 · 贝塞尔关键帧 · 60fps监视器', keywords: 'omnicut nle ae 剪映 时间轴 剪辑 关键帧 转场 调色', run: () => goToView('omnicut') },
    { icon: '📺', title: '预览 B站 16:9 分章节深度长视频（章节跳播 + .bcc字幕 + 剪映草稿）', hint: '一源三端 · Step ④', keywords: 'bilibili B站 长视频 章节 bcc 16:9', run: () => goToView('trinity', { step: 4 }) },
    { icon: '📱', title: '预览精良抖音 9:16 短视频（交互式抖音UI安全区遮罩 + 黄金钩子）', hint: '一源三端 · Step ③', keywords: 'douyin 抖音 短视频 安全区 9:16', run: () => goToView('trinity', { step: 3 }) },
    { icon: '👑', title: '超级总控 Agent（6大专职子智能体协同 + 16巨无霸接入点调度）', hint: '超级 Agent · 总控台', keywords: 'super agent 超级总控 子智能体 协同 总编', run: () => goToView('agent', { tab: 'super', topic: getState().activeTopic || '' }) },
    { icon: '🔌', title: '16大巨无霸开源组件与接入点中枢（Dify/n8n/ComfyUI/MoneyPrinter/Postiz）', hint: '分发与架构 · 接入点', keywords: 'connectors dify n8n comfyui cosyvoice musetalk mediacrawler postiz 巨无霸 接入点', run: () => goToView('connectors') },
    { icon: '⚡', title: '五端全自动批处理创作台（5阶段 DAG + 3:4组图 + 五端发布包）', hint: '专业工坊 · Autopilot', keywords: 'autopilot 全自动 创作 五端', run: () => goToView('autopilot', { topic: getState().activeTopic || '' }) },
    { icon: '🤖', title: 'Agent 对话自主创作（ReAct 多工具自动规划与产物直出）', hint: '双模 · Agent 对话', keywords: 'agent react chat 对话 智能体 自主创作', run: () => goToView('agent', { tab: 'chat', topic: getState().activeTopic || '' }) },
    { icon: '🛠️', title: '40项全量基础能力 Tool 注册表（传统直调 & OpenAI/MCP 导出）', hint: '双模 · Tool Registry', keywords: 'tools mcp openai 工具 注册表 传统直调', run: () => goToView('agent', { tab: 'tools' }) },
    { icon: '🧩', title: 'Skill 技能库与自定义 SKILL.md 编排器', hint: '双模 · Skill Registry', keywords: 'skills skill.md 技能 编排 流水线', run: () => goToView('agent', { tab: 'skills' }) },
    { icon: '📥', title: '视频与B-Roll素材库（yt-dlp 1755+站 & 15平台解析 & 镜头切片）', hint: '信号与素材 · B-Roll', keywords: 'harvester ytdlp broll 视频下载 素材库 镜头切片 批量下载', run: () => goToView('harvester') },
    { icon: '🎙️', title: '生成「阿泽 × 知夏」双人对话播客成片', hint: '06 视频工坊 · 播客模式', keywords: 'podcast 播客 双人 阿泽 知夏 对谈', run: () => goToView('video', { mode: 'podcast', topic: getState().activeTopic || '' }) },
    { icon: '📅', title: '内容日历五列看板与 Cron 定时自动化规则', hint: '五列排期看板', keywords: 'calendar cron 日历 排期 定时 自动化 看板', run: () => goToView('calendar') },
    { icon: '📡', title: '全网 16 源实时热榜 & WeWe-RSS/RSSHub 订阅池 & 纯净阅读器', hint: '02 热点与订阅', keywords: 'radar rss wewe rsshub 热榜 订阅 阅读抽取 crawl4ai', run: () => goToView('radar') },
    { icon: '01', title: 'AIHOT 情报与日·周·月三刊站（27份 Prompt & SelectBench）', hint: '01 AI情报中心', keywords: 'aihot 情报 日报 周报 评测榜 selectbench', run: () => goToView('aihot') },
    { icon: '03', title: '爆款拆解实验室（视频分镜 ASR & 长文骨架）', hint: '03 拆骨换肉', keywords: 'replicator 拆解 爆款 分镜 骨架 原创度', run: () => goToView('replicator') },
    { icon: '04', title: '视频去水印与 FFmpeg dHash 去重精修', hint: '04 去水印精修', keywords: 'extractor 去水印 去重 dhash bilibili', run: () => goToView('extractor') },
    { icon: '05', title: '公众号 375px 内联排版、数据对比图与小红书 3:4 多图切片', hint: '05 图文与图表工坊', keywords: 'editorial chart 公众号 小红书 切片 数据图 对比图', run: () => goToView('editorial') },
    { icon: '06', title: 'AI 视频多轨制片厂、数字人角标 PiP 与剪映草稿导出', hint: '06 视频制片厂', keywords: 'video jianying 视频 制片 数字人 pip 剪映', run: () => goToView('video') },
    { icon: '07', title: '五端合规体检、爆款标题 A/B 点击率预测与发布包 (.zip)', hint: '07 五端合规发布', keywords: 'publisher ab ctr 合规 发布 五端 标题 点击率', run: () => goToView('publisher') },
    { icon: '08', title: '模型路由、经历库、架构延迟监控、桌面端与 28 项开源矩阵', hint: '08 设置与架构全景', keywords: 'settings 设置 模型 路由 人设 架构 监控 electron', run: () => goToView('settings') },
    { icon: '🔧', title: '展开全部 14 个专业工坊侧边导航栏', hint: '切换专业全量模式', keywords: 'pro full 展开 专业 全量 14', run: () => setNavDisclosure(true, true) },
  ];

  let filtered = [...commands];
  let activeIdx = 0;

  const close = () => modal.classList.add('hidden');

  const render = () => {
    const q = input.value.trim().toLowerCase();
    filtered = q
      ? commands.filter(
          (c) =>
            c.title.toLowerCase().includes(q) ||
            c.hint.toLowerCase().includes(q) ||
            c.keywords.toLowerCase().includes(q)
        )
      : [...commands];
    if (activeIdx >= filtered.length) activeIdx = 0;
    if (!filtered.length) {
      listEl.innerHTML = `<div class="muted small" style="padding:18px;text-align:center;">未匹配到工坊，直接回车将带此关键词进入「🎯 一源三端·创作主航道」立项</div>`;
      return;
    }
    listEl.innerHTML = filtered
      .map(
        (c, idx) => `
      <button type="button" class="cmd-item ${idx === activeIdx ? 'selected' : ''}" data-cmd-idx="${idx}" role="option">
        <div class="cmd-item-main">
          <span class="badge badge-mono">${esc(c.icon)}</span>
          <span class="cmd-item-title">${esc(c.title)}</span>
        </div>
        <span class="cmd-item-hint">${esc(c.hint)}</span>
      </button>
    `
      )
      .join('');
    listEl.querySelectorAll('[data-cmd-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cmd = filtered[Number(btn.dataset.cmdIdx)];
        close();
        if (cmd) cmd.run();
      });
    });
  };

  const open = () => {
    modal.classList.remove('hidden');
    input.value = '';
    activeIdx = 0;
    render();
    setTimeout(() => input.focus(), 10);
  };

  openBtn?.addEventListener('click', open);
  closeBtn?.addEventListener('click', close);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) close();
  });

  input.addEventListener('input', () => {
    activeIdx = 0;
    render();
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filtered.length) {
        activeIdx = (activeIdx + 1) % filtered.length;
        render();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filtered.length) {
        activeIdx = (activeIdx - 1 + filtered.length) % filtered.length;
        render();
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filtered.length && filtered[activeIdx]) {
        const cmd = filtered[activeIdx];
        close();
        cmd.run();
      } else if (input.value.trim()) {
        const topic = input.value.trim();
        close();
        goToView('trinity', { topic });
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  });

  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (modal.classList.contains('hidden')) open();
      else close();
    } else if (e.key === 'Escape' && !modal.classList.contains('hidden')) {
      close();
    }
  });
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
  document.getElementById('btn-topic-to-trinity')?.addEventListener('click', () => {
    const st = getState();
    const meta = st.activeTopicMeta || {};
    goToView('trinity', {
      topic: st.activeTopic || '',
      trend_id: meta.source === 'trend' ? meta.id : undefined,
      aihot_item_id: meta.source === 'aihot' ? meta.id : undefined,
      benchmark_url: meta.url || '',
    });
  });
  document.getElementById('btn-mode-traditional')?.addEventListener('click', () => {
    goToView(lastTraditionalView || 'trinity');
  });
  document.getElementById('btn-mode-agent')?.addEventListener('click', () => {
    goToView('agent', { tab: 'super', topic: getState().activeTopic || '' });
  });

  initProgressiveDisclosure();
  initCommandPalette();

  const syncRuntimePill = () => {
    const pill = document.getElementById('runtime-mode-pill');
    if (!pill) return;
    const isElec = getRuntime().isElectron();
    pill.textContent = isElec ? '🖥️ Electron 桌面端' : '🌐 Web 工作台';
    pill.className = `badge badge-mono hide-mobile ${isElec ? 'badge-ok' : ''}`;
  };
  syncRuntimePill();
  setTimeout(syncRuntimePill, 250);

  const hashView = (window.location.hash || '').replace('#', '');
  const initialView = VIEWS[hashView] ? hashView : 'trinity';

  checkHealth();
  refreshOverview();
  goToView(initialView);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
