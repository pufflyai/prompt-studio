import { setTimeout as delay } from "node:timers/promises";
import { defineConnection, type ExtensionConnectionsApi, l10n } from "@pstdio/sdk/extensions";

export const gateway = defineConnection({
  id: "gateway",
  label: l10n("hermes.gateway.label", "Hermes gateway"),
  scope: "project",
  transport: "http",
  auth: { type: "bearer" },
  allowedMethods: ["GET", "POST"],
  allowedPathPrefixes: ["/v1/capabilities", "/v1/models", "/v1/runs"],
  check: { method: "GET", path: "/v1/capabilities" },
});

export const defaultModelId = "hermes-agent";

export const setupMessage = "Connect a gateway under Extensions → Hermes → Settings → Connections.";

export async function listModels(connections: ExtensionConnectionsApi) {
  const response = await connections.request<{ data?: { id: string }[] }>(gateway.id, {
    method: "GET",
    path: "/v1/models",
    timeoutMs: 4000,
  });
  if (response.status !== 200 || !Array.isArray(response.body?.data)) throw new Error(setupMessage);
  return response.body.data.filter(({ id }) => typeof id === "string" && id);
}

const missingConnection = (error: unknown) =>
  error instanceof Error &&
  /^Connection is not configured: (?:pstdio\.hermes\.connection\.)?gateway\.?$/.test(error.message);

export async function configuredGatewayModels(connections: ExtensionConnectionsApi) {
  try {
    const { status, body } = await connections.request<{
      platform?: string;
      features?: { run_submission?: boolean };
    }>(gateway.id, { method: "GET", path: "/v1/capabilities", timeoutMs: 4000 });
    if (status !== 200 || body?.platform !== "hermes-agent" || body.features?.run_submission !== true)
      throw new Error("The configured endpoint must be a Hermes gateway with the Runs API enabled.");
    return await listModels(connections);
  } catch (error) {
    if (missingConnection(error)) return undefined;
    throw error;
  }
}

interface Turn {
  sessionId: string;
  message: string;
  key: string;
  model?: string | null;
}

type Connections = Pick<ExtensionConnectionsApi, "request">;
const runPath = (id: string) => `/v1/runs/${encodeURIComponent(id)}`;

export async function beginRun(connections: Connections, turn: Turn) {
  const admit = () =>
    connections.request<{ run_id?: string }>(gateway.id, {
      method: "POST",
      path: "/v1/runs",
      headers: { "Idempotency-Key": turn.key },
      body: { session_id: turn.sessionId, model: turn.model || defaultModelId, input: turn.message },
      timeoutMs: 15_000,
    });
  // An admission response can be lost after Hermes created the run. Replay the same provider key.
  const response = await admit().catch(admit);
  const id = response.body?.run_id;
  if (response.status !== 202 || typeof id !== "string" || !id)
    throw new Error(`The Hermes gateway could not start a run (HTTP ${response.status}).`);
  return id;
}

const activeStatuses = new Set(["queued", "running", "stopping", "waiting_for_approval"]);
const terminalStatuses = new Set(["completed", "failed", "cancelled", "interrupted"]);

async function settledRun(connections: Connections, id: string, signal?: AbortSignal) {
  let consecutiveFailures = 0;
  for (;;) {
    signal?.throwIfAborted();
    const response = await connections
      .request<{ status?: string; output?: string }>(gateway.id, {
        method: "GET",
        path: runPath(id),
        timeoutMs: 5000,
        signal,
      })
      .catch((error: unknown) => {
        if (missingConnection(error)) throw error;
        return undefined;
      });
    signal?.throwIfAborted();
    if (!response || response.status === 408 || response.status === 429 || response.status >= 500) {
      if (++consecutiveFailures === 4) throw new Error("Lost contact with the Hermes gateway while tracking a run.");
      await delay(1000, undefined, { signal });
      continue;
    }
    consecutiveFailures = 0;
    if (response.status !== 200) throw new Error(`The Hermes gateway returned HTTP ${response.status} for the run.`);
    const status = response.body?.status;
    if (status && terminalStatuses.has(status)) return response.body;
    if (!status || !activeStatuses.has(status)) throw new Error(`The Hermes gateway returned run status ${status}.`);
    await delay(1000, undefined, { signal });
  }
}

export async function waitForRun(connections: Connections, id: string, signal: AbortSignal) {
  const run = await settledRun(connections, id, signal);
  if (run.status === "cancelled") return { status: "cancelled" } as const;
  if (run.status !== "completed") throw new Error(`The Hermes run ended with status ${run.status}.`);
  const text = run.output?.trim();
  if (!text) throw new Error("The Hermes gateway returned an empty reply.");
  return { status: "completed", text } as const;
}

export async function stopRun(connections: Connections, id: string) {
  const response = await connections.request<{ status?: string }>(gateway.id, {
    method: "POST",
    path: `${runPath(id)}/stop`,
    timeoutMs: 5000,
  });
  if (response.status !== 200) throw new Error(`Hermes did not accept Stop (HTTP ${response.status}).`);
  if (!response.body?.status || !terminalStatuses.has(response.body.status))
    await settledRun(connections, id, AbortSignal.timeout(30_000));
}
