/**
 * OmniMedia Studio (声浪工坊) — Universal Isomorphic Runtime Bridge (`window.OmniRuntime`)
 *
 * Zero-bundler IIFE compiled from TypeScript that runs identically:
 *   1. In a standard Web Browser (`<script src="/bridge/browser-sdk.js" defer></script>`)
 *   2. Inside the packaged Electron Desktop BrowserWindow (backed by `window.electronAPI` preload)
 *   3. Under Node.js unit tests via `createOmniRuntime(mockWindow)`
 */

interface BrowserBridgeRuntimeBadge {
  mode: "electron" | "web";
  isElectron: boolean;
  icon: string;
  label: string;
}

interface BrowserBridgeCapabilities {
  directJianyingInstall: boolean;
  nativeFolderReveal: boolean;
  builtinCreatorCookieLogin: boolean;
  clipboardShareMonitor: boolean;
  nativeNotifications: boolean;
}

interface BrowserBridgeInstallParams {
  zipUrl?: string;
  zipPath?: string;
  projectTitle?: string;
  targetRoot?: string;
}

interface BrowserBridgeInstallResult {
  ok?: boolean;
  mode: "electron" | "web";
  fallback: boolean;
  action?: string;
  downloadUrl?: string;
  projectTitle?: string;
  installed_dir?: string;
  tracks_count?: number;
  [key: string]: unknown;
}

interface BrowserBridgeRevealResult {
  ok: boolean;
  mode: "electron" | "web";
  fallback: boolean;
  action?: string;
  target?: string;
  path?: string;
  externalUrl?: string;
  error?: string;
}

interface BrowserBridgeCreatorLoginResult {
  ok: boolean;
  mode: "electron" | "web";
  fallback: boolean;
  platform: string;
  cookie_count?: number;
  dispatched?: boolean;
  event?: string;
  [key: string]: unknown;
}

interface BrowserBridgeClipboardDetail {
  ok: boolean;
  mode: "electron" | "web";
  fallback: boolean;
  rawText: string;
  url: string;
  error?: string;
}

interface BrowserBridgeNotifyOptions {
  title?: string;
  body?: string;
  type?: string;
}

interface BrowserBridgeNotifyResult {
  ok: boolean;
  mode: "electron" | "web";
  fallback: boolean;
  delivered?: boolean;
  channel?: string;
  title?: string;
  body?: string;
  reason?: string;
}

interface BrowserElectronPreloadAPI {
  isElectron?: boolean;
  getRuntimeInfo?: () => Promise<Record<string, unknown>>;
  getBackendStatus?: () => Promise<Record<string, unknown>>;
  restartBackend?: () => Promise<Record<string, unknown>>;
  installJianyingDraft?: (
    payload: BrowserBridgeInstallParams
  ) => Promise<Record<string, unknown>>;
  detectJianyingPaths?: () => Promise<Record<string, unknown>>;
  selectDirectory?: (
    options?: Record<string, unknown>
  ) => Promise<Record<string, unknown>>;
  revealInFolder?: (
    targetPath: string
  ) => Promise<{ ok: boolean; path?: string; externalUrl?: string; error?: string }>;
  openExternalUrl?: (url: string) => Promise<Record<string, unknown>>;
  openCreatorLogin?: (
    platform: string,
    options?: Record<string, unknown>
  ) => Promise<{ ok: boolean; platform: string; cookie_count?: number }>;
  listCookieVault?: () => Promise<Record<string, unknown>>;
  readClipboardUrl?: () => Promise<
    string | { ok: boolean; rawText: string; url: string; error?: string }
  >;
  writeClipboardText?: (text: string) => Promise<{ ok: boolean }>;
  notify?: (
    payload: BrowserBridgeNotifyOptions
  ) => Promise<{ ok: boolean; delivered?: boolean; reason?: string }>;
}

interface BrowserHostAnchor {
  href: string;
  download: string;
  rel?: string;
  click?: () => void;
}

interface BrowserHostWindow {
  OmniRuntime?: BrowserOmniRuntimeSDK;
  electronAPI?: BrowserElectronPreloadAPI;
  location?: { origin?: string };
  navigator?: {
    platform?: string;
    clipboard?: {
      readText?: () => Promise<string>;
    };
  };
  document?: {
    body?: {
      appendChild?: (el: BrowserHostAnchor) => void;
      removeChild?: (el: BrowserHostAnchor) => void;
    };
    createElement?: (tag: string) => BrowserHostAnchor;
  };
  fetch?: (
    input: string,
    init?: { headers?: Record<string, string> }
  ) => Promise<{ ok?: boolean; json: () => Promise<Record<string, unknown>> }>;
  open?: (url: string, target?: string, features?: string) => unknown;
  CustomEvent?: new (type: string, eventInitDict?: { detail?: unknown }) => unknown;
  dispatchEvent?: (event: unknown) => boolean | void;
  Notification?: {
    new (title: string, options?: { body?: string }): unknown;
    permission?: string;
  };
}

interface BrowserOmniRuntimeSDK {
  readonly __initialized: true;
  readonly version: string;
  isElectron(): boolean;
  isWeb(): boolean;
  getMode(): "electron" | "web";
  getBadge(): BrowserBridgeRuntimeBadge;
  getInfo(): Promise<Record<string, unknown>>;
  installJianyingDraft(
    params?: BrowserBridgeInstallParams
  ): Promise<BrowserBridgeInstallResult>;
  revealFile(filePathOrUrl: string): Promise<BrowserBridgeRevealResult>;
  revealInFolder(filePathOrUrl: string): Promise<BrowserBridgeRevealResult>;
  openCreatorLogin(
    platform: string,
    options?: Record<string, unknown>
  ): Promise<BrowserBridgeCreatorLoginResult>;
  readClipboardUrl(): Promise<string>;
  readClipboardDetail(): Promise<BrowserBridgeClipboardDetail>;
  notify(
    title: string,
    body?: string,
    options?: BrowserBridgeNotifyOptions
  ): Promise<BrowserBridgeNotifyResult>;
  selectDirectory(options?: Record<string, unknown>): Promise<Record<string, unknown>>;
  detectJianyingPaths(): Promise<Record<string, unknown>>;
  listCookieVault(): Promise<Record<string, unknown>>;
  getBackendStatus(): Promise<Record<string, unknown>>;
  extractShareUrl(rawText: string): string;
}

(function (
  root: BrowserHostWindow | undefined,
  factory: (win?: BrowserHostWindow) => BrowserOmniRuntimeSDK
) {
  if (typeof module === "object" && module && typeof module.exports === "object") {
    const createOmniRuntime = factory;
    const defaultInstance = createOmniRuntime(root);
    module.exports = Object.freeze(
      Object.assign({}, defaultInstance, { createOmniRuntime })
    );
  }
  if (root && (!root.OmniRuntime || !root.OmniRuntime.__initialized)) {
    root.OmniRuntime = factory(root);
  }
})(
  (typeof globalThis !== "undefined"
    ? globalThis
    : typeof window !== "undefined"
      ? window
      : undefined) as unknown as BrowserHostWindow | undefined,
  function createOmniRuntime(win?: BrowserHostWindow): BrowserOmniRuntimeSDK {
    "use strict";

    const host: BrowserHostWindow = win || {};

    function extractShareUrl(rawText: string): string {
      const text = String(rawText || "").trim();
      if (!text) return "";
      const match = text.match(/https?:\/\/[^\s"'<>]+/i);
      if (!match) return "";
      return match[0].replace(/[.,;!?，。；！？、)】》\]>]+$/u, "");
    }

    function dispatchWindowEvent(eventName: string, detail: unknown): boolean {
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
      } catch {
        // Ignore environments without DOM CustomEvent support
      }
      return false;
    }

    function getElectronBridge(): BrowserElectronPreloadAPI | null {
      return host && host.electronAPI && host.electronAPI.isElectron === true
        ? host.electronAPI
        : null;
    }

    function isElectron(): boolean {
      return Boolean(getElectronBridge());
    }

    function getMode(): "electron" | "web" {
      return isElectron() ? "electron" : "web";
    }

    function getBadge(): BrowserBridgeRuntimeBadge {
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

    async function getInfo(): Promise<Record<string, unknown>> {
      const api = getElectronBridge();
      if (api && typeof api.getRuntimeInfo === "function") {
        const info = await api.getRuntimeInfo();
        const jy =
          info && typeof info.jianying === "object" && info.jianying !== null
            ? (info.jianying as { active_draft_root?: string })
            : undefined;
        return {
          mode: "electron",
          isElectron: true,
          jianyingDraftRoot:
            (info &&
              ((info.jianyingDraftRoot as string | undefined) ||
                (jy && jy.active_draft_root))) ||
            "",
          ...info,
        };
      }

      const origin =
        (host.location && host.location.origin && host.location.origin !== "null"
          ? host.location.origin
          : "") || "http://127.0.0.1:8765";

      let serverDesktopInfo: Record<string, unknown> | null = null;
      if (typeof host.fetch === "function") {
        try {
          const resp = await host.fetch("/api/system/desktop-info", {
            headers: { Accept: "application/json" },
          });
          if (resp && resp.ok) {
            serverDesktopInfo = await resp.json();
          }
        } catch {
          serverDesktopInfo = null;
        }
      }

      const jianyingObj = (serverDesktopInfo &&
        (serverDesktopInfo.jianying as
          | { detected_existing?: boolean; active_draft_root?: string | null }
          | undefined)) || {
        detected_existing: false,
        active_draft_root:
          (serverDesktopInfo &&
            ((serverDesktopInfo.jianying_draft_dir as string | undefined) ||
              (serverDesktopInfo.jianying_default_path as string | undefined))) ||
          null,
      };

      const capabilities: BrowserBridgeCapabilities = {
        directJianyingInstall: false,
        nativeFolderReveal: false,
        builtinCreatorCookieLogin: false,
        clipboardShareMonitor: Boolean(host.navigator && host.navigator.clipboard),
        nativeNotifications: typeof host.Notification !== "undefined",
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
        capabilities,
        serverDesktopInfo,
      };
    }

    /**
     * Direct-install JianYing Pro draft folder in Electron, or trigger `.zip` browser download on Web.
     */
    async function installJianyingDraft(
      params: BrowserBridgeInstallParams = {}
    ): Promise<BrowserBridgeInstallResult> {
      const {
        zipUrl = "",
        zipPath = "",
        projectTitle = "OmniMedia_Draft",
        targetRoot = "",
      } = params || {};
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
      if (
        downloadTarget &&
        host.document &&
        typeof host.document.createElement === "function"
      ) {
        const anchor = host.document.createElement("a");
        anchor.href = downloadTarget;
        const safeName = String(projectTitle || "omnimedia_jianying_draft")
          .replace(/[^\w\u4e00-\u9fff\-]+/g, "_")
          .replace(/^_+|_+$/g, "");
        anchor.download = (safeName || "omnimedia_jianying_draft") + ".zip";
        anchor.rel = "noopener";
        if (
          host.document.body &&
          typeof host.document.body.appendChild === "function" &&
          typeof host.document.body.removeChild === "function"
        ) {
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
    async function revealFile(filePathOrUrl: string): Promise<BrowserBridgeRevealResult> {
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
    async function openCreatorLogin(
      platform: string,
      options: Record<string, unknown> = {}
    ): Promise<BrowserBridgeCreatorLoginResult> {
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
    async function readClipboardDetail(): Promise<BrowserBridgeClipboardDetail> {
      const api = getElectronBridge();
      if (api && typeof api.readClipboardUrl === "function") {
        const res = await api.readClipboardUrl();
        if (typeof res === "string") {
          const url = extractShareUrl(res);
          return {
            ok: Boolean(url || res),
            mode: "electron",
            fallback: false,
            rawText: res,
            url,
          };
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
          const errMsg =
            err instanceof Error && err.message
              ? err.message
              : "clipboard_permission_denied";
          return {
            ok: false,
            mode: "web",
            fallback: true,
            rawText: "",
            url: "",
            error: errMsg,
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
    async function readClipboardUrl(): Promise<string> {
      const detail = await readClipboardDetail();
      return String(detail.url || detail.rawText || "").trim();
    }

    /**
     * Trigger native OS Notification in Electron or Web Notification / CustomEvent toast fallback.
     */
    async function notify(
      title: string,
      body = "",
      options: BrowserBridgeNotifyOptions = {}
    ): Promise<BrowserBridgeNotifyResult> {
      const safeTitle = String(title || "声浪工坊 OmniMedia Studio");
      const safeBody = String(body || "");
      const api = getElectronBridge();
      if (api && typeof api.notify === "function") {
        const res = await api.notify({
          title: safeTitle,
          body: safeBody,
          ...(options || {}),
        });
        return {
          mode: "electron",
          fallback: false,
          ...res,
        };
      }

      if (
        typeof host.Notification === "function" &&
        host.Notification.permission === "granted"
      ) {
        try {
          new host.Notification(safeTitle, { body: safeBody });
          return {
            ok: true,
            mode: "web",
            fallback: false,
            channel: "web_notification",
          };
        } catch {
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

    async function selectDirectory(
      options: Record<string, unknown> = {}
    ): Promise<Record<string, unknown>> {
      const api = getElectronBridge();
      if (api && typeof api.selectDirectory === "function") {
        return api.selectDirectory(options);
      }
      return { ok: false, mode: "web", fallback: true, canceled: true };
    }

    async function detectJianyingPaths(): Promise<Record<string, unknown>> {
      const api = getElectronBridge();
      if (api && typeof api.detectJianyingPaths === "function") {
        return api.detectJianyingPaths();
      }
      return { ok: false, mode: "web", fallback: true, candidates: [] };
    }

    async function listCookieVault(): Promise<Record<string, unknown>> {
      const api = getElectronBridge();
      if (api && typeof api.listCookieVault === "function") {
        return api.listCookieVault();
      }
      return { ok: true, mode: "web", fallback: true, items: [] };
    }

    async function getBackendStatus(): Promise<Record<string, unknown>> {
      const api = getElectronBridge();
      if (api && typeof api.getBackendStatus === "function") {
        return api.getBackendStatus();
      }
      return { ok: true, mode: "web", fallback: true };
    }

    return Object.freeze({
      __initialized: true as const,
      version: "3.0.0",
      isElectron,
      isWeb: function (): boolean {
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
  }
);
