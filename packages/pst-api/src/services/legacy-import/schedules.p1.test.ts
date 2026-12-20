import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, createExtensionStorageDBService } from "pstdio-db";
import { createSqliteCoreServices, openSqliteDatabase } from "pstdio-db/sqlite";
import { stageSqliteRecords } from "./preferences";

const scheduledFor = "2026-01-01T14:00:00.000Z";
const runId = `run:${JSON.stringify(["p", "timeline", scheduledFor])}`;
const seed = async (home: string, extra?: string) => {
  const db = await createDb({ path: join(home, "pstdio.db") });
  try {
    await db.pglite.exec(`
      INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','example','PS',now(),now());
      INSERT INTO owners(project_id,extension_id) VALUES ('p','pstdio.automation-runs');
   `);
    const storage = await createExtensionStorageDBService(db.db).open({
      owner: { workbenchId: "p", extensionId: "pstdio.automation-runs" },
    });
    await storage.records.commit({
      operationId: "claim",
      edits: [
        {
          recordId: runId,
          replace: { runId, scheduleId: "visible", deviceId: "device", scheduledFor, status: "failed" },
        },
        { recordId: JSON.stringify(["cursor", "timeline"]), replace: "2026-01-01T14:10:00.000Z" },
        ...(extra ? [{ recordId: extra, replace: { private: true } }] : []),
      ],
    });
  } finally {
    await db.close();
  }
};
test("local schedule history stays in the archive and repeated imports cannot reclaim its latest occurrence", async () => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-schedules-"));
  try {
    await seed(home);
    const input = { home, startedAt: 129, release: "0.53.0", deviceId: "device", projects: [] };
    await stageSqliteRecords(input);
    const result = await stageSqliteRecords(input);
    expect(result.records).toEqual({ live: 0, tombstones: 0, pending: 0 });
    expect(result.history).toMatchObject({ occurrences: 1, cursors: 1 });
    expect(
      JSON.parse(await readFile(join(home, "backups/sqlite-upgrade-129/automation-runs.jsonl"), "utf8")),
    ).toMatchObject({ runId });
    const connection = openSqliteDatabase({ home: join(home, "upgrade/staged"), experimental: true });
    try {
      const { schedules } = createSqliteCoreServices(connection.db);
      expect(schedules.get("p", "timeline")).toMatchObject({ occurrence: scheduledFor, status: "failed" });
      expect(schedules.claim({ projectId: "p", scheduleId: "timeline", occurrence: scheduledFor })).toBe(false);
    } finally {
      connection.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);

test("unrecognized schedule data cannot silently bypass conversion", async () => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-schedules-"));
  try {
    await seed(home, "unknown");
    await expect(
      stageSqliteRecords({ home, startedAt: 129, release: "0.53.0", deviceId: "device", projects: [] }),
    ).rejects.toThrow("schedule");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);
