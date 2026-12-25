"use strict";

/**
 * @omnimedia/desktop-bridge — Shared Node/Electron constants, IPC contracts,
 * Creator platform login specs, and JianYing Pro / CapCut OS draft path resolvers.
 */

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const BRIDGE_VERSION = "3.0.0";
const APP_ID = "com.omnimedia.studio";
const PRODUCT_NAME = "OmniMedia Studio";
const PRODUCT_CN_NAME = "声浪工坊";

const IPC_CHANNELS = Object.freeze({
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

const JIANYING_PLACEHOLDER =
  "##_draftpath_placeholder_0E685133-18CE-45ED-8CB8-2904A212EC80_##";

const JIANYING_PLACEHOLDER_REGEX =
  /##_draftpath_placeholder_[0-9A-Fa-f-]+_##/g;

const CREATOR_PLATFORMS = Object.freeze({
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

/**
 * Resolve ordered candidate directories for JianYing Pro & CapCut Desktop drafts across macOS, Windows, and Linux.
 */
function resolveJianyingDraftCandidates(options = {}) {
  const platform = options.platform || process.platform;
  const homeDir = options.homeDir || os.homedir();
  const env = options.env || process.env;
  const candidates = [];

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
function detectJianyingDraftEnvironment(options = {}) {
  const platform = options.platform || process.platform;
  const rawCandidates = resolveJianyingDraftCandidates(options);
  const inspected = rawCandidates.map((item) => {
    let exists = false;
    try {
      exists = fs.existsSync(item.path) && fs.statSync(item.path).isDirectory();
    } catch (_) {
      exists = false;
    }
    return { ...item, exists };
  });

  const existing = inspected.find((c) => c.exists);
  const primary = inspected[0] ? inspected[0].path : path.join(os.homedir(), "JianyingPro", "Drafts");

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
function resolveDefaultJianyingDraftRoot(options = {}) {
  return detectJianyingDraftEnvironment(options).active_draft_root;
}

/**
 * Extract the first valid http(s) URL from messy social share copy-paste text
 * (e.g. Douyin / Xiaohongshu / Bilibili / Kuaishou share command strings).
 */
function extractUrlFromClipboardText(rawText) {
  const text = String(rawText || "").trim();
  if (!text) return "";
  const match = text.match(/https?:\/\/[^\s"'<>]+/i);
  if (!match) return "";
  return match[0].replace(/[.,;!?，。；！？、)】》\]>]+$/u, "");
}

/**
 * Return absolute filesystem path to the universal browser IIFE SDK (`browser-sdk.js`).
 */
function getBrowserSdkPath() {
  return path.join(__dirname, "browser-sdk.js");
}

module.exports = {
  BRIDGE_VERSION,
  APP_ID,
  PRODUCT_NAME,
  PRODUCT_CN_NAME,
  IPC_CHANNELS,
  JIANYING_PLACEHOLDER,
  JIANYING_PLACEHOLDER_REGEX,
  CREATOR_PLATFORMS,
  resolveJianyingDraftCandidates,
  detectJianyingDraftEnvironment,
  resolveDefaultJianyingDraftRoot,
  extractUrlFromClipboardText,
  getBrowserSdkPath,
};
