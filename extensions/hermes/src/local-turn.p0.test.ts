import { expect, mock, test } from "bun:test";
import type { HarnessContext, HarnessStartInput, ProcessEvent, ProcessHandle } from "@pstdio/sdk/extensions";
import { startLocal } from "./local-turn";

test("the first local turn starts provisioning if Hermes is missing", async () => {
  const spawn = mock(() => {
    throw new Error("Installer probe");
  });
  const ctx = {
    process: { run: async () => ({ exitCode: 127, stdout: "", stderr: "" }), spawn },
  } as unknown as HarnessContext;
  const input = { prompt: "Hello", sessionId: "studio-123", cwd: "/project" } as HarnessStartInput;
  const onText = mock();

  await expect(startLocal(ctx, input, onText)).rejects.toThrow("Installer probe");
  expect(spawn).toHaveBeenCalled();
  expect(onText).toHaveBeenCalledWith("Installing Hermes Agent on this device…");
});

test("resumes the saved ACP session and asks Hermes to cancel the admitted turn", async () => {
  const requests: { method: string; params?: unknown; id?: number }[] = [];
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const { promise: prompted, resolve: onPrompt } = Promise.withResolvers<void>();
  let close: (() => void) | undefined;
  let write: ((message: object) => void) | undefined;
  const stream = new ReadableStream<ProcessEvent>({
    start(controller) {
      close = () => controller.close();
      write = (message) => controller.enqueue({ type: "stdout", data: encoder.encode(`${JSON.stringify(message)}\n`) });
    },
    cancel() {
      close = undefined;
    },
  });
  let promptId: number | undefined;
  const child: ProcessHandle = {
    id: "process",
    started: Promise.resolve(),
    exited: Promise.resolve({ code: 0, signal: null }),
    events: () => stream,
    end: async () => close?.(),
    kill: async () => close?.(),
    async write(bytes) {
      const request = JSON.parse(
        typeof bytes === "string" ? bytes : decoder.decode(bytes),
      ) as (typeof requests)[number];
      requests.push(request);
      if (request.method === "session/prompt") {
        promptId = request.id;
        onPrompt();
        return;
      }
      if (request.method === "session/cancel") {
        write?.({ jsonrpc: "2.0", id: promptId, result: { stopReason: "cancelled" } });
        return;
      }
      const result =
        request.method === "initialize" ? { protocolVersion: 1, agentCapabilities: { loadSession: true } } : {};
      write?.({ jsonrpc: "2.0", id: request.id, result });
    },
  };
  const ctx = {
    process: { run: async () => ({ exitCode: 0, stdout: "Hermes Agent v1.0.0", stderr: "" }), spawn: () => child },
    state: { get: async () => "native-123" },
  } as unknown as HarnessContext;
  const input = { prompt: "Hello", sessionId: "studio-123", cwd: "/project" } as HarnessStartInput;
  const run = await startLocal(ctx, input, () => {});
  await prompted;
  await run.stop();
  await expect(run.result).resolves.toBeUndefined();
  expect(requests.map(({ method }) => method)).toEqual([
    "initialize",
    "session/load",
    "session/prompt",
    "session/cancel",
  ]);
  expect(requests[1]?.params).toEqual({ sessionId: "native-123", cwd: "/project", mcpServers: [] });
  expect(requests[3]?.params).toEqual({ sessionId: "native-123" });
});
