import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { DbClient } from "../../db/connection.pglite";
import { createDb } from "../../db/connection.pglite";
import { createProjectsDBService } from "../projects/projects";
import { createSessionsDBService } from "../sessions/sessions";
import { createSessionQueueEntriesDBService } from "./session-queue-entries";

let close: () => Promise<void>;
let db: DbClient;
let engine: Awaited<ReturnType<typeof createDb>>["pglite"];
let projectId: string;
let queueService: ReturnType<typeof createSessionQueueEntriesDBService>;
let sessionsService: ReturnType<typeof createSessionsDBService>;

beforeEach(async () => {
  const conn = await createDb({ path: ":memory:" });
  db = conn.db;
  engine = conn.pglite;
  close = conn.close;
  const projectsService = createProjectsDBService(db);
  sessionsService = createSessionsDBService(db);
  queueService = createSessionQueueEntriesDBService(db);
  const project = await projectsService.create({ name: "test-project" });
  projectId = project.id;
});

afterEach(async () => {
  try {
    await close();
  } finally {
    // Hooks recreate these owners; release closed engines between cases and files.
    close = undefined!;
    db = undefined!;
    engine = undefined!;
    queueService = undefined!;
    sessionsService = undefined!;
  }
});

describe("session queue entries service", () => {
  test("a claimed sender request prepares one immutable boundary owned by its exact run", async () => {
    const session = await sessionsService.create({ project_id: projectId, title: "Sender boundary", agent: "fake" });
    const entry = await queueService.create({
      session_id: session.id,
      prompt: "Inspect",
      request_kind: "start",
      sender_json: { type: "user", id: "person", name: "Alex" },
    });
    const run = "2026-11-24T18:00:00.001Z";
    expect(await queueService.setDispatchSenderBoundary(entry.queue_position, 0, run)).toBeNull();
    await queueService.markDispatchStarted(entry.queue_position);
    const results = await Promise.all([
      queueService.setDispatchSenderBoundary(entry.queue_position, 0, run),
      queueService.setDispatchSenderBoundary(entry.queue_position, 4, "2026-11-24T18:00:00.002Z"),
    ]);
    expect(results.filter((result) => result?.created)).toHaveLength(1);
    const prepared = results.find((result) => result?.created)!;
    expect(
      results.every(
        (result) => JSON.stringify(result?.entry.sender_json) === JSON.stringify(prepared.entry.sender_json),
      ),
    ).toBe(true);
    expect((await queueService.get(entry.queue_position))?.sender_json).toEqual(prepared.entry.sender_json);
  });

  test("creates steering evidence held from insertion so it cannot dispatch as a new turn", async () => {
    const session = await sessionsService.create({ project_id: projectId, title: "Active", agent: "fake" });
    const delivery = { id: "delivery", runStartedAt: session.last_request_started! };
    const entry = await queueService.createSteeringDelivery(
      {
        session_id: session.id,
        prompt: "Correction",
        request_kind: "follow_up",
        attachments_json: [{ file_id: "one" }, { file_id: "two" }],
      },
      delivery,
    );
    expect(entry.steering_delivery_json).toEqual(delivery);
    expect(await queueService.hasAttachment("two")).toBe(true);
    expect(await queueService.hasAttachment("other")).toBe(false);
    expect(await queueService.listPendingPositions()).toEqual([]);
    expect(await queueService.listPending()).toEqual([]);
    expect(await queueService.listPendingBySession(session.id)).toEqual([]);
    expect(await queueService.markDispatchStarted(entry.queue_position)).toBeNull();
    expect(await queueService.listSteeringDeliveries(session.id)).toEqual([entry]);
  });

  test("pending deletion preserves a claimed follow-up until dispatch cleanup", async () => {
    const session = await sessionsService.create({ project_id: projectId, title: "follow-up", agent: "fake" });
    const pending = await queueService.create({ session_id: session.id, prompt: "pending", request_kind: "follow_up" });
    const claimed = await queueService.create({ session_id: session.id, prompt: "claimed", request_kind: "follow_up" });
    await queueService.markDispatchStarted(claimed.queue_position);

    expect(await queueService.removePending(pending.queue_position)).toBe(true);
    expect(await queueService.removePending(claimed.queue_position)).toBe(false);
    expect(await queueService.removePending(pending.queue_position)).toBe(false);
    expect(await queueService.listDispatchStarted()).toEqual([expect.objectContaining({ prompt: "claimed" })]);

    await queueService.remove(claimed.queue_position);
    expect(await queueService.listDispatchStarted()).toEqual([]);
  });

  test("scopes dispatch claims to one session without narrowing the restart sweep", async () => {
    const first = await sessionsService.create({ project_id: projectId, title: "first", agent: "fake" });
    const second = await sessionsService.create({ project_id: projectId, title: "second", agent: "fake" });
    const request = { session_id: first.id, prompt: "one", request_kind: "start" };
    const one = await queueService.createDispatchStarted(request);
    const two = await queueService.createDispatchStarted({ ...request, session_id: second.id });
    await queueService.create({ ...request, request_kind: "follow_up" });

    expect(await queueService.listDispatchStarted(first.id)).toEqual([one]);
    expect(await queueService.listDispatchStarted(second.id)).toEqual([two]);
    expect(new Set(await queueService.listDispatchStarted())).toEqual(new Set([one, two]));
  });

  test("discovers only pending positions and sessions in FIFO order", async () => {
    const first = await sessionsService.create({ project_id: projectId, title: "first", agent: "claude-code" });
    const second = await sessionsService.create({ project_id: projectId, title: "second", agent: "claude-code" });
    const createdAt = new Date().toISOString();

    await queueService.create({ session_id: first.id, prompt: "first", request_kind: "start", created_at: createdAt });
    await queueService.create({
      session_id: second.id,
      prompt: "second",
      request_kind: "start",
      created_at: createdAt,
    });

    await queueService.createDispatchStarted({ session_id: first.id, prompt: "claimed", request_kind: "start" });
    const entries = await queueService.listPending();
    const positions = entries.map(({ queue_position, session_id }) => ({ queue_position, session_id }));
    expect(await queueService.listPendingPositions()).toEqual(positions);
    expect(await queueService.listPendingPositions(second.id)).toEqual([positions[1]]);

    expect(entries.map((entry) => entry.session_id)).toEqual([first.id, second.id]);
  });

  test("rolls back both pending updates when the second swap write fails", async () => {
    const session = await sessionsService.create({
      project_id: projectId,
      title: "swap rollback",
      agent: "claude-code",
    });
    const first = await queueService.create({
      session_id: session.id,
      prompt: "first",
      request_kind: "follow_up",
    });
    const second = await queueService.create({
      session_id: session.id,
      prompt: "second",
      request_kind: "follow_up",
    });

    await expect(
      queueService.swapPending(first!.queue_position, { prompt: "second" }, second!.queue_position, {
        prompt: null as never,
      }),
    ).rejects.toThrow();

    const entries = await queueService.listPendingBySession(session.id);
    expect(entries.map((entry) => entry.prompt)).toEqual(["first", "second"]);
  });
});

test("saved execution settings survive session selection changes", async () => {
  const session = await sessionsService.create({
    project_id: projectId,
    title: "Settings",
    agent: "fake",
    last_selected_model: "first-model",
  });
  const entry = await sessionsService.insertEntryForActive({
    id: session.id,
    prompt: "Next",
    request_kind: "follow_up",
    model: "queued-model",
    params_json: { thinking: "high" },
  });
  await sessionsService.update(session.id, { last_selected_model: "other-model" });
  expect(await queueService.get(entry!.queue_position)).toMatchObject({
    model: "queued-model",
    params_json: { thinking: "high" },
  });
});

test("combining checks both saved revisions and commits the complete request together", async () => {
  const session = await sessionsService.create({ project_id: projectId, title: "Combine", agent: "fake" });
  const first = await queueService.create({
    session_id: session.id,
    prompt: "First",
    request_kind: "follow_up",
    model: "model",
    params_json: { thinking: "high" },
    attachments_json: [{ file_id: "a" }],
  });
  const second = await queueService.create({
    session_id: session.id,
    prompt: "Second",
    request_kind: "follow_up",
    model: "model",
    params_json: { thinking: "high" },
    attachments_json: [{ file_id: "b" }, { file_id: "a" }],
  });
  const combined = await queueService.combinePending({
    sessionId: session.id,
    sourcePosition: first.queue_position,
    targetPosition: second.queue_position,
    sourceRevision: first.revision,
    targetRevision: second.revision,
  });
  expect(combined).toMatchObject({
    prompt: "First\n\nSecond",
    model: "model",
    params_json: { thinking: "high" },
    attachments_json: [{ file_id: "b" }, { file_id: "a" }],
  });
  expect(combined!.revision).not.toBe(second.revision);
  expect(await queueService.listPendingBySession(session.id)).toEqual([combined!]);
});

test("stale, claimed, and incompatible combine participants preserve both requests", async () => {
  const session = await sessionsService.create({ project_id: projectId, title: "Combine guards", agent: "fake" });
  const first = await queueService.create({
    session_id: session.id,
    prompt: "First",
    request_kind: "follow_up",
    model: "one",
  });
  const second = await queueService.create({
    session_id: session.id,
    prompt: "Second",
    request_kind: "follow_up",
    model: "two",
  });
  const input = {
    sessionId: session.id,
    sourcePosition: first.queue_position,
    targetPosition: second.queue_position,
    sourceRevision: first.revision,
    targetRevision: second.revision,
  };
  expect(await queueService.combinePending(input)).toBeNull();
  const updated = await queueService.updatePending(second.queue_position, { model: "one" }, second.revision);
  expect(await queueService.combinePending(input)).toBeNull();
  await queueService.markDispatchStarted(first.queue_position);
  expect(await queueService.combinePending({ ...input, targetRevision: updated!.revision })).toBeNull();
  expect((await queueService.get(first.queue_position))!.prompt).toBe("First");
  expect((await queueService.get(second.queue_position))!.prompt).toBe("Second");
});

test("identical requests acquire new revisions on edits and reorder", async () => {
  const session = await sessionsService.create({ project_id: projectId, title: "Revisions", agent: "fake" });
  const first = await queueService.create({ session_id: session.id, prompt: "Same", request_kind: "follow_up" });
  const second = await queueService.create({ session_id: session.id, prompt: "Same", request_kind: "follow_up" });
  expect(first.revision).not.toBe(second.revision);
  await queueService.swapPending(first.queue_position, { prompt: "Same" }, second.queue_position, { prompt: "Same" });
  expect(await queueService.updatePending(first.queue_position, { prompt: "Stale" }, first.revision)).toBeNull();
  expect((await queueService.get(first.queue_position))!.prompt).toBe("Same");
});

test("queue discovery includes held and pending requests exactly once and excludes dispatched work", async () => {
  const session = await sessionsService.create({ project_id: projectId, title: "discovery", agent: "fake" });
  const pending = await queueService.create({ session_id: session.id, prompt: "pending", request_kind: "follow_up" });
  const held = await queueService.create({ session_id: session.id, prompt: "held", request_kind: "follow_up" });
  const dispatched = await queueService.create({
    session_id: session.id,
    prompt: "dispatched",
    request_kind: "follow_up",
  });
  await queueService.claimSteering(held.queue_position, held.revision, { id: "delivery", runStartedAt: "run" });
  await queueService.markDispatchStarted(dispatched.queue_position);
  expect((await queueService.listUndispatchedBySession(session.id)).map((entry) => entry.queue_position)).toEqual([
    pending.queue_position,
    held.queue_position,
  ]);
  await queueService.releaseSteering(held.queue_position, "delivery");
  expect((await queueService.listUndispatchedBySession(session.id)).map((entry) => entry.queue_position)).toEqual([
    pending.queue_position,
    held.queue_position,
  ]);
});

test.each(["direct", "queued"])("caller abort after the %s insert rolls back admission", async (mode) => {
  const controller = new AbortController();
  const { signal } = controller;
  const input = { project_id: projectId, title: "Work", agent: "fake", prompt: "Run once", request_kind: "start" };
  const submission = {
    project_id: projectId,
    owner_id: "local",
    extension_id: "pstdio.test",
    device_id: "device",
    key: "request",
    fingerprint: "prompt",
  };
  // Interrupt a real write after SQL has returned the inserted row, while rollback is still possible.
  const transaction = engine.transaction.bind(engine);
  engine.transaction = (run) =>
    transaction(async (tx) => {
      const query = tx.query.bind(tx);
      tx.query = async <T>(...args: Parameters<typeof query>) => {
        const result = await query<T>(...args);
        if (/insert into "session_queue_entries"/i.test(args[0])) controller.abort(new Error("Caller ended"));
        return result;
      };
      return run(tx);
    });
  const start = async () => {
    if (mode === "queued") return sessionsService.createQueuedWithEntry({ ...input, signal, submission });
    const session = await sessionsService.create(input);
    return queueService.createDispatchStarted({ ...input, session_id: session.id }, signal);
  };
  await expect(start()).rejects.toThrow("Caller ended");
  expect(await queueService.listPending()).toEqual([]);
  expect(await queueService.listDispatchStarted()).toEqual([]);
  expect(await queueService.getSubmission(submission)).toBeNull();
  if (mode === "queued") expect(await sessionsService.list(projectId)).toEqual([]);
});
