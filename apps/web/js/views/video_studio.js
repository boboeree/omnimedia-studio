/**
 * View 06: AI 视频多轨制片厂
 * Aspects: Douyin 9:16 | Channels 3:4 | Bilibili 16:9 (with chapters)
 * 8 voices | 4 subtitle styles | 4 BGM styles | Ken Burns motion toggle |
 * B-Roll asset binding per scene | live async task progress poll |
 * <video>/<audio> monitor | SRT / VTT / MP4 downloads.
 */

import { api } from '../api.js';
import { getState, setState, asList } from '../store.js';
import { esc, safeUrl, toast, fmtDuration, renderEmpty, normalizeArray } from '../ui.js';

const DEFAULT_VOICES = [
  { id: 'zh-CN-YunxiNeural', label: '云希 (科技男声)' },
  { id: 'zh-CN-YunjianNeural', label: '云健 (播音解说)' },
  { id: 'zh-CN-XiaoxiaoNeural', label: '晓晓 (知性女声)' },
  { id: 'zh-CN-XiaoyiNeural', label: '晓伊 (轻快口播)' },
  { id: 'zh-CN-YunyangNeural', label: '云扬 (新闻财经)' },
  { id: 'zh-CN-YunxiaNeural', label: '云夏 (年轻活力)' },
  { id: 'zh-CN-liaoning-XiaobeiNeural', label: '晓北 (东北幽默)' },
  { id: 'zh-CN-shaanxi-XiaoniNeural', label: '晓妮 (陕西特色)' },
];

const DEFAULT_SUB_STYLES = [
  { id: 'douyin_pop', label: '抖音爆款弹跳' },
  { id: 'doc_glass', label: '纪录片磨砂玻璃' },
  { id: 'cinema_clean', label: '电影感纯净白' },
  { id: 'finance_dual', label: '财经双层高亮' },
];

const DEFAULT_BGM_STYLES = [
  { id: 'tech_pulse', label: '科技脉冲 (Tech Pulse)' },
  { id: 'deep_narrative', label: '深度叙事 (Deep Narrative)' },
  { id: 'warm_piano', label: '暖调钢琴 (Warm Piano)' },
  { id: 'news_beat', label: '新闻快讯 (News Beat)' },
];

let root = null;
let appCtx = null;
let voices = DEFAULT_VOICES;
let subStyles = DEFAULT_SUB_STYLES;
let bgmStyles = DEFAULT_BGM_STYLES;
let projects = [];
let assets = [];
let activeProject = null;
let scenes = [];
let pollTimer = null;

export async function mount(container, ctx, payload = null) {
  root = container;
  appCtx = ctx;
  root.innerHTML = `
    <div class="view-header">
      <div class="view-header-copy">
        <div class="view-kicker">06 · Multi-Track AI Video Studio</div>
        <h1>AI 视频多轨制片厂</h1>
        <p class="view-lead">支持抖音 <code>9:16</code> / 视频号 <code>3:4</code> / B站 <code>16:9</code>（含章节进度条）切换、8 大神经网络主播、4 套字幕样式、Ken Burns 运镜、每镜 B-Roll 绑定与异步任务实时进度渲染。</p>
      </div>
      <div class="btn-group">
        <button id="vid-btn-new" class="btn btn-secondary" type="button">新建工程</button>
        <button id="vid-btn-save" class="btn btn-secondary" type="button" disabled>保存配置</button>
        <button id="vid-btn-render" class="btn btn-primary" type="button" disabled>异步合成高清成片</button>
      </div>
    </div>

    <div class="split-aside">
      <!-- Left: Project Config + Storyboard Track -->
      <div class="stack-md">
        <div class="panel panel-tight row-between">
          <div class="row" style="flex:1;min-width:0;">
            <span class="badge">视频工程</span>
            <select id="vid-proj-select" class="select select-sm" style="max-width:340px;"></select>
          </div>
          <div class="btn-group">
            <button id="vid-btn-cover" class="btn btn-xs btn-secondary" type="button" disabled>重新生成封面</button>
            <button id="vid-btn-to-pub" class="btn btn-xs btn-ok" type="button" disabled>送去五端发布</button>
          </div>
        </div>

        <div class="panel stack-sm">
          <div class="field">
            <label class="field-label">工程标题</label>
            <input id="vid-title" class="input" placeholder="例如：60秒看懂 DeepSeek 新架构为何省一半算力" />
          </div>

          <div class="grid-3">
            <div class="field">
              <label class="field-label">画幅比例</label>
              <select id="vid-aspect" class="select select-sm">
                <option value="9:16">抖音竖屏 9:16 (720×1280)</option>
                <option value="3:4">视频号 3:4 (720×960)</option>
                <option value="16:9">B站横屏 16:9 (1280×720)</option>
              </select>
            </div>
            <div class="field">
              <label class="field-label">配音主播（8 选 1）</label>
              <select id="vid-voice" class="select select-sm"></select>
            </div>
            <div class="field">
              <label class="field-label">字幕样式（4 选 1）</label>
              <select id="vid-sub-style" class="select select-sm"></select>
            </div>
          </div>

          <div class="row-between mt-sm">
            <div class="field" style="flex:0 1 240px;">
              <label class="field-label">环境 BGM 风格</label>
              <select id="vid-bgm-style" class="select select-sm"></select>
            </div>
            <label class="toggle-pill" style="margin-top:16px;">
              <input id="vid-ken-burns" type="checkbox" checked />
              <span>Ken Burns 静态运镜缩放</span>
            </label>
          </div>
        </div>

        <!-- Scenes & B-Roll Binding -->
        <div class="panel stack-sm">
          <div class="panel-head panel-head-plain">
            <div>
              <h2 class="panel-title">分镜台词与 B-Roll 素材绑定</h2>
              <p class="panel-sub">每镜可独立绑定 04 去水印精修后的本地视频作为背景 B-Roll。</p>
            </div>
            <button id="vid-btn-add-scene" class="btn btn-xs btn-secondary" type="button">+ 新增镜头</button>
          </div>
          <div id="vid-scenes-list"></div>
        </div>

        <!-- Bilibili Chapters (shown or editable for 16:9) -->
        <div class="panel stack-sm">
          <div class="field">
            <label class="field-label">
              <span>B站 16:9 章节时间戳（每行一条，从 00:00 开始）</span>
              <span class="badge">bilibili 规范</span>
            </label>
            <textarea id="vid-chapters" class="textarea textarea-mono" style="min-height:80px;" placeholder="00:00 核心结论开场&#10;00:18 架构变化拆解&#10;00:42 开发者实操建议"></textarea>
          </div>
        </div>
      </div>

      <!-- Right: Cinema Monitor + Progress Poll + Downloads -->
      <div class="stack-md">
        <div class="cinema-frame">
          <div class="cinema-meta">
            <span id="vid-monitor-label">成片监视器</span>
            <span id="vid-monitor-spec">H.264 / AAC / yuv420p</span>
          </div>
          <div id="vid-monitor-body">
            <div class="cinema-empty">选择或新建视频工程后点击「异步合成高清成片」</div>
          </div>
          <div id="vid-audio-wrap" class="hidden">
            <audio id="vid-audio-player" controls preload="metadata"></audio>
          </div>
        </div>

        <!-- Async Task Progress -->
        <div id="vid-task-panel" class="panel stack-sm hidden">
          <div class="row-between">
            <strong id="vid-task-step" style="font-size:12.5px;">准备渲染...</strong>
            <span id="vid-task-pct" class="badge badge-accent badge-mono">0%</span>
          </div>
          <div class="progress-track">
            <div id="vid-task-bar" class="progress-fill" style="width:0%;"></div>
          </div>
          <div id="vid-task-meta" class="muted small mono"></div>
        </div>

        <!-- Downloads -->
        <div class="panel stack-sm">
          <h2 class="panel-title">成片与字幕下载</h2>
          <div id="vid-downloads" class="btn-group">
            <span class="muted small">渲染完成后提供 MP4 / SRT / VTT / 封面下载链接</span>
          </div>
          <div id="vid-cover-box" class="mt-sm hidden"></div>
        </div>
      </div>
    </div>
  `;

  await loadCatalogs();
  bindEvents();
  await loadProjectsAndAssets();
  if (payload?.project_id) await selectProject(payload.project_id);
}

export async function onActivate(ctx, payload = null) {
  await loadProjectsAndAssets();
  if (payload?.project_id) await selectProject(payload.project_id);
}

async function loadCatalogs() {
  try {
    const [vRes, sRes, bRes] = await Promise.all([
      api.video.voices().catch(() => null),
      api.video.subtitleStyles().catch(() => null),
      api.video.bgmStyles().catch(() => null),
    ]);
    const vList = asList(vRes, ['voices', 'items', 'data']);
    const sList = asList(sRes, ['styles', 'items', 'data']);
    const bList = asList(bRes, ['styles', 'items', 'data']);
    if (vList.length) voices = vList.map((v) => ({ id: v.id || v.voice_id || v.name, label: v.label || v.display_name || v.name || v.id }));
    if (sList.length) subStyles = sList.map((s) => ({ id: s.id || s.key || s.name, label: s.label || s.title || s.name || s.id }));
    if (bList.length) bgmStyles = bList.map((b) => ({ id: b.id || b.key || b.name, label: b.label || b.title || b.name || b.id }));
  } catch {
    // use defaults
  }

  root.querySelector('#vid-voice').innerHTML = voices.map((v) => `<option value="${esc(v.id)}">${esc(v.label)}</option>`).join('');
  root.querySelector('#vid-sub-style').innerHTML = subStyles.map((s) => `<option value="${esc(s.id)}">${esc(s.label)}</option>`).join('');
  root.querySelector('#vid-bgm-style').innerHTML = bgmStyles.map((b) => `<option value="${esc(b.id)}">${esc(b.label)}</option>`).join('');
}

function bindEvents() {
  root.querySelector('#vid-proj-select').addEventListener('change', (e) => {
    const id = Number(e.target.value);
    if (id) selectProject(id);
  });
  root.querySelector('#vid-btn-new').addEventListener('click', handleNewProject);
  root.querySelector('#vid-btn-save').addEventListener('click', handleSaveProject);
  root.querySelector('#vid-btn-render').addEventListener('click', handleRenderProject);
  root.querySelector('#vid-btn-cover').addEventListener('click', handleGenCover);
  root.querySelector('#vid-btn-to-pub').addEventListener('click', () => {
    if (activeProject) appCtx.goToView('publisher', { video_id: activeProject.id });
  });
  root.querySelector('#vid-btn-add-scene').addEventListener('click', () => {
    scenes.push({ narration: '', visual_title: '', broll_asset_id: null, duration_hint: 5 });
    renderScenes();
  });
}

async function loadProjectsAndAssets() {
  const [pRes, aRes] = await Promise.all([
    api.video.projects(40).catch(() => []),
    api.extractor.assets({ asset_type: 'video', limit: 60 }).catch(() => []),
  ]);
  projects = asList(pRes, ['projects', 'items', 'data']);
  assets = asList(aRes, ['assets', 'items', 'data']);

  const sel = root.querySelector('#vid-proj-select');
  if (!projects.length) {
    sel.innerHTML = `<option value="">-- 暂无视频工程 --</option>`;
    renderScenes();
    return;
  }
  sel.innerHTML = projects.map((p) => `<option value="${p.id}">#${p.id} ${esc(p.title || '未命名工程')} (${esc(p.aspect_ratio || '9:16')})</option>`).join('');
  const target = activeProject?.id || projects[0].id;
  sel.value = String(target);
  await selectProject(target);
}

async function selectProject(id) {
  try {
    const res = await api.video.getProject(id);
    const proj = res.project || res;
    if (!proj || !proj.id) return;
    activeProject = proj;
    setState({ activeVideoId: proj.id });
    root.querySelector('#vid-proj-select').value = String(proj.id);

    ['#vid-btn-save', '#vid-btn-render', '#vid-btn-cover', '#vid-btn-to-pub'].forEach((s) => {
      root.querySelector(s).disabled = false;
    });

    root.querySelector('#vid-title').value = proj.title || '';
    root.querySelector('#vid-aspect').value = proj.aspect_ratio || '9:16';
    if (proj.voice_id) root.querySelector('#vid-voice').value = proj.voice_id;
    if (proj.subtitle_style) root.querySelector('#vid-sub-style').value = proj.subtitle_style;
    if (proj.bgm_style) root.querySelector('#vid-bgm-style').value = proj.bgm_style;
    root.querySelector('#vid-ken-burns').checked = proj.ken_burns !== false && proj.ken_burns !== 0;

    const rawChapters = normalizeArray(proj.chapters || proj.chapters_json);
    root.querySelector('#vid-chapters').value = rawChapters
      .map((c) => (typeof c === 'string' ? c : `${c.timestamp || c.time || '00:00'} ${c.title || ''}`))
      .join('\n');

    scenes = normalizeArray(proj.scenes || proj.scenes_json);
    if (!scenes.length) {
      scenes = [
        { narration: '三秒说结论：为什么你的内容团队需要多轨自动化制片？', visual_title: '黄金三秒开场', broll_asset_id: null },
        { narration: '把脚本、配音、字幕与 B-Roll 串成一条可重复调参的管线。', visual_title: '核心拆解', broll_asset_id: null },
      ];
    }
    renderScenes();
    renderOutputs(proj);
  } catch (err) {
    toast(`加载视频工程失败: ${err.message}`, 'error');
  }
}

function renderScenes() {
  const box = root.querySelector('#vid-scenes-list');
  if (!scenes.length) {
    box.innerHTML = renderEmpty('暂无分镜', '点击右上角「+ 新增镜头」添加口播与画面。');
    return;
  }
  box.innerHTML = scenes.map((sc, idx) => {
    const brollId = sc.broll_asset_id || sc.asset_id || '';
    return `
      <div class="scene-row" data-scene-idx="${idx}">
        <div class="scene-num">${idx + 1}</div>
        <div class="stack-sm">
          <input class="input input-sm" data-field="visual_title" placeholder="镜面大字标题 / 关键词" value="${esc(sc.visual_title || sc.heading || sc.title || '')}" />
          <textarea class="textarea" data-field="narration" style="min-height:62px;" placeholder="本镜口播配音台词...">${esc(sc.narration || sc.text || sc.voiceover || '')}</textarea>
        </div>
        <div class="stack-sm">
          <select class="select select-sm" data-field="broll_asset_id">
            <option value="">自动信息卡画面</option>
            ${assets.map((a) => `<option value="${a.id}" ${String(brollId) === String(a.id) ? 'selected' : ''}>B-Roll #${a.id} ${esc((a.title || '').slice(0, 14))} (${fmtDuration(a.duration_sec)})</option>`).join('')}
          </select>
          <div class="row-between">
            <span class="muted small mono">${esc(sc.narrative_role || `镜头 ${idx + 1}`)}</span>
            <button type="button" class="btn btn-xs btn-danger" data-remove-scene="${idx}">删除</button>
          </div>
        </div>
      </div>
    `;
  }).join('');

  box.querySelectorAll('.scene-row').forEach((row) => {
    const i = Number(row.dataset.sceneIdx);
    row.querySelector('[data-field="visual_title"]').addEventListener('input', (e) => { scenes[i].visual_title = e.target.value; });
    row.querySelector('[data-field="narration"]').addEventListener('input', (e) => { scenes[i].narration = e.target.value; });
    row.querySelector('[data-field="broll_asset_id"]').addEventListener('change', (e) => {
      scenes[i].broll_asset_id = e.target.value ? Number(e.target.value) : null;
    });
  });
  box.querySelectorAll('[data-remove-scene]').forEach((b) => {
    b.addEventListener('click', () => {
      scenes.splice(Number(b.dataset.removeScene), 1);
      renderScenes();
    });
  });
}

function renderOutputs(proj) {
  const monitor = root.querySelector('#vid-monitor-body');
  const audioWrap = root.querySelector('#vid-audio-wrap');
  const audioPlayer = root.querySelector('#vid-audio-player');
  const dlBox = root.querySelector('#vid-downloads');
  const coverBox = root.querySelector('#vid-cover-box');

  const videoUrl = proj.output_video_url || proj.video_url || '';
  const audioUrl = proj.voiceover_url || proj.audio_url || '';
  const srtUrl = proj.subtitle_srt_url || proj.srt_url || '';
  const vttUrl = proj.subtitle_vtt_url || proj.vtt_url || '';
  const coverUrl = proj.cover_url || '';

  root.querySelector('#vid-monitor-label').textContent = proj.title || `工程 #${proj.id}`;
  root.querySelector('#vid-monitor-spec').textContent = `${proj.aspect_ratio || '9:16'} · ${proj.status || 'draft'}`;

  if (videoUrl) {
    monitor.innerHTML = `<video controls preload="metadata" ${coverUrl ? `poster="${safeUrl(coverUrl)}"` : ''} src="${safeUrl(videoUrl)}?t=${Date.now()}"></video>`;
  } else {
    monitor.innerHTML = `<div class="cinema-empty">当前工程尚未合成成片，点击右上角「异步合成高清成片」。</div>`;
  }

  if (audioUrl) {
    audioWrap.classList.remove('hidden');
    audioPlayer.src = `${safeUrl(audioUrl)}?t=${Date.now()}`;
  } else {
    audioWrap.classList.add('hidden');
  }

  const links = [];
  if (videoUrl) links.push(`<a class="btn btn-sm btn-primary" href="${safeUrl(videoUrl)}" download>下载 MP4</a>`);
  if (srtUrl) links.push(`<a class="btn btn-sm btn-secondary" href="${safeUrl(srtUrl)}" download>下载 SRT 字幕</a>`);
  if (vttUrl) links.push(`<a class="btn btn-sm btn-secondary" href="${safeUrl(vttUrl)}" download>下载 VTT 字幕</a>`);
  if (audioUrl) links.push(`<a class="btn btn-sm btn-secondary" href="${safeUrl(audioUrl)}" download>下载配音 MP3</a>`);
  if (coverUrl) links.push(`<a class="btn btn-sm btn-secondary" href="${safeUrl(coverUrl)}" download>下载封面 PNG</a>`);
  dlBox.innerHTML = links.length ? links.join('') : '<span class="muted small">渲染完成后提供 MP4 / SRT / VTT / 封面下载链接</span>';

  if (coverUrl) {
    coverBox.classList.remove('hidden');
    coverBox.innerHTML = `<img src="${safeUrl(coverUrl)}?t=${Date.now()}" alt="视频封面" style="max-height:220px;border-radius:8px;border:1px solid var(--line-subtle);display:block;" />`;
  } else {
    coverBox.classList.add('hidden');
  }
}

function collectPayload() {
  const chapters = root.querySelector('#vid-chapters').value
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const m = line.match(/^(\d{1,2}:\d{2})\s+(.+)$/);
      return m ? { time: m[1], title: m[2] } : { time: '00:00', title: line };
    });

  return {
    title: root.querySelector('#vid-title').value.trim() || '未命名视频工程',
    aspect_ratio: root.querySelector('#vid-aspect').value,
    voice_id: root.querySelector('#vid-voice').value,
    subtitle_style: root.querySelector('#vid-sub-style').value,
    bgm_style: root.querySelector('#vid-bgm-style').value,
    ken_burns: root.querySelector('#vid-ken-burns').checked,
    scenes,
    chapters,
  };
}

async function handleNewProject() {
  const title = getState().activeTopic || 'AI 新趋势 60 秒速读';
  try {
    const res = await api.video.createProject({
      title,
      aspect_ratio: '9:16',
      voice_id: voices[0]?.id || 'zh-CN-YunxiNeural',
      subtitle_style: 'douyin_pop',
      bgm_style: 'tech_pulse',
      ken_burns: true,
      scenes: [
        { visual_title: '核心结论开场', narration: `三秒讲明白：${title} 为什么值得现在关注？` },
        { visual_title: '关键事实对比', narration: '对比旧方案与新工具的实际开销和效率差距，答案很直观。' },
        { visual_title: '立刻上手建议', narration: '建议先从小场景验证，关注我获取完整实操清单。' },
      ],
      chapters: [
        { time: '00:00', title: '核心结论开场' },
        { time: '00:10', title: '关键事实对比' },
        { time: '00:22', title: '立刻上手建议' },
      ],
    });
    const proj = res.project || res;
    activeProject = proj;
    toast(`已新建视频工程 #${proj.id || ''}`, 'ok');
    await appCtx.refreshOverview();
    await loadProjectsAndAssets();
  } catch (err) {
    toast(`新建工程失败: ${err.message}`, 'error');
  }
}

async function handleSaveProject() {
  if (!activeProject) return;
  try {
    const res = await api.video.updateProject(activeProject.id, collectPayload());
    activeProject = res.project || res;
    toast('视频工程配置已保存', 'ok');
  } catch (err) {
    toast(`保存失败: ${err.message}`, 'error');
  }
}

async function handleRenderProject(e) {
  if (!activeProject) return;
  const btn = e.currentTarget;
  btn.disabled = true;
  try {
    await api.video.updateProject(activeProject.id, collectPayload());
    const res = await api.video.renderProject(activeProject.id);
    const taskId = res.task_id;
    toast(taskId ? `渲染任务 #${taskId} 已启动` : '合成完成', 'info');
    if (taskId) {
      startTaskPoll(taskId, btn);
    } else {
      await selectProject(activeProject.id);
      await appCtx.refreshOverview();
      btn.disabled = false;
    }
  } catch (err) {
    toast(`启动渲染失败: ${err.message}`, 'error');
    btn.disabled = false;
  }
}

function startTaskPoll(taskId, renderBtn) {
  if (pollTimer) clearInterval(pollTimer);
  const panel = root.querySelector('#vid-task-panel');
  const stepEl = root.querySelector('#vid-task-step');
  const pctEl = root.querySelector('#vid-task-pct');
  const barEl = root.querySelector('#vid-task-bar');
  const metaEl = root.querySelector('#vid-task-meta');
  panel.classList.remove('hidden');

  const tick = async () => {
    try {
      const task = await api.system.task(taskId);
      const pct = Math.max(0, Math.min(100, Number(task.progress ?? 0)));
      stepEl.textContent = task.step || task.status || '处理中...';
      pctEl.textContent = `${Math.round(pct)}%`;
      barEl.style.width = `${pct}%`;
      barEl.classList.toggle('ok', task.status === 'completed' || task.status === 'done');
      metaEl.textContent = `Task #${taskId} · ${task.status}`;

      if (task.status === 'completed' || task.status === 'done' || task.status === 'success') {
        clearInterval(pollTimer);
        pollTimer = null;
        renderBtn.disabled = false;
        toast('高清视频合成完成！', 'ok');
        await appCtx.refreshOverview();
        await selectProject(activeProject.id);
      } else if (task.status === 'failed' || task.status === 'error') {
        clearInterval(pollTimer);
        pollTimer = null;
        renderBtn.disabled = false;
        toast(`渲染失败: ${task.error || '未知错误'}`, 'error');
      }
    } catch (err) {
      clearInterval(pollTimer);
      pollTimer = null;
      renderBtn.disabled = false;
      toast(`轮询任务状态失败: ${err.message}`, 'error');
    }
  };
  tick();
  pollTimer = setInterval(tick, 1200);
}

async function handleGenCover() {
  if (!activeProject) return;
  try {
    await api.video.generateCover(activeProject.id);
    toast('封面已重新生成', 'ok');
    await selectProject(activeProject.id);
  } catch (err) {
    toast(`封面生成失败: ${err.message}`, 'error');
  }
}
