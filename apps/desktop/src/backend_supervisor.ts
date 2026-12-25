/**
 * BackendSupervisor — Smart Python FastAPI & Dynamic Port Supervisor for Electron Desktop.
 *
 * Capabilities:
 * - External attach mode when `OMNIMEDIA_API_URL` (or `options.externalApiUrl`) is provided
 * - Dynamic free localhost TCP port discovery (`127.0.0.1:<port>`)
 * - Dev repo root vs packaged `process.resourcesPath/backend` resolution
 * - Automatically prefers compiled Vite SPA output (`apps/web/dist`) in development and `resources/web` when packaged
 * - Sets `OMNIMEDIA_USER_DATA_DIR` (`app.getPath("userData")`) when packaged so SQLite `data/` & `storage/` live in writable OS userData
 * - Polls `/api/system/health` until HTTP 200
 * - 300-line stdout/stderr diagnostic ring buffer
 * - Auto-restarts on unexpected exit (max 3 retries)
 * - Clean child process teardown on app quit (SIGTERM -> SIGKILL escalation, zero orphan processes)
 */

import { EventEmitter } from "node:events";
import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import * as fs from "node:fs";
import * as http from "node:http";
import * as https from "node:https";
import * as net from "node:net";
import * as path from "node:path";

export type BackendSupervisorMode = "external" | "managed";
export type BackendSupervisorState =
  | "idle"
  | "starting"
  | "ready"
  | "restarting"
  | "stopped"
  | "failed";

export interface BackendSupervisorLogEntry {
  ts: string;
  stream: "supervisor" | "stdout" | "stderr" | string;
  line: string;
}

export interface BackendHealthPayload {
  ok?: boolean;
  status?: string;
  version?: string;
  [key: string]: unknown;
}

export interface BackendSupervisorOptions {
  isPackaged?: boolean;
  resourcesPath?: string;
  repoRoot?: string;
  backendRoot?: string;
  webDir?: string;
  userDataDir?: string;
  externalApiUrl?: string;
  host?: string;
  port?: number;
  pythonBin?: string;
  uvicornApp?: string;
  maxLogLines?: number;
  maxRetries?: number;
  startupTimeoutMs?: number;
  pollIntervalMs?: number;
}

export interface BackendSupervisorStatus {
  mode: BackendSupervisorMode;
  state: BackendSupervisorState;
  apiBaseUrl: string;
  host: string;
  port: number;
  pid: number | null;
  pythonBin: string;
  backendRoot: string;
  webDir: string;
  userDataDir: string;
  isPackaged: boolean;
  retryCount: number;
  maxRetries: number;
  startedAt: string | null;
  lastHealth: BackendHealthPayload | null;
  lastExitCode: number | null;
  lastExitSignal: NodeJS.Signals | null;
  logCount: number;
}

export interface BackendSupervisorDiagnostics extends BackendSupervisorStatus {
  recentLogs: BackendSupervisorLogEntry[];
}

export function findFreePort(host = "127.0.0.1"): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, host, () => {
      const addr = srv.address();
      const port = addr && typeof addr === "object" ? addr.port : 0;
      srv.close((err) => {
        if (err) {
          reject(err);
          return;
        }
        resolve(port);
      });
    });
  });
}

export function fetchHealthJson(
  healthUrl: string,
  timeoutMs = 1500
): Promise<BackendHealthPayload> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(healthUrl);
    const lib = parsed.protocol === "https:" ? https : http;
    const req = lib.get(
      parsed,
      {
        timeout: timeoutMs,
        headers: { Accept: "application/json", Connection: "close" },
      },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => {
          body += chunk;
        });
        res.on("end", () => {
          if (res.statusCode !== 200) {
            reject(new Error(`HTTP ${res.statusCode}: ${body.slice(0, 160)}`));
            return;
          }
          try {
            const data = JSON.parse(body) as BackendHealthPayload;
            resolve(data);
          } catch (err) {
            reject(err);
          }
        });
      }
    );
    req.on("timeout", () => {
      req.destroy(new Error("Health probe timed out"));
    });
    req.on("error", reject);
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class BackendSupervisor extends EventEmitter {
  public readonly isPackaged: boolean;
  public readonly resourcesPath: string;
  public readonly repoRoot: string;
  public readonly backendRoot: string;
  public webDir: string;
  public readonly userDataDir: string;
  public readonly externalApiUrl: string;
  public readonly host: string;
  public readonly preferredPort: number;
  public port: number;
  public apiBaseUrl: string;
  public readonly pythonBin: string;
  public readonly uvicornApp: string;
  public readonly maxLogLines: number;
  public readonly maxRetries: number;
  public readonly startupTimeoutMs: number;
  public readonly pollIntervalMs: number;
  public readonly mode: BackendSupervisorMode;

  public state: BackendSupervisorState;
  public retryCount: number;
  public lastHealth: BackendHealthPayload | null;
  public lastExitCode: number | null;
  public lastExitSignal: NodeJS.Signals | null;
  public startedAt: string | null;

  private readonly _customWebDir: string;
  private _child: ChildProcess | null;
  private _stopping: boolean;
  private _restartTimer: ReturnType<typeof setTimeout> | null;
  private readonly _logs: BackendSupervisorLogEntry[];

  constructor(options: BackendSupervisorOptions = {}) {
    super();
    this.isPackaged = Boolean(options.isPackaged);
    this.resourcesPath = options.resourcesPath || process.resourcesPath || "";
    this.repoRoot = options.repoRoot || path.resolve(__dirname, "../../..");

    this.backendRoot =
      options.backendRoot ||
      (this.isPackaged && this.resourcesPath
        ? path.join(this.resourcesPath, "backend")
        : this.repoRoot);

    this._customWebDir = options.webDir || "";
    this.webDir = this._customWebDir || this._resolveDefaultWebDir();

    this.userDataDir =
      options.userDataDir ||
      (this.isPackaged
        ? process.env.OMNIMEDIA_USER_DATA_DIR || this.repoRoot
        : this.repoRoot);

    this.externalApiUrl = String(
      options.externalApiUrl !== undefined
        ? options.externalApiUrl || ""
        : process.env.OMNIMEDIA_API_URL || ""
    )
      .trim()
      .replace(/\/+$/, "");

    this.host = options.host || "127.0.0.1";
    this.preferredPort = Number(options.port || 0);
    this.port = this.preferredPort;
    this.apiBaseUrl = this.externalApiUrl || "";

    this.pythonBin = options.pythonBin || this._resolvePythonBinary();
    this.uvicornApp = options.uvicornApp || "apps.api.main:app";

    this.maxLogLines = Number(options.maxLogLines || 300);
    this.maxRetries = Number(
      options.maxRetries !== undefined ? options.maxRetries : 3
    );
    this.startupTimeoutMs = Number(options.startupTimeoutMs || 25000);
    this.pollIntervalMs = Number(options.pollIntervalMs || 200);

    this.mode = this.externalApiUrl ? "external" : "managed";
    this.state = "idle";
    this.retryCount = 0;
    this.lastHealth = null;
    this.lastExitCode = null;
    this.lastExitSignal = null;
    this.startedAt = null;
    this._child = null;
    this._stopping = false;
    this._restartTimer = null;
    this._logs = [];
  }

  private _resolveDefaultWebDir(): string {
    if (this.isPackaged && this.resourcesPath) {
      const packagedWeb = path.join(this.resourcesPath, "web");
      const packagedWebDist = path.join(packagedWeb, "dist");
      if (fs.existsSync(path.join(packagedWebDist, "index.html"))) {
        return packagedWebDist;
      }
      return packagedWeb;
    }

    const devWebDist = path.join(this.repoRoot, "apps", "web", "dist");
    if (fs.existsSync(path.join(devWebDist, "index.html"))) {
      return devWebDist;
    }
    return path.join(this.repoRoot, "apps", "web");
  }

  private _resolvePythonBinary(): string {
    if (process.env.OMNIMEDIA_PYTHON) {
      return process.env.OMNIMEDIA_PYTHON;
    }
    if (this.isPackaged && this.resourcesPath) {
      const bundledUnix = path.join(this.resourcesPath, "python", "bin", "python3");
      const bundledWin = path.join(this.resourcesPath, "python", "python.exe");
      if (fs.existsSync(bundledUnix)) return bundledUnix;
      if (fs.existsSync(bundledWin)) return bundledWin;
    }
    const venvUnix = path.join(this.repoRoot, ".venv", "bin", "python3");
    const venvWin = path.join(this.repoRoot, ".venv", "Scripts", "python.exe");
    if (fs.existsSync(venvUnix)) return venvUnix;
    if (fs.existsSync(venvWin)) return venvWin;

    return process.platform === "win32" ? "python" : "python3";
  }

  private _pushLog(stream: string, text: string): void {
    const lines = String(text || "")
      .replace(/\r\n/g, "\n")
      .split("\n")
      .filter((ln) => ln.length > 0);
    const ts = new Date().toISOString();
    for (const line of lines) {
      this._logs.push({ ts, stream, line });
      if (this._logs.length > this.maxLogLines) {
        this._logs.splice(0, this._logs.length - this.maxLogLines);
      }
    }
  }

  public getRecentLogs(limit = 300): BackendSupervisorLogEntry[] {
    const n = Math.max(
      1,
      Math.min(this.maxLogLines, Number(limit) || this.maxLogLines)
    );
    return this._logs.slice(-n);
  }

  public getStatus(): BackendSupervisorStatus {
    return {
      mode: this.mode,
      state: this.state,
      apiBaseUrl: this.apiBaseUrl,
      host: this.host,
      port: this.port,
      pid: this._child && this._child.pid !== undefined ? this._child.pid : null,
      pythonBin: this.pythonBin,
      backendRoot: this.backendRoot,
      webDir: this.webDir,
      userDataDir: this.userDataDir,
      isPackaged: this.isPackaged,
      retryCount: this.retryCount,
      maxRetries: this.maxRetries,
      startedAt: this.startedAt,
      lastHealth: this.lastHealth,
      lastExitCode: this.lastExitCode,
      lastExitSignal: this.lastExitSignal,
      logCount: this._logs.length,
    };
  }

  public getDiagnostics(logLimit = 80): BackendSupervisorDiagnostics {
    return {
      ...this.getStatus(),
      recentLogs: this.getRecentLogs(logLimit),
    };
  }

  private _ensureUserDataDirectories(): void {
    if (this.isPackaged && this.userDataDir) {
      for (const sub of [
        "data",
        "data/cookies",
        "storage",
        "storage/cookies",
        "storage/jianying",
      ]) {
        try {
          fs.mkdirSync(path.join(this.userDataDir, sub), { recursive: true });
        } catch {
          // Ignore directory creation errors on read-only fallback
        }
      }
    }
  }

  public async start(): Promise<BackendSupervisorStatus> {
    if (this.state === "ready" && this.apiBaseUrl) {
      return this.getStatus();
    }

    this._stopping = false;
    this.state = "starting";

    if (this.mode === "external") {
      this.apiBaseUrl = this.externalApiUrl;
      this._pushLog("supervisor", `Attaching to external API at ${this.apiBaseUrl}`);
      this.lastHealth = await this._waitForHealth(
        `${this.apiBaseUrl}/api/system/health`
      );
      this.state = "ready";
      this.startedAt = new Date().toISOString();
      this.emit("ready", this.getStatus());
      return this.getStatus();
    }

    this._ensureUserDataDirectories();
    await this._spawnAndAwaitReady();
    return this.getStatus();
  }

  private async _spawnAndAwaitReady(): Promise<void> {
    if (!this._customWebDir) {
      this.webDir = this._resolveDefaultWebDir();
    }

    this.port =
      this.preferredPort > 0 ? this.preferredPort : await findFreePort(this.host);
    this.apiBaseUrl = `http://${this.host}:${this.port}`;

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PYTHONPATH:
        this.backendRoot +
        (process.env.PYTHONPATH ? path.delimiter + process.env.PYTHONPATH : ""),
      PYTHONUNBUFFERED: "1",
      OMNIMEDIA_DESKTOP: "1",
      OMNIMEDIA_RUNTIME: "electron",
      OMNIMEDIA_API_HOST: this.host,
      OMNIMEDIA_API_PORT: String(this.port),
      OMNIMEDIA_WEB_DIR: this.webDir,
    };

    if (this.isPackaged || this.userDataDir !== this.repoRoot) {
      env.OMNIMEDIA_USER_DATA_DIR = this.userDataDir;
    }

    const args = [
      "-m",
      "uvicorn",
      this.uvicornApp,
      "--host",
      this.host,
      "--port",
      String(this.port),
    ];

    this._pushLog(
      "supervisor",
      `Spawning FastAPI: ${this.pythonBin} ${args.join(" ")} (cwd=${this.backendRoot})`
    );

    let earlyExit: Error | null = null;
    const child = spawn(this.pythonBin, args, {
      cwd: this.backendRoot,
      env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });

    this._child = child;

    if (child.stdout) {
      child.stdout.on("data", (chunk: Buffer) =>
        this._pushLog("stdout", chunk.toString("utf8"))
      );
    }
    if (child.stderr) {
      child.stderr.on("data", (chunk: Buffer) =>
        this._pushLog("stderr", chunk.toString("utf8"))
      );
    }

    child.on("error", (err: Error) => {
      this._pushLog("supervisor", `Process error: ${err.message}`);
      earlyExit = err;
    });

    child.on("exit", (code: number | null, signal: NodeJS.Signals | null) => {
      this.lastExitCode = code;
      this.lastExitSignal = signal;
      this._pushLog(
        "supervisor",
        `FastAPI exited (code=${code}, signal=${signal})`
      );
      if (this._child === child) {
        this._child = null;
      }
      if (!earlyExit && this.state === "starting") {
        earlyExit = new Error(
          `FastAPI exited prematurely during startup (code=${code}, signal=${signal})`
        );
      }
      if (!this._stopping && this.state === "ready") {
        this._scheduleAutoRestart();
      }
    });

    this.lastHealth = await this._waitForHealth(
      `${this.apiBaseUrl}/api/system/health`,
      () => earlyExit
    );
    this.state = "ready";
    this.startedAt = new Date().toISOString();
    this._pushLog("supervisor", `FastAPI health verified on ${this.apiBaseUrl}`);
    this.emit("ready", this.getStatus());
  }

  private async _waitForHealth(
    healthUrl: string,
    getEarlyExitError: () => Error | null = () => null
  ): Promise<BackendHealthPayload> {
    const deadline = Date.now() + this.startupTimeoutMs;
    let lastError: Error | null = null;

    while (Date.now() < deadline) {
      const earlyErr = getEarlyExitError();
      if (earlyErr) {
        const tail = this.getRecentLogs(20)
          .map((l) => `[${l.stream}] ${l.line}`)
          .join("\n");
        throw new Error(`${earlyErr.message}\n${tail}`);
      }

      try {
        const health = await fetchHealthJson(healthUrl, 1500);
        if (health && (health.ok === true || health.status === "ok")) {
          return health;
        }
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
      }

      await sleep(this.pollIntervalMs);
    }

    const tail = this.getRecentLogs(25)
      .map((l) => `[${l.stream}] ${l.line}`)
      .join("\n");
    throw new Error(
      `Timed out waiting for FastAPI health at ${healthUrl} after ${this.startupTimeoutMs}ms (${
        lastError ? lastError.message : "no response"
      })\n${tail}`
    );
  }

  private _scheduleAutoRestart(): void {
    if (this._stopping) return;
    if (this.retryCount >= this.maxRetries) {
      this.state = "failed";
      this._pushLog(
        "supervisor",
        `Exceeded maxRetries (${this.maxRetries}); supervisor entering failed state.`
      );
      this.emit("failed", this.getDiagnostics(40));
      return;
    }

    this.retryCount += 1;
    this.state = "restarting";
    const delayMs = Math.min(4000, 400 * Math.pow(2, this.retryCount - 1));
    this._pushLog(
      "supervisor",
      `Unexpected backend exit; auto-restart attempt ${this.retryCount}/${this.maxRetries} in ${delayMs}ms`
    );

    this._restartTimer = setTimeout(async () => {
      this._restartTimer = null;
      if (this._stopping) return;
      try {
        this.state = "starting";
        await this._spawnAndAwaitReady();
        this.emit("restarted", this.getStatus());
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this._pushLog("supervisor", `Auto-restart #${this.retryCount} failed: ${msg}`);
        this._scheduleAutoRestart();
      }
    }, delayMs);
  }

  public async restart(): Promise<BackendSupervisorStatus> {
    await this.stop();
    this.retryCount = 0;
    return this.start();
  }

  public async stop(graceTimeoutMs = 3000): Promise<BackendSupervisorStatus> {
    this._stopping = true;
    if (this._restartTimer) {
      clearTimeout(this._restartTimer);
      this._restartTimer = null;
    }

    if (this.mode === "external" || !this._child) {
      this.state = "stopped";
      return this.getStatus();
    }

    const child = this._child;
    this._child = null;

    if (child.exitCode !== null || child.killed) {
      this.state = "stopped";
      return this.getStatus();
    }

    this._pushLog(
      "supervisor",
      `Stopping FastAPI child process (pid=${child.pid})...`
    );

    const exitedPromise = new Promise<boolean>((resolve) => {
      child.once("exit", () => resolve(true));
    });

    try {
      if (process.platform === "win32" && child.pid !== undefined) {
        execFileSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
          stdio: "ignore",
        });
      } else {
        child.kill("SIGTERM");
      }
    } catch {
      // Process may have already terminated
    }

    const graceful = await Promise.race([
      exitedPromise,
      sleep(graceTimeoutMs).then(() => false),
    ]);

    if (!graceful && child.exitCode === null) {
      this._pushLog("supervisor", `Escalating to SIGKILL for pid=${child.pid}`);
      try {
        child.kill("SIGKILL");
      } catch {
        // Ignore if already dead
      }
      await Promise.race([exitedPromise, sleep(1000)]);
    }

    this.state = "stopped";
    this.emit("stopped", this.getStatus());
    return this.getStatus();
  }
}
