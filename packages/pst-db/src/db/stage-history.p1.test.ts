import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { cp, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, stageSqliteCore, withSqliteUpgradeClone } from "../index";
import { createSqliteMetaService } from "./../sqlite-services/local-state";
import { deliverUpgradeNotifications } from "./../sqlite-services/upgrade-notifications";
import { openSqliteDatabase } from "./connection.sqlite";

test("the upgrade archives runs and activity, retaining only the latest occurrence per schedule", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-history-"));
  const input = { home, startedAt: 91, release: "0.53.0" };
  const backup = join(home, "backups", "sqlite-upgrade-91");
  const runs = join(backup, "automation-runs.jsonl");
  const events = join(backup, "activity-events.jsonl");
  try {
    const source = await createDb({ path: join(home, "pstdio.db") });
    try {
      await source.pglite.exec(`
 INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','example','PS',now(),now());
 INSERT INTO owners(project_id,extension_id) VALUES ('p','pstdio.automation-runs');
 INSERT INTO automation_runs(id,project_id,principal,command_id,idempotency_key,input_hash,input_json,status,created_at)
  SELECT n::text,'p','test','example.command.run',n::text,'digest','{"exact":9007199254740993}',
    CASE WHEN n=1 THEN 'queued' WHEN n=2 THEN 'running' ELSE 'succeeded' END,now() FROM generate_series(1,33)n;
 UPDATE automation_runs SET input_json = input_json || jsonb_build_object('description',repeat('x',5000)),
  finished_at='2023-01-01' WHERE status='succeeded';
 INSERT INTO activity_events(id,project_id,resource_type,resource_id,event_type,actor_type,source,summary,created_at)
  VALUES ('a','p','session','s','created','user','ui',E'created\\nsecond line',now());
 `);
      for (const [hour, status] of [
        ["14", "failed"],
        ["09", "completed"],
      ]) {
        const scheduledFor = `2026-01-01T${hour}:00:00.000Z`;
        const runId = `run:${JSON.stringify(["p", "timeline", scheduledFor])}`;
        await source.pglite.query(
          "INSERT INTO records(owner_id,record_id,value,deleted,revision) SELECT id,$1,$2::jsonb,false,'1' FROM owners",
          [runId, JSON.stringify({ runId, scheduleId: "visible", deviceId: "d", scheduledFor, status })],
        );
      }
    } finally {
      await source.close();
    }
    await withSqliteUpgradeClone(input, async () => {
      await writeFile(`${runs}.partial`, "incomplete");
    });
    const result = await stageSqliteCore(input);
    expect(result.history).toMatchObject({
      activity: 1,
      runs: 33,
      occurrences: 2,
      cursors: 1,
      interrupted: [{ projectId: "p", count: 2 }],
    });
    const lines = (await readFile(runs, "utf8")).trimEnd().split("\n");
    expect(lines).toHaveLength(35);
    expect(JSON.parse(lines[32]!).input_json.description).toHaveLength(5000);
    expect(lines[0]).toContain("9007199254740993");
    expect(JSON.parse(lines[34]!)).toMatchObject({ projectId: "p", scheduleId: "visible", status: "failed" });
    expect(JSON.parse(await readFile(events, "utf8"))).toMatchObject({ id: "a", summary: "created\nsecond line" });
    if (process.platform !== "win32") expect((await stat(runs)).mode & 0o077).toBe(0);
    const sqlite = new Database(join(home, "upgrade", "staged", "app.db"), { readonly: true });
    expect(sqlite.query("SELECT project_id,schedule_id,occurrence,status FROM schedule_cursors").all()).toEqual([
      { project_id: "p", schedule_id: "timeline", occurrence: "2026-01-01T14:00:00.000Z", status: "failed" },
    ]);
    expect(sqlite.query("SELECT value FROM meta WHERE key='upgrade.interruptedRuns'").get()).toEqual({
      value: JSON.stringify(result.history.interrupted),
    });
    sqlite.close();
    const saved = await stat(runs);
    const again = await stageSqliteCore(input);
    expect(again.history).toEqual(result.history);
    expect(again.writes).toBe(0);
    expect((await stat(runs)).mtimeMs).toBe(saved.mtimeMs);
    await writeFile(events, "{}\n");
    await expect(stageSqliteCore(input)).rejects.toThrow("history verification failed");
    expect(await readFile(events, "utf8")).toBe("{}\n");
    // Delivery belongs to app startup after promotion. Staging never changes the copied inbox.
    const runtime = join(home, "test-runtime");
    await cp(join(home, "upgrade", "staged"), runtime, { recursive: true });
    const staged = openSqliteDatabase({ home: runtime, experimental: true });
    try {
      const inbox = staged.sqlite.query("SELECT project_id,title,body FROM notifications");
      deliverUpgradeNotifications(staged.db);
      expect(inbox.all()).toEqual([]);
      staged.sqlite.run("INSERT INTO meta(key,value) VALUES ('converted','true')");
      expect(createSqliteMetaService(staged.db).get("converted")).toBe(true);
      expect(createSqliteMetaService(staged.db).get("upgrade.interruptedRuns")).toEqual([{ projectId: "p", count: 2 }]);
      staged.sqlite.exec(
        "CREATE TRIGGER interrupt BEFORE INSERT ON notifications BEGIN SELECT RAISE(ABORT,'interrupted'); END",
      );
      expect(() => deliverUpgradeNotifications(staged.db)).toThrow("interrupted");
      staged.sqlite.exec("DROP TRIGGER interrupt");
      deliverUpgradeNotifications(staged.db);
      deliverUpgradeNotifications(staged.db);
      expect(inbox.all()).toEqual([
        {
          project_id: "p",
          title: "2 automation runs did not resume after the upgrade",
          body: expect.stringContaining("idempotency key"),
        },
      ]);
      expect(staged.sqlite.query("SELECT value FROM meta WHERE key='upgrade.interruptedRuns'").get()).toBeNull();
    } finally {
      staged.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 30000);

test("a mismatched schedule claim stops publication instead of assigning the wrong project", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-history-"));
  try {
    const source = await createDb({ path: join(home, "pstdio.db") });
    try {
      await source.pglite.exec(`
      INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','example','PS',now(),now());
      INSERT INTO owners(project_id,extension_id) VALUES ('p','pstdio.automation-runs');
    `);
      const scheduledFor = "2026-01-01T10:00:00.000Z";
      const runId = `run:${JSON.stringify(["another", "timeline", scheduledFor])}`;
      const claim = { runId, scheduleId: "timeline", deviceId: "d", scheduledFor, status: "started" };
      await source.pglite.query(
        "INSERT INTO records(owner_id,record_id,value,deleted,revision) SELECT id,$1,$2::jsonb,false,'1' FROM owners",
        [runId, JSON.stringify(claim)],
      );
    } finally {
      await source.close();
    }
    await expect(stageSqliteCore({ home, startedAt: 91, release: "0.53.0" })).rejects.toThrow(
      "Invalid legacy schedule occurrence",
    );
    const file = join(home, "backups", "sqlite-upgrade-91", "automation-runs.jsonl");
    await expect(stat(file)).rejects.toMatchObject({ code: "ENOENT" });
    await expect(stat(`${file}.partial`)).rejects.toMatchObject({ code: "ENOENT" });
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 30000);
