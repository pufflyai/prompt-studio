import { buildApiUrl, readRuntimeConfig } from "./api";
import { readBrowserSession } from "./browser-session";

type View = { extensionId: string; id: string };
export const clientErrorBody = (error: unknown, token: string, view?: View) => {
  const safe = (text: string) => (token ? text.replaceAll(token, "[Redacted]") : text).slice(0, 8192);
  const describe = (value: unknown) => {
    const record = value as { message?: unknown; stack?: unknown } | null;
    return {
      message: safe(typeof record?.message === "string" ? record.message : String(value)),
      stack: typeof record?.stack === "string" ? safe(record.stack) : undefined,
    };
  };
  const causes = [];
  if (view) {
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
    causes,
    source: view ? "webview" : "dashboard",
    extensionId: view?.extensionId,
    viewId: view?.id,
    url: safe(globalThis.location?.pathname ?? "/"),
    appVersion: readRuntimeConfig()?.version ?? "dev",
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
