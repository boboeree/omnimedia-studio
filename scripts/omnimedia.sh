#!/usr/bin/env bash
# OmniMedia Studio (声浪工坊) v3.0 — Unified Monorepo CLI Orchestrator
# Supports: dev-web | dev-desktop | pack-desktop | dist-all | test-all | doctor

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

CMD="${1:-help}"
shift || true

ensure_node_deps() {
  if [[ ! -d "$ROOT_DIR/node_modules" ]]; then
    echo "[omnimedia] Installing monorepo workspace dependencies via npm..."
    npm install --no-audit --no-fund
  fi
}

ensure_icons() {
  if [[ ! -f "$ROOT_DIR/apps/desktop/assets/icon.png" || ! -f "$ROOT_DIR/apps/desktop/assets/tray-icon.png" ]]; then
    echo "[omnimedia] Generating Editorial Broadcast Studio desktop icons..."
    python3 "$ROOT_DIR/scripts/generate_desktop_icons.py"
  fi
}

run_doctor() {
  echo "===================================================================="
  echo "  OmniMedia Studio (声浪工坊) v3.0 — Monorepo Environment Doctor"
  echo "===================================================================="
  echo "Repo Root      : $ROOT_DIR"
  echo "Host OS / Arch : $(uname -s) / $(uname -m)"
  echo "Python         : $(python3 --version 2>&1 || echo 'MISSING')"
  echo "Node.js        : $(node -v 2>&1 || echo 'MISSING')"
  echo "NPM            : $(npm -v 2>&1 || echo 'MISSING')"
  echo "PNPM           : $(pnpm -v 2>&1 || echo 'optional (not installed)')"
  echo "FFmpeg         : $(ffmpeg -version 2>/dev/null | head -n 1 || echo 'MISSING')"
  echo "FFprobe        : $(ffprobe -version 2>/dev/null | head -n 1 || echo 'MISSING')"

  python3 - <<'PY'
import importlib
mods = ["fastapi", "uvicorn", "httpx", "PIL", "yt_dlp", "playwright", "pytest"]
status = []
for m in mods:
    try:
        mod = importlib.import_module(m)
        ver = getattr(mod, "__version__", None) or getattr(getattr(mod, "version", None), "__version__", "ok")
        status.append(f"{m}={ver}")
    except Exception:
        status.append(f"{m}=MISSING")
print("Python Deps    : " + ", ".join(status))
PY

  if [[ -x "$ROOT_DIR/node_modules/.bin/electron" ]]; then
    echo "Electron Bin   : $($ROOT_DIR/node_modules/.bin/electron --version 2>/dev/null || echo 'installed (GUI required for --version)')"
  else
    echo "Electron Bin   : not yet installed (run: npm install)"
  fi

  if [[ -f "$ROOT_DIR/apps/desktop/assets/icon.png" ]]; then
    echo "Desktop Icons  : PRESENT (apps/desktop/assets/icon.png, icon-256.png, tray-icon.png)"
  else
    echo "Desktop Icons  : NOT GENERATED YET (run: python3 scripts/generate_desktop_icons.py)"
  fi

  node - <<'NODE'
try {
  const bridge = require("./packages/desktop-bridge");
  const envInfo = bridge.detectJianyingDraftEnvironment();
  console.log("JianYing Root  : " + envInfo.active_draft_root + " (exists=" + envInfo.detected_existing + ")");
} catch (err) {
  console.log("JianYing Root  : bridge check error - " + err.message);
}
NODE
  echo "===================================================================="
}

case "$CMD" in
  dev-web)
    HOST="${OMNIMEDIA_HOST:-127.0.0.1}"
    PORT="${OMNIMEDIA_PORT:-8765}"
    echo "[omnimedia] Starting Web + FastAPI Studio on http://${HOST}:${PORT} ..."
    exec python3 -m uvicorn apps.api.main:app --host "$HOST" --port "$PORT" --reload "$@"
    ;;

  dev-desktop)
    ensure_node_deps
    ensure_icons
    echo "[omnimedia] Launching OmniMedia Studio Electron Desktop Workbench..."
    if [[ "$(uname -s)" == "Linux" && -z "${DISPLAY:-}" && -z "${WAYLAND_DISPLAY:-}" ]] && command -v xvfb-run >/dev/null 2>&1; then
      exec xvfb-run -a npm --workspace=@omnimedia/desktop run start -- --no-sandbox "$@"
    else
      exec npm --workspace=@omnimedia/desktop run start -- "$@"
    fi
    ;;

  pack-desktop)
    ensure_node_deps
    python3 "$ROOT_DIR/scripts/generate_desktop_icons.py"
    echo "[omnimedia] Building unpacked desktop application bundle into release/ ..."
    npm run pack:desktop
    ;;

  dist-all)
    ensure_node_deps
    python3 "$ROOT_DIR/scripts/generate_desktop_icons.py"
    OS_NAME="$(uname -s)"
    case "$OS_NAME" in
      Darwin)
        echo "[omnimedia] Packaging macOS (.dmg + .zip) installers..."
        npm run dist:mac
        ;;
      MINGW*|MSYS*|CYGWIN*)
        echo "[omnimedia] Packaging Windows (NSIS .exe) installer..."
        npm run dist:win
        ;;
      *)
        echo "[omnimedia] Packaging Linux (.AppImage + .deb) installers..."
        npm run dist:linux
        ;;
    esac
    ;;

  test-all)
    ensure_node_deps
    ensure_icons
    echo "[omnimedia] 1/2 Running Desktop Monorepo & Runtime Bridge test suite..."
    npm run test:desktop
    echo "[omnimedia] 2/2 Running Python backend pytest suite..."
    python3 -m pytest -q "$@"
    ;;

  doctor)
    run_doctor
    ;;

  help|--help|-h|*)
    echo "Usage: scripts/omnimedia.sh <command>"
    echo ""
    echo "Commands:"
    echo "  dev-web       Run FastAPI + Vanilla ES6 Web Workbench on 127.0.0.1:8765"
    echo "  dev-desktop   Launch Electron Desktop App (with automatic FastAPI supervisor)"
    echo "  pack-desktop  Build unpacked Electron bundle into release/"
    echo "  dist-all      Build OS-native desktop installer (.dmg / .exe / .AppImage + .deb)"
    echo "  test-all      Run both Desktop Node tests and Python pytest suite"
    echo "  doctor        Inspect full-stack Web + Electron + Python + FFmpeg environment"
    if [[ "$CMD" != "help" && "$CMD" != "--help" && "$CMD" != "-h" ]]; then
      exit 1
    fi
    ;;
esac
