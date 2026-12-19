import { afterEach, beforeEach, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { session_submissions } from "../db/schemas.sqlite";
import { createSqliteProjectsAppService as createProjectsDBService } from "./projects";
import { createSessionQueueEntriesDBService } from "./session-queue-entries";
import { createSqliteSessionLocalService as createSessionsDBService } from "./sessions-local";
import { createDb } from "./sqlite-app.fixture";

let connection: Awaited<ReturnType<typeof createDb>>;
let sessions: ReturnType<typeof createSessionsDBService>;
let queue: ReturnType<typeof createSessionQueueEntriesDBService>;
let identity: {
  project_id: string;
  owner_id: string;
  extension_id: string;
  key: string;
  device_id: string;
  fingerprint: string;
};
beforeEach(async () => {
  connection = await createDb({ path: ":memory:" });
  sessions = createSessionsDBService(connection.db);
  queue = createSessionQueueEntriesDBService(connection.db);
  const project = await createProjectsDBService(connection.db).create({ name: "Receipts" });
  identity = {
    project_id: project.id,
    owner_id: "owner",
    extension_id: "pstdio.test",
    key: "key",
    device_id: "device",
    fingerprint: "digest",
  };
});
afterEach(async () => {
  await connection.close();
  connection = undefined!;
  sessions = undefined!;
  queue = undefined!;
});
const admit = () =>
  sessions.createQueuedWithEntry({
    project_id: identity.project_id,
    title: "Queued",
    agent: "fake",
    prompt: "Hello",
    request_kind: "start",
    submission: identity,
  });

test("a duplicate durable key rolls back the second session and queue admission", async () => {
  const first = await admit();
  const rejection = await admit().then(
    () => null,
    (error) => error,
  );
  expect(rejection).not.toBeNull();
  expect((await sessions.list(identity.project_id)).map((row) => row.id)).toEqual([first.id]);
  expect(await queue.listPending()).toHaveLength(1);
  expect(await queue.getSubmission(identity)).toMatchObject({ session_id: first.id, status: "queued" });
  expect(await queue.getSubmission({ ...identity, owner_id: "another" })).toBeNull();
});

test.each([
  "completed",
  "failed",
  "cancelled",
] as const)("terminal %s survives queue cleanup with an empty result", async (status) => {
  const session = await admit();
  const row = (await queue.listPending())[0]!;
  await sessions.claimQueuedForDispatch(session.id, row.queue_position);
  await queue.remove(row.queue_position);
  await sessions.updateStatus(session.id, status);
  expect(await queue.getSubmission(identity)).toMatchObject({ status, assistant_message_ids: [] });
});

test("removing pending work cancels its receipt and moving other work cannot exchange its identity", async () => {
  const session = await admit();
  const row = (await queue.listPending())[0]!;
  const other = await queue.create({ session_id: session.id, prompt: "Other", request_kind: "follow_up" });
  expect(
    await queue.movePending({ sessionId: session.id, queuePosition: other.queue_position, direction: "up", steps: 1 }),
  ).toBeNull();
  expect(await queue.removePending(row.queue_position, row.revision)).toBe(true);
  expect(await queue.getSubmission(identity)).toMatchObject({ status: "cancelled", exit_cause: "user_stop" });
});

test("retention keeps live keys indefinitely and removes only expired no-content tombstones", async () => {
  await admit();
  const old = new Date(Date.now() - 91 * 86400000).toISOString();
  connection.db
    .update(session_submissions)
    .set({ created_at: old })
    .where(eq(session_submissions.key, identity.key))
    .run();
  expect(await queue.getSubmission(identity)).not.toBeNull();
  connection.db
    .update(session_submissions)
    .set({ deleted_at: old, assistant_message_ids: [] })
    .where(eq(session_submissions.key, identity.key))
    .run();
  expect(await queue.getSubmission(identity)).toBeNull();
});

test("failed admission cannot leave a session or prompt under a different project", async () => {
  const other = await createProjectsDBService(connection.db).create({ name: "Other" });
  await expect(
    sessions.createQueuedWithEntry({
      project_id: other.id,
      title: "Mismatch",
      agent: "fake",
      prompt: "Private",
      request_kind: "start",
      submission: identity,
    }),
  ).rejects.toThrow();
  expect(await sessions.list(other.id)).toEqual([]);
  expect(await queue.listPending()).toEqual([]);
});

test("recovered dispatch requeues the receipt and checkpoint recovery finalizes correlated output", async () => {
  const { id } = await admit();
  const position = (await queue.listPending())[0]!.queue_position;
  const run = await sessions.claimQueuedForDispatch(id, position);
  expect(await queue.getSubmission(identity)).toMatchObject({ status: "running" });
  await sessions.recoverQueuedDispatchClaim(id, position, run!.last_request_started);
  expect(await queue.getSubmission(identity)).toMatchObject({ status: "queued" });
  await sessions.claimQueuedForDispatch(id, position);
  await sessions.updateStatus(id, "completed", { submissionOutputPending: "saved" });
  expect(await queue.pendingSubmissionOutput(id, position)).toBe("saved");
  await queue.recordSubmissionMessages(id, [
    { id: "user", role: "user", sender: { requestId: `${id}:${position}` } },
    { id: "answer", role: "assistant" },
    { id: "next", role: "user" },
    { id: "other", role: "assistant" },
  ]);
  await queue.finishSubmissionAfterCheckpoint(id, position);
  expect(await queue.getSubmission(identity)).toMatchObject({ status: "completed", assistant_message_ids: ["answer"] });
});

test("late steering refusal detaches the joined receipt without changing the original", async () => {
  const { id } = await admit();
  const position = (await queue.listPending())[0]!.queue_position;
  const run = await sessions.claimQueuedForDispatch(id, position);
  const scope = { ...identity, key: "steer" };
  const delivery = { id: "delivery", runStartedAt: run!.last_request_started!, requestPosition: position };
  const entry = await queue.createSteeredSubmission({ session_id: id, prompt: "One more" }, delivery, scope);
  await sessions.updateStatus(id, "cancelled");
  expect(await queue.getSubmission(scope)).toMatchObject({ status: "cancelled", queue_position: position });
  expect(await queue.requeueSteeredSubmission(entry.queue_position, "wrong", scope)).toBeNull();
  await queue.requeueSteeredSubmission(entry.queue_position, delivery.id, scope);
  expect(await queue.getSubmission(scope)).toMatchObject({
    status: "queued",
    queue_position: entry.queue_position,
    exit_cause: null,
  });
  expect(await queue.getSubmission(identity)).toMatchObject({ status: "cancelled", queue_position: position });
});
