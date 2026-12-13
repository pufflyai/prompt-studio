import { identitySchema } from "pstdio-sync-contracts";
import { z } from "zod";

// One isolated runner principal and object store per approved account. The normal
// workspace controller and ordinary device grants never acquire runner privileges.
export const runnerSchema = z.strictObject({
  accountId: identitySchema,
  origin: z.url().refine((value) => {
    const url = new URL(value);
    return url.protocol === "https:" && url.href === `${url.origin}/`;
  }),
  token: z.string().regex(/^\S+$/),
  testsVersion: z.string().min(1).max(128),
  previewVersion: z.string().min(1).max(128),
});
type Runner = z.infer<typeof runnerSchema>;
export const runnerPrefix = "/v1/workspaces/runner";
const uuid = "[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}";
const workspace = `/workspaces/${uuid}`;
const read = new RegExp(`^${workspace}(?:/changes|/requests/${uuid})?$`);
const cancel = new RegExp(`^${workspace}(?:/executions/${uuid})?/cancel$`);
const submit = new RegExp(`^${workspace}/requests$`);
const preview = new RegExp(`^/kito-workflow/previews/${uuid}$`);
const creation = z.strictObject({
  external_id: z.string().min(1).max(256),
  template: z.strictObject({ name: z.string(), version: z.string() }),
  metadata: z.strictObject({
    purpose: z.enum(["remote-testing", "pstdio-preview"]),
    pstdio_cloud_workspaces_project_id: identitySchema,
    revision: z.string().max(128).optional(),
    source_sha256: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    kito_workflow: z.literal("true").optional(),
  }),
});
const submission = z.strictObject({
  requestId: z.uuid(),
  conversationId: z.uuid(),
  files: z.array(z.never()).max(0),
  message: z.string().min(1),
});
const reply = (status: number, body: unknown) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });
const invalid = () => reply(400, { error: "Invalid runner request" });

function permitted(method: string, path: string) {
  if (method === "GET") return path === "/status" || path === "/workspaces" || read.test(path);
  return method === "POST" && (cancel.test(path) || preview.test(path));
}

function templateRefs(runner: Runner) {
  const tests = { name: "remote-tests-branch", version: runner.testsVersion };
  const dashboard = { name: "prompt-studio-preview-branch", version: runner.previewVersion };

  return { tests, preview: dashboard };
}

async function prepareLaunch(incoming: Request, runner: Runner, headers: Headers) {
  const { tests, preview: dashboard } = templateRefs(runner);
  const key = incoming.headers.get("idempotency-key");
  const parsed = creation.safeParse(await incoming.json().catch(() => null));
  if (!parsed.success || !key || !/^[a-zA-Z0-9_-]{1,200}$/.test(key)) return invalid();
  const { template, metadata } = parsed.data;
  const expected = metadata.purpose === "remote-testing" ? tests : dashboard;
  if (template.name !== expected.name || template.version !== expected.version) return invalid();
  headers.set("idempotency-key", key);
  return JSON.stringify(parsed.data);
}

async function prepare(incoming: Request, path: string, runner: Runner, allowLaunch: boolean) {
  const headers = new Headers();
  const method = incoming.method;
  let body: string | undefined;
  const json = () => incoming.json().catch(() => null);
  if (method === "POST" && path === "/workspaces") {
    if (!allowLaunch)
      return reply(503, { error: { code: "runner.admission_paused", message: "Runner launch disabled" } });
    const launch = await prepareLaunch(incoming, runner, headers);
    if (launch instanceof Response) return launch;
    body = launch;
  } else if (method === "POST" && cancel.test(path) && path.includes("/executions/")) {
    body = JSON.stringify(await json());
  } else if (method === "POST" && submit.test(path)) {
    if (!allowLaunch)
      return reply(503, { error: { code: "runner.admission_paused", message: "Runner launch disabled" } });
    const parsed = submission.safeParse(await json());
    if (!parsed.success) return invalid();
    body = JSON.stringify(parsed.data);
  } else if (method === "POST" && path === "/kito-workflow/storage/urls") {
    // The workflow service validates its four object operations and their TTLs.
    body = JSON.stringify(await json());
  } else if (!permitted(method, path)) return reply(404, { error: "Not found" });

  return { headers, body };
}

export async function forwardRunner(
  runner: Runner,
  incoming: Request,
  url: URL,
  accountId: string,
  grantExpiry: number,
  admissionReady: () => Promise<boolean>,
  request: typeof fetch,
  stillAuthorized: () => Promise<boolean>,
) {
  if (accountId !== runner.accountId) return reply(403, { error: "Runner access unavailable" });
  const path = url.pathname.slice(runnerPrefix.length);
  const { method, signal } = incoming;
  const status = method === "GET" && path === "/status";

  const execution = method === "POST" && (path === "/workspaces" || submit.test(path));
  const allowLaunch = (execution || status) && (await admissionReady());
  const prepared = await prepare(incoming, path, runner, allowLaunch);
  if (prepared instanceof Response) return prepared;
  if (method === "POST" && !(await stillAuthorized())) return reply(401, { error: "Cloud sign-in required" });
  const { headers, body } = prepared;
  const previewDeadline = Math.min(grantExpiry, Date.now() + 60_000);
  const opening = method === "POST" && preview.test(path);
  if (opening) headers.set("x-pstdio-preview-deadline", String(previewDeadline));
  headers.set("authorization", `Bearer ${runner.token}`);
  if (body) headers.set("content-type", "application/json");
  const upstream = new URL(status ? "/v1/kito-workflow/status" : `/v1${path}`, runner.origin);
  if (method === "GET" && !status) upstream.search = url.search;
  const response = await request(upstream, {
    method,
    headers,
    body,
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(40_000)]),
  });
  return runnerResponse(response, { opening, previewDeadline, status, allowLaunch, runner });
}

async function runnerResponse(
  response: Response,
  {
    opening,
    previewDeadline,
    status,
    allowLaunch,
    runner,
  }: {
    opening: boolean;
    previewDeadline: number;
    status: boolean;
    allowLaunch: boolean;
    runner: Runner;
  },
) {
  if (response.status >= 500 || response.status === 401 || response.status === 403) {
    await response.body?.cancel();
    return reply(502, { error: "Runner unavailable" });
  }
  if (opening && response.ok) {
    const result = await response.json().catch(() => null);
    const expiry = Date.parse(result?.expiresAt);
    if (!(expiry > Date.now() && expiry <= previewDeadline)) return reply(502, { error: "Invalid preview lifetime" });
    return reply(200, result);
  }
  if (status) {
    const result = await response.json().catch(() => null);
    const healthy = response.ok && result?.available === true;
    if (!healthy) return reply(503, { error: "Runner unavailable" });
    return reply(200, { available: allowLaunch, ...templateRefs(runner) });
  }
  return new Response(response.body, {
    status: response.status,
    headers: { "cache-control": "no-store", "content-type": "application/json" },
  });
}
