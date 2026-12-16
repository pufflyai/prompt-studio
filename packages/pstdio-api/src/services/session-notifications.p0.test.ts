import { expect, test } from "bun:test";
import { desktopSignalTable } from "pstdio-api-contracts/desktop-notifications";
import { createSessionStore } from "../features/sessions/session-store";
import { inertSessionChannelHooks } from "../features/sessions/session-store.test-utils";
import { EventBus } from "../features/sync/event-bus";
import { sessionNotifications } from "./session-notifications";
import type { SessionServiceDeps } from "./session-service";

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

test("replacing the active owner cancels its question", async () => {
  const { entry, session, live, alerts, store } = setup();
  void entry.questionService.ask({ id: "q", toolUseId: "q", questions: [] }).catch(() => undefined);
  alerts.request(session, "question", "q");
  store.remove("s");
  await Bun.sleep(25);
  expect(live).toEqual([expect.objectContaining({ kind: "question", phase: "start" })]);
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
