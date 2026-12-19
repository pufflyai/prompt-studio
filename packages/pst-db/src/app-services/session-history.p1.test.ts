import { expect, test } from "bun:test";
import { openSqliteDatabase } from "../db/connection.sqlite";
import { createSqliteCoreServices } from "../sqlite-services/core-services";
import { createSessionQueueEntriesDBService } from "./session-queue-entries";
import { createSqliteSessionLocalService } from "./sessions-local";

const historyOwner = { managerOrigin: "https://manager.example", accountId: "alice" };

test("accepted queue edits publish one consistent session revision and refused dispatch leaves it unchanged", async () => {
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  try {
    const local = createSqliteCoreServices(connection.db);
    local.projects.create({ id: "p", name: "Project" });
    const sessions = createSqliteSessionLocalService(connection.db);
    const session = await sessions.createQueuedWithEntry({
      id: "s",
      project_id: "p",
      title: "Queued",
      agent: "test",
      prompt: "First",
      request_kind: "start",
    });
    const first = local.history.pending()[0]!;
    const snapshot = local.history.capture("session", session.id, first.revision, historyOwner)!;
    if (snapshot.kind !== "session") throw new Error("Wrong source kind");
    expect(snapshot.row?.status).toBe("queued");
    expect(snapshot.entries.map(({ prompt }) => prompt)).toEqual(["First"]);
    expect(await sessions.claimQueuedForDispatch(session.id, -1)).toBeNull();
    expect(local.history.pending()).toEqual([first]);
    const queue = createSessionQueueEntriesDBService(connection.db);
    const entry = snapshot.entries[0]!;
    await queue.updatePending(entry.queue_position, { prompt: "Latest" }, entry.revision);
    expect(local.history.capture("session", session.id, first.revision, historyOwner)).toBeNull();
    const latest = local.history.pending()[0]!;
    const changed = local.history.capture("session", session.id, latest.revision, historyOwner)!;
    if (changed.kind !== "session") throw new Error("Wrong source kind");
    expect(changed.entries.map(({ prompt }) => prompt)).toEqual(["Latest"]);
    expect(snapshot.entries.map(({ prompt }) => prompt)).toEqual(["First"]);
    expect(local.history.ack("session", session.id, first.revision, historyOwner)).toBe(false);
    expect(local.history.ack("session", session.id, latest.revision, historyOwner)).toBe(true);
    expect(local.history.pending()).toEqual([]);
  } finally {
    connection.close();
  }
});

test("an active queue insert rolls back if its history marker cannot commit and refused object mutations stay clean", async () => {
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  try {
    const local = createSqliteCoreServices(connection.db);
    local.projects.create({ id: "p", name: "Project" });
    const service = createSqliteSessionLocalService(connection.db);
    await service.create({ id: "s", project_id: "p", title: "Active", agent: "test" });
    const first = local.history.pending()[0]!;
    local.history.capture("session", "s", first.revision, historyOwner);
    local.history.ack("session", "s", first.revision, historyOwner);
    expect(
      await service.insertEntryForActive({
        id: "s",
        prompt: "Stale",
        request_kind: "follow_up",
        expectedRun: { status: "cancelled", startedAt: null, endedAt: null },
      }),
    ).toBeNull();
    expect(
      await service.queueExistingWithEntry({
        id: "s",
        prompt: "Stale",
        request_kind: "follow_up",
        expectedRun: { status: "cancelled", startedAt: null, endedAt: null },
      }),
    ).toEqual({ session: null, entry: null });
    await service.importHistorical({ record: local.sessions.get("s")! });
    expect(local.history.pending()).toEqual([]);
    connection.sqlite.exec(
      "CREATE TEMP TRIGGER history_failure BEFORE INSERT ON meta WHEN new.key >= 'history:dirty:' AND new.key < 'history:dirty;' BEGIN SELECT RAISE(ABORT, 'history write interrupted'); END",
    );
    await expect(
      service.insertEntryForActive({ id: "s", prompt: "Must roll back", request_kind: "follow_up" }),
    ).rejects.toThrow("history write interrupted");
    expect(local.queue.listPending("s")).toEqual([]);
    expect(local.history.pending()).toEqual([]);
  } finally {
    connection.close();
  }
});
