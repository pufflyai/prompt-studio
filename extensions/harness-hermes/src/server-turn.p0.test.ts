import { expect, test } from "bun:test";
import type { JsonPatch, SessionMessage } from "@pstdio/sdk/extensions";
import { type HermesServerTransport, startServerTurn } from "./remote";

// Recorded from Hermes 0.23.4 `/v1/runs/{id}/events` on 2026-11-27.
const recorded = [
  { event: "tool.started", tool: "terminal", preview: "echo API_PROBE", tool_call_id: "call_8e4d", seq: 0 },
  { event: "tool.completed", tool: "terminal", duration: 0, error: false, tool_call_id: "call_8e4d", preview: "" },
  { event: "message.delta", delta: "\n\nAPI_PROBE", seq: 2 },
  { event: "run.completed", output: "API_PROBE", usage: { input_tokens: 23322, output_tokens: 46 } },
];

const sse = (records: object[]) =>
  new TextEncoder().encode(records.map((r) => `data: ${JSON.stringify(r)}\n\n`).join(""));

const conversation = () => {
  const messages: SessionMessage[] = [];
  return {
    messages,
    events: {
      getMessages: () => messages,
      push(patch: JsonPatch) {
        const index = Number(patch.path.split("/").at(-1));
        if (patch.op === "add") messages.splice(index, 0, patch.value as SessionMessage);
        else if (patch.op === "replace") messages[index] = patch.value as SessionMessage;
        else messages.splice(index, 1);
      },
    },
  };
};

test("a Hermes API run becomes a conversation with completed tools and usage", async () => {
  const calls: Array<{ path: string; body?: unknown }> = [];
  const transport: HermesServerTransport = {
    async request(path, init) {
      calls.push({ path, body: init.body });
      return { status: 200, body: { run_id: "run_1", status: "started" } };
    },
    async *events() {
      yield sse(recorded);
    },
  };
  const chat = conversation();
  const session = await startServerTurn(transport, { prompt: "Probe", sessionId: "host", events: chat.events });
  expect(await session.done).toEqual({ status: "completed" });
  expect(session.agentSessionId).toBe("pstdio-host");
  expect(calls[0]).toEqual({ path: "/v1/runs", body: { input: "Probe", session_id: "pstdio-host" } });
  const parts = chat.messages[1]!.parts;
  expect(parts[0]).toMatchObject({ type: "tool", tool: "terminal", callId: "call_8e4d", status: "completed" });
  expect(parts[1]).toMatchObject({ type: "text", text: "\n\nAPI_PROBE" });
  expect(parts.at(-1)).toMatchObject({ type: "token_usage", inputTokens: 23322, outputTokens: 46 });
});

test("stopping a Hermes API run asks the server to stop it", async () => {
  const paths: string[] = [];
  let release: () => void = () => {};
  const cancelled = new Promise<void>((resolve) => (release = resolve));
  const transport: HermesServerTransport = {
    async request(path) {
      paths.push(path);
      if (path.endsWith("/stop")) release();
      return { status: 200, body: { run_id: "run_2", status: "started" } };
    },
    async *events() {
      yield sse([{ event: "tool.started", tool: "terminal", preview: "sleep 70", tool_call_id: "c" }]);
      await cancelled;
      yield sse([{ event: "run.cancelled" }]);
    },
  };
  const session = await startServerTurn(transport, {
    prompt: "Wait",
    sessionId: "host",
    events: conversation().events,
  });
  await session.stop();
  expect(await session.done).toEqual({ status: "cancelled" });
  expect(paths).toEqual(["/v1/runs", "/v1/runs/run_2/stop"]);
});
