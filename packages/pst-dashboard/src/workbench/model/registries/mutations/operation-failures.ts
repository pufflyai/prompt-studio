import { PstdioApiError, PstdioConnectionError } from "@pstdio/sdk/client";
import { CommandOutcomeError } from "@pstdio/sdk/extensions";

export const classifyApiWrite = (error: unknown) => {
  if (error instanceof CommandOutcomeError) {
    // The server compares revisions before it writes, so nothing was saved.
    const unsaved = error.outcome.error?.name === "StorageRevisionChangedError";
    return unsaved || error.outcome.status === "rejected" ? "rejected" : "unknown";
  }
  if (error instanceof PstdioConnectionError || error instanceof SyntaxError) return "unknown";
  if (error instanceof PstdioApiError && (error.status === 408 || error.status >= 500)) return "unknown";
  if (error instanceof DOMException && error.name === "AbortError") return "unknown";
  return "rejected";
};
