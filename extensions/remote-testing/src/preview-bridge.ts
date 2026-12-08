import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { diagnosticError } from "./command-diagnostics";

export async function requirePreviewBridge(ctx: ExtensionContextBase) {
  const path = (await ctx.settings.all()).previewBridgePath;
  if (typeof path !== "string" || !path.trim())
    throw diagnosticError("preview_helper_missing", "Set the Preview URL helper in Remote Testing settings.");
  if (!(await Bun.file(path).exists()))
    throw diagnosticError("preview_helper_missing", "The configured Preview URL helper was not found on this device.");
  return path;
}
