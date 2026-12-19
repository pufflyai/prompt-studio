import { expect, spyOn, test } from "bun:test";
import { join } from "node:path";
import { createSqliteFilesAppService, createSqliteSessionsAppService } from "pstdio-db/sqlite";
import { createFilesStorageService } from "pstdio-storage";
import { EventBus } from "../features/sync/event-bus";
import { createSqliteRecordsFixture } from "../test-utils/sqlite-records.fixture";
import { createFileService } from "./file-service";
import { createSessionService } from "./session-service";

const services = (state: ReturnType<typeof createSqliteRecordsFixture>) => {
  const eventBus = new EventBus();
  const failures: unknown[] = [];
  const repaired: unknown[] = [];
  const raw = createSqliteSessionsAppService(state.connection.db, state.core.links, {
    onCleanupError: (error) => {
      failures.push(error);
    },
    onRepaired: (changes) => {
      repaired.push(...changes);
    },
  });
  const sessions = createSessionService({ sessionsDb: raw, eventBus });
  const files = createFileService({
    filesDBService: createSqliteFilesAppService(state.connection.db, state.core.links),
    filesStorageService: createFilesStorageService(join(state.home, "storage")),
    eventBus,
  });
  return { raw, sessions, files, eventBus, failures, repaired };
};
const checkpoint = async (input: ReturnType<typeof services>) => {
  const session = await input.sessions.create({ project_id: "p", title: "Saved", agent: "test", status: "completed" });
  const file = await input.files.upload({
    project_id: "p",
    file_name: "transcript.json",
    file_kind: "session_messages",
    data: Buffer.from("saved transcript"),
  });
  await input.sessions.update(session.id, { session_file_id: file.id });
  return { session, file };
};

test("preparing a SQLite checkpoint removal retains its readable source until the final metadata decision", async () => {
  const state = createSqliteRecordsFixture();
  try {
    const files = createFileService({
      filesDBService: createSqliteFilesAppService(state.connection.db, state.core.links),
      filesStorageService: createFilesStorageService(join(state.home, "storage")),
      eventBus: new EventBus(),
    });
    const file = await files.upload({
      project_id: "p",
      file_name: "transcript.json",
      file_kind: "session_messages",
      data: Buffer.from("saved transcript"),
    });
    const preparation = await files.prepareRemoval(file, { retainSourceUntilCommit: true });
    expect(await Bun.file(file.storage_path).text()).toBe("saved transcript");
    await preparation.rollback();
    expect(await files.get(file.id)).not.toBeNull();
    expect(await Bun.file(file.storage_path).text()).toBe("saved transcript");
  } finally {
    await state.close();
  }
});

test("SQLite session deletion commits source, checkpoint metadata and its link-cleanup receipt before byte removal", async () => {
  const state = createSqliteRecordsFixture();
  try {
    const input = services(state);
    const { session, file } = await checkpoint(input);
    expect((await input.sessions.remove(session.id, input.files)).status).toBe("removed");
    expect(await input.sessions.get(session.id)).toBeNull();
    expect(await input.files.get(file.id)).toBeNull();
    expect(await Bun.file(file.storage_path).exists()).toBe(false);
    expect(state.local.history.pending().find(({ id }) => id === session.id)?.deleted).toBe(true);
    expect(state.local.resourceRemovals.pending({ limit: 200 })).toEqual([]);
    expect(input.failures).toEqual([]);
  } finally {
    await state.close();
  }
});

test("a new real Records file reference during preparation retains checkpoint bytes and its metadata", async () => {
  const state = createSqliteRecordsFixture();
  const release = Promise.withResolvers<void>();
  let pending: Promise<unknown> | undefined;
  try {
    const input = services(state);
    const { session, file } = await checkpoint(input);
    const entered = Promise.withResolvers<void>();
    const prepare = input.files.prepareRemoval;
    spyOn(input.files, "prepareRemoval").mockImplementation(async (...args) => {
      const prepared = await prepare(...args);
      entered.resolve();
      await release.promise;
      return prepared;
    });
    const removing = input.sessions.remove(session.id, input.files);
    pending = removing;
    void removing.catch(entered.reject);
    await entered.promise;
    expect(await Bun.file(file.storage_path).text()).toBe("saved transcript");
    const owner = { projectId: "p", ownerId: "example.notes" };
    await state.records.registerKinds({ ...owner, kinds: { note: { refs: "links" } } });
    await state.records.forOwner(owner).commit({
      operationId: "file-reference",
      edits: [
        {
          id: "note",
          kind: "note",
          replace: {
            links: { [`context:file:${file.id}`]: { localTarget: { type: "file", id: file.id }, fromItem: true } },
          },
        },
      ],
    });
    release.resolve();
    const result = await removing;
    expect(result.status).toBe("removed");
    if (result.status !== "removed") throw new Error("Wrong result");
    expect(result.checkpointId).toBeUndefined();
    expect(await input.files.get(file.id)).not.toBeNull();
    expect(await Bun.file(file.storage_path).text()).toBe("saved transcript");
    expect(await state.core.links.hasFileReferences("p", file.id)).toBe(true);
  } finally {
    release.resolve();
    await pending?.catch(() => {});
    await state.close();
  }
});

test("a queue edit during checkpoint preparation refuses deletion and preserves source bytes", async () => {
  const state = createSqliteRecordsFixture();
  const release = Promise.withResolvers<void>();
  let pending: Promise<unknown> | undefined;
  try {
    const input = services(state);
    const { session, file } = await checkpoint(input);
    const entered = Promise.withResolvers<void>();
    const prepare = input.files.prepareRemoval;
    spyOn(input.files, "prepareRemoval").mockImplementation(async (...args) => {
      const prepared = await prepare(...args);
      entered.resolve();
      await release.promise;
      return prepared;
    });
    const removing = input.sessions.remove(session.id, input.files);
    pending = removing;
    void removing.catch(entered.reject);
    await entered.promise;
    state.local.queue.create({ session_id: session.id, prompt: "Keep the source", request_kind: "follow_up" });
    release.resolve();
    expect(await removing).toEqual({ status: "busy" });
    expect(await input.sessions.get(session.id)).not.toBeNull();
    expect(await input.files.get(file.id)).not.toBeNull();
    expect(await Bun.file(file.storage_path).text()).toBe("saved transcript");
    expect(state.local.resourceRemovals.pending({ limit: 200 })).toEqual([]);
  } finally {
    release.resolve();
    await pending?.catch(() => {});
    await state.close();
  }
});

test("session checkpoint cleanup respects local clones and another session's queued attachments", async () => {
  const state = createSqliteRecordsFixture();
  try {
    const input = services(state);
    const first = await checkpoint(input);
    await input.sessions.create({
      project_id: "p",
      title: "Clone",
      agent: "test",
      status: "completed",
      original_session_id: first.session.id,
    });
    const second = await checkpoint(input);
    state.local.queue.create({
      session_id: first.session.id,
      prompt: "Attachment owner",
      attachments_json: [{ file_id: second.file.id }],
    });
    // The attachment-owning session stays busy; remove its different checkpoint owner first.
    expect((await input.sessions.remove(second.session.id, input.files)).status).toBe("removed");
    expect(await input.files.get(second.file.id)).not.toBeNull();
    state.local.queue.complete(state.local.queue.listPending(first.session.id)[0]!.queue_position);
    expect((await input.sessions.remove(first.session.id, input.files)).status).toBe("removed");
    expect(await input.files.get(first.file.id)).not.toBeNull();
    expect(await Bun.file(first.file.storage_path).text()).toBe("saved transcript");
  } finally {
    await state.close();
  }
});

test("one unavailable cleanup does not starve another resource's durable repair", async () => {
  const state = createSqliteRecordsFixture();
  try {
    const input = services(state);
    const ids = ["00000000-0000-8000-8000-000000000001", "00000000-0000-8000-8000-000000000002"];
    for (const id of ids)
      await input.sessions.create({ id, project_id: "p", title: id, agent: "test", status: "completed" });
    const owner = { projectId: "p", ownerId: "example.notes" };
    await state.records.registerKinds({ ...owner, kinds: { note: { refs: "links" } } });
    await state.records.forOwner(owner).commit({
      operationId: "two-sources",
      edits: [
        {
          id: "note",
          kind: "note",
          replace: {
            links: Object.fromEntries(
              ids.map((id) => [`context:session:${id}`, { localTarget: { type: "session", id }, fromItem: true }]),
            ),
          },
        },
      ],
    });
    const remove = state.core.links.removeResource;
    const mocked = spyOn(state.core.links, "removeResource").mockRejectedValue(new Error("Temporarily unavailable"));
    for (const id of ids) expect((await input.sessions.remove(id, input.files)).status).toBe("removed");
    mocked.mockImplementation((resource) =>
      resource.id === ids[0] ? Promise.reject(new Error("First owner unavailable")) : remove(resource),
    );
    await input.raw.recoverResourceRemovals();
    expect(state.local.resourceRemovals.pending({ limit: 200 }).map(({ change }) => change.id)).toEqual([ids[0]!]);
    expect(await state.core.links.readAnchors("session", "p", ids[1]!, { includeIncoming: true })).toEqual([]);
    expect(input.repaired).toHaveLength(1);
  } finally {
    await state.close();
  }
});

test("a failed SQLite deletion restores its retained preparation without publishing removal", async () => {
  const state = createSqliteRecordsFixture();
  try {
    const input = services(state);
    const { session, file } = await checkpoint(input);
    const events: unknown[] = [];
    input.eventBus.subscribe((event) => {
      events.push(event);
    });
    state.connection.sqlite.exec(
      "CREATE TEMP TRIGGER fail_session_delete BEFORE DELETE ON sessions BEGIN SELECT RAISE(ABORT, 'delete interrupted'); END",
    );
    await expect(input.sessions.remove(session.id, input.files)).rejects.toThrow("delete interrupted");
    expect(await input.sessions.get(session.id)).not.toBeNull();
    expect(await input.files.get(file.id)).not.toBeNull();
    expect(await Bun.file(file.storage_path).text()).toBe("saved transcript");
    expect(state.local.resourceRemovals.pending({ limit: 200 })).toEqual([]);
    expect(events).toEqual([]);
  } finally {
    await state.close();
  }
});

test("failed cleanup receipt persistence rolls back the source deletion, checkpoint metadata and history revision", async () => {
  const state = createSqliteRecordsFixture();
  try {
    const input = services(state);
    const { session, file } = await checkpoint(input);
    const before = state.local.history.pending();
    state.connection.sqlite.exec(
      "CREATE TEMP TRIGGER fail_removal_receipt BEFORE INSERT ON meta WHEN new.key >= 'resource:removal:' AND new.key < 'resource:removal;' BEGIN SELECT RAISE(ABORT, 'receipt interrupted'); END",
    );
    await expect(input.sessions.remove(session.id, input.files)).rejects.toThrow("receipt interrupted");
    expect(await input.sessions.get(session.id)).not.toBeNull();
    expect(await input.files.get(file.id)).not.toBeNull();
    expect(await Bun.file(file.storage_path).text()).toBe("saved transcript");
    expect(state.local.history.pending()).toEqual(before);
    expect(state.local.resourceRemovals.pending({ limit: 200 })).toEqual([]);
  } finally {
    await state.close();
  }
});

test("a durable local deletion survives failed Records cleanup and repairs both directions after reopen", async () => {
  const state = createSqliteRecordsFixture();
  try {
    let input = services(state);
    const { session, file } = await checkpoint(input);
    const owner = { projectId: "p", ownerId: "example.notes" };
    await state.records.registerKinds({ ...owner, kinds: { note: { refs: "links" } } });
    await state.records.forOwner(owner).commit({
      operationId: "session-ref",
      edits: [
        {
          id: "note",
          kind: "note",
          replace: {
            links: {
              [`context:session:${session.id}`]: { localTarget: { type: "session", id: session.id }, fromItem: true },
            },
          },
        },
      ],
    });
    spyOn(state.core.links, "removeResource").mockRejectedValue(new Error("Records cleanup interrupted"));
    expect((await input.sessions.remove(session.id, input.files)).status).toBe("removed");
    expect(await input.files.get(file.id)).toBeNull();
    expect(await Bun.file(file.storage_path).exists()).toBe(false);
    expect(input.failures).toHaveLength(1);
    expect(state.local.resourceRemovals.pending({ limit: 200 })).toHaveLength(1);
    await state.restart();
    input = services(state);
    await input.raw.recoverResourceRemovals();
    expect(state.local.resourceRemovals.pending({ limit: 200 })).toEqual([]);
    expect(await state.core.links.readAnchors("session", "p", session.id, { includeIncoming: true })).toEqual([]);
    expect(await state.records.forOwner(owner).get("note")).toBeDefined();
    expect(await state.records.forOwner(owner).refs("note", { dir: "out" })).toEqual([]);
    expect(input.repaired).toHaveLength(1);
  } finally {
    await state.close();
  }
});
