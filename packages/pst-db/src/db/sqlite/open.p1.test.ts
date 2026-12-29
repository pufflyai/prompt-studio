import { Database } from "bun:sqlite";
import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import { createExtensionCredentialsDBService } from "../../services/extension-connections/credentials";
import { createProjectsDBService } from "../../services/projects/projects";
import { createSessionsDBService } from "../../services/sessions/sessions";
import { retainCurrentStorage } from "../retired-storage-cleanup";
import { sessions } from "../schemas.pg";
import { sqliteRead } from "./driver";
import { createSqliteDb } from "./open";

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const task of cleanup.splice(0).reverse()) await task();
});
function temporaryPath() {
  const root = mkdtempSync(join(tmpdir(), "sqlite-runtime-"));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  return join(root, "pstdio.db");
}
function open(path: string) {
  const service = createSqliteDb({ path });
  cleanup.push(service.close);
  return service;
}

test("file ownership, integrity, maintenance and shutdown belong to the same runtime", async () => {
  const path = temporaryPath();
  const service = open(path);
  const { db } = service;
  expect(() => open(path)).toThrow("in use");
  await sqliteRead(db, (sqlite) => {
    expect(sqlite.query("PRAGMA journal_mode").values()).toEqual([["wal"]]);
    expect(sqlite.query("PRAGMA synchronous").values()).toEqual([[2]]);
    expect(sqlite.query("PRAGMA foreign_keys").values()).toEqual([[1]]);
  });
  await retainCurrentStorage(db, () => false);
  const stop = service.startCleanup(
    () => true,
    (error) => {
      throw error;
    },
  );
  await stop();
  const writing = db.transaction(async (tx) => {
    await Bun.sleep(5);
    await tx.execute(
      sql`INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('1','Demo','D','2026-10-01','2026-10-01')`,
    );
  });
  await Promise.all([writing, service.close(), service.close()]);
  await expect(db.execute(sql`SELECT 1`).execute()).rejects.toThrow("closed");
  expect((await open(path).db.execute(sql`SELECT name FROM projects`)).rows).toEqual([{ name: "Demo" }]);
});

test("refuse existing directories, foreign files, symlinks and unrecognized format versions", () => {
  const path = temporaryPath();
  mkdirSync(path);
  expect(() => open(path)).toThrow("convert a separate, closed backup offline");
  const file = temporaryPath();
  writeFileSync(file, "unrelated");
  expect(() => open(file)).toThrow("Unrecognized");
  const link = temporaryPath();
  symlinkSync(file, `${link}-wal`);
  expect(() => open(link)).toThrow("private");
  const foreign = temporaryPath();
  const sqlite = new Database(foreign, { create: true });
  sqlite.exec("PRAGMA user_version=9");
  sqlite.close();
  expect(() => open(foreign)).toThrow("Unrecognized");
});

test("an incompatible schema is never silently recreated", async () => {
  const path = temporaryPath();
  const service = open(path);
  await service.db.execute(sql`ALTER TABLE projects ADD COLUMN unknown_field TEXT`);
  await service.close();
  expect(() => open(path)).toThrow("Incompatible");
});

test("savepoint failure rolls back only its writes and outsiders wait for commit", async () => {
  const { db } = open(temporaryPath());
  await db.execute(sql`CREATE TABLE events(seq INTEGER)`);
  let late: (() => Promise<unknown>) | undefined;
  const write = db.transaction(async (tx) => {
    late = async () => await tx.execute(sql`INSERT INTO events VALUES(5)`);
    await tx.execute(sql`INSERT INTO events VALUES(1)`);
    await expect(
      tx.transaction(async (child) => {
        await child.execute(sql`INSERT INTO events VALUES(2)`);
        throw Error("cancel");
      }),
    ).rejects.toThrow("cancel");
    await tx.execute(sql`INSERT INTO events VALUES(3)`);
  });
  const read = db.execute(sql`SELECT seq FROM events ORDER BY seq`).execute();
  await write;
  expect((await read).rows).toEqual([{ seq: 1 }, { seq: 3 }]);
  await expect(late!()).rejects.toThrow("closed");
  await expect(
    db.transaction(async (tx) => {
      await tx.execute(sql`DELETE FROM events`);
      throw Error("cancel");
    }),
  ).rejects.toThrow("cancel");
  expect((await db.execute(sql`SELECT count(*) AS n FROM events`)).rows).toEqual([{ n: 2 }]);
});

test("process death releases ownership and only committed WAL entries survive", async () => {
  const path = temporaryPath();
  const source = `
 import {createSqliteDb} from ${JSON.stringify(join(import.meta.dir, "open.ts"))};
 import {sqliteRead} from ${JSON.stringify(join(import.meta.dir, "driver.ts"))};
 const {db}=createSqliteDb({path:${JSON.stringify(path)}});
 await sqliteRead(db,sqlite=>{
  sqlite.exec("CREATE TABLE events(seq INTEGER); INSERT INTO events VALUES(1); BEGIN IMMEDIATE; INSERT INTO events VALUES(2)");
  console.log("uncommitted");
  setInterval(()=>{},1000);
 });
 `;
  const child = Bun.spawn([process.execPath, "--no-env-file", "-e", source], { stdout: "pipe", stderr: "inherit" });
  try {
    const reader = child.stdout.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toContain("uncommitted");
    expect(() => createSqliteDb({ path })).toThrow("in use");
  } finally {
    child.kill("SIGKILL");
    await child.exited;
  }
  // Windows reports no POSIX signal. Verify ownership and recovery on every platform.
  if (process.platform !== "win32") expect(child.signalCode).toBe("SIGKILL");
  const { db } = open(path);
  expect((await db.execute(sql`SELECT seq FROM events`)).rows).toEqual([{ seq: 1 }]);
  expect((await db.execute(sql`PRAGMA integrity_check`)).rows).toEqual([{ integrity_check: "ok" }]);
});

test("a shared sign-in can refresh the same credential", async () => {
  const { db } = open(temporaryPath());
  const service = createExtensionCredentialsDBService(db);
  const key = {
    extensionId: "example.store",
    contributionId: "global:access",
    projectId: null,
    provider: "https://example.test",
    authType: "bearer" as const,
  };
  const original = await service.upsert({ ...key, secretRef: "first" });
  expect(await service.upsert({ ...key, secretRef: "second" })).toMatchObject({
    id: original.id,
    secret_ref: "second",
  });
});

test("session search and cursors preserve non-ASCII text and microsecond ordering across offsets", async () => {
  const { db } = open(temporaryPath());
  const project = await createProjectsDBService(db).create({ name: "project" });
  const service = createSessionsDBService(db);
  const ids = [];
  for (const created_at of [
    "2026-11-22T12:00:00.123+02:00",
    "2026-11-22T10:00:00.123001Z",
    "2026-11-22T09:00:00.000Z",
  ]) {
    const { id } = await service.create({ project_id: project.id, title: "ZÜRICH", agent: "codex" });
    ids.push(id);
    await db.update(sessions).set({ created_at }).where(eq(sessions.id, id));
  }
  expect((await service.query(project.id, {})).rows.map((x) => x.id)).toEqual([ids[1], ids[0], ids[2]]);
  const page = await service.query(project.id, { search: "zürich", limit: 2 });
  expect(page.rows.map((x) => x.id)).toEqual([ids[1], ids[0]]);
  expect((await service.query(project.id, { cursor: page.nextCursor! })).rows.map((x) => x.id)).toEqual([ids[2]]);
});

test("a run start preserves fractional precision and does not skip an equal activity instant", async () => {
  const { db } = open(temporaryPath());
  const project = await createProjectsDBService(db).create({ name: "project" });
  const service = createSessionsDBService(db);
  const previous = "2099-01-01T00:00:00.999123Z";
  const next = "2099-01-01T00:00:01.000123Z";
  for (const id of ["a", "b"]) {
    const row = await service.create({ project_id: project.id, title: id, agent: "codex", status: "completed" });
    await db
      .update(sessions)
      .set({ id, created_at: next, updated_at: next, last_request_started: previous })
      .where(eq(sessions.id, row.id));
  }
  await service.updateStatus("a", "in_progress");
  const query = { orderBy: "lastActivity" as const, limit: 1 };
  const page = await service.query(project.id, query);
  expect(page.rows[0]?.id).toBe("b");
  const last = await service.query(project.id, { ...query, cursor: page.nextCursor! });
  expect(last.rows[0]?.id).toBe("a");
  expect(last.rows[0]?.last_request_started).toBe(next);
});
