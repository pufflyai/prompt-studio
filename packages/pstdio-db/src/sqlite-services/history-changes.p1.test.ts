import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { openSqliteDatabase } from "../db/connection.sqlite";
import { sessions } from "../db/schemas.sqlite";
import { createSqliteCoreServices } from "./core-services";
import { createSqliteHistoryChangesService, markHistoryChange } from "./history-changes";

test("history resumes the latest committed local state and stale publication cannot erase a later change", () => {
  const home = mkdtempSync(join(tmpdir(), "sqlite-history-changes-"));
  let connection = openSqliteDatabase({ home, experimental: true });
  try {
    const local = createSqliteCoreServices(connection.db);
    local.projects.create({ id: "p", name: "Project" });
    connection.db.transaction((tx) => {
      createSqliteCoreServices(tx).sessions.create({ id: "s", project_id: "p", title: "First" });
      markHistoryChange(tx, "session", "s");
    });
    const changes = createSqliteHistoryChangesService(connection.db);
    const first = changes.pending()[0]!;
    const captured = changes.capture("session", "s", first.revision)!;
    if (captured.kind !== "session") throw new Error("Wrong source kind");
    expect(captured.row?.title).toBe("First");
    connection.db.transaction((tx) => {
      tx.update(sessions).set({ title: "Latest" }).where(eq(sessions.id, "s")).run();
      markHistoryChange(tx, "session", "s");
    });
    expect(changes.capture("session", "s", first.revision)).toBeNull();
    expect(captured.row?.title).toBe("First");
    expect(changes.ack("session", "s", first.revision)).toBe(false);
    expect(changes.pending()).toHaveLength(1);
    connection.close();
    connection = openSqliteDatabase({ home, experimental: true });
    const resumed = createSqliteHistoryChangesService(connection.db);
    expect(createSqliteCoreServices(connection.db).sessions.get("s")?.title).toBe("Latest");
    expect(resumed.pending()[0]!.revision).toBeGreaterThan(first.revision);
    expect(() =>
      connection.db.transaction((tx) => {
        tx.delete(sessions).where(eq(sessions.id, "s")).run();
        markHistoryChange(tx, "session", "s");
        throw new Error("Publication was not admitted");
      }),
    ).toThrow("not admitted");
    expect(resumed.pending()[0]!.deleted).toBe(false);
    connection.db.transaction((tx) => {
      tx.delete(sessions).where(eq(sessions.id, "s")).run();
      markHistoryChange(tx, "session", "s", "p");
    });
    const removed = resumed.pending()[0]!;
    expect(removed.deleted).toBe(true);
    expect(removed.projectId).toBe("p");
    expect(resumed.ack("session", "s", removed.revision)).toBe(true);
    expect(resumed.pending()).toEqual([]);
  } finally {
    connection.close();
    rmSync(home, { recursive: true, force: true });
  }
});
