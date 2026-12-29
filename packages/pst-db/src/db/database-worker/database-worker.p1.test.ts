import { afterAll, beforeAll, expect, test } from "bun:test";
import { rejects } from "node:assert/strict";
import { sql } from "drizzle-orm";
import { withRuntimeOperationOrigin } from "pst-diagnostics";
import { documentFilesFor, trackDocumentFiles } from "../../services/extension-storage/document-files";
import { createDb, waitForDatabaseWorkersIdle } from "../sqlite/remote";
import { projects } from "../sqlite/tables";

let database: Awaited<ReturnType<typeof createDb>>;

beforeAll(async () => {
  database = await createDb({ path: ":memory:" });
});

afterAll(async () => {
  await database?.close();
});

test("worker client collects unpublished document generations after rollback", async () => {
  const project = "rollback";
  const id = 71;
  await rejects(
    database.db.transaction(async (tx) => {
      trackDocumentFiles(tx, project, id);
      await documentFilesFor(tx).put(project, id, "state", new Uint8Array([9]));
      throw Error("rollback");
    }),
    /rollback/,
  );
  const names = [];
  for await (const name of documentFilesFor(database.db).names(project, id)) names.push(name);
  expect(names).toEqual([]);
});

test("Drizzle round trips project timestamps through the SQLite worker without losing precision", async () => {
  const created = "2026-11-23T10:00:00.123456Z";
  await database.db
    .insert(projects)
    .values({ id: "p-worker", name: "Worker", shorthand: "WRK", created_at: created, updated_at: created });
  expect(await database.db.select({ name: projects.name, created: projects.created_at }).from(projects)).toEqual([
    { name: "Worker", created },
  ]);
});

test.each([
  "statement",
  "transaction",
] as const)("a core read gets a turn during an extension %s burst", async (method) => {
  const { db } = database;
  await db.run(sql`CREATE TEMP TABLE IF NOT EXISTS worker_admission (id INTEGER)`);
  await db.run(sql`DELETE FROM worker_admission`);
  const statement = sql`INSERT INTO worker_admission VALUES (1)`;
  const write = () =>
    method === "statement" ? db.run(statement).execute() : db.transaction(async (tx) => tx.run(statement));

  // Queue both writes and the core read before releasing the active transaction.
  const { burst, read } = await db.transaction(async () => {
    const burst = withRuntimeOperationOrigin({ kind: "command", name: "bulk.save", extensionId: "ext.bulk" }, () =>
      Promise.all([write(), write()]),
    );
    const read = db.get<{ writes: number }>(sql`SELECT count(*) AS writes FROM worker_admission`).execute();
    return { burst, read };
  });

  const [result] = await Promise.all([read, burst]);
  expect(result.writes).toBeLessThan(2);
  expect(await db.all(sql`SELECT count(*) AS writes FROM worker_admission`)).toEqual([{ writes: 2 }]);
});

test("a deferred constraint failure rejects the commit with its SQLite error and rolls back", async () => {
  const { db } = database;
  await db.run(sql`CREATE TABLE worker_parent (id INTEGER PRIMARY KEY)`);
  await db.run(
    sql`CREATE TABLE worker_child (parent INTEGER REFERENCES worker_parent (id) DEFERRABLE INITIALLY DEFERRED)`,
  );
  await rejects(
    db.transaction(async (tx) => {
      await tx.run(sql`INSERT INTO worker_child VALUES (42)`);
      expect(await tx.all(sql`SELECT parent FROM worker_child`)).toEqual([{ parent: 42 }]);
    }),
    { code: "SQLITE_CONSTRAINT_FOREIGNKEY", message: /FOREIGN KEY constraint failed/ },
  );
  expect(await db.all(sql`SELECT parent FROM worker_child`)).toEqual([]);
});

test("an unsupported parameter fails its call and leaves the worker available", async () => {
  const { db } = database;
  await rejects(db.all(sql`SELECT ${{ run: () => 1 }} AS x`).execute(), /Unsupported SQLite parameter/);
  expect(await db.all(sql`SELECT 1 AS x`)).toEqual([{ x: 1 }]);
});

test("closing twice is harmless and a call after close fails instead of hanging", async () => {
  const closing = await createDb({ path: ":memory:" });
  await Promise.all([closing.close(), closing.close()]);
  await rejects(closing.db.all(sql`SELECT 1`).execute(), /closed/);
});

test("a fatal exit can wait for a statement already running in the worker", async () => {
  let finished = false;
  const running = database.db
    .all(sql`WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i+1 FROM n WHERE i<500000) SELECT max(i) FROM n`)
    .execute()
    .then(() => {
      finished = true;
    });
  await waitForDatabaseWorkersIdle(10_000);
  expect(finished).toBe(true);
  await running;
});

test("a fatal exit waits for a database that is still running its startup statements", async () => {
  let opened = false;
  const opening = createDb({ path: ":memory:" }).then((startup) => {
    opened = true;
    return startup;
  });
  await waitForDatabaseWorkersIdle(30_000);
  try {
    expect(opened).toBe(true);
  } finally {
    await (await opening).close();
  }
});
