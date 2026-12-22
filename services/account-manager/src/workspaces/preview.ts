import { createHash } from "node:crypto";
import { z } from "zod";
import { previewPath, previewReference } from "./preview-link";

export interface WorkspacePreviewOrigins {
  api: URL;
  views: URL;
}

const workspace = z.object({ state: z.string(), external_id: z.string().nullish(), deadline_at: z.iso.datetime() });
const invitation = z.object({ url: z.url(), expires_at: z.iso.datetime() });
type ControllerRequest = (path: string, init?: RequestInit) => Promise<Response>;

export async function openWorkspacePreview(input: {
  deadline?: number;
  link?: { manager: string; enrollment?: string };
  previewReady?: (owner: string, runId: string) => Promise<boolean>;
  origins: WorkspacePreviewOrigins;
  identity: { accountId: string; deviceId: string };
  workspaceId: string;
  name: string;
  signal: AbortSignal;
  request: ControllerRequest;
  // Opens previews with a key that lasts until `expires`, the workspace deadline.
  previewRequest(expires: number): Promise<ControllerRequest>;
}): Promise<Response> {
  const { identity, origins, workspaceId, name, request, signal } = input;
  const path = `/v1/workspaces/${workspaceId}`;
  const detail = await request(path, { signal });
  if (!detail.ok) return detail;
  const { deadline_at, external_id, state } = workspace.parse(await detail.json());
  if (state !== "ready") return Response.json({ error: "Preview workspace is unavailable" }, { status: 409 });
  const runId = external_id?.match(/^pstdio-preview-([a-f0-9-]{36})$/)?.[1];
  if (runId && input.previewReady && !(await input.previewReady(identity.accountId, runId)))
    return Response.json(
      { error: "Preview is still starting. Try opening it again once the project is listening." },
      { status: 409 },
    );
  // Signed-in preview access lasts as long as the workspace. The controller still ends it
  // when the workspace stops, its incarnation changes or the grant is revoked.
  const expires = Math.min(input.deadline ?? Infinity, Date.parse(deadline_at));
  if (expires <= Date.now()) return Response.json({ error: "Preview access has expired" }, { status: 409 });
  if (input.link) {
    const { manager, enrollment } = input.link;
    if (!enrollment) throw new Error("Preview service unavailable");
    const available = await request(`${path}/previews`, { signal });
    if (!available.ok) return available;
    const previews = z.array(z.object({ name: z.string() })).parse(await available.json());
    if (!previews.some((preview) => preview.name === name))
      return Response.json({ error: "Preview unavailable" }, { status: 404 });
    const reference = previewReference(enrollment, previewPath(workspaceId, name), expires);
    return Response.json({
      url: `${manager}/v1/preview/${workspaceId}/${name}/${expires}/${reference}`,
      expires_at: deadline_at,
    });
  }
  const previewRequest = await input.previewRequest(expires);

  const grantId = crypto.randomUUID();
  const subject = createHash("sha256")
    .update(JSON.stringify([identity.accountId, identity.deviceId]))
    .digest("base64url");
  const post = (suffix: string, body: unknown) =>
    previewRequest(`${path}/${suffix}`, {
      method: "POST",
      signal,
      headers: {
        "content-type": "application/json",
        "x-forwarded-host": origins.api.host,
        "x-forwarded-proto": "https",
      },
      body: JSON.stringify(body),
    });
  const grant = await post("preview-grants", {
    id: grantId,
    subject,
    accessRevision: grantId,
    previews: [name],
    ceilingAt: new Date(expires).toISOString(),
    lifetime: "ceiling",
  });
  if (!grant.ok) return grant;
  await grant.body?.cancel();
  const opened = await post(`previews/${name}`, { session: { mode: "top_level" }, grantId });
  if (!opened.ok) return opened;
  const link = invitation.parse(await opened.json());
  const url = new URL(link.url);
  const host = `${workspaceId.replaceAll("-", "")}-${name}.${origins.views.hostname}`;
  if (
    url.protocol !== "https:" ||
    url.hostname !== host ||
    url.port !== origins.views.port ||
    url.username ||
    url.password ||
    url.hash ||
    url.pathname !== "/.pc/open" ||
    !url.searchParams.get("token")
  )
    throw new Error("Controller returned a preview outside the deployment");
  return Response.json({
    url: url.href,
    expires_at: new Date(Math.min(expires, Date.parse(link.expires_at))).toISOString(),
  });
}
