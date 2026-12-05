import {
  defineConnection,
  type ExtensionConnectionRequest,
  type ExtensionConnectionsApi,
  type JsonValue,
  l10n,
} from "@pstdio/sdk/extensions";
import type { HermesServerTransport } from "./remote";

export const cloudController = defineConnection({
  id: "pocketcoder",
  label: l10n("connection.cloud", "Prompt Studio Cloud (PocketCoder)"),
  transport: "http",
  auth: { type: "bearer" },
  allowedMethods: ["GET", "POST"],
  allowedPathPrefixes: ["/v1/templates", "/v1/workspaces"],
  check: { method: "GET", path: "/v1/templates?limit=1" },
  supportsStreaming: true,
});

export const templateName = "pstdio-hermes";
type Context = { connections: ExtensionConnectionsApi; projectId?: string };
type Machine = {
  id: string;
  state: string;
  reason_code?: string;
  deadline_at?: string;
  external_id: string;
  template: { name: string };
  metadata: Record<string, string>;
};
type Page<T> = { items: T[]; next_cursor: string | null };
const live = new Set(["queued", "provisioning", "connected", "ready", "preserving", "terminating"]);

async function controller<T>(ctx: Context, input: ExtensionConnectionRequest) {
  const response = await ctx.connections.request<T>(cloudController.id, input);
  if (response.status < 200 || response.status >= 300)
    throw new Error(`PocketCoder returned HTTP ${response.status} for ${input.method} ${input.path.split("?")[0]}.`);
  return response.body;
}

function externalId(ctx: Context) {
  if (!ctx.projectId) throw new Error("Open a project to use its cloud Hermes instance.");
  return `pstdio-hermes-${ctx.projectId}`;
}

export async function cloudWorkspace(ctx: Context, signal?: AbortSignal, includeTerminal = false) {
  const owner = externalId(ctx);
  const query = new URLSearchParams({ external_id: owner, limit: "100" });
  let page: Page<Machine>;
  let latest: Machine | undefined;
  do {
    page = await controller<Page<Machine>>(ctx, { method: "GET", path: `/v1/workspaces?${query}`, signal });
    for (const item of page.items) {
      if (
        item.external_id !== owner ||
        item.template.name !== templateName ||
        item.metadata.pstdio_project_id !== ctx.projectId
      )
        continue;
      if (live.has(item.state)) return item;
      latest ??= item;
    }
    if (page.next_cursor) query.set("cursor", page.next_cursor);
  } while (page.next_cursor);
  return includeTerminal ? latest : undefined;
}

async function activeVersion(ctx: Context, signal?: AbortSignal) {
  const params = new URLSearchParams({ limit: "100" });
  let page: Page<{ name: string; version: string; status: string }>;
  do {
    page = await controller(ctx, { method: "GET", path: `/v1/templates?${params}`, signal });
    const template = page.items.find((row) => row.name === templateName && row.status === "active");
    if (template) return template.version;
    if (page.next_cursor) params.set("cursor", page.next_cursor);
  } while (page.next_cursor);
  throw new Error(
    "The connected PocketCoder controller has no active pstdio-hermes template. Ask its operator to publish the Hermes template.",
  );
}
export async function deployCloud(ctx: Context, version?: string, signal?: AbortSignal) {
  const existing = await cloudWorkspace(ctx, signal);
  if (existing) return existing;
  const owner = externalId(ctx);
  const selectedVersion = version || (await activeVersion(ctx, signal));
  try {
    return await controller<Machine>(ctx, {
      method: "POST",
      path: "/v1/workspaces",
      signal,
      headers: { "Idempotency-Key": crypto.randomUUID() },
      body: {
        external_id: owner,
        template: { name: templateName, version: selectedVersion },
        metadata: { purpose: "hermes", pstdio_project_id: ctx.projectId! },
      },
    });
  } catch (error) {
    // The controller enforces one live external_id per principal, including concurrent creates.
    const accepted = await cloudWorkspace(ctx, signal);
    if (accepted) return accepted;
    throw error;
  }
}

export async function stopCloud(ctx: Context, signal?: AbortSignal) {
  const current = await cloudWorkspace(ctx, signal);
  if (!current) return { state: "stopped" };
  return controller<Machine>(ctx, {
    method: "POST",
    path: `/v1/workspaces/${encodeURIComponent(current.id)}/cancel`,
    signal,
  });
}

export async function cloudTransport(ctx: Context, signal?: AbortSignal): Promise<HermesServerTransport> {
  const machine = await cloudWorkspace(ctx, signal);
  if (!machine) throw new Error("Deploy this project's Hermes instance in Prompt Studio Cloud first.");
  if (machine.state !== "ready") throw new Error(`The cloud Hermes workspace is ${machine.state}.`);
  const prefix = `/v1/workspaces/${encodeURIComponent(machine.id)}/services/hermes`;
  function relay(path: string): { path: string; body?: JsonValue } {
    if (path === "/v1/runs") return { path: `${prefix}/runs` };
    if (path === "/v1/models") return { path: `${prefix}/models` };
    const match = /^\/v1\/runs\/([\w-]+)\/(events|stop)(?:\?last_seq=(\d+))?$/.exec(path);
    if (!match) throw new Error("Unsupported Hermes service route.");
    return {
      path: `${prefix}/${match[2]}`,
      body: { run_id: match[1]!, ...(match[3] ? { last_seq: Number(match[3]) } : {}) },
    };
  }
  return {
    request(path, init) {
      return ctx.connections.request(cloudController.id, { ...init, ...relay(path) });
    },
    async *events(path, streamSignal) {
      for await (const event of ctx.connections.stream(cloudController.id, {
        method: "POST",
        ...relay(path),
        signal: streamSignal,
        timeoutMs: 120_000,
      })) {
        if (event.type === "response" && event.status !== 200)
          throw new Error(`Hermes events returned HTTP ${event.status}.`);
        if (event.type === "data") yield event.data;
      }
    },
  };
}
