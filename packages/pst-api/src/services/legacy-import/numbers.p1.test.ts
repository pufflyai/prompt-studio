import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { projectCollectionItemId, projectRecordId } from "@pstdio/sdk/data";
import { createDb, createExtensionResourceSequencesDBService, createExtensionStorageDBService } from "pst-db";
import { createSqliteCoreServices, openSqliteDatabase } from "pst-db/sqlite";
import { createSyncSpace } from "pst-sync/encryption";
import { BUCKETS, openStore, Replica } from "pstdio-records";
import { numberId } from "../core-records/resource-numbers/model";
import { numbersFixture } from "../core-records/resource-numbers/numbers.fixture";
import { resourceNumberPolicy } from "../core-records/resource-numbers/ordered-policy";
import { createAppRecordsServices } from "../records/service";
import { prepareSqliteRelayCutover, stageSqliteRecords } from "./preferences";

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
      {
        projectId: "p",
        extensionId: owner.extensionId,
        kinds: { task: { upgrade: { prefix: "ticket:" } }, issue: { upgrade: { prefix: "issue:" } }, placements: {} },
      },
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
      const issue = await old.allocate({ ...owner, kind: "issue", prefix: "I" });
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
      const issueKey = records.id(`issue:${issue.id}`);
      await records.commit({
        operationId: "place",
        edits: [
          { recordId: issueKey, replace: { id: issue.id, title: "Test" } },
          { recordId: projectCollectionItemId("p", "placements", issue.id), replace: { value: { issueId: issue.id } } },
        ],
      });
      await old.flush();
      await storage.flushStatistics();
      const identity = await old.identity({ ...owner, id });
      expect(identity).toEqual({ id, kind: "ticket", shorthand: "N-1", aliases: ["N-11"] });
      return { id, key, identity, retired, issue, issueKey };
    };
    const { id, key, identity, retired, issue, issueKey } = await seed().finally(() => db.close());
    // The collection key alone cannot tell us which item owns the number.
    await expect(
      stageSqliteRecords({
        ...input,
        declarations: [
          { projectId: "p", extensionId: owner.extensionId, kinds: { unrelated: { upgrade: { prefix: "issue:" } } } },
        ],
      }),
    ).rejects.toThrow("Ambiguous legacy resource address");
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
      expect(projectRecordId(owner.projectId, `ticket:${id}`)).toBe(key);
      expect(await api.resourceItem({ ...owner, id })).toEqual({ ownerId: owner.extensionId, kind: "task", id: key });
      expect(await api.identity({ ...owner, id: retired.id })).toBeNull();
      expect(await api.resourceItem({ ...owner, kind: "issue", id: issue.id })).toEqual({
        ownerId: owner.extensionId,
        kind: "issue",
        id: issueKey,
      });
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

test("unpublished allocations retain save boundaries, confirm in order and never skip ahead to the optimistic floor", async () => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-unsent-numbers-"));
  try {
    const owner = { projectId: "p", extensionId: "example.notes", kind: "ticket", prefix: "N" };
    const db = await createDb({ path: join(home, "pstdio.db") });
    const seed = async () => {
      await db.pglite.exec(
        "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Project','P',now(),now())",
      );
      const old = createExtensionResourceSequencesDBService(db.db);
      await old.allocate(owner);
      await db.pglite.exec("UPDATE owners SET joined=true WHERE extension_id='pstdio'");
      const batch = await old.allocateMany({ ...owner, count: 2 });
      const last = await old.allocate(owner);
      await old.flush();
      return [...batch, last];
    };
    const unsent = await seed().finally(() => db.close());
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
      projects: [
        {
          space,
          relayOrigin: "https://relay.example",
          managerOrigin: "https://manager.example",
          accountId: "account",
          workbenchId: "p",
        },
      ],
    };
    expect((await stageSqliteRecords(input)).records.pending).toBe(2);
    expect((await stageSqliteRecords(input)).records.pending).toBe(2);
    const store = openStore({ path: join(home, "upgrade/staged/records/p/project.db"), schema: {} });
    try {
      const replica = new Replica({
        store,
        device: "device",
        schema: store.schema,
        orderedPolicy: resourceNumberPolicy,
      });
      const pending = store.pending().map((entry) => entry.save);
      expect(pending.map((save) => save.id)).toEqual([unsent[0]!.id, unsent[2]!.id]);
      const key = "core:resource-prefix:N";
      expect(store.get(key)).toMatchObject({ canon: { next: 2 }, val: { next: 5 } });
      const addresses = unsent.map((row) => `core:${numberId(owner.extensionId, owner.kind, row.id)}`);
      for (const id of addresses) expect(store.get(id)?.canon).toEqual({});
      replica.applyBatches([{ device: "device", counter: 1, seq: 1, saves: pending }]);
      expect(replica.pendingCount()).toBe(0);
      expect(store.get(key)).toMatchObject({ canon: null, val: { next: 5 } });
      expect(addresses.map((id) => store.get(id)?.val.value)).toEqual([2, 3, 4]);
    } finally {
      store.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);

test("returning with the first unsent allocation joins a matching prefix and renumbers against the founding device", async () => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-first-number-"));
  const peer = await numbersFixture("peer", true);
  try {
    const owner = { projectId: "p", extensionId: "example.tasks", kind: "ticket", prefix: "N" };
    const db = await createDb({ path: join(home, "pstdio.db") });
    const seed = async () => {
      await db.pglite.exec(`INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Project','P',now(),now());
       INSERT INTO owners(project_id,extension_id,joined) VALUES ('p','pstdio',true)`);
      const old = createExtensionResourceSequencesDBService(db.db);
      const item = await old.allocate(owner);
      await old.flush();
      return item;
    };
    const unsent = await seed().finally(() => db.close());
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
      projects: [
        {
          space,
          relayOrigin: "https://relay.example",
          managerOrigin: "https://manager.example",
          accountId: "account",
          workbenchId: "p",
        },
      ],
    };
    expect((await prepareSqliteRelayCutover(input)).records.pending).toBe(1);
    await peer.services.core.resourceNumbers.allocate({
      ...owner,
      operationId: "peer-one",
      record: { kind: "task", value: { title: "Peer" } },
    });
    const batch = await peer.capture();
    const buckets = Array.from({ length: BUCKETS }, (_, i) => i);
    const remote = await peer.withReplica((replica) => {
      replica.applyBatches([{ seq: 1, ...batch }]);
      const meta = replica.meta();
      return {
        records: buckets.flatMap((bucket) => replica.pageRecords(bucket)),
        buckets,
        epoch: 1,
        upToSeq: 1,
        upToPos: meta.appliedPos,
        devices: meta.devices,
        manifest: "peer",
        refound: true,
        pages: {},
      };
    });
    const store = openStore({ path: join(home, "upgrade/staged/records/p/project.db"), schema: {} });
    try {
      const replica = new Replica({
        store,
        device: "device",
        schema: store.schema,
        orderedPolicy: resourceNumberPolicy,
      });
      const prefix = remote.records.find((row) => row.kind === "core/resource-prefix")!;
      expect(
        replica.tryAdoptConvertedPeer({
          ...remote,
          records: [{ ...prefix, val: { ...prefix.val, extensionId: "different.owner" } }],
        }),
      ).toBe(false);
      expect(replica.tryAdoptConvertedPeer(remote)).toBe(true);
      replica.applyBatches([
        { device: "device", counter: 1, seq: 2, saves: store.pending().map((entry) => entry.save) },
      ]);
      expect(replica.pendingCount()).toBe(0);
      expect(store.get("core:resource-prefix:N")?.val.next).toBe(3);
      expect(store.get(`core:${numberId(owner.extensionId, owner.kind, unsent.id)}`)?.val).toMatchObject({
        value: 2,
        aliases: ["N-1"],
      });
    } finally {
      store.close();
    }
  } finally {
    await peer.close();
    await rm(home, { recursive: true, force: true });
  }
}, 60000);
