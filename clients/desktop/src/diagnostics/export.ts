import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { app, dialog, shell } from "electron";
import { bunExec } from "../bun-exec";
import { validateSidecarArtifact } from "../runtime/sidecar-artifact";

export const exportDiagnostics = async () => {
  const selected = await dialog.showSaveDialog({
    title: "Export diagnostics",
    defaultPath: `pstdio-diagnostics-${Date.now()}.zip`,
    filters: [{ name: "ZIP archive", extensions: ["zip"] }],
  });
  if (selected.canceled || !selected.filePath) return;
  const executable = await validateSidecarArtifact({
    resourcesPath: process.resourcesPath,
    platform: process.platform,
    arch: process.arch,
    appVersion: app.getVersion(),
  });
  const launch = bunExec(["diagnostics", "export", "--out", selected.filePath], process.env);
  await promisify(execFile)(executable, launch.args, { env: launch.env, windowsHide: true, timeout: 30_000 });
  shell.showItemInFolder(selected.filePath);
};

export const exportFromMenu = (logger: ReturnType<typeof import("pstdio-logging").createLogger>) => () => {
  void exportDiagnostics().catch((err) => {
    logger.error({ event: "desktop.diagnostics.failed", err }, "Export failed");
    dialog.showErrorBox("Could not export diagnostics", "Choose a new file in a writable folder and try again.");
  });
};
