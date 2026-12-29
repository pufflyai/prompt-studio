import { createHash } from "node:crypto";
import {
  defineConnection,
  type ExtensionConnectionRequest,
  type ExtensionConnectionsApi,
  type ExtensionContextBase,
  l10n,
  params,
} from "@pstdio/sdk/extensions";
import { deployedConnectionId } from "./lab-navigation";
import { type ControllerMachine, machinePath } from "./machines";
import { PocketCoderError, connection as runnerConnection } from "./testing/connection";

export const deployedConnection = defineConnection({
  id: deployedConnectionId,
  scope: "global",
  label: l10n("cloud-workspaces.deployed-pocketcoder-controller", "Deployed PocketCoder controller"),
  transport: "http",
  auth: { type: "bearer" },
  allowedMethods: ["GET", "POST"],
  allowedPathPrefixes: ["/v1/templates", "/v1/workspaces"],
  check: { method: "GET", path: "/v1/templates?limit=1" },
});

export const deployedSettings = {
  previewBridgePath: {
    type: "string",
    title: l10n("cloud-workspaces.preview-helper.title", "Preview URL helper"),
    scope: "device",
    default: "",
    description: l10n(
      "cloud-workspaces.preview-helper.description",
      "Operator-managed TypeScript helper on this device that returns an expiring HTTPS preview URL.",
    ),
  },
  monitoringDefaultHourlyUsd: {
    type: "string",
    default: "",
    title: l10n("cloud-workspaces.monitoring-default-rate", "Default workspace hourly rate (USD)"),
    scope: "device",
    description: l10n(
      "cloud-workspaces.monitoring-default-rate-description",
      "USD per ready hour. Set a single rate to estimate total cost on any controller with workspace activity.",
    ),
  },
  monitoringHourlyUsd: {
    type: "string",
    title: l10n("cloud-workspaces.monitoring-rates", "Workspace hourly rates (USD)"),
    scope: "device",
    default: "",
    description: l10n(
      "cloud-workspaces.monitoring-rates-description",
      'Map template names to USD per ready hour, for example {"app-preview": 0.22}. Current rates also apply to retained history.',
    ),
  },
  deployedName: {
    type: "string",
    title: l10n("cloud-workspaces.deployed-instance-name", "Deployed instance name"),
    scope: "project",
    default: "Deployed PocketCoder",
  },
} as const;

export function deployedName(settings: Record<string, unknown>, access?: WorkspaceAccess) {
  let origin: string | undefined;
  if (access && usesCloudAccount(access)) origin = access.session.managerOrigin;
  else if (access && "signedOutOrigin" in access) origin = access.signedOutOrigin;
  if (origin) {
    const host = new URL(origin).host;
    return host === "base.prompt.studio" ? "Prompt Studio Cloud" : host;
  }
  const name = settings.deployedName;
  return (typeof name === "string" && name.trim()) || deployedSettings.deployedName.default;
}

type Connections = Pick<ExtensionConnectionsApi, "request">;
type WorkspaceContext = Pick<ExtensionContextBase, "account" | "connections">;
type WorkspaceSession = NonNullable<Awaited<ReturnType<WorkspaceContext["account"]["workspaceSession"]>>>;
export type WorkspaceAccess =
  | Connections
  | (Connections & { runner: true })
  | { account: WorkspaceContext["account"]; session: WorkspaceSession }
  | { signedOutOrigin: string };

const signInRequired = "Sign in to the selected Cloud deployment to access workspaces.";
const signInChanged = "The Cloud sign-in changed. Open the workspace again and retry the action.";

export function usesCloudAccount(access: WorkspaceAccess) {
  return "session" in access;
}

export const expectedCloudSignInParam = params.text({
  label: l10n("cloud-workspaces.expected-sign-in", "Expected Cloud sign-in"),
});

export function workspaceAccountKey(access: WorkspaceAccess) {
  if (!usesCloudAccount(access)) return null;
  const { managerOrigin, accountId } = access.session;
  return createHash("sha256")
    .update(JSON.stringify([managerOrigin, accountId]))
    .digest("base64url");
}

export function workspaceSignIn(access: WorkspaceAccess) {
  if ("signedOutOrigin" in access) throw new Error(signInRequired);
  if ("runner" in access) return "runner";
  return usesCloudAccount(access) ? access.session.generation : "legacy";
}

export async function workspaceAccess(
  ctx: WorkspaceContext,
  expectedGeneration?: string | null,
): Promise<WorkspaceAccess> {
  if (expectedGeneration === null || expectedGeneration === "legacy") return ctx.connections;
  if (expectedGeneration === "runner")
    return { runner: true, request: (_id, request) => ctx.connections.request(runnerConnection.id, request) };
  // An older host can still open the existing connection-backed views.
  if (!ctx.account.workspaceSession) {
    if (expectedGeneration !== undefined) throw new Error(signInChanged);
    return ctx.connections;
  }
  const session = await ctx.account.workspaceSession();
  if (!session) {
    if (expectedGeneration !== undefined) throw new Error(signInChanged);
    return { signedOutOrigin: (await ctx.account.deployment()).managerOrigin };
  }
  const access = { account: ctx.account, session };
  const account = workspaceAccountKey(access);
  if (
    expectedGeneration !== undefined &&
    expectedGeneration !== workspaceSignIn(access) &&
    (!account || expectedGeneration !== `account:${account}`)
  )
    throw new Error(signInChanged);
  return access;
}

export async function workspaceTargetAccess(ctx: WorkspaceContext, binding?: string, generation?: string) {
  const access = await workspaceAccess(ctx, generation ?? binding);
  if (binding?.startsWith("account:") && binding !== `account:${workspaceAccountKey(access)}`)
    throw new Error(signInChanged);
  return access;
}

type WorkspaceRequest = Omit<ExtensionConnectionRequest, "method"> & { method: "GET" | "POST" | "DELETE" };
type Page<T> = { items: T[]; next_cursor: string | null };

function rejectsWorkspaceActivity(status: number, error: unknown) {
  if (status === 404) return true;
  // Older controllers interpret "activity" as the ID on the workspace detail route.
  return (
    status === 400 &&
    error !== null &&
    typeof error === "object" &&
    "code" in error &&
    error.code === "validation.invalid" &&
    "message" in error &&
    typeof error.message === "string" &&
    error.message.startsWith("id:")
  );
}

function needsDeviceSignIn(error: unknown) {
  if (error === "sign_in_again") return true;
  if (!error || typeof error !== "object" || !("code" in error) || !("details" in error)) return false;
  const { code, details } = error;
  return (
    code === "auth.invalid_key" &&
    details !== null &&
    typeof details === "object" &&
    "reason" in details &&
    details.reason === "sign_in_again"
  );
}

function cloudFailure(status: number, body: unknown) {
  if (status === 401) return signInRequired;
  if (status === 404) return "This workspace or template is unavailable on the selected Cloud deployment.";
  if (status === 403) return "The selected Cloud deployment denied this workspace action.";
  const error = body && typeof body === "object" && "error" in body ? body.error : undefined;
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string")
    return error.message;
  return `The selected Cloud deployment returned HTTP ${status}.`;
}

const errorField = (body: unknown, key: string): unknown =>
  body && typeof body === "object" ? (body as Record<string, unknown>)[key] : undefined;

function legacyFailure(status: number, body: unknown, request: WorkspaceRequest) {
  const failure = (message: string) => Object.assign(new Error(message), { status });
  const error = errorField(body, "error");
  if (status === 401) {
    if (needsDeviceSignIn(error)) {
      return Object.assign(
        failure(
          "Run pcd auth logout and pcd auth login with the same credential file, then replace the session token in Cloud Control settings.",
        ),
        { sessionExpired: true },
      );
    }
    return failure("Update the deployed controller credential in Cloud Control settings.");
  }
  if (request.path.split("?", 1)[0] === "/v1/workspaces/activity" && rejectsWorkspaceActivity(status, error)) {
    return failure("This PocketCoder controller does not provide workspace activity.");
  }
  if (status === 403) {
    if (request.method === "GET") return failure("The deployed controller credential lacks permission for this view.");
    if (request.path.endsWith("/cancel"))
      return failure("Stopping a deployed workspace requires a controller key with workspaces:cancel permission.");
    return failure("Launching a deployed workspace requires workspaces:create and access to its template.");
  }
  const message = errorField(body, "message");
  return failure(typeof message === "string" ? message : `The deployed controller returned HTTP ${status}.`);
}

async function requestDeployed<T>(access: WorkspaceAccess, request: WorkspaceRequest) {
  if ("signedOutOrigin" in access) throw new Error(signInRequired);
  const { method, path } = request;
  const cloud = usesCloudAccount(access);
  request.signal?.throwIfAborted();
  const { body, status } = cloud
    ? await access.account.workspaceRequest({
        expected: access.session,
        method,
        path,
        body: request.body,
        idempotencyKey: request.headers?.["Idempotency-Key"],
      })
    : await access.request<T>(deployedConnection.id, { timeoutMs: 25_000, ...request });
  request.signal?.throwIfAborted();
  if (status >= 200 && status < 300) return body as T;
  if ("runner" in access) {
    const message = errorField(errorField(body, "error"), "message");
    throw new PocketCoderError(status, typeof message === "string" ? message : "Request failed.");
  }
  if (!cloud) throw legacyFailure(status, body, request);
  const code = errorField(errorField(body, "error"), "code");
  throw Object.assign(new Error(cloudFailure(status, body)), { status, code });
}

export const getDeployed = <T>(connections: WorkspaceAccess, path: string, signal?: AbortSignal) =>
  requestDeployed<T>(connections, { method: "GET", path, signal });

export const cancelDeployedWorkspace = (connections: WorkspaceAccess, id: string, signal?: AbortSignal) =>
  requestDeployed<ControllerMachine>(connections, { method: "POST", path: `${machinePath(id)}/cancel`, signal });

export const createDeployedWorkspace = (
  connections: WorkspaceAccess,
  input: { name: string; version: string; externalId: string; idempotencyKey: string },
  signal?: AbortSignal,
) =>
  requestDeployed<ControllerMachine>(connections, {
    method: "POST",
    path: "/v1/workspaces",
    headers: { "Content-Type": "application/json", "Idempotency-Key": input.idempotencyKey },
    body: {
      external_id: input.externalId,
      template: { name: input.name, version: input.version },
      metadata: { purpose: "pocketcoder-lab" },
    },
    signal,
  });

export function openNamedDeployedPreview(access: WorkspaceAccess, id: string, name: string, signal?: AbortSignal) {
  return requestDeployed<{ url: string; expires_at: string }>(access, {
    method: "POST",
    path: `${machinePath(id)}/previews/${encodeURIComponent(name)}`,
    signal,
  });
}

export async function* deployedItems<T>(connections: WorkspaceAccess, path: string) {
  const query = new URLSearchParams({ limit: "100" });
  let cursor: string | null;
  do {
    const page = await getDeployed<Page<T>>(connections, `${path}?${query}`);
    yield* page.items;
    cursor = page.next_cursor;
    if (cursor) query.set("cursor", cursor);
  } while (cursor);
}

export async function listDeployed<T>(connections: WorkspaceAccess, path: string) {
  const items: T[] = [];
  for await (const item of deployedItems<T>(connections, path)) items.push(item);
  return items;
}

export async function deployedStatus(connections: WorkspaceAccess) {
  if ("signedOutOrigin" in connections) return { state: "Setup required", error: signInRequired };
  try {
    await getDeployed(connections, deployedConnection.check.path);
    return { state: "Connected", error: "" };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof Error && "sessionExpired" in error && error.sessionExpired === true) {
      return { state: "Setup required", error: message };
    }
    if (message.includes("is not configured:")) {
      return { state: "Setup required", error: "Set the deployed controller connection in Cloud Control settings." };
    }
    return { state: "Unavailable", error: message };
  }
}
