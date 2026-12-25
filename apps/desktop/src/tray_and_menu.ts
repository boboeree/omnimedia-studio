/**
 * Native Application Menu & System Tray for OmniMedia Studio (声浪工坊).
 */

import * as fs from "node:fs";
import * as path from "node:path";
import type {
  App,
  BrowserWindow,
  Menu as ElectronMenu,
  MenuItemConstructorOptions,
  nativeImage as ElectronNativeImage,
  Shell,
  Tray as ElectronTray,
} from "electron";
import bridge from "./bridge_loader";
import type { BackendSupervisor } from "./backend_supervisor";

export interface TrayAndMenuContext {
  app: App;
  Menu: typeof ElectronMenu;
  Tray?: typeof ElectronTray;
  nativeImage?: typeof ElectronNativeImage;
  shell: Shell;
  supervisor?: BackendSupervisor | null;
  getMainWindow?: () => BrowserWindow | null;
  onQuitRequested?: () => void | Promise<void>;
}

export function setupTrayAndMenu(context: TrayAndMenuContext): {
  tray: ElectronTray | null;
} {
  const {
    app,
    Menu,
    Tray,
    nativeImage,
    shell,
    supervisor,
    getMainWindow,
    onQuitRequested,
  } = context;

  const isMac = process.platform === "darwin";

  function focusMainWindow(hashRoute = ""): void {
    const win = typeof getMainWindow === "function" ? getMainWindow() : null;
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    if (hashRoute) {
      win.webContents
        .executeJavaScript(
          `window.location.hash = ${JSON.stringify(hashRoute)};`
        )
        .catch(() => {});
    }
  }

  function openStorageDirectory(): void {
    const baseDir =
      supervisor && supervisor.isPackaged && supervisor.userDataDir
        ? supervisor.userDataDir
        : (supervisor && supervisor.repoRoot) || path.resolve(__dirname, "../../..");
    const storagePath = path.join(baseDir, "storage");
    fs.mkdirSync(storagePath, { recursive: true });
    void shell.openPath(storagePath);
  }

  function openJianyingDraftDirectory(): void {
    const envInfo = bridge.detectJianyingDraftEnvironment();
    const targetDir = envInfo.active_draft_root;
    fs.mkdirSync(targetDir, { recursive: true });
    void shell.openPath(targetDir);
  }

  const macAppMenu: MenuItemConstructorOptions[] = isMac
    ? [
        {
          label: app.name,
          submenu: [
            { role: "about", label: "关于 声浪工坊 OmniMedia Studio" },
            { type: "separator" },
            { role: "services" },
            { type: "separator" },
            { role: "hide" },
            { role: "hideOthers" },
            { role: "unhide" },
            { type: "separator" },
            {
              label: "退出声浪工坊",
              accelerator: "CmdOrCtrl+Q",
              click: () => {
                if (onQuitRequested) void onQuitRequested();
              },
            },
          ],
        },
      ]
    : [];

  const nonMacQuitItems: MenuItemConstructorOptions[] = !isMac
    ? [
        { type: "separator" },
        {
          label: "退出声浪工坊",
          accelerator: "CmdOrCtrl+Q",
          click: () => {
            if (onQuitRequested) void onQuitRequested();
          },
        },
      ]
    : [];

  const menuTemplate: MenuItemConstructorOptions[] = [
    ...macAppMenu,
    {
      label: "工作台",
      submenu: [
        {
          label: "打开主控台",
          accelerator: "CmdOrCtrl+1",
          click: () => focusMainWindow(""),
        },
        {
          label: "视频与 B-Roll 素材库",
          accelerator: "CmdOrCtrl+2",
          click: () => focusMainWindow("#harvester"),
        },
        {
          label: "打开本地素材与导出目录 (storage/)",
          click: () => openStorageDirectory(),
        },
        {
          label: "打开本地剪映专业版草稿根目录",
          click: () => openJianyingDraftDirectory(),
        },
        { type: "separator" },
        {
          label: "重启本地 FastAPI 引擎",
          click: () => {
            if (supervisor) {
              void supervisor.restart().then(() => {
                const win =
                  typeof getMainWindow === "function" ? getMainWindow() : null;
                if (win && !win.isDestroyed() && supervisor.apiBaseUrl) {
                  void win.loadURL(`${supervisor.apiBaseUrl}/`);
                }
              });
            }
          },
        },
        ...nonMacQuitItems,
      ],
    },
    {
      label: "编辑",
      submenu: [
        { role: "undo", label: "撤销" },
        { role: "redo", label: "重做" },
        { type: "separator" },
        { role: "cut", label: "剪切" },
        { role: "copy", label: "复制" },
        { role: "paste", label: "粘贴" },
        { role: "selectAll", label: "全选" },
      ],
    },
    {
      label: "视图",
      submenu: [
        { role: "reload", label: "刷新页面" },
        { role: "forceReload", label: "强制刷新" },
        { role: "toggleDevTools", label: "开发者调试工具" },
        { type: "separator" },
        { role: "resetZoom", label: "实际大小" },
        { role: "zoomIn", label: "放大" },
        { role: "zoomOut", label: "缩小" },
        { type: "separator" },
        { role: "togglefullscreen", label: "切换全屏" },
      ],
    },
  ];

  try {
    const appMenu = Menu.buildFromTemplate(menuTemplate);
    Menu.setApplicationMenu(appMenu);
  } catch {
    // Ignore menu setup issues in headless environments
  }

  let tray: ElectronTray | null = null;
  const trayIconPath = path.join(__dirname, "..", "assets", "tray-icon.png");
  if (Tray && nativeImage && fs.existsSync(trayIconPath)) {
    try {
      const iconImg = nativeImage.createFromPath(trayIconPath);
      tray = new Tray(iconImg);
      tray.setToolTip("声浪工坊 OmniMedia Studio v3.0");
      const trayMenu = Menu.buildFromTemplate([
        {
          label: "显示声浪工坊工作台",
          click: () => focusMainWindow(),
        },
        {
          label: "打开本地导出与素材目录",
          click: () => openStorageDirectory(),
        },
        {
          label: "打开本地剪映草稿目录",
          click: () => openJianyingDraftDirectory(),
        },
        { type: "separator" },
        {
          label: "重启后台 Python 引擎",
          click: () => {
            if (supervisor) void supervisor.restart();
          },
        },
        { type: "separator" },
        {
          label: "退出声浪工坊",
          click: () => {
            if (onQuitRequested) void onQuitRequested();
          },
        },
      ]);
      tray.setContextMenu(trayMenu);
      tray.on("click", () => focusMainWindow());
    } catch {
      tray = null;
    }
  }

  return { tray };
}
