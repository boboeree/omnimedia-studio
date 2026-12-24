/**
 * View 05: 热点文章与多图切片工坊
 * HKR S/A/B Score Card | agent-cast 4-role pipeline critique log |
 * 8 WeChat inline CSS themes + 外链转文末参考角标 toggle |
 * 375px phone preview | ClipboardItem("text/html") copy |
 * One-click slice 3:4 Xiaohongshu/Green Book cards gallery & multi-platform rewrite tabs.
 */

import { api } from '../api.js';
import { getState, setState, asList } from '../store.js';
import { esc, safeUrl, toast, fmtDate, copyRichHtml, copyPlainText, renderEmpty, renderLoading, normalizeArray, normalizeObj } from '../ui.js';

const DEFAULT_THEMES = [
  { key: 'vermilion_editorial', label: '朱红社论', color: '#e34d1c' },
  { key: 'emerald_biz', label: '翠绿商业', color: '#1d8559' },
  { key: 'warm_essay', label: '暖纸随笔', color: '#9a6b3e' },
  { key: 'swiss_minimal', label: '瑞士极简', color: '#1b2028' },
  { key: 'midnight_tech', label: '深蓝科技', color: '#1e3a5f' },
  { key: 'ocean_brief', label: '海蓝简报', color: '#1e568d' },
  { key: 'bamboo_note', label: '竹青笔记', color: '#3b7a57' },
  { key: 'amber_journal', label: '琥珀周刊', color: '#b45309' },
];

let root = null;
let appCtx = null;
let themes = DEFAULT_THEMES;
let articles = [];
let activeArticle = null;
let activeRewriteTab = 'zhihu';

function sanitizePreviewHtml(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
}

export async function mount(container, ctx, payload = null) {
  root = container;
  appCtx = ctx;
  root.innerHTML = `
    <div class="view-header">
      <div class="view-header-copy">
        <div class="view-kicker">05 · Editorial & 3:4 Card Slicer</div>
        <h1>热点文章与多图切片工坊</h1>
        <p class="view-lead">基于 <code>khazix-writer</code> + <code>hv-analysis</code> 的 4 角色 <code>agent-cast</code> 创作流、HKR 三维评分、8 套 100% 内联 CSS 微信主题、外链转文末参考角标，以及一键切出小红书/小绿书 <code>3:4</code> 高清组图。</p>
      </div>
      <div class="btn-group">
        <button id="ed-btn-save" class="btn btn-secondary" type="button" disabled>保存草稿</button>
        <button id="ed-btn-copy-rich" class="btn btn-primary" type="button" disabled>一键复制微信富文本</button>
      </div>
    </div>

    <!-- Generator Bar -->
    <div class="panel mb-md">
      <form id="ed-gen-form" class="inline-form">
        <input id="ed-gen-topic" class="input" type="text" placeholder="输入创作选题，例如：OpenAI 最新推理模型给开发者带来哪些真变量" value="${esc(getState().activeTopic || '')}" required />
        <label class="toggle-pill" title="启用后，正文中的外部链接自动提取为文末 [1] 参考资料角标">
          <input id="ed-footnotes-toggle" type="checkbox" checked />
          <span>外链转文末参考角标</span>
        </label>
        <button id="ed-btn-generate" class="btn btn-primary" type="submit">启动 4 角色成稿</button>
      </form>
    </div>

    <div class="split-phone">
      <!-- Left: Editor, History, HKR, Agent-Cast Log, Themes, 3:4 Cards, Rewrites -->
      <div class="stack-md">
        <!-- Saved Articles Selector -->
        <div class="panel panel-tight row-between">
          <div class="row" style="flex:1;min-width:0;">
            <span class="badge">草稿库</span>
            <select id="ed-article-select" class="select select-sm" style="max-width:380px;"></select>
          </div>
          <div class="btn-group">
            <button id="ed-btn-cover" class="btn btn-xs btn-secondary" type="button" disabled>生成 900×383 首图</button>
            <button id="ed-btn-hkr" class="btn btn-xs btn-secondary" type="button" disabled>重评 HKR</button>
            <button id="ed-btn-send-publish" class="btn btn-xs btn-ok" type="button" disabled>送去五端发布</button>
          </div>
        </div>

        <!-- HKR Score Card -->
        <div id="ed-hkr-panel" class="panel hidden"></div>

        <!-- 8 WeChat Inline CSS Themes -->
        <div class="panel stack-sm">
          <div class="row-between">
            <h2 class="panel-title">8 套微信公众号内联 CSS 主题</h2>
            <button id="ed-btn-rerender" class="btn btn-xs btn-secondary" type="button" disabled>重新排版预览</button>
          </div>
          <div id="ed-theme-swatches" class="theme-swatches"></div>
        </div>

        <!-- Markdown Editor -->
        <div class="panel stack-sm">
          <div class="grid-2">
            <div class="field">
              <label class="field-label">主标题</label>
              <input id="ed-title-input" class="input" placeholder="文章主标题" />
            </div>
            <div class="field">
              <label class="field-label">副标题 / 导语</label>
              <input id="ed-subtitle-input" class="input" placeholder="可选：导语或分享摘要" />
            </div>
          </div>
          <div class="field">
            <label class="field-label"><span>Markdown 正文</span><span id="ed-char-count" class="muted small mono">0 字</span></label>
            <textarea id="ed-md-area" class="textarea textarea-mono" style="min-height:260px;" placeholder="在上方启动 4 角色成稿，或在此直接撰写 Markdown..."></textarea>
          </div>
          <div id="ed-cover-preview" class="hidden"></div>
        </div>

        <!-- agent-cast 4-role pipeline critique log -->
        <div id="ed-agent-log-panel" class="panel stack-sm hidden">
          <h2 class="panel-title">agent-cast 四角色创作与审校日志</h2>
          <div id="ed-agent-log-list" class="stack-sm"></div>
        </div>

        <!-- 3:4 Social Card Slicer -->
        <div class="panel stack-sm">
          <div class="panel-head panel-head-plain">
            <div>
              <h2 class="panel-title">一鱼多吃 · 小红书 / 小绿书 3:4 图文切片（1080×1440）</h2>
              <p class="panel-sub">自动按像素宽度换行排版，导出高清 PNG 组图供图文笔记直发。</p>
            </div>
            <button id="ed-btn-slice-cards" class="btn btn-sm btn-primary" type="button" disabled>一键切 3:4 组图</button>
          </div>
          <div id="ed-cards-gallery">${renderEmpty('尚未生成 3:4 图文切片', '选中文章后点击「一键切 3:4 组图」。')}</div>
        </div>

        <!-- Multi-Platform Rewrites -->
        <div class="panel stack-sm">
          <div class="panel-head panel-head-plain">
            <h2 class="panel-title">多平台原生改写（知乎 / 小红书 / 头条 / 微博）</h2>
            <button id="ed-btn-rewrite" class="btn btn-sm btn-secondary" type="button" disabled>一键生成四端改写</button>
          </div>
          <div class="subtabs" id="ed-rewrite-tabs" style="margin-bottom:10px;">
            <button class="subtab active" data-rw="zhihu" type="button">知乎长回答</button>
            <button class="subtab" data-rw="xiaohongshu" type="button">小红书笔记</button>
            <button class="subtab" data-rw="toutiao" type="button">今日头条</button>
            <button class="subtab" data-rw="weibo" type="button">微博长文</button>
          </div>
          <div id="ed-rewrite-content" class="scraped-preview" style="max-height:220px;">点击「一键生成四端改写」生成平台原生口吻版本。</div>
        </div>
      </div>

      <!-- Right: 375px Live Phone Preview -->
      <aside class="stack-sm">
        <div class="row-between">
          <strong style="font-size:12.5px;">公众号 375px 真机预览</strong>
          <span id="ed-active-theme-badge" class="badge badge-accent">朱红社论</span>
        </div>
        <div class="phone-shell">
          <div class="phone-notch">375 × 812</div>
          <div id="ed-phone-screen" class="phone-screen">
            <div style="color:#697280;font-size:13px;text-align:center;padding:80px 16px;">选择或生成一篇文章后，这里将实时呈现 100% 内联 CSS 微信公众号排版预览。</div>
          </div>
        </div>
        <button id="ed-btn-copy-md" class="btn btn-sm btn-secondary" type="button" style="width:100%;" disabled>复制纯 Markdown</button>
      </aside>
    </div>
  `;

  await loadThemes();
  bindEvents();
  await loadArticles();
  if (payload) await applyPayload(payload);
}

export async function onActivate(ctx, payload = null) {
  await loadArticles();
  if (payload) await applyPayload(payload);
}

async function applyPayload(payload) {
  if (payload.topic) root.querySelector('#ed-gen-topic').value = payload.topic;
  if (payload.article_id) {
    await selectArticleById(payload.article_id);
  }
}

async function loadThemes() {
  try {
    const res = await api.editorial.themes();
    const arr = asList(res, ['themes', 'items', 'data']);
    if (arr.length) {
      themes = arr.map((t) => ({
        key: t.key || t.id || t.name,
        label: t.label || t.title || t.display_name || t.key,
        color: t.accent || t.primary || t.color || '#e34d1c',
      }));
    }
  } catch {
    // keep default 8 themes
  }
  renderThemeSwatches();
}

function renderThemeSwatches(selectedKey = 'vermilion_editorial') {
  const box = root.querySelector('#ed-theme-swatches');
  box.innerHTML = themes.map((t) => `
    <button type="button" class="theme-swatch-btn ${t.key === selectedKey ? 'active' : ''}" data-theme-key="${esc(t.key)}">
      <span class="swatch-dot" style="background:${esc(t.color)};"></span>
      <span class="truncate">${esc(t.label)}</span>
    </button>
  `).join('');
  const activeMeta = themes.find((t) => t.key === selectedKey) || themes[0];
  root.querySelector('#ed-active-theme-badge').textContent = activeMeta?.label || selectedKey;

  box.querySelectorAll('.theme-swatch-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const key = btn.dataset.themeKey;
      renderThemeSwatches(key);
      if (activeArticle) {
        activeArticle.theme = key;
        await rerenderArticle(key);
      }
    });
  });
}

function bindEvents() {
  root.querySelector('#ed-gen-form').addEventListener('submit', handleGenerate);
  root.querySelector('#ed-article-select').addEventListener('change', (e) => {
    const id = Number(e.target.value);
    if (id) selectArticleById(id);
  });
  root.querySelector('#ed-btn-save').addEventListener('click', handleSave);
  root.querySelector('#ed-btn-rerender').addEventListener('click', () => rerenderArticle());
  root.querySelector('#ed-footnotes-toggle').addEventListener('change', () => {
    if (activeArticle) rerenderArticle();
  });
  root.querySelector('#ed-btn-copy-rich').addEventListener('click', handleCopyRich);
  root.querySelector('#ed-btn-copy-md').addEventListener('click', async () => {
    const ok = await copyPlainText(root.querySelector('#ed-md-area').value);
    toast(ok ? '已复制 Markdown 正文' : '复制失败', ok ? 'ok' : 'error');
  });
  root.querySelector('#ed-btn-cover').addEventListener('click', handleGenerateCover);
  root.querySelector('#ed-btn-hkr').addEventListener('click', handleEvalHkr);
  root.querySelector('#ed-btn-slice-cards').addEventListener('click', handleSliceCards);
  root.querySelector('#ed-btn-rewrite').addEventListener('click', handleRewrite);
  root.querySelector('#ed-btn-send-publish').addEventListener('click', () => {
    if (activeArticle) appCtx.goToView('publisher', { article_id: activeArticle.id });
  });
  root.querySelector('#ed-md-area').addEventListener('input', (e) => {
    root.querySelector('#ed-char-count').textContent = `${e.target.value.length} 字`;
  });
  root.querySelectorAll('#ed-rewrite-tabs .subtab').forEach((tab) => {
    tab.addEventListener('click', () => {
      activeRewriteTab = tab.dataset.rw;
      root.querySelectorAll('#ed-rewrite-tabs .subtab').forEach((b) => b.classList.toggle('active', b.dataset.rw === activeRewriteTab));
      renderRewriteText();
    });
  });
}

async function loadArticles() {
  try {
    const res = await api.editorial.articles(40);
    articles = asList(res, ['articles', 'items', 'data']);
    const sel = root.querySelector('#ed-article-select');
    if (!articles.length) {
      sel.innerHTML = `<option value="">-- 暂无文章草稿 --</option>`;
      return;
    }
    sel.innerHTML = articles.map((a) => `<option value="${a.id}">#${a.id} ${esc(a.title || '未命名文章')}</option>`).join('');
    const targetId = activeArticle?.id || articles[0].id;
    sel.value = String(targetId);
    await selectArticleById(targetId);
  } catch (err) {
    toast(`加载文章列表失败: ${err.message}`, 'error');
  }
}

async function selectArticleById(id) {
  try {
    const res = await api.editorial.getArticle(id);
    const art = res.article || res;
    if (!art || !art.id) return;
    activeArticle = art;
    setState({ activeArticleId: art.id });
    const sel = root.querySelector('#ed-article-select');
    if (sel) sel.value = String(art.id);

    ['#ed-btn-save', '#ed-btn-copy-rich', '#ed-btn-copy-md', '#ed-btn-cover', '#ed-btn-hkr', '#ed-btn-rerender', '#ed-btn-slice-cards', '#ed-btn-rewrite', '#ed-btn-send-publish'].forEach((s) => {
      const b = root.querySelector(s);
      if (b) b.disabled = false;
    });

    root.querySelector('#ed-title-input').value = art.title || '';
    root.querySelector('#ed-subtitle-input').value = art.subtitle || '';
    const md = art.markdown_content || art.content_md || '';
    root.querySelector('#ed-md-area').value = md;
    root.querySelector('#ed-char-count').textContent = `${md.length} 字`;
    if (art.link_footnotes_enabled !== undefined) {
      root.querySelector('#ed-footnotes-toggle').checked = Boolean(art.link_footnotes_enabled);
    }

    renderThemeSwatches(art.theme || art.wechat_theme || 'vermilion_editorial');

    const html = art.wechat_html || art.html_content || '';
    root.querySelector('#ed-phone-screen').innerHTML = html
      ? sanitizePreviewHtml(html)
      : `<div style="color:#697280;font-size:13px;padding:40px 12px;text-align:center;">点击「重新排版预览」编译 100% 内联 CSS 微信排版。</div>`;

    // Cover preview
    const coverBox = root.querySelector('#ed-cover-preview');
    const coverUrl = art.cover_url || art.cover_2p35_url || '';
    if (coverUrl) {
      coverBox.classList.remove('hidden');
      coverBox.innerHTML = `<div class="muted small mb-sm">微信标准首图 (900×383)</div><img src="${safeUrl(coverUrl)}" alt="文章首图" style="width:100%;max-width:460px;border-radius:8px;border:1px solid var(--line-subtle);" />`;
    } else {
      coverBox.classList.add('hidden');
    }

    renderHkr(normalizeObj(art.hkr_score || art.hkr_json));
    renderAgentLog(normalizeArray(art.agent_cast_log || art.agent_log_json));
    renderCardsGallery(normalizeArray(art.social_cards || art.social_cards_json));
    renderRewriteText();
  } catch (err) {
    toast(`读取文章详情失败: ${err.message}`, 'error');
  }
}

function renderHkr(hkr) {
  const box = root.querySelector('#ed-hkr-panel');
  if (!hkr || (!hkr.tier && hkr.total === undefined && hkr.happy === undefined)) {
    box.classList.add('hidden');
    return;
  }
  const tier = String(hkr.tier || 'A').toUpperCase();
  const tips = normalizeArray(hkr.suggestions || hkr.tips);
  box.classList.remove('hidden');
  box.innerHTML = `
    <div class="hkr-grid">
      <div class="hkr-tier ${tier === 'S' ? 'tier-s' : ''}">${esc(tier)}</div>
      <div><div class="kpi-label">Happy 情绪获得</div><div class="kpi-value">${esc(hkr.happy ?? '—')}</div></div>
      <div><div class="kpi-label">Knowledge 信息密度</div><div class="kpi-value">${esc(hkr.knowledge ?? '—')}</div></div>
      <div><div class="kpi-label">Resonance 社交共鸣</div><div class="kpi-value accent">${esc(hkr.resonance ?? '—')}</div></div>
    </div>
    ${tips.length ? `<div class="muted small mt-sm">优化建议：${tips.map((t) => esc(t)).join(' · ')}</div>` : ''}
  `;
}

function renderAgentLog(logs) {
  const panel = root.querySelector('#ed-agent-log-panel');
  const list = root.querySelector('#ed-agent-log-list');
  if (!logs.length) {
    panel.classList.add('hidden');
    return;
  }
  panel.classList.remove('hidden');
  list.innerHTML = logs.map((step) => {
    const role = String(step.role || step.agent || 'writer');
    const cls = role.includes('review') ? 'role-reviewer' : role.includes('polish') ? 'role-polisher' : role.includes('research') ? 'role-researcher' : 'role-writer';
    return `
      <div class="agent-log-item ${cls}">
        <div class="row-between mb-sm" style="margin-bottom:3px;">
          <strong>${esc(step.label || step.role || step.agent)}</strong>
          ${step.status ? `<span class="badge">${esc(step.status)}</span>` : ''}
        </div>
        <div class="muted small">${esc(step.summary || step.critique || step.note || step.output || '')}</div>
      </div>
    `;
  }).join('');
}

function renderCardsGallery(cards) {
  const box = root.querySelector('#ed-cards-gallery');
  if (!cards.length) {
    box.innerHTML = renderEmpty('尚未生成 3:4 图文切片', '点击上方「一键切 3:4 组图」生成 4–8 张 1080×1440 小红书/小绿书 PNG 卡片。');
    return;
  }
  box.innerHTML = `
    <div class="cards-gallery">
      ${cards.map((c, idx) => {
        const url = typeof c === 'string' ? c : (c.url || c.image_url || c.media_url || '');
        return `
          <div class="social-card-tile">
            <img src="${safeUrl(url)}" alt="3:4 切片图 #${idx + 1}" loading="lazy" />
            <div class="row-between">
              <span class="badge badge-mono">P${idx + 1}</span>
              <a class="btn btn-xs btn-secondary" href="${safeUrl(url)}" download="card_${idx + 1}.png">下载 PNG</a>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

function renderRewriteText() {
  const box = root.querySelector('#ed-rewrite-content');
  const rw = normalizeObj(activeArticle?.rewrites || activeArticle?.platform_rewrites || activeArticle?.rewrites_json);
  const entry = rw[activeRewriteTab];
  if (!entry) {
    box.textContent = '尚未生成该平台改写版本，点击右上角「一键生成四端改写」。';
    return;
  }
  box.textContent = typeof entry === 'string' ? entry : `${entry.title ? entry.title + '\n\n' : ''}${entry.content || entry.body || JSON.stringify(entry, null, 2)}`;
}

async function handleGenerate(e) {
  e.preventDefault();
  const topic = root.querySelector('#ed-gen-topic').value.trim();
  const btn = root.querySelector('#ed-btn-generate');
  if (!topic) return;
  btn.disabled = true;
  btn.textContent = '4 角色协作创作中...';
  try {
    const activeSwatch = root.querySelector('.theme-swatch-btn.active')?.dataset.themeKey || 'vermilion_editorial';
    const res = await api.editorial.generate({
      topic,
      dossier_id: getState().activeDossierId || undefined,
      theme: activeSwatch,
      link_footnotes_enabled: root.querySelector('#ed-footnotes-toggle').checked,
    });
    const art = res.article || res;
    toast(`成稿完成: ${art.title || ''}`, 'ok');
    await appCtx.refreshOverview();
    activeArticle = art;
    await loadArticles();
  } catch (err) {
    toast(`创作失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '启动 4 角色成稿';
  }
}

async function handleSave() {
  if (!activeArticle) return;
  const activeSwatch = root.querySelector('.theme-swatch-btn.active')?.dataset.themeKey || activeArticle.theme;
  try {
    const res = await api.editorial.update(activeArticle.id, {
      title: root.querySelector('#ed-title-input').value.trim(),
      subtitle: root.querySelector('#ed-subtitle-input').value.trim(),
      markdown_content: root.querySelector('#ed-md-area').value,
      theme: activeSwatch,
      link_footnotes_enabled: root.querySelector('#ed-footnotes-toggle').checked,
    });
    activeArticle = res.article || res;
    if (activeArticle.wechat_html) {
      root.querySelector('#ed-phone-screen').innerHTML = sanitizePreviewHtml(activeArticle.wechat_html);
    }
    toast('文章已保存并同步排版', 'ok');
  } catch (err) {
    toast(`保存失败: ${err.message}`, 'error');
  }
}

async function rerenderArticle(themeOverride) {
  if (!activeArticle) return;
  const theme = themeOverride || root.querySelector('.theme-swatch-btn.active')?.dataset.themeKey || 'vermilion_editorial';
  try {
    const res = await api.editorial.render(activeArticle.id, {
      theme,
      link_footnotes_enabled: root.querySelector('#ed-footnotes-toggle').checked,
    });
    const html = res.wechat_html || res.html || res.article?.wechat_html || '';
    if (html) {
      activeArticle.wechat_html = html;
      root.querySelector('#ed-phone-screen').innerHTML = sanitizePreviewHtml(html);
    }
    toast('已切换主题并重新编译内联 HTML', 'ok', 2000);
  } catch (err) {
    toast(`重排失败: ${err.message}`, 'error');
  }
}

async function handleCopyRich() {
  if (!activeArticle) return;
  const html = activeArticle.wechat_html || root.querySelector('#ed-phone-screen').innerHTML;
  const mode = await copyRichHtml(html, root.querySelector('#ed-md-area').value);
  toast(mode === 'plain' ? '浏览器限制富文本，已复制纯文本' : '已复制微信公众号富文本 HTML（直贴后台）', 'ok');
}

async function handleGenerateCover() {
  if (!activeArticle) return;
  try {
    const res = await api.editorial.generateCover(activeArticle.id);
    const url = res.cover_url || res.url || res.article?.cover_url;
    if (url) {
      activeArticle.cover_url = url;
      const box = root.querySelector('#ed-cover-preview');
      box.classList.remove('hidden');
      box.innerHTML = `<div class="muted small mb-sm">微信标准首图 (900×383)</div><img src="${safeUrl(url)}?t=${Date.now()}" alt="文章首图" style="width:100%;max-width:460px;border-radius:8px;border:1px solid var(--line-subtle);" />`;
    }
    toast('900×383 首图已生成', 'ok');
  } catch (err) {
    toast(`生成首图失败: ${err.message}`, 'error');
  }
}

async function handleEvalHkr() {
  if (!activeArticle) return;
  try {
    const res = await api.editorial.evaluateHkr(activeArticle.id);
    renderHkr(res.hkr_score || res.hkr || res);
    toast('HKR 评分已刷新', 'ok');
  } catch (err) {
    toast(`评估失败: ${err.message}`, 'error');
  }
}

async function handleSliceCards(e) {
  if (!activeArticle) return;
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.textContent = '切图中...';
  try {
    const res = await api.editorial.sliceCards(activeArticle.id, { max_cards: 6 });
    const cards = asList(res, ['cards', 'social_cards', 'urls', 'items']);
    activeArticle.social_cards = cards;
    renderCardsGallery(cards);
    toast(`已切出 ${cards.length} 张 3:4 高清卡片`, 'ok');
  } catch (err) {
    toast(`切图失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '一键切 3:4 组图';
  }
}

async function handleRewrite(e) {
  if (!activeArticle) return;
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.textContent = '改写中...';
  try {
    const res = await api.editorial.rewrite(activeArticle.id, {
      platforms: ['zhihu', 'xiaohongshu', 'toutiao', 'weibo'],
    });
    activeArticle.rewrites = res.rewrites || res.platform_rewrites || res;
    renderRewriteText();
    toast('四端原生改写完成', 'ok');
  } catch (err) {
    toast(`改写失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '一键生成四端改写';
  }
}
