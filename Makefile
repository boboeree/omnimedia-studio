.PHONY: help dev-web dev-desktop icons pack-desktop dist-linux dist-mac dist-win dist-all test-py test-desktop test-all doctor

SHELL := /bin/bash

help:
	@echo "OmniMedia Studio (声浪工坊) v3.0 — Unified Web + Electron Monorepo"
	@echo ""
	@echo "  make dev-web       Start Web + FastAPI workbench on http://127.0.0.1:8765"
	@echo "  make dev-desktop   Launch Electron Desktop application (auto-spawns FastAPI)"
	@echo "  make icons         Generate high-DPI Editorial Broadcast desktop & tray icons"
	@echo "  make pack-desktop  Build unpacked Electron desktop bundle into release/"
	@echo "  make dist-linux    Package Linux .AppImage & .deb installers"
	@echo "  make dist-mac      Package macOS .dmg & .zip installers"
	@echo "  make dist-win      Package Windows NSIS .exe installer"
	@echo "  make dist-all      Build desktop distribution bundles for current host OS"
	@echo "  make test-py       Run Python pytest suite"
	@echo "  make test-desktop  Run Node/Electron monorepo & runtime bridge tests"
	@echo "  make test-all      Run full Python + Desktop monorepo test suite"
	@echo "  make doctor        Inspect Python, FFmpeg, yt-dlp, Node, Electron & JianYing paths"

dev-web:
	@bash scripts/omnimedia.sh dev-web

dev-desktop:
	@bash scripts/omnimedia.sh dev-desktop

icons:
	@python3 scripts/generate_desktop_icons.py

pack-desktop:
	@bash scripts/omnimedia.sh pack-desktop

dist-linux:
	@npm run dist:linux

dist-mac:
	@npm run dist:mac

dist-win:
	@npm run dist:win

dist-all:
	@bash scripts/omnimedia.sh dist-all

test-py:
	@npm run test:py

test-desktop:
	@npm run test:desktop

test-all:
	@bash scripts/omnimedia.sh test-all

doctor:
	@bash scripts/omnimedia.sh doctor
