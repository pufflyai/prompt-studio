import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
import type {
  HarnessContext,
  HarnessStartInput,
  ProcessHandle,
  SessionMessage,
} from "pst-api-contracts/extension-kernel";
import { createAcpHarness } from "./client";

const command = [process.execPath, fileURLToPath(new URL("./agent.fixture.ts", import.meta.url))];
const cwd = process.cwd();
const processes = new Set<ProcessHandle>();
const spawn: HarnessContext["process"]["spawn"] = (input) => {
  const proc = Bun.spawn(input.command, { cwd: input.cwd, stdin: "pipe", stdout: "pipe", stderr: "ignore" });
  const exited = proc.exited.then((code) => ({ code, signal: null }));
  const handle: ProcessHandle = {
    id: crypto.randomUUID(),
    started: Promise.resolve(),
    exited,
    write: async (data) => {
      await proc.stdin.write(data);
      await proc.stdin.flush();
    },
    end: async () => {
      await proc.stdin.end();
    },
    kill: async () => {
      proc.kill();
      await exited;
      processes.delete(handle);
    },
    async *events() {
      for await (const data of proc.stdout) yield { type: "stdout" as const, data };
      yield { type: "exit" as const, exit: await exited };
    },
  };
  processes.add(handle);
  return handle;
};
const ctx = { process: { spawn } } as unknown as HarnessContext;
const harness = createAcpHarness(command);
test("ACP discovery is scoped by folder and history replays without a prompt", async () => {
  expect(await harness.listSessions(ctx, { cwd })).toEqual({
    sessions: [{ agentSessionId: "external", title: "Local", updatedAt: undefined }],
    nextCursor: "next",
  });
  const messages = await harness.getMessages(ctx, { cwd, agentSessionId: "external" });
  expect(messages.map((m) => m.parts[0])).toEqual(["Past", "History"].map((text) => ({ type: "text", text })));
  expect(processes.size).toBe(0);
});
test("ACP one-time approvals, replay suppression, cancellation and cleanup", async () => {
  const messages: SessionMessage[] = [];
  const input: HarnessStartInput = {
    sessionId: "local",
    cwd,
    prompt: "Now",
    events: {
      push: (patch) => {
        messages[Number(patch.path.split("/").at(-1))] = patch.value as SessionMessage;
      },
      getMessages: () => messages,
    },
  };
  const first = await harness.start(ctx, {
    model: "two",
    ...input,
    approvals: { requestApproval: async (req) => ({ id: req.id, decision: "approve" }) },
  });
  expect(first.agentSessionId).toBe("external");
  expect(await first.done).toEqual({ status: "completed" });
  const resumed = await harness.resume(ctx, { ...input, agentSessionId: "external", messageOffset: 2 });
  expect(await resumed.done).toEqual({ status: "completed" });
  expect(messages.map((m) => m.parts[0])).toEqual(
    ["Now", "Liveonce", "Now", "Livecancelled"].map((text) => ({ type: "text", text })),
  );
  const pending = await harness.resume(ctx, { ...input, agentSessionId: "external", prompt: "wait" });
  await pending.stop();
  expect(await pending.done).toEqual({ status: "cancelled" });
  expect(processes.size).toBe(0);
});
test("ACP never silently creates a new session when history is unavailable", async () => {
  const minimal = createAcpHarness([...command, "minimal"]);
  expect(await minimal.listSessions(ctx, { cwd })).toEqual({ sessions: [] });
  await expect(minimal.getMessages(ctx, { cwd, agentSessionId: "external" })).rejects.toThrow("history");
  expect(processes.size).toBe(0);
});
