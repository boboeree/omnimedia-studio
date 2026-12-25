/**
 * View 03: 爆款复制实验室 · 拆骨换肉
 * Video Storyboard + ASR + Pacing DNA -> Clone to video_projects
 * Article Skeleton -> Clone to articles using Topic Dossier
 * Dossier List + Originality Auditor
 */

import { api } from '../api.js';
import { getState, setActiveDossier, asList } from '../store.js';
import { esc, safeUrl, toast, fmtDate, fmtDuration, fmtNum, renderEmpty, renderLoading, normalizeArray, normalizeObj, renderWorkflowFooter, bindWorkflowFooter } from '../ui.js';

let root = null;
let appCtx = null;
let currentDisassembly = null;
let dossiersCache = [];
let assetsCache = [];
let disassembliesCache = [];

export async function mount(container, ctx, payload = null) {
  root = container;
  appCtx = ctx;
  root.innerHTML = `
    <div class="view-header">
      <div class="view-header-copy">
        <div class="view-kicker">03 · Viral Replicator Lab</div>
        <h1>爆款复制实验室 · 拆骨换肉</h1>
        <p class="view-lead">拆解爆款视频关键帧分镜、ASR 时间轴台词与每分钟切镜节奏（Pacing DNA），或拆解对标文章结构骨架，一键保留「骨架」并换上你选题档案里的「新事实」。</p>
      </div>
    </div>

    <div class="grid-2 mb-md">
      <!-- Video Disassembler -->
      <div class="panel stack-sm">
        <div class="panel-head panel-head-plain">
          <h2 class="panel-title">视频爆款拆解（分镜 + ASR + 节奏基因）</h2>
          <span class="badge badge-accent">FFmpeg + ASR</span>
        </div>
        <div class="field">
          <label class="field-label">从已采集素材库选择</label>
          <select id="rep-asset-select" class="select"></select>
        </div>
        <div class="field">
          <label class="field-label">或粘贴视频 URL</label>
          <input id="rep-video-url" class="input" type="url" placeholder="https://www.bilibili.com/video/BV..." />
        </div>
        <button id="rep-btn-dis-video" class="btn btn-primary" type="button">拆解视频分镜与节奏</button>
      </div>

      <!-- Article Disassembler -->
      <div class="panel stack-sm">
        <div class="panel-head panel-head-plain">
          <h2 class="panel-title">长文爆款拆解（标题公式 + 钩子 + H2 骨架）</h2>
          <span class="badge badge-ok">结构逆向</span>
        </div>
        <div class="field">
          <label class="field-label">文章 URL</label>
          <input id="rep-article-url" class="input" type="url" placeholder="https://mp.weixin.qq.com/s/..." />
        </div>
        <div class="field">
          <label class="field-label">或直接粘贴爆款正文文本</label>
          <textarea id="rep-article-text" class="textarea" style="min-height:66px;" placeholder="可选：留空则抓取 URL 或使用已抓取 ID"></textarea>
        </div>
        <button id="rep-btn-dis-article" class="btn btn-ok" type="button">拆解文章结构骨架</button>
      </div>
    </div>

    <!-- Active Disassembly Inspector -->
    <div id="rep-inspector" class="panel mb-md hidden"></div>

    <div class="split-aside">
      <!-- Disassemblies History -->
      <div class="panel stack-sm">
        <div class="panel-head panel-head-plain">
          <h2 class="panel-title">拆解报告库 (viral_disassemblies)</h2>
          <button id="rep-btn-reload" class="btn btn-xs btn-ghost" type="button">刷新</button>
        </div>
        <div id="rep-dis-list">${renderLoading('加载拆解报告...')}</div>
      </div>

      <!-- Topic Dossiers -->
      <div class="panel stack-sm">
        <div class="panel-head panel-head-plain">
          <h2 class="panel-title">选题档案库 (topic_dossiers)</h2>
        </div>
        <form id="rep-new-dossier-form" class="inline-form">
          <input id="rep-dossier-topic" class="input input-sm" placeholder="输入新主题聚合全网素材..." required />
          <button class="btn btn-sm btn-primary" type="submit">创建档案</button>
        </form>
        <div id="rep-dossier-list">${renderLoading('加载选题档案...')}</div>
      </div>
    </div>

    <!-- Originality Auditor -->
    <div class="panel mt-md stack-sm">
      <div class="panel-head panel-head-plain">
        <h2 class="panel-title">原创度与违禁词审计</h2>
        <span class="badge">3-gram / 5-gram + 禁忌词检测</span>
      </div>
      <div class="grid-2">
        <textarea id="rep-audit-draft" class="textarea" placeholder="待检测的新稿正文..."></textarea>
        <textarea id="rep-audit-source" class="textarea" placeholder="可选：原爆款对比正文..."></textarea>
      </div>
      <div class="row-between">
        <button id="rep-btn-audit" class="btn btn-sm btn-secondary" type="button">执行原创度审计</button>
        <div id="rep-audit-result" class="muted small"></div>
      </div>
    </div>

    <div id="rep-workflow-footer"></div>
  `;

  const wfActions = [
    { label: '📥 去视频与B-Roll素材库找素材', view: 'harvester' },
    { label: '05 去图文工坊精修公众号与切片', view: 'editorial' },
    { label: '06 去多轨视频·播客·剪映工坊 →', view: 'video', primary: true },
  ];
  const wfHost = root.querySelector('#rep-workflow-footer');
  wfHost.innerHTML = renderWorkflowFooter({
    step: 'STEP 03 · REPLICATOR',
    copy: '已完成爆款结构与节奏拆解 → 下一步：一键借骨换肉生成深度图文或多轨视频工程，并执行原创度审计。',
    actions: wfActions,
  });
  bindWorkflowFooter(wfHost, appCtx, wfActions);

  root.querySelector('#rep-btn-dis-video').addEventListener('click', handleDisassembleVideo);
  root.querySelector('#rep-btn-dis-article').addEventListener('click', handleDisassembleArticle);
  root.querySelector('#rep-btn-reload').addEventListener('click', refreshAll);
  root.querySelector('#rep-new-dossier-form').addEventListener('submit', handleCreateDossier);
  root.querySelector('#rep-btn-audit').addEventListener('click', handleAudit);

  await refreshAll();
  if (payload) applyPayload(payload);
}

export async function onActivate(ctx, payload = null) {
  await refreshAll();
  if (payload) applyPayload(payload);
}

async function applyPayload(payload) {
  if (payload.mode === 'article' && (payload.url || payload.scraped_id)) {
    if (payload.url) root.querySelector('#rep-article-url').value = payload.url;
    if (payload.scraped_id) {
      await runDisassembleArticle({ scraped_id: payload.scraped_id, url: payload.url });
    }
  } else if (payload.asset_id) {
    root.querySelector('#rep-asset-select').value = String(payload.asset_id);
  }
}

async function refreshAll() {
  try {
    const [aRes, dRes, disRes] = await Promise.all([
      api.extractor.assets({ asset_type: 'video', limit: 50 }).catch(() => []),
      api.replicator.dossiers(40).catch(() => []),
      api.replicator.disassemblies({ limit: 40 }).catch(() => []),
    ]);
    assetsCache = asList(aRes, ['assets', 'items', 'data']);
    dossiersCache = asList(dRes, ['dossiers', 'items', 'data']);
    disassembliesCache = asList(disRes, ['disassemblies', 'items', 'data']);

    const sel = root.querySelector('#rep-asset-select');
    sel.innerHTML = `<option value="">-- 选择本地素材库视频 --</option>` +
      assetsCache.map((a) => `<option value="${a.id}">#${a.id} ${esc(a.title || a.source_platform)} (${fmtDuration(a.duration_sec)})</option>`).join('');

    renderDossiers();
    renderDisassemblies();
    if (!currentDisassembly && disassembliesCache.length) {
      showInspector(disassembliesCache[0]);
    }
  } catch (err) {
    toast(`加载实验室数据失败: ${err.message}`, 'error');
  }
}

async function handleDisassembleVideo(e) {
  const btn = e.currentTarget;
  const assetId = root.querySelector('#rep-asset-select').value;
  const url = root.querySelector('#rep-video-url').value.trim();
  if (!assetId && !url) {
    toast('请选择素材库视频或输入视频 URL', 'warn');
    return;
  }
  btn.disabled = true;
  btn.textContent = '拆解关键帧与 ASR 中...';
  try {
    const body = {};
    if (assetId) body.asset_id = Number(assetId);
    if (url) body.source_url = url;
    const res = await api.replicator.disassembleVideo(body);
    const dis = res.disassembly || res;
    toast('视频分镜拆解完成', 'ok');
    await refreshAll();
    showInspector(dis);
  } catch (err) {
    toast(`视频拆解失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '拆解视频分镜与节奏';
  }
}

async function handleDisassembleArticle(e) {
  const url = root.querySelector('#rep-article-url').value.trim();
  const raw_text = root.querySelector('#rep-article-text').value.trim();
  if (!url && !raw_text) {
    toast('请输入文章 URL 或粘贴正文', 'warn');
    return;
  }
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.textContent = '解析骨架中...';
  try {
    await runDisassembleArticle({ url: url || undefined, raw_text: raw_text || undefined });
  } finally {
    btn.disabled = false;
    btn.textContent = '拆解文章结构骨架';
  }
}

async function runDisassembleArticle(body) {
  try {
    const res = await api.replicator.disassembleArticle(body);
    const dis = res.disassembly || res;
    toast('文章结构骨架拆解完成', 'ok');
    await refreshAll();
    showInspector(dis);
  } catch (err) {
    toast(`文章拆解失败: ${err.message}`, 'error');
  }
}

function showInspector(dis) {
  currentDisassembly = dis;
  const box = root.querySelector('#rep-inspector');
  box.classList.remove('hidden');

  const isVideo = (dis.kind || dis.source_kind) === 'video' || normalizeArray(dis.shots || dis.shots_json).length > 0;
  const shots = normalizeArray(dis.shots || dis.shots_json);
  const transcript = normalizeArray(dis.transcript || dis.transcript_json || dis.asr_segments);
  const pacing = normalizeObj(dis.pacing_dna || dis.pacing_dna_json);
  const skeleton = normalizeObj(dis.skeleton || dis.skeleton_json);
  const activeDossierId = getState().activeDossierId;

  const dossierOptions = `<option value="">使用自由选题词</option>` +
    dossiersCache.map((d) => `<option value="${d.id}" ${Number(activeDossierId) === Number(d.id) ? 'selected' : ''}>#${d.id} ${esc(d.topic)}</option>`).join('');

  box.innerHTML = `
    <div class="panel-head">
      <div>
        <span class="badge ${isVideo ? 'badge-accent' : 'badge-ok'}">${isVideo ? '视频分镜拆解' : '文章骨架拆解'} #${dis.id}</span>
        <h2 class="panel-title mt-sm">${esc(dis.title || dis.source_url || '拆解报告')}</h2>
      </div>
      <div class="row-wrap">
        <select id="rep-clone-dossier" class="select select-sm" style="width:185px;">${dossierOptions}</select>
        <input id="rep-clone-topic" class="input input-sm" style="width:180px;" placeholder="新主题词（可选）" value="${esc(getState().activeTopic || '')}" />
        ${isVideo
          ? `<button id="rep-btn-clone-video" type="button" class="btn btn-sm btn-primary">借骨换肉 → 生成新视频工程</button>`
          : `<button id="rep-btn-clone-article" type="button" class="btn btn-sm btn-ok">借骨换肉 → 仿写新长文</button>`}
      </div>
    </div>

    ${isVideo ? `
      <div class="kpi-strip">
        <div class="kpi-cell"><div class="kpi-label">每分钟切镜 (cuts/min)</div><div class="kpi-value accent">${fmtNum(pacing.cuts_per_min ?? 0, 1)}</div></div>
        <div class="kpi-cell"><div class="kpi-label">平均镜头时长</div><div class="kpi-value">${fmtNum(pacing.avg_shot_sec ?? 0, 1)}s</div></div>
        <div class="kpi-cell"><div class="kpi-label">总镜头数</div><div class="kpi-value">${shots.length}</div></div>
        <div class="kpi-cell"><div class="kpi-label">总时长 / 语速</div><div class="kpi-value">${fmtDuration(pacing.total_duration ?? dis.duration_sec ?? 0)}</div></div>
      </div>

      <h3 class="panel-title mb-sm">关键帧分镜网格</h3>
      ${shots.length ? `
        <div class="storyboard-grid">
          ${shots.map((s) => `
            <div class="shot-tile">
              ${s.keyframe_url ? `<img class="shot-thumb" src="${safeUrl(s.keyframe_url)}" alt="镜头 ${esc(s.shot_no)}" loading="lazy" />` : `<div class="shot-thumb" style="display:flex;align-items:center;justify-content:center;color:#9ca3af;font-size:12px;">镜头 ${esc(s.shot_no)}</div>`}
              <div class="shot-meta">
                <div class="row-between">
                  <span class="badge badge-dark mono">#${esc(s.shot_no)}</span>
                  <span class="badge badge-accent">${esc(s.narrative_role || '正文')}</span>
                </div>
                <div class="muted small mono">${fmtNum(s.start_sec ?? 0, 1)}s → ${fmtNum(s.end_sec ?? 0, 1)}s (${fmtNum(s.duration_sec ?? 0, 1)}s)</div>
                ${s.transcript_text ? `<div class="small line-clamp-2">${esc(s.transcript_text)}</div>` : ''}
              </div>
            </div>
          `).join('')}
        </div>
      ` : renderEmpty('无关键帧镜头')}

      ${transcript.length ? `
        <h3 class="panel-title mt-md">ASR 时间轴逐句台词</h3>
        <div class="transcript-feed">
          ${transcript.map((seg) => `
            <div class="transcript-line">
              <span class="transcript-ts">${fmtNum(seg.start ?? 0, 1)}s–${fmtNum(seg.end ?? 0, 1)}s</span>
              <span>${esc(seg.text)}</span>
            </div>
          `).join('')}
        </div>
      ` : ''}
    ` : `
      <div class="grid-2">
        <div class="inner-tint stack-sm">
          <div><span class="badge badge-accent">标题公式</span> <strong>${esc(skeleton.headline_formula || '—')}</strong></div>
          <div><span class="badge badge-info">开篇钩子</span> ${esc(skeleton.opening_hook_type || skeleton.hook_type || '—')}</div>
          <div><span class="badge">段落节奏</span> ${esc(skeleton.paragraph_rhythm || '—')}</div>
          <div><span class="badge">数据/故事比</span> ${esc(skeleton.data_story_ratio || '—')}</div>
          <div><span class="badge">金句密度</span> ${esc(skeleton.quote_density || '—')}</div>
          <div><span class="badge badge-ok">CTA 类型</span> ${esc(skeleton.cta_type || '—')}</div>
        </div>
        <div class="inner-tint stack-sm">
          <strong>H2 章节骨架弧线</strong>
          <ol style="margin:6px 0 0;padding-left:18px;font-size:12.5px;color:var(--ink-secondary);">
            ${normalizeArray(skeleton.h2_arc || skeleton.sections).map((h) => `<li style="margin-bottom:4px;">${esc(typeof h === 'string' ? h : (h.title || h.heading || JSON.stringify(h)))}</li>`).join('') || '<li>未提取到 H2 章节</li>'}
          </ol>
        </div>
      </div>
    `}
  `;

  box.querySelector('#rep-btn-clone-video')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const dossierId = box.querySelector('#rep-clone-dossier').value;
      const topicPrompt = box.querySelector('#rep-clone-topic').value.trim();
      const out = await api.replicator.cloneVideo({
        disassembly_id: dis.id,
        dossier_id: dossierId ? Number(dossierId) : undefined,
        topic_prompt: topicPrompt || undefined,
      });
      const proj = out.project || out.video || out;
      toast(`已借骨换肉创建视频工程 #${proj.id || ''}`, 'ok');
      appCtx.refreshOverview();
      appCtx.goToView('video', { project_id: proj.id });
    } catch (err) {
      toast(`克隆视频工程失败: ${err.message}`, 'error');
    } finally {
      btn.disabled = false;
    }
  });

  box.querySelector('#rep-btn-clone-article')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const dossierId = box.querySelector('#rep-clone-dossier').value;
      const topicPrompt = box.querySelector('#rep-clone-topic').value.trim();
      const out = await api.replicator.cloneArticle({
        disassembly_id: dis.id,
        dossier_id: dossierId ? Number(dossierId) : undefined,
        topic_prompt: topicPrompt || undefined,
      });
      const art = out.article || out;
      toast(`已仿写新文章草稿 #${art.id || ''}`, 'ok');
      appCtx.refreshOverview();
      appCtx.goToView('editorial', { article_id: art.id });
    } catch (err) {
      toast(`仿写文章失败: ${err.message}`, 'error');
    } finally {
      btn.disabled = false;
    }
  });
}

function renderDisassemblies() {
  const box = root.querySelector('#rep-dis-list');
  if (!disassembliesCache.length) {
    box.innerHTML = renderEmpty('暂无拆解报告', '在上方选择视频或输入文章链接开始拆解。');
    return;
  }
  box.innerHTML = disassembliesCache.map((d) => `
    <div class="inner-section row-between">
      <div style="min-width:0;flex:1;">
        <div class="row" style="gap:6px;">
          <span class="badge ${(d.kind || d.source_kind) === 'video' ? 'badge-accent' : 'badge-ok'}">${esc(d.kind || d.source_kind || 'video')}</span>
          <strong class="truncate">${esc(d.title || `拆解 #${d.id}`)}</strong>
        </div>
        <div class="muted small">${fmtDate(d.created_at)}</div>
      </div>
      <button type="button" class="btn btn-xs btn-secondary" data-view-dis="${d.id}">查看骨架</button>
    </div>
  `).join('');
  box.querySelectorAll('[data-view-dis]').forEach((b) => {
    b.addEventListener('click', () => {
      const found = disassembliesCache.find((x) => Number(x.id) === Number(b.dataset.viewDis));
      if (found) showInspector(found);
    });
  });
}

function renderDossiers() {
  const box = root.querySelector('#rep-dossier-list');
  if (!dossiersCache.length) {
    box.innerHTML = renderEmpty('暂无选题档案', '在 AIHOT、雷达或此处一键聚合成选题档案。');
    return;
  }
  const activeId = getState().activeDossierId;
  box.innerHTML = dossiersCache.map((d) => `
    <div class="inner-section stack-sm">
      <div class="row-between">
        <strong class="truncate" title="${esc(d.topic)}">#${d.id} ${esc(d.topic)}</strong>
        ${Number(activeId) === Number(d.id) ? '<span class="badge badge-accent">当前激活</span>' : ''}
      </div>
      <div class="muted small">${fmtDate(d.created_at)} · 素材关联 ${(normalizeArray(d.evidence || d.items_json)).length || d.item_count || '已聚合'}</div>
      <div class="row-wrap" style="gap:5px;">
        <button type="button" class="btn btn-xs btn-secondary" data-use-dossier="${d.id}" data-topic="${esc(d.topic)}">设为当前档案</button>
        <button type="button" class="btn btn-xs btn-primary" data-dossier-write="${d.id}" data-topic="${esc(d.topic)}">写文章</button>
        <button type="button" class="btn btn-xs btn-danger" data-del-dossier="${d.id}">删</button>
      </div>
    </div>
  `).join('');
  box.querySelectorAll('[data-use-dossier]').forEach((b) => {
    b.addEventListener('click', () => {
      setActiveDossier(Number(b.dataset.useDossier), b.dataset.topic);
      toast(`已激活选题档案 #${b.dataset.useDossier}`, 'ok');
      renderDossiers();
    });
  });
  box.querySelectorAll('[data-dossier-write]').forEach((b) => {
    b.addEventListener('click', () => {
      setActiveDossier(Number(b.dataset.dossierWrite), b.dataset.topic);
      appCtx.goToView('editorial', { dossier_id: Number(b.dataset.dossierWrite), topic: b.dataset.topic });
    });
  });
  box.querySelectorAll('[data-del-dossier]').forEach((b) => {
    b.addEventListener('click', async () => {
      try {
        await api.replicator.deleteDossier(b.dataset.delDossier);
        toast('已删除选题档案', 'ok');
        await appCtx.refreshOverview();
        await refreshAll();
      } catch (err) {
        toast(`删除失败: ${err.message}`, 'error');
      }
    });
  });
}

async function handleCreateDossier(e) {
  e.preventDefault();
  const topic = root.querySelector('#rep-dossier-topic').value.trim();
  if (!topic) return;
  try {
    const res = await api.replicator.createDossier({ topic });
    const d = res.dossier || res;
    if (d?.id) setActiveDossier(d.id, d.topic || topic);
    root.querySelector('#rep-dossier-topic').value = '';
    toast(`已创建选题档案 #${d?.id || ''}`, 'ok');
    await appCtx.refreshOverview();
    await refreshAll();
  } catch (err) {
    toast(`创建失败: ${err.message}`, 'error');
  }
}

async function handleAudit() {
  const draft_text = root.querySelector('#rep-audit-draft').value.trim();
  const source_text = root.querySelector('#rep-audit-source').value.trim();
  if (!draft_text) {
    toast('请先输入待检测的新稿正文', 'warn');
    return;
  }
  try {
    const res = await api.replicator.audit({ draft_text, source_text });
    const box = root.querySelector('#rep-audit-result');
    box.innerHTML = `原创分 <strong>${res.score ?? '—'}</strong> · 风险 <span class="badge ${res.risk === 'low' ? 'badge-ok' : 'badge-warn'}">${esc(res.risk || '—')}</span> · 3-gram 重合 ${fmtNum((res.overlap_3gram ?? 0) * 100, 1)}% · 禁忌词 ${(res.forbidden_hits || []).length} · AI味 ${(res.cliche_hits || []).length}`;
  } catch (err) {
    toast(`审计失败: ${err.message}`, 'error');
  }
}
