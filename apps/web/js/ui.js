/**
 * OmniMedia Studio · 声浪工坊 — Shared UI, SSE/Polling & Workflow Helpers (v3)
 */

let toastTimer = null;

export function esc(val) {
  if (val === null || val === undefined) return '';
  let raw = val;
  if (Array.isArray(val)) {
    raw = val.map((x) => (x && typeof x === 'object' ? x.label ?? x.title ?? x.name ?? JSON.stringify(x) : String(x ?? ''))).join(', ');
  } else if (typeof val === 'object') {
    raw =
      val.label ??
      val.title ??
      val.name ??
      val.text ??
      val.summary ??
      val.message ??
      val.version ??
      val.status ??
      JSON.stringify(val);
  }
  return String(raw ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function safeUrl(url) {
  const s = String(url ?? '').trim();
  if (!s) return '#';
  if (s.startsWith('/') || s.startsWith('./')) return s;
  try {
    const parsed = new URL(s, window.location.origin);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {
    return '#';
  }
  return '#';
}

export function toast(message, kind = 'info', durationMs = 3600) {
  const el = document.getElementById('toast-bar');
  if (!el) return;
  el.textContent = message;
  el.className = `toast-bar visible ${kind}`;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove('visible');
  }, durationMs);
}

export function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 16);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
}

export function fmtDuration(sec) {
  const n = Number(sec || 0);
  if (!Number.isFinite(n) || n <= 0) return '0:00';
  const m = Math.floor(n / 60);
  const s = Math.floor(n % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function fmtBytes(bytes) {
  const n = Number(bytes || 0);
  if (!n) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function fmtNum(n, digits = 0) {
  const x = Number(n);
  if (!Number.isFinite(x)) return '—';
  return x.toLocaleString('zh-CN', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function renderEmpty(title, subtitle = '') {
  return `<div class="empty-state"><strong>${esc(title)}</strong>${subtitle ? `<div>${esc(subtitle)}</div>` : ''}</div>`;
}

export function renderLoading(label = '加载中...') {
  return `<div class="loading-row">${esc(label)}</div>`;
}

export function withBusy(btn, fn, busyLabel) {
  return async (...args) => {
    if (!btn || btn.disabled) return;
    const orig = btn.textContent;
    btn.disabled = true;
    if (busyLabel) btn.textContent = busyLabel;
    try {
      return await fn(...args);
    } finally {
      btn.disabled = false;
      btn.textContent = orig;
    }
  };
}

export async function copyPlainText(text) {
  try {
    await navigator.clipboard.writeText(String(text ?? ''));
    return true;
  } catch {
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

export async function copyRichHtml(html, plainText = '') {
  const fallbackText = plainText || html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
    try {
      const item = new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([fallbackText], { type: 'text/plain' }),
      });
      await navigator.clipboard.write([item]);
      return 'rich';
    } catch {
      // fall through to selection copy
    }
  }
  const host = document.createElement('div');
  host.innerHTML = html;
  host.style.position = 'fixed';
  host.style.left = '-9999px';
  host.style.top = '0';
  document.body.appendChild(host);
  const range = document.createRange();
  range.selectNodeContents(host);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  const ok = document.execCommand('copy');
  sel.removeAllRanges();
  document.body.removeChild(host);
  if (ok) return 'rich-fallback';
  await copyPlainText(fallbackText);
  return 'plain';
}

export function normalizeArray(val) {
  if (Array.isArray(val)) return val;
  if (typeof val === 'string' && val.trim()) {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return val.split(',').map((s) => s.trim()).filter(Boolean);
    }
  }
  return [];
}

export function normalizeObj(val) {
  if (val && typeof val === 'object' && !Array.isArray(val)) return val;
  if (typeof val === 'string' && val.trim()) {
    try {
      const parsed = JSON.parse(val);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

/**
 * Contextual Creator Workflow Footer Bar
 * Guides the solo creator smoothly to the logical next step without clutter.
 */
export function renderWorkflowFooter({ step = 'NEXT STEP', copy = '', actions = [] } = {}) {
  return `
    <footer class="workflow-footer" aria-label="下一步工作流引导">
      <div class="workflow-footer-copy">
        <span class="workflow-footer-step">${esc(step)}</span>
        <span>${esc(copy)}</span>
      </div>
      <div class="btn-group">
        ${actions
          .map(
            (a, idx) => `
          <button
            type="button"
            class="btn btn-sm ${a.primary ? 'btn-primary' : a.ok ? 'btn-ok' : 'btn-secondary'}"
            data-wf-idx="${idx}"
            data-wf-view="${esc(a.view || '')}"
          >${esc(a.label)}</button>
        `
          )
          .join('')}
      </div>
    </footer>
  `;
}

export function bindWorkflowFooter(container, ctx, actions = []) {
  if (!container) return;
  container.querySelectorAll('[data-wf-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const a = actions[Number(btn.dataset.wfIdx)];
      if (!a) return;
      if (typeof a.onClick === 'function') {
        a.onClick();
      } else if (a.view && ctx?.goToView) {
        ctx.goToView(a.view, a.payload || null);
      }
    });
  });
}

/**
 * Live Async Task Streamer (SSE `/api/system/tasks/{id}/stream` + resilient polling fallback)
 */
export function watchTask(api, taskId, { onProgress, onDone, onError, intervalMs = 1100 } = {}) {
  let stopped = false;
  let es = null;
  let timer = null;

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

  const handleTaskPayload = (task) => {
    if (stopped || !task || typeof task !== 'object') return;
    if (typeof onProgress === 'function') onProgress(task);
    const st = String(task.status || '').toLowerCase();
    if (st === 'completed' || st === 'done' || st === 'success') {
      stop();
      if (typeof onDone === 'function') onDone(task);
    } else if (st === 'failed' || st === 'error') {
      stop();
      if (typeof onError === 'function') onError(new Error(task.error || task.step || '任务执行失败'), task);
    }
  };

  if (typeof window !== 'undefined' && window.EventSource && api?.system?.taskStreamUrl) {
    try {
      es = new EventSource(api.system.taskStreamUrl(taskId));
      const parseEvt = (e) => {
        try {
          const data = JSON.parse(e.data);
          handleTaskPayload(data.task || data);
        } catch {
          // ignore non-json keepalive frames
        }
      };
      es.addEventListener('message', parseEvt);
      es.addEventListener('task_update', parseEvt);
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
        if (typeof onError === 'function') onError(err);
      }
    }
  };

  poll();
  timer = setInterval(poll, intervalMs);
  return stop;
}

/**
 * Isomorphic Web ↔ Electron Runtime Bridge Accessor
 * Uses `window.OmniRuntime` (from `/bridge/browser-sdk.js`) + `window.electronAPI` when present,
 * falling back cleanly to pure Web Browser behavior so 100% of UI actions work in both modes.
 */
export function getRuntime() {
  const win = typeof window !== 'undefined' ? window : {};
  const sdk = win.OmniRuntime;
  const eApi = win.electronAPI;
  const isElec = () => Boolean((eApi && eApi.isElectron) || (sdk && typeof sdk.isElectron === 'function' && sdk.isElectron()));

  return {
    isElectron: isElec,
    getMode: () => (isElec() ? 'electron' : 'web'),
    getInfo: async () => {
      if (sdk && typeof sdk.getInfo === 'function') {
        try {
          return await sdk.getInfo();
        } catch {
          // fall through
        }
      }
      return {
        mode: isElec() ? 'electron' : 'web',
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
      };
    },
    installJianyingDraft: async ({ zipUrl = '', zipPath = '', projectTitle = 'OmniMedia_Draft' } = {}) => {
      if (sdk && typeof sdk.installJianyingDraft === 'function') {
        return sdk.installJianyingDraft({ zipUrl, zipPath, projectTitle });
      }
      if (isElec() && eApi && typeof eApi.installJianyingDraft === 'function') {
        return eApi.installJianyingDraft({ zipUrl, zipPath, projectTitle });
      }
      if (zipUrl && typeof document !== 'undefined') {
        const a = document.createElement('a');
        a.href = safeUrl(zipUrl);
        a.download = `${projectTitle}.zip`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }
      return { mode: 'web', downloaded: Boolean(zipUrl), fallback: true };
    },
    revealFile: async (filePathOrUrl) => {
      if (sdk && typeof sdk.revealFile === 'function') {
        return sdk.revealFile(filePathOrUrl);
      }
      if (isElec() && eApi && typeof eApi.revealInFolder === 'function') {
        return eApi.revealInFolder(filePathOrUrl);
      }
      if (filePathOrUrl && typeof window !== 'undefined') {
        window.open(safeUrl(filePathOrUrl), '_blank', 'noopener');
      }
      return { mode: 'web', fallback: true };
    },
    openCreatorLogin: async (platform) => {
      if (sdk && typeof sdk.openCreatorLogin === 'function') {
        return sdk.openCreatorLogin(platform);
      }
      if (isElec() && eApi && typeof eApi.openCreatorLogin === 'function') {
        return eApi.openCreatorLogin(platform);
      }
      return { mode: 'web', fallback: true, platform };
    },
    readClipboardUrl: async () => {
      if (sdk && typeof sdk.readClipboardUrl === 'function') {
        return sdk.readClipboardUrl();
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
        return navigator.clipboard.readText();
      }
      return '';
    },
  };
}
