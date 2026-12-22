import { expect, test } from "bun:test";
import { mkdtemp, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compactOrderedTombstones } from "../services/extension-storage/compact-tombstones";
import { createDocumentStorageDBService } from "../services/extension-storage/document-storage";
import { withOrderedOwner } from "../services/extension-storage/ordered-journal";
import { saveOrderedMarker } from "../services/extension-storage/ordered-native-metadata";
import { createTextLogOwnerFixture } from "./log-owner-upgrade.fixture";
import { createDb } from "./open-database";
import { withPlannedClone } from "./sqlite-upgrade-plan";
import { legacyRecordSource } from "./sqlite-upgrade-records";

test("the locked clone verifies compacted tombstones in both retained pages and external files", async () => {
  const home = await mkdtemp(join(tmpdir(), "retained-upgrade-"));
  const owner = { workbenchId: "p", extensionId: "example.notes" };
  try {
    const db = await createDb({ path: join(home, "pstdio.db") });
    try {
      await db.pglite.exec(
        "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Private title','PS',now(),now())",
      );
      const store = createDocumentStorageDBService(db.db).open({ owner }).records;
      const edits = ["inline", "external"].map((recordId, i) => ({
        recordId,
        replace: { title: "x".repeat(i ? 12000 : 8) },
      }));
      await store.commit({ operationId: "seed", edits });
      await store.commit({ operationId: "delete", edits: edits.map(({ recordId }) => ({ recordId, deleted: true })) });
      await compactOrderedTombstones(db.db, owner);
      const { rows } = await db.pglite.query("SELECT record_id FROM records WHERE meta->>'retained'='1'");
      expect(rows).toHaveLength(2);
    } finally {
      await db.close();
    }
    const input = { home, startedAt: 129, release: "0.53.0" };
    const read = () =>
      withPlannedClone(input, async ({ inventory }, engine, _backup, files, recovery) =>
        engine.transaction(async (tx) => {
          const source = legacyRecordSource(tx, inventory, files, recovery);
          const saved = [];
          for await (const page of source.pages("p"))
            for (const row of page) saved.push([row.recordId, row.canonical?.deleted]);
          return saved;
        }),
      );
    expect(await read()).toEqual([
      ["external", true],
      ["inline", true],
    ]);
    await withPlannedClone(input, async (_plan, engine) => {
      await engine.exec("UPDATE records SET record_lifetime='changed' WHERE record_id='external'");
    });
    await expect(read()).rejects.toThrow("does not match");
    await withPlannedClone(input, async (_plan, engine) => {
      await engine.exec("DELETE FROM documents WHERE key LIKE '%ordered-retention%'");
    });
    await expect(read()).rejects.toThrow("Missing retained legacy tombstone");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);

test("a failed 0.46 owner blocks SQLite planning on the first attempt and on resume", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-legacy-incomplete-"));
  try {
    const old = await createTextLogOwnerFixture(home, 2);
    try {
      await old.pglite.exec(`
        INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Records','PS',now(),now());
        INSERT INTO storage_documents(workbench_id,extension_id,document_id,state) VALUES ('p','example.notes','records',decode('0000','hex'));
        INSERT INTO storage_record_sync(workbench_id,extension_id,joined) VALUES ('p','example.notes',true);
        INSERT INTO storage_record_outbox(workbench_id,extension_id,frame) VALUES ('p','example.notes',decode('ff','hex'));`);
    } finally {
      await old.close();
    }
    await rename(old.path, join(home, "pstdio.db"));
    const input = { home, startedAt: 78, release: "0.53.0" };
    const run = () => withPlannedClone(input, async () => true);
    for (let i = 0; i < 2; i++) {
      await expect(run()).rejects.toThrow("Incomplete legacy owner");
      expect(await Bun.file(join(home, "upgrade/plan.json")).exists()).toBe(false);
      expect(await Bun.file(join(home, "pstdio.db/global/pg_control")).exists()).toBe(true);
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 30000);

for (const extra of [false, true])
  test(`only the released directory marker can be retired during cutover, extra content=${extra}`, async () => {
    const home = await mkdtemp(join(tmpdir(), "ps-directory-upgrade-"));
    const owner = { workbenchId: "p", extensionId: "example.notes" };
    try {
      const db = await createDb({ path: join(home, "pstdio.db") });
      try {
        await db.pglite.exec(
          "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Records','PS',now(),now())",
        );
        await createDocumentStorageDBService(db.db).documents.list(owner);
        if (extra)
          await withOrderedOwner(db.db, owner, (_journal, tx) =>
            saveOrderedMarker(tx, owner, JSON.stringify(["ordered-directory"]), {
              ready: true,
              unknown: "must survive",
            }),
          );
      } finally {
        await db.close();
      }
      const coverage = withPlannedClone(
        { home, startedAt: 129, release: "0.53.0" },
        async ({ inventory }, engine, _backup, files, recovery) =>
          engine.transaction(async (tx) => legacyRecordSource(tx, inventory, files, recovery).checkRelayCoverage()),
      );
      if (extra) await expect(coverage).rejects.toThrow("Unconverted legacy documents");
      else await expect(coverage).resolves.toBeUndefined();
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  }, 30000);
