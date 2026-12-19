import { createHmac } from "node:crypto";
import {
  type CloudWorkspaceRequest,
  type CloudWorkspaceSession,
  cloudWorkspaceRequestSchema,
} from "pstdio-api-contracts";
import { z } from "zod";
import { readProtectedResponse } from "../../features/extensions/extension-connection-transport";
import { AccountRequestError } from "./account-errors";
import { ManagerRequestDenied, managerOriginSchema } from "./manager-client";
import type { createNativeManagerCall } from "./native-manager-call";
import { type DeviceLogin, matchesDeviceLogin } from "./native-store";

const access = z.object({
  workspace_api_base_url: managerOriginSchema,
  access_token: z.string().min(1).max(4096),
  expires_at: z.iso.datetime(),
});

interface WorkspaceGrant {
  login: DeviceLogin;
  base: string;
  token: string;
  expires: number;
}

export function workspaceSession(login: DeviceLogin): CloudWorkspaceSession {
  const { accountId, deviceId, managerOrigin, token } = login;
  const generation = createHmac("sha256", token).update("prompt-studio:workspace-session:v1").digest("base64url");
  return { accountId, deviceId, managerOrigin, generation };
}

const changed = () => new AccountRequestError("The Cloud account changed. Refresh Cloud Workspaces and try again.");
const unavailable = () => new AccountRequestError("Cloud Workspaces are unavailable on this deployment.");

function assertExpectedSession(login: DeviceLogin, expected: CloudWorkspaceSession) {
  const session = workspaceSession(login);
  if (
    session.accountId !== expected.accountId ||
    session.deviceId !== expected.deviceId ||
    session.managerOrigin !== expected.managerOrigin ||
    session.generation !== expected.generation
  )
    throw changed();
}

function workspaceUrl(address: string, path: string) {
  const base = new URL(address);
  const target = new URL(`${address}${path}`);
  const prefix = base.pathname === "/" ? "/v1/" : `${base.pathname}/v1/`;
  if (target.origin !== base.origin || target.hash || !target.pathname.startsWith(prefix))
    throw new AccountRequestError("Invalid Cloud Workspaces request.");
  return target;
}

function workspaceReply(response: Response, body: unknown) {
  if (typeof body === "string") {
    const status = response.ok ? 502 : response.status;
    return { status, body: { error: `Cloud Workspaces returned HTTP ${status}.` } };
  }
  return { status: response.status, ...(body !== null && { body }) };
}

// Bun can reject fetch with a coded Error instead of the browser's TypeError.
const connectionErrors = new Set([
  "ConnectionRefused",
  "ConnectionClosed",
  "ConnectionReset",
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
]);

function workspaceReadUnavailable(error: unknown, response?: Response) {
  return (
    (response !== undefined && response.status >= 500) ||
    error instanceof TypeError ||
    (error instanceof Error && "code" in error && typeof error.code === "string" && connectionErrors.has(error.code)) ||
    (error instanceof DOMException && error.name === "TimeoutError") ||
    (error instanceof ManagerRequestDenied && error.status >= 500)
  );
}

function fetchWorkspace(url: URL, request: CloudWorkspaceRequest, token: string, signal: AbortSignal) {
  return fetch(url, {
    method: request.method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(request.body !== undefined ? { "content-type": "application/json" } : {}),
      ...(request.idempotencyKey ? { "idempotency-key": request.idempotencyKey } : {}),
    },
    body: request.body === undefined ? undefined : JSON.stringify(request.body),
    redirect: "error",
    signal,
  });
}

export function createNativeWorkspaceRequests(input: {
  current: () => Promise<DeviceLogin>;
  manager: ReturnType<typeof createNativeManagerCall>;
  shutdown: AbortSignal;
}) {
  let cached: WorkspaceGrant | undefined;
  let pending: { login: DeviceLogin; result: Promise<WorkspaceGrant> } | undefined;

  const authenticate = async (login: DeviceLogin): Promise<WorkspaceGrant> => {
    if (cached && matchesDeviceLogin(login, cached.login) && cached.expires - Date.now() > 15_000) return cached;
    if (pending && matchesDeviceLogin(login, pending.login)) return pending.result;
    const path = `/v1/devices/${encodeURIComponent(login.deviceId)}/workspace-access`;
    const result = input
      .manager(path, {}, login.token)
      .catch((error) => {
        if (error instanceof ManagerRequestDenied && [404, 405].includes(error.status)) throw unavailable();
        throw error;
      })
      .then(async (value) => {
        const parsed = access.safeParse(value);
        if (!parsed.success) throw unavailable();
        const grant = {
          login,
          base: parsed.data.workspace_api_base_url,
          token: parsed.data.access_token,
          expires: Date.parse(parsed.data.expires_at),
        };
        if (grant.expires <= Date.now() || !matchesDeviceLogin(login, await input.current())) throw changed();
        cached = grant;
        return grant;
      })
      .finally(() => {
        if (pending?.result === result) pending = undefined;
      });
    pending = { login, result };
    return result;
  };

  return async (raw: CloudWorkspaceRequest, signal?: AbortSignal) => {
    signal?.throwIfAborted();
    const request = cloudWorkspaceRequestSchema.parse(raw);
    const login = await input.current();
    assertExpectedSession(login, request.expected);
    let response: Response | undefined;
    try {
      const grant = await authenticate(login);
      signal?.throwIfAborted();
      const url = workspaceUrl(grant.base, request.path);
      if (!matchesDeviceLogin(login, await input.current())) throw changed();

      const cancellation = AbortSignal.any([input.shutdown, AbortSignal.timeout(45_000), signal ?? input.shutdown]);
      response = await fetchWorkspace(url, request, grant.token, cancellation);
      if (response.status === 401 && cached === grant) cached = undefined;
      const { body } = await readProtectedResponse(response, "authorization", [grant.token, login.token]);
      if (!matchesDeviceLogin(login, await input.current())) throw changed();
      return workspaceReply(response, body);
    } catch (error) {
      if (request.method !== "GET" || !workspaceReadUnavailable(error, response)) throw error;
      signal?.throwIfAborted();
      input.shutdown.throwIfAborted();
      if (!matchesDeviceLogin(login, await input.current())) throw changed();
      // When headers arrived before the interruption, keep any error status the service sent.
      return { status: response?.ok === false ? response.status : 503 };
    }
  };
}
