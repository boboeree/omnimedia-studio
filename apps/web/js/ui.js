/**
 * OmniMedia Studio · 声浪工坊 — Shared UI & Safety Helpers
 */

let toastTimer = null;

export function esc(val) {
  return String(val ?? '')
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
