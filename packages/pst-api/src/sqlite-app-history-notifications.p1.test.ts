import { expect, test } from "bun:test";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createSqliteAppLocalServices } from "./sqlite-app-local-services";
import { expectRejection } from "./test-utils/expect-rejection";
import { createSqliteRecordsFixture } from "./test-utils/sqlite-records.fixture";

const fixture = () => {
  const state = createSqliteRecordsFixture();
  const services = createSqliteAppLocalServices({
    db: state.connection.db,
    history: state.local.history,
    core: state.core,
    cleanup: {
      onCleanupError: (error) => {
        throw error;
      },
      onRepaired: () => {},
    },
  });
  return {
    state,
    services,
    async close() {
      try {
        await services.close();
      } finally {
        await state.close();
      }
    },
  };
};

test("actual SQLite source mutations notify from their committed journal, including queue, links and owned files", async () => {
  const f = fixture();
  const observed: number[] = [];
  let stop = () => {};
  const changed = async (run: () => Promise<unknown>) => {
    const before = f.state.local.history.revision();
    await run();
    expect(observed.at(-1)).toBe(f.state.local.history.revision());
    expect(observed.at(-1)).toBeGreaterThan(before);
  };
  try {
    stop = f.services.observeHistoryChanges(() => observed.push(f.state.local.history.revision()));
    await changed(() =>
      f.services.sessionsDBService.create({ id: "s", project_id: "p", title: "Session", agent: "test" }),
    );
    const workspace = await f.services.workspacesDBService.createStandalone({ project_id: "p", name: "Workspace" });
    expect(observed.at(-1)).toBe(f.state.local.history.revision());
    await changed(() =>
      f.services.sessionQueueEntriesDBService.create({ session_id: "s", prompt: "Next", request_kind: "follow_up" }),
    );
    await changed(() => f.services.workspaceSessionsDBService.link(workspace.id, "s"));
    const path = join(f.state.home, "transcript");
    await writeFile(path, "first");
    f.state.local.files.insert({
      id: "f",
      project_id: "p",
      file_name: "Transcript",
      file_kind: "session_messages",
      storage_path: path,
      size_bytes: 5,
      hash: "a".repeat(64),
    });
    await changed(() => f.services.sessionsDBService.update("s", { session_file_id: "f" }));
    await changed(() =>
      f.services.filesDBService.updateMetadata(
        "f",
        { size_bytes: 6, hash: "b".repeat(64), updated_at: new Date().toISOString() },
        () => writeFile(path, "second"),
      ),
    );
    const source = await f.services.installedExtensionSourcesDBService.register({
      install_name: "files",
      extension_id: "example.files",
      display_name: "Files",
      source_kind: "local_path",
      source_path: join(f.state.home, "extension"),
    });
    const instance = await f.services.extensionInstancesDBService.create({
      installed_extension_id: source.id,
      scope_type: "project",
      scope_id: "p",
    });
    const scope = {
      project_id: "p",
      extension_instance_id: instance.id,
      file_id: "f",
      scope_type: "project",
      scope_id: "p",
    };
    await changed(() => f.services.extensionFilesDBService.attach(scope));
    await changed(() => f.services.extensionFilesDBService.detach(scope));
    const beforeReads = observed.length;
    await f.services.sessionsDBService.get("s");
    await f.services.workspaceSessionsDBService.listByWorkspace(workspace.id);
    await f.services.filesDBService.get("f");
    expect(observed).toHaveLength(beforeReads);
  } finally {
    stop();
    await f.close();
  }
});

test("journal capture, Records changes and refused local mutations do not invent source notifications", async () => {
  const f = fixture();
  let observed = 0;
  let stop = () => {};
  try {
    stop = f.services.observeHistoryChanges(() => observed++);
    await f.services.sessionsDBService.create({ id: "s", project_id: "p", title: "Session", agent: "test" });
    const before = observed;
    await expectRejection(
      f.services.sessionsDBService.create({ id: "s", project_id: "p", title: "Duplicate", agent: "test" }),
    ).toThrow();
    const change = f.state.local.history.pending()[0]!;
    const owner = { managerOrigin: "https://manager.example", accountId: "alice" };
    expect(f.state.local.history.capture(change.kind, change.id, change.revision, owner)).not.toBeNull();
    expect(f.state.local.history.ack(change.kind, change.id, change.revision, owner)).toBe(true);
    const recordOwner = { projectId: "p", ownerId: "example.files" };
    await f.state.records.registerKinds({ ...recordOwner, kinds: { note: {} } });
    await f.state.records.forOwner(recordOwner).commit({
      operationId: "record-only",
      edits: [{ id: "note", kind: "note", replace: { title: "A Records change" } }],
    });
    expect(observed).toBe(before);
  } finally {
    stop();
    await f.close();
  }
});

test("mutation notifications survive a failed physical owner and retire after that owner drains", async () => {
  const f = fixture();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const error = new Error("Physical file cleanup failed");
  let observed = 0;
  let drained = false;
  let stop = () => {};
  let writing: Promise<unknown> | undefined;
  let closed: Promise<void> | undefined;
  try {
    stop = f.services.observeHistoryChanges(() => observed++);
    await f.services.sessionsDBService.create({ id: "s", project_id: "p", title: "Session", agent: "test" });
    f.state.local.files.insert({
      id: "f",
      project_id: "p",
      file_name: "Transcript",
      file_kind: "session_messages",
      storage_path: join(f.state.home, "transcript"),
      size_bytes: 1,
    });
    await f.services.sessionsDBService.update("s", { session_file_id: "f" });
    const before = observed;
    writing = f.services.filesDBService.withRemoval("f", async () => {
      f.state.local.files.updateMetadata("f", {
        size_bytes: 2,
        hash: "c".repeat(64),
      });
      entered.resolve();
      await release.promise;
      throw error;
    });
    const failed = writing.catch((reason: unknown) => reason);
    await entered.promise;
    expect(observed).toBe(before);
    closed = f.services.close().then(() => {
      drained = true;
    });
    await Promise.resolve();
    expect(drained).toBe(false);
    release.resolve();
    expect(await failed).toBe(error);
    await closed;
    expect(drained).toBe(true);
    expect(observed).toBeGreaterThan(before);
    expect(() => f.services.observeHistoryChanges(() => {})).toThrow("closed");
    stop();
    stop();
  } finally {
    release.resolve();
    await writing?.catch(() => {});
    await closed;
    stop();
    await f.close();
  }
});

test("a failing notification observer cannot reverse a committed source mutation or hide another observer", async () => {
  const f = fixture();
  let observed = 0;
  let stopFailure = () => {};
  let stop = () => {};
  try {
    stopFailure = f.services.observeHistoryChanges(() => {
      throw new Error("Notification observer failed");
    });
    stop = f.services.observeHistoryChanges(() => observed++);
    const session = await f.services.sessionsDBService.create({ project_id: "p", title: "Session", agent: "test" });
    expect(f.state.local.sessions.get(session.id)?.title).toBe("Session");
    expect(f.state.local.history.change("session", session.id)).not.toBeNull();
    expect(observed).toBeGreaterThan(0);
  } finally {
    stopFailure();
    stop();
    await f.close();
  }
});
