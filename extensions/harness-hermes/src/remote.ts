import {
  defineConnection,
  type ExtensionConnectionsApi,
  type HarnessExit,
  type HarnessSession,
  type JsonValue,
  l10n,
} from "@pstdio/sdk/extensions";
import type { HermesEvent } from "./stream";
import { createTurnSink, type HermesTurnInput } from "./turn";

/**
 * Your own Hermes gateway API server. The host keeps its URL and API key; the key never reaches
 * settings, the repository or the conversation.
 */
const serverConnection = {
  scope: "project",
  transport: "http",
  auth: { type: "bearer" },
  allowedMethods: ["GET", "POST"],
  allowedPathPrefixes: ["/v1/runs", "/v1/models", "/health"],
  check: { method: "GET", path: "/v1/models" },
  supportsStreaming: true,
} as const;
export const hermesServer = defineConnection({
  ...serverConnection,
  id: "server",
  label: l10n("connection.server", "Remote Hermes"),
});
export const localGateway = defineConnection({
  ...serverConnection,
  id: "local",
  label: l10n("connection.local", "Local Hermes gateway"),
});

/**
 * Map one `/v1/runs/{id}/events` record, as served by Hermes 0.23.4 (recorded 2026-11-27). Each SSE
 * `data:` line is JSON whose `event` names it: `message.delta` {delta}, `reasoning.delta` {delta},
 * `tool.started` {tool, preview, tool_call_id}, `tool.completed` {tool, error, preview, tool_call_id},
 * `run.completed` {output, usage}, `run.failed` {error} and `run.cancelled`.
 */
export function remoteEventToHermes(name: string | undefined, data: Record<string, unknown>): HermesEvent | undefined {
  const s = (key: string) => (typeof data[key] === "string" ? (data[key] as string) : undefined);
  const type = s("event") ?? name ?? s("type");
  const usage = (data.usage ?? {}) as Record<string, unknown>;
  const n = (key: string) => (typeof usage[key] === "number" ? (usage[key] as number) : undefined);
  const tokens = data.usage ? { input: n("input_tokens"), output: n("output_tokens") } : undefined;
  switch (type) {
    case "message.delta":
      return { type: "text", text: s("delta") ?? "", delta: true };
    case "reasoning.delta":
      return { type: "reasoning", text: s("delta") ?? "" };
    case "tool.started":
      return {
        type: "tool_use",
        id: s("tool_call_id") ?? crypto.randomUUID(),
        name: s("tool") ?? "tool",
        input: { preview: s("preview") ?? "" },
      };
    case "tool.completed":
      return {
        type: "tool_result",
        id: s("tool_call_id") ?? "",
        output: s("preview") ?? "",
        isError: data.error === true,
      };
    case "run.completed":
      return { type: "result", exitCode: 0, ...(tokens ? { tokens } : {}) };
    case "run.interrupted":
    case "run.failed":
      return { type: "result", exitCode: 1, error: s("error") ?? "Hermes run failed.", ...(tokens ? { tokens } : {}) };
    case "run.cancelled":
      return { type: "result", exitCode: 130, ...(tokens ? { tokens } : {}) };
    default:
      return undefined;
  }
}

/** Server-sent events: `event:` and `data:` lines, separated by a blank line. */
export async function* serverSentEvents(chunks: AsyncIterable<Uint8Array>) {
  const decoder = new TextDecoder();
  let pending = "";
  for await (const chunk of chunks) {
    pending = (pending + decoder.decode(chunk, { stream: true })).replace(/\r\n/g, "\n");
    for (let end = pending.indexOf("\n\n"); end !== -1; end = pending.indexOf("\n\n")) {
      const block = pending.slice(0, end);
      pending = pending.slice(end + 2);
      let name: string | undefined;
      const data: string[] = [];
      for (const line of block.split("\n")) {
        if (line.startsWith("event:")) name = line.slice(6).trim();
        else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
      }
      // Comment blocks such as Hermes's opening `: open` carry no data.
      if (!data.length) continue;
      try {
        yield { name, data: JSON.parse(data.join("\n")) as Record<string, unknown> };
      } catch {
        // Non-JSON data carries nothing for the conversation.
      }
    }
  }
}

/** How a server turn reaches Hermes: the host connection (your own Hermes) or plain HTTP (local gateway). */
export interface HermesServerTransport {
  request(
    path: string,
    init: { method: "GET" | "POST"; body?: JsonValue; signal?: AbortSignal },
  ): Promise<{ status: number; body: unknown }>;
  events(path: string, signal: AbortSignal): AsyncIterable<Uint8Array>;
}

export const connectionTransport = (
  connections: ExtensionConnectionsApi,
  connectionId = hermesServer.id,
): HermesServerTransport => ({
  async request(path, init) {
    const response = await connections.request<unknown>(connectionId, { path, ...init });
    return { status: response.status, body: response.body };
  },
  async *events(path, signal) {
    const stream = connections.stream(connectionId, {
      method: "GET",
      path,
      headers: { Accept: "text/event-stream" },
      signal,
      timeoutMs: 120_000,
    });
    for await (const part of stream) {
      if (part.type === "response" && part.status !== 200)
        throw new Error(`Hermes events returned HTTP ${part.status}.`);
      if (part.type === "data") yield part.data;
    }
  },
});

async function* readRunStream(
  transport: HermesServerTransport,
  path: string,
  signal: AbortSignal,
  progress: { seq: number; retries: number },
) {
  const cursor = progress.seq < 0 ? "" : `?last_seq=${progress.seq}`;
  for await (const event of serverSentEvents(transport.events(path + cursor, signal))) {
    const type = event.data.event ?? event.name;
    if (type === "replay.truncated") throw new Error("Hermes no longer retains the missing run events.");
    const current = event.data.seq;
    if (typeof current === "number" && current <= progress.seq) continue;
    if (typeof current === "number") progress.seq = current;
    progress.retries = 0;
    yield event;
    if (["run.completed", "run.failed", "run.cancelled", "run.interrupted"].includes(String(type))) return;
  }
  throw new Error("Hermes closed the event stream before finishing.");
}

/** Hermes replays events after last_seq when a host connection reaches its stream deadline. */
export async function* runEvents(transport: HermesServerTransport, runId: string, signal: AbortSignal) {
  const path = `/v1/runs/${encodeURIComponent(runId)}/events`;
  const progress = { seq: -1, retries: 0 };
  while (!signal.aborted) {
    try {
      yield* readRunStream(transport, path, signal, progress);
      return;
    } catch (error) {
      signal.throwIfAborted();
      if (++progress.retries > 2 || String(error).includes("no longer retains")) throw error;
      await Bun.sleep(200 * progress.retries);
    }
  }
  signal.throwIfAborted();
}
/**
 * Plain HTTP to a local gateway's API server, such as `http://127.0.0.1:8642/p/<profile>`. Used for
 * local turns because `hermes chat` only detaches on interrupt; `/v1/runs/{id}/stop` really stops.
 */
export const httpTransport = (baseUrl: string, apiKey: string): HermesServerTransport => {
  const headers = { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" };
  return {
    async request(path, init) {
      const response = await fetch(`${baseUrl}${path}`, {
        method: init.method,
        headers,
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: init.signal,
      });
      const text = await response.text();
      let body: unknown = text;
      try {
        body = JSON.parse(text);
      } catch {}
      return { status: response.status, body };
    },
    async *events(path, signal) {
      const response = await fetch(`${baseUrl}${path}`, {
        headers: { ...headers, Accept: "text/event-stream" },
        signal,
      });
      if (!response.ok || !response.body) throw new Error(`Hermes events failed (HTTP ${response.status}).`);
      for await (const chunk of response.body) yield chunk;
    },
  };
};

async function streamSession(
  transport: HermesServerTransport,
  runId: string,
  signal: AbortSignal,
  sink: ReturnType<typeof createTurnSink>,
) {
  let hasText = false;
  for await (const { name, data } of runEvents(transport, runId, signal)) {
    if ((data.event ?? name) === "run.completed" && !hasText && typeof data.output === "string")
      sink.accept({ type: "text", text: data.output, delta: false });
    const event = remoteEventToHermes(name, data);
    if (event?.type === "text" && event.text) hasText = true;
    if (event) sink.accept(event);
    if (event?.type === "result") break;
  }
}

/** One turn on a Hermes API server: POST /v1/runs, stream its events, stop with /v1/runs/{id}/stop. */
export async function startServerTurn(
  transport: HermesServerTransport,
  input: HermesTurnInput,
  options: { workdir?: string } = {},
) {
  const hermesSessionId = input.agentSessionId ?? `pstdio-${input.sessionId}`;
  // The runs API has no working directory: the gateway's tools start wherever it was launched.
  // A local turn names the session's workspace in the run's extra system prompt instead.
  const instructions = options.workdir
    ? `This session's workspace is ${options.workdir}. Run every terminal command from there (cd ${JSON.stringify(options.workdir)} first) and keep file paths inside it.`
    : undefined;
  const created = await transport.request("/v1/runs", {
    method: "POST",
    body: {
      input: input.prompt,
      session_id: hermesSessionId,
      ...(input.model ? { model: input.model } : {}),
      ...(instructions ? { instructions } : {}),
    },
    signal: input.signal,
  });
  const runId = (created.body as { run_id?: string; id?: string } | undefined)?.run_id;
  if (created.status >= 300 || !runId) throw new Error(`Hermes did not start a run (HTTP ${created.status}).`);
  const sink = createTurnSink(input);
  let stopped = false;
  const controller = new AbortController();
  const done = (async (): Promise<HarnessExit> => {
    try {
      await streamSession(transport, runId, controller.signal, sink);
      const code = sink.transcript.exitCode;
      if (stopped || code === 130) return { status: "cancelled" };
      return { status: code === 0 && !sink.transcript.error ? "completed" : "failed" };
    } catch (error) {
      if (!stopped) {
        await transport
          .request(`/v1/runs/${encodeURIComponent(runId)}/stop`, { method: "POST" })
          .catch(() => undefined);
        sink.accept({ type: "result", exitCode: 1, error: String(error) });
      }
      return { status: stopped ? "cancelled" : "failed" };
    }
  })();
  const stop = async () => {
    if (stopped) return done.then(() => undefined);
    const result = await transport.request(`/v1/runs/${encodeURIComponent(runId)}/stop`, { method: "POST" });
    if (result.status >= 300) throw new Error(`Hermes rejected stop (HTTP ${result.status}).`);
    stopped = true;
    // Let the server report run.cancelled; give up on the stream after a short wait.
    const timer = setTimeout(() => controller.abort(), 10_000);
    await done.catch(() => {});
    clearTimeout(timer);
  };
  const abort = () => {
    void stop().catch(() => controller.abort());
  };
  input.signal?.addEventListener("abort", abort, { once: true });
  if (input.signal?.aborted) abort();
  void done.finally(() => input.signal?.removeEventListener("abort", abort));
  return { agentSessionId: hermesSessionId, done, stop, timeoutStrategy: "provider" } satisfies HarnessSession;
}

/** One turn on the user's own Hermes server, through the host-managed connection. */
export const startRemoteTurn = (connections: ExtensionConnectionsApi, input: HermesTurnInput) =>
  startServerTurn(connectionTransport(connections), input);
