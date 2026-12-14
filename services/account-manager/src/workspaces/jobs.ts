import { createHash } from "node:crypto";
import { z } from "zod";

const template = z.strictObject({
  name: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/),
  version: z.string().min(1).max(128),
});
const kind = z.enum(["tests", "preview"]);
const job = z.strictObject({
  runId: z.uuid(),
  projectId: z.string().min(1).max(128),
  template,
  kind,
  command: z.string().trim().min(1).max(4096),
  timeoutSeconds: z.int().min(1).max(5400),
  revision: z.string().regex(/^([0-9a-f]{40,64}|working-tree)$/),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});
const transfer = z.strictObject({ runId: z.uuid(), object: z.enum(["source", "result", "log"]) });
const config = z.strictObject({
  templates: z.array(template.extend({ kind })).min(2),
  endpoint: z.url({ protocol: /^https$/ }),
  bucket: z.string().min(1),
  region: z.string().min(1),
  accessKeyId: z.string().min(1),
  secretAccessKey: z.string().min(1),
});

export function workspaceJobs(input: unknown) {
  const { templates, ...options } = config.parse(input);
  const store = new Bun.S3Client(options);
  const path = (owner: string, runId: string, object: string) =>
    `runs/${createHash("sha256").update(owner).digest("hex")}/${runId}/${object}`;
  return {
    templates,
    previewReady: (owner: string, runId: string) => store.exists(path(owner, runId, "ready")),
    sign(
      owner: string,
      runId: string,
      object: "source" | "log" | "result" | "ready",
      method: "PUT" | "GET",
      expiresIn: number,
    ) {
      return store.presign(path(owner, runId, object), { method, expiresIn });
    },
  };
}
export type WorkspaceJobs = ReturnType<typeof workspaceJobs>;
const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });
const invalid = () => reply({ error: "Invalid workspace job" }, 400);
const unavailable = () => reply({ error: "Workspace launch unavailable" }, 503);

export async function jobRequest(
  options: WorkspaceJobs,
  incoming: Request,
  owner: string,
  ready: () => Promise<boolean>,
  preview: boolean,
) {
  const path = new URL(incoming.url).pathname;
  if (incoming.method === "GET" && path === "/v1/workspaces/jobs")
    return reply({
      available: await ready(),
      templates: options.templates.filter((t) => preview || t.kind === "tests"),
    });
  const body = await incoming.json().catch(() => null);
  if (path === "/v1/workspaces/transfers") {
    const parsed = transfer.safeParse(body);
    if (!parsed.success) return invalid();
    const { runId, object } = parsed.data;
    if (object === "source" && !(await ready())) return unavailable();
    return reply({ url: options.sign(owner, runId, object, object === "source" ? "PUT" : "GET", 600) });
  }
  const parsed = job.safeParse(body);
  if (!parsed.success || incoming.headers.get("idempotency-key") !== parsed.data.runId) return invalid();
  const { runId, projectId, template, kind, command, revision, sha256, timeoutSeconds } = parsed.data;
  if (!options.templates.some((t) => t.name === template.name && t.version === template.version && t.kind === kind))
    return reply({ error: "Workspace template unavailable" }, 403);
  if ((kind === "preview" && !preview) || !(await ready())) return unavailable();
  const purpose = kind === "preview" ? "pstdio-preview" : "remote-testing";
  // The controller erases launch input at readiness. Keep capabilities out of metadata and logs.
  const ttl = timeoutSeconds + 1800;
  return {
    method: "POST",
    signal: incoming.signal,
    headers: { "content-type": "application/json", "idempotency-key": runId },
    body: JSON.stringify({
      external_id: `${purpose}-${runId}`,
      template,
      metadata: { purpose, pstdio_cloud_workspaces_project_id: projectId, revision, source_sha256: sha256 },
      launch_input: {
        runId,
        command,
        timeoutSeconds,
        source: { url: options.sign(owner, runId, "source", "GET", 1800), sha256 },
        log: { url: options.sign(owner, runId, "log", "PUT", ttl) },
        ...(kind === "preview" ? { ready: { url: options.sign(owner, runId, "ready", "PUT", ttl) } } : {}),
        result: { url: options.sign(owner, runId, "result", "PUT", ttl) },
      },
    }),
  } satisfies RequestInit;
}
