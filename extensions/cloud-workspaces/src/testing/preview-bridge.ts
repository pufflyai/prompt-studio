import type { CommandContext, ExtensionContextBase } from "@pstdio/sdk/extensions";
import { diagnosticError } from "../command-diagnostics";
import { connectionApi } from "./connection";
import { openKitoPreview } from "./kito-workflow";

export async function requirePreviewBridge(ctx: ExtensionContextBase) {
  const path = (await ctx.settings.all()).previewBridgePath;
  if (typeof path !== "string" || !path.trim())
    throw diagnosticError("preview_helper_missing", "Set the Preview URL helper in Cloud Workspaces settings.");
  if (!(await Bun.file(path).exists()))
    throw diagnosticError("preview_helper_missing", "The configured Preview URL helper was not found on this device.");
  return path;
}

export async function openPreview(ctx: CommandContext, workspaceId: string, deploymentManaged: boolean) {
  if (deploymentManaged) return openKitoPreview(connectionApi(ctx.connections), workspaceId, ctx.signal);
  const bridge = await requirePreviewBridge(ctx);
  const result = await ctx.process.run({ command: ["bun", bridge, workspaceId], timeoutMs: 10 * 60_000 });
  if (result.exitCode !== 0)
    throw diagnosticError("preview_helper_failed", result.stderr.trim() || "Could not open the preview.");
  const { url, expiresAt } = JSON.parse(result.stdout) as { url: string; expiresAt: string };
  const link = new URL(url);
  if (link.protocol !== "https:" || link.username || link.password)
    throw diagnosticError("preview_url_invalid", "The app preview link must use HTTPS without embedded credentials.");
  return { workspaceId, url: link.href, expiresAt };
}
