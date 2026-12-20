import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { projectCollectionItemId } from "@pstdio/sdk/data";
import type { RecordKindDeclarations } from "pst-api-contracts/extension-kernel";
import { createDb, createExtensionStorageDBService } from "pst-db";
import { createSyncSpace } from "pst-sync/encryption";
import { openOrderedText, prepareOrderedOperation, prepareOrderedText } from "pst-sync/records";
import { openStore, Replica } from "pstdio-records";
import * as Y from "yjs";
import { historyOwnerKey } from "../core-records/history/identity";
import { privateFile } from "../records/space-file";
import { createLegacyBridge } from "../relay/legacy-bridge";
import { prepareSqliteRelayCutover, stageSqlitePreferences, stageSqliteRecords } from "./preferences";

const project = {
  relayOrigin: "https://relay.example",
  managerOrigin: "https://manager.example",
  accountId: "account",
  workbenchId: "p",
};
const id = JSON.stringify(["project", "p", "collection", "note", "abc"]);
const owner = "example.notes";
const address = `${owner}:${projectCollectionItemId("p", "note", "abc")}`;
const fixture = async (home: string, joined: boolean, wrongSeed = false) => {
  const db = await createDb({ path: join(home, "pstdio.db") });
  try {
    await db.pglite.exec(`
      INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Project','P',now(),now());
      INSERT INTO extensions(id,install_name,extension_id,display_name,source_kind,source_path,created_at,updated_at)
       VALUES ('ref','notes','example.notes','Notes','local_path','/notes',now(),now());
      INSERT INTO project_extensions(project_id,extension_ref,enabled,created_at,updated_at) VALUES ('p','ref',true,now(),now());
      INSERT INTO preferences(scope,scope_id,extension_id,key,sync,value,project_id,updated_at) VALUES
       ('project','p','example.notes','team','team','true','p',now());
      INSERT INTO owners(project_id,extension_id,joined,"after") VALUES('p','example.notes',${joined},${joined ? 5 : 0});
      INSERT INTO records(owner_id,record_id,deleted,value,record_lifetime,revision,meta)
       SELECT o.id,'["project","p","collection","note","'||n||'"]',n=1,jsonb_build_object('z',n,'a',true),
       'initial','revision','{"order":[[["value"],["z","a"]]],"stamps":[],"body":{"keys":["value"],"extra":{},"nativeLifetimes":{}}}'
       FROM owners o CROSS JOIN generate_series(1,1000) n WHERE o.extension_id='example.notes';
    `);
    const value = { value: { title: "old", body: "shared" } };
    const path = ["value", "body"];
    const { document, seed } = await openOrderedText(id, "initial", path, value);
    const state = Buffer.from(Y.encodeStateAsUpdate(document)).toString("base64");
    document.destroy();
    const saved = { state, seed, pending: [] };
    const base = {
      recordId: id,
      value,
      lifetime: "initial",
      deleted: false,
      stamps: {},
      texts: { "/value/body": saved },
    };
    const edit = await prepareOrderedText({
      recordId: id,
      lifetime: "initial",
      value,
      path,
      saved,
      replace: "shared local",
    });
    if (wrongSeed) edit.seed = "a".repeat(64);
    const operation = await prepareOrderedOperation(
      {
        operationId: "unsent",
        edits: [{ recordId: id, changes: [{ path: ["value", "title"], set: "new" }], texts: [edit] }],
      },
      new Map([[id, base]]),
    );
    await db.pglite.query(
      `INSERT INTO records(owner_id,record_id,deleted,value,record_lifetime,revision,base)
      SELECT id,$1,false,'{"title":"new","body":"shared local"}','initial','revision',$2 FROM owners WHERE extension_id=$3`,
      [id, Buffer.from(JSON.stringify(base)), owner],
    );
    await db.pglite.query(
      `INSERT INTO operations(owner_id,operation_id,fingerprint,envelope)
      SELECT id,'unsent',$1,$2 FROM owners WHERE extension_id=$3`,
      [operation.fingerprint, Buffer.from(JSON.stringify(operation)), owner],
    );
    return state;
  } finally {
    await db.close();
  }
};

for (const joined of [true, false])
  test(`staged records preserve order, tombstones and ${joined ? "unsent" : "locally settled"} text through restart`, async () => {
    const home = await mkdtemp(join(tmpdir(), "upgrade-records-"));
    try {
      const original = await fixture(home, joined);
      const space = await createSyncSpace({
        projectId: "p",
        spaceOwner: null,
        keys: [{ generation: 1, secret: Buffer.alloc(32, 7).toString("base64url") }],
      });
      const documentId = await space.documentId(JSON.stringify([owner, "record-stream-v2"]));
      const input = {
        home,
        startedAt: 129,
        release: "0.53.0",
        deviceId: "device",
        projects: joined ? [{ ...project, space }] : [],
      };
      if (joined) {
        const receipt = createLegacyBridge(project, join(home, "state")).document(null, documentId);
        await receipt.freeze();
        await receipt.complete(5);
      }
      await expect(
        stageSqliteRecords(input, ({ copied }) => {
          if (copied === 1000) throw new Error("interrupted");
        }),
      ).rejects.toThrow("interrupted");
      const pages: number[] = [];
      const result = await stageSqliteRecords(input, ({ copied }) => pages.push(copied));
      expect(pages).toEqual([1001]);
      expect(result.records).toEqual({ live: 1000, tombstones: 1, pending: joined ? 1 : 0 });
      const again = await stageSqliteRecords(input, () => {
        throw new Error("rewritten");
      });
      expect(again.writes).toBe(0);
      const schema = { "example.notes/note": { text: ["/body"] } };
      const store = openStore({ path: join(home, "upgrade/staged/records/p/project.db"), schema });
      try {
        const replica = new Replica({ store, device: "device", schema });
        expect(store.count("core/preference")).toBe(1);
        expect(store.get(address)).toMatchObject({
          kind: "example.notes/note",
          val: { title: "new", body: "shared local" },
          canon: joined ? { title: "old", body: "shared" } : null,
        });
        expect(store.get(address.replace("abc", "1"))).toMatchObject({
          deleted: true,
          stamps: { "#del": [0, "legacy"] },
        });
        expect(Object.keys(store.get(address.replace("abc", "2"))!.val)).toEqual(["z", "a"]);
        expect(replica.pendingCount()).toBe(joined ? 1 : 0);
        if (joined) {
          expect(store.meta().legacy).toMatchObject({ owners: [{ documentId, after: 5, skipped: false, receipt: 5 }] });
          expect(store.get(address)?.texts?.["/body"]).toBe(original);
          expect(store.pending()[0]).toMatchObject({ batch: null, save: { id: "unsent", base: 0, device: "device" } });
        }
        replica.saveValue(address, "example.notes/note", { title: "new", body: "shared local again" });
        expect(store.get(address)?.val.body).toBe("shared local again");
      } finally {
        store.close();
      }
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  }, 60000);

test("the verified cursor cannot advance from a newer bridge receipt or another account", async () => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-cursors-"));
  try {
    await fixture(home, true);
    const space = await createSyncSpace({
      projectId: "p",
      spaceOwner: null,
      keys: [{ generation: 1, secret: Buffer.alloc(32, 7).toString("base64url") }],
    });
    const documentId = await space.documentId(JSON.stringify([owner, "record-stream-v2"]));
    const input = { home, startedAt: 129, release: "0.53.0", deviceId: "device", projects: [{ ...project, space }] };
    const receipt = createLegacyBridge(project, join(home, "state")).document(null, documentId);
    await receipt.freeze();
    await receipt.complete(6);
    await expect(stageSqliteRecords(input)).rejects.toThrow("receipt");
    await expect(stageSqliteRecords({ ...input, projects: [] })).rejects.toThrow("project space");
    const other = { ...input, projects: [{ ...project, space, accountId: "other" }] };
    await stageSqliteRecords(other);
    const store = openStore({ path: join(home, "upgrade/staged/records/p/project.db"), schema: {} });
    try {
      expect(store.meta().legacy?.owners).toEqual([{ documentId, after: 5, skipped: false }]);
      expect(store.meta().legacy?.state).not.toBe("converted");
      store.commit({
        meta: { legacy: { ...store.meta().legacy, owners: [{ documentId, after: 6, skipped: false }] } },
      });
    } finally {
      store.close();
    }
    await expect(stageSqliteRecords(other)).rejects.toThrow("cursor verification");
    const damaged = openStore({ path: join(home, "upgrade/staged/records/p/project.db"), schema: {} });
    try {
      damaged.commit({
        meta: { legacy: { ...damaged.meta().legacy, owners: [{ documentId, after: 5, skipped: false }] } },
      });
      damaged.idx.db.run("UPDATE items SET val='{}' WHERE id=?", [address.replace("abc", "2")]);
    } finally {
      damaged.close();
    }
    await expect(stageSqliteRecords(other)).rejects.toThrow("verification");
    await expect(stageSqlitePreferences(other)).rejects.toThrow("records");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);

test("the staged owner schema uses declared KV and prefix kinds in order, even after an interrupted import", async () => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-kinds-"));
  try {
    await fixture(home, false);
    const db = await createDb({ path: join(home, "pstdio.db") });
    const setting = JSON.stringify(["project", "p", "kv", "key"]);
    const original = projectCollectionItemId("p", "examples:notes", "4");
    try {
      await db.pglite.query(
        `UPDATE records SET record_id=CASE record_id
       WHEN '["project","p","collection","note","2"]' THEN 'ticket:urgent:42'
       WHEN '["project","p","collection","note","3"]' THEN $1
       WHEN '["project","p","collection","note","4"]' THEN $2 ELSE record_id END`,
        [setting, original],
      );
    } finally {
      await db.close();
    }
    const input = { home, startedAt: 129, release: "0.53.0", deviceId: "device", projects: [] };
    const ticket = { upgrade: { prefix: "ticket:" } };
    const urgent = { upgrade: { prefix: "ticket:urgent:" } };
    const config = { upgrade: { kv: true } } as const;
    const run = (kinds: RecordKindDeclarations, stop = false) =>
      stageSqliteRecords(
        {
          ...input,
          declarations: [
            {
              projectId: "p",
              extensionId: owner,
              kinds: { ...kinds, oldNotes: { upgrade: { collection: "examples:notes" } } },
            },
          ],
        },
        ({ copied }) => {
          if (stop && copied === 1001) throw new Error("interrupted");
        },
      );
    await expect(run({ ticket, urgent, config }, true)).rejects.toThrow("interrupted");
    const path = join(home, "upgrade/staged/records/p/project.db");
    const check = (kind: string) => {
      const store = openStore({ path, schema: {} });
      try {
        expect(store.get(`${owner}:ticket:urgent:42`)?.kind).toBe(`${owner}/${kind}`);
        expect(store.schema[`${owner}/${kind}`]).toMatchObject({ indexes: [["id"]] });
      } finally {
        store.close();
      }
    };
    check("ticket");
    await run({ urgent, ticket, config });
    check("urgent");
    const store = openStore({ path, schema: {} });
    try {
      expect(store.get(`${owner}:${setting}`)?.kind).toBe(`${owner}/config`);
      expect(store.get(`${owner}:${original}`)?.kind).toBe(`${owner}/oldNotes`);
      expect(store.get(address)?.kind).toBe(`${owner}/note`);
    } finally {
      store.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);

test("a pending edit cannot silently change text history even if the visible text matches", async () => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-seed-"));
  try {
    await fixture(home, false, true);
    await expect(
      stageSqliteRecords({ home, startedAt: 129, release: "0.53.0", deviceId: "device", projects: [] }),
    ).rejects.toThrow("source identity");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);

test("relay verification never authorizes only the understood part of the clone", async () => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-incomplete-"));
  try {
    await fixture(home, true);
    const space = await createSyncSpace({
      projectId: "p",
      spaceOwner: null,
      keys: [{ generation: 1, secret: Buffer.alloc(32, 7).toString("base64url") }],
    });
    const input = { home, startedAt: 129, release: "0.53.0", deviceId: "device", projects: [{ ...project, space }] };
    const source = await createDb({ path: join(home, "pstdio.db") });
    try {
      await source.pglite.exec(
        "CREATE TABLE future_state (id text PRIMARY KEY); INSERT INTO future_state VALUES ('unknown')",
      );
    } finally {
      await source.close();
    }
    await stageSqliteRecords(input);
    await expect(prepareSqliteRelayCutover(input)).rejects.toThrow("future_state");
    const store = openStore({ path: join(home, "upgrade/staged/records/p/project.db"), schema: {} });
    try {
      expect(store.meta().legacy?.state).toBeUndefined();
      expect(store.pending()).toHaveLength(1);
    } finally {
      store.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);

test("a verified staged project resumes only under the same manager account and is never reset", async () => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-sealed-"));
  try {
    await fixture(home, true);
    const space = await createSyncSpace({
      projectId: "p",
      spaceOwner: null,
      keys: [{ generation: 1, secret: Buffer.alloc(32, 7).toString("base64url") }],
    });
    const input = { home, startedAt: 129, release: "0.53.0", deviceId: "device", projects: [{ ...project, space }] };
    await prepareSqliteRelayCutover(input);
    await expect(stageSqliteRecords(input)).rejects.toThrow("converted space");
    await expect(
      prepareSqliteRelayCutover({ ...input, projects: [{ ...project, space, accountId: "other" }] }),
    ).rejects.toThrow("converted space");
    expect((await prepareSqliteRelayCutover(input)).records.pending).toBe(1);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);

test("only previously joined projects enter cutover when a home also has offline and empty projects", async () => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-mixed-"));
  try {
    await fixture(home, true);
    const db = await createDb({ path: join(home, "pstdio.db") });
    try {
      await db.pglite.exec(`
        INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES
          ('offline','Offline','OFF',now(),now()), ('empty','Empty','E',now(),now());
        INSERT INTO project_extensions(project_id,extension_ref,enabled,created_at,updated_at) VALUES ('offline','ref',true,now(),now());
        INSERT INTO owners(project_id,extension_id,joined,"after") VALUES('offline','example.notes',false,0);
        INSERT INTO records(owner_id,record_id,deleted,value,record_lifetime,revision,meta)
        SELECT o.id,'["project","offline","collection","note","2"]',false,jsonb_build_object('z',2,'a',true),
           'initial','revision','{"order":[[["value"],["z","a"]]],"stamps":[],"body":{"keys":["value"],"extra":{},"nativeLifetimes":{}}}'
        FROM owners o WHERE o.project_id='offline' AND o.extension_id='example.notes';
        INSERT INTO owners(project_id,extension_id,joined,"after") VALUES('offline','pstdio.automations',false,0);
        INSERT INTO records(owner_id,record_id,deleted,value,record_lifetime,revision,meta)
        SELECT o.id,'example.notes.schedule.tick',false,
          '{"scheduleId":"example.notes.schedule.tick","deviceId":"device","enabled":false,"startsAt":"2026-11-01T00:00:00Z"}',
          'initial','revision','{"order":[],"stamps":[],"body":{"keys":["value"],"extra":{},"nativeLifetimes":{}}}'
        FROM owners o WHERE o.project_id='offline' AND o.extension_id='pstdio.automations';
      `);
    } finally {
      await db.close();
    }
    const space = await createSyncSpace({
      projectId: "p",
      spaceOwner: null,
      keys: [{ generation: 1, secret: Buffer.alloc(32, 7).toString("base64url") }],
    });
    const input = { home, startedAt: 129, release: "0.53.0", deviceId: "device", projects: [{ ...project, space }] };
    await prepareSqliteRelayCutover(input);
    expect((await prepareSqliteRelayCutover(input)).records.pending).toBe(1);
    for (const id of ["p", "offline", "empty"]) {
      const path = join(home, "upgrade/staged/records", id, "project.db");
      expect(await Bun.file(path).exists()).toBe(true);
      const store = openStore({ path, schema: {} });
      try {
        expect(store.meta().legacy?.state).toBe(id === "p" ? "converted" : undefined);
        if (id === "p") continue;
        expect(store.meta().legacy?.owners).toBeUndefined();
        expect(store.pending()).toEqual([]);
        if (id === "offline")
          expect(store.get("core:automation:example.notes.schedule.tick")).toMatchObject({
            kind: "core/automation",
            val: { deviceId: "device", enabled: false },
          });
        if (id === "offline")
          expect(store.get('example.notes:["project","offline","collection","note","2"]')?.val).toEqual({
            z: 2,
            a: true,
          });
      } finally {
        store.close();
      }
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);

test("joined personal preferences require the exact account and a verified independent private file", async () => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-personal-"));
  try {
    await fixture(home, true);
    const db = await createDb({ path: join(home, "pstdio.db") });
    try {
      await db.pglite.exec(`INSERT INTO preferences(scope,scope_id,extension_id,key,sync,value,project_id,updated_at)
       VALUES ('project','p','example.notes','private','personal','"mine"','p',now())`);
    } finally {
      await db.close();
    }
    const space = await createSyncSpace({
      projectId: "p",
      spaceOwner: null,
      keys: [{ generation: 1, secret: Buffer.alloc(32, 7).toString("base64url") }],
    });
    const input = {
      home,
      startedAt: 129,
      release: "0.53.0",
      deviceId: "device",
      projects: [{ ...project, space }],
      privateOwner: { managerOrigin: project.managerOrigin, accountId: project.accountId },
    };
    await stageSqliteRecords(input);
    await expect(
      prepareSqliteRelayCutover({
        ...input,
        projects: [{ ...project, space, managerOrigin: `${project.managerOrigin}/other` }],
      }),
    ).rejects.toThrow("private");
    await prepareSqliteRelayCutover(input);
    await prepareSqliteRelayCutover(input);
    const file = privateFile(historyOwnerKey(input.privateOwner));
    const store = openStore({ path: join(home, "upgrade/staged/records/p", file), schema: {} });
    try {
      expect(store.meta().legacy).toMatchObject({
        state: "converted",
        projectId: "p",
        spaceOwner: project.accountId,
        owners: [],
        localOnlyKinds: ["core/preference"],
      });
      expect(store.query({ kind: "core/preference", limit: 2 }).rows.map((row) => row.val.value)).toEqual(["mine"]);
      store.commit({ meta: { legacy: { ...store.meta().legacy, spaceOwner: "other" } } });
    } finally {
      store.close();
    }
    await expect(prepareSqliteRelayCutover(input)).rejects.toThrow("converted space");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);

test("legacy recovery files stay in the rollback copy and require verification before relay cutover", async () => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-recovery-"));
  try {
    await fixture(home, true);
    const space = await createSyncSpace({
      projectId: "p",
      spaceOwner: null,
      keys: [{ generation: 1, secret: Buffer.alloc(32, 7).toString("base64url") }],
    });
    const input = { home, startedAt: 129, release: "0.53.0", deviceId: "device", projects: [{ ...project, space }] };
    const source = await createDb({ path: join(home, "pstdio.db") });
    let reference: string;
    try {
      const svc = createExtensionStorageDBService(source.db);
      await source.pglite.exec("UPDATE owners SET live_count=1000 WHERE extension_id='example.notes'");
      await (await svc.open({ owner: { workbenchId: "p", extensionId: owner } })).setDataVersion("notes", 1);
      await svc.recovery.capture("p", new Date("2026-11-22T10:00:00.000Z"));
      const rows = await source.pglite.query<{ sha256: string }>(
        "SELECT sha256 FROM recovery_point_owners WHERE hours=24",
      );
      expect(rows.rows).toHaveLength(1);
      reference = join("pstdio.db-recovery", "p-70", "24", `${rows.rows[0]!.sha256}.json.gz`);
      await svc.flushStatistics();
    } finally {
      await source.close();
    }
    const original = await readFile(join(home, reference));
    await stageSqliteRecords(input);
    const snapshot = join(home, "backups/sqlite-upgrade-129/work", reference);
    expect(await readFile(snapshot)).toEqual(original);
    await writeFile(snapshot, Buffer.alloc(original.length));
    await expect(prepareSqliteRelayCutover(input)).rejects.toThrow("recovery file is damaged");
    await writeFile(snapshot, original);
    await prepareSqliteRelayCutover(input);
    expect(await readFile(join(home, reference))).toEqual(original);
    const previous = await createDb({ path: join(home, "pstdio.db") });
    try {
      const svc = createExtensionStorageDBService(previous.db);
      const points = await svc.recovery.list("p");
      expect(points.map((point) => point.hours)).toEqual([1, 12, 24]);
      const records = (await svc.open({ owner: { workbenchId: "p", extensionId: owner } })).records;
      const key = projectCollectionItemId("p", "note", "2");
      const before = (await records.read(key)).value;
      expect(before).toEqual({ z: 2, a: true });
      await records.commit({ operationId: "after-staging", edits: [{ recordId: key, replace: { z: 3 } }] });
      expect((await records.read(key)).value).toEqual({ z: 3 });
      await svc.recovery.restore("p", points[2]!);
      expect((await records.read(key)).value).toEqual(before);
      await svc.flushStatistics();
    } finally {
      await previous.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);
