/**
 * View 06: 多轨视频·播客·剪映 (Multi-Track Video Studio + [阿泽×知夏] Dual-Host Podcast + JianYing Pro Draft .zip + Digital Human PiP)
 */

import { api } from '../api.js';
import { getState, setState, asList } from '../store.js';
import {
  esc,
  safeUrl,
  toast,
  fmtDuration,
  renderEmpty,
  normalizeArray,
  watchTask,
  renderWorkflowFooter,
  bindWorkflowFooter,
  getRuntime,
} from '../ui.js';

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

const DEFAULT_AVATARS = [
  { id: 'analyst_aze', label: '阿泽 · 科技主理人动态口播角标' },
  { id: 'host_zhixia', label: '知夏 · 知性主播动态口播角标' },
  { id: 'studio_minimal', label: '极简声波呼吸环角标' },
];

let root = null;
let appCtx = null;
let studioMode = 'multitrack'; // 'multitrack' | 'podcast'
let voices = DEFAULT_VOICES;
let subStyles = DEFAULT_SUB_STYLES;
let bgmStyles = DEFAULT_BGM_STYLES;
let avatars = DEFAULT_AVATARS;
let projects = [];
let assets = [];
let articlesList = [];
let activeProject = null;
let scenes = [];
let stopTaskWatch = null;

// Podcast state
let podcastTurns = [
  { speaker: '阿泽', voice_id: 'zh-CN-YunxiNeural', text: '今天我们不聊虚的概念，直接算一笔一线内容团队的真实账单。' },
  { speaker: '知夏', voice_id: 'zh-CN-XiaoxiaoNeural', text: '等等，先别抛大词！很多独立创作者最关心的是：这套新方案普通人今天就能跑通吗？' },
  { speaker: '阿泽', voice_id: 'zh-CN-YunxiNeural', text: '问到点子上了。过去剪一条多轨视频加五端改写要四小时，现在把研究、脚本和剪映草稿串起来只要几分钟。' },
  { speaker: '知夏', voice_id: 'zh-CN-XiaoxiaoNeural', text: '而且导出剪映草稿还能自己微调时间轴，不至于像黑盒生成那样改不动，这才叫真提效。' },
];
let podcastEpisodes = [];

function toMediaUrl(pathOrUrl) {
  const s = String(pathOrUrl || '').trim();
  if (!s) return '';
  if (s.startsWith('/media/') || s.startsWith('http://') || s.startsWith('https://')) return s;
  const idx = s.indexOf('/storage/');
  if (idx !== -1) return `/media/${s.slice(idx + '/storage/'.length)}`;
  if (s.startsWith('storage/')) return `/media/${s.slice('storage/'.length)}`;
  return s.startsWith('/') ? s : `/${s}`;
}

export async function mount(container, ctx, payload = null) {
  root = container;
  appCtx = ctx;
  root.innerHTML = `
    <div class="view-header">
      <div class="view-header-copy">
        <div class="view-kicker">06 · Multi-Track NLE, Dual-Host Podcast & JianYing Pro</div>
        <h1>多轨视频·播客·剪映</h1>
        <p class="view-lead">集齐单人口播多轨制片（<code>9:16</code> / <code>3:4</code> / <code>16:9</code>）、<strong>「阿泽 × 知夏」双人对话播客成片</strong>、<strong>数字人口播角标 PiP</strong> 与<strong>一键导出剪映专业版可编辑草稿 (.zip)</strong>。</p>
      </div>
      <div class="btn-group">
        <button id="vid-btn-new" class="btn btn-secondary" type="button">新建工程</button>
        <button id="vid-btn-save" class="btn btn-secondary" type="button" disabled>保存配置</button>
        <button id="vid-btn-to-omnicut" class="btn btn-secondary" type="button">🎞️ 进入内置时间轴精剪 →</button>
        <button id="vid-btn-jianying" class="btn btn-ok" type="button" disabled>✂️ 导出剪映专业版草稿 (.zip)</button>
        <button id="vid-btn-render" class="btn btn-primary" type="button" disabled>异步合成高清成片</button>
      </div>
    </div>

    <div class="subtabs" id="vid-mode-tabs" role="tablist">
      <button class="subtab active" data-vtab="multitrack" type="button">🎬 单人口播多轨制片 & 数字人 PiP</button>
      <button class="subtab" data-vtab="podcast" type="button">🎙️ 双人对话播客生成模式 [阿泽 × 知夏]</button>
    </div>

    <div class="split-aside">
      <!-- Left Column: Either Multi-Track Editor OR Dual-Host Podcast Studio -->
      <div>
        <!-- Pane A: Multi-Track NLE Studio (100% v2 compatible + Digital Human PiP) -->
        <div id="vid-pane-multitrack" class="stack-md">
          <div class="panel panel-tight row-between">
            <div class="row" style="flex:1;min-width:0;">
              <span class="badge">视频工程</span>
              <select id="vid-proj-select" class="select select-sm" style="max-width:320px;"></select>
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
              <div class="field" style="flex:0 1 220px;">
                <label class="field-label">环境 BGM 风格</label>
                <select id="vid-bgm-style" class="select select-sm"></select>
              </div>
              <label class="toggle-pill" style="margin-top:16px;">
                <input id="vid-ken-burns" type="checkbox" checked />
                <span>Ken Burns 静态运镜缩放</span>
              </label>
            </div>

            <!-- NEW v3: Digital Human Presenter PiP Option -->
            <div class="inner-section row-between" style="padding-bottom:2px;">
              <div class="row-wrap" style="gap:8px;">
                <span class="badge badge-accent">数字人角标 PiP</span>
                <select id="vid-pip-preset" class="select select-sm" style="width:225px;"></select>
                <select id="vid-pip-pos" class="select select-sm" style="width:118px;">
                  <option value="bottom_right">右下角悬浮</option>
                  <option value="bottom_left">左下角悬浮</option>
                  <option value="top_right">右上角悬浮</option>
                </select>
              </div>
              <button id="vid-btn-apply-pip" class="btn btn-xs btn-secondary" type="button" disabled>🧑‍💻 叠加数字人口播角标 PiP</button>
            </div>
          </div>

          <!-- Scenes & B-Roll Binding -->
          <div class="panel stack-sm">
            <div class="panel-head panel-head-plain">
              <div>
                <h2 class="panel-title">分镜台词与 B-Roll 素材绑定</h2>
                <p class="panel-sub">每镜可独立绑定 04 去水印精修后的本地视频作为背景 B-Roll，导出剪映草稿时将自动映射至独立视频轨。</p>
              </div>
              <button id="vid-btn-add-scene" class="btn btn-xs btn-secondary" type="button">+ 新增镜头</button>
            </div>
            <div id="vid-scenes-list"></div>
          </div>

          <!-- Bilibili Chapters -->
          <div class="panel stack-sm">
            <div class="field">
              <label class="field-label">
                <span>B站 16:9 章节时间戳（每行一条，从 00:00 开始）</span>
                <span class="badge">bilibili 规范</span>
              </label>
              <textarea id="vid-chapters" class="textarea textarea-mono" style="min-height:76px;" placeholder="00:00 核心结论开场&#10;00:18 架构变化拆解&#10;00:42 开发者实操建议"></textarea>
            </div>
          </div>
        </div>

        <!-- Pane B: NEW v3 Dual-Host Conversational Podcast [阿泽 × 知夏] -->
        <div id="vid-pane-podcast" class="stack-md hidden">
          <div class="panel stack-sm">
            <div class="row-between">
              <h2 class="panel-title">🎙️ 双人对话播客工作台（NotebookLM / Podcastfy 风格）</h2>
              <select id="pod-episodes-select" class="select select-sm" style="max-width:240px;">
                <option value="">-- 历史播客节目 --</option>
              </select>
            </div>

            <div class="hosts-banner">
              <div class="host-card">
                <div class="host-avatar">泽</div>
                <div style="min-width:0;">
                  <strong>阿泽 · 深度产业主理人</strong>
                  <div class="muted small">云希男声 (YunxiNeural) · 拆解底层架构、真实成本账与一手行业事实</div>
                </div>
              </div>
              <div class="host-card">
                <div class="host-avatar zhixia">夏</div>
                <div style="min-width:0;">
                  <strong>知夏 · 犀利读者嘴替</strong>
                  <div class="muted small">晓晓女声 (XiaoxiaoNeural) · 打断公关套话、追问落地痛点与普通人抓手</div>
                </div>
              </div>
            </div>

            <div class="grid-2 mt-sm">
              <div class="field">
                <label class="field-label">对谈主题 / 争议话题</label>
                <input id="pod-topic-input" class="input input-sm" placeholder="输入播客讨论主题..." value="${esc(getState().activeTopic || '')}" />
              </div>
              <div class="field">
                <label class="field-label">或引用已有公众号长文草稿</label>
                <select id="pod-article-select" class="select select-sm"></select>
              </div>
            </div>

            <div class="row-between">
              <div class="row-wrap" style="gap:8px;">
                <span class="muted small">对话轮次</span>
                <select id="pod-turns-count" class="select select-sm" style="width:98px;">
                  <option value="6" selected>6 轮精炼</option>
                  <option value="8">8 轮深聊</option>
                  <option value="10">10 轮长谈</option>
                </select>
                <span class="muted small">视频画幅</span>
                <select id="pod-aspect-select" class="select select-sm" style="width:142px;">
                  <option value="9:16">竖屏播客 9:16</option>
                  <option value="16:9">横屏播客 16:9</option>
                </select>
              </div>
              <div class="btn-group">
                <button id="pod-btn-script" class="btn btn-sm btn-secondary" type="button">1. 自动生成双人对谈台本</button>
                <button id="pod-btn-render" class="btn btn-sm btn-primary" type="button">2. 合成双人语音 MP3 + 声波视频 MP4</button>
              </div>
            </div>
          </div>

          <div class="panel stack-sm">
            <div class="row-between">
              <h2 class="panel-title">双主播逐轮台本编辑器（含 0.28s 自然换气停顿）</h2>
              <button id="pod-btn-add-turn" class="btn btn-xs btn-secondary" type="button">+ 新增一轮对话</button>
            </div>
            <div id="pod-turns-list"></div>
          </div>
        </div>
      </div>

      <!-- Right Column: Cinema Monitor + Progress + JianYing Draft Export + Downloads -->
      <div class="stack-md">
        <div class="cinema-frame">
          <div class="cinema-meta">
            <span id="vid-monitor-label">成片监视器</span>
            <span id="vid-monitor-spec">H.264 / AAC / yuv420p</span>
          </div>
          <div id="vid-monitor-body">
            <div class="cinema-empty">选择或新建视频工程后点击「异步合成高清成片」或合成双人播客</div>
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

        <!-- NEW v3: JianYing Pro Editable Draft Exporter Card -->
        <div class="panel stack-sm">
          <div class="row-between">
            <div>
              <h2 class="panel-title">✂️ 剪映专业版可编辑多轨草稿 (.zip)</h2>
              <p class="panel-sub">导出完整 <code>draft_content.json</code> 微秒时间轴（视频轨 + 配音/BGM轨 + 独立字幕轨）。</p>
            </div>
            <button id="vid-btn-jianying-panel" class="btn btn-xs btn-primary" type="button" disabled>一键打包剪映草稿</button>
          </div>
          <div id="vid-jianying-box" class="muted small">选中任意视频工程后即可一键导出剪映专业版 / CapCut 桌面版草稿压缩包。</div>
        </div>

        <!-- Downloads -->
        <div class="panel stack-sm">
          <h2 class="panel-title">成片与字幕下载</h2>
          <div id="vid-downloads" class="btn-group">
            <span class="muted small">渲染完成后提供 MP4 / SRT / VTT / MP3 / 封面下载链接</span>
          </div>
          <div id="vid-cover-box" class="mt-sm hidden"></div>
        </div>
      </div>
    </div>

    <div id="vid-workflow-footer"></div>
  `;

  await loadCatalogs();
  renderPodcastTurns();
  renderFooter();
  bindEvents();
  await Promise.all([loadProjectsAndAssets(), loadPodcastAux()]);
  if (payload) await applyPayload(payload);
}

export async function onActivate(ctx, payload = null) {
  await Promise.all([loadProjectsAndAssets(), loadPodcastAux()]);
  if (payload) await applyPayload(payload);
}

async function applyPayload(payload) {
  if (payload.mode) switchMode(payload.mode);
  if (payload.topic) {
    root.querySelector('#pod-topic-input').value = payload.topic;
  }
  if (payload.article_id) {
    const sel = root.querySelector('#pod-article-select');
    if (sel) sel.value = String(payload.article_id);
  }
  if (payload.project_id) {
    switchMode('multitrack');
    await selectProject(payload.project_id);
  }
  if (payload.broll_asset_id && scenes.length) {
    switchMode('multitrack');
    scenes[0].broll_asset_id = Number(payload.broll_asset_id);
    renderScenes();
    toast(`已将素材 #${payload.broll_asset_id} 绑定至第 1 镜头 B-Roll`, 'ok');
  }
}

function renderFooter() {
  const wfActions = [
    {
      label: '✂️ 导出剪映专业版草稿 (.zip)',
      onClick: () => handleExportJianying(),
    },
    {
      label: '📅 排入内容日历看板',
      view: 'calendar',
    },
    {
      label: '🚀 送去五端合规与发布中心 →',
      primary: true,
      onClick: () => appCtx.goToView('publisher', activeProject ? { video_id: activeProject.id } : null),
    },
  ];
  const host = root.querySelector('#vid-workflow-footer');
  host.innerHTML = renderWorkflowFooter({
    step: 'STEP 06 · VIDEO & PODCAST',
    copy: '成片合成后可直接下载 MP4/MP3/SRT，或导出剪映专业版多轨草稿二次精剪，随后送去五端合规中心打包分发。',
    actions: wfActions,
  });
  bindWorkflowFooter(host, appCtx, wfActions);
}

function switchMode(mode) {
  studioMode = mode === 'podcast' ? 'podcast' : 'multitrack';
  root.querySelectorAll('#vid-mode-tabs .subtab').forEach((b) => {
    b.classList.toggle('active', b.dataset.vtab === studioMode);
  });
  root.querySelector('#vid-pane-multitrack').classList.toggle('hidden', studioMode !== 'multitrack');
  root.querySelector('#vid-pane-podcast').classList.toggle('hidden', studioMode !== 'podcast');
}

async function loadCatalogs() {
  try {
    const [vRes, sRes, bRes, aRes] = await Promise.all([
      api.video.voices().catch(() => null),
      api.video.subtitleStyles().catch(() => null),
      api.video.bgmStyles().catch(() => null),
      api.video.avatars().catch(() => null),
    ]);
    const vList = asList(vRes, ['voices', 'items', 'data']);
    const sList = asList(sRes, ['styles', 'items', 'data']);
    const bList = asList(bRes, ['styles', 'items', 'data']);
    const avList = asList(aRes, ['avatars', 'presets', 'items', 'data']);
    if (vList.length) voices = vList.map((v) => ({ id: v.id || v.voice_id || v.name, label: v.label || v.display_name || v.name || v.id }));
    if (sList.length) subStyles = sList.map((s) => ({ id: s.id || s.key || s.name, label: s.label || s.title || s.name || s.id }));
    if (bList.length) bgmStyles = bList.map((b) => ({ id: b.id || b.key || b.name, label: b.label || b.title || b.name || b.id }));
    if (avList.length) avatars = avList.map((a) => ({ id: a.id || a.key || a.preset, label: a.label || a.name || a.title || a.id }));
  } catch {
    // use defaults
  }

  root.querySelector('#vid-voice').innerHTML = voices.map((v) => `<option value="${esc(v.id)}">${esc(v.label)}</option>`).join('');
  root.querySelector('#vid-sub-style').innerHTML = subStyles.map((s) => `<option value="${esc(s.id)}">${esc(s.label)}</option>`).join('');
  root.querySelector('#vid-bgm-style').innerHTML = bgmStyles.map((b) => `<option value="${esc(b.id)}">${esc(b.label)}</option>`).join('');
  root.querySelector('#vid-pip-preset').innerHTML = avatars.map((a) => `<option value="${esc(a.id)}">${esc(a.label)}</option>`).join('');
}

function bindEvents() {
  root.querySelectorAll('#vid-mode-tabs .subtab').forEach((tab) => {
    tab.addEventListener('click', () => switchMode(tab.dataset.vtab));
  });

  root.querySelector('#vid-proj-select').addEventListener('change', (e) => {
    const id = Number(e.target.value);
    if (id) selectProject(id);
  });
  root.querySelector('#vid-btn-new').addEventListener('click', handleNewProject);
  root.querySelector('#vid-btn-save').addEventListener('click', handleSaveProject);
  root.querySelector('#vid-btn-render').addEventListener('click', handleRenderProject);
  root.querySelector('#vid-btn-cover').addEventListener('click', handleGenCover);
  root.querySelector('#vid-btn-jianying').addEventListener('click', handleExportJianying);
  root.querySelector('#vid-btn-jianying-panel').addEventListener('click', handleExportJianying);
  root.querySelector('#vid-btn-to-omnicut').addEventListener('click', async (e) => {
    if (!activeProject?.id) {
      appCtx.goToView('omnicut');
      return;
    }
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = '导入时间轴中...';
    try {
      const res = await api.nle.importSource({
        source_type: 'video_project',
        source_id: activeProject.id,
      });
      const proj = res.project || res;
      appCtx.goToView('omnicut', { project_id: proj?.id });
    } catch (err) {
      toast(`导入时间轴失败: ${err.message}`, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = '🎞️ 进入内置时间轴精剪 →';
    }
  });
  root.querySelector('#vid-btn-apply-pip').addEventListener('click', handleApplyPip);
  root.querySelector('#vid-btn-to-pub').addEventListener('click', () => {
    if (activeProject) appCtx.goToView('publisher', { video_id: activeProject.id });
  });
  root.querySelector('#vid-btn-add-scene').addEventListener('click', () => {
    scenes.push({ narration: '', visual_title: '', broll_asset_id: null, duration_hint: 5 });
    renderScenes();
  });

  // Podcast events
  root.querySelector('#pod-btn-script').addEventListener('click', handleGeneratePodcastScript);
  root.querySelector('#pod-btn-render').addEventListener('click', handleRenderPodcastEpisode);
  root.querySelector('#pod-btn-add-turn').addEventListener('click', () => {
    const nextSpeaker = podcastTurns.length % 2 === 0 ? '阿泽' : '知夏';
    podcastTurns.push({
      speaker: nextSpeaker,
      voice_id: nextSpeaker === '阿泽' ? 'zh-CN-YunxiNeural' : 'zh-CN-XiaoxiaoNeural',
      text: '',
    });
    renderPodcastTurns();
  });
  root.querySelector('#pod-episodes-select').addEventListener('change', (e) => {
    const idx = Number(e.target.value);
    if (!Number.isNaN(idx) && podcastEpisodes[idx]) {
      displayPodcastOutput(podcastEpisodes[idx]);
    }
  });
}

async function loadPodcastAux() {
  const [artRes, podRes] = await Promise.all([
    api.editorial.articles(30).catch(() => []),
    api.podcast.list(20).catch(() => []),
  ]);
  articlesList = asList(artRes, ['articles', 'items', 'data']);
  podcastEpisodes = asList(podRes, ['episodes', 'podcasts', 'items', 'data']);

  const artSel = root.querySelector('#pod-article-select');
  if (artSel) {
    artSel.innerHTML =
      `<option value="">-- 不绑定草稿（按左侧主题词生成） --</option>` +
      articlesList.map((a) => `<option value="${a.id}">#${a.id} ${esc((a.title || '未命名文章').slice(0, 26))}</option>`).join('');
  }

  const epSel = root.querySelector('#pod-episodes-select');
  if (epSel) {
    epSel.innerHTML =
      `<option value="">-- 历史播客节目 (${podcastEpisodes.length}) --</option>` +
      podcastEpisodes.map((ep, i) => `<option value="${i}">${esc((ep.title || ep.topic || `播客 #${ep.id || i + 1}`).slice(0, 24))}</option>`).join('');
  }
}

function renderPodcastTurns() {
  const box = root.querySelector('#pod-turns-list');
  if (!box) return;
  if (!podcastTurns.length) {
    box.innerHTML = renderEmpty('暂无对谈台本', '点击上方「1. 自动生成双人对谈台本」生成阿泽 × 知夏多轮交锋脚本。');
    return;
  }

  box.innerHTML = podcastTurns
    .map((turn, idx) => {
      const isZhixia = String(turn.speaker || '').includes('知夏') || String(turn.host || '') === 'B';
      const speaker = isZhixia ? '知夏' : '阿泽';
      return `
        <div class="dialogue-turn" data-turn-idx="${idx}">
          <select class="select select-sm" data-turn-speaker>
            <option value="阿泽" ${!isZhixia ? 'selected' : ''}>🎙️ 阿泽</option>
            <option value="知夏" ${isZhixia ? 'selected' : ''}>🎤 知夏</option>
          </select>
          <textarea class="textarea" data-turn-text style="min-height:54px;" placeholder="${speaker}的对谈台词...">${esc(turn.text || turn.line || turn.content || '')}</textarea>
          <button type="button" class="btn btn-xs btn-danger" data-turn-del="${idx}">删</button>
        </div>
      `;
    })
    .join('');

  box.querySelectorAll('.dialogue-turn').forEach((row) => {
    const i = Number(row.dataset.turnIdx);
    row.querySelector('[data-turn-speaker]').addEventListener('change', (e) => {
      const sp = e.target.value;
      podcastTurns[i].speaker = sp;
      podcastTurns[i].voice_id = sp === '知夏' ? 'zh-CN-XiaoxiaoNeural' : 'zh-CN-YunxiNeural';
    });
    row.querySelector('[data-turn-text]').addEventListener('input', (e) => {
      podcastTurns[i].text = e.target.value;
    });
  });

  box.querySelectorAll('[data-turn-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      podcastTurns.splice(Number(btn.dataset.turnDel), 1);
      renderPodcastTurns();
    });
  });
}

async function handleGeneratePodcastScript(e) {
  const btn = e.currentTarget;
  const articleId = Number(root.querySelector('#pod-article-select').value || 0);
  let topic = root.querySelector('#pod-topic-input').value.trim();
  if (!topic && articleId) {
    topic = articlesList.find((a) => Number(a.id) === articleId)?.title || '';
  }
  if (!topic && !articleId) {
    topic = getState().activeTopic || 'AI 工具降价潮下，单人创作者如何建立护城河';
    root.querySelector('#pod-topic-input').value = topic;
  }

  btn.disabled = true;
  btn.textContent = '撰写对谈交锋台本中...';
  try {
    const turnCount = Number(root.querySelector('#pod-turns-count').value || 6);
    const res = await api.podcast.generateScript({
      topic,
      article_id: articleId || undefined,
      dossier_id: getState().activeDossierId || undefined,
      num_turns: turnCount,
      turns: turnCount,
    });
    const scriptArr = asList(res, ['turns', 'script', 'dialogue', 'items']);
    if (scriptArr.length) {
      podcastTurns = scriptArr.map((t, idx) => ({
        speaker: t.speaker || t.host_name || (idx % 2 === 0 ? '阿泽' : '知夏'),
        voice_id: t.voice_id || (String(t.speaker || '').includes('知夏') ? 'zh-CN-XiaoxiaoNeural' : 'zh-CN-YunxiNeural'),
        text: t.text || t.line || t.content || '',
      }));
      renderPodcastTurns();
      toast(`已生成 ${podcastTurns.length} 轮「阿泽 × 知夏」对话台本`, 'ok');
    }
  } catch (err) {
    toast(`生成播客台本失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '1. 自动生成双人对谈台本';
  }
}

async function handleRenderPodcastEpisode(e) {
  const btn = e.currentTarget;
  const articleId = Number(root.querySelector('#pod-article-select').value || 0);
  const topic =
    root.querySelector('#pod-topic-input').value.trim() ||
    articlesList.find((a) => Number(a.id) === articleId)?.title ||
    '阿泽 × 知夏 · 科技深度对谈';
  const aspect_ratio = root.querySelector('#pod-aspect-select').value;

  const validTurns = podcastTurns.filter((t) => String(t.text || '').trim());
  if (!validTurns.length) {
    toast('请先生成或填写至少一轮对话台词', 'warn');
    return;
  }

  btn.disabled = true;
  btn.textContent = '合成双人语音与声波视频中...';
  try {
    const res = await api.podcast.renderEpisode({
      title: topic,
      topic,
      turns: validTurns,
      script: validTurns,
      aspect_ratio,
      article_id: articleId || undefined,
    });

    if (res.task_id) {
      toast(`播客渲染任务 #${res.task_id} 已启动`, 'info');
      startTaskWatcher(res.task_id, btn, '2. 合成双人语音 MP3 + 声波视频 MP4', async (task) => {
        const resultObj = task.result || res;
        await loadPodcastAux();
        if (resultObj && (resultObj.video_url || resultObj.mp4_url || resultObj.audio_url || resultObj.mp3_url)) {
          displayPodcastOutput(resultObj);
        } else if (podcastEpisodes.length) {
          displayPodcastOutput(podcastEpisodes[0]);
        }
      });
    } else {
      const ep = res.episode || res.podcast || res;
      displayPodcastOutput(ep);
      toast('双人对话播客 MP3 + 动态声波视频 MP4 合成完成！', 'ok');
      await appCtx.refreshOverview();
      await loadPodcastAux();
      btn.disabled = false;
      btn.textContent = '2. 合成双人语音 MP3 + 声波视频 MP4';
    }
  } catch (err) {
    toast(`合成播客失败: ${err.message}`, 'error');
    btn.disabled = false;
    btn.textContent = '2. 合成双人语音 MP3 + 声波视频 MP4';
  }
}

function displayPodcastOutput(ep) {
  const videoUrl = toMediaUrl(ep.video_url || ep.mp4_url || ep.output_video_url || ep.video_path || '');
  const audioUrl = toMediaUrl(ep.audio_url || ep.mp3_url || ep.voiceover_url || ep.audio_path || '');
  const srtUrl = toMediaUrl(ep.srt_url || ep.subtitle_srt_url || ep.srt_path || '');
  const vttUrl = toMediaUrl(ep.vtt_url || ep.subtitle_vtt_url || ep.vtt_path || '');

  root.querySelector('#vid-monitor-label').textContent = `🎙️ [阿泽×知夏] ${ep.title || ep.topic || '双人对话播客'}`;
  root.querySelector('#vid-monitor-spec').textContent = `${ep.aspect_ratio || '9:16'} · 双轨对谈播客`;

  const monitor = root.querySelector('#vid-monitor-body');
  if (videoUrl) {
    monitor.innerHTML = `<video controls preload="metadata" src="${safeUrl(videoUrl)}?t=${Date.now()}"></video>`;
  } else {
    monitor.innerHTML = `<div class="cinema-empty">播客音频已就绪，请播放下方音频条</div>`;
  }

  const audioWrap = root.querySelector('#vid-audio-wrap');
  const audioPlayer = root.querySelector('#vid-audio-player');
  if (audioUrl) {
    audioWrap.classList.remove('hidden');
    audioPlayer.src = `${safeUrl(audioUrl)}?t=${Date.now()}`;
  }

  const links = [];
  if (videoUrl) links.push(`<a class="btn btn-sm btn-primary" href="${safeUrl(videoUrl)}" download>下载播客视频 MP4</a>`);
  if (audioUrl) links.push(`<a class="btn btn-sm btn-ok" href="${safeUrl(audioUrl)}" download>下载播客音频 MP3</a>`);
  if (srtUrl) links.push(`<a class="btn btn-sm btn-secondary" href="${safeUrl(srtUrl)}" download>下载双人 SRT 字幕</a>`);
  if (vttUrl) links.push(`<a class="btn btn-sm btn-secondary" href="${safeUrl(vttUrl)}" download>下载 VTT 字幕</a>`);
  if (links.length) {
    root.querySelector('#vid-downloads').innerHTML = links.join('');
  }
}

/* ---------------- JianYing Pro Draft Export & Digital Human PiP ---------------- */
async function handleExportJianying() {
  if (!activeProject) {
    toast('请先选择或新建一个视频工程', 'warn');
    return;
  }
  const topBtn = root.querySelector('#vid-btn-jianying');
  const panelBtn = root.querySelector('#vid-btn-jianying-panel');
  const box = root.querySelector('#vid-jianying-box');
  topBtn.disabled = true;
  panelBtn.disabled = true;
  topBtn.textContent = '打包剪映草稿中...';
  try {
    await api.video.updateProject(activeProject.id, collectPayload()).catch(() => null);
    const res = await api.jianying.exportProject(activeProject.id);
    const rawZipPath = res.zip_path || res.jianying_zip_path || '';
    const zipUrl = toMediaUrl(res.zip_url || res.url || rawZipPath || '');
    const insp = res.inspection || res.meta || {};
    const tracksCount = insp.tracks_count ?? res.tracks_count ?? 4;
    const subCues = insp.subtitle_cue_count ?? insp.subtitle_cues ?? insp.text_segments ?? scenes.length;
    const draftTitle = res.draft_name || activeProject.title || `剪映草稿_工程#${activeProject.id}`;

    box.innerHTML = `
      <div class="inner-tint stack-sm">
        <div>
          <strong>${esc(draftTitle)}</strong>
          <div class="muted small mono">${tracksCount} 条独立轨道（视频轨 + 配音/BGM轨 + ${subCues} 段字幕）· 含导入指南</div>
        </div>
        <div class="btn-group">
          ${zipUrl ? `<a class="btn btn-xs btn-ok" href="${safeUrl(zipUrl)}" download>⬇️ 下载剪映草稿 (.zip)</a>` : ''}
          <button id="vid-btn-jy-install" type="button" class="btn btn-xs btn-primary">🖥️ 一键直装本地剪映草稿目录</button>
          <button id="vid-btn-jy-reveal" type="button" class="btn btn-xs btn-secondary">📂 在本地文件夹显示</button>
        </div>
      </div>
    `;

    box.querySelector('#vid-btn-jy-install')?.addEventListener('click', async () => {
      try {
        const out = await getRuntime().installJianyingDraft({
          zipUrl,
          zipPath: rawZipPath,
          projectTitle: draftTitle,
        });
        if (out?.installed_dir) {
          toast(`已直装至本地剪映草稿目录: ${out.installed_dir}`, 'ok');
        } else {
          toast('Web 模式下已下载 .zip（使用 Electron 桌面端可自动解压写入本地剪映草稿目录）', 'info');
        }
      } catch (err) {
        toast(`直装失败: ${err.message}`, 'error');
      }
    });

    box.querySelector('#vid-btn-jy-reveal')?.addEventListener('click', () => {
      getRuntime().revealFile(rawZipPath || zipUrl);
    });

    toast('剪映专业版可编辑草稿 (.zip) 已打包完成！', 'ok');
  } catch (err) {
    toast(`导出剪映草稿失败: ${err.message}`, 'error');
  } finally {
    topBtn.disabled = false;
    panelBtn.disabled = false;
    topBtn.textContent = '✂️ 导出剪映专业版草稿 (.zip)';
  }
}

async function handleApplyPip(e) {
  if (!activeProject) return;
  const btn = e.currentTarget;
  const preset = root.querySelector('#vid-pip-preset').value;
  const position = root.querySelector('#vid-pip-pos').value;
  btn.disabled = true;
  btn.textContent = '合成数字人角标中...';
  try {
    const res = await api.video.applyPip(activeProject.id, { preset, position });
    const newUrl = toMediaUrl(res.video_url || res.output_video_url || res.pip_video_url || res.path || '');
    if (newUrl) {
      activeProject.output_video_url = newUrl;
      renderOutputs(activeProject);
    } else {
      await selectProject(activeProject.id);
    }
    toast('已叠加数字人口播动态角标 PiP！', 'ok');
  } catch (err) {
    toast(`叠加数字人角标失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '🧑‍💻 叠加数字人口播角标 PiP';
  }
}

/* ---------------- Core Multi-Track Video Studio Methods (100% v2 compatible) ---------------- */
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
  sel.innerHTML = projects
    .map((p) => `<option value="${p.id}">#${p.id} ${esc(p.title || '未命名工程')} (${esc(p.aspect_ratio || '9:16')})</option>`)
    .join('');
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

    [
      '#vid-btn-save',
      '#vid-btn-render',
      '#vid-btn-cover',
      '#vid-btn-to-pub',
      '#vid-btn-jianying',
      '#vid-btn-jianying-panel',
      '#vid-btn-apply-pip',
    ].forEach((s) => {
      const el = root.querySelector(s);
      if (el) el.disabled = false;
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
  box.innerHTML = scenes
    .map((sc, idx) => {
      const brollId = sc.broll_asset_id || sc.asset_id || '';
      return `
        <div class="scene-row" data-scene-idx="${idx}">
          <div class="scene-num">${idx + 1}</div>
          <div class="stack-sm">
            <input class="input input-sm" data-field="visual_title" placeholder="镜面大字标题 / 关键词" value="${esc(
              sc.visual_title || sc.heading || sc.title || ''
            )}" />
            <textarea class="textarea" data-field="narration" style="min-height:62px;" placeholder="本镜口播配音台词...">${esc(
              sc.narration || sc.text || sc.voiceover || ''
            )}</textarea>
          </div>
          <div class="stack-sm">
            <select class="select select-sm" data-field="broll_asset_id">
              <option value="">自动信息卡画面</option>
              ${assets
                .map(
                  (a) =>
                    `<option value="${a.id}" ${String(brollId) === String(a.id) ? 'selected' : ''}>B-Roll #${a.id} ${esc(
                      (a.title || '').slice(0, 14)
                    )} (${fmtDuration(a.duration_sec)})</option>`
                )
                .join('')}
            </select>
            <div class="row-between">
              <span class="muted small mono">${esc(sc.narrative_role || `镜头 ${idx + 1}`)}</span>
              <button type="button" class="btn btn-xs btn-danger" data-remove-scene="${idx}">删除</button>
            </div>
          </div>
        </div>
      `;
    })
    .join('');

  box.querySelectorAll('.scene-row').forEach((row) => {
    const i = Number(row.dataset.sceneIdx);
    row.querySelector('[data-field="visual_title"]').addEventListener('input', (e) => {
      scenes[i].visual_title = e.target.value;
    });
    row.querySelector('[data-field="narration"]').addEventListener('input', (e) => {
      scenes[i].narration = e.target.value;
    });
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

  const videoUrl = toMediaUrl(proj.output_video_url || proj.video_url || '');
  const audioUrl = toMediaUrl(proj.voiceover_url || proj.audio_url || '');
  const srtUrl = toMediaUrl(proj.subtitle_srt_url || proj.srt_url || '');
  const vttUrl = toMediaUrl(proj.subtitle_vtt_url || proj.vtt_url || '');
  const coverUrl = toMediaUrl(proj.cover_url || '');

  root.querySelector('#vid-monitor-label').textContent = proj.title || `工程 #${proj.id}`;
  root.querySelector('#vid-monitor-spec').textContent = `${proj.aspect_ratio || '9:16'} · ${proj.status || 'draft'}`;

  if (videoUrl) {
    monitor.innerHTML = `<video controls preload="metadata" ${
      coverUrl ? `poster="${safeUrl(coverUrl)}"` : ''
    } src="${safeUrl(videoUrl)}?t=${Date.now()}"></video>`;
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
    coverBox.innerHTML = `<img src="${safeUrl(
      coverUrl
    )}?t=${Date.now()}" alt="视频封面" style="max-height:220px;border-radius:8px;border:1px solid var(--line-subtle);display:block;" />`;
  } else {
    coverBox.classList.add('hidden');
  }
}

function collectPayload() {
  const chapters = root
    .querySelector('#vid-chapters')
    .value.split('\n')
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
    switchMode('multitrack');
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
      startTaskWatcher(taskId, btn, '异步合成高清成片', async () => {
        toast('高清视频合成完成！', 'ok');
        await appCtx.refreshOverview();
        await selectProject(activeProject.id);
      });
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

function startTaskWatcher(taskId, btn, btnOrigText, onFinish) {
  if (stopTaskWatch) {
    stopTaskWatch();
    stopTaskWatch = null;
  }
  const panel = root.querySelector('#vid-task-panel');
  const stepEl = root.querySelector('#vid-task-step');
  const pctEl = root.querySelector('#vid-task-pct');
  const barEl = root.querySelector('#vid-task-bar');
  const metaEl = root.querySelector('#vid-task-meta');
  panel.classList.remove('hidden');

  stopTaskWatch = watchTask(api, taskId, {
    onProgress: (task) => {
      const pct = Math.max(0, Math.min(100, Number(task.progress ?? 0)));
      stepEl.textContent = task.step || task.status || '处理中...';
      pctEl.textContent = `${Math.round(pct)}%`;
      barEl.style.width = `${pct}%`;
      barEl.classList.toggle('ok', task.status === 'completed' || task.status === 'done');
      metaEl.textContent = `Task #${taskId} · ${task.status}`;
    },
    onDone: async (task) => {
      btn.disabled = false;
      if (btnOrigText) btn.textContent = btnOrigText;
      if (typeof onFinish === 'function') await onFinish(task);
    },
    onError: (err) => {
      btn.disabled = false;
      if (btnOrigText) btn.textContent = btnOrigText;
      toast(`渲染失败: ${err.message}`, 'error');
    },
  });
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
