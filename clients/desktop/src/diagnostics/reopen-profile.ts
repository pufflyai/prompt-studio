import { appendFile, mkdirSync } from "node:fs";
import { join } from "node:path";
import { app, ipcMain } from "electron";

// Temporary diagnostic only. Store numeric timings and predefined labels, no content or URLs.
const directory = process.env.BENCHMARK_EVIDENCE_DIR;
if (directory) {
  mkdirSync(directory, { recursive: true });
  const start = Date.now() - 1000 * process.uptime();
  const mark = (name: string, ...data: unknown[]) => {
    appendFile(
      join(directory, `profile-${process.pid}.txt`),
      `${JSON.stringify([Math.round(Date.now() - start), name, ...data])}\n`,
      () => {},
    );
  };
  mark("main");
  app.on("ready", () => mark("ready"));
  app.on("gpu-info-update", () => mark("gpu", app.getGPUFeatureStatus()));
  app.on("web-contents-created", (_, c) => {
    mark("webContents", c.id);
    c.on("did-start-navigation", () => mark("navigation", c.id));
    c.on("dom-ready", () => mark("dom", c.id));
    c.on("did-finish-load", () => mark("loaded", c.id));
  });
  ipcMain.on("diagnostic-reopen", (e, type: number, when: number, data: number[]) => {
    if (typeof when === "number" && typeof type === "number" && Array.isArray(data) && data.every(Number.isFinite)) {
      mark("page", e.sender.id, type, Math.round(when - start), ...data.map(Math.round));
    }
  });
}
