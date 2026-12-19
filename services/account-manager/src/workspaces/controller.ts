import { createHash } from "node:crypto";
import { z } from "zod";

export interface ControllerOptions {
  origin: string;
  operatorToken: string;
  issuer: string;
  templates: string[];
}

const runtimeScopes = [
  "templates:read",
  "workspaces:create",
  "workspaces:read",
  "workspaces:cancel",
  "logs:read",
  "conversations:read",
  "previews:open",
];
const principal = z.object({ id: z.uuid(), name: z.string(), templates: z.array(z.string()) });
const principals = z.object({ items: z.array(principal) });
const key = z.object({ key: z.object({ id: z.uuid() }).optional(), token: z.string().min(1) });
const keyLifetimeMs = 5 * 60_000;
const rotateBeforeMs = 60_000;
const maxCachedAccounts = 512;

interface Credential {
  token: string;
  expires: number;
}

export function workspacePrincipalName(issuer: string, accountId: string) {
  const digest = createHash("sha256")
    .update(JSON.stringify([issuer, accountId]))
    .digest("hex");
  return `pstdio-cloud-${digest}`;
}

export function createWorkspaceController(options: ControllerOptions, request = fetch) {
  const { origin, operatorToken, issuer, templates } = options;

  const send = (token: string, path: string, init?: RequestInit) =>
    request(new URL(path, origin), {
      ...init,
      redirect: "error",
      headers: {
        ...Object.fromEntries(new Headers(init?.headers)),
        authorization: `Bearer ${token}`,
      },
      signal: AbortSignal.any([AbortSignal.timeout(37_000), ...(init?.signal ? [init.signal] : [])]),
    });

  const manage = (method: "POST" | "PATCH", path: string, body: unknown) =>
    send(operatorToken, path, {
      method,
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    });

  const findPrincipal = async (name: string) => {
    const response = await send(operatorToken, "/v1/principals");
    if (!response.ok) throw new Error("Controller principal inventory unavailable");
    return principals.parse(await response.json()).items.find((item) => item.name === name);
  };

  const provision = async (name: string) => {
    const created = await manage("POST", "/v1/principals", { name, scopes: runtimeScopes, templates });
    if (created.status === 201) return principal.parse(await created.json());
    await created.body?.cancel();
    if (created.status === 409) {
      const current = await findPrincipal(name);
      if (current) return current;
    }
    throw new Error("Controller principal unavailable");
  };

  const credentials = new Map<string, Credential>();
  const pending = new Map<string, Promise<Credential>>();
  const issue = async (accountId: string, scopes: string[], expires: number) => {
    const name = workspacePrincipalName(issuer, accountId);
    const current = (await findPrincipal(name)) ?? (await provision(name));
    // Retain access to existing workspaces after a family is removed from launch policy.
    const permitted = [...new Set([...current.templates, ...templates])].sort();
    if (permitted.length !== current.templates.length) {
      const updated = await manage("PATCH", `/v1/principals/${current.id}`, { templates: permitted });
      await updated.body?.cancel();
      if (!updated.ok) throw new Error("Controller principal grants could not be updated");
    }
    const issued = await manage("POST", `/v1/principals/${current.id}/keys`, {
      request_id: crypto.randomUUID(),
      expires_at: new Date(expires).toISOString(),
      scopes,
      templates: permitted,
    });
    if (!issued.ok) throw new Error("Controller credential unavailable");
    const issuedKey = key.parse(await issued.json());
    return { token: issuedKey.token, expires, principalId: current.id, keyId: issuedKey.key?.id };
  };

  const credential = async (accountId: string) => {
    const cached = credentials.get(accountId);
    credentials.delete(accountId);
    if (cached && Date.now() + rotateBeforeMs < cached.expires) {
      credentials.set(accountId, cached);
      return cached;
    }
    const inProgress = pending.get(accountId);
    if (inProgress) return inProgress;
    if (pending.size >= maxCachedAccounts) throw new Error("Controller authorization busy");
    const next = issue(accountId, runtimeScopes, Date.now() + keyLifetimeMs)
      .then((value) => {
        if (credentials.size >= maxCachedAccounts) credentials.delete(credentials.keys().next().value!);
        credentials.set(accountId, value);
        return value;
      })
      .finally(() => pending.delete(accountId));
    pending.set(accountId, next);
    return next;
  };

  const withCredential = async <T>(
    accountId: string,
    use: (request: (path: string, init?: RequestInit) => Promise<Response>) => Promise<T>,
  ) => {
    const { token } = await credential(accountId);
    const request = async (path: string, init?: RequestInit) => {
      const response = await send(token, path, init);
      if (response.status === 401 && credentials.get(accountId)?.token === token) credentials.delete(accountId);
      return response;
    };
    return use(request);
  };
  // A preview grant and its view cookie stay bound to the issuing key, so the key must
  // outlive the runtime credential. It can only open previews and is never cached.
  const previewCredential = async (accountId: string, expires: number) => {
    const { token, principalId, keyId } = await issue(accountId, ["previews:open"], expires);
    if (!keyId) throw new Error("Missing controller preview key ID");
    return { principalId, keyId, expires, request: (path: string, init?: RequestInit) => send(token, path, init) };
  };
  // The account credential has no template write scope. The controller accepts
  // repeat publication only when the immutable manifest is identical.
  async function publishRuntime(manifest: { metadata: { name: string }; spec: { version: string } }) {
    const response = await manage("POST", "/v1/templates", { manifest });
    if (!response.ok) {
      await response.body?.cancel();
      return false;
    }
    const item = await response.json();
    return (
      item.name === manifest.metadata.name &&
      item.version === manifest.spec.version &&
      (item.status === "active" || item.status === "available")
    );
  }
  return { withCredential, previewCredential, publishRuntime };
}
