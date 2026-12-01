import { afterEach, expect, test } from "bun:test";
import { eq, getTableColumns } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { extensionTransportName } from "pstdio-api-contracts/extension-host";
import { createSyncSpace } from "pstdio-sync/encryption";
import { createLogStreamSync } from "pstdio-sync/logs";
import { createDocumentSync, createRecordStreamSync } from "pstdio-sync/relay";
import { createDb } from "../../db/connection.pglite";
import * as s from "../../db/schemas.pg";
import { migrateExtensionIdentities } from "../extension-identity-migration";
import { captureDocumentFiles, restoreDocumentBackup } from "./document-history.fixture";
import { createDocumentStorageDBService } from "./document-storage";
import { createRelay } from "./record-stream-relay.fixture";
import { storageOwnerKey } from "./storage-owner-key";

const cleanup: (() => Promise<unknown>)[] = [];
let quarantinedBody: Promise<void> | undefined;
const retainQuarantinedBody = (run: () => Promise<void>) => () => {
  const body = run();
  if (process.env.E2E_TEST_LANE === "quarantine") {
    quarantinedBody = body;
    // afterEach rethrows a late rejection after Bun has reported the case timeout.
    void body.catch(() => {});
  }
  return body;
};
afterEach(
  async () => {
    const body = quarantinedBody;
    quarantinedBody = undefined;
    const started = performance.now();
    try {
      // Timed-out database creation may still register connections for this fixture.
      await body;
    } finally {
      for (const close of cleanup.splice(0).reverse()) await close();
      if (body)
        console.log(JSON.stringify({ phase: "quarantine-fixture-drain", elapsedMs: performance.now() - started }));
    }
  },
  process.env.E2E_TEST_LANE === "quarantine" ? 120_000 : undefined,
);
const current = "pstdio.notes";
const historical = "pstdio.pstdio-notes";
// Capture real authored state before migration, in FK order, rather than fabricating wire envelopes.
const tables: PgTable[] = [
  s.storage_ordered_operations,

  s.records,
];

const phaseLogger = () => {
  const started = performance.now();
  return (name: string) => console.info(`Extension rename sync: ${name} +${Math.round(performance.now() - started)}ms`);
};

test(
  "two upgraded devices, an offline return and a clean join share encrypted streams without rewriting queued history",
  retainQuarantinedBody(assertRenamedDevicesConverge),
);

async function assertRenamedDevicesConverge() {
  const phase = phaseLogger();
  const projectId = crypto.randomUUID();
  const owner = { workbenchId: projectId, extensionId: current };
  const space = await createSyncSpace({
    projectId,
    spaceOwner: null,
    keys: [{ generation: 1, secret: "A".repeat(43) }],
  });
  const relays = new Map<string, ReturnType<typeof createRelay>>();
  const relayFor = (name: string) => {
    const relay = relays.get(name) ?? createRelay();
    relays.set(name, relay);
    return relay.relay;
  };
  // All five real, uncached database startups remain inside this test's unchanged allowance.
  // The clean join stays empty and disconnected until its original join point below.
  const databases = await Promise.all(
    Array.from({ length: 5 }, async () => {
      const connection = await createDb({ path: ":memory:" });
      cleanup.push(connection.close);
      return connection.db;
    }),
  );
  phase("five fresh databases ready");
  const database = async () => {
    const db = databases.shift();
    if (!db) throw new Error("All five device databases have already been allocated");
    const now = new Date().toISOString();
    await db
      .insert(s.projects)
      .values({ id: projectId, name: "Upgrade", shorthand: "U", created_at: now, updated_at: now });
    return db;
  };
  const connect = (db: Awaited<ReturnType<typeof database>>) => {
    const service = createDocumentStorageDBService(db);
    const records = service.open({ owner, textFields: [{ prefix: "note:", fields: ["/body"] }] }).records;
    const failures: unknown[] = [];
    const name = (...parts: string[]) => extensionTransportName(owner.extensionId, ...parts);
    const start = async () => {
      const streamName = name("record-stream-v2");
      const stream = createRecordStreamSync({
        space,
        documentId: await space.documentId(streamName),
        relay: relayFor(streamName),
        store: service.documents.recordStream(owner),
        quarantine: async (error) => {
          failures.push(error);
        },
      });
      const syncDocument = async (id: string) => {
        const transport = name(id === "records" ? "owner" : id);
        await createDocumentSync({
          owner,
          space,
          documentId: await space.documentId(transport),
          relay: relayFor(transport),
          store: service.documents.open(id),
          quarantine: async (error) => {
            failures.push(error);
          },
        }).synchronize();
      };
      await syncDocument("records");
      await stream.synchronize();
      await Promise.all((await service.documents.list(owner)).filter((id) => id !== "records").map(syncDocument));
      await service.logs.publish(owner);
    };
    service.logs.attach(owner, async (entry, store) => {
      const transport = name("append-log-v1", entry.name, entry.scope, entry.stream);
      return createLogStreamSync({
        space,
        documentId: await space.documentId(transport),
        relay: relayFor(transport),
        store,
      });
    });
    return {
      db,
      service,
      records,
      synchronize: start,
      failures,
      text: service.openTextDocument({ owner, fileId: "draft" }),
      native: service.openNativeTextDocument({ owner, fileId: "a".repeat(64) }),
      log: service.logs.open(owner, { name: "history" }, "project"),
    };
  };
  const seed = connect(await database());
  await seed.records.commit({
    operationId: "seed",
    edits: [{ recordId: "note:stable", replace: { body: "Retained", title: "Original" } }],
  });
  await seed.records.bindText({ recordId: "note:stable", field: "/body", documentKey: "a".repeat(64) });
  await seed.text.save("Draft before upgrade");
  await seed.log.append("Original log", { id: "log-stable" });
  await seed.synchronize();
  await seed.records.commit({
    operationId: "offline-save",
    edits: [{ recordId: "note:offline", replace: { title: "Offline" } }],
  });
  const savedFiles = await captureDocumentFiles(seed.db);
  const snapshot = await Promise.all(
    tables.map(async (table) => ({
      table,
      rows: await seed.db
        .select()
        .from(table)
        .where(
          "owner_id" in getTableColumns(table)
            ? eq(getTableColumns(table).owner_id!, storageOwnerKey(owner))
            : eq(getTableColumns(table).extension_id!, current),
        ),
    })),
  );
  const [numericOwner] = await seed.db.select().from(s.owners).where(eq(s.owners.extension_id, current));
  const numericStreams = await seed.db
    .select()
    .from(s.storage_log_streams)
    .where(eq(s.storage_log_streams.owner_id, numericOwner!.id));
  const numericEntries = await seed.db.select().from(s.storage_log_entries);
  phase("authored seed and offline snapshot ready");
  const upgraded = async () => {
    const db = await database();
    // One atomic fixture import avoids a separate durable transaction per copied table.
    await db.transaction(async (tx) => {
      const { id: _ownerId, ...ownerValues } = numericOwner!;
      const [copiedOwner] = await tx
        .insert(s.owners)
        .values({ ...ownerValues, extension_id: historical })
        .returning();
      for (const { id, owner_id: _owner, ...streamValues } of numericStreams) {
        const [copiedStream] = await tx
          .insert(s.storage_log_streams)
          .values({ ...streamValues, owner_id: copiedOwner!.id })
          .returning();
        const rows = numericEntries
          .filter((entry) => entry.stream_id === id)
          .map((entry) => ({ ...entry, stream_id: copiedStream!.id }));
        if (rows.length) await tx.insert(s.storage_log_entries).values(rows);
      }
      for (const { table, rows } of snapshot)
        if (rows.length)
          await tx
            .insert(table)
            .values(
              rows.map((row) =>
                "owner_id" in row ? { ...row, owner_id: copiedOwner!.id } : { ...row, extension_id: historical },
              ),
            );
      await restoreDocumentBackup(
        tx,
        savedFiles.filter((value) => value.row.owner_id === numericOwner!.id),
        new Map([[numericOwner!.id, copiedOwner!.id]]),
      );
    });
    const before = await db.select().from(s.storage_ordered_operations);
    await migrateExtensionIdentities(db);
    const after = await db.select().from(s.storage_ordered_operations);
    expect(after).toEqual(before);
    await migrateExtensionIdentities(db);
    return connect(db);
  };
  const [first, second, returning] = await Promise.all([upgraded(), upgraded(), upgraded()]);
  phase("three copied devices migrated");
  await first.synchronize();
  await second.synchronize();
  await first.records.commit({
    operationId: "after-upgrade",
    edits: [{ recordId: "note:new", replace: { title: "New" } }],
  });
  await first.synchronize();
  await second.synchronize();
  await returning.records.commit({
    operationId: "returning-offline",
    edits: [{ recordId: "note:returning", replace: { title: "Returning" } }],
  });
  await returning.synchronize();
  await first.synchronize();
  await second.synchronize();
  phase("upgraded and returning devices synchronized");
  const joined = connect(await database());
  await joined.synchronize();
  phase("clean join synchronized");
  await Promise.all(
    [first, second, returning, joined].map(async (device) => {
      expect(device.failures).toEqual([]);
      expect((await device.records.read("note:stable")).value).toMatchObject({ title: "Original" });
      expect((await device.records.read("note:offline")).value).toEqual({ title: "Offline" });
      expect((await device.records.read("note:new")).value).toEqual({ title: "New" });
      expect((await device.records.read("note:returning")).value).toEqual({ title: "Returning" });
      expect(await device.native.read()).toBe("Retained");
      expect(await device.text.read()).toBe("Draft before upgrade");
      expect((await device.log.read({ after: 0, limit: 10 })).entries.map((e) => e.id)).toEqual(["log-stable"]);
      expect(
        await device.db
          .select()
          .from(s.documents)
          .where(eq(s.documents.owner_id, storageOwnerKey({ workbenchId: projectId, extensionId: historical }))),
      ).toEqual([]);
    }),
  );
  phase("convergence assertions complete");
  expect([...relays.keys()].every((key) => JSON.parse(key)[0] === historical)).toBe(true);
  expect([...relays.keys()]).toContain(JSON.stringify([historical, "owner"]));
  expect([...relays.keys()]).toContain(JSON.stringify([historical, "record-stream-v2"]));
  expect([...relays.keys()].some((key) => JSON.parse(key)[1] === "append-log-v1")).toBe(true);
}
