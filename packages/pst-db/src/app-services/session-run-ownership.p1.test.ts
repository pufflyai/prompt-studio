import { afterEach, beforeEach, expect, setSystemTime, test } from "bun:test";
import { createSqliteProjectsAppService as createProjectsDBService } from "./projects";
import { createSessionQueueEntriesDBService } from "./session-queue-entries";
import { createSqliteSessionLocalService as createSessionsDBService } from "./sessions-local";
import { createDb } from "./sqlite-app.fixture";

let close: () => Promise<void>;
let sessions: ReturnType<typeof createSessionsDBService>;
let queue: ReturnType<typeof createSessionQueueEntriesDBService>;
let projectId: string;

beforeEach(async () => {
  const connection = await createDb({ path: ":memory:" });
  close = connection.close;
  sessions = createSessionsDBService(connection.db);
  queue = createSessionQueueEntriesDBService(connection.db);
  projectId = (await createProjectsDBService(connection.db).create({ name: "Run ownership" })).id;
  setSystemTime(new Date("2026-09-26T12:00:00.000Z"));
});

afterEach(async () => {
  try {
    setSystemTime();
    await close();
  } finally {
    // Hooks recreate these owners; release closed engines between cases and files.
    close = undefined!;
    sessions = undefined!;
    queue = undefined!;
  }
});

test("concurrent resumes advance run ownership while the clock is unchanged", async () => {
  const session = await sessions.create({ project_id: projectId, title: "Resume", agent: "test" });
  const resumed = await Promise.all(Array.from({ length: 3 }, () => sessions.updateStatus(session.id, "in_progress")));
  const starts = [session, ...resumed].map((row) => row!.last_request_started!);
  expect(new Set(starts).size).toBe(4);
  expect(starts).toEqual([...starts].sort());
  for (const start of starts.slice(0, -1)) {
    expect(await sessions.updateStatus(session.id, "failed", { expectedLastRequestStarted: start })).toBeNull();
  }
  expect(await sessions.get(session.id)).toMatchObject({ status: "in_progress", last_request_started: starts.at(-1) });
});

test("dispatch and recovery never reuse a prior run identity", async () => {
  const session = await sessions.create({ project_id: projectId, title: "Dispatch", agent: "test" });
  const { entry } = await sessions.queueExistingWithEntry({
    id: session.id,
    prompt: "Next",
    request_kind: "follow_up",
  });
  const first = await sessions.claimQueuedForDispatch(session.id, entry!.queue_position);
  await sessions.recoverQueuedDispatchClaim(session.id, entry!.queue_position, first!.last_request_started);
  setSystemTime(new Date("2026-09-26T11:00:00.000Z"));
  const second = await sessions.claimQueuedForDispatch(session.id, entry!.queue_position);
  expect(first!.last_request_started! > session.last_request_started!).toBe(true);
  expect(second!.last_request_started! > first!.last_request_started!).toBe(true);
  expect(
    await sessions.recoverQueuedDispatchClaim(session.id, entry!.queue_position, first!.last_request_started),
  ).toBeNull();
  expect(await sessions.get(session.id)).toMatchObject({
    status: "in_progress",
    last_request_started: second!.last_request_started,
  });
  expect((await queue.get(entry!.queue_position))?.dispatch_started_at).not.toBeNull();
  expect(
    await sessions.updateStatus(session.id, "cancelled", { expectedLastRequestStarted: first!.last_request_started }),
  ).toBeNull();
  expect(await queue.get(entry!.queue_position)).not.toBeNull();
});

test("cancelling an active run preserves follow-ups and refuses stale run guards", async () => {
  const session = await sessions.create({ project_id: projectId, title: "Cancel", agent: "test" });
  const pending = await sessions.insertEntryForActive({
    id: session.id,
    prompt: "Next",
    request_kind: "follow_up",
    model: "saved-model",
    params_json: { thinking: "high" },
    attachments_json: [{ file_id: "saved-attachment" }],
  });
  if (!pending) throw new Error("The active follow-up was not accepted");
  expect(await sessions.updateStatus(session.id, "cancelled", { expectedLastRequestStarted: null })).toBeNull();
  expect(await queue.listPendingBySession(session.id)).toHaveLength(1);
  expect(
    await sessions.updateStatus(session.id, "cancelled", { expectedLastRequestStarted: session.last_request_started }),
  ).toMatchObject({ status: "cancelled" });
  expect(await queue.listPendingBySession(session.id)).toEqual([pending]);
});

test("cancellation prevents a delayed follow-up from entering the queue", async () => {
  const session = await sessions.create({ project_id: projectId, title: "Cancel", agent: "test" });
  await sessions.updateStatus(session.id, "cancelled");
  expect(await sessions.insertEntryForActive({ id: session.id, prompt: "Late", request_kind: "follow_up" })).toBeNull();
  expect(await queue.listPendingBySession(session.id)).toHaveLength(0);
});

test.each([
  "completed",
  "failed",
  "disconnected",
] as const)("%s clears queued sessions but preserves active follow-ups", async (status) => {
  const queued = await sessions.createQueuedWithEntry({
    project_id: projectId,
    title: "Queued",
    agent: "test",
    prompt: "Next",
    request_kind: "start",
  });
  await sessions.updateStatus(queued.id, status);
  expect(await queue.listPendingBySession(queued.id)).toHaveLength(0);
  const active = await sessions.create({ project_id: projectId, title: "Active", agent: "test" });
  await sessions.insertEntryForActive({ id: active.id, prompt: "Next", request_kind: "follow_up" });
  await sessions.updateStatus(active.id, status);
  expect(await queue.listPendingBySession(active.id)).toHaveLength(1);
});

test("cancelling an active run preserves ordinary follow-ups and uncertain native delivery", async () => {
  const session = await sessions.create({ project_id: projectId, title: "Held delivery", agent: "test" });
  const ordinary = await queue.create({ session_id: session.id, prompt: "Ordinary", request_kind: "follow_up" });
  const held = await queue.create({ session_id: session.id, prompt: "Possibly delivered", request_kind: "follow_up" });
  await queue.claimSteering(held.queue_position, held.revision, {
    id: "delivery",
    runStartedAt: session.last_request_started!,
  });
  await sessions.updateStatus(session.id, "cancelled");
  expect(await queue.get(ordinary.queue_position)).toEqual(ordinary);
  expect(await queue.get(held.queue_position)).toMatchObject({
    prompt: "Possibly delivered",
    steering_delivery_json: { id: "delivery" },
  });
});

test("an automatic follow-up cannot resume or queue after the observed run is stopped", async () => {
  const session = await sessions.create({ project_id: projectId, title: "Automatic continuation", agent: "test" });
  const observed = await sessions.updateStatus(session.id, "completed");
  const expectedRun = {
    status: observed!.status,
    startedAt: observed!.last_request_started,
    endedAt: observed!.last_request_ended,
  };
  await sessions.updateStatus(session.id, "cancelled");
  expect(
    await sessions.updateStatus(session.id, "in_progress", {
      expectedStatus: expectedRun.status,
      expectedLastRequestStarted: expectedRun.startedAt,
      expectedLastRequestEnded: expectedRun.endedAt,
    }),
  ).toBeNull();
  expect(
    await sessions.queueExistingWithEntry({
      id: session.id,
      prompt: "Automatic",
      request_kind: "follow_up",
      expectedRun,
    }),
  ).toEqual({ session: null, entry: null });
  expect(await queue.listPendingBySession(session.id)).toHaveLength(0);
  expect((await sessions.get(session.id))?.status).toBe("cancelled");
});

test.each([
  "completed",
  "failed",
  "disconnected",
] as const)("a late %s exit cannot overwrite a stopped run or discard its saved follow-ups", async (status) => {
  const session = await sessions.create({ project_id: projectId, title: "Stopped", agent: "test" });
  const saved = await sessions.insertEntryForActive({ id: session.id, prompt: "Keep", request_kind: "follow_up" });
  if (!saved) throw new Error("The active follow-up was not accepted");
  await sessions.updateStatus(session.id, "cancelled", { exitCause: "user_stop" });
  expect(await sessions.updateStatus(session.id, status)).toBeNull();
  expect(await sessions.get(session.id)).toMatchObject({ status: "cancelled" });
  expect(await queue.listPendingBySession(session.id)).toEqual([saved]);
});
