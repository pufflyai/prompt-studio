import { expect, test } from "bun:test";
import { rejects } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { createArtifactFileProjectionsDBService } from "../../services/extension-storage/artifact-file-projections";
import { createDocumentStorageDBService } from "../../services/extension-storage/document-storage";
import { populateExtensionStorageFixture } from "../../services/extension-storage/extension-storage.fixture";
import { createDb, openSqliteWorker } from "./remote";

test("the API event loop runs during SQLite work, savepoints isolate failures and close drains", async () => {
  const root = mkdtempSync(join(tmpdir(), "worker-"));
  const path = join(root, "pstdio.db");
  try {
    const connection = await createDb({ path });
    try {
      await rejects(createDb({ path }), /in use/);
      const { db } = connection;
      await db.execute(sql`CREATE TABLE example (n INTEGER PRIMARY KEY)`);
      await db.transaction(async (tx) => {
        await tx.execute(sql`INSERT INTO example VALUES(1)`);
        await rejects(
          tx.transaction(async (child) => {
            await child.execute(sql`INSERT INTO example VALUES(2)`);
            await child.execute(sql`INSERT INTO example VALUES(1)`);
          }),
        );
      });
      let ticks = 0;
      const timer = setInterval(() => ticks++, 1);
      try {
        const query = db
          .execute(
            sql`WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i+1 FROM n WHERE i<500000) SELECT max(i) AS m FROM n`,
          )
          .execute();
        const closing = connection.close();
        expect((await query).rows).toEqual([{ m: 500000 }]);
        await closing;
        expect(ticks).toBeGreaterThan(0);
      } finally {
        clearInterval(timer);
      }
    } finally {
      await connection.close();
    }
    const retry = await createDb({ path });
    try {
      expect((await retry.db.execute(sql`SELECT n FROM example`)).rows).toEqual([{ n: 1 }]);
    } finally {
      await retry.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 30000);

test("worker death rejects in-flight and future statements and alerts the host once", async () => {
  let thread: Worker | undefined;
  const errors: Error[] = [];
  const { db, close } = await openSqliteWorker({
    path: ":memory:",
    createWorker: (url) => (thread = new Worker(url)),
    onUnexpectedExit: (error) => errors.push(error),
  });
  try {
    const pending = db
      .execute(sql`WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i+1 FROM n WHERE i<10000000) SELECT max(i) FROM n`)
      .execute();
    thread!.terminate();
    await rejects(pending);
    await rejects(db.execute(sql`SELECT 1`).execute());
    expect(errors).toHaveLength(1);
  } finally {
    await close();
  }
}, 30000);

test("failed host publication drains initialization, while interrupted legacy recovery prevents creation", async () => {
  const root = mkdtempSync(join(tmpdir(), "worker-"));
  const path = join(root, "pstdio.db");
  try {
    const options = {
      path,
      onUnexpectedExit: () => {
        throw Error("unexpected exit");
      },
    };
    await rejects(
      openSqliteWorker({
        ...options,
        onLocked() {
          throw Error("publish failed");
        },
      }),
      /publish failed/,
    );
    const connection = await createDb({ path });
    await connection.close();
    const legacy = join(root, "legacy");
    mkdirSync(`${legacy}.before-0.49`);
    await rejects(createDb({ path: legacy }), /recovery files/);
    expect(existsSync(legacy)).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 30000);

test("repeated counts and empty pages reflect edits, other owners and rolled-back reads", async () => {
  const f = await populateExtensionStorageFixture(await createDb({ path: ":memory:" }));
  try {
    const owner = { workbenchId: f.projectAId, extensionId: "example.catalog" };
    const service = createDocumentStorageDBService(f.db);
    const first = service.open({ owner }).records;
    const other = service.open({ owner: { ...owner, workbenchId: f.projectBId } }).records;
    const index = { name: "items", prefix: "item/", fields: { name: { type: "string" as const, path: ["name"] } } };
    await first.defineIndexes([index]);
    await other.defineIndexes([index]);
    const request = { index: "items" };
    for (let i = 0; i < 2; i++) {
      expect((await first.query(request)).records).toHaveLength(0);
      expect((await first.aggregate(request)).count).toBe(0);
    }
    await first.commit({ operationId: "one", edits: [{ recordId: "item/1", replace: { name: "live" } }] });
    expect((await first.query(request)).records).toHaveLength(1);
    expect((await first.aggregate(request)).count).toBe(1);
    expect((await other.aggregate(request)).count).toBe(0);
    await rejects(
      f.db.transaction(async (tx) => {
        await tx.execute(sql`UPDATE records SET deleted=1 WHERE record_id='item/1'`);
        const inside = createDocumentStorageDBService(tx).open({ owner }).records;
        expect((await inside.aggregate(request)).count).toBe(0);
        throw Error("undo temporary deletion");
      }),
      /undo temporary deletion/,
    );
    expect((await first.aggregate(request)).count).toBe(1);
    await service.flushStatistics();
  } finally {
    await f.close();
  }
}, 30000);

test("an unresolved archived mirror stays unavailable after SQLite startup", async () => {
  const root = mkdtempSync(join(tmpdir(), "worker-"));
  const path = join(root, "pstdio.db");
  try {
    const first = await createDb({ path });
    await first.close();
    const archive = `${path}-migration-exports`;
    mkdirSync(archive);
    writeFileSync(join(archive, "artifact_file_projection_roots.jsonl"), '{"projection_key":"unresolved"}\n');
    const second = await createDb({ path });
    try {
      const mirrors = createArtifactFileProjectionsDBService(second.db);
      await rejects(
        async () => mirrors.open("unresolved", { workbenchId: "p", extensionId: "example.catalog" }).read(),
        /owner needs repair/,
      );
    } finally {
      await second.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 30000);

test("the worker keeps numeric locale order across cursor pages without leaking it to default queries", async () => {
  const f = await populateExtensionStorageFixture(await createDb({ path: ":memory:" }));
  try {
    const storage = createDocumentStorageDBService(f.db);
    const records = storage.open({ owner: { workbenchId: f.projectAId, extensionId: "example.catalog" } }).records;
    await records.defineIndexes([
      {
        name: "labels",
        fields: { label: { path: ["label"], type: "string" } },
        orderBy: [{ field: "label", direction: "asc" }],
      },
    ]);
    await records.commit({
      operationId: "seed",
      edits: ["Ticket 10", "Ticket 2"].map((label) => ({ recordId: label, replace: { label } })),
    });
    const base = { index: "labels", fields: ["label"], limit: 1 };
    const query = { ...base, textOrder: { field: "label", locale: "en-US" } };
    const first = await records.query(query);
    expect(first.records[0]!.recordId).toBe("Ticket 2");
    expect((await records.query({ ...query, cursor: first.cursor! })).records[0]!.recordId).toBe("Ticket 10");
    expect((await records.query(base)).records[0]!.recordId).toBe("Ticket 10");
    await storage.flushStatistics();
  } finally {
    await f.close();
  }
}, 30000);

test("automatic rollback fences queued siblings and preserves the original statement error", async () => {
  const conn = await createDb({ path: ":memory:" });
  try {
    await conn.db.execute(sql`CREATE TABLE example (id INTEGER PRIMARY KEY)`);
    await conn.db.execute(sql`INSERT INTO example VALUES (1)`);
    await rejects(
      conn.db.transaction(async (tx) => {
        await Promise.all([
          tx.execute(sql`INSERT OR ROLLBACK INTO example VALUES (1)`),
          tx.execute(sql`INSERT INTO example VALUES (2)`),
        ]);
      }),
      /UNIQUE constraint/,
    );
    expect((await conn.db.execute(sql`SELECT id FROM example`)).rows).toEqual([{ id: 1 }]);
  } finally {
    await conn.close();
  }
});

test("groups equivalent encoded text across PostgreSQL and SQLite JSON key order", async () => {
  const f = await populateExtensionStorageFixture(await createDb({ path: ":memory:" }));
  try {
    const storage = createDocumentStorageDBService(f.db);
    const records = storage.open({ owner: { workbenchId: f.projectAId, extensionId: "example.catalog" } }).records;
    await records.defineIndexes([{ name: "labels", fields: { label: { path: ["label"], type: "string" } } }]);
    await records.commit({
      operationId: "seed",
      edits: ["old", "new"].map((recordId) => ({ recordId, replace: { label: "é" } })),
    });
    const old = JSON.stringify({ label: { "\u0001b": "c3a9", "\u0001f": "c3a9", "\u0001s": "e900" } });
    await f.db.execute(sql`UPDATE records SET value=${old} WHERE record_id='old'`);
    expect((await records.aggregate({ index: "labels", groupBy: "label", groupLimit: 1 })).groups).toEqual([
      { value: "é", count: 2 },
    ]);
    await storage.flushStatistics();
  } finally {
    await f.close();
  }
}, 30000);
