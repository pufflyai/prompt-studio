import { uuid, WorkflowError } from "./routes";

export const controllerRequest = (origin: string, path: string, key: string, input?: unknown) =>
  fetch(origin + path, {
    method: input === undefined ? "GET" : "POST",
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: input === undefined ? undefined : JSON.stringify(input),
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });

type Workspace = { state: string; deadline_at: string; template: { name: string }; metadata: { purpose?: string } };
type Routes = {
  origin: (id: string) => string;
  ensure: (id: string, expiresAt: number) => Promise<void>;
  healthy: (origin: string, id: string) => Promise<boolean>;
};

async function workspaceDeadline(controller: string, id: string, key: string) {
  if (!uuid.test(id)) throw new WorkflowError(400, "Choose a preview workspace.");
  const check = await controllerRequest(controller, "/v1/workspaces/" + id, key);
  if (!check.ok) throw new WorkflowError(check.status, "The preview workspace is unavailable to this key.");
  const workspace = (await check.json()) as Workspace;
  if (workspace.metadata.purpose !== "pstdio-preview" || workspace.template.name !== "prompt-studio-preview-branch")
    throw new WorkflowError(400, "Choose a Prompt Studio preview workspace.");
  if (workspace.state !== "ready") throw new WorkflowError(409, "The preview workspace is not ready.");
  const expiresAt = Math.min(Date.parse(workspace.deadline_at), Date.now() + 90 * 60_000);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now())
    throw new WorkflowError(410, "The preview workspace expired.");
  return expiresAt;
}

async function invite(controller: string, relay: string, key: string, expiresAt: number, origin: string, id: string) {
  const response = await controllerRequest(controller, relay + "/invite", key, {});
  if (!response.ok) throw new WorkflowError(response.status, "Could not create a browser invitation.");
  const invitation = (await response.json()) as { invite: string; expiresAt: string };
  if (!/^[A-Za-z0-9_-]{43}$/.test(invitation.invite) || Date.parse(invitation.expiresAt) !== expiresAt)
    throw new Error("Invalid preview invitation.");
  return {
    workspaceId: id,
    url: origin + "/__preview/#invite=" + invitation.invite,
    expiresAt: invitation.expiresAt,
  };
}

async function readConfig(prepared: Response, origin: string, expiresAt: number, leased: boolean) {
  const config = (await prepared.json().catch(() => null)) as {
    origin?: string;
    expiresAt?: number;
    leased?: boolean;
  } | null;
  if (config?.origin !== origin || !config.expiresAt || (config.leased === true) !== leased)
    throw new WorkflowError(409, "Start a preview with the current isolated preview template.");
  if (config.expiresAt > expiresAt) {
    if (leased) throw new WorkflowError(425, "Refreshing preview access.");
    throw new WorkflowError(409, "Unexpected preview expiry.");
  }
  return { expiresAt: config.expiresAt };
}

export function createPreviewOpener(controller: string, routes: Routes) {
  return async (id: string, key: string, deadline?: number) => {
    const lifetime = await workspaceDeadline(controller, id, key);
    const expiresAt = Math.min(lifetime, deadline ?? lifetime);
    const origin = routes.origin(id);
    const relay = "/v1/workspaces/" + id + "/services/preview-admin";
    const prepared = await controllerRequest(controller, relay + "/prepare", key, {
      workspaceId: id,
      ...(deadline === undefined ? {} : { leased: true }),
      expiresAt,
      origin,
    });
    if ([404, 425, 502, 503].includes(prepared.status))
      throw new WorkflowError(425, "Prompt Studio is still starting.");
    if (!prepared.ok) throw new WorkflowError(prepared.status, "Preview setup failed.");
    const config = await readConfig(prepared, origin, expiresAt, deadline !== undefined);
    // Route and certificate setup can span several short browser leases.
    await routes.ensure(id, deadline === undefined ? config.expiresAt : lifetime);
    if (!(await routes.healthy(origin, id)))
      throw new WorkflowError(425, "The preview HTTPS certificate and route are becoming ready.");
    if (deadline !== undefined && config.expiresAt <= Date.now() + 5000)
      throw new WorkflowError(425, "Refreshing preview access.");
    return invite(controller, relay, key, config.expiresAt, origin, id);
  };
}
