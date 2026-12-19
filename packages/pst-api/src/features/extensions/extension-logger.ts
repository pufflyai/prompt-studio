import type { ExtensionLoggerApi } from "pstdio-api-contracts/extension-kernel";
import { apiLogger } from "../../lib/logger";

export const createExtensionLogger = (extensionId: string): ExtensionLoggerApi => ({
  info: (message, metadata) =>
    apiLogger.info({ event: "extension.log", extensionId, metadata: metadata ?? {} }, message),
  warn: (message, metadata) =>
    apiLogger.warn({ event: "extension.log", extensionId, metadata: metadata ?? {} }, message),
  error: (message, metadata) => {
    const { err, ...fields } = metadata ?? {};
    apiLogger.error({ event: "extension.log", extensionId, metadata: fields, ...(err ? { err } : {}) }, message);
  },
});

export const logCommandFailure = (extensionId: string, commandId: string, err: unknown) =>
  apiLogger.error({ event: "extension.command.failed", commandId, extensionId, err }, "Extension command failed");
