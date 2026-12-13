import { createHmac } from "node:crypto";
import {
  type CloudWorkspaceRequest,
  type CloudWorkspaceSession,
  cloudWorkspaceRequestSchema,
} from "pstdio-api-contracts";
import { z } from "zod";
import { readBoundedBody } from "../../features/extensions/extension-connection-transport";
import { AccountRequestError } from "./account-errors";
import { managerOriginSchema } from "./manager-client";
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

function workspaceUrl(address: string, path: string) {
  const base = new URL(address);
  const target = new URL(`${address}${path}`);
  const prefix = base.pathname === "/" ? "/v1/" : `${base.pathname}/v1/`;
  if (target.origin !== base.origin || target.hash || !target.pathname.startsWith(prefix))
    throw new AccountRequestError("Invalid Cloud Workspaces request.");
  return target;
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
      .then(async (value) => {
        const parsed = access.safeParse(value);
        if (!parsed.success) throw new AccountRequestError("Cloud Workspaces are unavailable on this deployment.");
        const grant = {
          login,
          base: parsed.data.workspace_api_base_url,
          token: parsed.data.access_token,
          expires: Date.parse(parsed.data.expires_at),
        };
        if (grant.expires <= Date.now() || !matchesDeviceLogin(login, await input.current()))
          throw new AccountRequestError("The Cloud account changed. Refresh Cloud Workspaces and try again.");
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
    const { expected } = request;
    if (
      login.accountId !== expected.accountId ||
      login.deviceId !== expected.deviceId ||
      login.managerOrigin !== expected.managerOrigin ||
      workspaceSession(login).generation !== expected.generation
    )
      throw new AccountRequestError("The Cloud account changed. Refresh Cloud Workspaces and try again.");
    const grant = await authenticate(login);
    signal?.throwIfAborted();
    const url = workspaceUrl(grant.base, request.path);
    if (!matchesDeviceLogin(login, await input.current()))
      throw new AccountRequestError("The Cloud account changed. Refresh Cloud Workspaces and try again.");

    const response = await fetch(url, {
      method: request.method,
      headers: {
        authorization: `Bearer ${grant.token}`,
        ...(request.body !== undefined ? { "content-type": "application/json" } : {}),
        ...(request.idempotencyKey ? { "idempotency-key": request.idempotencyKey } : {}),
      },
      body: request.body === undefined ? undefined : JSON.stringify(request.body),
      redirect: "error",
      signal: AbortSignal.any([input.shutdown, AbortSignal.timeout(45_000), ...(signal ? [signal] : [])]),
    });
    if (response.status === 401 && cached === grant) cached = undefined;
    const bytes = await readBoundedBody(response.body);
    if (!matchesDeviceLogin(login, await input.current()))
      throw new AccountRequestError("The Cloud account changed. Refresh Cloud Workspaces and try again.");
    const text = new TextDecoder().decode(bytes);
    return { status: response.status, ...(text && { body: JSON.parse(text) as unknown }) };
  };
}
