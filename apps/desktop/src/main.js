"use strict";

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

const fs = require("node:fs");
const path = require("node:path");
const {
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
} = require("electron");

const bridge = require("./bridge_loader");
const { BackendSupervisor } = require("./backend_supervisor");
const { registerIpcHandlers } = require("./ipc_handlers");
const { setupTrayAndMenu } = require("./tray_and_menu");

const IS_SMOKE_TEST = process.argv.includes("--smoke-test");

if (IS_SMOKE_TEST || process.env.OMNIMEDIA_DISABLE_GPU === "1") {
  app.disableHardwareAcceleration();
}

let supervisor = null;
let splashWindow = null;
let mainWindow = null;
let isQuitting = false;

function getBrowserSdkSource() {
  try {
    const sdkPath = bridge.getBrowserSdkPath();
    if (fs.existsSync(sdkPath)) {
      return fs.readFileSync(sdkPath, "utf8");
    }
  } catch (_) {}
  return "";
}

function createSplashWindow() {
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
  splashWindow.loadFile(path.join(__dirname, "splash.html")).catch(() => {});
  return splashWindow;
}

function createMainWindow(apiBaseUrl) {
  const iconPath = path.join(__dirname, "..", "assets", "icon.png");
  const preloadPath = path.join(__dirname, "preload.js");
  const browserSdkJs = getBrowserSdkSource();

  mainWindow = new BrowserWindow({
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

  // Open external http(s) links in OS default browser rather than spawning untrusted Electron windows
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url && !url.startsWith(apiBaseUrl) && /^https?:\/\//i.test(url)) {
      shell.openExternal(url).catch(() => {});
      return { action: "deny" };
    }
    return { action: "allow" };
  });

  // Guarantee `window.OmniRuntime` is attached even if the page has not yet loaded `/bridge/browser-sdk.js`
  if (browserSdkJs) {
    mainWindow.webContents.on("dom-ready", () => {
      mainWindow.webContents.executeJavaScript(browserSdkJs).catch(() => {});
    });
  }

  mainWindow.once("ready-to-show", () => {
    if (splashWindow && !splashWindow.isDestroyed()) {
      splashWindow.close();
      splashWindow = null;
    }
    if (!IS_SMOKE_TEST) {
      mainWindow.show();
      mainWindow.focus();
    }
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  return mainWindow;
}

async function runSmokeTestVerification(win, sup) {
  await win.loadURL(`${sup.apiBaseUrl}/`);
  const sdkJs = getBrowserSdkSource();
  if (sdkJs) {
    await win.webContents.executeJavaScript(sdkJs);
  }

  const probe = await win.webContents.executeJavaScript(`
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
  `);

  if (!probe.hasElectronAPI || probe.mode !== "electron" || !probe.runtimeInfo?.ok) {
    throw new Error(`Smoke test runtime verification failed: ${JSON.stringify(probe)}`);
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

async function requestGracefulQuit() {
  if (isQuitting) return;
  isQuitting = true;
  if (supervisor) {
    try {
      await supervisor.stop();
    } catch (_) {}
  }
  app.quit();
}

async function bootstrap() {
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

  supervisor = new BackendSupervisor({
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    userDataDir: app.isPackaged ? app.getPath("userData") : undefined,
  });

  registerIpcHandlers({
    app,
    ipcMain,
    dialog,
    shell,
    clipboard,
    Notification,
    supervisor,
    getMainWindow: () => mainWindow,
  });

  if (!IS_SMOKE_TEST) {
    setupTrayAndMenu({
      app,
      Menu,
      Tray,
      nativeImage,
      shell,
      supervisor,
      getMainWindow: () => mainWindow,
      onQuitRequested: requestGracefulQuit,
    });
  }

  try {
    await supervisor.start();
  } catch (err) {
    if (IS_SMOKE_TEST) {
      process.stderr.write(`OMNIMEDIA_SMOKE_ERROR=${err.message}\n`);
      await supervisor.stop().catch(() => {});
      app.exit(1);
      return;
    }
    dialog.showErrorBox(
      "声浪工坊本地引擎启动失败",
      `无法启动本地 Python FastAPI 服务，请运行 scripts/omnimedia.sh doctor 检查 Python 与依赖环境。\n\n错误详情：\n${err.message}`
    );
    await requestGracefulQuit();
    return;
  }

  const win = createMainWindow(supervisor.apiBaseUrl);

  if (IS_SMOKE_TEST) {
    try {
      await runSmokeTestVerification(win, supervisor);
    } catch (err) {
      process.stderr.write(`OMNIMEDIA_SMOKE_ERROR=${err.message}\n`);
      await supervisor.stop().catch(() => {});
      app.exit(1);
    }
    return;
  }

  await win.loadURL(`${supervisor.apiBaseUrl}/`);
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    requestGracefulQuit();
  }
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0 && supervisor && supervisor.apiBaseUrl) {
    const win = createMainWindow(supervisor.apiBaseUrl);
    win.loadURL(`${supervisor.apiBaseUrl}/`).catch(() => {});
  }
});

app.on("before-quit", (event) => {
  if (!isQuitting && supervisor && supervisor.state !== "stopped") {
    event.preventDefault();
    requestGracefulQuit();
  }
});

process.on("SIGINT", () => {
  requestGracefulQuit();
});
process.on("SIGTERM", () => {
  requestGracefulQuit();
});

bootstrap().catch((err) => {
  process.stderr.write(`[omnimedia-desktop] Fatal bootstrap error: ${err.stack || err.message}\n`);
  app.exit(1);
});
