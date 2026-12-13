import type { CommandExecutionResult } from "@pstdio/sdk/api";
import { type ExtensionReloadTarget, extensionReloadRequiredCode } from "pstdio-api-contracts/extension-host";
import { collectExtensionCommandNotifications } from "./command-outcome";

interface CommandNotice {
  type: "info" | "success" | "warning" | "error";
  title: string;
  description?: string;
}

export const surfaceWebviewCommandOutcome = (
  response: CommandExecutionResult,
  show: (notice: CommandNotice) => unknown,
  requireReload?: (target: ExtensionReloadTarget) => void,
) => {
  const { outcome } = response;
  if (!outcome.ok && requireReload) {
    for (const { code, extensionId, metadata } of outcome.diagnostics ?? []) {
      if (code !== extensionReloadRequiredCode || !extensionId) continue;
      const instanceId = metadata?.instanceId;
      requireReload({ extensionId, instanceId: typeof instanceId === "string" ? instanceId : undefined });
    }
  }
  for (const notification of collectExtensionCommandNotifications(response)) {
    show({ type: notification.level, title: notification.title, description: notification.message });
  }
};
