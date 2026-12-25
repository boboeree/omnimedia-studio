/**
 * OmniMedia Studio (声浪工坊) — Universal Isomorphic Runtime Bridge (`window.OmniRuntime`)
 *
 * Zero-bundler IIFE that runs identically:
 *   1. In a standard Web Browser (`<script src="/bridge/browser-sdk.js" defer></script>`)
 *   2. Inside the packaged Electron Desktop BrowserWindow (backed by `window.electronAPI` preload)
 *   3. Under Node.js unit tests via `createOmniRuntime(mockWindow)`
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    const createOmniRuntime = factory;
    const defaultInstance = createOmniRuntime(root);
    module.exports = Object.freeze(
      Object.assign({}, defaultInstance, { createOmniRuntime })
    );
  }
  if (root && (!root.OmniRuntime || !root.OmniRuntime.__initialized)) {
    root.OmniRuntime = factory(root);
  }
})(typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : this, function createOmniRuntime(win) {
  "use strict";

  const host = win || {};

  function extractShareUrl(rawText) {
    const text = String(rawText || "").trim();
    if (!text) return "";
    const match = text.match(/https?:\/\/[^\s"'<>]+/i);
    if (!match) return "";
    return match[0].replace(/[.,;!?，。；！？、)】》\]>]+$/u, "");
  }

  function dispatchWindowEvent(eventName, detail) {
    try {
      if (typeof host.dispatchEvent === "function") {
        if (typeof host.CustomEvent === "function") {
          host.dispatchEvent(new host.CustomEvent(eventName, { detail }));
          return true;
        }
        if (typeof CustomEvent === "function") {
          host.dispatchEvent(new CustomEvent(eventName, { detail }));
          return true;
        }
      }
    } catch (_) {
      // Ignore environments without DOM CustomEvent support
    }
    return false;
  }

  function getElectronBridge() {
    return host && host.electronAPI && host.electronAPI.isElectron === true
      ? host.electronAPI
      : null;
  }

  function isElectron() {
    return Boolean(getElectronBridge());
  }

  function getMode() {
    return isElectron() ? "electron" : "web";
  }

  function getBadge() {
    if (isElectron()) {
      return {
        mode: "electron",
        isElectron: true,
        icon: "🖥️",
        label: "🖥️ Electron 桌面端",
      };
    }
    return {
      mode: "web",
      isElectron: false,
      icon: "🌐",
      label: "🌐 Web 工作台",
    };
  }

  async function getInfo() {
    const api = getElectronBridge();
    if (api && typeof api.getRuntimeInfo === "function") {
      const info = await api.getRuntimeInfo();
      return {
        mode: "electron",
        isElectron: true,
        jianyingDraftRoot:
          (info && (info.jianyingDraftRoot || (info.jianying && info.jianying.active_draft_root))) ||
          "",
        ...info,
      };
    }

    const origin =
      (host.location && host.location.origin && host.location.origin !== "null"
        ? host.location.origin
        : "") || "http://127.0.0.1:8765";

    let serverDesktopInfo = null;
    if (typeof host.fetch === "function") {
      try {
        const resp = await host.fetch("/api/system/desktop-info", {
          headers: { Accept: "application/json" },
        });
        if (resp && resp.ok) {
          serverDesktopInfo = await resp.json();
        }
      } catch (_) {
        serverDesktopInfo = null;
      }
    }

    const jianyingObj = (serverDesktopInfo && serverDesktopInfo.jianying) || {
      detected_existing: false,
      active_draft_root:
        (serverDesktopInfo &&
          (serverDesktopInfo.jianying_draft_dir || serverDesktopInfo.jianying_default_path)) ||
        null,
    };

    return {
      mode: "web",
      isElectron: false,
      bridgeVersion: "3.0.0",
      platform: (host.navigator && host.navigator.platform) || "web",
      arch: "browser",
      electronVersion: null,
      apiBaseUrl: origin,
      jianyingDraftRoot: jianyingObj.active_draft_root || "",
      jianyingDetected: Boolean(jianyingObj.detected_existing),
      jianying: jianyingObj,
      capabilities: {
        directJianyingInstall: false,
        nativeFolderReveal: false,
        builtinCreatorCookieLogin: false,
        clipboardShareMonitor: Boolean(host.navigator && host.navigator.clipboard),
        nativeNotifications: typeof host.Notification !== "undefined",
      },
      serverDesktopInfo,
    };
  }

  /**
   * Direct-install JianYing Pro draft folder in Electron, or trigger `.zip` browser download on Web.
   */
  async function installJianyingDraft(params = {}) {
    const { zipUrl = "", zipPath = "", projectTitle = "OmniMedia_Draft", targetRoot = "" } =
      params || {};
    const api = getElectronBridge();
    if (api && typeof api.installJianyingDraft === "function") {
      const res = await api.installJianyingDraft({
        zipUrl,
        zipPath,
        projectTitle,
        targetRoot,
      });
      return {
        mode: "electron",
        fallback: false,
        ...res,
      };
    }

    const downloadTarget = zipUrl || zipPath;
    if (downloadTarget && host.document && typeof host.document.createElement === "function") {
      const anchor = host.document.createElement("a");
      anchor.href = downloadTarget;
      const safeName = String(projectTitle || "omnimedia_jianying_draft")
        .replace(/[^\w\u4e00-\u9fff\-]+/g, "_")
        .replace(/^_+|_+$/g, "");
      anchor.download = (safeName || "omnimedia_jianying_draft") + ".zip";
      anchor.rel = "noopener";
      if (host.document.body && typeof host.document.body.appendChild === "function") {
        host.document.body.appendChild(anchor);
        if (typeof anchor.click === "function") anchor.click();
        host.document.body.removeChild(anchor);
      } else if (typeof anchor.click === "function") {
        anchor.click();
      }
    } else if (downloadTarget && typeof host.open === "function") {
      host.open(downloadTarget, "_blank", "noopener,noreferrer");
    }

    return {
      ok: Boolean(downloadTarget),
      mode: "web",
      fallback: true,
      action: "browser_download",
      downloadUrl: downloadTarget,
      projectTitle,
    };
  }

  /**
   * Reveal local file/folder in Finder / Explorer on Electron, or open URL in a new browser tab on Web.
   */
  async function revealFile(filePathOrUrl) {
    const target = String(filePathOrUrl || "").trim();
    const api = getElectronBridge();
    if (api && typeof api.revealInFolder === "function") {
      const res = await api.revealInFolder(target);
      return {
        mode: "electron",
        fallback: false,
        ...res,
      };
    }

    if (target && typeof host.open === "function") {
      host.open(target, "_blank", "noopener,noreferrer");
    }
    return {
      ok: Boolean(target),
      mode: "web",
      fallback: true,
      action: "open_tab",
      target,
    };
  }

  /**
   * Open isolated persistent Creator Login BrowserWindow (`persist:creator-<platform>`) in Electron
   * to capture Playwright `storage_state.json` + Netscape `cookies.txt`, or open the Web Cookie Guide event.
   */
  async function openCreatorLogin(platform, options = {}) {
    const platformKey = String(platform || "douyin").trim();
    const api = getElectronBridge();
    if (api && typeof api.openCreatorLogin === "function") {
      const res = await api.openCreatorLogin(platformKey, options);
      return {
        mode: "electron",
        fallback: false,
        ...res,
      };
    }

    const detail = { platform: platformKey, mode: "web", ...(options || {}) };
    const dispatched = dispatchWindowEvent("omnimedia:open-web-cookie-guide", detail);
    return {
      ok: true,
      mode: "web",
      fallback: true,
      platform: platformKey,
      dispatched,
      event: "omnimedia:open-web-cookie-guide",
    };
  }

  /**
   * Read structured clipboard share text + extracted URL via Electron IPC or Web Clipboard API.
   */
  async function readClipboardDetail() {
    const api = getElectronBridge();
    if (api && typeof api.readClipboardUrl === "function") {
      const res = await api.readClipboardUrl();
      if (typeof res === "string") {
        const url = extractShareUrl(res);
        return { ok: Boolean(url || res), mode: "electron", fallback: false, rawText: res, url };
      }
      return {
        mode: "electron",
        fallback: false,
        ...res,
      };
    }

    if (
      host.navigator &&
      host.navigator.clipboard &&
      typeof host.navigator.clipboard.readText === "function"
    ) {
      try {
        const rawText = await host.navigator.clipboard.readText();
        const url = extractShareUrl(rawText);
        return {
          ok: Boolean(url || rawText),
          mode: "web",
          fallback: false,
          rawText,
          url,
        };
      } catch (err) {
        return {
          ok: false,
          mode: "web",
          fallback: true,
          rawText: "",
          url: "",
          error: err && err.message ? err.message : "clipboard_permission_denied",
        };
      }
    }

    return {
      ok: false,
      mode: "web",
      fallback: true,
      rawText: "",
      url: "",
      error: "clipboard_unavailable",
    };
  }

  /**
   * Read share URL (or raw share text string) from OS clipboard, directly usable by UI paste inputs.
   */
  async function readClipboardUrl() {
    const detail = await readClipboardDetail();
    return String(detail.url || detail.rawText || "").trim();
  }

  /**
   * Trigger native OS Notification in Electron or Web Notification / CustomEvent toast fallback.
   */
  async function notify(title, body = "", options = {}) {
    const safeTitle = String(title || "声浪工坊 OmniMedia Studio");
    const safeBody = String(body || "");
    const api = getElectronBridge();
    if (api && typeof api.notify === "function") {
      const res = await api.notify({ title: safeTitle, body: safeBody, ...(options || {}) });
      return {
        mode: "electron",
        fallback: false,
        ...res,
      };
    }

    if (typeof host.Notification === "function" && host.Notification.permission === "granted") {
      try {
        new host.Notification(safeTitle, { body: safeBody });
        return { ok: true, mode: "web", fallback: false, channel: "web_notification" };
      } catch (_) {
        // Fall through to toast event
      }
    }

    dispatchWindowEvent("omnimedia:toast", {
      title: safeTitle,
      message: safeBody,
      type: (options && options.type) || "info",
    });
    return {
      ok: true,
      mode: "web",
      fallback: true,
      channel: "toast_event",
      title: safeTitle,
      body: safeBody,
    };
  }

  async function selectDirectory(options = {}) {
    const api = getElectronBridge();
    if (api && typeof api.selectDirectory === "function") {
      return api.selectDirectory(options);
    }
    return { ok: false, mode: "web", fallback: true, canceled: true };
  }

  async function detectJianyingPaths() {
    const api = getElectronBridge();
    if (api && typeof api.detectJianyingPaths === "function") {
      return api.detectJianyingPaths();
    }
    return { ok: false, mode: "web", fallback: true, candidates: [] };
  }

  async function listCookieVault() {
    const api = getElectronBridge();
    if (api && typeof api.listCookieVault === "function") {
      return api.listCookieVault();
    }
    return { ok: true, mode: "web", fallback: true, items: [] };
  }

  async function getBackendStatus() {
    const api = getElectronBridge();
    if (api && typeof api.getBackendStatus === "function") {
      return api.getBackendStatus();
    }
    return { ok: true, mode: "web", fallback: true };
  }

  return Object.freeze({
    __initialized: true,
    version: "3.0.0",
    isElectron,
    isWeb: function () {
      return !isElectron();
    },
    getMode,
    getBadge,
    getInfo,
    installJianyingDraft,
    revealFile,
    revealInFolder: revealFile,
    openCreatorLogin,
    readClipboardUrl,
    readClipboardDetail,
    notify,
    selectDirectory,
    detectJianyingPaths,
    listCookieVault,
    getBackendStatus,
    extractShareUrl,
  });
});
