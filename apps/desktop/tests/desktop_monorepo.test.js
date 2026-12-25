"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const REPO_ROOT = path.resolve(__dirname, "../../..");
const DESKTOP_ROOT = path.resolve(__dirname, "..");

const bridge = require("../../../packages/desktop-bridge/dist/index.js");
const { createOmniRuntime } = bridge;
const {
  BackendSupervisor,
  fetchHealthJson,
} = require("../dist/backend_supervisor.js");
const { installJianyingDraft } = require("../dist/jianying_installer.js");
const {
  serializePlaywrightState,
  serializeNetscapeCookiesTxt,
  persistPlatformCookies,
  listSavedPlatformCookies,
} = require("../dist/cookie_vault.js");

function readPngDimensions(pngPath) {
  const buf = fs.readFileSync(pngPath);
  // PNG signature (8 bytes) + IHDR length (4 bytes) + "IHDR" (4 bytes) + width (4B BE) + height (4B BE)
  assert.equal(buf.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", "Expected valid PNG header");
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return { width, height };
}

test("1. Monorepo workspace structure, TypeScript build outputs, desktop icons, preload IPC parity & electron-builder.yml mapping", () => {
  const rootPkg = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, "package.json"), "utf8")
  );
  assert.ok(Array.isArray(rootPkg.workspaces), "Expected root package.json workspaces array");
  assert.ok(rootPkg.workspaces.includes("apps/desktop"), "Expected apps/desktop in workspaces");
  assert.ok(
    rootPkg.workspaces.includes("packages/desktop-bridge"),
    "Expected packages/desktop-bridge in workspaces"
  );

  for (const scriptName of [
    "dev:web",
    "dev:desktop",
    "test:py",
    "test:desktop",
    "pack:desktop",
    "dist:linux",
    "dist:mac",
    "dist:win",
    "doctor",
  ]) {
    assert.ok(
      typeof rootPkg.scripts[scriptName] === "string" && rootPkg.scripts[scriptName].length > 0,
      `Missing root package.json script: ${scriptName}`
    );
  }

  assert.ok(fs.existsSync(path.join(REPO_ROOT, "pnpm-workspace.yaml")));
  assert.ok(fs.existsSync(path.join(REPO_ROOT, "pyproject.toml")));
  assert.ok(fs.existsSync(path.join(REPO_ROOT, "Makefile")));
  assert.ok(fs.existsSync(path.join(REPO_ROOT, "scripts", "omnimedia.sh")));
  assert.ok(fs.existsSync(path.join(REPO_ROOT, "scripts", "generate_desktop_icons.py")));

  // Verify TypeScript sources & compiled dist outputs for desktop-bridge and desktop
  assert.ok(
    fs.existsSync(path.join(REPO_ROOT, "packages", "desktop-bridge", "dist", "index.d.ts")),
    "Expected compiled packages/desktop-bridge/dist/index.d.ts"
  );
  assert.ok(
    fs.existsSync(bridge.getBrowserSdkPath()),
    "Expected compiled packages/desktop-bridge/dist/browser-sdk.js"
  );
  assert.ok(
    fs.existsSync(path.join(DESKTOP_ROOT, "dist", "main.js")),
    "Expected compiled apps/desktop/dist/main.js"
  );
  assert.ok(
    fs.existsSync(path.join(DESKTOP_ROOT, "dist", "preload.js")),
    "Expected compiled apps/desktop/dist/preload.js"
  );

  // Verify generated Editorial Broadcast PNG icons & exact pixel dimensions
  const icon512 = path.join(DESKTOP_ROOT, "assets", "icon.png");
  const icon256 = path.join(DESKTOP_ROOT, "assets", "icon-256.png");
  const tray32 = path.join(DESKTOP_ROOT, "assets", "tray-icon.png");
  assert.ok(fs.existsSync(icon512), "Expected apps/desktop/assets/icon.png");
  assert.ok(fs.existsSync(icon256), "Expected apps/desktop/assets/icon-256.png");
  assert.ok(fs.existsSync(tray32), "Expected apps/desktop/assets/tray-icon.png");
  assert.deepEqual(readPngDimensions(icon512), { width: 512, height: 512 });
  assert.deepEqual(readPngDimensions(icon256), { width: 256, height: 256 });
  assert.deepEqual(readPngDimensions(tray32), { width: 32, height: 32 });

  // Verify electron-builder.yml full-stack resource mappings
  const builderYml = fs.readFileSync(
    path.join(DESKTOP_ROOT, "electron-builder.yml"),
    "utf8"
  );
  assert.match(builderYml, /appId:\s*com\.omnimedia\.studio/);
  assert.match(builderYml, /productName:\s*OmniMedia Studio/);
  assert.match(builderYml, /output:\s*\.\.\/\.\.\/release/);
  assert.match(builderYml, /dist\/\*\*\/\*/);
  assert.match(builderYml, /src\/splash\.html/);
  assert.match(builderYml, /from:\s*\.\.\/\.\.\/apps\/web\/dist[\s\S]*?to:\s*web/);
  assert.match(builderYml, /from:\s*\.\.\/\.\.\/apps\/api[\s\S]*?to:\s*backend\/apps\/api/);
  assert.match(builderYml, /from:\s*\.\.\/\.\.\/packages[\s\S]*?to:\s*backend\/packages/);
  assert.match(builderYml, /from:\s*\.\.\/\.\.\/industry[\s\S]*?to:\s*backend\/industry/);
  assert.match(builderYml, /AppImage/);
  assert.match(builderYml, /dmg/);
  assert.match(builderYml, /nsis/);

  // Verify 100% IPC channel parity between packages/desktop-bridge and preload.ts / dist/preload.js
  const preloadTsSrc = fs.readFileSync(
    path.join(DESKTOP_ROOT, "src", "preload.ts"),
    "utf8"
  );
  const preloadDistSrc = fs.readFileSync(
    path.join(DESKTOP_ROOT, "dist", "preload.js"),
    "utf8"
  );
  for (const [key, channelValue] of Object.entries(bridge.IPC_CHANNELS)) {
    assert.ok(
      preloadTsSrc.includes(`"${channelValue}"`),
      `src/preload.ts missing IPC channel ${key} -> "${channelValue}"`
    );
    assert.ok(
      preloadDistSrc.includes(`"${channelValue}"`),
      `dist/preload.js missing IPC channel ${key} -> "${channelValue}"`
    );
  }

  // Verify cross-OS JianYing draft path resolvers
  const macPaths = bridge.resolveJianyingDraftCandidates({
    platform: "darwin",
    homeDir: "/Users/creator",
    env: {},
  });
  assert.equal(
    macPaths[0].path,
    "/Users/creator/Movies/JianyingPro/User Data/Projects/com.lveditor.draft"
  );

  const winPaths = bridge.resolveJianyingDraftCandidates({
    platform: "win32",
    homeDir: "C:\\Users\\creator",
    env: { LOCALAPPDATA: "C:\\Users\\creator\\AppData\\Local" },
  });
  assert.equal(
    winPaths[0].path,
    "C:\\Users\\creator\\AppData\\Local\\JianyingPro\\User Data\\Projects\\com.lveditor.draft"
  );

  const linuxPaths = bridge.resolveJianyingDraftCandidates({
    platform: "linux",
    homeDir: "/home/creator",
    env: {},
  });
  assert.equal(linuxPaths[0].path, "/home/creator/JianyingPro/Drafts");
});

test("2. BackendSupervisor dynamic port spawn, /api/system/health readiness, external attach & zero-orphan teardown", async () => {
  const supervisor = new BackendSupervisor({
    isPackaged: false,
    repoRoot: REPO_ROOT,
    port: 0,
    startupTimeoutMs: 25000,
    externalApiUrl: "",
  });

  let spawnedPid = null;
  try {
    const status = await supervisor.start();
    assert.equal(status.mode, "managed");
    assert.equal(status.state, "ready");
    assert.ok(status.port > 1024, `Expected dynamic port > 1024, got ${status.port}`);
    assert.ok(status.pid > 0, "Expected running child PID");
    spawnedPid = status.pid;

    const health = await fetchHealthJson(`${status.apiBaseUrl}/api/system/health`);
    assert.equal(health.ok, true);
    assert.equal(health.status, "ok");

    const diag = supervisor.getDiagnostics(50);
    assert.ok(diag.recentLogs.length > 0, "Expected supervisor ring buffer logs");

    // Verify external attach mode (`OMNIMEDIA_API_URL`) against the live FastAPI endpoint
    const attached = new BackendSupervisor({
      externalApiUrl: status.apiBaseUrl,
    });
    const attachedStatus = await attached.start();
    assert.equal(attachedStatus.mode, "external");
    assert.equal(attachedStatus.state, "ready");
    assert.equal(attachedStatus.pid, null);
    await attached.stop();
  } finally {
    await supervisor.stop();
  }

  assert.equal(supervisor.getStatus().state, "stopped");

  // Confirm child process was cleanly terminated (zero orphan processes)
  if (spawnedPid) {
    let alive = true;
    try {
      process.kill(spawnedPid, 0);
    } catch (err) {
      if (err.code === "ESRCH") alive = false;
    }
    assert.equal(alive, false, `Expected FastAPI child PID ${spawnedPid} to be terminated`);
  }
});

test("3. JianYingInstaller extracts real JianYing .zip and rewrites ##_draftpath_placeholder_..._##", async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "omnimedia_jy_test_"));
  try {
    const zipBuildDir = path.join(tmpRoot, "build_src", "声浪混剪工程_raw");
    fs.mkdirSync(path.join(zipBuildDir, "materials", "videos"), { recursive: true });
    fs.mkdirSync(path.join(zipBuildDir, "materials", "audios"), { recursive: true });

    fs.writeFileSync(path.join(zipBuildDir, "materials", "videos", "scene_01.mp4"), "fake-mp4-bytes");
    fs.writeFileSync(path.join(zipBuildDir, "materials", "audios", "vo_01.mp3"), "fake-mp3-bytes");

    const draftContent = {
      id: "DRAFT-TEST-001",
      duration: 12500000,
      materials: {
        videos: [
          {
            id: "VID-1",
            path: "##_draftpath_placeholder_0E685133-18CE-45ED-8CB8-2904A212EC80_##/materials/videos/scene_01.mp4",
          },
        ],
        audios: [
          {
            id: "AUD-1",
            path: "##_draftpath_placeholder_11223344-5566-7788-99AA-BBCCDDEEFF00_##/materials/audios/vo_01.mp3",
          },
        ],
      },
      tracks: [{ type: "video" }, { type: "audio" }, { type: "text" }],
    };

    const draftMeta = {
      draft_name: "AI声浪混剪测试",
      draft_cover: "##_draftpath_placeholder_0E685133-18CE-45ED-8CB8-2904A212EC80_##/draft_cover.png",
      draft_fold_path: "",
      draft_root_path: "",
    };

    fs.writeFileSync(
      path.join(zipBuildDir, "draft_content.json"),
      JSON.stringify(draftContent, null, 2),
      "utf8"
    );
    fs.writeFileSync(
      path.join(zipBuildDir, "draft_meta_info.json"),
      JSON.stringify(draftMeta, null, 2),
      "utf8"
    );

    const zipPath = path.join(tmpRoot, "exported_draft.zip");
    execFileSync(
      "python3",
      [
        "-c",
        `
import os, sys, zipfile
src_root, out_zip = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(out_zip, "w", zipfile.ZIP_DEFLATED) as zf:
    for root, _, files in os.walk(src_root):
        for f in files:
            full = os.path.join(root, f)
            rel = os.path.relpath(full, os.path.dirname(src_root))
            zf.write(full, rel)
`,
        zipBuildDir,
        zipPath,
      ],
      { stdio: "ignore" }
    );

    const targetDraftRoot = path.join(tmpRoot, "com.lveditor.draft");
    const result = await installJianyingDraft({
      zipPath,
      projectTitle: "AI声浪混剪测试",
      targetRoot: targetDraftRoot,
    });

    assert.equal(result.ok, true);
    assert.equal(result.tracks_count, 3);
    assert.equal(result.replaced_placeholders, 3);
    assert.ok(result.installed_dir.startsWith(targetDraftRoot));
    assert.ok(fs.existsSync(result.draft_content_path));

    const rewrittenRaw = fs.readFileSync(result.draft_content_path, "utf8");
    assert.equal(
      rewrittenRaw.includes("##_draftpath_placeholder_"),
      false,
      "Expected all ##_draftpath_placeholder_..._## tokens to be rewritten"
    );

    const rewrittenObj = JSON.parse(rewrittenRaw);
    const resolvedVideoPath = rewrittenObj.materials.videos[0].path;
    const resolvedAudioPath = rewrittenObj.materials.audios[0].path;
    assert.ok(fs.existsSync(resolvedVideoPath), `Expected extracted material at ${resolvedVideoPath}`);
    assert.ok(fs.existsSync(resolvedAudioPath), `Expected extracted audio at ${resolvedAudioPath}`);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("4. CookieVault serializes Playwright storage_state.json and Netscape yt-dlp cookies.txt", () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "omnimedia_cookies_test_"));
  try {
    const sampleElectronCookies = [
      {
        name: "sessionid",
        value: "abc123xyz",
        domain: ".douyin.com",
        path: "/",
        secure: true,
        httpOnly: true,
        expirationDate: 1893456000.75,
        sameSite: "no_restriction",
        session: false,
      },
      {
        name: "csrf_token",
        value: "tok_9988",
        domain: "creator.douyin.com",
        path: "/",
        secure: false,
        httpOnly: false,
        sameSite: "strict",
        session: true,
      },
    ];

    const pwState = serializePlaywrightState(sampleElectronCookies);
    assert.equal(pwState.cookies.length, 2);
    assert.deepEqual(pwState.origins, []);
    assert.equal(pwState.cookies[0].sameSite, "None");
    assert.equal(pwState.cookies[0].expires, 1893456000.75);
    assert.equal(pwState.cookies[1].sameSite, "Strict");
    assert.equal(pwState.cookies[1].expires, -1);

    const netscapeTxt = serializeNetscapeCookiesTxt(sampleElectronCookies);
    assert.ok(netscapeTxt.startsWith("# Netscape HTTP Cookie File\n"));
    const dataLines = netscapeTxt
      .split("\n")
      .filter((ln) => ln.trim().length > 0 && !ln.startsWith("#"));
    assert.equal(dataLines.length, 2);

    const cols0 = dataLines[0].split("\t");
    assert.equal(cols0.length, 7);
    assert.deepEqual(cols0, [
      ".douyin.com",
      "TRUE",
      "/",
      "TRUE",
      "1893456000",
      "sessionid",
      "abc123xyz",
    ]);

    const cols1 = dataLines[1].split("\t");
    assert.deepEqual(cols1, [
      "creator.douyin.com",
      "FALSE",
      "/",
      "FALSE",
      "0",
      "csrf_token",
      "tok_9988",
    ]);

    const dataCookiesDir = path.join(tmpRoot, "data", "cookies");
    const storageCookiesDir = path.join(tmpRoot, "storage", "cookies");
    const saved = persistPlatformCookies({
      platform: "douyin",
      cookies: sampleElectronCookies,
      dataCookiesDir,
      storageCookiesDir,
    });

    assert.equal(saved.ok, true);
    assert.equal(saved.cookie_count, 2);
    assert.ok(fs.existsSync(saved.playwright_state_path));
    assert.ok(fs.existsSync(saved.netscape_cookies_path));
    assert.ok(fs.existsSync(saved.storage_cookie_path));

    const summary = listSavedPlatformCookies({ dataCookiesDir, storageCookiesDir });
    const douyinEntry = summary.find((x) => x.platform === "douyin");
    assert.ok(douyinEntry);
    assert.equal(douyinEntry.hasPlaywrightState, true);
    assert.equal(douyinEntry.hasNetscapeCookiesTxt, true);
    assert.equal(douyinEntry.cookieCount, 2);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("5. OmniRuntime isomorphic Web vs Electron mode switching", async () => {
  // --- A. Web Mode Simulation ---
  const dispatchedEvents = [];
  const openedTabs = [];
  let clickedDownload = null;

  const mockWebWindow = {
    location: { origin: "http://127.0.0.1:8765" },
    navigator: {
      platform: "Linux x86_64",
      clipboard: {
        readText: async () => "7.89 复制打开抖音，看看【AI效率工作流】 https://v.douyin.com/iWebShare99/ 快来围观！",
      },
    },
    document: {
      body: {
        appendChild() {},
        removeChild() {},
      },
      createElement(tag) {
        assert.equal(tag, "a");
        const el = {
          href: "",
          download: "",
          click() {
            clickedDownload = { href: el.href, download: el.download };
          },
        };
        return el;
      },
    },
    open(url, target) {
      openedTabs.push({ url, target });
    },
    CustomEvent: class MockCustomEvent {
      constructor(name, opts) {
        this.type = name;
        this.detail = opts ? opts.detail : null;
      }
    },
    dispatchEvent(evt) {
      dispatchedEvents.push(evt);
    },
  };

  const webRuntime = createOmniRuntime(mockWebWindow);
  assert.equal(webRuntime.isElectron(), false);
  assert.equal(webRuntime.getMode(), "web");
  assert.equal(webRuntime.getBadge().label, "🌐 Web 工作台");

  const webInfo = await webRuntime.getInfo();
  assert.equal(webInfo.mode, "web");
  assert.equal(webInfo.capabilities.directJianyingInstall, false);

  const webJy = await webRuntime.installJianyingDraft({
    zipUrl: "/media/jianying/demo.zip",
    projectTitle: "Web草稿导出",
  });
  assert.equal(webJy.mode, "web");
  assert.equal(webJy.fallback, true);
  assert.deepEqual(clickedDownload, {
    href: "/media/jianying/demo.zip",
    download: "Web草稿导出.zip",
  });

  const webReveal = await webRuntime.revealFile("/media/renders/out.mp4");
  assert.equal(webReveal.mode, "web");
  assert.equal(openedTabs.length, 1);
  assert.equal(openedTabs[0].url, "/media/renders/out.mp4");

  const webLogin = await webRuntime.openCreatorLogin("xiaohongshu");
  assert.equal(webLogin.mode, "web");
  assert.equal(webLogin.fallback, true);
  assert.equal(dispatchedEvents[0].type, "omnimedia:open-web-cookie-guide");
  assert.equal(dispatchedEvents[0].detail.platform, "xiaohongshu");

  const webClipUrl = await webRuntime.readClipboardUrl();
  assert.equal(webClipUrl, "https://v.douyin.com/iWebShare99/");
  const webClipDetail = await webRuntime.readClipboardDetail();
  assert.equal(webClipDetail.ok, true);
  assert.equal(webClipDetail.mode, "web");
  assert.equal(webClipDetail.url, "https://v.douyin.com/iWebShare99/");

  const webNotify = await webRuntime.notify("导出完成", "剪映草稿包已准备就绪");
  assert.equal(webNotify.mode, "web");
  assert.equal(dispatchedEvents[1].type, "omnimedia:toast");

  // --- B. Electron Mode Simulation ---
  const ipcCalls = [];
  const mockElectronWindow = {
    electronAPI: {
      isElectron: true,
      getRuntimeInfo: async () => ({
        platform: "darwin",
        arch: "arm64",
        electronVersion: "33.4.11",
        apiBaseUrl: "http://127.0.0.1:54321",
        jianyingDraftRoot: "/Users/creator/Movies/JianyingPro/User Data/Projects/com.lveditor.draft",
        capabilities: { directJianyingInstall: true },
      }),
      installJianyingDraft: async (payload) => {
        ipcCalls.push(["installJianyingDraft", payload]);
        return {
          ok: true,
          installed_dir: "/Users/creator/Movies/JianyingPro/User Data/Projects/com.lveditor.draft/Demo_1A2B3C4D",
          tracks_count: 4,
        };
      },
      revealInFolder: async (p) => {
        ipcCalls.push(["revealInFolder", p]);
        return { ok: true, path: p };
      },
      openCreatorLogin: async (platform) => {
        ipcCalls.push(["openCreatorLogin", platform]);
        return { ok: true, platform, cookie_count: 14 };
      },
      readClipboardUrl: async () => ({
        ok: true,
        rawText: "https://www.bilibili.com/video/BV1xx411c7mD",
        url: "https://www.bilibili.com/video/BV1xx411c7mD",
      }),
      notify: async (payload) => {
        ipcCalls.push(["notify", payload]);
        return { ok: true, delivered: true };
      },
    },
  };

  const desktopRuntime = createOmniRuntime(mockElectronWindow);
  assert.equal(desktopRuntime.isElectron(), true);
  assert.equal(desktopRuntime.getMode(), "electron");
  assert.equal(desktopRuntime.getBadge().label, "🖥️ Electron 桌面端");

  const desktopInfo = await desktopRuntime.getInfo();
  assert.equal(desktopInfo.mode, "electron");
  assert.equal(desktopInfo.electronVersion, "33.4.11");
  assert.equal(
    desktopInfo.jianyingDraftRoot,
    "/Users/creator/Movies/JianyingPro/User Data/Projects/com.lveditor.draft"
  );

  const desktopJy = await desktopRuntime.installJianyingDraft({
    zipUrl: "/media/jianying/demo.zip",
    projectTitle: "桌面一键入剪映",
  });
  assert.equal(desktopJy.mode, "electron");
  assert.equal(desktopJy.fallback, false);
  assert.equal(desktopJy.tracks_count, 4);

  const desktopLogin = await desktopRuntime.openCreatorLogin("bilibili");
  assert.equal(desktopLogin.mode, "electron");
  assert.equal(desktopLogin.cookie_count, 14);

  const desktopClipUrl = await desktopRuntime.readClipboardUrl();
  assert.equal(desktopClipUrl, "https://www.bilibili.com/video/BV1xx411c7mD");
  const desktopClipDetail = await desktopRuntime.readClipboardDetail();
  assert.equal(desktopClipDetail.mode, "electron");
  assert.equal(desktopClipDetail.url, "https://www.bilibili.com/video/BV1xx411c7mD");

  const desktopNotify = await desktopRuntime.notify("直装成功", "打开剪映即可看到草稿");
  assert.equal(desktopNotify.mode, "electron");
  assert.equal(desktopNotify.delivered, true);
  assert.equal(ipcCalls.length, 3);
});
