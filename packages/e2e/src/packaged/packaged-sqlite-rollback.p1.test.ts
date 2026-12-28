import { Database } from "bun:sqlite";
import { beforeAll, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "pst-db";
import {
  acquirePgliteLock,
  copyClosedHome,
  restoreBackup,
  stagePrivateIndex,
  verifyBackup,
} from "pst-db/test-fixtures";
import { buildBinary } from "./packaged-helpers";
import { runtimeAuthorization, startPackagedServe, stopProcess } from "./packaged-serve-helpers";

beforeAll(() => {
  if (!process.env.E2E_PACKAGED_BINARY_PATH) buildBinary();
}, 180000);

async function openReleasedProject(home: string) {
  const host = await startPackagedServe(home, { PSTDIO_DB_PATH: join(home, "pstdio.db") });
  try {
    const response = await fetch(`${host.baseUrl}/v1/projects/query`, {
      headers: runtimeAuthorization(host.descriptor),
    });
    expect(response.ok).toBe(true);
    expect((await response.json()).items).toContainEqual(
      expect.objectContaining({ id: "upgrade-repro", name: "Upgrade fixture" }),
    );
  } finally {
    await stopProcess(host.child);
  }
}

// Keep the installed app on PGlite. A rejected experiment must leave the entire
// offline release available for another clean startup, including private rows.
test("the compiled host can reopen its original 0.48 home after SQLite refuses unattributed private history", async () => {
  const root = await mkdtemp(join(tmpdir(), "rollback-"));
  try {
    const home = join(root, "legacy");
    await mkdir(home);
    const fixture = join(import.meta.dir, "desktop-upgrade.fixture.ts");
    const seed = Bun.spawn([process.execPath, fixture, "seed", home], { stdout: "ignore", stderr: "inherit" });
    expect(await seed.exited).toBe(0);
    // Finish creating the generated fixture with the current runtime's lease.
    // The copy routine refuses to add a fence to an existing legacy installation.
    acquirePgliteLock(join(home, "pstdio.db"))();
    const backup = join(root, "backup");
    const expected = await copyClosedHome(home, backup);
    const trial = join(root, "test");
    await restoreBackup(backup, trial);
    await openReleasedProject(trial);
    const source = await createDb({ path: join(trial, "pstdio.db") });
    try {
      const db = new Database(join(trial, "stage.sqlite"));
      try {
        await expect(stagePrivateIndex(source.pglite, db)).rejects.toThrow("Uncertain private history owner");
        expect(db.query("SELECT name FROM sqlite_master WHERE type='table'").all()).toEqual([]);
      } finally {
        db.close();
      }
    } finally {
      await source.close();
    }
    expect(await verifyBackup(backup)).toEqual(expected);
    const rollback = join(root, "rollback");
    await restoreBackup(backup, rollback);
    await openReleasedProject(rollback);
    const restored = await createDb({ path: join(rollback, "pstdio.db") });
    try {
      expect((await restored.pglite.query("SELECT count(*)::int AS rows FROM history_rows")).rows).toEqual([
        { rows: 90000 },
      ]);
      const matching = await restored.pglite.query(`SELECT count(DISTINCT n)::int AS rows
        FROM generate_series(1,90000) n
        JOIN history_rows h ON h.record_id='session-'||n
        JOIN owners o ON h.owner_id=o.id
        WHERE o.project_id='upgrade-repro' AND o.extension_id='history'
        AND h.device_id='test-device' AND h.kind='sessions' AND h.value=jsonb_build_object('id',n)
        AND h.seed_id='seed-'||n AND h.pending_id IS NULL`);
      expect(matching.rows).toEqual([{ rows: 90000 }]);
      expect((await restored.pglite.query("SELECT 1 FROM history_sources LIMIT 1")).rows).toEqual([]);
    } finally {
      await restored.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 180000);
