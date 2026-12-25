#!/usr/bin/env bash
# OmniMedia Studio (声浪工坊) v3.0 — Unified TypeScript + Python Monorepo CLI Orchestrator
# Supports: build | dev-web | dev-desktop | pack-desktop | dist-all | test-all | doctor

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

build_desktop_bridge() {
  echo "[omnimedia] Building @omnimedia/desktop-bridge (TypeScript -> packages/desktop-bridge/dist)..."
  npm --prefix "$ROOT_DIR/packages/desktop-bridge" run build
}

build_web_frontend() {
  if [[ -f "$ROOT_DIR/apps/web/package.json" && -d "$ROOT_DIR/apps/web/src" ]]; then
    echo "[omnimedia] Building @omnimedia/web (TypeScript + React + Vite -> apps/web/dist)..."
    npm --prefix "$ROOT_DIR/apps/web" run build
  fi
}

build_desktop_app() {
  echo "[omnimedia] Building @omnimedia/desktop (TypeScript -> apps/desktop/dist)..."
  npm --prefix "$ROOT_DIR/apps/desktop" run build
}

build_all_ts() {
  ensure_node_deps
  build_desktop_bridge
  build_web_frontend
  build_desktop_app
}

run_doctor() {
  if [[ -d "$ROOT_DIR/node_modules" ]]; then
    if [[ ! -f "$ROOT_DIR/packages/desktop-bridge/dist/index.js" ]]; then
      npm --prefix "$ROOT_DIR/packages/desktop-bridge" run build >/dev/null 2>&1 || true
    fi
    if [[ ! -f "$ROOT_DIR/apps/desktop/dist/main.js" ]]; then
      npm --prefix "$ROOT_DIR/apps/desktop" run build >/dev/null 2>&1 || true
    fi
  fi

  echo "===================================================================="
  echo "  OmniMedia Studio (声浪工坊) v3.0 — Monorepo Environment Doctor"
  echo "===================================================================="
  echo "Repo Root      : $ROOT_DIR"
  echo "Host OS / Arch : $(uname -s) / $(uname -m)"
  echo "Python         : $(python3 --version 2>&1 || echo 'MISSING')"
  echo "Node.js        : $(node -v 2>&1 || echo 'MISSING')"
  echo "NPM            : $(npm -v 2>&1 || echo 'MISSING')"
  echo "PNPM           : $(pnpm -v 2>&1 || echo 'optional (not installed)')"
  if [[ -x "$ROOT_DIR/node_modules/.bin/tsc" ]]; then
    echo "TypeScript     : $($ROOT_DIR/node_modules/.bin/tsc -v 2>&1)"
  else
    echo "TypeScript     : not yet installed (run: npm install)"
  fi
  if [[ -x "$ROOT_DIR/node_modules/.bin/vite" ]]; then
    echo "Vite           : $($ROOT_DIR/node_modules/.bin/vite -v 2>&1)"
  else
    echo "Vite           : not yet installed (run: npm install)"
  fi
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

  if [[ -f "$ROOT_DIR/packages/desktop-bridge/dist/index.js" && -f "$ROOT_DIR/apps/desktop/dist/main.js" ]]; then
    echo "TS Desktop Dist: BUILT (packages/desktop-bridge/dist + apps/desktop/dist)"
  else
    echo "TS Desktop Dist: NOT BUILT YET (run: bash scripts/omnimedia.sh build)"
  fi

  if [[ -f "$ROOT_DIR/apps/web/dist/index.html" ]]; then
    echo "Web Vite Dist  : BUILT (apps/web/dist/index.html)"
  else
    echo "Web Vite Dist  : NOT BUILT YET (run: npm --prefix apps/web run build)"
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
  build)
    build_all_ts
    ;;

  dev-web)
    ensure_node_deps
    build_desktop_bridge
    if [[ "${OMNIMEDIA_SKIP_WEB_BUILD:-0}" != "1" ]]; then
      build_web_frontend
    fi
    HOST="${OMNIMEDIA_HOST:-127.0.0.1}"
    PORT="${OMNIMEDIA_PORT:-8765}"
    echo "[omnimedia] Starting TypeScript/React Web + FastAPI Studio on http://${HOST}:${PORT} ..."
    exec python3 -m uvicorn apps.api.main:app --host "$HOST" --port "$PORT" --reload "$@"
    ;;

  dev-desktop)
    ensure_node_deps
    ensure_icons
    build_all_ts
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
    build_all_ts
    echo "[omnimedia] Building unpacked desktop application bundle into release/ ..."
    npm run pack:desktop
    ;;

  dist-all)
    ensure_node_deps
    python3 "$ROOT_DIR/scripts/generate_desktop_icons.py"
    build_all_ts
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
    build_all_ts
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
    echo "  build         Compile TypeScript desktop-bridge, React/Vite web, and Electron desktop"
    echo "  dev-web       Build Web + Bridge and run FastAPI Workbench on 127.0.0.1:8765"
    echo "  dev-desktop   Build full TypeScript stack and launch Electron Desktop App"
    echo "  pack-desktop  Build full TypeScript stack and unpacked Electron bundle into release/"
    echo "  dist-all      Build OS-native desktop installer (.dmg / .exe / .AppImage + .deb)"
    echo "  test-all      Build full TypeScript stack and run Desktop Node + Python pytest suites"
    echo "  doctor        Inspect full-stack TypeScript + React/Vite + Electron + Python environment"
    if [[ "$CMD" != "help" && "$CMD" != "--help" && "$CMD" != "-h" ]]; then
      exit 1
    fi
    ;;
esac
