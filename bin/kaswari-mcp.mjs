#!/usr/bin/env node
/**
 * Package entry for kaswari-mcp.
 * Resolves this file's directory, then execs dist/index.js with the same stdio.
 * dist/index.js is produced by `npm run build` (tsc). A checkout without that
 * file exits here with a build instruction.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const entry = join(root, "dist", "index.js");

if (!existsSync(entry)) {
  console.error(
    "kaswari-mcp: dist/index.js is absent. In the plugin directory run npm install && npm run build. Set KASWARI_API_KEY to a kk_live_ or kk_test_ key before the next start."
  );
  process.exit(1);
}

const child = spawn(process.execPath, [entry], {
  cwd: root,
  stdio: "inherit",
  env: process.env,
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});

child.on("error", (err) => {
  console.error(`kaswari-mcp: failed to start dist/index.js: ${err.message}`);
  process.exit(1);
});
