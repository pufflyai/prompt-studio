import { strict as assert } from "node:assert";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { runScenario, scenarioById } from "pst-benchmarks/writer";
import { compareRows, createRow, scaleScopePredicate, scaleViewFields } from "storage-scale-fixture";
import { createDb } from "../../db/sqlite/remote";
import { databaseFixtureOwner, prepareDatabaseFixture } from "./database-scale-fixture";
import { createDocumentStorageDBService } from "./document-storage";

// Fixture creation happens in another process. The measured process's first storage read is cold.
const workload = scenarioById("B7");
assert(workload.id === "B7");
const fixture = workload.fixture;
if (process.argv[2] === "--seed") {
  assert(process.argv[3]);
  await prepareDatabaseFixture(
    fixture.kind,
    fixture.records,
    process.argv[3],
    false,
    (event) => console.log(JSON.stringify(event)),
    createDb,
  );
} else
  await runScenario("B7", async (capture) => {
    const root = await mkdtemp(join(tmpdir(), "critical-store-"));
    try {
      const seed = Bun.spawn([process.execPath, "--conditions=source", import.meta.path, "--seed", root], {
        stdout: "inherit",
        stderr: "inherit",
      });
      try {
        assert.equal(await seed.exited, 0, "Fixed record fixture preparation failed");
      } finally {
        seed.kill();
        await seed.exited;
      }
      capture.detail("fixture", {
        ...fixture,
        caveat: "Fresh storage process; fixture writes can remain in the OS file cache",
      });
      const { db, close } = await createDb({ path: join(root, "database") });
      const service = createDocumentStorageDBService(db);
      try {
        const records = service.open({ owner: databaseFixtureOwner }).records;
        const expected = Array.from({ length: fixture.records }, (_, index) =>
          createRow(fixture.kind, 0, index, fixture.historyEdits),
        )
          .sort(compareRows)
          .slice(0, fixture.pageSize)
          .map((row) => row.id);
        const unavailable = "Unavailable on SQLite (PostgreSQL pg_stat counters)";
        let returned = 0,
          transferred = 0;
        const page = async (metric: string) => {
          const started = performance.now();
          const result = await records.query({
            index: "scale-rows",
            where: scaleScopePredicate(),
            fields: scaleViewFields,
            limit: fixture.pageSize,
          });
          const elapsed = performance.now() - started;
          capture.detail(metric, { elapsedMs: elapsed, result });
          capture.record(metric, elapsed);
          assert.deepEqual(
            result.records.map((record) => record.fields.id),
            expected,
          );
          assert.equal(result.records.length, fixture.pageSize);
          returned += result.records.length;
          transferred += Buffer.byteLength(JSON.stringify(result));
        };
        await page("cold-read");
        await page("warm-read");
        const row = createRow(fixture.kind, 0, 0, fixture.historyEdits);
        const changed = { ...row, title: "Critical store edit" };
        const started = performance.now();
        await records.commit({ operationId: "critical-edit", edits: [{ recordId: row.id, replace: changed }] });
        const editedAt = performance.now();
        assert.deepEqual((await records.readMany([row.id]))[0]!.value, changed);
        capture.record("edit", editedAt - started);
        const maintenanceRows = Array.from({ length: fixture.maintenanceRecords }, (_, index) => ({
          ...createRow(fixture.kind, 0, index + 1, fixture.historyEdits),
          title: `Maintenance ${index}`,
        }));
        let maintenanceDone = false;
        const maintenance = (async () => {
          await records.commit({
            operationId: "critical-maintenance",
            edits: maintenanceRows.map((value) => ({ recordId: value.id, replace: value })),
          });
          // SQLite compacts the entire file and refreshes the projection statistics separately.
          await db.execute(sql`VACUUM`);
          await db.execute(sql`ANALYZE records`);
          maintenanceDone = true;
        })();
        void maintenance.catch(() => {});
        assert.equal(maintenanceDone, false);
        try {
          await page("contended-read");
        } finally {
          await maintenance;
        }
        const actual = await records.readMany(maintenanceRows.map((value) => value.id));
        assert.deepEqual(
          actual.map((value) => value.value),
          maintenanceRows,
        );
        await service.flushStatistics();
        capture.detail("maintenance", {
          writes: unavailable,
          submittedRecords: 1 + fixture.maintenanceRecords,
        });
        capture.detail("storage-diagnostics", {
          rowsScanned: unavailable,
          rowsReturned: returned,
          writes: unavailable,
          transferredBytes: transferred,
          rssPeakBytes: process.resourceUsage().maxRSS * 1_024,
          indexedReads: unavailable,
        });
      } finally {
        await close();
      }
    } finally {
      await rm(root, { recursive: true });
    }
  });
