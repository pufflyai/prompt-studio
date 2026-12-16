import { createHash } from "node:crypto";
import { z } from "zod";

import type { BudgetBlock } from "./admission";
import { jobPolicy, projectTemplate, runtimeManifest } from "./job-template";

const kind = z.enum(["tests", "preview"]);
const job = z.strictObject({
  runId: z.uuid(),
  projectId: z.string().min(1).max(128),
  template: projectTemplate,
  kind,
  command: z.string().trim().min(1).max(4096),
  timeoutSeconds: z.int().min(1).max(5400),
  revision: z.string().regex(/^([0-9a-f]{40,64}|working-tree)$/),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});
const transfer = z.strictObject({ runId: z.uuid(), object: z.enum(["source", "result", "log"]) });
const config = z.strictObject({
  policy: jobPolicy,
  endpoint: z.url({ protocol: /^https$/ }),
  bucket: z.string().min(1),
  region: z.string().min(1),
  accessKeyId: z.string().min(1),
  secretAccessKey: z.string().min(1),
});

export function workspaceJobs(input: unknown) {
  const { policy, ...options } = config.parse(input);
  const store = new Bun.S3Client(options);
  const path = (owner: string, runId: string, object: string) =>
    `runs/${createHash("sha256").update(owner).digest("hex")}/${runId}/${object}`;
  return {
    policy,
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
export type WorkspaceJobs = ReturnType<typeof workspaceJobs> & {
  budgetBlock?: () => Promise<BudgetBlock | undefined>;
};
const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });
const invalid = () => reply({ error: "Invalid workspace job" }, 400);
const unavailable = () => reply({ error: "Workspace launch unavailable" }, 503);

const budgetMessages = {
  exhausted: "The Cloud workspace monthly budget cannot cover another job. Ask the operator to check the allowance.",
  unfunded: "The Cloud workspace budget is missing for a month this job would use. Ask the operator to fund it.",
  overdue: "Cloud workspace cleanup is overdue. Ask the operator to check unreleased reservations.",
};
async function checkBudget(options: WorkspaceJobs) {
  const reason = await options.budgetBlock?.();
  if (reason) return reply({ error: { code: "runner.admission_paused", message: budgetMessages[reason] } }, 503);
}

async function transferRequest(options: WorkspaceJobs, owner: string, body: unknown, ready: () => Promise<boolean>) {
  const parsed = transfer.safeParse(body);
  if (!parsed.success) return invalid();
  const { runId, object } = parsed.data;
  if (object === "source") {
    if (!(await ready())) return unavailable();
    const block = await checkBudget(options);
    if (block) return block;
  }
  return reply({ url: options.sign(owner, runId, object, object === "source" ? "PUT" : "GET", 600) });
}

export async function jobRequest(
  options: WorkspaceJobs,
  incoming: Request,
  owner: string,
  ready: () => Promise<boolean>,
  preview: boolean,
  publish: (manifest: NonNullable<ReturnType<typeof runtimeManifest>>) => Promise<boolean>,
) {
  const path = new URL(incoming.url).pathname;
  if (incoming.method === "GET" && path === "/v1/workspaces/jobs") {
    const available = await ready();
    const block = available && (await checkBudget(options));
    if (block) return block;
    return reply({
      available,
      preview,
      limits: {
        maxCpu: options.policy.maxCpu,
        maxMemoryGiB: options.policy.maxMemoryGiB,
        maxDiskGiB: options.policy.maxDiskGiB,
      },
    });
  }
  const body = await incoming.json().catch(() => null);
  if (path === "/v1/workspaces/transfers") return transferRequest(options, owner, body, ready);
  const parsed = job.safeParse(body);
  if (!parsed.success || incoming.headers.get("idempotency-key") !== parsed.data.runId) return invalid();
  const { runId, projectId, template, kind, command, revision, sha256, timeoutSeconds } = parsed.data;
  if ((kind === "preview") !== (template.port !== undefined)) return invalid();
  const manifest = runtimeManifest(options.policy, template);
  if (!manifest) return reply({ error: "Requested resources exceed workspace limits" }, 400);
  if ((kind === "preview" && !preview) || !(await ready())) return unavailable();
  const purpose = kind === "preview" ? "pstdio-preview" : "remote-testing";
  const externalId = `${purpose}-${runId}`;
  const jobHash = createHash("sha256").update(JSON.stringify(parsed.data)).digest("hex");
  const block = await checkBudget(options);
  if (block) return { block, externalId, jobHash };
  if (!(await publish(manifest))) return unavailable();
  // The controller erases launch input at readiness. Keep capabilities out of metadata and logs.
  const ttl = timeoutSeconds + 1800;
  return {
    method: "POST",
    signal: incoming.signal,
    headers: { "content-type": "application/json", "idempotency-key": runId },
    body: JSON.stringify({
      external_id: externalId,
      template: { name: manifest.metadata.name, version: manifest.spec.version },
      metadata: {
        purpose,
        project_template: template.name,
        job_sha256: jobHash,
        pstdio_cloud_workspaces_project_id: projectId,
        revision,
        source_sha256: sha256,
      },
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

// Transfer signatures change between attempts. For an idempotency conflict,
// only replay an exact match from this account, without exposing launch input.
export async function submitJob(launch: RequestInit, request: (path: string, init?: RequestInit) => Promise<Response>) {
  const result = await request("/v1/workspaces", launch);
  if (result.status !== 409 || typeof launch.body !== "string") return result;
  const conflict = await result
    .clone()
    .json()
    .catch(() => null);
  if (conflict?.error?.code !== "idempotency.conflict") return result;
  const { external_id, metadata } = JSON.parse(launch.body);
  return lookupJob(request, launch.signal, external_id, metadata.job_sha256, result);
}

export async function lookupJob(
  request: (path: string, init?: RequestInit) => Promise<Response>,
  signal: RequestInit["signal"],
  external_id: string,
  jobHash: string,
  result: Response,
) {
  const query = new URLSearchParams({ external_id, limit: "2" });
  const lookup = await request(`/v1/workspaces?${query}`, { signal });
  if (!lookup.ok) return lookup;
  const page = await lookup.json();
  const previous = page.items?.[0];
  if (
    page.next_cursor ||
    page.items?.length !== 1 ||
    previous?.external_id !== external_id ||
    previous.metadata?.job_sha256 !== jobHash
  )
    return result;
  return reply(previous);
}
