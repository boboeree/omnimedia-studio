/**
 * @omnimedia/desktop-bridge — Shared Node/Electron constants, IPC contracts,
 * TypeScript interfaces, Creator platform login specs, and JianYing Pro / CapCut OS draft path resolvers.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

export const BRIDGE_VERSION = "3.0.0" as const;
export const APP_ID = "com.omnimedia.studio" as const;
export const PRODUCT_NAME = "OmniMedia Studio" as const;
export const PRODUCT_CN_NAME = "声浪工坊" as const;

export interface IpcChannels {
  readonly GET_RUNTIME_INFO: "omnimedia:get-runtime-info";
  readonly GET_BACKEND_STATUS: "omnimedia:get-backend-status";
  readonly RESTART_BACKEND: "omnimedia:restart-backend";
  readonly INSTALL_JIANYING_DRAFT: "omnimedia:install-jianying-draft";
  readonly DETECT_JIANYING_PATHS: "omnimedia:detect-jianying-paths";
  readonly SELECT_DIRECTORY: "omnimedia:select-directory";
  readonly REVEAL_IN_FOLDER: "omnimedia:reveal-in-folder";
  readonly OPEN_EXTERNAL_URL: "omnimedia:open-external-url";
  readonly OPEN_CREATOR_LOGIN: "omnimedia:open-creator-login";
  readonly LIST_COOKIE_VAULT: "omnimedia:list-cookie-vault";
  readonly READ_CLIPBOARD_URL: "omnimedia:read-clipboard-url";
  readonly WRITE_CLIPBOARD_TEXT: "omnimedia:write-clipboard-text";
  readonly SHOW_NOTIFICATION: "omnimedia:show-notification";
}

export type IpcChannelKey = keyof IpcChannels;
export type IpcChannelName = IpcChannels[IpcChannelKey];

export const IPC_CHANNELS: IpcChannels = Object.freeze({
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

export const JIANYING_PLACEHOLDER =
  "##_draftpath_placeholder_0E685133-18CE-45ED-8CB8-2904A212EC80_##";

export const JIANYING_PLACEHOLDER_REGEX =
  /##_draftpath_placeholder_[0-9A-Fa-f-]+_##/g;

export type CreatorPlatformKey =
  | "wechat_mp"
  | "douyin"
  | "xiaohongshu"
  | "bilibili"
  | "wechat_channels"
  | "kuaishou"
  | "youtube";

export interface CreatorPlatformSpec {
  readonly key: string;
  readonly name: string;
  readonly loginUrl: string;
  readonly domainHint: string;
}

export const CREATOR_PLATFORMS: Readonly<Record<CreatorPlatformKey, CreatorPlatformSpec>> =
  Object.freeze({
    wechat_mp: {
      key: "wechat_mp",
      name: "微信公众号",
      loginUrl: "https://mp.weixin.qq.com/",
      domainHint: "weixin.qq.com",
    },
    douyin: {
      key: "douyin",
      name: "抖音创作者服务平台",
      loginUrl: "https://creator.douyin.com/",
      domainHint: "douyin.com",
    },
    xiaohongshu: {
      key: "xiaohongshu",
      name: "小红书创作服务平台",
      loginUrl: "https://creator.xiaohongshu.com/",
      domainHint: "xiaohongshu.com",
    },
    bilibili: {
      key: "bilibili",
      name: "哔哩哔哩创作中心",
      loginUrl: "https://member.bilibili.com/",
      domainHint: "bilibili.com",
    },
    wechat_channels: {
      key: "wechat_channels",
      name: "微信视频号助手",
      loginUrl: "https://channels.weixin.qq.com/",
      domainHint: "weixin.qq.com",
    },
    kuaishou: {
      key: "kuaishou",
      name: "快手创作者服务平台",
      loginUrl: "https://cp.kuaishou.com/",
      domainHint: "kuaishou.com",
    },
    youtube: {
      key: "youtube",
      name: "YouTube Studio",
      loginUrl: "https://studio.youtube.com/",
      domainHint: "youtube.com",
    },
  });

export interface JianyingDraftCandidate {
  editor: string;
  label: string;
  path: string;
}

export interface InspectedJianyingDraftCandidate extends JianyingDraftCandidate {
  exists: boolean;
}

export interface JianyingResolveOptions {
  platform?: NodeJS.Platform | string;
  homeDir?: string;
  env?: NodeJS.ProcessEnv | Record<string, string | undefined>;
}

export interface JianyingEnvironment {
  platform: string;
  primary_path: string;
  active_draft_root: string;
  detected_existing: boolean;
  matched_editor: string;
  candidates: InspectedJianyingDraftCandidate[];
}

export type OmniRuntimeMode = "electron" | "web";

export interface OmniRuntimeBadge {
  mode: OmniRuntimeMode;
  isElectron: boolean;
  icon: string;
  label: string;
}

export interface OmniRuntimeCapabilities {
  directJianyingInstall: boolean;
  nativeFolderReveal: boolean;
  builtinCreatorCookieLogin: boolean;
  clipboardShareMonitor: boolean;
  nativeNotifications: boolean;
}

export interface JianyingInstallParams {
  zipUrl?: string;
  zipPath?: string;
  projectTitle?: string;
  targetRoot?: string;
}

export interface JianyingInstallResult {
  ok?: boolean;
  mode?: OmniRuntimeMode;
  fallback?: boolean;
  action?: string;
  downloadUrl?: string;
  projectTitle?: string;
  installed_dir?: string;
  draft_root?: string;
  folder_name?: string;
  draft_content_path?: string;
  draft_meta_path?: string | null;
  tracks_count?: number;
  duration_us?: number;
  replaced_placeholders?: number;
  error?: string;
}

export interface RevealFileResult {
  ok: boolean;
  mode?: OmniRuntimeMode;
  fallback?: boolean;
  action?: string;
  target?: string;
  path?: string;
  externalUrl?: string;
  error?: string;
}

export interface OpenCreatorLoginResult {
  ok: boolean;
  mode?: OmniRuntimeMode;
  fallback?: boolean;
  platform: string;
  cookie_count?: number;
  playwright_state_path?: string;
  netscape_cookies_path?: string;
  storage_cookie_path?: string | null;
  updated_at?: string;
  reason?: string;
  error?: string;
  dispatched?: boolean;
  event?: string;
}

export interface ClipboardReadResult {
  ok: boolean;
  mode?: OmniRuntimeMode;
  fallback?: boolean;
  rawText: string;
  url: string;
  error?: string;
}

export interface NotifyPayload {
  title?: string;
  body?: string;
  type?: string;
}

export interface NotifyResult {
  ok: boolean;
  mode?: OmniRuntimeMode;
  fallback?: boolean;
  delivered?: boolean;
  reason?: string;
  channel?: string;
  title?: string;
  body?: string;
}

export interface SelectDirectoryOptions {
  title?: string;
  defaultPath?: string;
}

export interface SelectDirectoryResult {
  ok: boolean;
  mode?: OmniRuntimeMode;
  fallback?: boolean;
  canceled: boolean;
  path?: string;
}

export interface CookieVaultSummaryItem {
  platform: string;
  name: string;
  loginUrl: string;
  hasPlaywrightState: boolean;
  hasNetscapeCookiesTxt: boolean;
  cookieCount: number;
  updatedAt: string | null;
  playwrightStatePath: string;
  netscapeCookiesPath: string;
}

export interface CookieVaultListResult {
  ok: boolean;
  mode?: OmniRuntimeMode;
  fallback?: boolean;
  dataCookiesDir?: string;
  items: CookieVaultSummaryItem[];
}

export interface OmniRuntimeInfo {
  ok?: boolean;
  mode: OmniRuntimeMode;
  isElectron: boolean;
  appName?: string;
  appCnName?: string;
  appId?: string;
  appVersion?: string;
  bridgeVersion?: string;
  isPackaged?: boolean;
  platform: string;
  arch: string;
  electronVersion: string | null | undefined;
  chromeVersion?: string;
  nodeVersion?: string;
  apiBaseUrl: string;
  userDataDir?: string;
  storageDir?: string;
  dataCookiesDir?: string;
  jianyingDraftRoot: string;
  jianyingDetected?: boolean;
  jianying?: Partial<JianyingEnvironment> & {
    active_draft_root?: string | null;
    detected_existing?: boolean;
  };
  capabilities: OmniRuntimeCapabilities;
  backend?: Record<string, unknown> | null;
  serverDesktopInfo?: Record<string, unknown> | null;
}

export interface ElectronBridgeAPI {
  readonly isElectron: true;
  readonly platform?: string;
  readonly arch?: string;
  readonly versions?: Readonly<{
    electron?: string;
    chrome?: string;
    node?: string;
  }>;
  getRuntimeInfo(): Promise<OmniRuntimeInfo>;
  getBackendStatus(): Promise<Record<string, unknown>>;
  restartBackend(): Promise<Record<string, unknown>>;
  installJianyingDraft(payload?: JianyingInstallParams): Promise<JianyingInstallResult>;
  detectJianyingPaths(): Promise<{ ok: boolean } & JianyingEnvironment>;
  selectDirectory(options?: SelectDirectoryOptions): Promise<SelectDirectoryResult>;
  revealInFolder(targetPath: string): Promise<RevealFileResult>;
  openExternalUrl(url: string): Promise<{ ok: boolean; url?: string; error?: string }>;
  openCreatorLogin(
    platform: string,
    options?: Record<string, unknown>
  ): Promise<OpenCreatorLoginResult>;
  listCookieVault(): Promise<CookieVaultListResult>;
  readClipboardUrl(): Promise<ClipboardReadResult | string>;
  writeClipboardText(text: string): Promise<{ ok: boolean }>;
  notify(payload?: NotifyPayload): Promise<NotifyResult>;
}

export interface OmniRuntimeSDK {
  readonly __initialized: true;
  readonly version: string;
  isElectron(): boolean;
  isWeb(): boolean;
  getMode(): OmniRuntimeMode;
  getBadge(): OmniRuntimeBadge;
  getInfo(): Promise<OmniRuntimeInfo>;
  installJianyingDraft(params?: JianyingInstallParams): Promise<JianyingInstallResult>;
  revealFile(filePathOrUrl: string): Promise<RevealFileResult>;
  revealInFolder(filePathOrUrl: string): Promise<RevealFileResult>;
  openCreatorLogin(
    platform: string,
    options?: Record<string, unknown>
  ): Promise<OpenCreatorLoginResult>;
  readClipboardUrl(): Promise<string>;
  readClipboardDetail(): Promise<ClipboardReadResult>;
  notify(title: string, body?: string, options?: NotifyPayload): Promise<NotifyResult>;
  selectDirectory(options?: SelectDirectoryOptions): Promise<SelectDirectoryResult>;
  detectJianyingPaths(): Promise<Record<string, unknown>>;
  listCookieVault(): Promise<CookieVaultListResult>;
  getBackendStatus(): Promise<Record<string, unknown>>;
  extractShareUrl(rawText: string): string;
}

/**
 * Resolve ordered candidate directories for JianYing Pro & CapCut Desktop drafts across macOS, Windows, and Linux.
 */
export function resolveJianyingDraftCandidates(
  options: JianyingResolveOptions = {}
): JianyingDraftCandidate[] {
  const platform = options.platform || process.platform;
  const homeDir = options.homeDir || os.homedir();
  const env = options.env || process.env;
  const candidates: JianyingDraftCandidate[] = [];

  if (env && env.OMNIMEDIA_JIANYING_DRAFT_DIR) {
    candidates.push({
      editor: "custom",
      label: "环境变量自定义草稿目录 (OMNIMEDIA_JIANYING_DRAFT_DIR)",
      path: path.resolve(env.OMNIMEDIA_JIANYING_DRAFT_DIR),
    });
  }

  if (platform === "darwin") {
    candidates.push(
      {
        editor: "jianying_pro",
        label: "剪映专业版 macOS 默认草稿目录",
        path: path.join(
          homeDir,
          "Movies",
          "JianyingPro",
          "User Data",
          "Projects",
          "com.lveditor.draft"
        ),
      },
      {
        editor: "jianying_pro_mas",
        label: "剪映专业版 macOS App Store 沙盒目录",
        path: path.join(
          homeDir,
          "Library",
          "Containers",
          "com.lemon.lvpro",
          "Data",
          "Movies",
          "JianyingPro",
          "User Data",
          "Projects",
          "com.lveditor.draft"
        ),
      },
      {
        editor: "capcut",
        label: "CapCut macOS 默认草稿目录",
        path: path.join(
          homeDir,
          "Movies",
          "CapCut",
          "User Data",
          "Projects",
          "com.lveditor.draft"
        ),
      }
    );
  } else if (platform === "win32") {
    const localAppData =
      (env && env.LOCALAPPDATA) || path.win32.join(homeDir, "AppData", "Local");
    candidates.push(
      {
        editor: "jianying_pro",
        label: "剪映专业版 Windows 默认草稿目录",
        path: path.win32.join(
          localAppData,
          "JianyingPro",
          "User Data",
          "Projects",
          "com.lveditor.draft"
        ),
      },
      {
        editor: "capcut",
        label: "CapCut Windows 默认草稿目录",
        path: path.win32.join(
          localAppData,
          "CapCut",
          "User Data",
          "Projects",
          "com.lveditor.draft"
        ),
      }
    );
  } else {
    candidates.push(
      {
        editor: "jianying_linux_fallback",
        label: "Linux 剪映草稿同步目录",
        path: path.join(homeDir, "JianyingPro", "Drafts"),
      },
      {
        editor: "capcut_linux_fallback",
        label: "Linux CapCut 草稿同步目录",
        path: path.join(homeDir, "CapCut", "Drafts"),
      }
    );
  }

  return candidates;
}

/**
 * Inspect candidate directories on disk and select the active JianYing draft directory.
 */
export function detectJianyingDraftEnvironment(
  options: JianyingResolveOptions = {}
): JianyingEnvironment {
  const platform = String(options.platform || process.platform);
  const rawCandidates = resolveJianyingDraftCandidates(options);
  const inspected: InspectedJianyingDraftCandidate[] = rawCandidates.map((item) => {
    let exists = false;
    try {
      exists = fs.existsSync(item.path) && fs.statSync(item.path).isDirectory();
    } catch {
      exists = false;
    }
    return { ...item, exists };
  });

  const existing = inspected.find((c) => c.exists);
  const primary = inspected[0]
    ? inspected[0].path
    : path.join(os.homedir(), "JianyingPro", "Drafts");

  return {
    platform,
    primary_path: primary,
    active_draft_root: existing ? existing.path : primary,
    detected_existing: Boolean(existing),
    matched_editor: existing ? existing.editor : inspected[0]?.editor || "fallback",
    candidates: inspected,
  };
}

/**
 * Resolve the best default JianYing Pro draft root path for the given OS.
 */
export function resolveDefaultJianyingDraftRoot(
  options: JianyingResolveOptions = {}
): string {
  return detectJianyingDraftEnvironment(options).active_draft_root;
}

/**
 * Extract the first valid http(s) URL from messy social share copy-paste text
 * (e.g. Douyin / Xiaohongshu / Bilibili / Kuaishou share command strings).
 */
export function extractUrlFromClipboardText(rawText: string | null | undefined): string {
  const text = String(rawText || "").trim();
  if (!text) return "";
  const match = text.match(/https?:\/\/[^\s"'<>]+/i);
  if (!match) return "";
  return match[0].replace(/[.,;!?，。；！？、)】》\]>]+$/u, "");
}

/**
 * Return absolute filesystem path to the compiled universal browser IIFE SDK (`dist/browser-sdk.js`).
 */
export function getBrowserSdkPath(): string {
  const inSameDir = path.join(__dirname, "browser-sdk.js");
  if (fs.existsSync(inSameDir)) {
    return inSameDir;
  }
  return path.resolve(__dirname, "..", "dist", "browser-sdk.js");
}

/**
 * Create an isolated `OmniRuntimeSDK` instance bound to a given window/mock host object.
 */
export function createOmniRuntime(win?: unknown): OmniRuntimeSDK {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const sdkModule = require(getBrowserSdkPath()) as {
    createOmniRuntime: (hostWin?: unknown) => OmniRuntimeSDK;
  };
  return sdkModule.createOmniRuntime(win);
}
