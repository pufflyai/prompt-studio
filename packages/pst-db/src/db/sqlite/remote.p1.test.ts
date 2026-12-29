import { expect, test } from "bun:test";
import { rejects } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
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
