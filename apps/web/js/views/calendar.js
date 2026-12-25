/**
 * View: 📅 内容日历与定时自动化 (5-Column Kanban Board & Cron Automation Rules Manager)
 */

import { api } from '../api.js';
import { getState, setActiveTopic, asList } from '../store.js';
import {
  esc,
  toast,
  fmtDate,
  renderEmpty,
  renderLoading,
  normalizeArray,
  renderWorkflowFooter,
  bindWorkflowFooter,
} from '../ui.js';

const STAGES = [
  { key: 'backlog', label: '选题待办', en: 'Backlog' },
  { key: 'drafting', label: '创作中', en: 'Drafting' },
  { key: 'review', label: '待审校', en: 'Review' },
  { key: 'scheduled', label: '定时待发', en: 'Scheduled' },
  { key: 'published', label: '已发布', en: 'Published' },
];

const PLATFORM_LABELS = {
  wechat_mp: '公众号',
  xiaohongshu: '小红书',
  douyin: '抖音',
  wechat_channels: '视频号',
  bilibili: 'B站',
};

const PIPELINE_PRESETS = [
  { key: 'daily_aihot_brief', label: '🤖 每日 AIHOT 早报全套流水线' },
  { key: 'hot_trend_full_pack', label: '🔥 全网热榜高热话题自动成稿成片' },
  { key: 'dual_host_podcast_pack', label: '🎙️ 阿泽×知夏双人科技播客日更' },
  { key: 'sync_subscriptions', label: '📡 创作者订阅源池巡检入库' },
];

let root = null;
let appCtx = null;
let calendarItems = [];
let rulesList = [];

export async function mount(container, ctx, payload = null) {
  root = container;
  appCtx = ctx;

  root.innerHTML = `
    <div class="view-header">
      <div class="view-header-copy">
        <div class="view-kicker">SCHEDULE & AUTOMATION · CONTENT MATRIX</div>
        <h1>内容日历与定时自动化</h1>
        <p class="view-lead">像现代媒体编辑部一样管理单人五端矩阵：五阶段可视化排期看板（一键推进阶段）+ 纯 Python Cron 无人值守定时生产流水线。</p>
      </div>
      <div class="btn-group">
        <button id="cal-btn-refresh" class="btn btn-secondary" type="button">刷新看板与规则</button>
        <button id="cal-btn-go-autopilot" class="btn btn-primary" type="button">⚡ 去一键全自动创作台</button>
      </div>
    </div>

    <!-- Quick-Create Kanban Card -->
    <div class="panel mb-md stack-sm">
      <div class="row-between">
        <h2 class="panel-title">快速新建排期卡片</h2>
        <span class="badge">支持绑定已有图文/视频或稍后一键生产</span>
      </div>
      <form id="cal-create-form" class="inline-form">
        <input
          id="cal-title-input"
          class="input"
          type="text"
          placeholder="输入排期选题标题，例如：周三晚 8 点 DeepSeek 成本实测复盘..."
          value="${esc(getState().activeTopic || '')}"
          required
        />
        <select id="cal-stage-select" class="select select-sm" style="flex:0 1 138px;">
          ${STAGES.map((s) => `<option value="${s.key}">${s.label} (${s.en})</option>`).join('')}
        </select>
        <select id="cal-priority-select" class="select select-sm" style="flex:0 1 112px;">
          <option value="high">🔥 高优</option>
          <option value="normal" selected>常规</option>
          <option value="low">储备</option>
        </select>
        <input id="cal-schedule-time" class="input input-sm" type="datetime-local" style="flex:0 1 186px;" title="计划发布时间（可选）" />
        <button id="cal-btn-create" class="btn btn-primary" type="submit">+ 新建排期卡片</button>
      </form>
      <div class="row-wrap" style="gap:10px;">
        <span class="muted small">目标分发平台：</span>
        ${Object.entries(PLATFORM_LABELS)
          .map(
            ([k, lbl]) => `
          <label class="check-row">
            <input type="checkbox" name="cal_plat" value="${k}" checked />
            <span>${lbl}</span>
          </label>
        `
          )
          .join('')}
      </div>
    </div>

    <!-- 5-Column Kanban Board -->
    <div id="cal-kanban-box" class="mb-md">${renderLoading('正在加载五列内容排期看板...')}</div>

    <!-- Cron Automation Rules Manager -->
    <div class="panel stack-md">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">Cron 无人值守定时自动化规则</h2>
          <p class="panel-sub">设定标准 5 段式 Cron 表达式（如 <code>0 8 * * *</code> 每日早 8:00），后台定时触发全自动研究、成稿、合成或订阅同步。</p>
        </div>
        <span id="cal-rules-count" class="badge badge-mono">0 条规则</span>
      </div>

      <form id="cal-rule-form" class="stack-sm">
        <div class="inline-form">
          <input id="rule-name-input" class="input" type="text" placeholder="规则名称，例如：每日 08:00 AIHOT 科技早报自动成文成片" required />
          <input id="rule-cron-input" class="input input-sm mono" type="text" value="0 8 * * *" style="flex:0 1 135px;" placeholder="0 8 * * *" required />
          <select id="rule-preset-select" class="select select-sm" style="flex:0 1 235px;">
            ${PIPELINE_PRESETS.map((p) => `<option value="${p.key}">${esc(p.label)}</option>`).join('')}
          </select>
          <button class="btn btn-ok" type="submit">+ 添加定时规则</button>
        </div>
        <div class="row-wrap" style="gap:6px;">
          <span class="muted small">常用 Cron 快捷填入：</span>
          <button type="button" class="chip" data-cron-pick="0 8 * * *" data-cron-name="每日 08:00 AIHOT 早报自动流水线">0 8 * * * (每日早8点)</button>
          <button type="button" class="chip" data-cron-pick="30 12 * * *" data-cron-name="每日 12:30 午间全网热榜巡检">30 12 * * * (每日12:30)</button>
          <button type="button" class="chip" data-cron-pick="0 20 * * *" data-cron-name="每晚 20:00 黄金档双人播客生成">0 20 * * * (每晚20点)</button>
          <button type="button" class="chip" data-cron-pick="0 9 * * 1" data-cron-name="每周一 09:00 深度产业周报流水线">0 9 * * 1 (每周一早9点)</button>
        </div>
      </form>

      <div id="cal-rules-list">${renderLoading('正在加载定时自动化规则...')}</div>
    </div>

    <div id="cal-workflow-footer"></div>
  `;

  bindEvents();
  renderFooter();
  await refreshAll();
  if (payload?.title) {
    root.querySelector('#cal-title-input').value = payload.title;
  }
}

export async function onActivate(ctx, payload = null) {
  await refreshAll();
  if (payload?.title) {
    root.querySelector('#cal-title-input').value = payload.title;
  }
}

function renderFooter() {
  const wfActions = [
    { label: '⚡ 前往一键全自动创作台生产新内容', view: 'autopilot', primary: true },
    { label: '07 查看五端合规与发布历史', view: 'publisher' },
  ];
  const host = root.querySelector('#cal-workflow-footer');
  host.innerHTML = renderWorkflowFooter({
    step: 'MATRIX OPS',
    copy: '在「选题待办」积累灵感后，可点击任意卡片上的「⚡ 一键生产」直接自动生成图文与视频并推进到待审校。',
    actions: wfActions,
  });
  bindWorkflowFooter(host, appCtx, wfActions);
}

function bindEvents() {
  root.querySelector('#cal-btn-refresh').addEventListener('click', refreshAll);
  root.querySelector('#cal-btn-go-autopilot').addEventListener('click', () => appCtx.goToView('autopilot'));
  root.querySelector('#cal-create-form').addEventListener('submit', handleCreateCard);
  root.querySelector('#cal-rule-form').addEventListener('submit', handleCreateRule);

  root.querySelectorAll('[data-cron-pick]').forEach((chip) => {
    chip.addEventListener('click', () => {
      root.querySelector('#rule-cron-input').value = chip.dataset.cronPick;
      const nameInp = root.querySelector('#rule-name-input');
      if (!nameInp.value.trim()) {
        nameInp.value = chip.dataset.cronName || '';
      }
    });
  });
}

async function refreshAll() {
  await Promise.all([loadKanban(), loadRules()]);
}

async function loadKanban() {
  const box = root.querySelector('#cal-kanban-box');
  if (!box) return;
  try {
    const res = await api.calendar.items();
    calendarItems = asList(res, ['items', 'calendar', 'cards', 'data']);
  } catch (err) {
    box.innerHTML = renderEmpty('加载排期看板失败', err.message);
    return;
  }

  box.innerHTML = `
    <div class="kanban-board">
      ${STAGES.map((stg, sIdx) => {
        const colItems = calendarItems.filter((it) => (it.stage || 'backlog') === stg.key);
        return `
          <div class="kanban-col" data-stage-col="${stg.key}">
            <div class="kanban-col-head">
              <span class="kanban-col-title">${esc(stg.label)} <span class="muted small mono">${esc(stg.en)}</span></span>
              <span class="badge badge-mono">${colItems.length}</span>
            </div>
            ${
              colItems.length
                ? colItems.map((it) => renderKanbanCard(it, sIdx)).join('')
                : `<div class="muted small" style="padding:18px 8px;text-align:center;">暂无卡片</div>`
            }
          </div>
        `;
      }).join('')}
    </div>
  `;

  // Bind stage move, launch, jump & delete buttons
  box.querySelectorAll('[data-cal-move]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.dataset.calId);
      const nextStage = btn.dataset.calMove;
      btn.disabled = true;
      try {
        await api.calendar.updateItem(id, { stage: nextStage });
        const stgLabel = STAGES.find((s) => s.key === nextStage)?.label || nextStage;
        toast(`已移至「${stgLabel}」`, 'ok', 1800);
        await loadKanban();
      } catch (err) {
        toast(`移动阶段失败: ${err.message}`, 'error');
        btn.disabled = false;
      }
    });
  });

  box.querySelectorAll('[data-cal-autopilot]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const title = btn.dataset.calTitle || '';
      setActiveTopic(title, { source: 'calendar', id: Number(btn.dataset.calAutopilot) });
      appCtx.goToView('autopilot', { topic: title });
    });
  });

  box.querySelectorAll('[data-cal-article]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appCtx.goToView('editorial', { article_id: Number(btn.dataset.calArticle) });
    });
  });

  box.querySelectorAll('[data-cal-video]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appCtx.goToView('video', { project_id: Number(btn.dataset.calVideo) });
    });
  });

  box.querySelectorAll('[data-cal-publish]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appCtx.goToView('publisher', {
        article_id: Number(btn.dataset.artId || 0) || undefined,
        video_id: Number(btn.dataset.vidId || 0) || undefined,
      });
    });
  });

  box.querySelectorAll('[data-cal-del]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await api.calendar.deleteItem(btn.dataset.calDel);
        toast('已删除排期卡片', 'ok', 1800);
        await loadKanban();
      } catch (err) {
        toast(`删除失败: ${err.message}`, 'error');
      }
    });
  });
}

function renderKanbanCard(it, stageIdx) {
  const plats = normalizeArray(it.target_platforms || it.target_platforms_json);
  const prevStage = stageIdx > 0 ? STAGES[stageIdx - 1] : null;
  const nextStage = stageIdx < STAGES.length - 1 ? STAGES[stageIdx + 1] : null;
  const prioCls = it.stage === 'published' ? 'prio-done' : it.priority === 'high' ? 'prio-high' : '';

  return `
    <article class="kanban-card ${prioCls}">
      <div class="row-between">
        <span class="badge ${it.priority === 'high' ? 'badge-accent' : it.stage === 'published' ? 'badge-ok' : ''}">
          ${it.priority === 'high' ? '高优' : it.priority === 'low' ? '储备' : '常规'}
        </span>
        <button type="button" class="btn btn-xs btn-ghost" data-cal-del="${it.id}" title="删除卡片">×</button>
      </div>

      <div class="kanban-card-title">${esc(it.title)}</div>

      ${
        plats.length
          ? `<div class="row-wrap" style="gap:4px;">${plats
              .slice(0, 5)
              .map((p) => `<span class="badge" style="font-size:10px;padding:1px 5px;">${esc(PLATFORM_LABELS[p] || p)}</span>`)
              .join('')}</div>`
          : ''
      }

      ${
        it.scheduled_for
          ? `<div class="muted small mono">⏰ ${esc(fmtDate(it.scheduled_for))}</div>`
          : ''
      }

      <div class="row-wrap" style="gap:4px;">
        ${
          it.article_id
            ? `<button type="button" class="btn btn-xs btn-secondary" data-cal-article="${it.article_id}">图文#${it.article_id}</button>`
            : ''
        }
        ${
          it.video_project_id
            ? `<button type="button" class="btn btn-xs btn-secondary" data-cal-video="${it.video_project_id}">视频#${it.video_project_id}</button>`
            : ''
        }
        ${
          !it.article_id && !it.video_project_id
            ? `<button type="button" class="btn btn-xs btn-primary" data-cal-autopilot="${it.id}" data-cal-title="${esc(it.title)}">⚡ 一键生产</button>`
            : `<button type="button" class="btn btn-xs btn-ok" data-cal-publish="${it.id}" data-art-id="${it.article_id || 0}" data-vid-id="${it.video_project_id || 0}">去发布</button>`
        }
      </div>

      <div class="row-between" style="padding-top:6px;border-top:1px dashed var(--line-subtle);">
        ${
          prevStage
            ? `<button type="button" class="btn btn-xs btn-ghost" data-cal-id="${it.id}" data-cal-move="${prevStage.key}">← ${esc(prevStage.label)}</button>`
            : '<span></span>'
        }
        ${
          nextStage
            ? `<button type="button" class="btn btn-xs btn-secondary" data-cal-id="${it.id}" data-cal-move="${nextStage.key}">推进: ${esc(nextStage.label)} →</button>`
            : '<span class="badge badge-ok">已完结</span>'
        }
      </div>
    </article>
  `;
}

async function handleCreateCard(e) {
  e.preventDefault();
  const title = root.querySelector('#cal-title-input').value.trim();
  if (!title) return;
  const stage = root.querySelector('#cal-stage-select').value;
  const priority = root.querySelector('#cal-priority-select').value;
  const scheduled_for = root.querySelector('#cal-schedule-time').value;
  const target_platforms = [...root.querySelectorAll('input[name="cal_plat"]:checked')].map((c) => c.value);

  const btn = root.querySelector('#cal-btn-create');
  btn.disabled = true;
  try {
    await api.calendar.createItem({
      title,
      stage,
      priority,
      scheduled_for: scheduled_for || '',
      target_platforms,
      article_id: getState().activeArticleId || 0,
      video_project_id: getState().activeVideoId || 0,
    });
    root.querySelector('#cal-title-input').value = '';
    toast('已新建内容日历排期卡片', 'ok');
    await loadKanban();
  } catch (err) {
    toast(`创建排期卡片失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
  }
}

async function loadRules() {
  const box = root.querySelector('#cal-rules-list');
  const countBadge = root.querySelector('#cal-rules-count');
  if (!box) return;
  try {
    const res = await api.calendar.rules();
    rulesList = asList(res, ['rules', 'items', 'data']);
    if (countBadge) countBadge.textContent = `${rulesList.length} 条规则`;
    if (!rulesList.length) {
      box.innerHTML = renderEmpty('暂无定时自动化规则', '在上方设置 Cron 时间与流水线预设即可实现无人值守日更。');
      return;
    }

    box.innerHTML = rulesList
      .map((r) => {
        const enabled = r.enabled !== false && r.enabled !== 0;
        const presetLabel = PIPELINE_PRESETS.find((p) => p.key === r.pipeline_preset)?.label || r.pipeline_preset || 'daily_aihot_brief';
        return `
          <div class="cron-rule-row">
            <label class="toggle-pill" title="启用或暂停该定时规则">
              <input type="checkbox" data-rule-toggle="${r.id}" ${enabled ? 'checked' : ''} />
              <span>${enabled ? '启用中' : '已暂停'}</span>
            </label>

            <div style="min-width:0;">
              <div class="row-wrap" style="gap:6px;">
                <strong>${esc(r.name)}</strong>
                <span class="badge badge-accent badge-mono">${esc(r.cron_expr)}</span>
                <span class="badge">${esc(presetLabel)}</span>
              </div>
              <div class="muted small mt-sm">
                累计执行 <strong>${r.run_count ?? 0}</strong> 次 · 上次运行: ${fmtDate(r.last_run_at)} · 状态: ${esc(r.last_status || '待首次触发')}
              </div>
            </div>

            <div class="btn-group">
              <button type="button" class="btn btn-xs btn-primary" data-rule-trigger="${r.id}">⚡ 立即执行一次</button>
              <button type="button" class="btn btn-xs btn-danger" data-rule-del="${r.id}">删除</button>
            </div>
          </div>
        `;
      })
      .join('');

    box.querySelectorAll('[data-rule-toggle]').forEach((chk) => {
      chk.addEventListener('change', async () => {
        try {
          await api.calendar.toggleRule(chk.dataset.ruleToggle, chk.checked);
          toast(chk.checked ? '定时规则已启用' : '定时规则已暂停', 'ok', 1800);
          await loadRules();
        } catch (err) {
          toast(`切换状态失败: ${err.message}`, 'error');
        }
      });
    });

    box.querySelectorAll('[data-rule-trigger]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        btn.textContent = '执行中...';
        try {
          const out = await api.calendar.triggerRule(btn.dataset.ruleTrigger);
          toast(out.message || '已触发自动化规则执行！', 'ok');
          await appCtx.refreshOverview();
          await refreshAll();
        } catch (err) {
          toast(`执行失败: ${err.message}`, 'error');
          btn.disabled = false;
          btn.textContent = '⚡ 立即执行一次';
        }
      });
    });

    box.querySelectorAll('[data-rule-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await api.calendar.deleteRule(btn.dataset.ruleDel);
          toast('已删除定时规则', 'ok');
          await loadRules();
        } catch (err) {
          toast(`删除失败: ${err.message}`, 'error');
        }
      });
    });
  } catch (err) {
    box.innerHTML = renderEmpty('加载定时规则失败', err.message);
  }
}

async function handleCreateRule(e) {
  e.preventDefault();
  const name = root.querySelector('#rule-name-input').value.trim();
  const cron_expr = root.querySelector('#rule-cron-input').value.trim();
  const pipeline_preset = root.querySelector('#rule-preset-select').value;
  if (!name || !cron_expr) return;
  try {
    await api.calendar.createRule({
      name,
      cron_expr,
      pipeline_preset,
      enabled: true,
    });
    root.querySelector('#rule-name-input').value = '';
    toast(`已创建定时规则: ${name}`, 'ok');
    await loadRules();
  } catch (err) {
    toast(`创建定时规则失败: ${err.message}`, 'error');
  }
}
