import {
  BROWSER_LOGIN_FRAGMENT_PARAM,
  RUNTIME_WEBSOCKET_PROTOCOL,
  WEBSOCKET_CREDENTIAL_PROTOCOL_PREFIX,
} from "pstdio-api-contracts";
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

export const rotateBrowserPaintCacheIdentity = (apiUrl = resolveApiBaseUrl()) => {
  // getRandomValues is available on HTTP origins too; this is a display namespace.
  const id = [...crypto.getRandomValues(new Uint32Array(4))].join("-");
  globalThis.localStorage?.setItem(`${browserSessionStorageKey(apiUrl)}.paint-cache`, id);
  return id;
};

export const browserPaintCacheIdentity = (apiUrl = resolveApiBaseUrl()) => {
  const key = `${browserSessionStorageKey(apiUrl)}.paint-cache`;
  const storage = globalThis.localStorage;
  return storage?.getItem(key) || rotateBrowserPaintCacheIdentity(apiUrl);
};
export const clearBrowserSession = (expected?: string, apiUrl = resolveApiBaseUrl()) => {
  const key = browserSessionStorageKey(apiUrl);
  // A delayed rejection from another window must not retire a freshly claimed session.
  if (expected !== undefined && globalThis.localStorage?.getItem(key) !== expected) return false;
  const identity = globalThis.localStorage?.getItem(`${key}.paint-cache`);
  if (identity) globalThis.localStorage?.removeItem(`pstdio.paint-account:${identity}`);
  globalThis.localStorage?.removeItem(key);
  globalThis.localStorage?.removeItem(`${key}.paint-cache`);
  return true;
};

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
) => {
  const current = takeBrowserLoginCode(target.location.hash);
  if (current.code) return Promise.resolve(current);
  return new Promise<typeof current>((resolve) => {
    const receive = () => {
      const login = takeBrowserLoginCode(target.location.hash);
      if (!login.code) return;
      target.removeEventListener("hashchange", receive);
      resolve(login);
    };
    target.addEventListener("hashchange", receive);
  });
};

// Browsers cannot set headers on a WebSocket. The server selects the first protocol, so the
// secret goes second and is never echoed back.
export const browserSessionWebSocketProtocols = (secret: string | undefined) =>
  secret ? [RUNTIME_WEBSOCKET_PROTOCOL, `${WEBSOCKET_CREDENTIAL_PROTOCOL_PREFIX}${secret}`] : undefined;
