import { expect, test } from "bun:test";
import type { HarnessContext, HarnessEventSink, SessionMessage } from "@pstdio/sdk/extensions";
import { createMistralHarness } from "./harness";

const harness = createMistralHarness([process.execPath, `${import.meta.dir}/vibe.fixture.ts`]);
const ctx = { projectId: "project" } as HarnessContext;
const input = (prompt: string, messages: SessionMessage[] = []) => {
  const events: HarnessEventSink = {
    getMessages: () => messages,
    push: (patch) => {
      const index = Number(patch.path.split("/")[2]);
      if (patch.op === "add") expect(index).toBe(messages.length);
      messages[index] = patch.value as SessionMessage;
    },
  };
  return { cwd: import.meta.dir, sessionId: "host", prompt, events };
};
test("Mistral streams a turn, replays a native session and resumes without repeating history", async () => {
  const start = input("first");
  const session = await harness.start(ctx, start);
  const agentSessionId = session.agentSessionId!;
  expect((await session.done).status).toBe("completed");
  const history = await harness.getMessages(ctx, { cwd: start.cwd, agentSessionId });
  expect(history.map((m) => m.parts)).toEqual(start.events.getMessages().map((m) => m.parts));
  expect(history).toHaveLength(2);
  const next = input("second", history);
  const resumed = await harness.resume(ctx, { ...next, agentSessionId, messageOffset: 2 });
  expect((await resumed.done).status).toBe("completed");
  expect(history.map((m) => m.parts[0])).toEqual(
    ["first", "answer", "second", "answer"].map((text) => ({ type: "text", text })),
  );
});
test("Mistral cancels and settles disconnected workers", async () => {
  const turn = await harness.start(ctx, input("hang"));
  await turn.stop();
  expect((await turn.done).status).toBe("cancelled");
  const failed = await harness.start(ctx, input("fail"));
  expect((await failed.done).status).toBe("failed");
});
test("approval grants only a single use and defaults to cancellation", async () => {
  for (const approve of [false, true]) {
    const start = input("approve");
    const session = await harness.start(ctx, {
      ...start,
      approvals: approve
        ? {
            requestApproval: async ({ id, toolName, toolInput }) => {
              expect(toolName).toContain("outside the workspace");
              expect(toolInput).toMatchObject({ locations: [{ path: "/external/document" }], input: { path: "link" } });
              return { id, decision: "approve" };
            },
          }
        : undefined,
    });
    expect((await session.done).status).toBe("completed");
    expect(start.events.getMessages().at(-1)?.parts[0]).toEqual({ type: "text", text: approve ? "once" : "cancelled" });
  }
});

test("the harness reports a missing CLI and refuses shortened native IDs", async () => {
  const absent = createMistralHarness(["definitely-absent-vibe-acp"]);
  expect((await absent.detect(ctx)).available).toBe(false);
  await expect(absent.start(ctx, input("hello"))).rejects.toThrow();
  await expect(harness.getMessages(ctx, { cwd: import.meta.dir, agentSessionId: "1234" })).rejects.toThrow("UUID");
});

test("disposal stops only the selected project's workers", async () => {
  const a = await harness.start(ctx, input("hang"));
  const other = { ...ctx, projectId: "other" };
  const b = await harness.start(other, input("hang"));
  await harness.dispose(ctx);
  expect((await a.done).status).toBe("cancelled");
  expect(process.kill(b.pid!, 0)).toBe(true);
  await harness.dispose(other);
  expect((await b.done).status).toBe("cancelled");
});

test("tool updates preserve the input and replace the pending call", async () => {
  const start = input("tool");
  const session = await harness.start(ctx, start);
  expect((await session.done).status).toBe("completed");
  expect(start.events.getMessages()[1]?.parts[0]).toMatchObject({
    type: "tool",
    tool: "Read",
    status: "completed",
    state: { input: { path: "file" }, output: "ok" },
  });
});

test("partial tool output survives a disconnected turn", async () => {
  const start = input("partial");
  const session = await harness.start(ctx, start);
  expect((await session.done).status).toBe("failed");
  expect(start.events.getMessages()[1]?.parts[0]).toMatchObject({
    state: { output: ["first", "second"].map((text) => ({ type: "content", content: { type: "text", text } })) },
  });
});
