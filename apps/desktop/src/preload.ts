/**
 * Sandboxed Electron Preload Script (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`).
 *
 * Exposes `window.electronAPI` safely via `contextBridge.exposeInMainWorld`.
 * Note: In Electron's sandboxed renderer, only built-in `require("electron")` is used here;
 * channel names are verified 1:1 against `@omnimedia/desktop-bridge` `IPC_CHANNELS` in unit tests.
 */

type PreloadIpcChannels = import("@omnimedia/desktop-bridge").IpcChannels;
type PreloadElectronBridgeAPI = import("@omnimedia/desktop-bridge").ElectronBridgeAPI;
type PreloadJianyingInstallParams =
  import("@omnimedia/desktop-bridge").JianyingInstallParams;
type PreloadSelectDirectoryOptions =
  import("@omnimedia/desktop-bridge").SelectDirectoryOptions;
type PreloadNotifyPayload = import("@omnimedia/desktop-bridge").NotifyPayload;

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { contextBridge, ipcRenderer } =
  require("electron") as typeof import("electron");

const CHANNELS: PreloadIpcChannels = Object.freeze({
  GET_RUNTIME_INFO: "omnimedia:get-runtime-info",
  GET_BACKEND_STATUS: "omnimedia:get-backend-status",
  RESTART_BACKEND: "omnimedia:restart-backend",
  INSTALL_JIANYING_DRAFT: "omnimedia:install-jianying-draft",
  DETECT_JIANYING_PATHS: "omnimedia:detect-jianying-paths",
  SELECT_DIRECTORY: "omnimedia:select-directory",
  REVEAL_IN_FOLDER: "omnimedia:reveal-in-folder",
  OPEN_EXTERNAL_URL: "omnimedia:open-external-url",
  OPEN_CREATOR_LOGIN: "omnimedia:open-creator-login",
  LIST_COOKIE_VAULT: "omnimedia:list-cookie-vault",
  READ_CLIPBOARD_URL: "omnimedia:read-clipboard-url",
  WRITE_CLIPBOARD_TEXT: "omnimedia:write-clipboard-text",
  SHOW_NOTIFICATION: "omnimedia:show-notification",
});

const electronAPI: PreloadElectronBridgeAPI = Object.freeze({
  isElectron: true as const,
  platform: process.platform,
  arch: process.arch,
  versions: Object.freeze({
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  }),

  getRuntimeInfo: () => ipcRenderer.invoke(CHANNELS.GET_RUNTIME_INFO),
  getBackendStatus: () => ipcRenderer.invoke(CHANNELS.GET_BACKEND_STATUS),
  restartBackend: () => ipcRenderer.invoke(CHANNELS.RESTART_BACKEND),

  installJianyingDraft: (payload?: PreloadJianyingInstallParams) =>
    ipcRenderer.invoke(CHANNELS.INSTALL_JIANYING_DRAFT, payload || {}),
  detectJianyingPaths: () => ipcRenderer.invoke(CHANNELS.DETECT_JIANYING_PATHS),
  selectDirectory: (options?: PreloadSelectDirectoryOptions) =>
    ipcRenderer.invoke(CHANNELS.SELECT_DIRECTORY, options || {}),

  revealInFolder: (targetPath: string) =>
    ipcRenderer.invoke(CHANNELS.REVEAL_IN_FOLDER, targetPath),
  openExternalUrl: (url: string) =>
    ipcRenderer.invoke(CHANNELS.OPEN_EXTERNAL_URL, url),

  openCreatorLogin: (platform: string, options?: Record<string, unknown>) =>
    ipcRenderer.invoke(CHANNELS.OPEN_CREATOR_LOGIN, {
      platform,
      ...(options || {}),
    }),
  listCookieVault: () => ipcRenderer.invoke(CHANNELS.LIST_COOKIE_VAULT),

  readClipboardUrl: () => ipcRenderer.invoke(CHANNELS.READ_CLIPBOARD_URL),
  writeClipboardText: (text: string) =>
    ipcRenderer.invoke(CHANNELS.WRITE_CLIPBOARD_TEXT, String(text || "")),

  notify: (payload?: PreloadNotifyPayload) =>
    ipcRenderer.invoke(CHANNELS.SHOW_NOTIFICATION, payload || {}),
});

contextBridge.exposeInMainWorld("electronAPI", electronAPI);
