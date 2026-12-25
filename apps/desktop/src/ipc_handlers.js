"use strict";

/**
 * Electron `ipcMain` Handlers bridging `window.electronAPI` / `window.OmniRuntime`
 * to BackendSupervisor, JianYingInstaller, CookieVault, OS Shell, Clipboard, and Notifications.
 */

const fs = require("node:fs");
const path = require("node:path");
const bridge = require("./bridge_loader");
const { installJianyingDraft } = require("./jianying_installer");
const {
  openCreatorLoginWindow,
  listSavedPlatformCookies,
} = require("./cookie_vault");

function resolveLocalStorageAndCookieDirs(supervisor) {
  const baseDir =
    supervisor && supervisor.isPackaged && supervisor.userDataDir
      ? supervisor.userDataDir
      : (supervisor && supervisor.repoRoot) || path.resolve(__dirname, "../../..");

  return {
    baseDir,
    dataCookiesDir: path.join(baseDir, "data", "cookies"),
    storageDir: path.join(baseDir, "storage"),
    storageCookiesDir: path.join(baseDir, "storage", "cookies"),
  };
}

function resolveMediaOrLocalPath(targetPathOrUrl, storageDir) {
  const raw = String(targetPathOrUrl || "").trim();
  if (!raw) return "";
  if (raw.startsWith("/media/") && storageDir) {
    return path.join(storageDir, raw.replace(/^\/media\/+/, ""));
  }
  if (/^https?:\/\/[^/]+\/media\//i.test(raw) && storageDir) {
    const parsed = new URL(raw);
    return path.join(storageDir, parsed.pathname.replace(/^\/media\/+/, ""));
  }
  return path.resolve(raw);
}

function registerIpcHandlers(context = {}) {
  const { app, ipcMain, dialog, shell, clipboard, Notification, supervisor, getMainWindow } =
    context;

  const CH = bridge.IPC_CHANNELS;

  // Avoid duplicate registration on reload
  for (const channelName of Object.values(CH)) {
    ipcMain.removeHandler(channelName);
  }

  ipcMain.handle(CH.GET_RUNTIME_INFO, async () => {
    const dirs = resolveLocalStorageAndCookieDirs(supervisor);
    const jianying = bridge.detectJianyingDraftEnvironment();
    const backend = supervisor ? supervisor.getStatus() : null;

    return {
      ok: true,
      mode: "electron",
      isElectron: true,
      appName: bridge.PRODUCT_NAME,
      appCnName: bridge.PRODUCT_CN_NAME,
      appId: bridge.APP_ID,
      appVersion: app ? app.getVersion() : bridge.BRIDGE_VERSION,
      bridgeVersion: bridge.BRIDGE_VERSION,
      isPackaged: app ? app.isPackaged : Boolean(supervisor && supervisor.isPackaged),
      platform: process.platform,
      arch: process.arch,
      electronVersion: process.versions.electron,
      chromeVersion: process.versions.chrome,
      nodeVersion: process.versions.node,
      apiBaseUrl: backend ? backend.apiBaseUrl : "",
      userDataDir: dirs.baseDir,
      storageDir: dirs.storageDir,
      dataCookiesDir: dirs.dataCookiesDir,
      jianyingDraftRoot: jianying.active_draft_root,
      jianyingDetected: jianying.detected_existing,
      jianying,
      capabilities: {
        directJianyingInstall: true,
        nativeFolderReveal: true,
        builtinCreatorCookieLogin: true,
        clipboardShareMonitor: true,
        nativeNotifications: Notification ? Notification.isSupported() : false,
      },
      backend,
    };
  });

  ipcMain.handle(CH.GET_BACKEND_STATUS, async () => {
    return supervisor ? supervisor.getDiagnostics(80) : { ok: false, state: "uninitialized" };
  });

  ipcMain.handle(CH.RESTART_BACKEND, async () => {
    if (!supervisor) return { ok: false, error: "Supervisor unavailable" };
    const status = await supervisor.restart();
    return { ok: true, status };
  });

  ipcMain.handle(CH.DETECT_JIANYING_PATHS, async () => {
    return {
      ok: true,
      ...bridge.detectJianyingDraftEnvironment(),
    };
  });

  ipcMain.handle(CH.SELECT_DIRECTORY, async (_event, options = {}) => {
    const win = typeof getMainWindow === "function" ? getMainWindow() : null;
    const result = await dialog.showOpenDialog(win || undefined, {
      title: options.title || "选择文件夹",
      defaultPath: options.defaultPath || undefined,
      properties: ["openDirectory", "createDirectory"],
    });
    if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
      return { ok: false, canceled: true, path: "" };
    }
    return { ok: true, canceled: false, path: result.filePaths[0] };
  });

  ipcMain.handle(CH.INSTALL_JIANYING_DRAFT, async (_event, payload = {}) => {
    const dirs = resolveLocalStorageAndCookieDirs(supervisor);
    const res = await installJianyingDraft({
      zipPath: payload.zipPath || "",
      zipUrl: payload.zipUrl || "",
      projectTitle: payload.projectTitle || "",
      targetRoot: payload.targetRoot || "",
      apiBaseUrl: supervisor ? supervisor.apiBaseUrl : "",
      storageDir: dirs.storageDir,
      pythonBin: supervisor ? supervisor.pythonBin : "",
    });
    return res;
  });

  ipcMain.handle(CH.REVEAL_IN_FOLDER, async (_event, targetPathOrUrl) => {
    const dirs = resolveLocalStorageAndCookieDirs(supervisor);
    const localPath = resolveMediaOrLocalPath(targetPathOrUrl, dirs.storageDir);
    if (!localPath) {
      return { ok: false, error: "Empty path" };
    }
    if (fs.existsSync(localPath)) {
      const stat = fs.statSync(localPath);
      if (stat.isDirectory()) {
        await shell.openPath(localPath);
      } else {
        shell.showItemInFolder(localPath);
      }
      return { ok: true, path: localPath };
    }
    if (/^https?:\/\//i.test(String(targetPathOrUrl || ""))) {
      await shell.openExternal(String(targetPathOrUrl));
      return { ok: true, externalUrl: String(targetPathOrUrl) };
    }
    return { ok: false, error: `File not found: ${localPath}`, path: localPath };
  });

  ipcMain.handle(CH.OPEN_EXTERNAL_URL, async (_event, rawUrl) => {
    const url = String(rawUrl || "").trim();
    if (!/^https?:\/\//i.test(url)) {
      return { ok: false, error: "Only http:// and https:// URLs are permitted" };
    }
    await shell.openExternal(url);
    return { ok: true, url };
  });

  ipcMain.handle(CH.OPEN_CREATOR_LOGIN, async (_event, payload = {}) => {
    const dirs = resolveLocalStorageAndCookieDirs(supervisor);
    const win = typeof getMainWindow === "function" ? getMainWindow() : null;
    const platform = (payload && payload.platform) || "douyin";
    return openCreatorLoginWindow({
      platform,
      parentWindow: win,
      dataCookiesDir: dirs.dataCookiesDir,
      storageCookiesDir: dirs.storageCookiesDir,
    });
  });

  ipcMain.handle(CH.LIST_COOKIE_VAULT, async () => {
    const dirs = resolveLocalStorageAndCookieDirs(supervisor);
    return {
      ok: true,
      dataCookiesDir: dirs.dataCookiesDir,
      items: listSavedPlatformCookies({
        dataCookiesDir: dirs.dataCookiesDir,
        storageCookiesDir: dirs.storageCookiesDir,
      }),
    };
  });

  ipcMain.handle(CH.READ_CLIPBOARD_URL, async () => {
    const rawText = clipboard.readText() || "";
    const url = bridge.extractUrlFromClipboardText(rawText);
    return {
      ok: Boolean(url || rawText),
      rawText,
      url,
    };
  });

  ipcMain.handle(CH.WRITE_CLIPBOARD_TEXT, async (_event, text) => {
    clipboard.writeText(String(text || ""));
    return { ok: true };
  });

  ipcMain.handle(CH.SHOW_NOTIFICATION, async (_event, payload = {}) => {
    const title = String(payload.title || `${bridge.PRODUCT_CN_NAME} ${bridge.PRODUCT_NAME}`);
    const body = String(payload.body || "");
    if (Notification && Notification.isSupported()) {
      const n = new Notification({ title, body });
      n.show();
      return { ok: true, delivered: true };
    }
    return { ok: true, delivered: false, reason: "notifications_unsupported" };
  });
}

module.exports = {
  registerIpcHandlers,
  resolveLocalStorageAndCookieDirs,
  resolveMediaOrLocalPath,
};
