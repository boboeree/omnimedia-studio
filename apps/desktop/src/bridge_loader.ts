/**
 * Resolves `@omnimedia/desktop-bridge` identically in:
 *   1. Monorepo development (`../../../packages/desktop-bridge/dist/index.js` or workspace `node_modules`)
 *   2. Packaged Electron `app.asar` (`process.resourcesPath/backend/packages/desktop-bridge/dist/index.js`)
 */

import * as fs from "node:fs";
import * as path from "node:path";
import type * as DesktopBridgeTypes from "@omnimedia/desktop-bridge";

export type DesktopBridgeModule = typeof DesktopBridgeTypes;

export function loadDesktopBridge(): DesktopBridgeModule {
  const candidateDirs: string[] = [];

  if (process.resourcesPath) {
    candidateDirs.push(
      path.join(process.resourcesPath, "backend", "packages", "desktop-bridge")
    );
  }
  candidateDirs.push(path.resolve(__dirname, "../../../packages/desktop-bridge"));

  for (const dir of candidateDirs) {
    for (const relEntry of [path.join("dist", "index.js"), "index.js"]) {
      const entry = path.join(dir, relEntry);
      if (fs.existsSync(entry)) {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        return require(entry) as DesktopBridgeModule;
      }
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require("@omnimedia/desktop-bridge") as DesktopBridgeModule;
}

export const bridge: DesktopBridgeModule = loadDesktopBridge();
export default bridge;
