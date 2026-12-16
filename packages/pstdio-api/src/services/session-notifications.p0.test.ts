import { expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { desktopProofInput, desktopSignalSchema, desktopSignalTable } from "pstdio-api-contracts";
import { createSessionStore } from "../features/sessions/session-store";
import { inertSessionChannelHooks } from "../features/sessions/session-store.test-utils";
import { EventBus } from "../features/sync/event-bus";
import { sessionNotifications } from "./session-notifications";
import type { SessionServiceDeps } from "./session-service";

test("only live runtime events carry a verifiable proof bound to the exact alert", () => {
  const eventBus = new EventBus({ desktopKey: "test-key" });
  const messages: unknown[] = [];
  eventBus.subscribe(({ data }) => messages.push(data));
  eventBus.emit(desktopSignalTable, "set", { id: "turn", projectId: "p", sessionId: "s", kind: "success" });
  const event = desktopSignalSchema.parse(messages[0]);
  const { issuedAt, mac } = event.proof!;
  const digest = (kind: "success" | "failure") =>
    createHmac("sha256", "test-key")
      .update(desktopProofInput({ id: "turn", projectId: "p", sessionId: "s", kind }, issuedAt))
      .digest("hex");
  expect(mac).toBe(digest("success"));
  expect(mac).not.toBe(digest("failure"));
  expect(eventBus.getSince(0)).toEqual([]);
});

const setup = () => {
  const session = {
    id: "s",
    status: "in_progress",
    project_id: "p",
    agent: "codex",
    last_request_started: "t",
    title: "secret",
    archived: false,
  } as NonNullable<Awaited<ReturnType<SessionServiceDeps["sessionsDb"]["get"]>>>;
  const store = createSessionStore();
  const entry = store.create("s", inertSessionChannelHooks);
  const eventBus = new EventBus();
  const live: unknown[] = [];
  eventBus.subscribe((e) => {
    if (e.table === desktopSignalTable) live.push(e.data);
  });
  const queue = ["follow"];
  const alerts = sessionNotifications(
    {
      sessionsDb: { get: async () => session } as unknown as SessionServiceDeps["sessionsDb"],
      eventBus,
      hasQueuedFollowUp: async () => !!queue.length,
    },
    store,
    5,
  );
  return { entry, session, store, live, alerts, queue, eventBus };
};

test("a single unresolved approval survives the delay without disclosing command text", async () => {
  const { entry, session, live, alerts, eventBus } = setup();
  for (const id of ["open", "answered"]) {
    void entry.approvalService.requestApproval({ id, toolName: "secret", toolInput: "secret", toolUseId: id });
    alerts.request(session, "approval", id);
    alerts.request(session, "approval", id);
  }
  entry.approvalService.handleResponse({ id: "answered", decision: "approve" });
  expect(live).toHaveLength(2);
  await Bun.sleep(25);
  expect(live).toHaveLength(3);
  expect(live[2]).toEqual({ ...(live[0] as object), kind: "approval", phase: "confirm" });
  expect(JSON.stringify(live)).not.toContain("secret");
  expect(eventBus.getSince(0)).toEqual([]);
  entry.approvalService.dispose();
});

test("a question followed by an approval for the same request confirms only the approval", async () => {
  const { entry, session, alerts, live } = setup();
  const id = "shared";
  void entry.questionService.ask({ id, toolUseId: id, questions: [] }).catch(() => undefined);
  alerts.request(session, "question", id);
  void entry.approvalService.requestApproval({ id, toolUseId: id, toolName: "tool", toolInput: "" });
  alerts.request(session, "approval", id);
  await Bun.sleep(25);
  expect(live).toHaveLength(3);
  expect(live[2]).toMatchObject({ kind: "approval", phase: "confirm" });
  entry.approvalService.dispose();
  entry.questionService.dispose();
});

test("replacing the active owner cancels its question", async () => {
  const { entry, session, live, alerts, store } = setup();
  void entry.questionService.ask({ id: "q", toolUseId: "q", questions: [] }).catch(() => undefined);
  alerts.request(session, "question", "q");
  store.remove("s");
  await Bun.sleep(25);
  expect(live).toEqual([expect.objectContaining({ kind: "question", phase: "start" })]);
});

test.each([
  "early",
  "late",
])("a partial Claude reply waits for the %s error result and emits one failure", async (order) => {
  const { entry, session, alerts, live, queue } = setup();
  queue.pop();
  (await entry.conversationReady).push({
    op: "add",
    path: "/messages/0",
    value: { id: "partial", role: "assistant", parts: [{ type: "text", text: "partial" }] },
  });
  session.agent = "claude-code";
  const result = () =>
    entry.conversation!.push({
      op: "add",
      path: "/messages/1",
      value: {
        id: "result",
        role: "system",
        parts: [
          { type: "error", errorType: "other", message: "failed" },
          { type: "token_usage", inputTokens: 2, outputTokens: 1 },
        ],
      },
    });
  entry.turns.idle({ backgroundTasks: [] });
  if (order === "early") result();
  await alerts.idle(session, entry);
  if (order === "late") {
    expect(live).toHaveLength(0);
    result();
    await Bun.sleep(0);
  }
  expect(live).toEqual([expect.objectContaining({ kind: "failure" })]);
  await alerts.terminal({ ...session, status: "failed" });
  expect(live).toEqual([expect.objectContaining({ kind: "failure" })]);
});

test.each([
  "before",
  "after",
])("a queued turn going busy %s a late failure preserves its original request", async (order) => {
  const { entry, session, alerts, live } = setup();
  const conversation = await entry.conversationReady;
  session.agent = "claude-code";
  const user = (id: string) =>
    conversation.push({
      op: "add",
      path: `/messages/${conversation.getMessages().length}`,
      value: { id, role: "user", parts: [{ type: "text", text: "private" }] },
    });
  user("original");
  entry.turns.idle({ backgroundTasks: [] });
  await alerts.idle(session, entry);
  if (order === "before") entry.turns.busy();
  conversation.push({
    op: "add",
    path: "/messages/1",
    value: {
      id: "result",
      role: "system",
      parts: [
        { type: "error", errorType: "other", message: "failed" },
        { type: "token_usage", inputTokens: 2, outputTokens: 1 },
      ],
    },
  });
  if (order === "after") entry.turns.busy();
  user("follow");
  await Bun.sleep(0);
  expect(live).toEqual([expect.objectContaining({ kind: "failure", id: JSON.stringify(["s", "t", "original"]) })]);
});

test("an abandoned idle result cannot claim a later user request", async () => {
  const { entry, session, alerts, live } = setup();
  const conversation = await entry.conversationReady;
  session.agent = "claude-code";
  entry.turns.idle({ backgroundTasks: [] });
  await alerts.idle(session, entry);
  entry.turns.busy();
  conversation.push({
    op: "add",
    path: "/messages/0",
    value: { id: "next", role: "user", parts: [{ type: "text", text: "next" }] },
  });
  conversation.push({
    op: "add",
    path: "/messages/1",
    value: {
      id: "result",
      role: "system",
      parts: [
        { type: "error", errorType: "other", message: "failed" },
        { type: "token_usage", inputTokens: 2, outputTokens: 1 },
      ],
    },
  });
  await Bun.sleep(0);
  expect(live).toHaveLength(0);
});

test("a successful Claude result after idle completes the reply once", async () => {
  const { entry, session, alerts, live, queue } = setup();
  queue.pop();
  const conversation = await entry.conversationReady;
  conversation.push({
    op: "add",
    path: "/messages/0",
    value: { id: "reply", role: "assistant", parts: [{ type: "text", text: "done" }] },
  });
  entry.turns.idle({ backgroundTasks: [] });
  session.agent = "claude-code";
  await alerts.idle(session, entry);
  expect(live).toHaveLength(0);
  conversation.push({
    op: "add",
    path: "/messages/1",
    value: { id: "result", role: "system", parts: [{ type: "token_usage", inputTokens: 1, outputTokens: 1 }] },
  });
  await Bun.sleep(0);
  expect(live).toEqual([expect.objectContaining({ kind: "success" })]);
});

test("success waits for the final request and failure excludes cancelled, empty and archived runs", async () => {
  const { session, live, alerts, queue } = setup();
  for (const status of ["cancelled", "disconnected", "completed"] as const)
    await alerts.terminal({ ...session, status });
  queue.pop();
  await alerts.terminal({ ...session, status: "completed", last_request_started: null });
  await alerts.terminal({ ...session, status: "failed", archived: true });
  expect(live).toEqual([]);
  await alerts.terminal({ ...session, status: "completed" });
  await alerts.terminal({ ...session, last_request_started: "t2", status: "failed" });
  expect(live).toEqual([
    expect.objectContaining({ kind: "success", agent: "Codex" }),
    expect.objectContaining({ kind: "failure" }),
  ]);
});
