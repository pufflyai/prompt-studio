import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, createExtensionStorageDBService } from "pst-db";
import { compileOrderedGroup } from "pst-sync/records";
import { openStore } from "pstdio-records";
import { stageSqliteRecords } from "./preferences";

test.each([
  false,
  true,
])("the upgrade verifies ordinary values and offline shared map edits across restart (corrupt=%s)", async (corrupt) => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-shared-map-"));
  const owner = { projectId: "p", extensionId: "example.layout" };
  const input = {
    home,
    startedAt: 129,
    release: "0.53.0",
    deviceId: "device",
    projects: [],
    declarations: [{ ...owner, kinds: { layout: { upgrade: { prefix: "layout:" } } } }],
  };
  try {
    const db = await createDb({ path: join(home, "pstdio.db") });
    const seed = async () => {
      await db.pglite.exec(`
      INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Project','P',now(),now());
      INSERT INTO extensions(id,install_name,extension_id,display_name,source_kind,source_path,created_at,updated_at)
       VALUES ('ref','layout','example.layout','Layout','local_path','/layout',now(),now());
      INSERT INTO project_extensions(project_id,extension_ref,enabled,created_at,updated_at) VALUES ('p','ref',true,now(),now());`);
      const storage = createExtensionStorageDBService(db.db);
      const ext = await storage.open({ owner: { workbenchId: "p", extensionId: owner.extensionId } });
      const records = ext.scopedRecords("project", "p");
      const id = records.id("layout:one");
      const other = records.id("layout:two");
      await records.commit({
        operationId: "older",
        edits: [{ recordId: id, replace: { version: 1, positions: { frame: { x: 1, y: 2 } } } }],
      });
      await records.commit({
        operationId: "move",
        edits: [id, other].map((recordId) => ({
          recordId,
          shared: [
            { kind: "map.set" as const, key: "version", value: 1 },
            { kind: "map.set" as const, key: "position:a/b~", value: { x: 20, y: 30 } },
            { kind: "map.set" as const, key: "removed", value: true },
          ],
        })),
      });
      await records.commit({
        operationId: "later",
        edits: [
          {
            recordId: id,
            shared: [
              { kind: "map.delete", key: "removed" },
              { kind: "map.set", key: "position:a/b~", value: { x: 40, y: 30 } },
            ],
          },
        ],
      });
      const pending = records.id("layout:offline");
      const base = {
        recordId: pending,
        lifetime: "initial",
        deleted: false,
        stamps: {},
        value: {
          value: null,
          shared: { kind: "map", value: { version: 1, "position:a/b~": { x: 1, y: 20 }, old: 1 } },
        },
      };
      const operation = await compileOrderedGroup(
        {
          operationId: "unsent",
          edits: [
            {
              recordId: pending,
              shared: [
                { kind: "map.set", key: "position:a/b~", value: { x: 10, y: 20 } },
                { kind: "map.delete", key: "old" },
              ],
            },
          ],
        },
        new Map([[pending, base]]),
      );
      await db.pglite.query(
        `INSERT INTO records(owner_id,record_id,deleted,value,shared,record_lifetime,revision,base)
          SELECT id,$1,false,null,'{"kind":"map","value":{"version":1,"position:a/b~":{"x":10,"y":20}}}','initial','revision',$2 FROM owners WHERE extension_id=$3`,
        [pending, Buffer.from(JSON.stringify(base)), owner.extensionId],
      );
      await db.pglite.query(
        `INSERT INTO operations(owner_id,operation_id,fingerprint,envelope)
         SELECT id,'unsent',$1,$2 FROM owners WHERE extension_id=$3`,
        [operation.fingerprint, Buffer.from(JSON.stringify(operation)), owner.extensionId],
      );
      if (corrupt)
        await db.pglite.query("UPDATE records SET shared=$1::jsonb WHERE record_id=$2", [
          JSON.stringify({ kind: "map", value: { version: 2 } }),
          pending,
        ]);
      await storage.flushStatistics();
      return { id, other, pending };
    };
    const { id, other, pending } = await seed().finally(() => db.close());
    if (corrupt) {
      await expect(stageSqliteRecords(input)).rejects.toThrow("visible record verification failed");
      return;
    }
    await stageSqliteRecords(input);
    await stageSqliteRecords(input);
    const store = openStore({ path: join(home, "upgrade/staged/records/p/project.db"), schema: {} });
    try {
      expect(store.get(`${owner.extensionId}:${pending}`)?.val.$legacyMap).toEqual({
        version: 1,
        "position:a/b~": { x: 10, y: 20 },
      });
      expect(store.get(`${owner.extensionId}:${id}`)?.val).toEqual({
        version: 1,
        positions: { frame: { x: 1, y: 2 } },
        $legacyMap: { version: 1, "position:a/b~": { x: 40, y: 30 } },
      });
      expect(store.get(`${owner.extensionId}:${other}`)?.val.$legacyMap).toEqual({
        version: 1,
        "position:a/b~": { x: 20, y: 30 },
        removed: true,
      });
    } finally {
      store.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
