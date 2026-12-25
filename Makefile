.PHONY: help build dev-web dev-desktop icons pack-desktop dist-linux dist-mac dist-win dist-all test-py test-desktop test-all doctor

SHELL := /bin/bash

help:
	@echo "OmniMedia Studio (声浪工坊) v3.0 — Unified TypeScript Web + Electron + FastAPI Monorepo"
	@echo ""
	@echo "  make build         Build desktop-bridge (tsc), apps/web (vite), and apps/desktop (tsc)"
	@echo "  make dev-web       Build Web + Bridge and start FastAPI workbench on http://127.0.0.1:8765"
	@echo "  make dev-desktop   Build full TypeScript stack & launch Electron Desktop application"
	@echo "  make icons         Generate high-DPI Editorial Broadcast desktop & tray icons"
	@echo "  make pack-desktop  Build full TypeScript stack & unpacked Electron bundle into release/"
	@echo "  make dist-linux    Build full TypeScript stack & package Linux .AppImage & .deb installers"
	@echo "  make dist-mac      Build full TypeScript stack & package macOS .dmg & .zip installers"
	@echo "  make dist-win      Build full TypeScript stack & package Windows NSIS .exe installer"
	@echo "  make dist-all      Build desktop distribution bundles for current host OS"
	@echo "  make test-py       Run Python pytest suite"
	@echo "  make test-desktop  Build desktop TypeScript modules & run Node/Electron monorepo tests"
	@echo "  make test-all      Build full TypeScript stack & run Python + Desktop test suites"
	@echo "  make doctor        Inspect TypeScript, Vite, Python, FFmpeg, Electron & JianYing paths"

build:
	@bash scripts/omnimedia.sh build

dev-web:
	@bash scripts/omnimedia.sh dev-web

dev-desktop:
	@bash scripts/omnimedia.sh dev-desktop

icons:
	@python3 scripts/generate_desktop_icons.py

pack-desktop:
	@bash scripts/omnimedia.sh pack-desktop

dist-linux: build
	@npm run dist:linux

dist-mac: build
	@npm run dist:mac

dist-win: build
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
