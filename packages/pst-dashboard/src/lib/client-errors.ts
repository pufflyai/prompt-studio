import { clipClientErrorText } from "pst-extensions/bridge/contract";
import { buildApiUrl, readRuntimeConfig } from "./api";
import { readBrowserSession } from "./browser-session";

const connectionId = globalThis.crypto?.randomUUID?.();

type View = { extensionId: string; id: string };
export const clientErrorBody = (error: unknown, token: string, view?: View) => {
  const safe = (text: string) => {
    const redacted = text.replaceAll(/\/\.pc\/frames\/[\w-]+/g, "/.pc/frames/[Redacted]");
    return clipClientErrorText(token ? redacted.replaceAll(token, "[Redacted]") : redacted);
  };
  const describe = (value: unknown) => {
    const record = value as { message?: unknown; stack?: unknown } | null;
    return {
      message: safe(typeof record?.message === "string" ? record.message : String(value)),
      stack: typeof record?.stack === "string" ? safe(record.stack) : undefined,
    };
  };
  const causes = [];
  if (view && !(error instanceof Error)) {
    const reported = (error as { causes?: unknown })?.causes;
    if (Array.isArray(reported)) causes.push(...reported.slice(0, 16).map(describe));
  } else {
    let current = error;
    const seen = new Set([current]);
    while (current instanceof Error && current.cause !== undefined && !seen.has(current.cause) && causes.length < 16) {
      current = current.cause;
      seen.add(current);
      causes.push(describe(current));
    }
  }
  return {
    ...describe(error),
    connectionId,
    causes,
    source: view ? "webview" : "dashboard",
    extensionId: view && safe(view.extensionId),
    viewId: view && safe(view.id),
    url: safe(globalThis.location?.pathname ?? "/"),
    appVersion: safe(readRuntimeConfig()?.version ?? "dev"),
  };
};
export const reportClientError = async (error: unknown, view?: View) => {
  try {
    const token = readBrowserSession() ?? "";
    await fetch(buildApiUrl("/v1/client-errors"), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(clientErrorBody(error, token, view)),
    });
  } catch {
    /* Reporting must never start another unhandled rejection. */
  }
};
export const observeClientErrors = () => {
  window.addEventListener("error", (event) => void reportClientError(event.error ?? event.message));
  window.addEventListener("unhandledrejection", (event) => void reportClientError(event.reason));
};
