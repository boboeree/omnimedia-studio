/**
 * View 04: 视频去水印与去重精修
 * Extract (Douyin / Bilibili / XHS / generic), Bilibili Hot quick-pick chips,
 * local upload, CC subtitles & top comments drawer,
 * FFmpeg delogo + cropdetect + hflip + speed + metadata strip,
 * before/after dHash Hamming distance report & cinema <video controls> monitor.
 */

import { api } from '../api.js';
import { setState, asList } from '../store.js';
import { esc, safeUrl, toast, fmtDate, fmtDuration, renderEmpty, renderLoading, normalizeArray, renderWorkflowFooter, bindWorkflowFooter } from '../ui.js';

let root = null;
let appCtx = null;
let assets = [];
let selectedAsset = null;

export async function mount(container, ctx, payload = null) {
  root = container;
  appCtx = ctx;
  root.innerHTML = `
    <div class="view-header">
      <div class="view-header-copy">
        <div class="view-kicker">04 · Dewatermark & Uniqueness Mastering</div>
        <h1>视频去水印与去重精修</h1>
        <p class="view-lead">支持抖音/B站/小红书及通用链接无水印提取、本地上传、CC 字幕与热评抓取；FFmpeg 多区域 <code>delogo</code>、黑边裁切、镜像、变速与元数据剥离，并输出前后帧 <code>dHash</code> 汉明距离报告。</p>
      </div>
    </div>

    <div class="panel mb-md stack-sm">
      <form id="ext-url-form" class="inline-form">
        <input id="ext-url-input" class="input" type="text" placeholder="粘贴抖音分享口令、B站 BV 号/链接、小红书或任意视频 URL..." required />
        <button id="ext-btn-extract" class="btn btn-primary" type="submit">提取无水印视频</button>
        <label class="btn btn-secondary" for="ext-upload-file" style="cursor:pointer;">上传本地视频</label>
        <input id="ext-upload-file" type="file" accept="video/*,image/*" class="hidden" />
      </form>
      <div class="row-wrap" style="gap:6px;">
        <span class="muted small">B站热榜一键提取：</span>
        <div id="ext-bili-chips" class="chip-bar"><span class="muted small">加载中...</span></div>
      </div>
    </div>

    <div class="split-left-rail">
      <!-- Left: Asset Library -->
      <div class="panel stack-sm">
        <div class="panel-head panel-head-plain">
          <h2 class="panel-title">素材库 (media_assets)</h2>
          <button id="ext-btn-reload" class="btn btn-xs btn-ghost" type="button">刷新</button>
        </div>
        <div id="ext-asset-list" class="asset-list">${renderLoading('加载素材库...')}</div>
      </div>

      <!-- Right: Cinema Monitor + Dewatermark Controls + dHash Report + CC/Comments -->
      <div class="stack-md">
        <div class="cinema-frame">
          <div class="cinema-meta">
            <span id="ext-monitor-title">未选择视频素材</span>
            <span id="ext-monitor-specs">—</span>
          </div>
          <div id="ext-monitor-screen">
            <div class="cinema-empty">选择左侧素材或上方提取视频以在此监视预览</div>
          </div>
        </div>

        <div class="panel stack-sm">
          <div class="panel-head panel-head-plain">
            <h2 class="panel-title">FFmpeg 去水印与原创去重精修</h2>
            <span id="ext-dhash-badge" class="badge badge-mono">dHash 待检测</span>
          </div>
          <div class="grid-3">
            <div class="field">
              <label class="field-label">delogo 角落预设</label>
              <select id="ext-delogo-preset" class="select select-sm">
                <option value="corners">四角自动遮盖</option>
                <option value="top_right">右上角台标</option>
                <option value="bottom_right">右下角水印</option>
                <option value="both_diagonal">左上 + 右下</option>
                <option value="none">不加 delogo</option>
              </select>
            </div>
            <div class="field">
              <label class="field-label">变速倍率</label>
              <select id="ext-speed" class="select select-sm">
                <option value="1.0">1.00x（原速）</option>
                <option value="1.02" selected>1.02x（微调去重）</option>
                <option value="1.05">1.05x（轻加速）</option>
                <option value="1.08">1.08x（强去重）</option>
              </select>
            </div>
            <div class="field">
              <label class="field-label">其他去重选项</label>
              <div class="row-wrap" style="padding-top:4px;">
                <label class="check-row"><input id="ext-crop" type="checkbox" checked />裁黑边</label>
                <label class="check-row"><input id="ext-hflip" type="checkbox" />镜像</label>
                <label class="check-row"><input id="ext-eq" type="checkbox" checked />色彩微调</label>
                <label class="check-row"><input id="ext-strip" type="checkbox" checked />清元数据</label>
              </div>
            </div>
          </div>
          <div class="row-between mt-sm">
            <div class="btn-group">
              <button id="ext-btn-clean" class="btn btn-primary" type="button" disabled>执行去水印精修并计算 dHash</button>
              <button id="ext-btn-to-replicator" class="btn btn-secondary" type="button" disabled>送去爆款拆解</button>
            </div>
            <button id="ext-btn-del" class="btn btn-sm btn-danger" type="button" disabled>删除素材</button>
          </div>
          <div id="ext-dhash-report" class="dhash-compare hidden"></div>
        </div>

        <!-- CC Subtitles & Top Comments Drawer -->
        <div class="panel stack-sm">
          <div class="row-between">
            <h2 class="panel-title">CC 字幕与热评抽屉</h2>
            <button id="ext-btn-toggle-drawer" class="btn btn-xs btn-ghost" type="button">展开 / 收起</button>
          </div>
          <div id="ext-drawer" class="grid-2 hidden">
            <div>
              <div class="field-label mb-sm">CC 字幕</div>
              <div id="ext-cc-box" class="drawer-body">暂无字幕</div>
            </div>
            <div>
              <div class="field-label mb-sm">热门评论</div>
              <div id="ext-comments-box" class="drawer-body">暂无热评</div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div id="ext-workflow-footer"></div>
  `;

  const wfActions = [
    { label: '📥 前往视频与B-Roll素材库智能切分镜头', view: 'harvester' },
    { label: '03 送去爆款拆解实验室', view: 'replicator' },
    { label: '06 作为 B-Roll 送入多轨视频制片厂 →', view: 'video', primary: true },
  ];
  const wfHost = root.querySelector('#ext-workflow-footer');
  wfHost.innerHTML = renderWorkflowFooter({
    step: 'STEP 04 · MASTERING',
    copy: '已完成无水印提取与 dHash 去重精修 → 下一步：可智能切分为独立镜头，或直接作为 B-Roll 绑定至视频制片厂。',
    actions: wfActions,
  });
  bindWorkflowFooter(wfHost, appCtx, wfActions);

  root.querySelector('#ext-url-form').addEventListener('submit', handleExtract);
  root.querySelector('#ext-upload-file').addEventListener('change', handleUpload);
  root.querySelector('#ext-btn-reload').addEventListener('click', loadAssets);
  root.querySelector('#ext-btn-clean').addEventListener('click', handleClean);
  root.querySelector('#ext-btn-to-replicator').addEventListener('click', () => {
    if (selectedAsset) appCtx.goToView('replicator', { asset_id: selectedAsset.id });
  });
  root.querySelector('#ext-btn-del').addEventListener('click', handleDelete);
  root.querySelector('#ext-btn-toggle-drawer').addEventListener('click', () => {
    root.querySelector('#ext-drawer').classList.toggle('hidden');
  });

  await Promise.all([loadBiliHot(), loadAssets()]);
  if (payload?.url) root.querySelector('#ext-url-input').value = payload.url;
}

export async function onActivate(ctx, payload = null) {
  await loadAssets();
  if (payload?.url) root.querySelector('#ext-url-input').value = payload.url;
}

async function loadBiliHot() {
  const box = root.querySelector('#ext-bili-chips');
  try {
    const res = await api.extractor.bilibiliHot(8);
    const list = asList(res, ['items', 'videos', 'trends', 'data']);
    if (!list.length) {
      box.innerHTML = `<span class="muted small">暂无缓存（可先到 02 雷达抓 B站热榜）</span>`;
      return;
    }
    box.innerHTML = list.slice(0, 8).map((v) => `
      <button type="button" class="chip" data-bili-url="${esc(v.url || v.bvid || '')}" title="${esc(v.title)}">
        <span class="truncate" style="max-width:160px;">${esc(v.title || v.bvid)}</span>
      </button>
    `).join('');
    box.querySelectorAll('[data-bili-url]').forEach((b) => {
      b.addEventListener('click', () => {
        root.querySelector('#ext-url-input').value = b.dataset.biliUrl;
        root.querySelector('#ext-url-form').requestSubmit();
      });
    });
  } catch {
    box.innerHTML = `<span class="muted small">暂不可用</span>`;
  }
}

async function loadAssets() {
  const listBox = root.querySelector('#ext-asset-list');
  try {
    const res = await api.extractor.assets({ limit: 50 });
    assets = asList(res, ['assets', 'items', 'data']);
    if (!assets.length) {
      listBox.innerHTML = renderEmpty('素材库为空', '提取视频链接或上传本地视频开始精修。');
      return;
    }
    listBox.innerHTML = assets.map((a) => `
      <div class="asset-row ${selectedAsset && Number(selectedAsset.id) === Number(a.id) ? 'active' : ''}" data-asset-id="${a.id}">
        ${a.cover_url ? `<img class="asset-thumb" src="${safeUrl(a.cover_url)}" alt="${esc(a.title)}" loading="lazy" />` : `<div class="asset-thumb"></div>`}
        <div style="min-width:0;">
          <div class="truncate" style="font-weight:600;font-size:12.5px;">${esc(a.title || `素材 #${a.id}`)}</div>
          <div class="muted small">${esc(a.source_platform || 'local')} · ${fmtDuration(a.duration_sec)} · ${a.width || 0}×${a.height || 0}</div>
          <div class="row" style="gap:4px;margin-top:2px;">
            ${a.watermark_removed ? '<span class="badge badge-ok">已去水印</span>' : '<span class="badge">原始</span>'}
            ${a.hamming_dist !== undefined && a.hamming_dist !== null && a.hamming_dist > 0 ? `<span class="badge badge-mono badge-accent">ΔH=${a.hamming_dist}</span>` : ''}
          </div>
        </div>
      </div>
    `).join('');
    listBox.querySelectorAll('.asset-row').forEach((row) => {
      row.addEventListener('click', () => {
        const found = assets.find((x) => Number(x.id) === Number(row.dataset.assetId));
        if (found) selectAsset(found);
      });
    });
    if (selectedAsset) {
      const updated = assets.find((x) => Number(x.id) === Number(selectedAsset.id));
      selectAsset(updated || assets[0]);
    } else {
      selectAsset(assets[0]);
    }
  } catch (err) {
    listBox.innerHTML = renderEmpty('加载素材库失败', err.message);
  }
}

function selectAsset(asset) {
  selectedAsset = asset;
  setState({ activeAssetId: asset?.id || null });
  root.querySelectorAll('.asset-row').forEach((r) => {
    r.classList.toggle('active', Number(r.dataset.assetId) === Number(asset?.id));
  });

  const btnClean = root.querySelector('#ext-btn-clean');
  const btnRep = root.querySelector('#ext-btn-to-replicator');
  const btnDel = root.querySelector('#ext-btn-del');
  btnClean.disabled = !asset;
  btnRep.disabled = !asset;
  btnDel.disabled = !asset;

  if (!asset) return;
  root.querySelector('#ext-monitor-title').textContent = asset.title || `素材 #${asset.id}`;
  root.querySelector('#ext-monitor-specs').textContent = `${asset.width || 0}×${asset.height || 0} · ${fmtDuration(asset.duration_sec)} · ${fmtDate(asset.created_at)}`;

  const screen = root.querySelector('#ext-monitor-screen');
  const mediaUrl = asset.media_url || asset.video_url || '';
  if (mediaUrl) {
    if ((asset.asset_type || 'video') === 'image') {
      screen.innerHTML = `<img src="${safeUrl(mediaUrl)}" alt="${esc(asset.title)}" style="max-height:380px;margin:0 auto;display:block;border-radius:6px;" />`;
    } else {
      screen.innerHTML = `<video controls preload="metadata" ${asset.cover_url ? `poster="${safeUrl(asset.cover_url)}"` : ''} src="${safeUrl(mediaUrl)}"></video>`;
    }
  } else {
    screen.innerHTML = `<div class="cinema-empty">当前素材无可用预览流 URL</div>`;
  }

  // dHash report
  const dBadge = root.querySelector('#ext-dhash-badge');
  const dBox = root.querySelector('#ext-dhash-report');
  if (asset.dhash_before || asset.dhash_after) {
    const dist = Number(asset.hamming_dist ?? 0);
    dBadge.textContent = `汉明距离 Δ=${dist}`;
    dBadge.className = `badge badge-mono ${dist >= 5 ? 'badge-ok' : 'badge-warn'}`;
    dBox.classList.remove('hidden');
    dBox.innerHTML = `
      <div class="dhash-box"><div class="muted small">精修前 dHash</div><div class="dhash-hex">${esc(asset.dhash_before || '—')}</div></div>
      <div class="dhash-box"><div class="muted small">精修后 dHash</div><div class="dhash-hex">${esc(asset.dhash_after || '—')}</div></div>
      <div class="dhash-box"><div class="muted small">指纹汉明距离</div><div class="dhash-hex" style="color:${dist >= 5 ? 'var(--ok)' : 'var(--accent)'};">${dist} bit（${dist >= 8 ? '强原创差异' : dist >= 4 ? '中等差异' : '微调差异'}）</div></div>
    `;
  } else {
    dBadge.textContent = 'dHash 待精修计算';
    dBadge.className = 'badge badge-mono';
    dBox.classList.add('hidden');
  }

  // CC Subtitles & Top Comments
  const cc = normalizeArray(asset.cc_subtitles || asset.cc_subtitles_json);
  const cmts = normalizeArray(asset.top_comments || asset.top_comments_json);
  root.querySelector('#ext-cc-box').innerHTML = cc.length
    ? cc.slice(0, 60).map((s) => `<div><span class="mono muted">${esc(s.start ?? s.from ?? '')}</span> ${esc(typeof s === 'string' ? s : (s.text || s.content || ''))}</div>`).join('')
    : '<span class="muted">暂无 CC 字幕</span>';
  root.querySelector('#ext-comments-box').innerHTML = cmts.length
    ? cmts.slice(0, 30).map((c) => `<div style="margin-bottom:6px;padding-bottom:6px;border-bottom:1px solid var(--line-subtle);"><strong>${esc(c.author || c.user || '网友')}</strong>：${esc(typeof c === 'string' ? c : (c.content || c.text || ''))}</div>`).join('')
    : '<span class="muted">暂无热门评论</span>';
}

async function handleExtract(e) {
  e.preventDefault();
  const url = root.querySelector('#ext-url-input').value.trim();
  const btn = root.querySelector('#ext-btn-extract');
  if (!url) return;
  btn.disabled = true;
  btn.textContent = '提取中...';
  try {
    const res = await api.extractor.extract({ url });
    const asset = res.asset || res;
    selectedAsset = asset;
    root.querySelector('#ext-url-input').value = '';
    toast(`提取成功: ${asset.title || ''}`, 'ok');
    await appCtx.refreshOverview();
    await loadAssets();
  } catch (err) {
    toast(`提取失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '提取无水印视频';
  }
}

async function handleUpload(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  toast(`正在上传 ${file.name}...`, 'info');
  try {
    const res = await api.extractor.upload(file, file.name);
    selectedAsset = res.asset || res;
    toast(`上传成功: ${file.name}`, 'ok');
    await appCtx.refreshOverview();
    await loadAssets();
  } catch (err) {
    toast(`上传失败: ${err.message}`, 'error');
  } finally {
    e.target.value = '';
  }
}

async function handleClean(e) {
  if (!selectedAsset) return;
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.textContent = 'FFmpeg 精修中...';
  try {
    const res = await api.extractor.clean(selectedAsset.id, {
      delogo_preset: root.querySelector('#ext-delogo-preset').value,
      crop_black_bars: root.querySelector('#ext-crop').checked,
      hflip: root.querySelector('#ext-hflip').checked,
      color_tweak: root.querySelector('#ext-eq').checked,
      speed: Number(root.querySelector('#ext-speed').value),
      strip_metadata: root.querySelector('#ext-strip').checked,
    });
    selectedAsset = res.asset || res;
    toast(`精修完成！dHash 汉明距离 = ${selectedAsset.hamming_dist ?? '—'}`, 'ok');
    await appCtx.refreshOverview();
    await loadAssets();
  } catch (err) {
    toast(`精修失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '执行去水印精修并计算 dHash';
  }
}

async function handleDelete() {
  if (!selectedAsset) return;
  try {
    await api.extractor.deleteAsset(selectedAsset.id);
    toast('已删除素材', 'ok');
    selectedAsset = null;
    await appCtx.refreshOverview();
    await loadAssets();
  } catch (err) {
    toast(`删除失败: ${err.message}`, 'error');
  }
}
