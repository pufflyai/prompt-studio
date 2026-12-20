import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, createExtensionResourceSequencesDBService, createExtensionStorageDBService } from "pstdio-db";
import { createSqliteCoreServices, openSqliteDatabase } from "pstdio-db/sqlite";
import { createAppRecordsServices } from "../records/service";
import { stageSqliteRecords } from "./preferences";

test("the released allocator, scoped ticket keys, aliases and prefix floor survive import and restart", async () => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-numbers-"));
  const owner = { projectId: "p", extensionId: "example.notes", kind: "ticket" };
  const input = {
    home,
    startedAt: 129,
    release: "0.53.0",
    deviceId: "device",
    projects: [],
    declarations: [
      { projectId: "p", extensionId: owner.extensionId, kinds: { task: { upgrade: { prefix: "ticket:" } } } },
    ],
  };
  try {
    const db = await createDb({ path: join(home, "pstdio.db") });
    const seed = async () => {
      await db.pglite.exec(`
      INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Project','P',now(),now());
      INSERT INTO extensions(id,install_name,extension_id,display_name,source_kind,source_path,created_at,updated_at)
       VALUES ('ref','notes','example.notes','Notes','local_path','/notes',now(),now());
      INSERT INTO project_extensions(project_id,extension_ref,enabled,created_at,updated_at) VALUES ('p','ref',true,now(),now());`);
      const old = createExtensionResourceSequencesDBService(db.db);
      const { id } = await old.allocate({ ...owner, prefix: "N" });
      const retired = await old.allocate({ ...owner, prefix: "N" });
      const storage = createExtensionStorageDBService(db.db);
      const core = await storage.open({ owner: { workbenchId: "p", extensionId: "pstdio" } });
      await core.records.commit({
        operationId: "remember",
        edits: [
          {
            recordId: id,
            replace: { id, extensionId: owner.extensionId, kind: owner.kind, prefix: "N", value: 1, aliases: ["N-11"] },
          },
        ],
      });
      await core.records.commit({ operationId: "delete", edits: [{ recordId: retired.id, deleted: true }] });
      const ext = await storage.open({ owner: { workbenchId: "p", extensionId: owner.extensionId } });
      const records = ext.scopedRecords("project", "p");
      const key = records.id(`ticket:${id}`);
      await records.commit({ operationId: "create", edits: [{ recordId: key, replace: { id, title: "Test" } }] });
      await old.flush();
      await storage.flushStatistics();
      const identity = await old.identity({ ...owner, id });
      expect(identity).toEqual({ id, kind: "ticket", shorthand: "N-1", aliases: ["N-11"] });
      return { id, key, identity, retired };
    };
    const { id, key, identity, retired } = await seed().finally(() => db.close());
    await stageSqliteRecords(input);
    await stageSqliteRecords(input);
    const staged = join(home, "upgrade/staged");
    const connection = openSqliteDatabase({ home: staged, experimental: true });
    const app = createAppRecordsServices({
      home: staged,
      storageRoot: join(staged, "storage"),
      local: createSqliteCoreServices(connection.db),
      deviceId: "device",
    });
    try {
      const api = app.core.resourceNumbers;
      expect(await api.identity({ ...owner, id })).toEqual(identity);
      for (const shorthand of ["N-1", "N-11"])
        expect(await api.findByShorthand({ ...owner, shorthand })).toEqual([identity!]);
      expect(await api.resourceItem({ ...owner, id })).toEqual({ ownerId: owner.extensionId, kind: "task", id: key });
      expect(await api.identity({ ...owner, id: retired.id })).toBeNull();
      await expect(
        api.allocate({
          ...owner,
          id,
          operationId: "duplicate",
          prefix: "N",
          record: { kind: "task", value: { title: "Duplicate" } },
        }),
      ).rejects.toThrow("resource_exists");
      const next = await api.allocate({
        ...owner,
        operationId: "another",
        prefix: "NEW",
        record: { kind: "task", value: { title: "Second" } },
      });
      expect(next.shorthand).toBe("N-12");
    } finally {
      await app.records.close();
      connection.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);

test("the upgrade refuses an index whose owner disagrees with a confirmed claim", async () => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-numbers-stale-"));
  try {
    const db = await createDb({ path: join(home, "pstdio.db") });
    try {
      await db.pglite.exec(
        "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Project','P',now(),now())",
      );
      const old = createExtensionResourceSequencesDBService(db.db);
      await old.allocate({ projectId: "p", extensionId: "example.notes", kind: "ticket", prefix: "N" });
      await old.flush();
      await db.pglite.exec("UPDATE resource_prefixes SET extension_id='different.owner'");
    } finally {
      await db.close();
    }
    await expect(
      stageSqliteRecords({ home, startedAt: 129, release: "0.53.0", deviceId: "device", projects: [] }),
    ).rejects.toThrow("Conflicting legacy number claim");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);
