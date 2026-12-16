import { randomBytes, timingSafeEqual } from "node:crypto";
import { WEBSOCKET_CREDENTIAL_PROTOCOL_PREFIX } from "pstdio-api-contracts";

const LOGIN_CODE_TTL_MS = 60_000;

export type BrowserSessions = ReturnType<typeof createBrowserSessions>;

export type RuntimeSecurity = {
  token: string;
  origin?: () => string | null;
  browserSessions?: BrowserSessions;
};

const tokenMatches = (candidate: string | undefined, expected: string) => {
  if (!candidate) return false;
  const candidateBytes = Buffer.from(candidate);
  const expectedBytes = Buffer.from(expected);
  return candidateBytes.length === expectedBytes.length && timingSafeEqual(candidateBytes, expectedBytes);
};

export const bearerToken = (request: Request) => {
  const authorization = request.headers.get("authorization");
  if (!authorization || !/^bearer\s+/i.test(authorization)) return undefined;
  return authorization.replace(/^bearer\s+/i, "").trim();
};

const webSocketCredential = (request: Request) =>
  request.headers
    .get("sec-websocket-protocol")
    ?.split(",")
    .map((protocol) => protocol.trim())
    .find((protocol) => protocol.startsWith(WEBSOCKET_CREDENTIAL_PROTOCOL_PREFIX))
    ?.slice(WEBSOCKET_CREDENTIAL_PROTOCOL_PREFIX.length);

const requestCredential = (request: Request) => bearerToken(request) ?? webSocketCredential(request);

const randomSecret = () => randomBytes(32).toString("base64url");

// The browser session has its own secret, never the runtime token. The browser keeps it in
// per-origin storage and sends it as a header, so other servers on 127.0.0.1 never receive it
// (ADR 0057). Only bearer holders can sign a browser in, through a single-use login code.
export const createBrowserSessions = (now = Date.now) => {
  const secret = randomSecret();
  const ownerSecret = randomSecret();
  const loginCodes = new Map<string, { expiresAt: number; owner: boolean }>();

  return {
    matches: (candidate: string | undefined) => tokenMatches(candidate, secret) || tokenMatches(candidate, ownerSecret),
    matchesOwner: (candidate: string | undefined) => tokenMatches(candidate, ownerSecret),
    createLoginCode: (options: { owner?: boolean } = {}) => {
      for (const [code, value] of loginCodes) {
        if (value.expiresAt <= now()) loginCodes.delete(code);
      }
      const code = randomSecret();
      loginCodes.set(code, { expiresAt: now() + LOGIN_CODE_TTL_MS, owner: options.owner === true });
      return code;
    },
    redeemLoginCode: (code: string) => {
      const value = loginCodes.get(code);
      loginCodes.delete(code);
      if (!value || value.expiresAt <= now()) return null;
      return value.owner ? ownerSecret : secret;
    },
  };
};

export const runtimeOrigin = (security: RuntimeSecurity) => security.origin?.() ?? null;

export const isRuntimeOriginAllowed = (request: Request, security: RuntimeSecurity) => {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  return origin === runtimeOrigin(security);
};

export const isRuntimeBearerAuthorized = (request: Request, security: RuntimeSecurity) =>
  tokenMatches(bearerToken(request), security.token);

export const isRuntimeRequestAuthorized = (request: Request, security: RuntimeSecurity) => {
  if (!isRuntimeOriginAllowed(request, security)) return false;
  const credential = requestCredential(request);
  if (tokenMatches(credential, security.token)) return true;
  return security.browserSessions?.matches(credential) ?? false;
};

/** Runtime bearer holders are programs; only the distinct signed-in browser credential is owner evidence. */
export const isRuntimeBrowserAuthorized = (request: Request, security: RuntimeSecurity) =>
  isRuntimeOriginAllowed(request, security) &&
  (security.browserSessions?.matchesOwner(requestCredential(request)) ?? false);

/** A separate native-owner credential never appears in ordinary API client configuration. */
export const isRuntimeOwnerBootstrapAuthorized = (request: Request, expected?: string) =>
  Boolean(expected && tokenMatches(request.headers.get("x-pstdio-owner-bootstrap") ?? undefined, expected));
