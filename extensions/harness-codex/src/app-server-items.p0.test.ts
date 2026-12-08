import { expect, test } from "bun:test";
import type { ToolPart } from "@pstdio/sdk/extensions";
import { createAppServerItems } from "./app-server-items";
import { itemToMessage } from "./items";
import { nativeItemMessage, recoverNativeHistory } from "./native-history";
import type { CodexThreadItem } from "./types";

for (const result of [false, 0, "", null]) {
  test(`preserves MCP result ${JSON.stringify(result)}`, () => {
    const items: CodexThreadItem[] = [];
    const adapter = createAppServerItems((item) => items.push(item));
    adapter.receive({
      method: "item/completed",
      params: {
        item: {
          id: "mcp-result",
          type: "mcpToolCall",
          server: "test",
          tool: "read",
          result,
          aggregatedOutput: "fallback",
        },
      },
    });
    expect(items[0].aggregated_output).toBe(JSON.stringify(result));
  });
}
test("Code Mode native calls retain their arguments and output in live and restored history", () => {
  const native = {
    id: "code",
    type: "dynamicToolCall",
    namespace: "functions",
    tool: "exec",
    arguments: { code: "return 42" },
    status: "completed",
    success: true,
    contentItems: [{ type: "inputText", text: "42" }],
    durationMs: 1,
  } as const;
  const items: CodexThreadItem[] = [];
  const adapter = createAppServerItems((item) => items.push(item));
  adapter.receive({ method: "item/completed", params: { item: native } });
  const live = itemToMessage(items[0], "codex-turn")!;
  expect(live.parts[0]).toMatchObject({
    tool: "functions.exec",
    state: { input: { code: "return 42" }, output: JSON.stringify(native.contentItems) },
  });
  expect(nativeItemMessage(native as unknown as Parameters<typeof nativeItemMessage>[0], "turn")).toEqual(live);
});

test("shows the Codex timer as a pending tool and completes the same item in live and restored history", () => {
  const timer = { type: "sleep", id: "timer-1", durationMs: 60_000 } as const;
  const items: CodexThreadItem[] = [];
  const adapter = createAppServerItems((item) => items.push(item));
  adapter.receive({ method: "item/started", params: { item: timer } });
  adapter.receive({ method: "item/completed", params: { item: timer } });

  const messages = items.map((item) => itemToMessage(item, "codex-turn"));
  expect(messages).toHaveLength(2);
  expect(messages[0]).toMatchObject({
    id: "codex-turn-timer-1",
    parts: [
      {
        type: "tool",
        tool: "clock.sleep",
        callId: "timer-1",
        status: "pending",
        state: { input: { durationMs: 60_000 } },
      },
    ],
  });
  expect(messages[1]).toMatchObject({
    id: "codex-turn-timer-1",
    parts: [
      {
        type: "tool",
        tool: "clock.sleep",
        callId: "timer-1",
        status: "completed",
        state: { input: { durationMs: 60_000 } },
      },
    ],
  });
  expect(nativeItemMessage(timer, "turn")).toEqual(messages[1]);
});

test("tracks a statusless Codex web search through completion in live and restored history", () => {
  const search = { type: "webSearch", id: "search-1", query: "Prompt Studio", action: null, results: null } as const;
  const items: CodexThreadItem[] = [];
  const adapter = createAppServerItems((item) => items.push(item));
  adapter.receive({ method: "item/started", params: { item: search } });
  adapter.receive({ method: "item/completed", params: { item: search } });

  const live = items.map((item) => itemToMessage(item, "codex-turn"));
  expect(live[0]?.parts[0]).toMatchObject({ tool: "web_search", status: "pending" });
  expect(live[1]?.parts[0]).toMatchObject({
    tool: "web_search",
    status: "completed",
    state: { input: { query: "Prompt Studio" } },
  });
  expect(nativeItemMessage(search, "turn")).toEqual(live[1]);
});

test("retains the native command action summary in live and restored tool rows", () => {
  const command = "cat README.md";
  const output = "x".repeat(262_124);
  const native = {
    id: "read",
    type: "commandExecution",
    command,
    status: "completed",
    commandActions: [{ type: "read", command, name: "README.md", path: "/repo/README.md" }],
    aggregatedOutput: output,
  } as const;
  const items: CodexThreadItem[] = [];
  createAppServerItems((item) => items.push(item)).receive({ method: "item/completed", params: { item: native } });
  const live = itemToMessage(items[0], "codex-turn")!;
  expect(live.parts[0]).toMatchObject({
    state: {
      input: { command, commandActions: [{ type: "read", name: "README.md", path: "/repo/README.md" }] },
    },
  });
  expect((live.parts[0] as ToolPart).state?.output === output).toBe(true);
  const restored = nativeItemMessage(native as unknown as Parameters<typeof nativeItemMessage>[0], "turn")!;
  expect(restored).toEqual(live);
  const old = { ...live, parts: [{ ...(live.parts[0] as ToolPart), state: { output: "Old preview" } }] };
  const recovered = recoverNativeHistory({ knownMessages: [old], nativeMessages: [restored] });
  expect(recovered).toMatchObject({
    kind: "recovered",
    messages: [{ parts: [{ state: { output: "Old preview", input: { commandActions: [{ name: "README.md" }] } } }] }],
  });
});

test("shows native plan progress and updates it within the same turn", () => {
  const items: CodexThreadItem[] = [];
  const adapter = createAppServerItems((item) => items.push(item));
  const params = { threadId: "thread-1", turnId: "turn-1", plan: [{ step: "Update notes", status: "inProgress" }] };
  adapter.receive({ method: "turn/plan/updated", params });
  adapter.receive({
    method: "turn/plan/updated",
    params: { ...params, plan: [{ step: "Update notes", status: "completed" }] },
  });
  expect(items).toHaveLength(2);
  expect(items[0].id).toBe(items[1].id);
  expect(itemToMessage(items[0], "live")?.parts[0]).toMatchObject({
    tool: "update_plan",
    status: "completed",
    state: { input: { items: [{ text: "Update notes", completed: false }] } },
  });
  expect(itemToMessage(items[1], "live")?.parts[0]).toMatchObject({
    tool: "update_plan",
    status: "completed",
    state: { input: { items: [{ text: "Update notes", completed: true }] } },
  });
});

test("recovers a native file change result onto the patch shown in the live stream", () => {
  const items: CodexThreadItem[] = [];
  const adapter = createAppServerItems((item) => items.push(item));
  adapter.receive({
    method: "item/started",
    params: {
      item: {
        id: "patch-1",
        type: "fileChange",
        status: "inProgress",
        changes: [{ path: "/repo/notes.md", kind: { type: "update", move_path: null }, diff: "@@ -1 +1 @@\n-a\n+b\n" }],
      },
    },
  });
  const known = itemToMessage(items[0], "codex-turn-1")!;
  const native = nativeItemMessage(
    {
      id: "patch-1",
      type: "fileChange",
      status: "completed",
      changes: [{ path: "/repo/notes.md", kind: { type: "update", move_path: null }, diff: "@@ -1 +1 @@\n-a\n+b\n" }],
    },
    "turn-1",
  )!;
  const result = recoverNativeHistory({ knownMessages: [known], nativeMessages: [native] });
  expect(result.kind).toBe("recovered");
  if (result.kind !== "recovered") return;
  expect(result.messages).toHaveLength(1);
  expect(result.messages[0].id).toBe(known.id);
  expect(result.messages[0].parts[0] as ToolPart).toMatchObject({ callId: "patch-1", status: "completed" });
});

test("surfaces collaboration calls and agent activity in both live and restored conversations", () => {
  const wait = {
    id: "wait-1",
    type: "collabAgentToolCall",
    tool: "wait",
    status: "inProgress",
    senderThreadId: "parent",
    receiverThreadIds: ["worker"],
    prompt: null,
    model: null,
    reasoningEffort: null,
    agentsStates: {},
  } as const;
  const activity = {
    id: "started-1",
    type: "subAgentActivity",
    kind: "started",
    agentThreadId: "worker",
    agentPath: "/root/worker",
  } as const;
  const items: CodexThreadItem[] = [];
  const adapter = createAppServerItems((item) => items.push(item));
  const completed = {
    ...wait,
    receiverThreadIds: ["worker"],
    agentsStates: { worker: { status: "completed" as const, message: "Ready" } },
    status: "completed" as const,
  };
  adapter.receive({ method: "item/started", params: { item: wait } });
  adapter.receive({ method: "item/completed", params: { item: completed } });
  adapter.receive({ method: "item/completed", params: { item: activity } });
  const live = items.map((item) => itemToMessage(item, "codex-turn"));

  expect(live[0]?.parts[0]).toMatchObject({ tool: "collaboration.wait", status: "pending" });
  expect(live[1]?.parts[0]).toMatchObject({
    tool: "collaboration.wait",
    status: "completed",
    state: {
      input: { receiverThreadIds: ["worker"] },
      output: JSON.stringify(completed.agentsStates),
    },
  });
  expect(live[2]?.parts[0]).toMatchObject({ tool: "collaboration.started", status: "completed" });
  expect(nativeItemMessage(completed, "turn")).toEqual(live[1]);
  expect(nativeItemMessage(activity, "turn")).toEqual(live[2]);
});
