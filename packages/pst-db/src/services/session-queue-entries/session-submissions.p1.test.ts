import { afterEach, beforeEach, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createSqliteDb as createDb } from "../../db/sqlite/open";
import { session_submissions } from "../../db/sqlite/tables";
import { createProjectsDBService } from "../projects/projects";
import { createSessionsDBService } from "../sessions/sessions";
import { createSessionQueueEntriesDBService } from "./session-queue-entries";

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
  connection = createDb({ path: ":memory:" });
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
  await connection.db
    .update(session_submissions)
    .set({ created_at: old })
    .where(eq(session_submissions.key, identity.key));
  expect(await queue.getSubmission(identity)).not.toBeNull();
  await connection.db
    .update(session_submissions)
    .set({ deleted_at: old, assistant_message_ids: [] })
    .where(eq(session_submissions.key, identity.key));
  expect(await queue.getSubmission(identity)).toBeNull();
});
