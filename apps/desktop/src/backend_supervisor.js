"use strict";

/**
 * BackendSupervisor — Smart Python FastAPI & Dynamic Port Supervisor for Electron Desktop.
 *
 * Capabilities:
 * - External attach mode when `OMNIMEDIA_API_URL` (or `options.externalApiUrl`) is provided
 * - Dynamic free localhost TCP port discovery (`127.0.0.1:<port>`)
 * - Dev repo root vs packaged `process.resourcesPath/backend` resolution
 * - Sets `OMNIMEDIA_USER_DATA_DIR` (`app.getPath("userData")`) when packaged so SQLite `data/` & `storage/` live in writable OS userData
 * - Polls `/api/system/health` until HTTP 200
 * - 300-line stdout/stderr diagnostic ring buffer
 * - Auto-restarts on unexpected exit (max 3 retries)
 * - Clean child process teardown on app quit (SIGTERM -> SIGKILL escalation, zero orphan processes)
 */

const { EventEmitter } = require("node:events");
const { spawn, execFileSync } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");
const net = require("node:net");
const path = require("node:path");

function findFreePort(host = "127.0.0.1") {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, host, () => {
      const addr = srv.address();
      const port = addr && typeof addr === "object" ? addr.port : 0;
      srv.close((err) => {
        if (err) return reject(err);
        resolve(port);
      });
    });
  });
}

function fetchHealthJson(healthUrl, timeoutMs = 1500) {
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
        res.on("data", (chunk) => {
          body += chunk;
        });
        res.on("end", () => {
          if (res.statusCode !== 200) {
            return reject(new Error(`HTTP ${res.statusCode}: ${body.slice(0, 160)}`));
          }
          try {
            const data = JSON.parse(body);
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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class BackendSupervisor extends EventEmitter {
  constructor(options = {}) {
    super();
    this.isPackaged = Boolean(options.isPackaged);
    this.resourcesPath = options.resourcesPath || process.resourcesPath || "";
    this.repoRoot = options.repoRoot || path.resolve(__dirname, "../../..");

    this.backendRoot =
      options.backendRoot ||
      (this.isPackaged && this.resourcesPath
        ? path.join(this.resourcesPath, "backend")
        : this.repoRoot);

    this.webDir =
      options.webDir ||
      (this.isPackaged && this.resourcesPath
        ? path.join(this.resourcesPath, "web")
        : path.join(this.repoRoot, "apps", "web"));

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
    this.maxRetries = Number(options.maxRetries !== undefined ? options.maxRetries : 3);
    this.startupTimeoutMs = Number(options.startupTimeoutMs || 25000);
    this.pollIntervalMs = Number(options.pollIntervalMs || 200);

    this.mode = this.externalApiUrl ? "external" : "managed";
    this.state = "idle"; // idle | starting | ready | restarting | stopped | failed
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

  _resolvePythonBinary() {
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

  _pushLog(stream, text) {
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

  getRecentLogs(limit = 300) {
    const n = Math.max(1, Math.min(this.maxLogLines, Number(limit) || this.maxLogLines));
    return this._logs.slice(-n);
  }

  getStatus() {
    return {
      mode: this.mode,
      state: this.state,
      apiBaseUrl: this.apiBaseUrl,
      host: this.host,
      port: this.port,
      pid: this._child ? this._child.pid : null,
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

  getDiagnostics(logLimit = 80) {
    return {
      ...this.getStatus(),
      recentLogs: this.getRecentLogs(logLimit),
    };
  }

  _ensureUserDataDirectories() {
    if (this.isPackaged && this.userDataDir) {
      for (const sub of ["data", "data/cookies", "storage", "storage/cookies", "storage/jianying"]) {
        try {
          fs.mkdirSync(path.join(this.userDataDir, sub), { recursive: true });
        } catch (_) {
          // Ignore directory creation errors on read-only fallback
        }
      }
    }
  }

  async start() {
    if (this.state === "ready" && this.apiBaseUrl) {
      return this.getStatus();
    }

    this._stopping = false;
    this.state = "starting";

    if (this.mode === "external") {
      this.apiBaseUrl = this.externalApiUrl;
      this._pushLog("supervisor", `Attaching to external API at ${this.apiBaseUrl}`);
      this.lastHealth = await this._waitForHealth(`${this.apiBaseUrl}/api/system/health`);
      this.state = "ready";
      this.startedAt = new Date().toISOString();
      this.emit("ready", this.getStatus());
      return this.getStatus();
    }

    this._ensureUserDataDirectories();
    await this._spawnAndAwaitReady();
    return this.getStatus();
  }

  async _spawnAndAwaitReady() {
    this.port = this.preferredPort > 0 ? this.preferredPort : await findFreePort(this.host);
    this.apiBaseUrl = `http://${this.host}:${this.port}`;

    const env = {
      ...process.env,
      PYTHONPATH: this.backendRoot + (process.env.PYTHONPATH ? path.delimiter + process.env.PYTHONPATH : ""),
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

    let earlyExit = null;
    const child = spawn(this.pythonBin, args, {
      cwd: this.backendRoot,
      env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });

    this._child = child;

    if (child.stdout) {
      child.stdout.on("data", (chunk) => this._pushLog("stdout", chunk.toString("utf8")));
    }
    if (child.stderr) {
      child.stderr.on("data", (chunk) => this._pushLog("stderr", chunk.toString("utf8")));
    }

    child.on("error", (err) => {
      this._pushLog("supervisor", `Process error: ${err.message}`);
      earlyExit = err;
    });

    child.on("exit", (code, signal) => {
      this.lastExitCode = code;
      this.lastExitSignal = signal;
      this._pushLog("supervisor", `FastAPI exited (code=${code}, signal=${signal})`);
      if (this._child === child) {
        this._child = null;
      }
      if (!earlyExit && this.state === "starting") {
        earlyExit = new Error(`FastAPI exited prematurely during startup (code=${code}, signal=${signal})`);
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

  async _waitForHealth(healthUrl, getEarlyExitError = () => null) {
    const deadline = Date.now() + this.startupTimeoutMs;
    let lastError = null;

    while (Date.now() < deadline) {
      const earlyErr = getEarlyExitError();
      if (earlyErr) {
        const tail = this.getRecentLogs(20).map((l) => `[${l.stream}] ${l.line}`).join("\n");
        throw new Error(`${earlyErr.message}\n${tail}`);
      }

      try {
        const health = await fetchHealthJson(healthUrl, 1500);
        if (health && (health.ok === true || health.status === "ok")) {
          return health;
        }
      } catch (err) {
        lastError = err;
      }

      await sleep(this.pollIntervalMs);
    }

    const tail = this.getRecentLogs(25).map((l) => `[${l.stream}] ${l.line}`).join("\n");
    throw new Error(
      `Timed out waiting for FastAPI health at ${healthUrl} after ${this.startupTimeoutMs}ms (${
        lastError ? lastError.message : "no response"
      })\n${tail}`
    );
  }

  _scheduleAutoRestart() {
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
        this._pushLog("supervisor", `Auto-restart #${this.retryCount} failed: ${err.message}`);
        this._scheduleAutoRestart();
      }
    }, delayMs);
  }

  async restart() {
    await this.stop();
    this.retryCount = 0;
    return this.start();
  }

  async stop(graceTimeoutMs = 3000) {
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

    this._pushLog("supervisor", `Stopping FastAPI child process (pid=${child.pid})...`);

    const exitedPromise = new Promise((resolve) => {
      child.once("exit", () => resolve(true));
    });

    try {
      if (process.platform === "win32") {
        execFileSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
          stdio: "ignore",
        });
      } else {
        child.kill("SIGTERM");
      }
    } catch (_) {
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
      } catch (_) {
        // Ignore if already dead
      }
      await Promise.race([exitedPromise, sleep(1000)]);
    }

    this.state = "stopped";
    this.emit("stopped", this.getStatus());
    return this.getStatus();
  }
}

module.exports = {
  BackendSupervisor,
  findFreePort,
  fetchHealthJson,
};
