/* OmniMedia Studio (声浪工坊) — Frontend Studio Controller */
const state = {
  activeView: "aihot",
  activeTopic: "",
  activeSummary: "",
  activePlatform: "AIHOT",
  activeAngle: "contrarian",
  aihotCat: "all",
  radarPlatform: "all",
  lastDigestId: 0,
  assets: [],
  articles: [],
  videos: [],
  currentArticle: null,
  currentVideo: null,
  publishPayloads: {},
  publishArticleId: 0,
  publishVideoId: 0,
};

const ANGLE_LABELS = {
  contrarian: "反共识逆向拆解",
  playbook: "一线实操避坑 SOP",
  cross_domain: "跨界降维类比",
  micro_case: "微观算账与个体叙事",
};

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

let toastTimer = null;
function toast(msg, isError = false) {
  const el = document.getElementById("toast-bar");
  el.textContent = msg;
  el.classList.toggle("error", isError);
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.textContent = ""; }, 4500);
}

async function api(url, opts = {}) {
  const res = await fetch(url, opts);
  const contentType = res.headers.get("content-type") || "";
  const data = contentType.includes("application/json") ? await res.json() : await res.text();
  if (!res.ok) {
    throw new Error((data && data.detail) || `请求失败 (${res.status})`);
  }
  return data;
}

function setActiveTopic(title, summary = "", platform = "综合", angle = state.activeAngle) {
  state.activeTopic = title;
  state.activeSummary = summary;
  state.activePlatform = platform;
  state.activeAngle = angle;
  document.getElementById("active-topic-label").textContent = title || "未选择选题";
  document.getElementById("active-angle-tag").textContent = ANGLE_LABELS[angle] || angle;
  const artTopic = document.getElementById("input-article-topic");
  const vidTopic = document.getElementById("input-video-topic");
  if (artTopic && !artTopic.value) artTopic.value = title;
  else if (artTopic) artTopic.value = title;
  if (vidTopic) vidTopic.value = title;
}

function switchView(view) {
  state.activeView = view;
  document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
  document.querySelectorAll(".view").forEach((s) => s.classList.toggle("active", s.id === `view-${view}`));
  if (view === "radar") { loadTrends(); loadBenchmarks(""); }
  if (view === "extractor") loadAssets();
  if (view === "wechat") loadArticles();
  if (view === "video") { loadAssets().then(loadVideos); }
  if (view === "publish") { loadPublishDraft(); loadPublishJobs(); }
  if (view === "settings") { loadSettings(); loadOssMatrix(); }
}

async function refreshDashboardStats() {
  try {
    const d = await api("/api/dashboard");
    document.getElementById("stat-ai-selected").textContent = `${d.counts.ai_selected}/${d.counts.ai_items}`;
    document.getElementById("stat-trends").textContent = d.counts.trends;
    document.getElementById("stat-assets").textContent = d.counts.assets;
    document.getElementById("stat-outputs").textContent = `${d.counts.articles} / ${d.counts.videos}`;
  } catch (e) {
    console.warn("stats err:", e);
  }
}

/* ── 01 AIHOT Intelligence Feed ─────────────────────────────────────────────── */
async function loadAihot() {
  const selOnly = document.getElementById("chk-aihot-selected").checked;
  try {
    const [clustersData, itemsData, sourcesData, digestsData] = await Promise.all([
      api("/api/aihot/clusters?limit=8"),
      api(`/api/aihot/items?selected_only=${selOnly}&category=${state.aihotCat}&limit=40`),
      api("/api/aihot/sources"),
      api("/api/aihot/digests?limit=1"),
    ]);

    const cGrid = document.getElementById("aihot-clusters-grid");
    const clusters = clustersData.clusters || [];
    cGrid.innerHTML = clusters.length
      ? clusters.map((c) => `
        <article class="cluster-card">
          <div class="cluster-top">
            <span class="tier-badge">${esc(c.source_count)} 独立信源</span>
            <span class="heat-num">热度 ${esc(c.heat_score)}</span>
          </div>
          <h3>${esc(c.cluster_title)}</h3>
          <p class="muted small" style="margin:0;">${esc(c.summary)}</p>
        </article>
      `).join("")
      : `<p class="muted">暂无事件簇，点击右上角「抓取最新信源」启动采集。</p>`;

    let items = itemsData.items || [];
    if (!items.length && selOnly) {
      // Fall back quietly to show all items if strict filter yields zero
      const all = await api(`/api/aihot/items?selected_only=false&category=${state.aihotCat}&limit=30`);
      items = all.items || [];
    }
    const iList = document.getElementById("aihot-items-list");
    iList.innerHTML = items.length
      ? items.map((it) => {
          const entities = (it.entities || []).map((e) => `<span class="entity-tag">${esc(e)}</span>`).join("");
          return `
            <article class="ai-item-card">
              <div class="ai-score-box ${it.selected ? "selected" : ""}">
                <div class="ai-score-main">${esc(it.final_score)}</div>
                <div class="ai-score-sub">${esc(it.score_1)} / ${esc(it.score_2)}</div>
              </div>
              <div>
                <div class="ai-meta-row">
                  <span class="tier-badge ${it.tier === "T2" ? "t2" : ""}">${esc(it.tier)} · ${esc(it.source_name)}</span>
                  ${entities}
                  <span class="muted small">${it.selected ? "已过精选门槛" : "观察动态"}</span>
                </div>
                <a class="ai-item-title" href="${esc(it.url)}" target="_blank" rel="noopener">${esc(it.zh_title)}</a>
                <p class="ai-item-summary">${esc(it.answer_summary)}</p>
                <p class="ai-item-tip">${esc(it.recommend_reason)}</p>
              </div>
              <div class="ai-actions">
                <button class="btn btn-primary btn-sm" onclick="sendAihotToIdeation(${it.id})">破局选题</button>
                <button class="btn btn-secondary btn-sm" onclick="quickArticleFromTopic('${esc(it.zh_title).replace(/'/g, "")}','${esc(it.answer_summary).replace(/'/g, "")}')">写公众号</button>
              </div>
            </article>
          `;
        }).join("")
      : `<p class="muted">当前分类暂无情报条目。</p>`;

    window._aihotItems = items;

    const sList = document.getElementById("aihot-sources-list");
    sList.innerHTML = (sourcesData.sources || []).map((s) => `
      <div class="source-row">
        <div>
          <strong>${esc(s.name)}</strong>
          <div class="muted small">${esc(s.tier)} · ${esc(s.kind)} · 抓取 ${esc(s.last_count || 0)} 条</div>
        </div>
        <button class="btn btn-ghost btn-sm" onclick="toggleSource('${esc(s.id)}', ${!s.enabled})">${s.enabled ? "停用" : "启用"}</button>
      </div>
    `).join("");

    if (digestsData.digests && digestsData.digests.length) {
      renderDigestCard(digestsData.digests[0]);
    }
    refreshDashboardStats();
  } catch (e) {
    toast(`加载 AIHOT 失败：${e.message}`, true);
  }
}

function renderDigestCard(d) {
  state.lastDigestId = d.id;
  const panel = document.getElementById("aihot-digest-panel");
  panel.classList.remove("hidden");
  document.getElementById("digest-title").textContent = d.title;
  document.getElementById("digest-lead").textContent = d.lead_summary;
  const body = document.getElementById("digest-body");
  body.innerHTML = (d.sections || []).map((sec) => `
    <div class="digest-sec">
      <h3>${esc(sec.section)}</h3>
      <ul style="margin:0;padding-left:18px;">
        ${(sec.items || []).map((x) => `<li><strong>${esc(x.zh_title)}</strong> (${esc(x.source_name)} · ${esc(x.final_score)}分)</li>`).join("")}
      </ul>
    </div>
  `).join("");
}

window.sendAihotToIdeation = async function (id) {
  const it = (window._aihotItems || []).find((x) => x.id === id);
  if (!it) return;
  setActiveTopic(it.zh_title, it.answer_summary, it.source_name);
  switchView("radar");
  await runIdeation(it.zh_title, it.answer_summary, it.source_name);
};

window.toggleSource = async function (sid, enabled) {
  await api(`/api/aihot/sources/${sid}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled }),
  });
  toast(enabled ? "信源已启用" : "信源已停用");
  loadAihot();
};

/* ── 02 Trend Radar & Anti-Homogenization ───────────────────────────────────── */
async function loadTrends() {
  const kw = document.getElementById("input-radar-search").value.trim();
  const data = await api(`/api/trends?platform=${state.radarPlatform}&keyword=${encodeURIComponent(kw)}&limit=60`);
  const list = data.trends || [];
  window._trends = list;
  const box = document.getElementById("trends-list");
  box.innerHTML = list.length
    ? list.map((t) => `
      <div class="trend-row ${state.activeTopic === t.title ? "active" : ""}" onclick="selectTrend(${t.id})">
        <div class="trend-score">${esc(t.normalized_score)}</div>
        <div>
          <div class="trend-title">${esc(t.title)}</div>
          <div class="trend-meta">
            <span>${esc(t.platform_label)}</span>
            <span>${esc(t.hot_value)}</span>
            <span>${esc(t.category)}</span>
          </div>
        </div>
        <button class="btn btn-secondary btn-sm" onclick="event.stopPropagation();selectTrend(${t.id})">拆解视角</button>
      </div>
    `).join("")
    : `<p class="muted">暂无匹配热点，尝试切换平台或刷新七大热榜。</p>`;

  // Populate quick-pick Bilibili chips in Extractor view
  const biliItems = list.filter((t) => t.platform === "bilibili" && t.extra && t.extra.bvid).slice(0, 5);
  if (biliItems.length) {
    document.getElementById("bili-quick-chips").innerHTML = biliItems.map((b) =>
      `<button class="pill" onclick="fillAndExtract('${esc(b.extra.bvid)}')">${esc(b.title.slice(0, 14))}…</button>`
    ).join("");
  }
}

window.selectTrend = async function (id) {
  const t = (window._trends || []).find((x) => x.id === id);
  if (!t) return;
  setActiveTopic(t.title, t.summary, t.platform_label);
  await runIdeation(t.title, t.summary, t.platform_label);
  loadTrends();
};

async function runIdeation(title, summary, platform) {
  const el = document.getElementById("ideation-result");
  el.innerHTML = `<p class="muted">正在执行横纵分析与反同质化视角生成…</p>`;
  try {
    const res = await api("/api/ideation/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic_title: title, topic_summary: summary, platform }),
    });
    el.innerHTML = `
      <p class="small muted"><strong>横纵分析：</strong>${esc(res.hv_analysis.vertical)} ${esc(res.hv_analysis.horizontal)}</p>
      <ul class="trap-list">${(res.homogenization_trap || []).map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
      ${(res.angles || []).map((a) => `
        <div class="angle-card">
          <div class="angle-head">
            <strong>${esc(a.label)}</strong>
            <span class="entity-tag">差异度 ${esc(a.differentiation_score)}</span>
          </div>
          <p class="small muted" style="margin:0 0 8px;">${esc(a.thesis)}</p>
          <div class="btn-group">
            <button class="btn btn-primary btn-sm" onclick="useAngleForArticle('${esc(a.key)}')">写公众号</button>
            <button class="btn btn-secondary btn-sm" onclick="useAngleForVideo('${esc(a.key)}')">拍视频</button>
          </div>
        </div>
      `).join("")}
    `;
  } catch (e) {
    el.innerHTML = `<p style="color:var(--bad);">拆解失败：${esc(e.message)}</p>`;
  }
}

async function loadBenchmarks(keyword) {
  try {
    const data = await api(`/api/benchmarks/search?keyword=${encodeURIComponent(keyword)}`);
    const box = document.getElementById("benchmarks-list");
    const vids = data.bilibili_videos || [];
    box.innerHTML = vids.length
      ? vids.slice(0, 5).map((v) => {
          const bvid = (v.extra && v.extra.bvid) || "";
          return `
            <div class="bench-item">
              <div style="min-width:0;">
                <div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(v.title)}</div>
                <div class="muted small">${esc(v.hot_value)} · ${esc(bvid)}</div>
              </div>
              ${bvid ? `<button class="btn btn-secondary btn-sm" onclick="fillAndExtract('${esc(bvid)}')">提取去水印</button>` : ""}
            </div>
          `;
        }).join("")
      : `<p class="muted small">暂无对标视频，请先刷新热点。</p>`;
  } catch (e) {
    console.warn(e);
  }
}

window.fillAndExtract = function (bvid) {
  switchView("extractor");
  document.getElementById("input-extract-url").value = bvid;
  toast(`已填入 ${bvid}，点击「解析提取无水印视频」即可采集`);
};

window.useAngleForArticle = function (angleKey) {
  state.activeAngle = angleKey;
  document.getElementById("active-angle-tag").textContent = ANGLE_LABELS[angleKey] || angleKey;
  document.getElementById("select-article-angle").value = angleKey;
  switchView("wechat");
  generateArticleAction();
};

window.useAngleForVideo = function (angleKey) {
  state.activeAngle = angleKey;
  document.getElementById("active-angle-tag").textContent = ANGLE_LABELS[angleKey] || angleKey;
  switchView("video");
  generateScriptAction();
};

window.quickArticleFromTopic = function (title, summary) {
  setActiveTopic(title, summary, "AIHOT");
  switchView("wechat");
  generateArticleAction();
};

/* ── 03 Extractor & Dewatermarking ──────────────────────────────────────────── */
async function loadAssets() {
  const data = await api("/api/assets");
  state.assets = data.assets || [];
  const sel = document.getElementById("select-dewm-asset");
  sel.innerHTML = state.assets.length
    ? state.assets.map((a) => `<option value="${a.id}">#${a.id} ${esc(a.title)} (${a.width}×${a.height})</option>`).join("")
    : `<option value="">暂无视频素材，请先提取或上传</option>`;

  const grid = document.getElementById("assets-grid");
  grid.innerHTML = state.assets.length
    ? state.assets.map((a) => `
      <div class="asset-card">
        ${a.cover_url ? `<img src="${esc(a.cover_url)}" alt="${esc(a.title)}" />` : `<div style="height:140px;background:#15181e;"></div>`}
        <div class="asset-body">
          <div style="font-weight:700;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(a.title)}</div>
          <div class="muted small" style="margin:4px 0 8px;">${esc(a.source_platform)} · ${a.width}×${a.height} · ${a.duration_sec}s ${a.watermark_removed ? "· ✅已去水印" : ""}</div>
          <button class="btn btn-secondary btn-sm" onclick="previewAsset(${a.id})">监视器播放</button>
        </div>
      </div>
    `).join("")
    : `<p class="muted">素材库为空。可在上方快速选取 B站热门视频提取无水印 MP4。</p>`;

  if (state.assets.length && !document.getElementById("asset-preview-player").src) {
    previewAsset(state.assets[0].id);
  }
  // Ensure Bilibili quick chips exist even when user lands here directly
  if (!document.getElementById("bili-quick-chips").children.length) {
    const tr = await api("/api/trends?platform=bilibili&limit=5");
    const chips = (tr.trends || []).filter((t) => t.extra && t.extra.bvid);
    document.getElementById("bili-quick-chips").innerHTML = chips.map((b) =>
      `<button class="pill" onclick="fillAndExtract('${esc(b.extra.bvid)}')">${esc(b.title.slice(0, 14))}…</button>`
    ).join("");
  }
  refreshDashboardStats();
}

window.previewAsset = function (id) {
  const a = state.assets.find((x) => x.id === id);
  if (!a || !a.media_url) return;
  document.getElementById("asset-monitor-title").textContent = a.title;
  document.getElementById("asset-monitor-meta").textContent = `${a.width}×${a.height} · ${a.duration_sec}s`;
  const v = document.getElementById("asset-preview-player");
  v.src = a.media_url;
  document.getElementById("select-dewm-asset").value = String(a.id);
};

/* ── 04 WeChat Official Account Studio ──────────────────────────────────────── */
async function loadArticles() {
  const data = await api("/api/articles");
  state.articles = data.articles || [];
  const sel = document.getElementById("select-saved-article");
  sel.innerHTML = state.articles.length
    ? state.articles.map((a) => `<option value="${a.id}">#${a.id} ${esc(a.title.slice(0, 22))}</option>`).join("")
    : `<option value="">暂无已保存文章</option>`;
  if (state.articles.length && !state.currentArticle) {
    selectArticle(state.articles[0]);
  }
}

function selectArticle(a) {
  if (!a) return;
  state.currentArticle = a;
  document.getElementById("input-article-title").value = a.title || "";
  document.getElementById("input-article-digest").value = a.digest || "";
  document.getElementById("textarea-article-md").value = a.markdown_content || "";
  document.getElementById("select-wechat-theme").value = a.theme || "vermilion_editorial";
  document.getElementById("wechat-preview-box").innerHTML = a.wechat_html || "";
  document.getElementById("article-orig-score").textContent = a.originality_score || "--";
  const comp = a.compliance || {};
  document.getElementById("article-orig-risk").textContent = comp.risk || "已评估";
  document.getElementById("article-orig-tips").innerHTML = (comp.tips || []).map((t) => `• ${esc(t)}`).join("<br/>");
}

async function generateArticleAction() {
  const topic = document.getElementById("input-article-topic").value.trim() || state.activeTopic || "AI Agent 如何重塑一人自媒体工作室";
  const angle = document.getElementById("select-article-angle").value;
  const theme = document.getElementById("select-wechat-theme").value;
  const btn = document.getElementById("btn-generate-article");
  btn.disabled = true;
  btn.textContent = "生成中…";
  try {
    const res = await api("/api/articles/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic_title: topic, topic_summary: state.activeSummary, angle_key: angle, theme }),
    });
    selectArticle(res.article);
    await loadArticles();
    refreshDashboardStats();
    toast("深度公众号文章与 2.35:1 首图已生成！");
  } catch (e) {
    toast(`生成失败：${e.message}`, true);
  } finally {
    btn.disabled = false;
    btn.textContent = "AI 生成深度长文";
  }
}

async function rerenderWechat(autoClean = false) {
  const md = document.getElementById("textarea-article-md").value;
  const title = document.getElementById("input-article-title").value;
  const digest = document.getElementById("input-article-digest").value;
  const theme = document.getElementById("select-wechat-theme").value;
  const res = await api("/api/articles/render-wechat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      article_id: state.currentArticle ? state.currentArticle.id : 0,
      title, digest, markdown_content: md, theme, auto_clean_cliches: autoClean,
    }),
  });
  if (autoClean) {
    document.getElementById("textarea-article-md").value = res.markdown_content;
    toast(res.cleaned_notes.length ? `已净化 ${res.cleaned_notes.length} 处套话/极限词` : "文本已很干净，无套话需要替换");
  }
  document.getElementById("wechat-preview-box").innerHTML = res.wechat_html;
  document.getElementById("article-orig-score").textContent = res.originality.score;
  document.getElementById("article-orig-risk").textContent = res.originality.risk;
  document.getElementById("article-orig-tips").innerHTML = (res.originality.tips || []).map((t) => `• ${esc(t)}`).join("<br/>");
}

/* ── 05 AI Video Studio ─────────────────────────────────────────────────────── */
async function loadVideos() {
  const data = await api("/api/videos");
  state.videos = data.videos || [];
  const sel = document.getElementById("select-saved-video");
  sel.innerHTML = state.videos.length
    ? state.videos.map((v) => `<option value="${v.id}">#${v.id} [${esc(v.aspect_ratio)}] ${esc(v.title.slice(0, 18))}</option>`).join("")
    : `<option value="">暂无视频工程</option>`;
  if (state.videos.length && !state.currentVideo) {
    selectVideo(state.videos[0]);
  }
}

function selectVideo(v) {
  if (!v) return;
  state.currentVideo = v;
  document.getElementById("input-video-title").value = v.title || "";
  document.getElementById("input-video-short-title").value = v.short_title || "";
  document.getElementById("select-video-platform").value = v.target_platform || "douyin";
  document.getElementById("select-video-voice").value = v.voice_id || "zh-CN-YunxiNeural";
  document.getElementById("select-video-rate").value = v.speech_rate || "+6%";
  document.getElementById("select-video-bgm").value = v.bgm_style || "tech_pulse";
  document.getElementById("select-video-theme").value = v.theme || "vermilion";
  renderScenesEditor(v.scenes || []);

  const vp = document.getElementById("studio-video-player");
  const ap = document.getElementById("studio-audio-player");
  const dlV = document.getElementById("link-download-video");
  const dlS = document.getElementById("link-download-srt");
  const cov = document.getElementById("video-cover-preview");

  if (v.video_url) {
    vp.src = `${v.video_url}?t=${Date.now()}`;
    document.getElementById("video-render-meta").textContent = `${v.width}×${v.height} · ${v.duration_sec}s`;
    dlV.href = v.video_url;
    dlV.classList.remove("hidden");
  } else {
    vp.removeAttribute("src");
    document.getElementById("video-render-meta").textContent = "草稿未合成";
    dlV.classList.add("hidden");
  }
  if (v.audio_url) {
    ap.src = `${v.audio_url}?t=${Date.now()}`;
  }
  if (v.srt_url) {
    dlS.href = v.srt_url;
    dlS.classList.remove("hidden");
  } else {
    dlS.classList.add("hidden");
  }
  if (v.cover_url) {
    cov.src = `${v.cover_url}?t=${Date.now()}`;
    cov.classList.remove("hidden");
  } else {
    cov.classList.add("hidden");
  }
}

function renderScenesEditor(scenes) {
  const box = document.getElementById("scenes-editor-list");
  const assetOpts = [
    `<option value="0">AI 视觉分镜卡</option>`,
    ...state.assets.map((a) => `<option value="${a.id}">真实素材 #${a.id} ${esc(a.title.slice(0, 14))}</option>`),
  ];
  box.innerHTML = scenes.map((s, idx) => `
    <div class="scene-card" data-idx="${idx}">
      <div class="scene-head">
        <strong>镜 ${s.scene_no} · ${esc(s.chapter)}</strong>
        <select class="scene-asset-select" data-idx="${idx}">
          ${assetOpts.map((o) => o.replace(`value="${s.asset_id || 0}"`, `value="${s.asset_id || 0}" selected`)).join("")}
        </select>
      </div>
      <input type="text" class="scene-title-input" data-idx="${idx}" value="${esc(s.visual_title)}" placeholder="画面大字标题" />
      <textarea class="scene-narration-input" data-idx="${idx}" placeholder="口播配音词">${esc(s.narration)}</textarea>
      <input type="text" class="scene-sub-input" data-idx="${idx}" value="${esc(s.subtitle_highlight)}" placeholder="屏幕底部精炼高亮字幕" />
    </div>
  `).join("");
}

function collectScenesFromUI() {
  const base = (state.currentVideo && state.currentVideo.scenes) || [];
  return base.map((s, idx) => ({
    ...s,
    asset_id: Number(document.querySelector(`.scene-asset-select[data-idx="${idx}"]`)?.value || 0),
    visual_title: document.querySelector(`.scene-title-input[data-idx="${idx}"]`)?.value || s.visual_title,
    narration: document.querySelector(`.scene-narration-input[data-idx="${idx}"]`)?.value || s.narration,
    subtitle_highlight: document.querySelector(`.scene-sub-input[data-idx="${idx}"]`)?.value || s.subtitle_highlight,
  }));
}

async function generateScriptAction() {
  const topic = document.getElementById("input-video-topic").value.trim() || state.activeTopic || "普通人如何利用AI情报流做起个人IP";
  const pf = document.getElementById("select-video-platform").value;
  const voice = document.getElementById("select-video-voice").value;
  const rate = document.getElementById("select-video-rate").value;
  const bgm = document.getElementById("select-video-bgm").value;
  const theme = document.getElementById("select-video-theme").value;
  const cleanAsset = state.assets.find((a) => a.watermark_removed) || state.assets[0];
  try {
    const res = await api("/api/videos/script", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        topic_title: topic,
        topic_summary: state.activeSummary,
        angle_key: state.activeAngle,
        target_platform: pf,
        voice_id: voice,
        speech_rate: rate,
        bgm_style: bgm,
        theme,
        preferred_asset_id: cleanAsset ? cleanAsset.id : 0,
      }),
    });
    selectVideo(res.video);
    await loadVideos();
    refreshDashboardStats();
    toast("分镜剧本已生成，可编辑台词或直接点击合成 MP4");
  } catch (e) {
    toast(`剧本生成失败：${e.message}`, true);
  }
}

async function renderCurrentVideo() {
  if (!state.currentVideo) {
    await generateScriptAction();
  }
  if (!state.currentVideo) return;
  const btn = document.getElementById("btn-render-video");
  btn.disabled = true;
  btn.textContent = "配音与 FFmpeg 合成中…";
  try {
    const scenes = collectScenesFromUI();
    await api(`/api/videos/${state.currentVideo.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: document.getElementById("input-video-title").value,
        short_title: document.getElementById("input-video-short-title").value,
        voice_id: document.getElementById("select-video-voice").value,
        speech_rate: document.getElementById("select-video-rate").value,
        bgm_style: document.getElementById("select-video-bgm").value,
        theme: document.getElementById("select-video-theme").value,
        scenes,
      }),
    });
    const res = await api(`/api/videos/render/${state.currentVideo.id}`, { method: "POST" });
    selectVideo(res.video);
    refreshDashboardStats();
    toast(`合成成功！${res.video.width}×${res.video.height} · ${res.video.duration_sec}s`);
  } catch (e) {
    toast(`合成失败：${e.message}`, true);
  } finally {
    btn.disabled = false;
    btn.textContent = "一键配音并合成成片 MP4";
  }
}

/* ── 06 Four-Platform Compliance & Publisher ────────────────────────────────── */
async function loadPublishDraft() {
  const res = await api("/api/publish/adapt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      article_id: state.currentArticle ? state.currentArticle.id : 0,
      video_id: state.currentVideo ? state.currentVideo.id : 0,
    }),
  });
  state.publishPayloads = res.payloads || {};
  state.publishArticleId = res.article_id || 0;
  state.publishVideoId = res.video_id || 0;
  renderPublishCards(res.reports || {});
}

function renderPublishCards(reports) {
  const grid = document.getElementById("publish-platforms-grid");
  const order = ["wechat_mp", "douyin", "wechat_channels", "bilibili"];
  grid.innerHTML = order.map((pf) => {
    const r = reports[pf];
    const p = state.publishPayloads[pf] || {};
    if (!r) return "";
    const titleField = pf === "wechat_channels"
      ? `<label><span>视频号短标题 (6-16字)</span><input type="text" data-pf="${pf}" data-field="short_title" value="${esc(p.short_title || "")}" /></label>`
      : `<label><span>平台标题</span><input type="text" data-pf="${pf}" data-field="title" value="${esc(p.title || "")}" /></label>`;
    return `
      <div class="pf-card">
        <div class="panel-head">
          <h2>${esc(r.platform_name)}</h2>
          <span class="pf-status ${r.passed ? "ok" : "fail"}">${r.passed ? `全部合规 (${r.passed_count}/${r.total_checks})` : `待修复 (${r.passed_count}/${r.total_checks})`}</span>
        </div>
        ${titleField}
        <ul class="check-list">
          ${(r.checks || []).map((c) => `
            <li class="check-item ${c.passed ? "ok" : "fail"}">
              <span>${c.passed ? "✓" : "✕"} ${esc(c.name)}</span>
              <span class="small">${esc(c.detail)}</span>
            </li>
          `).join("")}
        </ul>
      </div>
    `;
  }).join("");

  grid.querySelectorAll("input[data-pf]").forEach((inp) => {
    inp.addEventListener("input", () => {
      const pf = inp.dataset.pf;
      const fd = inp.dataset.field;
      if (state.publishPayloads[pf]) state.publishPayloads[pf][fd] = inp.value;
    });
  });
}

async function loadPublishJobs() {
  const data = await api("/api/publish/jobs");
  const jobs = data.jobs || [];
  document.getElementById("publish-jobs-list").innerHTML = jobs.length
    ? `<table class="data-table"><thead><tr><th>时间</th><th>平台</th><th>模式</th><th>合规</th><th>状态</th><th>物料包</th></tr></thead><tbody>
      ${jobs.map((j) => `
        <tr>
          <td class="mono">${esc(j.created_at)}</td>
          <td>${esc(j.platform)}</td>
          <td>${esc(j.mode)}</td>
          <td>${j.compliance_passed ? "✅" : "⚠️"}</td>
          <td>${esc(j.status)}</td>
          <td>${j.bundle_url ? `<a href="${esc(j.bundle_url)}" download>下载 ZIP</a>` : "-"}</td>
        </tr>
      `).join("")}
      </tbody></table>`
    : `<p class="muted" style="padding:14px;">暂无分发记录。</p>`;
}

/* ── 07 Settings & OSS Matrix ───────────────────────────────────────────────── */
async function loadSettings() {
  const data = await api("/api/settings");
  const s = data.settings || {};
  document.getElementById("set-author-name").value = s.author_name || "";
  document.getElementById("set-persona").value = s.persona || "";
  document.getElementById("set-llm-url").value = s.llm_base_url || "";
  document.getElementById("set-llm-model").value = s.llm_model || "gpt-4o-mini";
  document.getElementById("set-llm-key").value = s.llm_api_key || "";
  document.getElementById("set-wechat-appid").value = s.wechat_app_id || "";
  document.getElementById("set-wechat-secret").value = s.wechat_app_secret || "";

  const ck = data.cookies || {};
  document.getElementById("cookie-status-list").innerHTML = [
    ["douyin", "抖音创作者中心"],
    ["wechat_channels", "微信视频号助手"],
    ["bilibili", "B站创作中心"],
  ].map(([k, label]) => `
    <div class="cookie-row">
      <div><strong>${label}</strong><div class="muted small">${ck[k] ? "✅ 已挂载 Cookie" : "未上传（默认走打包 + 本机脚本）"}</div></div>
      <label class="btn btn-secondary btn-sm file-btn">上传 JSON<input type="file" accept=".json" hidden onchange="uploadCookie('${k}', this)" /></label>
    </div>
  `).join("");
}

window.uploadCookie = async function (platform, input) {
  if (!input.files || !input.files[0]) return;
  const fd = new FormData();
  fd.append("file", input.files[0]);
  try {
    await api(`/api/settings/cookies/${platform}`, { method: "POST", body: fd });
    toast(`已保存 ${platform} 登录态 Cookie`);
    loadSettings();
  } catch (e) {
    toast(e.message, true);
  }
};

async function loadOssMatrix() {
  const data = await api("/api/oss-research");
  document.getElementById("oss-matrix-table").innerHTML = `
    <table class="data-table">
      <thead><tr><th>赛道</th><th>开源项目</th><th>体量</th><th>核心机制</th><th>本平台融合方式</th></tr></thead>
      <tbody>
        ${(data.items || []).map((it) => `
          <tr>
            <td><strong>${esc(it.category)}</strong></td>
            <td class="mono">${esc(it.repo)}</td>
            <td>${esc(it.stars)}</td>
            <td>${esc(it.highlight)}</td>
            <td>${esc(it.adoption)}</td>
          </tr>
        `).join("")}
      </tbody>
    </table>
  `;
}

/* ── Event Wiring ───────────────────────────────────────────────────────────── */
document.addEventListener("DOMContentLoaded", () => {
  document.querySelectorAll(".nav-item").forEach((btn) =>
    btn.addEventListener("click", () => switchView(btn.dataset.view))
  );

  // AIHOT
  document.getElementById("btn-refresh-aihot").addEventListener("click", async () => {
    toast("正在抓取 OpenAI / DeepMind / HF / arXiv 等信源…");
    const res = await api("/api/aihot/refresh", { method: "POST" });
    toast(`完成：抓取 ${res.raw_entries} 条，新增 ${res.new_items} 条，聚簇 ${res.clusters} 个事件`);
    loadAihot();
  });
  document.getElementById("btn-compile-digest").addEventListener("click", async () => {
    const res = await api("/api/aihot/digest/compile", { method: "POST" });
    renderDigestCard(res.digest);
    toast("今日《AI 前沿精选日报》已编纂成刊！");
    refreshDashboardStats();
  });
  document.getElementById("btn-toggle-sources").addEventListener("click", () => {
    document.getElementById("aihot-sources-panel").classList.toggle("hidden");
  });
  document.getElementById("chk-aihot-selected").addEventListener("change", loadAihot);
  document.querySelectorAll("#aihot-cat-tabs .pill").forEach((p) =>
    p.addEventListener("click", () => {
      document.querySelectorAll("#aihot-cat-tabs .pill").forEach((x) => x.classList.remove("active"));
      p.classList.add("active");
      state.aihotCat = p.dataset.cat;
      loadAihot();
    })
  );
  document.getElementById("form-add-source").addEventListener("submit", async (e) => {
    e.preventDefault();
    await api("/api/aihot/sources", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: document.getElementById("input-src-name").value,
        feed_url: document.getElementById("input-src-url").value,
        kind: document.getElementById("select-src-kind").value,
        tier: document.getElementById("select-src-tier").value,
      }),
    });
    e.target.reset();
    toast("已添加自定义 AIHOT 信源");
    loadAihot();
  });
  document.getElementById("btn-digest-to-article").addEventListener("click", async () => {
    const res = await api("/api/aihot/digest/to-article", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ digest_id: state.lastDigestId }),
    });
    selectArticle(res.article);
    switchView("wechat");
    toast("AI 日报已一键转化为微信公众号早报！");
  });
  document.getElementById("btn-digest-to-video").addEventListener("click", async () => {
    const res = await api("/api/aihot/digest/to-video", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ digest_id: state.lastDigestId, target_platform: "douyin" }),
    });
    selectVideo(res.video);
    switchView("video");
    toast("AI 日报已一键转化为 60 秒短视频分镜剧本！");
  });

  // Radar
  document.getElementById("btn-refresh-trends").addEventListener("click", async () => {
    toast("正在刷新七大平台实时热榜…");
    const res = await api("/api/trends/refresh", { method: "POST" });
    toast(`已采集 ${res.total_collected} 条实时热点`);
    loadTrends();
    refreshDashboardStats();
  });
  document.getElementById("btn-search-benchmarks").addEventListener("click", () => {
    const kw = document.getElementById("input-radar-search").value.trim();
    loadTrends();
    loadBenchmarks(kw);
  });
  document.getElementById("btn-analyze-topic").addEventListener("click", () => {
    if (state.activeTopic) runIdeation(state.activeTopic, state.activeSummary, state.activePlatform);
  });
  document.querySelectorAll("#radar-platform-tabs .pill").forEach((p) =>
    p.addEventListener("click", () => {
      document.querySelectorAll("#radar-platform-tabs .pill").forEach((x) => x.classList.remove("active"));
      p.classList.add("active");
      state.radarPlatform = p.dataset.platform;
      loadTrends();
    })
  );

  // Extractor
  document.getElementById("btn-extract-video").addEventListener("click", async () => {
    const raw = document.getElementById("input-extract-url").value.trim();
    if (!raw) return toast("请输入 B站 BV 号/链接或抖音分享口令", true);
    const btn = document.getElementById("btn-extract-video");
    btn.disabled = true;
    btn.textContent = "解析下载中…";
    try {
      const res = await api("/api/extractor/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ raw_input: raw, max_seconds: 12 }),
      });
      toast(`提取成功：${res.asset.title}`);
      await loadAssets();
      previewAsset(res.asset.id);
    } catch (e) {
      toast(`提取失败：${e.message}`, true);
    } finally {
      btn.disabled = false;
      btn.textContent = "解析提取无水印视频";
    }
  });
  document.getElementById("input-upload-video").addEventListener("change", async (e) => {
    if (!e.target.files || !e.target.files[0]) return;
    const fd = new FormData();
    fd.append("file", e.target.files[0]);
    try {
      const res = await api("/api/extractor/upload", { method: "POST", body: fd });
      toast(`上传成功：${res.asset.title}`);
      await loadAssets();
      previewAsset(res.asset.id);
    } catch (err) {
      toast(err.message, true);
    }
  });
  document.getElementById("btn-dewatermark").addEventListener("click", async () => {
    const assetId = Number(document.getElementById("select-dewm-asset").value || 0);
    if (!assetId) return toast("请先选择待处理素材", true);
    const btn = document.getElementById("btn-dewatermark");
    btn.disabled = true;
    document.getElementById("dewm-status").textContent = "正在执行 FFmpeg delogo + 去重滤镜…";
    try {
      const res = await api("/api/extractor/dewatermark", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          asset_id: assetId,
          region: document.getElementById("select-dewm-region").value,
          crop_bars: document.getElementById("chk-dewm-crop").checked,
          flip_horizontal: document.getElementById("chk-dewm-flip").checked,
          color_boost: document.getElementById("chk-dewm-color").checked,
          speed_factor: Number(document.getElementById("select-dewm-speed").value),
        }),
      });
      document.getElementById("dewm-status").textContent = `已完成去水印入库：#${res.asset.id} (${res.asset.width}×${res.asset.height})`;
      await loadAssets();
      previewAsset(res.asset.id);
      toast("FFmpeg 去水印与原创去重完成！");
    } catch (err) {
      document.getElementById("dewm-status").textContent = err.message;
      toast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  });

  // WeChat Studio
  document.getElementById("btn-generate-article").addEventListener("click", generateArticleAction);
  document.getElementById("btn-clean-cliches").addEventListener("click", () => rerenderWechat(true));
  document.getElementById("select-wechat-theme").addEventListener("change", () => rerenderWechat(false));
  document.getElementById("textarea-article-md").addEventListener("blur", () => rerenderWechat(false));
  document.getElementById("select-saved-article").addEventListener("change", (e) => {
    const found = state.articles.find((a) => String(a.id) === e.target.value);
    if (found) selectArticle(found);
  });
  document.getElementById("btn-gen-wechat-cover").addEventListener("click", async () => {
    const title = document.getElementById("input-article-title").value || state.activeTopic || "AI 深度拆解";
    const digest = document.getElementById("input-article-digest").value || "一手信源 · 原创观点";
    await api("/api/videos/cover", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, subtitle: digest, badge: "公众号首图", ratio: "2.35:1", theme: "vermilion", article_id: state.currentArticle?.id || 0 }),
    });
    await rerenderWechat(false);
    toast("已重新生成 900×383 公众号首图！");
  });
  document.getElementById("btn-copy-wechat").addEventListener("click", async () => {
    const html = document.getElementById("wechat-preview-box").innerHTML;
    const text = document.getElementById("textarea-article-md").value;
    try {
      if (navigator.clipboard && window.ClipboardItem) {
        await navigator.clipboard.write([
          new ClipboardItem({
            "text/html": new Blob([html], { type: "text/html" }),
            "text/plain": new Blob([text], { type: "text/plain" }),
          }),
        ]);
      } else {
        await navigator.clipboard.writeText(html);
      }
      toast("已复制富文本排版！可直接 Ctrl+V 粘贴到微信公众号后台");
    } catch {
      toast("请手动选中右侧手机预览区复制（浏览器限制剪贴板权限）");
    }
  });

  // Video Studio
  document.getElementById("btn-gen-script").addEventListener("click", generateScriptAction);
  document.getElementById("btn-render-video").addEventListener("click", renderCurrentVideo);
  document.getElementById("select-saved-video").addEventListener("change", (e) => {
    const found = state.videos.find((v) => String(v.id) === e.target.value);
    if (found) selectVideo(found);
  });
  document.getElementById("btn-video-to-publish").addEventListener("click", () => switchView("publish"));

  // Publish
  document.getElementById("btn-load-publish-draft").addEventListener("click", loadPublishDraft);
  document.getElementById("btn-autofix-all").addEventListener("click", async () => {
    const btn = document.getElementById("btn-autofix-all");
    btn.disabled = true;
    btn.textContent = "自动修复 & 派生四端画幅中…";
    try {
      const res = await api("/api/publish/autofix", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payloads: state.publishPayloads }),
      });
      state.publishPayloads = res.payloads;
      renderPublishCards(res.reports);
      toast(res.all_passed ? "四平台已全部自动修复为合规状态！" : "已完成自动修复，请核对未通过项");
    } catch (e) {
      toast(e.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = "一键自动修复 & 派生四端画幅";
    }
  });
  document.getElementById("btn-publish-all").addEventListener("click", async () => {
    const btn = document.getElementById("btn-publish-all");
    btn.disabled = true;
    btn.textContent = "正在适配四端并打包…";
    try {
      const res = await api("/api/publish/execute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          payloads: state.publishPayloads,
          article_id: state.publishArticleId,
          video_id: state.publishVideoId,
          auto_fix_before_publish: true,
        }),
      });
      renderPublishCards(res.reports);
      const banner = document.getElementById("publish-bundle-banner");
      banner.classList.remove("hidden");
      document.getElementById("publish-bundle-info").textContent = ` · 体积 ${(res.bundle_size_bytes / 1024 / 1024).toFixed(2)} MB · 含四端成片/封面/字幕/微信HTML/本机上传脚本`;
      document.getElementById("link-download-bundle").href = res.bundle_url;
      await loadPublishJobs();
      refreshDashboardStats();
      toast("四端发布任务已完成并生成完整物料包！");
    } catch (e) {
      toast(e.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = "一键四端发布并打包 ZIP";
    }
  });

  // Settings
  document.getElementById("form-settings").addEventListener("submit", async (e) => {
    e.preventDefault();
    await api("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        author_name: document.getElementById("set-author-name").value,
        persona: document.getElementById("set-persona").value,
        llm_base_url: document.getElementById("set-llm-url").value,
        llm_model: document.getElementById("set-llm-model").value,
        llm_api_key: document.getElementById("set-llm-key").value,
        wechat_app_id: document.getElementById("set-wechat-appid").value,
        wechat_app_secret: document.getElementById("set-wechat-secret").value,
      }),
    });
    toast("配置已保存并立即生效");
  });

  // Initial load
  loadAihot();
});
