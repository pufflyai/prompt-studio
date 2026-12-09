import { defineConnection, type ExtensionConnectionsApi } from "@pstdio/sdk/extensions";

export const gateway = defineConnection({
  id: "gateway",
  label: "Hermes gateway",
  scope: "project",
  transport: "http",
  auth: { type: "bearer" },
  allowedMethods: ["GET", "POST"],
  allowedPathPrefixes: ["/v1/models", "/v1/runs"],
  supportsStreaming: true,
  check: { method: "GET", path: "/v1/models" },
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

interface Turn {
  sessionId: string;
  message: string;
  key: string;
  model?: string | null;
}

type Connections = ExtensionConnectionsApi;
const runPath = (id: string) => `/v1/runs/${encodeURIComponent(id)}`;

export async function beginRun(connections: Connections, turn: Turn) {
  const response = await connections.request<{ run_id?: string }>(gateway.id, {
    method: "POST",
    path: "/v1/runs",
    headers: { "Idempotency-Key": turn.key },
    body: { session_id: turn.sessionId, model: turn.model || defaultModelId, input: turn.message },
    timeoutMs: 15_000,
  });
  const id = response.body?.run_id;
  if (response.status !== 202 || typeof id !== "string" || !id)
    throw new Error(`The Hermes gateway could not start a run (HTTP ${response.status}).`);
  return id;
}

export async function waitForRun(connections: Connections, id: string, signal: AbortSignal) {
  // Hermes closes its run event stream at completion. Read the committed outcome after it closes.
  for await (const event of connections.stream(gateway.id, {
    method: "GET",
    path: `${runPath(id)}/events`,
    timeoutMs: 120_000,
    signal,
  })) {
    if (event.type === "response" && event.status !== 200) break;
  }
  signal.throwIfAborted();
  const response = await connections.request<{ status?: string; output?: string }>(gateway.id, {
    method: "GET",
    path: runPath(id),
    timeoutMs: 5000,
    signal,
  });
  if (response.status !== 200) throw new Error(`The Hermes gateway returned HTTP ${response.status} for the run.`);
  if (response.body?.status === "cancelled") return { status: "cancelled" } as const;
  if (response.body?.status !== "completed")
    throw new Error(`The Hermes run ended with status ${response.body?.status}.`);
  const text = response.body.output?.trim();
  if (!text) throw new Error("The Hermes gateway returned an empty reply.");
  return { status: "completed", text } as const;
}

export async function stopRun(connections: Connections, id: string) {
  const response = await connections.request(gateway.id, {
    method: "POST",
    path: `${runPath(id)}/stop`,
    timeoutMs: 5000,
  });
  if (response.status !== 200) throw new Error(`Hermes did not accept Stop (HTTP ${response.status}).`);
}
