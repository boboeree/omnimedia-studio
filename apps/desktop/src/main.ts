/**
 * OmniMedia Studio (声浪工坊) — Electron Desktop Main Process Entrypoint.
 *
 * Lifecycle:
 * 1. Single-instance lock (`requestSingleInstanceLock`)
 * 2. Warm `#FAF8F5` Editorial Broadcast splash window
 * 3. `BackendSupervisor` boots FastAPI (or attaches to `OMNIMEDIA_API_URL`) & polls `/api/system/health`
 * 4. Registers IPC handlers, Tray & Native Menu, opens `1440x900` Studio BrowserWindow
 * 5. Supports `--smoke-test` headless verification mode (boots Electron + FastAPI + Preload + OmniRuntime IPC roundtrip, prints JSON, exits 0)
 */

import * as fs from "node:fs";
import * as path from "node:path";
import {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  shell,
  clipboard,
  Notification,
  Menu,
  Tray,
  nativeImage,
} from "electron";
import type { OmniRuntimeBadge, OmniRuntimeInfo } from "@omnimedia/desktop-bridge";

import bridge from "./bridge_loader";
import { BackendSupervisor } from "./backend_supervisor";
import { registerIpcHandlers } from "./ipc_handlers";
import { setupTrayAndMenu } from "./tray_and_menu";

const IS_SMOKE_TEST = process.argv.includes("--smoke-test");

if (IS_SMOKE_TEST || process.env.OMNIMEDIA_DISABLE_GPU === "1") {
  app.disableHardwareAcceleration();
}

let supervisor: BackendSupervisor | null = null;
let splashWindow: BrowserWindow | null = null;
let mainWindow: BrowserWindow | null = null;
let isQuitting = false;

interface SmokeProbeResult {
  title: string;
  hasElectronAPI: boolean;
  mode: string;
  badge: OmniRuntimeBadge | null;
  runtimeInfo: OmniRuntimeInfo | null;
}

function getBrowserSdkSource(): string {
  try {
    const sdkPath = bridge.getBrowserSdkPath();
    if (fs.existsSync(sdkPath)) {
      return fs.readFileSync(sdkPath, "utf8");
    }
  } catch {
    // Fallback to empty string if bridge SDK file unavailable
  }
  return "";
}

function resolveSplashHtmlPath(): string {
  const inDist = path.join(__dirname, "splash.html");
  if (fs.existsSync(inDist)) {
    return inDist;
  }
  return path.join(__dirname, "..", "src", "splash.html");
}

function createSplashWindow(): BrowserWindow {
  const iconPath = path.join(__dirname, "..", "assets", "icon.png");
  splashWindow = new BrowserWindow({
    width: 520,
    height: 340,
    frame: false,
    resizable: false,
    movable: true,
    center: true,
    show: !IS_SMOKE_TEST,
    backgroundColor: "#FAF8F5",
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  splashWindow.loadFile(resolveSplashHtmlPath()).catch(() => {});
  return splashWindow;
}

function createMainWindow(apiBaseUrl: string): BrowserWindow {
  const iconPath = path.join(__dirname, "..", "assets", "icon.png");
  const preloadPath = path.join(__dirname, "preload.js");
  const browserSdkJs = getBrowserSdkSource();

  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1080,
    minHeight: 720,
    show: false,
    title: `${bridge.PRODUCT_CN_NAME} · ${bridge.PRODUCT_NAME}`,
    backgroundColor: "#FAF8F5",
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  mainWindow = win;

  // Open external http(s) links in OS default browser rather than spawning untrusted Electron windows
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url && !url.startsWith(apiBaseUrl) && /^https?:\/\//i.test(url)) {
      shell.openExternal(url).catch(() => {});
      return { action: "deny" };
    }
    return { action: "allow" };
  });

  // Guarantee `window.OmniRuntime` is attached even if the page has not yet loaded `/bridge/browser-sdk.js`
  if (browserSdkJs) {
    win.webContents.on("dom-ready", () => {
      win.webContents.executeJavaScript(browserSdkJs).catch(() => {});
    });
  }

  win.once("ready-to-show", () => {
    if (splashWindow && !splashWindow.isDestroyed()) {
      splashWindow.close();
      splashWindow = null;
    }
    if (!IS_SMOKE_TEST && !win.isDestroyed()) {
      win.show();
      win.focus();
    }
  });

  win.on("closed", () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  return win;
}

async function runSmokeTestVerification(
  win: BrowserWindow,
  sup: BackendSupervisor
): Promise<void> {
  await win.loadURL(`${sup.apiBaseUrl}/`);
  const sdkJs = getBrowserSdkSource();
  if (sdkJs) {
    await win.webContents.executeJavaScript(sdkJs);
  }

  const probe = (await win.webContents.executeJavaScript(`
    (async function() {
      const hasElectronAPI = Boolean(window.electronAPI && window.electronAPI.isElectron === true);
      const mode = window.OmniRuntime ? window.OmniRuntime.getMode() : "missing";
      const badge = window.OmniRuntime ? window.OmniRuntime.getBadge() : null;
      const runtimeInfo = window.OmniRuntime ? await window.OmniRuntime.getInfo() : null;
      return {
        title: document.title,
        hasElectronAPI,
        mode,
        badge,
        runtimeInfo,
      };
    })();
  `)) as SmokeProbeResult;

  if (!probe.hasElectronAPI || probe.mode !== "electron" || !probe.runtimeInfo?.ok) {
    throw new Error(
      `Smoke test runtime verification failed: ${JSON.stringify(probe)}`
    );
  }

  const report = {
    ok: true,
    smokeTest: "electron-desktop-e2e",
    electronVersion: process.versions.electron,
    apiBaseUrl: sup.apiBaseUrl,
    backendState: sup.state,
    pageTitle: probe.title,
    runtimeMode: probe.mode,
    badge: probe.badge ? probe.badge.label : "",
    jianyingDraftRoot: probe.runtimeInfo.jianying?.active_draft_root || "",
  };

  await sup.stop();
  process.stdout.write(`OMNIMEDIA_SMOKE_RESULT=${JSON.stringify(report)}\n`);
  app.exit(0);
}

async function requestGracefulQuit(): Promise<void> {
  if (isQuitting) return;
  isQuitting = true;
  if (supervisor) {
    try {
      await supervisor.stop();
    } catch {
      // Ignore shutdown errors on exit
    }
  }
  app.quit();
}

async function bootstrap(): Promise<void> {
  if (!IS_SMOKE_TEST) {
    const gotLock = app.requestSingleInstanceLock();
    if (!gotLock) {
      app.quit();
      return;
    }
    app.on("second-instance", () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      }
    });
  }

  await app.whenReady();

  if (!IS_SMOKE_TEST) {
    createSplashWindow();
  }

  const activeSupervisor = new BackendSupervisor({
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    userDataDir: app.isPackaged ? app.getPath("userData") : undefined,
  });
  supervisor = activeSupervisor;

  registerIpcHandlers({
    app,
    ipcMain,
    dialog,
    shell,
    clipboard,
    Notification,
    supervisor: activeSupervisor,
    getMainWindow: () => mainWindow,
  });

  if (!IS_SMOKE_TEST) {
    setupTrayAndMenu({
      app,
      Menu,
      Tray,
      nativeImage,
      shell,
      supervisor: activeSupervisor,
      getMainWindow: () => mainWindow,
      onQuitRequested: requestGracefulQuit,
    });
  }

  try {
    await activeSupervisor.start();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (IS_SMOKE_TEST) {
      process.stderr.write(`OMNIMEDIA_SMOKE_ERROR=${msg}\n`);
      await activeSupervisor.stop().catch(() => {});
      app.exit(1);
      return;
    }
    dialog.showErrorBox(
      "声浪工坊本地引擎启动失败",
      `无法启动本地 Python FastAPI 服务，请运行 scripts/omnimedia.sh doctor 检查 Python 与依赖环境。\n\n错误详情：\n${msg}`
    );
    await requestGracefulQuit();
    return;
  }

  const win = createMainWindow(activeSupervisor.apiBaseUrl);

  if (IS_SMOKE_TEST) {
    try {
      await runSmokeTestVerification(win, activeSupervisor);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      process.stderr.write(`OMNIMEDIA_SMOKE_ERROR=${msg}\n`);
      await activeSupervisor.stop().catch(() => {});
      app.exit(1);
    }
    return;
  }

  await win.loadURL(`${activeSupervisor.apiBaseUrl}/`);
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    void requestGracefulQuit();
  }
});

app.on("activate", () => {
  if (
    BrowserWindow.getAllWindows().length === 0 &&
    supervisor &&
    supervisor.apiBaseUrl
  ) {
    const win = createMainWindow(supervisor.apiBaseUrl);
    win.loadURL(`${supervisor.apiBaseUrl}/`).catch(() => {});
  }
});

app.on("before-quit", (event) => {
  if (!isQuitting && supervisor && supervisor.state !== "stopped") {
    event.preventDefault();
    void requestGracefulQuit();
  }
});

process.on("SIGINT", () => {
  void requestGracefulQuit();
});
process.on("SIGTERM", () => {
  void requestGracefulQuit();
});

bootstrap().catch((err: unknown) => {
  const detail =
    err instanceof Error ? err.stack || err.message : String(err);
  process.stderr.write(`[omnimedia-desktop] Fatal bootstrap error: ${detail}\n`);
  app.exit(1);
});
