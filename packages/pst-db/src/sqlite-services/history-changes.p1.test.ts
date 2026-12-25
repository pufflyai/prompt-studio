import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { openSqliteDatabase } from "../db/connection.sqlite";
import { sessions } from "../db/schemas.sqlite";
import { createSqliteCoreServices } from "./core-services";
import { createSqliteHistoryChangesService, markHistoryChange } from "./history-changes";

const historyOwner = { managerOrigin: "https://manager.example", accountId: "alice" };

test("history resumes the latest committed local state and stale publication cannot erase a later change", () => {
  const home = mkdtempSync(join(tmpdir(), "sqlite-history-changes-"));
  let connection = openSqliteDatabase({ home, experimental: true });
  try {
    const local = createSqliteCoreServices(connection.db);
    expect(local.history.revision()).toBe(0);
    local.projects.create({ id: "p", name: "Project" });
    connection.db.transaction((tx) => {
      createSqliteCoreServices(tx).sessions.create({ id: "s", project_id: "p", title: "First" });
      markHistoryChange(tx, "session", "s");
    });
    const changes = createSqliteHistoryChangesService(connection.db);
    const first = changes.pending()[0]!;
    expect(changes.revision()).toBe(first.revision);
    const captured = changes.capture("session", "s", first.revision, historyOwner)!;
    if (captured.kind !== "session") throw new Error("Wrong source kind");
    expect(captured.row?.title).toBe("First");
    connection.db.transaction((tx) => {
      tx.update(sessions).set({ title: "Latest" }).where(eq(sessions.id, "s")).run();
      markHistoryChange(tx, "session", "s");
    });
    expect(changes.capture("session", "s", first.revision, historyOwner)).toBeNull();
    expect(captured.row?.title).toBe("First");
    expect(changes.ack("session", "s", first.revision, historyOwner)).toBe(false);
    expect(changes.pending()).toHaveLength(1);
    connection.close();
    connection = openSqliteDatabase({ home, experimental: true });
    const resumed = createSqliteHistoryChangesService(connection.db);
    const beforeRollback = resumed.revision();
    expect(beforeRollback).toBe(resumed.pending()[0]!.revision);
    expect(createSqliteCoreServices(connection.db).sessions.get("s")?.title).toBe("Latest");
    expect(resumed.pending()[0]!.revision).toBeGreaterThan(first.revision);
    expect(() =>
      connection.db.transaction((tx) => {
        tx.delete(sessions).where(eq(sessions.id, "s")).run();
        markHistoryChange(tx, "session", "s");
        throw new Error("Publication was not admitted");
      }),
    ).toThrow("not admitted");
    expect(resumed.revision()).toBe(beforeRollback);
    expect(resumed.pending()[0]!.deleted).toBe(false);
    connection.db.transaction((tx) => {
      tx.delete(sessions).where(eq(sessions.id, "s")).run();
      markHistoryChange(tx, "session", "s", "p");
    });
    const removed = resumed.pending()[0]!;
    expect(removed.deleted).toBe(true);
    expect(removed.projectId).toBe("p");
    expect(resumed.ack("session", "s", removed.revision, historyOwner)).toBe(true);
    expect(resumed.pending()).toEqual([]);
    expect(resumed.revision()).toBe(removed.revision);
  } finally {
    connection.close();
    rmSync(home, { recursive: true, force: true });
  }
});

test("projectless sources have no journal destination and project deletion does not orphan scoped publications", () => {
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  try {
    const local = createSqliteCoreServices(connection.db);
    local.sessions.create({ id: "standalone", title: "Local only" });
    expect(markHistoryChange(connection.db, "session", "standalone")).toBeNull();
    for (const id of ["p", "q"]) {
      local.projects.create({ id, name: id });
      local.sessions.create({ id, project_id: id, title: id });
      markHistoryChange(connection.db, "session", id);
    }
    const first = local.history.pending(1)[0]!;
    expect(local.history.pending(1, first).map(({ id }) => id)).toHaveLength(1);
    local.projects.hardDelete("p");
    expect(local.history.pending().map(({ projectId }) => projectId)).toEqual(["q"]);
  } finally {
    connection.close();
  }
});
