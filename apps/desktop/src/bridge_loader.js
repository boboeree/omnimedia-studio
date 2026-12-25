"use strict";

/**
 * Resolves `@omnimedia/desktop-bridge` identically in:
 *   1. Monorepo development (`../../../packages/desktop-bridge` or workspace `node_modules`)
 *   2. Packaged Electron `app.asar` (`process.resourcesPath/backend/packages/desktop-bridge`)
 */

const fs = require("node:fs");
const path = require("node:path");

function loadDesktopBridge() {
  const candidates = [];

  if (process.resourcesPath) {
    candidates.push(
      path.join(process.resourcesPath, "backend", "packages", "desktop-bridge")
    );
  }
  candidates.push(path.resolve(__dirname, "../../../packages/desktop-bridge"));

  for (const dir of candidates) {
    const entry = path.join(dir, "index.js");
    if (fs.existsSync(entry)) {
      return require(entry);
    }
  }

  return require("@omnimedia/desktop-bridge");
}

module.exports = loadDesktopBridge();
