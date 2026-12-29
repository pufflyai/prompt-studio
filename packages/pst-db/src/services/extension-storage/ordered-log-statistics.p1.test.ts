import type { SQLQueryBindings } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { and, eq, inArray, sql } from "drizzle-orm";
import { sqliteRead } from "../../db/sqlite/driver";
import { createSqliteDb as createDb } from "../../db/sqlite/open";
import { storage_log_entries as entries, projects } from "../../db/sqlite/tables";
import { createDocumentStorageDBService } from "./document-storage";
import { logWhere } from "./ordered-log-sql";

const owner = { workbenchId: "log-statistics", extensionId: "example.logs" };
const address = { owner, name: "runs", scope: "project", stream: "project", writerId: "laptop" };
const row = (number: number) => ({
  id: `entry-${number}`,
  writerId: "laptop",
  createdAt: "2026-11-04T00:00:00.000Z",
  value: { number },
});
const seedProject = async (db: Awaited<ReturnType<typeof createDb>>["db"]) => {
  const now = new Date().toISOString();
  await db
    .insert(projects)
    .values({ id: owner.workbenchId, name: "Statistics", shorthand: "S", created_at: now, updated_at: now });
};
const entryCount = async (db: Awaited<ReturnType<typeof createDb>>["db"]) => {
  const result = await db.all<{ rows: number }>(sql`SELECT count(*) AS rows FROM log_entries`);
  return Number(result[0]!.rows);
};

test("ordinary log receives persist across streams on cold reopen", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "log-statistics-"));
  let connection = createDb({ path: path.join(directory, "db") });
  try {
    await seedProject(connection.db);
    const first = createDocumentStorageDBService(connection.db);
    const second = createDocumentStorageDBService(connection.db);
    for (const [index, service] of [first, second].entries()) {
      const store = await service.logs.stream(owner, {
        name: "runs",
        writer: "device",
        scope: "project",
        stream: `device-${index}`,
      });
      await store.receive(
        [{ sequence: 1, entries: Array.from({ length: 30 }, (_, number) => row(index * 30 + number)) }],
        1,
      );
    }
    expect(await entryCount(connection.db)).toBe(60);
    await connection.close();
    connection = createDb({ path: path.join(directory, "db") });
    expect(await entryCount(connection.db)).toBe(60);
    const reopened = createDocumentStorageDBService(connection.db);
    const store = await reopened.logs.stream(owner, {
      name: "runs",
      writer: "device",
      scope: "project",
      stream: "device-1",
    });
    expect((await store.read({ newest: true, limit: 1 })).entries[0]?.value).toEqual({ number: 59 });
  } finally {
    await connection.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test("maintained full-writer point reads, updates and selected-ID hydration seek the primary index", async () => {
  const connection = createDb({ path: ":memory:" });
  try {
    await seedProject(connection.db);
    const service = createDocumentStorageDBService(connection.db);
    const store = await service.logs.stream(owner, {
      name: "runs",
      writer: "project",
      scope: "project",
      stream: "project",
    });
    for (let batch = 0; batch < 10; batch++)
      await store.receive(
        [{ sequence: batch + 1, entries: Array.from({ length: 100 }, (_, index) => row(batch * 100 + index)) }],
        batch + 1,
      );
    expect(await entryCount(connection.db)).toBeGreaterThan(800);
    const where = and(logWhere(entries, address), eq(entries.entry_id, "entry-999"));
    const selected = [
      "entry-990",
      "entry-991",
      "entry-992",
      "entry-993",
      "entry-994",
      "entry-995",
      "entry-996",
      "entry-997",
      "entry-998",
      "entry-999",
    ];
    const queries = [
      connection.db.select().from(entries).where(where),
      connection.db.update(entries).set({ envelope: null }).where(where),
      connection.db
        .select()
        .from(entries)
        .where(and(logWhere(entries, address), inArray(entries.entry_id, selected))),
    ];
    for (const query of queries) {
      const statement = query.toSQL();
      const plan = await sqliteRead(connection.db, (db) => {
        const check = db.prepare(`EXPLAIN QUERY PLAN ${statement.sql}`);
        try {
          return check.values(...(statement.params as SQLQueryBindings[]));
        } finally {
          check.finalize();
        }
      });
      expect(JSON.stringify(plan)).toContain("SEARCH log_entries");
    }
    expect((await store.lookupMetadata!(selected)).map((entry) => entry.id).sort()).toEqual(selected);
    const other = await service.logs.stream(
      { ...owner, extensionId: "other.logs" },
      { name: "runs", writer: "project", scope: "project", stream: "project" },
    );
    await other.receive([{ sequence: 1, entries: [{ ...row(999), value: "private other owner" }] }], 1);
    expect((await store.read({ newest: true, limit: 1 })).entries[0]?.value).toEqual({ number: 999 });
    expect((await other.read({ newest: true, limit: 1 })).entries[0]?.value).toBe("private other owner");
  } finally {
    await connection.close();
  }
});

test("cached append retries do not insert duplicate rows", async () => {
  const connection = createDb({ path: ":memory:" });
  try {
    await seedProject(connection.db);
    const service = createDocumentStorageDBService(connection.db);
    const store = await service.logs.stream(owner, {
      name: "runs",
      writer: "project",
      scope: "project",
      stream: "project",
    });
    const first = await store.append("first", { id: "first" });
    for (let attempt = 0; attempt < 60; attempt++) expect(await store.append("first", { id: "first" })).toEqual(first);
    expect(await entryCount(connection.db)).toBe(1);
    for (let index = 0; index < 50; index++) await store.append(index, { id: `new-${index}` });
    expect(await entryCount(connection.db)).toBe(51);
  } finally {
    await connection.close();
  }
});
