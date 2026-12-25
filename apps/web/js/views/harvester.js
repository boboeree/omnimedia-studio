/**
 * View: 📥 视频与B-Roll素材库 (Multi-Platform Video & B-Roll Asset Harvester)
 *
 * Native yt-dlp Python SDK (1,800+ extractors) + 14-platform share URL resolver
 * (Douyin/Kuaishou/Xiaohongshu/Bilibili/Weibo/YouTube/TikTok/X/Wikimedia/Archive) |
 * Resolution/Format Probing (1080p/720p/480p/audio_mp3) | Single & Batch Concurrent Harvest |
 * Keyword Royalty-Free B-Roll Search & H.264 Ingestion | FFmpeg Smart Scene Shot Slicer |
 * Unified Material Library with <video> preview and 1-click "送入爆款拆解 →" / "送入视频工坊 →".
 */

import { api } from '../api.js';
import { setState, setActiveTopic, asList } from '../store.js';
import {
  esc,
  safeUrl,
  toast,
  fmtDuration,
  fmtBytes,
  renderEmpty,
  renderLoading,
  normalizeArray,
  renderWorkflowFooter,
  bindWorkflowFooter,
  getRuntime,
} from '../ui.js';

const DEFAULT_PLATFORMS = [
  'douyin',
  'kuaishou',
  'xiaohongshu',
  'bilibili',
  'weibo',
  'youtube',
  'tiktok',
  'twitter_x',
  'wikimedia',
  'archive_org',
];

let root = null;
let appCtx = null;
let activeTab = 'url'; // 'url' | 'broll' | 'batch'
let brollResults = [];
let libraryItems = [];
let filterPlatform = '';
let filterType = '';
let filterQuery = '';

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
        <div class="view-kicker">MEDIA HARVESTER · YT-DLP SDK & 14-PLATFORM RESOLVER</div>
        <h1>视频与B-Roll素材库</h1>
        <p class="view-lead">原生集成 <code>yt-dlp</code> Python SDK（1,800+ 站点提取器）与 14 平台分享口令无水印解析（抖音/快手/小红书/B站/微博/YouTube/TikTok/X），支持多档画质嗅探、批量并发采集、免版权空镜 B-Roll 检索与 FFmpeg 智能镜头切片。</p>
      </div>
      <div id="hv-cap-badges" class="row-wrap">
        <span class="badge badge-ok badge-mono">yt-dlp SDK 就绪</span>
        <span class="badge badge-mono">14+ 平台无水印解析</span>
      </div>
    </div>

    <!-- Harvester Mode Subtabs -->
    <div class="subtabs" id="hv-subtabs" role="tablist">
      <button class="subtab active" data-hvtab="url" type="button">🔗 单条分享口令 / 链接嗅探与高清下载</button>
      <button class="subtab" data-hvtab="broll" type="button">🎞️ 关键词免版权 B-Roll 空镜检索</button>
      <button class="subtab" data-hvtab="batch" type="button">⚡ 多链接并发批量采集队列</button>
    </div>

    <!-- Tab 1: Universal URL / Share Text Probe & Download -->
    <div id="hv-pane-url" class="panel stack-sm mb-md">
      <form id="hv-download-form" class="stack-sm">
        <div class="autopilot-input-row">
          <input
            id="hv-raw-input"
            class="autopilot-main-input"
            type="text"
            placeholder="粘贴抖音/快手/小红书分享口令、B站 BV号或链接、微博/YouTube/TikTok/X 视频 URL..."
            required
          />
          <button id="hv-btn-paste" class="btn btn-ghost" type="button" title="从剪贴板一键读取分享口令或链接">📋 粘贴口令</button>
          <button id="hv-btn-probe" class="btn btn-secondary" type="button">🔍 嗅探画质与元数据</button>
          <button id="hv-btn-download" class="btn btn-primary" type="submit">⬇️ 立即采集入库</button>
        </div>

        <div class="row-between">
          <div class="row-wrap" style="gap:10px;">
            <div class="row" style="gap:5px;">
              <span class="muted small">清晰度档位</span>
              <select id="hv-quality" class="select select-sm" style="width:142px;">
                <option value="1080p">1080p 全高清</option>
                <option value="720p" selected>720p 标准推荐</option>
                <option value="480p">480p 极速轻量</option>
                <option value="audio_mp3">仅提取 MP3 音频</option>
              </select>
            </div>
            <div class="row" style="gap:5px;">
              <span class="muted small">截取上限</span>
              <select id="hv-max-sec" class="select select-sm" style="width:116px;">
                <option value="30">前 30 秒</option>
                <option value="60" selected>前 60 秒</option>
                <option value="120">前 120 秒</option>
                <option value="300">前 5 分钟</option>
              </select>
            </div>
            <input id="hv-tags-input" class="input input-sm" style="width:155px;" placeholder="自定义标签(逗号分隔)" />
          </div>

          <div class="row-wrap" style="gap:12px;">
            <label class="check-row">
              <input id="hv-auto-dewatermark" type="checkbox" checked />
              <span>自动无水印 / 安全边界精修</span>
            </label>
            <label class="check-row">
              <input id="hv-extract-subs" type="checkbox" checked />
              <span>同步提取字幕轨 (SRT/VTT)</span>
            </label>
          </div>
        </div>
      </form>

      <div class="row-wrap" style="gap:6px;">
        <span class="muted small">B站热榜一键填入测试：</span>
        <div id="hv-quick-bili" class="chip-bar"><span class="muted small">读取中...</span></div>
      </div>

      <!-- Probe Result Inspector -->
      <div id="hv-probe-box" class="hidden mt-sm"></div>
    </div>

    <!-- Tab 2: Keyword Royalty-Free B-Roll Search -->
    <div id="hv-pane-broll" class="panel stack-md mb-md hidden">
      <div class="row-between">
        <div>
          <h2 class="panel-title">全球免版权 B-Roll 空镜检索（Wikimedia / Internet Archive / Pexels / Pixabay / 动态合成兜底）</h2>
          <p class="panel-sub">输入英文或中文场景词，一键检索并自动转码为浏览器与剪映直读的 H.264 <code>+faststart</code> 高清片段。</p>
        </div>
      </div>

      <form id="hv-broll-form" class="inline-form">
        <input id="hv-broll-q" class="input" type="text" value="technology" placeholder="输入关键词，例如 technology, AI datacenter, coding, city timelapse..." required />
        <select id="hv-broll-orient" class="select select-sm" style="flex:0 1 148px;">
          <option value="all">全部画幅比例</option>
          <option value="landscape">横屏 16:9</option>
          <option value="portrait">竖屏 9:16</option>
        </select>
        <button id="hv-btn-broll-search" class="btn btn-primary" type="submit">🔎 搜索免版权 B-Roll</button>
      </form>

      <div class="row-wrap" style="gap:6px;">
        <span class="muted small">高频科技空镜词：</span>
        <button type="button" class="chip" data-broll-kw="technology">technology (科技硬件)</button>
        <button type="button" class="chip" data-broll-kw="server datacenter">server datacenter (算力机房)</button>
        <button type="button" class="chip" data-broll-kw="coding programming">coding (代码终端)</button>
        <button type="button" class="chip" data-broll-kw="city timelapse">city timelapse (城市延时)</button>
        <button type="button" class="chip" data-broll-kw="artificial intelligence">AI robotics (人工智能)</button>
      </div>

      <div id="hv-broll-results">${renderEmpty('点击「🔎 搜索免版权 B-Roll」检索全球开放媒体库素材')}</div>
    </div>

    <!-- Tab 3: Multi-URL Batch Harvest Queue -->
    <div id="hv-pane-batch" class="panel stack-sm mb-md hidden">
      <div class="panel-head panel-head-plain">
        <div>
          <h2 class="panel-title">多平台链接并发批量采集队列</h2>
          <p class="panel-sub">每行粘贴一条分享口令或视频 URL（支持抖音、B站、小红书、YouTube 等混合粘贴，自动去重并发下载转码）。</p>
        </div>
        <span class="badge badge-accent">最大 3 路并发</span>
      </div>
      <textarea
        id="hv-batch-textarea"
        class="textarea textarea-mono"
        style="min-height:115px;"
        placeholder="https://www.bilibili.com/video/BV1...\n7.43 复制打开抖音看看 https://v.douyin.com/...\nhttps://commons.wikimedia.org/wiki/File:..."
      ></textarea>
      <div class="row-between">
        <span class="muted small">沿用当前清晰度与自动去水印设置</span>
        <button id="hv-btn-batch-run" class="btn btn-primary" type="button">⚡ 开始并发批量采集</button>
      </div>
      <div id="hv-batch-results" class="hidden mt-sm"></div>
    </div>

    <!-- Always-Visible Unified Material Library -->
    <div class="panel stack-md">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">统一视频与 B-Roll 素材资产库</h2>
          <p class="panel-sub">所有采集视频、免版权空镜与智能切分镜头均同步注册至素材库，可直接预览、切分高光镜头，或一键送入爆款拆解与视频工坊。</p>
        </div>
        <div class="row-wrap">
          <select id="hv-lib-platform" class="select select-sm" style="width:128px;">
            <option value="">全部来源平台</option>
            ${DEFAULT_PLATFORMS.map((p) => `<option value="${p}">${p}</option>`).join('')}
          </select>
          <select id="hv-lib-type" class="select select-sm" style="width:122px;">
            <option value="">全部素材类型</option>
            <option value="video">完整视频</option>
            <option value="broll">B-Roll 空镜</option>
            <option value="shot">切片分镜</option>
            <option value="audio">独立音频</option>
          </select>
          <input id="hv-lib-q" class="input input-sm" style="width:165px;" placeholder="搜索标题 / 标签..." />
          <button id="hv-btn-lib-search" class="btn btn-sm btn-secondary" type="button">筛选</button>
          <button id="hv-btn-lib-refresh" class="btn btn-sm btn-ghost" type="button">↻</button>
        </div>
      </div>

      <div id="hv-library-grid">${renderLoading('正在加载统一视频与 B-Roll 素材库...')}</div>
    </div>

    <div id="hv-workflow-footer"></div>
  `;

  bindEvents();
  renderFooter();

  await Promise.all([loadCapabilities(), loadQuickBiliChips(), loadLibrary()]);
  if (payload) applyPayload(payload);
}

export async function onActivate(ctx, payload = null) {
  await loadLibrary();
  if (payload) applyPayload(payload);
}

function applyPayload(payload) {
  if (payload.tab) switchTab(payload.tab);
  if (payload.url) {
    switchTab('url');
    root.querySelector('#hv-raw-input').value = payload.url;
  }
  if (payload.q) {
    switchTab('broll');
    root.querySelector('#hv-broll-q').value = payload.q;
  }
}

function renderFooter() {
  const wfActions = [
    { label: '03 送去爆款拆解实验室拆解分镜', view: 'replicator' },
    { label: '04 去水印与 dHash 去重精修', view: 'extractor' },
    { label: '06 送入多轨视频·播客·剪映工坊 →', view: 'video', primary: true },
  ];
  const host = root.querySelector('#hv-workflow-footer');
  host.innerHTML = renderWorkflowFooter({
    step: 'MEDIA HARVESTER',
    copy: '采集或切分好的 B-Roll 镜头已自动同步至多轨视频制片厂，可在每镜下拉菜单直接绑定并导出剪映专业版草稿。',
    actions: wfActions,
  });
  bindWorkflowFooter(host, appCtx, wfActions);
}

function switchTab(tab) {
  activeTab = ['url', 'broll', 'batch'].includes(tab) ? tab : 'url';
  root.querySelectorAll('#hv-subtabs .subtab').forEach((b) => {
    b.classList.toggle('active', b.dataset.hvtab === activeTab);
  });
  root.querySelector('#hv-pane-url').classList.toggle('hidden', activeTab !== 'url');
  root.querySelector('#hv-pane-broll').classList.toggle('hidden', activeTab !== 'broll');
  root.querySelector('#hv-pane-batch').classList.toggle('hidden', activeTab !== 'batch');
}

function bindEvents() {
  root.querySelectorAll('#hv-subtabs .subtab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.hvtab));
  });

  root.querySelector('#hv-btn-paste').addEventListener('click', async () => {
    try {
      const clip = await getRuntime().readClipboardUrl();
      if (clip && clip.trim()) {
        root.querySelector('#hv-raw-input').value = clip.trim();
        toast('已从剪贴板读取分享口令/链接', 'ok', 1800);
      } else {
        toast('剪贴板为空或浏览器未授权读取，请直接 Ctrl+V 粘贴', 'info');
      }
    } catch {
      toast('请直接在输入框中 Ctrl+V / ⌘V 粘贴链接', 'info');
    }
  });
  root.querySelector('#hv-btn-probe').addEventListener('click', handleProbeUrl);
  root.querySelector('#hv-download-form').addEventListener('submit', handleDownloadSingle);

  root.querySelector('#hv-broll-form').addEventListener('submit', handleSearchBroll);
  root.querySelectorAll('[data-broll-kw]').forEach((chip) => {
    chip.addEventListener('click', () => {
      root.querySelector('#hv-broll-q').value = chip.dataset.brollKw;
      root.querySelector('#hv-broll-form').requestSubmit();
    });
  });

  root.querySelector('#hv-btn-batch-run').addEventListener('click', handleBatchHarvest);

  root.querySelector('#hv-lib-platform').addEventListener('change', (e) => {
    filterPlatform = e.target.value;
    loadLibrary();
  });
  root.querySelector('#hv-lib-type').addEventListener('change', (e) => {
    filterType = e.target.value;
    loadLibrary();
  });
  root.querySelector('#hv-btn-lib-search').addEventListener('click', () => {
    filterQuery = root.querySelector('#hv-lib-q').value.trim();
    loadLibrary();
  });
  root.querySelector('#hv-lib-q').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      filterQuery = e.target.value.trim();
      loadLibrary();
    }
  });
  root.querySelector('#hv-btn-lib-refresh').addEventListener('click', loadLibrary);
}

async function loadCapabilities() {
  const box = root.querySelector('#hv-cap-badges');
  try {
    const cap = await api.harvester.capabilities();
    const ver = cap.yt_dlp_version || cap.version || '';
    const extCount = cap.extractor_count || cap.extractors_count || 1800;
    const platCount = normalizeArray(cap.platforms || cap.supported_platforms).length || 14;
    if (box) {
      box.innerHTML = `
        <span class="badge badge-ok badge-mono">yt-dlp ${esc(ver || 'SDK')}</span>
        <span class="badge badge-accent badge-mono">${esc(String(extCount))}+ 站点提取器</span>
        <span class="badge badge-mono">${platCount} 平台口令解析</span>
      `;
    }
  } catch {
    // keep default badges
  }
}

async function loadQuickBiliChips() {
  const bar = root.querySelector('#hv-quick-bili');
  if (!bar) return;
  try {
    const res = await api.extractor.bilibiliHot(6);
    const list = asList(res, ['items', 'videos', 'trends', 'data']).slice(0, 5);
    if (!list.length) {
      bar.innerHTML = `<span class="muted small">可直接粘贴任意 B站 BV 号、抖音分享链接或 Wikimedia 视频链接</span>`;
      return;
    }
    bar.innerHTML = list
      .map(
        (v) => `
      <button type="button" class="chip" data-hv-sample="${esc(v.url || v.bvid || '')}" title="${esc(v.title)}">
        <span class="truncate" style="max-width:175px;">${esc(v.title || v.bvid)}</span>
      </button>
    `
      )
      .join('');
    bar.querySelectorAll('[data-hv-sample]').forEach((c) => {
      c.addEventListener('click', () => {
        root.querySelector('#hv-raw-input').value = c.dataset.hvSample;
      });
    });
  } catch {
    bar.innerHTML = `<span class="muted small">粘贴任意视频分享口令或 URL 即可嗅探</span>`;
  }
}

async function handleProbeUrl() {
  const raw_input = root.querySelector('#hv-raw-input').value.trim();
  if (!raw_input) {
    toast('请先粘贴视频链接或分享口令', 'warn');
    return;
  }
  const btn = root.querySelector('#hv-btn-probe');
  const box = root.querySelector('#hv-probe-box');
  btn.disabled = true;
  btn.textContent = '嗅探中...';
  try {
    const res = await api.harvester.probe({ raw_input });
    const info = res.probe || res.info || res;
    const formats = asList(info.formats || info.format_tiers, ['formats', 'tiers', 'items']);
    const subLangs = normalizeArray(info.subtitle_langs || info.subtitles);

    box.classList.remove('hidden');
    box.innerHTML = `
      <div class="inner-tint stack-sm">
        <div class="row-between">
          <div class="row-wrap" style="gap:6px;">
            <span class="badge badge-accent">${esc(info.platform || 'generic')}</span>
            <strong>${esc(info.title || '已解析媒体流')}</strong>
            ${info.uploader ? `<span class="muted small">UP/作者: ${esc(info.uploader)}</span>` : ''}
          </div>
          <span class="badge badge-mono">时长 ${fmtDuration(info.duration_sec || info.duration)}</span>
        </div>

        ${
          formats.length
            ? `
          <div class="probe-tier-grid">
            ${formats
              .map((f) => {
                const tier = f.tier || f.quality || f.label || '720p';
                return `
                  <button type="button" class="probe-tier-btn" data-pick-tier="${esc(tier)}">
                    <strong class="mono">${esc(tier)}</strong>
                    <span class="muted small mono">${esc(f.codec || f.vcodec || 'H.264')}${
                  f.filesize || f.estimated_bytes ? ` · ${fmtBytes(f.filesize || f.estimated_bytes)}` : ''
                }</span>
                  </button>
                `;
              })
              .join('')}
          </div>
        `
            : ''
        }

        ${
          subLangs.length
            ? `<div class="muted small">可用字幕轨: ${subLangs.map((l) => `<span class="badge badge-mono">${esc(l)}</span>`).join(' ')}</div>`
            : ''
        }
      </div>
    `;

    box.querySelectorAll('[data-pick-tier]').forEach((tb) => {
      tb.addEventListener('click', () => {
        const tier = tb.dataset.pickTier;
        const qSel = root.querySelector('#hv-quality');
        const normalized = tier.includes('audio') ? 'audio_mp3' : tier;
        if ([...qSel.options].some((o) => o.value === normalized)) {
          qSel.value = normalized;
        }
        box.querySelectorAll('[data-pick-tier]').forEach((x) => x.classList.toggle('active', x === tb));
        toast(`已选择清晰度档位: ${tier}`, 'info', 1600);
      });
    });

    toast(`解析成功: ${(info.title || info.platform || '').slice(0, 22)}`, 'ok');
  } catch (err) {
    toast(`嗅探失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '🔍 嗅探画质与元数据';
  }
}

async function handleDownloadSingle(e) {
  e.preventDefault();
  const raw_input = root.querySelector('#hv-raw-input').value.trim();
  if (!raw_input) return;
  const qualityVal = root.querySelector('#hv-quality').value;
  const mode = qualityVal === 'audio_mp3' ? 'audio' : 'video';
  const quality = qualityVal === 'audio_mp3' ? '720p' : qualityVal;
  const max_seconds = Number(root.querySelector('#hv-max-sec').value || 60);
  const auto_dewatermark = root.querySelector('#hv-auto-dewatermark').checked;
  const extract_subtitles = root.querySelector('#hv-extract-subs').checked;
  const tags = root
    .querySelector('#hv-tags-input')
    .value.split(/[,，]/)
    .map((s) => s.trim())
    .filter(Boolean);

  const btn = root.querySelector('#hv-btn-download');
  btn.disabled = true;
  btn.textContent = '采集转码中...';
  try {
    const res = await api.harvester.download({
      raw_input,
      quality,
      mode,
      max_seconds,
      auto_dewatermark,
      extract_subtitles,
      tags,
    });
    const item = res.asset || res.item || res;
    toast(`已采集入库: ${(item.title || raw_input).slice(0, 24)}`, 'ok');
    root.querySelector('#hv-raw-input').value = '';
    await appCtx.refreshOverview();
    await loadLibrary();
  } catch (err) {
    toast(`采集失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '⬇️ 立即采集入库';
  }
}

async function handleSearchBroll(e) {
  e.preventDefault();
  const q = root.querySelector('#hv-broll-q').value.trim();
  const orientation = root.querySelector('#hv-broll-orient').value;
  if (!q) return;
  const btn = root.querySelector('#hv-btn-broll-search');
  const box = root.querySelector('#hv-broll-results');
  btn.disabled = true;
  btn.textContent = '检索中...';
  box.innerHTML = renderLoading('正在并发检索 Wikimedia / Archive / Stock 免版权视频库...');
  try {
    const res = await api.harvester.searchBroll({ q, orientation, limit: 12 });
    brollResults = asList(res, ['results', 'items', 'footage', 'data']);
    if (!brollResults.length) {
      box.innerHTML = renderEmpty('未找到匹配空镜', '尝试更换英文或通用场景关键词（如 technology, city, coding）。');
      return;
    }

    box.innerHTML = `
      <div class="material-grid">
        ${brollResults
          .map((it, idx) => {
            const thumb = it.thumbnail || it.thumb_url || it.preview_image || '';
            const previewVid = it.preview_url || (String(it.url || '').endsWith('.mp4') ? it.url : '');
            return `
              <article class="material-card">
                <div class="material-media-box">
                  ${
                    thumb
                      ? `<img src="${safeUrl(thumb)}" alt="${esc(it.title)}" loading="lazy" />`
                      : previewVid
                      ? `<video muted preload="metadata" src="${safeUrl(previewVid)}"></video>`
                      : `<div class="muted small mono">${esc(it.source || 'B-ROLL')}</div>`
                  }
                </div>
                <div class="material-body">
                  <div class="row-between">
                    <span class="badge badge-info">${esc(it.source || 'wikimedia')}</span>
                    <span class="badge badge-mono">${it.duration_sec ? fmtDuration(it.duration_sec) : esc(it.resolution || 'HD')}</span>
                  </div>
                  <div class="line-clamp-2" style="font-weight:600;font-size:12.5px;">${esc(it.title || `B-Roll #${idx + 1}`)}</div>
                  <button type="button" class="btn btn-xs btn-primary" style="margin-top:auto;" data-broll-dl="${idx}">⬇️ 一键转码入库 (H.264)</button>
                </div>
              </article>
            `;
          })
          .join('')}
      </div>
    `;

    box.querySelectorAll('[data-broll-dl]').forEach((dlBtn) => {
      dlBtn.addEventListener('click', async () => {
        const item = brollResults[Number(dlBtn.dataset.brollDl)];
        if (!item) return;
        dlBtn.disabled = true;
        dlBtn.textContent = '下载转码中...';
        try {
          await api.harvester.downloadBroll({
            source_url_or_spec: item.source_url_or_spec || item.download_url || item.url || item,
            url: item.download_url || item.url || '',
            title: item.title || q,
            source: item.source || 'wikimedia',
            tags: [q, 'broll'],
            max_seconds: 12,
          });
          dlBtn.textContent = '✓ 已入库';
          toast(`B-Roll 已转码入库: ${(item.title || q).slice(0, 18)}`, 'ok');
          await appCtx.refreshOverview();
          await loadLibrary();
        } catch (err) {
          toast(`B-Roll 下载失败: ${err.message}`, 'error');
          dlBtn.disabled = false;
          dlBtn.textContent = '⬇️ 一键转码入库 (H.264)';
        }
      });
    });
  } catch (err) {
    box.innerHTML = renderEmpty('B-Roll 检索失败', err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = '🔎 搜索免版权 B-Roll';
  }
}

async function handleBatchHarvest(e) {
  const raw = root.querySelector('#hv-batch-textarea').value.trim();
  const lines = raw.split('\n').map((s) => s.trim()).filter(Boolean);
  if (!lines.length) {
    toast('请每行输入至少一条视频链接或分享口令', 'warn');
    return;
  }
  const btn = e.currentTarget;
  const box = root.querySelector('#hv-batch-results');
  const qualityVal = root.querySelector('#hv-quality').value;
  btn.disabled = true;
  btn.textContent = `正在并发采集 ${lines.length} 条链接...`;
  try {
    const res = await api.harvester.batch({
      raw_lines: lines,
      quality: qualityVal === 'audio_mp3' ? '720p' : qualityVal,
      mode: qualityVal === 'audio_mp3' ? 'audio' : 'video',
      max_seconds: Number(root.querySelector('#hv-max-sec').value || 45),
      auto_dewatermark: root.querySelector('#hv-auto-dewatermark').checked,
    });
    const results = asList(res, ['results', 'items', 'jobs', 'data']);
    box.classList.remove('hidden');
    box.innerHTML = `
      <div class="inner-tint stack-sm">
        <strong>批量采集完成（共处理 ${results.length || lines.length} 条）</strong>
        ${results
          .map(
            (r) => `
          <div class="row-between small">
            <span class="truncate" style="max-width:420px;">${esc(r.title || r.url || r.raw_input || '')}</span>
            <span class="badge ${r.ok !== false && r.status !== 'failed' ? 'badge-ok' : 'badge-danger'}">${esc(
              r.status || (r.ok !== false ? '已入库' : r.error || '失败')
            )}</span>
          </div>
        `
          )
          .join('')}
      </div>
    `;
    toast('批量并发采集已完成！', 'ok');
    await appCtx.refreshOverview();
    await loadLibrary();
  } catch (err) {
    toast(`批量采集失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '⚡ 开始并发批量采集';
  }
}

async function loadLibrary() {
  const grid = root.querySelector('#hv-library-grid');
  if (!grid) return;
  try {
    const res = await api.harvester.library({
      platform: filterPlatform,
      asset_type: filterType,
      q: filterQuery,
      limit: 48,
    });
    libraryItems = asList(res, ['items', 'materials', 'assets', 'library', 'data']);

    // Fallback to media_assets if harvester table is initially empty
    if (!libraryItems.length && !filterPlatform && !filterType && !filterQuery) {
      const extRes = await api.extractor.assets({ limit: 24 }).catch(() => []);
      libraryItems = asList(extRes, ['assets', 'items', 'data']);
    }

    if (!libraryItems.length) {
      grid.innerHTML = renderEmpty('素材库暂无匹配的媒体条目', '在上方粘贴视频链接采集，或检索免版权 B-Roll 一键转码入库。');
      return;
    }

    grid.innerHTML = `
      <div class="material-grid">
        ${libraryItems.map(renderMaterialCard).join('')}
      </div>
    `;

    // Bind Smart Shot Slicer
    grid.querySelectorAll('[data-hv-slice]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const assetId = Number(btn.dataset.hvSlice);
        btn.disabled = true;
        btn.textContent = '切分中...';
        try {
          const out = await api.harvester.sliceShots({
            asset_id: assetId,
            threshold: 0.28,
            max_shots: 6,
          });
          const shots = asList(out, ['shots', 'items', 'assets', 'data']);
          toast(`智能镜头切分完成：新增 ${shots.length || out.count || '多个'} 个独立分镜！`, 'ok');
          await appCtx.refreshOverview();
          await loadLibrary();
        } catch (err) {
          toast(`切分镜头失败: ${err.message}`, 'error');
          btn.disabled = false;
          btn.textContent = '✂️ 智能切镜头';
        }
      });
    });

    // Bind Audio + Subtitle extraction
    grid.querySelectorAll('[data-hv-audio]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const assetId = Number(btn.dataset.hvAudio);
        btn.disabled = true;
        btn.textContent = '提取中...';
        try {
          const out = await api.harvester.extractAudioSubs({ asset_id: assetId });
          const mp3 = toMediaUrl(out.audio_url || out.mp3_url || out.audio_path || '');
          toast('已提取独立 MP3 音轨与 SRT 字幕！', 'ok');
          if (mp3) window.open(safeUrl(mp3), '_blank', 'noopener');
          await loadLibrary();
        } catch (err) {
          toast(`提取音轨字幕失败: ${err.message}`, 'error');
        } finally {
          btn.disabled = false;
          btn.textContent = '🎵 提取音轨/字幕';
        }
      });
    });

    // 1-Click Send to Viral Replicator
    grid.querySelectorAll('[data-hv-to-rep]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const assetId = Number(btn.dataset.hvToRep);
        const title = btn.dataset.hvTitle || '';
        if (title) setActiveTopic(title, { source: 'harvester', id: assetId });
        setState({ activeAssetId: assetId });
        appCtx.goToView('replicator', { asset_id: assetId });
      });
    });

    // 1-Click Send to Video Studio
    grid.querySelectorAll('[data-hv-to-vid]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const assetId = Number(btn.dataset.hvToVid);
        const title = btn.dataset.hvTitle || '';
        if (title) setActiveTopic(title, { source: 'harvester', id: assetId });
        setState({ activeAssetId: assetId });
        appCtx.goToView('video', { mode: 'multitrack', broll_asset_id: assetId });
      });
    });
  } catch (err) {
    grid.innerHTML = renderEmpty('读取素材库失败', err.message);
  }
}

function renderMaterialCard(item) {
  const assetId = item.media_asset_id || item.asset_id || item.id;
  const mediaUrl = toMediaUrl(item.media_url || item.video_url || item.file_path || item.local_path || '');
  const coverUrl = toMediaUrl(item.cover_url || item.thumbnail || item.cover_path || '');
  const isAudio = (item.asset_type || item.mode) === 'audio' || String(mediaUrl).endsWith('.mp3');
  const tags = normalizeArray(item.tags || item.tags_json).slice(0, 4);
  const w = item.width || 0;
  const h = item.height || 0;

  return `
    <article class="material-card">
      <div class="material-media-box">
        ${
          isAudio && mediaUrl
            ? `<div style="width:100%;padding:14px;"><audio controls preload="metadata" src="${safeUrl(mediaUrl)}" style="width:100%;"></audio></div>`
            : mediaUrl
            ? `<video controls preload="metadata" ${coverUrl ? `poster="${safeUrl(coverUrl)}"` : ''} src="${safeUrl(mediaUrl)}"></video>`
            : coverUrl
            ? `<img src="${safeUrl(coverUrl)}" alt="${esc(item.title)}" loading="lazy" />`
            : `<div class="muted small">无预览流</div>`
        }
      </div>

      <div class="material-body">
        <div class="row-between">
          <div class="row-wrap" style="gap:4px;">
            <span class="badge badge-accent">${esc(item.platform || item.source_platform || item.source || 'local')}</span>
            <span class="badge">${esc(item.asset_type || 'video')}</span>
          </div>
          <div class="row" style="gap:4px;">
            ${w && h ? `<span class="badge badge-mono">${w}×${h}</span>` : ''}
            <span class="badge badge-mono">${fmtDuration(item.duration_sec)}</span>
          </div>
        </div>

        <div class="line-clamp-2" style="font-weight:600;font-size:13px;" title="${esc(item.title)}">
          #${assetId} ${esc(item.title || `媒体素材 #${assetId}`)}
        </div>

        ${
          tags.length
            ? `<div class="row-wrap" style="gap:4px;">${tags.map((t) => `<span class="badge" style="font-size:10px;">#${esc(t)}</span>`).join('')}</div>`
            : ''
        }

        ${
          !isAudio
            ? `
          <div class="row-wrap" style="gap:5px;padding-top:4px;border-top:1px dashed var(--line-subtle);">
            <button type="button" class="btn btn-xs btn-secondary" data-hv-slice="${assetId}">✂️ 智能切镜头</button>
            <button type="button" class="btn btn-xs btn-ghost" data-hv-audio="${assetId}">🎵 提取音轨/字幕</button>
          </div>
        `
            : ''
        }

        <div class="row-between" style="margin-top:auto;padding-top:4px;">
          <button type="button" class="btn btn-xs btn-secondary" data-hv-to-rep="${assetId}" data-hv-title="${esc(item.title || '')}">送入爆款拆解 →</button>
          <button type="button" class="btn btn-xs btn-primary" data-hv-to-vid="${assetId}" data-hv-title="${esc(item.title || '')}">送入视频工坊 →</button>
        </div>
      </div>
    </article>
  `;
}
