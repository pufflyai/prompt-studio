import {
  BROWSER_LOGIN_FRAGMENT_PARAM,
  RUNTIME_WEBSOCKET_PROTOCOL,
  WEBSOCKET_CREDENTIAL_PROTOCOL_PREFIX,
} from "pst-api-contracts";
import { resolveApiBaseUrl } from "./runtime-config";

const STORAGE_KEY = "pstdio.browserSession";

// The browser scopes localStorage to the exact origin, port included, and never sends it on its
// own. So other local servers never see the secret, and two runtimes keep separate sessions
// (ADR 0057).
export const browserSessionStorageKey = (apiUrl: string, pageUrl = globalThis.location?.href) => {
  const base = pageUrl ?? "http://localhost/";
  const origin = new URL(apiUrl || "/", base).origin.replace(/^ws/, "http");
  if (origin === new URL(base).origin) return STORAGE_KEY;
  return `${STORAGE_KEY}:${origin}`;
};

export const readBrowserSession = (apiUrl = resolveApiBaseUrl()) =>
  globalThis.localStorage?.getItem(browserSessionStorageKey(apiUrl)) ?? undefined;

export const storeBrowserSession = (secret: string) =>
  globalThis.localStorage.setItem(browserSessionStorageKey(resolveApiBaseUrl()), secret);

export const takeBrowserLoginCode = (hash: string) => {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const code = params.get(BROWSER_LOGIN_FRAGMENT_PARAM);
  params.delete(BROWSER_LOGIN_FRAGMENT_PARAM);
  const rest = params.toString();
  return { code, hash: rest ? `#${rest}` : "" };
};

// A desktop can load public assets while its runtime prepares the authenticated login link.
export const waitForBrowserLoginLink = (
  target: Pick<EventTarget, "addEventListener" | "removeEventListener"> & { location: Pick<Location, "hash"> } = window,
  signal?: AbortSignal,
) => {
  if (signal?.aborted) return Promise.reject(signal.reason);
  const current = takeBrowserLoginCode(target.location.hash);
  if (current.code) return Promise.resolve(current);
  return new Promise<typeof current>((resolve, reject) => {
    const abort = () => {
      target.removeEventListener("hashchange", receive);
      reject(signal?.reason);
    };
    const receive = () => {
      const login = takeBrowserLoginCode(target.location.hash);
      if (!login.code) return;
      target.removeEventListener("hashchange", receive);
      signal?.removeEventListener("abort", abort);
      resolve(login);
    };
    target.addEventListener("hashchange", receive);
    signal?.addEventListener("abort", abort, { once: true });
  });
};

// Browsers cannot set headers on a WebSocket. The server selects the first protocol, so the
// secret goes second and is never echoed back.
export const browserSessionWebSocketProtocols = (secret: string | undefined) =>
  secret ? [RUNTIME_WEBSOCKET_PROTOCOL, `${WEBSOCKET_CREDENTIAL_PROTOCOL_PREFIX}${secret}`] : undefined;
