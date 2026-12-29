import { expect, test } from "bun:test";
import { rejects } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { createDb as openSqliteOnly } from "pst-db";
import { acquireHomeLock } from "pst-db/migration";
import { createDb } from "../../installed.fixture";
import { digest } from "./backup";
import { retry, seed } from "./closed-switch.fixture";

test("the installed worker upgrades once under the home lock and preserves pending edits and later writes", async () => {
  const root = mkdtempSync(join(tmpdir(), "installed-upgrade-"));
  const path = join(root, "pstdio.db");
  try {
    await seed(path);
    // Only the installed worker may upgrade. The SQLite package must leave the source alone.
    await rejects(openSqliteOnly({ path }), /requires a private file/);
    expect(statSync(path).isDirectory()).toBe(true);
    expect(existsSync(path + ".before-sqlite")).toBe(false);
    const release = acquireHomeLock(path);
    try {
      await rejects(createDb({ path }), /in use/);
    } finally {
      release();
    }
    const first = await createDb({ path });
    try {
      expect(statSync(path).isFile()).toBe(true);
      expect(statSync(path + ".before-sqlite").isDirectory()).toBe(true);
      await retry(first.db);
      await first.db.run(sql`UPDATE projects SET name='After' WHERE id='p'`);
    } finally {
      await first.close();
    }
    const second = await createDb({ path });
    try {
      expect(await second.db.all(sql`SELECT name FROM projects`)).toEqual([{ name: "After" }]);
    } finally {
      await second.close();
    }
    renameSync(path, path + ".missing");
    await rejects(createDb({ path }), /recovery|missing/);
    expect(existsSync(path)).toBe(false);
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
}, 60000);

test("an unrelated directory or malformed marker cannot be retired as an old release", async () => {
  const root = mkdtempSync(join(tmpdir(), "invalid-upgrade-"));
  const path = join(root, "pstdio.db");
  try {
    mkdirSync(path);
    writeFileSync(join(path, "important"), "keep");
    await rejects(createDb({ path }));
    writeFileSync(join(path, ".pstdio-engine.json"), "{");
    await rejects(createDb({ path }));
    expect(await Bun.file(join(path, "important")).text()).toBe("keep");
    expect(existsSync(join(root, "backups"))).toBe(false);
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});

test("an interrupted switch verifies the pending file before resuming, never starting empty", async () => {
  const root = mkdtempSync(join(tmpdir(), "resume-upgrade-"));
  const path = join(root, "pstdio.db");
  const staged = join(path + ".before-sqlite", "candidate");
  try {
    await seed(path);
    const { upgradeInstalled } = await import("./installed-upgrade");
    const release = acquireHomeLock(path);
    try {
      await upgradeInstalled(path, {});
      // Reconstruct the durable state between the two renames, before WAL is enabled.
      renameSync(path, staged);
    } finally {
      release();
    }
    const bytes = await Bun.file(staged).bytes();
    writeFileSync(staged, bytes.subarray(0, bytes.length - 1));
    await rejects(createDb({ path }), /Invalid migration recovery/);
    expect(existsSync(path)).toBe(false);
    writeFileSync(staged, bytes);
    const resumed = await createDb({ path });
    try {
      await retry(resumed.db);
      expect(await resumed.db.all(sql`SELECT shorthand FROM resource_numbers WHERE resource_id='r'`)).toEqual([
        { shorthand: "P-42" },
      ]);
    } finally {
      await resumed.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 60000);

test("resume a released reimport between publication renames before converting to SQLite", async () => {
  const root = mkdtempSync(join(tmpdir(), "reimport-upgrade-"));
  const path = join(root, "pstdio.db");
  const { beginBatchHome, batchBackup, batchWork } = await import("../batch-reimport-home");
  try {
    // Only the engine directory moves. Document files stay beside the active path.
    await seed(path);
    const staged = await beginBatchHome(join(realpathSync.native(root), "pstdio.db"));
    rmSync(staged, { recursive: true });
    renameSync(path, staged);
    mkdirSync(batchBackup(path));
    writeFileSync(join(batchWork(path), "ready"), "ready");
    const connection = await createDb({ path });
    try {
      await retry(connection.db);
    } finally {
      await connection.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 60000);

test("migrated Activity indexes cannot run PostgreSQL DDL when an owner is cleared", async () => {
  const root = mkdtempSync(join(tmpdir(), "activity-upgrade-"));
  const path = join(root, "pstdio.db");
  try {
    await seed(path);
    const { createDb: legacy } = await import("../connection.pglite");
    const { resourceActivityOwnerId } = await import("pst-api-contracts");
    const { clearOwnerDocuments } = await import("pst-db/tools");
    const source = await legacy({ path });
    const index = { name: "byScope", fields: { scope: { type: "string", path: ["scope"] } }, equality: ["scope"] };
    try {
      await source.pglite.query("INSERT INTO owners(project_id,extension_id,record_indexes) VALUES('p',$1,$2::jsonb)", [
        resourceActivityOwnerId,
        JSON.stringify({ byScope: { database_name: "storage_query_v3_" + "b".repeat(32), definition: index } }),
      ]);
    } finally {
      await source.close();
    }
    const connection = await createDb({ path });
    try {
      await connection.db.transaction((tx) =>
        clearOwnerDocuments(tx, { workbenchId: "p", extensionId: resourceActivityOwnerId }),
      );
      const catalog = await connection.db.get<{ record_indexes: string }>(
        sql`SELECT record_indexes FROM owners WHERE extension_id=${resourceActivityOwnerId}`,
      );
      expect(JSON.parse(catalog.record_indexes)).toEqual({ byScope: index });
    } finally {
      await connection.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 60000);

test("a missing marker on a current database never starts an empty home", async () => {
  const root = mkdtempSync(join(tmpdir(), "missing-marker-"));
  const path = join(root, "pstdio.db");
  try {
    await seed(path);
    rmSync(join(path, ".pstdio-engine.json"));
    await rejects(createDb({ path }), /unmarked|marker/i);
    expect(statSync(join(path, "PG_VERSION")).isFile()).toBe(true);
    expect(existsSync(path + ".before-sqlite")).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 60000);

test("numbered records stay visible after rollback when identities are added or renumbered on SQLite", async () => {
  const root = mkdtempSync(join(tmpdir(), "rollback-number-"));
  const path = join(root, "pstdio.db");
  const { createDb: legacy } = await import("../connection.pglite");
  const { createDocumentStorageDBService } = await import("pst-db/tools");
  const { restoreLegacy } = await import("./restore-legacy");
  const { Database } = await import("bun:sqlite");
  const { createDocumentStorageDBService: createLegacyStorage } = await import(
    "../../legacy/services/extension-storage/document-storage"
  );
  const open = (svc: ReturnType<typeof createDocumentStorageDBService> | ReturnType<typeof createLegacyStorage>) => {
    const get = (extensionId: string) => svc.open({ owner: { workbenchId: "p", extensionId } }).records;
    const core = get("pstdio"),
      records = get("example.fixture");
    const add = async (id: string, value: number) => {
      await core.commit({
        operationId: "number-" + id,
        edits: [
          {
            recordId: id,
            replace: { id, extensionId: "example.fixture", kind: "thing", prefix: "T", value, aliases: [] },
          },
        ],
      });
      await records.commit({ operationId: "create-" + id, edits: [{ recordId: id, replace: { id } }] });
    };
    const read = async () =>
      (await records.query({ index: "items", limit: 10 })).records.map((r) => r.fields.shorthand).sort();
    return { core, records, add, read };
  };
  try {
    const source = await legacy({ path });
    try {
      await source.pglite.exec(
        "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','example','P',now(),now())",
      );
      const service = createLegacyStorage(source.db);
      const t = open(service);
      await t.records.defineIndexes([
        {
          name: "items",
          fields: {
            id: { type: "string", path: ["id"] },
            shorthand: { type: "string", path: ["shorthand"] },
            aliases: { type: "array", path: ["aliases"] },
          },
          identity: { kind: "thing", idField: "id", shorthandField: "shorthand", aliasesField: "aliases" },
        },
      ]);
      await t.add("a", 1);
      expect(await t.read()).toEqual(["T-1"]);
      await service.flushStatistics();
    } finally {
      await source.close();
    }
    const candidate = await createDb({ path });
    try {
      const t = open(createDocumentStorageDBService(candidate.db));
      await t.add("b", 2);
      await t.core.commit({
        operationId: "renumber",
        edits: [{ recordId: "a", set: { "/value": 3, "/aliases": ["T-1"] } }],
      });
      expect(await t.read()).toEqual(["T-2", "T-3"]);
    } finally {
      await candidate.close();
    }
    const prior = await legacy({ path: join(root, "rollback") });
    const sqlite = new Database(path, { readonly: true });
    try {
      await restoreLegacy(sqlite, prior.pglite);
      const service = createLegacyStorage(prior.db);
      const t = open(service);
      expect(await t.read()).toEqual(["T-2", "T-3"]);
      await service.flushStatistics();
    } finally {
      sqlite.close();
      await prior.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 60000);

test("only catalogued PostgreSQL count caches are disposable during upgrade", async () => {
  const root = mkdtempSync(join(tmpdir(), "count-upgrade-"));
  const path = join(root, "pstdio.db");
  const owner = { workbenchId: "p", extensionId: "example.count" };
  const { createDb: legacy } = await import("../connection.pglite");
  const { installRecordIndex } = await import("../../legacy/services/extension-storage/record-index-lifecycle");
  const { createDocumentStorageDBService } = await import("pst-db/tools");
  try {
    await seed(path);
    const source = await legacy({ path });
    const unknown = "storage_host_v4_" + "b".repeat(32) + "_r";
    try {
      await installRecordIndex(source.db, owner, {
        name: "things",
        fields: { state: { path: ["state"], type: "string" } },
        countBy: ["state"],
      });
      await source.pglite.exec(`CREATE TABLE ${unknown}(address text PRIMARY KEY, rid text, dims jsonb NOT NULL)`);
    } finally {
      await source.close();
    }
    await rejects(createDb({ path }), /Table mismatch/);
    const fixed = await legacy({ path });
    try {
      await fixed.pglite.exec(`DROP TABLE ${unknown}`);
    } finally {
      await fixed.close();
    }
    const connection = await createDb({ path });
    try {
      const records = createDocumentStorageDBService(connection.db).open({ owner }).records;
      await records.commit({ operationId: "one", edits: [{ recordId: "a", replace: { state: "open" } }] });
      expect((await records.aggregate({ index: "things", groupBy: "state" })).count).toBe(1);
    } finally {
      await connection.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 60000);

test("an interrupted 0.45 retirement resumes from its export and verified candidate", async () => {
  const root = mkdtempSync(join(tmpdir(), "retire-restart-"));
  const path = join(root, "pstdio.db");
  const { PGlite } = await import("pglite-previous");
  const { upgradeInstalled } = await import("./installed-upgrade");
  const { readdir, readFile } = await import("node:fs/promises");
  try {
    const old = await PGlite.create(path);
    try {
      await old.exec(`CREATE SCHEMA drizzle;CREATE TABLE drizzle.__drizzle_migrations(hash text,created_at bigint);
    INSERT INTO drizzle.__drizzle_migrations VALUES('b07dd09fd503b153945b8c24fd810df62fc8bbf9438a2c1dfaec9edf728d1582',1772963001191);
    CREATE TABLE projects(id text PRIMARY KEY);INSERT INTO projects VALUES('preserved')`);
    } finally {
      await old.close();
    }
    const release = acquireHomeLock(path);
    try {
      await rejects(
        upgradeInstalled(path, {
          onPhase(phase) {
            if (phase === "database_retired") throw Error("interrupt");
          },
        }),
        /interrupt/,
      );
    } finally {
      release();
    }
    expect(existsSync(path)).toBe(false);
    const resumed = await createDb({ path });
    try {
      expect(await resumed.db.all(sql`SELECT id FROM projects`)).toEqual([]);
    } finally {
      await resumed.close();
    }
    const backups = await readdir(join(root, "backups"));
    expect(backups).toHaveLength(1);
    const backup = join(root, "backups", backups[0]!);
    expect(existsSync(join(backup, "database", "PG_VERSION"))).toBe(true);
    expect(JSON.parse(await readFile(join(backup, "export", "tables", "public.projects.jsonl"), "utf8"))).toEqual({
      id: "preserved",
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 60000);

test("only an interrupted conversion of this clean home can recover an empty PGlite PID file", async () => {
  const root = mkdtempSync(join(tmpdir(), "upgrade-power-loss-"));
  const path = join(root, "pstdio.db");
  try {
    await seed(path);
    const pid = join(path, "postmaster.pid");
    const work = mkdtempSync(path + ".converting-");
    const proof = join(work, "source-control.sha256");
    writeFileSync(pid, "");
    writeFileSync(proof, "0".repeat(64));
    await rejects(createDb({ path }), /postmaster|PGlite/);
    expect(existsSync(pid)).toBe(true);
    writeFileSync(proof, digest(join(path, "global", "pg_control")));
    const release = acquireHomeLock(path);
    try {
      await rejects(createDb({ path }), /in use/);
      expect(existsSync(pid)).toBe(true);
    } finally {
      release();
    }
    const recovered = await createDb({ path });
    try {
      await retry(recovered.db);
      expect(statSync(join(work, "postmaster.pid")).size).toBe(0);
    } finally {
      await recovered.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 60000);
