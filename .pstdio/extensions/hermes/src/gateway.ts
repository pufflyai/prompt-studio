import { defineConnection, type ExtensionConnectionsApi } from "@pstdio/sdk/extensions";

export const gateway = defineConnection({
  id: "gateway",
  label: "Hermes gateway",
  scope: "project",
  transport: "http",
  auth: { type: "bearer" },
  allowedMethods: ["GET", "POST"],
  allowedPathPrefixes: ["/v1/models", "/v1/chat/completions"],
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
  signal?: AbortSignal;
}

export async function complete(connections: ExtensionConnectionsApi, turn: Turn) {
  const response = await connections.request<{
    choices?: { finish_reason?: string; message?: { content?: string } }[];
  }>(gateway.id, {
    method: "POST",
    path: "/v1/chat/completions",
    headers: {
      "X-Hermes-Session-Id": `pstdio-${turn.sessionId}`,
      "Idempotency-Key": turn.key,
    },
    body: { model: turn.model || defaultModelId, stream: false, messages: [{ role: "user", content: turn.message }] },
    signal: turn.signal,
    timeoutMs: 120_000,
  });
  if (response.status !== 200) throw new Error(`The Hermes gateway returned HTTP ${response.status}.`);
  const choice = response.body?.choices?.[0];
  if (choice?.finish_reason === "error" || choice?.finish_reason === "cancelled")
    throw new Error(`The Hermes turn ended with ${choice.finish_reason}.`);
  const text = choice?.message?.content?.trim();
  if (!text) throw new Error("The Hermes gateway returned an empty reply.");
  return text;
}
