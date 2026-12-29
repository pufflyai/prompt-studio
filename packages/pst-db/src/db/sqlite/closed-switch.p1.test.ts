import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { cp, mkdir, mkdtemp, rename, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "../connection.pglite";
import { openPglite } from "../open-pglite";
import { pgliteIdentity } from "../pglite-identity";
import { acquirePgliteLock } from "../pglite-lock";
import { retry, retryLegacy, seed } from "./closed-switch.fixture";
import { sqliteRead } from "./driver";
import { createSqliteDb } from "./open";
import { initialize } from "./schema";
import { copySnapshot } from "./snapshot";

// All paths are private and generated here. No input path, installed home
// or upgrade hook. Changing the application default would bypass this test.
async function generatedSwitch(root: string) {
  const source = join(root, "source");
  const backup = join(root, "backup");
  const restored = join(root, "restored");
  const active = source;
  const dbPath = (dir: string) => join(dir, "pstdio.db");
  await mkdir(source);
  const envelope = await seed(dbPath(source));
  const unlock = acquirePgliteLock(dbPath(source));
  try {
    await cp(source, backup, { recursive: true, filter: (path) => !path.startsWith(`${dbPath(source)}.lock`) });
  } finally {
    unlock();
  }
  await cp(backup, restored, { recursive: true });
  const sourceCopy = await openPglite(dbPath(restored), pgliteIdentity);
  const draft = join(root, "staging");
  try {
    await sourceCopy.waitReady;
    await cp(backup, draft, { recursive: true, filter: (file) => file !== dbPath(backup) });
    const target = new Database(dbPath(draft), { strict: true, create: true, readwrite: true });
    try {
      target.exec("PRAGMA foreign_keys=ON");
      initialize(target);
      const pages = target.query("PRAGMA page_count").values()[0]![0];
      target.exec(`PRAGMA max_page_count=${pages}`);
      await expect(copySnapshot(sourceCopy, target)).rejects.toThrow("full");
      expect(target.query("SELECT count(*) FROM projects").values()).toEqual([[0]]);
      target.exec("PRAGMA max_page_count=100000");
      await copySnapshot(sourceCopy, target);
      await expect(copySnapshot(sourceCopy, target)).rejects.toThrow("empty");
    } finally {
      target.close();
    }
  } finally {
    await sourceCopy.close();
  }
  // An interrupted process has retired the source but has not selected the
  // new directory. No process opens the vacant slot as a fresh application.
  const interrupted = Bun.spawnSync(
    [process.execPath, "--no-env-file", "-e", 'require("node:fs").renameSync("source","retained");process.exit(41)'],
    { cwd: root },
  );
  expect(interrupted.exitCode).toBe(41);
  await expect(stat(active)).rejects.toMatchObject({ code: "ENOENT" });
  expect((await stat(dbPath(join(root, "retained")))).isDirectory()).toBe(true);
  const staged = createSqliteDb({ path: dbPath(draft) });
  try {
    await sqliteRead(staged.db, (db) => {
      expect(db.query("PRAGMA integrity_check").values()).toEqual([["ok"]]);
      expect(db.query("PRAGMA foreign_key_check").values()).toEqual([]);
      expect(db.query("SELECT count(*) FROM operations").values()).toEqual([[1]]);
    });
  } finally {
    await staged.close();
  }
  await rename(draft, active);
  const app = createSqliteDb({ path: dbPath(active) });
  try {
    await retry(app.db);
    await sqliteRead(app.db, (db) => {
      expect(db.query("SELECT name,created_at FROM projects").values()).toEqual([
        ["Before", "2026-01-02T02:04:05.123456Z"],
      ]);
      expect(
        db.query("SELECT count(*) FROM records WHERE json_type(value)='text' AND record_id LIKE 'row-%'").values(),
      ).toEqual([[151]]);
      expect(db.query("SELECT shorthand FROM resource_numbers").values()).toEqual([["P-42"]]);
      expect(db.query("SELECT device_id,json_extract(value,'$.title') FROM history_rows").values()).toEqual([
        ["laptop", "keep"],
      ]);
      expect(db.query("SELECT envelope,touches FROM operations").values()).toEqual([
        [envelope, JSON.stringify(["r", "x\\y"])],
      ]);
      expect(
        db.query("INSERT INTO owners(project_id,extension_id) VALUES('p','example.new') RETURNING id").values(),
      ).toEqual([[501]]);
      db.exec("UPDATE projects SET name='After'");
    });
  } finally {
    await app.close();
  }
  await rename(active, join(root, "post-switch"));
  const rollback = active;
  await cp(backup, rollback, { recursive: true });
  const original = await createDb({ path: dbPath(rollback) });
  try {
    await retryLegacy(original.db);
    expect((await original.pglite.query("SELECT encode(envelope,'hex') AS pending FROM operations")).rows).toEqual([
      { pending: envelope.toString("hex") },
    ]);
    expect((await original.pglite.query("SELECT name FROM projects")).rows).toEqual([{ name: "Before" }]);
    expect((await original.pglite.query("SELECT count(*)::int AS n FROM owners")).rows).toEqual([{ n: 1 }]);
  } finally {
    await original.close();
  }
  const retained = createSqliteDb({ path: dbPath(join(root, "post-switch")) });
  try {
    await sqliteRead(retained.db, (db) => {
      expect(db.query("SELECT name FROM projects").values()).toEqual([["After"]]);
      expect(db.query("SELECT id FROM owners WHERE extension_id='example.new'").values()).toEqual([[501]]);
      expect(db.query("SELECT count(*) FROM operations").values()).toEqual([[1]]);
    });
  } finally {
    await retained.close();
  }
}

test("a full SQLite stage can retry from a closed generated backup and roll back independently", async () => {
  const root = await mkdtemp(join(tmpdir(), "ps-closed-"));
  try {
    await generatedSwitch(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 60000);
