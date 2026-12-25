/**
 * JianYingInstaller — Direct Local JianYing Pro / CapCut Draft Unpacker & Path Rewriter.
 *
 * Extracts an exported JianYing `.zip` archive into `<jianyingDraftRoot>/<safeTitle>_<shortId>/`,
 * flattens any single top-level wrapper folder inside the zip so `draft_content.json` sits directly
 * inside the installed draft directory, and rewrites all `##_draftpath_placeholder_<UUID>_##` tokens
 * in `draft_content.json` & `draft_meta_info.json` to the installed draft folder path.
 */

import { execFileSync } from "node:child_process";
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as http from "node:http";
import * as https from "node:https";
import * as os from "node:os";
import * as path from "node:path";

import bridge from "./bridge_loader";

const PYTHON_SAFE_UNZIP_SCRIPT = `
import os, sys, zipfile

zip_path = os.path.abspath(sys.argv[1])
dest_dir = os.path.abspath(sys.argv[2])
os.makedirs(dest_dir, exist_ok=True)

with zipfile.ZipFile(zip_path, "r") as zf:
    for member in zf.infolist():
        target = os.path.abspath(os.path.join(dest_dir, member.filename))
        if not (target == dest_dir or target.startswith(dest_dir + os.sep)):
            raise ValueError(f"Unsafe zip path traversal blocked: {member.filename}")
        if member.is_dir() or member.filename.endswith("/"):
            os.makedirs(target, exist_ok=True)
        else:
            os.makedirs(os.path.dirname(target), exist_ok=True)
            with zf.open(member, "r") as src, open(target, "wb") as dst:
                dst.write(src.read())
`;

export interface RewriteDraftJsonResult {
  exists: boolean;
  replaced: number;
  parsed: Record<string, unknown> | null;
}

export interface InstallJianyingDraftOptions {
  zipPath?: string;
  zipUrl?: string;
  apiBaseUrl?: string;
  storageDir?: string;
  projectTitle?: string;
  targetRoot?: string;
  platform?: NodeJS.Platform | string;
  homeDir?: string;
  env?: NodeJS.ProcessEnv | Record<string, string | undefined>;
  pythonBin?: string;
}

export interface InstallJianyingDraftResult {
  ok: true;
  installed_dir: string;
  draft_root: string;
  folder_name: string;
  draft_content_path: string;
  draft_meta_path: string | null;
  tracks_count: number;
  duration_us: number;
  replaced_placeholders: number;
}

export function sanitizeDraftTitle(rawTitle: string): string {
  const cleaned = String(rawTitle || "")
    .trim()
    .replace(/[^\w\u4e00-\u9fff\-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned.slice(0, 36) || "OmniMedia_Draft";
}

function downloadFileToTemp(fullUrl: string, timeoutMs = 20000): Promise<string> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(fullUrl);
    const lib = parsed.protocol === "https:" ? https : http;
    const tempFile = path.join(
      os.tmpdir(),
      `omnimedia_jy_${Date.now()}_${crypto.randomBytes(4).toString("hex")}.zip`
    );
    const fileStream = fs.createWriteStream(tempFile);

    const req = lib.get(parsed, { timeout: timeoutMs }, (res) => {
      if (
        res.statusCode &&
        res.statusCode >= 300 &&
        res.statusCode < 400 &&
        res.headers.location
      ) {
        fileStream.close();
        try {
          fs.unlinkSync(tempFile);
        } catch {
          // Ignore temp cleanup failures
        }
        const redirected = new URL(res.headers.location, fullUrl).toString();
        resolve(downloadFileToTemp(redirected, timeoutMs));
        return;
      }

      if (res.statusCode !== 200) {
        fileStream.close();
        try {
          fs.unlinkSync(tempFile);
        } catch {
          // Ignore temp cleanup failures
        }
        reject(
          new Error(`Failed to download JianYing zip (${res.statusCode}): ${fullUrl}`)
        );
        return;
      }

      res.pipe(fileStream);
      fileStream.on("finish", () => {
        fileStream.close(() => resolve(tempFile));
      });
    });

    req.on("timeout", () => {
      req.destroy(new Error("Download timed out"));
    });
    req.on("error", (err) => {
      fileStream.close();
      try {
        fs.unlinkSync(tempFile);
      } catch {
        // Ignore temp cleanup failures
      }
      reject(err);
    });
  });
}

function extractZipWithPython(
  zipPath: string,
  destDir: string,
  pythonBin?: string
): void {
  const py = pythonBin || (process.platform === "win32" ? "python" : "python3");
  execFileSync(py, ["-c", PYTHON_SAFE_UNZIP_SCRIPT, zipPath, destDir], {
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function locateExtractedDraftRoot(stagingDir: string): string {
  if (fs.existsSync(path.join(stagingDir, "draft_content.json"))) {
    return stagingDir;
  }
  const entries = fs
    .readdirSync(stagingDir, { withFileTypes: true })
    .filter((d) => d.name !== "__MACOSX" && !d.name.startsWith("."));

  if (entries.length === 1 && entries[0].isDirectory()) {
    const inner = path.join(stagingDir, entries[0].name);
    if (fs.existsSync(path.join(inner, "draft_content.json"))) {
      return inner;
    }
  }

  for (const ent of entries) {
    if (ent.isDirectory()) {
      const candidate = path.join(stagingDir, ent.name);
      if (fs.existsSync(path.join(candidate, "draft_content.json"))) {
        return candidate;
      }
    }
  }

  return stagingDir;
}

function rewritePlaceholdersInValue(
  value: unknown,
  replacementPath: string,
  stats: { replaced: number }
): unknown {
  if (typeof value === "string") {
    const regex = new RegExp(bridge.JIANYING_PLACEHOLDER_REGEX.source, "g");
    const matches = value.match(regex);
    if (matches && matches.length > 0) {
      stats.replaced += matches.length;
      return value.replace(regex, replacementPath);
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) =>
      rewritePlaceholdersInValue(item, replacementPath, stats)
    );
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = rewritePlaceholdersInValue(v, replacementPath, stats);
    }
    return out;
  }
  return value;
}

export function rewriteDraftJsonFile(
  jsonPath: string,
  installedDir: string,
  draftRoot: string
): RewriteDraftJsonResult {
  if (!fs.existsSync(jsonPath)) {
    return { exists: false, replaced: 0, parsed: null };
  }
  const raw = fs.readFileSync(jsonPath, "utf8");
  const parsed = JSON.parse(raw) as unknown;
  const normalizedTarget = installedDir.replace(/\\/g, "/").replace(/\/+$/, "");
  const normalizedRoot = draftRoot.replace(/\\/g, "/").replace(/\/+$/, "");
  const stats = { replaced: 0 };

  const rewritten = rewritePlaceholdersInValue(
    parsed,
    normalizedTarget,
    stats
  ) as Record<string, unknown> | null;

  if (
    path.basename(jsonPath) === "draft_meta_info.json" &&
    rewritten &&
    typeof rewritten === "object"
  ) {
    if ("draft_fold_path" in rewritten || !rewritten.draft_fold_path) {
      rewritten.draft_fold_path = normalizedTarget;
    }
    if ("draft_root_path" in rewritten || !rewritten.draft_root_path) {
      rewritten.draft_root_path = normalizedRoot;
    }
  }

  fs.writeFileSync(jsonPath, JSON.stringify(rewritten, null, 2), "utf8");
  return { exists: true, replaced: stats.replaced, parsed: rewritten };
}

/**
 * Install an exported JianYing `.zip` directly into the local JianYing Pro draft folder.
 */
export async function installJianyingDraft(
  options: InstallJianyingDraftOptions = {}
): Promise<InstallJianyingDraftResult> {
  const {
    zipPath = "",
    zipUrl = "",
    apiBaseUrl = "",
    storageDir = "",
    projectTitle = "",
    targetRoot = "",
    platform = process.platform,
    homeDir = os.homedir(),
    env = process.env,
    pythonBin = "",
  } = options || {};

  let resolvedZipPath = "";
  let tempDownloadedZip = "";

  if (zipPath && fs.existsSync(zipPath)) {
    resolvedZipPath = path.resolve(zipPath);
  } else if (zipUrl) {
    if (zipUrl.startsWith("/media/") && storageDir) {
      const candidateLocal = path.join(
        storageDir,
        zipUrl.replace(/^\/media\/+/, "")
      );
      if (fs.existsSync(candidateLocal)) {
        resolvedZipPath = candidateLocal;
      }
    }
    if (!resolvedZipPath) {
      const fullUrl = /^https?:\/\//i.test(zipUrl)
        ? zipUrl
        : `${String(apiBaseUrl || "http://127.0.0.1:8765").replace(/\/+$/, "")}/${zipUrl.replace(/^\/+/, "")}`;
      tempDownloadedZip = await downloadFileToTemp(fullUrl);
      resolvedZipPath = tempDownloadedZip;
    }
  }

  if (!resolvedZipPath || !fs.existsSync(resolvedZipPath)) {
    throw new Error(
      `JianYing draft zip file not found (zipPath="${zipPath}", zipUrl="${zipUrl}")`
    );
  }

  const draftRoot = targetRoot
    ? path.resolve(targetRoot)
    : bridge.resolveDefaultJianyingDraftRoot({ platform, homeDir, env });

  fs.mkdirSync(draftRoot, { recursive: true });

  const inferredTitle =
    projectTitle ||
    path.basename(resolvedZipPath, path.extname(resolvedZipPath));
  const safeTitle = sanitizeDraftTitle(inferredTitle);
  const shortId = crypto.randomUUID().split("-")[0].toUpperCase();
  const folderName = `${safeTitle}_${shortId}`;
  const installedDir = path.join(draftRoot, folderName);

  const stagingDir = fs.mkdtempSync(
    path.join(os.tmpdir(), "omnimedia_jy_stage_")
  );

  try {
    extractZipWithPython(resolvedZipPath, stagingDir, pythonBin);
    const extractedRoot = locateExtractedDraftRoot(stagingDir);

    const draftContentInStage = path.join(extractedRoot, "draft_content.json");
    if (!fs.existsSync(draftContentInStage)) {
      throw new Error("Invalid JianYing archive: missing draft_content.json");
    }

    fs.cpSync(extractedRoot, installedDir, { recursive: true });

    const draftContentPath = path.join(installedDir, "draft_content.json");
    const draftMetaPath = path.join(installedDir, "draft_meta_info.json");

    const contentResult = rewriteDraftJsonFile(
      draftContentPath,
      installedDir,
      draftRoot
    );
    const metaResult = rewriteDraftJsonFile(
      draftMetaPath,
      installedDir,
      draftRoot
    );

    const rawTracks = contentResult.parsed?.tracks;
    const tracks = Array.isArray(rawTracks) ? rawTracks : [];
    const durationUs = Number(contentResult.parsed?.duration || 0);

    return {
      ok: true,
      installed_dir: installedDir,
      draft_root: draftRoot,
      folder_name: folderName,
      draft_content_path: draftContentPath,
      draft_meta_path: fs.existsSync(draftMetaPath) ? draftMetaPath : null,
      tracks_count: tracks.length,
      duration_us: durationUs,
      replaced_placeholders: contentResult.replaced + metaResult.replaced,
    };
  } finally {
    try {
      fs.rmSync(stagingDir, { recursive: true, force: true });
    } catch {
      // Ignore staging cleanup failures
    }
    if (tempDownloadedZip) {
      try {
        fs.unlinkSync(tempDownloadedZip);
      } catch {
        // Ignore temp zip cleanup failures
      }
    }
  }
}
