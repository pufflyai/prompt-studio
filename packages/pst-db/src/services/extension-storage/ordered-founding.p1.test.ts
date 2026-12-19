import { afterEach, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createSyncSpace } from "pstdio-sync/encryption";
import { createRecordStreamSync } from "pstdio-sync/relay";
import type { StateEnvelope } from "pstdio-sync-contracts";
import { createDb } from "../../db/connection.pglite";
import { projects, storage_ordered_operations } from "../../db/schemas.pg";
import { createDocumentStorageDBService } from "./document-storage";
import { createRelay } from "./record-stream-relay.fixture";

const cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const peers = async () => {
  const projectId = crypto.randomUUID();
  const owner = { workbenchId: projectId, extensionId: "example.board" };
  const space = await createSyncSpace({
    projectId,
    spaceOwner: null,
    keys: [{ generation: 1, secret: "A".repeat(43) }],
  });
  const documentId = await space.documentId(JSON.stringify([owner.extensionId, "record-stream"]));
  const wire = createRelay();
  const device = async () => {
    const { db, close } = await createDb({ path: ":memory:" });
    cleanup.push(close);
    const now = new Date().toISOString();
    await db
      .insert(projects)
      .values({ id: projectId, name: "Board", shorthand: "B", created_at: now, updated_at: now });
    const service = createDocumentStorageDBService(db);
    const records = service.open({ owner }).records;
    const store = service.documents.recordStream(owner);
    const failures: unknown[] = [];
    const sync = createRecordStreamSync({
      space,
      documentId,
      relay: wire.relay,
      store,
      quarantine: async (failure) => {
        failures.push(failure);
      },
    });
    const operations = () => db.select().from(storage_ordered_operations);
    const pending = async () => (await operations()).filter((row) => row.envelope && !row.settled_epoch);
    /** Operation ids this device holds, excluding seeds; adoption renames a resubmitted save `first-join:`. */
    const operationIds = async () =>
      (await operations()).map((row) => row.operation_id).filter((id) => !id.startsWith("seed-"));
    return { db, records, store, sync, failures, pending, operationIds };
  };
  return { projectId, wire, first: await device(), second: await device() };
};

const seed = async (records: Awaited<ReturnType<typeof peers>>["first"]["records"], count: number) => {
  for (let offset = 0; offset < count; offset += 500)
    await records.commit({
      operationId: `seed-${offset}`,
      edits: Array.from({ length: Math.min(500, count - offset) }, (_, index) => ({
        recordId: `card-${offset + index}`,
        replace: { title: `Card ${offset + index}` },
      })),
    });
};

/**
 * Runs work while a timer turn followed by an unrelated project read repeats, as an API request would.
 * Each wait covers both the timer turn and the read, so a starved event loop and a held database both count.
 */
const whileReading = async (
  db: Awaited<ReturnType<typeof peers>>["first"]["db"],
  projectId: string,
  work: () => Promise<void>,
) => {
  const waits: number[] = [];
  const listed: boolean[] = [];
  let done = false;
  const reads = (async () => {
    while (!done) {
      const started = performance.now();
      await new Promise((resolve) => setTimeout(resolve, 5));
      listed.push((await db.select().from(projects).where(eq(projects.id, projectId))).length === 1);
      waits.push(performance.now() - started);
    }
  })();
  const started = performance.now();
  try {
    await work();
  } finally {
    done = true;
    await reads;
  }
  return { elapsed: performance.now() - started, longest: Math.max(...waits), listed };
};

test("founding a large owner keeps unrelated project reads answering and the project listed", async () => {
  const { projectId, first, second } = await peers();
  const count = 20_000;
  await seed(first.records, count);
  const join = await whileReading(first.db, projectId, () => first.sync.synchronize());
  // Before bounded founding, one owner transaction rewrote every record and held reads for about 1.9 s.
  expect(join.longest).toBeLessThan(700);
  expect(join.listed.length).toBeGreaterThan(4);
  expect(join.listed.every(Boolean)).toBe(true);
  expect(await first.db.select().from(projects)).toHaveLength(1);
  expect(await first.sync.status()).toMatchObject({ downloaded: true, pending: false, needsAttention: false });
  await second.sync.synchronize();
  expect(await second.records.list()).toHaveLength(count);
  expect((await second.records.read(`card-${count - 1}`)).value).toEqual({ title: `Card ${count - 1}` });
  expect([...first.failures, ...second.failures]).toEqual([]);
}, 60_000);

test("a save made while the founding state uploads follows it as its own pending save", async () => {
  const { wire, first, second } = await peers();
  await seed(first.records, 600);
  const replace = wire.relay.replace;
  wire.relay.replace = async (state: StateEnvelope) => {
    await first.records.commit({
      operationId: "during-upload",
      edits: [{ recordId: "card-1", set: { "/done": true } }],
    });
    return replace(state);
  };
  await first.sync.synchronize();
  expect((await first.records.read("card-1")).value).toEqual({ title: "Card 1", done: true });
  // The founding pass sends the held save after its state, exactly once.
  expect(await first.pending()).toEqual([]);
  expect(wire.updates()).toHaveLength(1);
  // The save keeps its own identity instead of being adopted as a new one.
  expect(await first.operationIds()).toEqual(["during-upload"]);
  await second.sync.synchronize();
  expect((await second.records.read("card-1")).value).toEqual({ title: "Card 1", done: true });
  expect(await second.operationIds()).toEqual(["during-upload"]);
  expect(await second.records.list()).toHaveLength(600);
  expect([...first.failures, ...second.failures]).toEqual([]);
});

test("a founding upload that fails keeps its held save pending and the next pass founds it once", async () => {
  const { wire, first, second } = await peers();
  await seed(first.records, 600);
  const replace = wire.relay.replace;
  wire.relay.replace = async () => {
    await first.records.commit({
      operationId: "during-failed",
      edits: [{ recordId: "card-2", set: { "/done": true } }],
    });
    throw new Error("Network unavailable");
  };
  await expect(first.sync.synchronize()).rejects.toThrow("Network unavailable");
  expect(await first.sync.status()).toMatchObject({ downloaded: false, pending: true });
  expect((await first.records.read("card-2")).value).toEqual({ title: "Card 2", done: true });
  wire.relay.replace = replace;
  await first.sync.synchronize();
  expect(await first.sync.status()).toMatchObject({ downloaded: true, pending: false });
  // The retried founding includes the settled save, so nothing is adopted or resent after it.
  expect(wire.updates()).toHaveLength(0);
  await second.sync.synchronize();
  expect((await second.records.read("card-2")).value).toEqual({ title: "Card 2", done: true });
  expect(await second.records.list()).toHaveLength(600);
  expect([...first.failures, ...second.failures]).toEqual([]);
});

test("a founding interrupted after the relay accepted it adopts its own state without duplicate saves", async () => {
  const { wire, first, second } = await peers();
  await seed(first.records, 600);
  const replace = wire.relay.replace;
  wire.relay.replace = async (state: StateEnvelope) => {
    await first.records.commit({
      operationId: "before-crash",
      edits: [{ recordId: "card-3", set: { "/done": true } }],
    });
    const accepted = await replace(state);
    wire.relay.replace = replace;
    if (accepted) throw new Error("Stopped after the relay accepted the state");
    return accepted;
  };
  await expect(first.sync.synchronize()).rejects.toThrow("Stopped after the relay accepted the state");
  await first.sync.synchronize();
  // Adoption compares every record with the accepted state and resubmits only the save it lacks.
  expect(wire.updates()).toHaveLength(1);
  expect(await first.pending()).toEqual([]);
  await second.sync.synchronize();
  expect((await second.records.read("card-3")).value).toEqual({ title: "Card 3", done: true });
  expect(await second.records.list()).toHaveLength(600);
  expect([...first.failures, ...second.failures]).toEqual([]);
});

test("saves made while a large founding state is staged upload after it under their own identity", async () => {
  const { projectId, first, second } = await peers();
  const count = 20_000;
  await seed(first.records, count);
  const staged: { found: boolean; outbox: number }[] = [];
  const heldAtStaging = new Set<string>();
  const settledAtStaging = new Set<string>();
  const snapshot = first.store.snapshot;
  first.store.snapshot = async (options) => {
    const result = await snapshot(options);
    staged.push({ found: result.found, outbox: result.outbox });
    for (const row of await first.pending()) heldAtStaging.add(row.operation_id);
    for (const id of await first.operationIds()) if (!heldAtStaging.has(id)) settledAtStaging.add(id);
    return result;
  };
  let publishing = 0;
  // An agent keeps saving while the founding state is read in pages and uploaded. It stops once the state is
  // published: a pass keeps sending while saves wait, so a writer outpacing a slow runner would never let it end.
  let writing = true;
  const published = first.store.published;
  first.store.published = async (cursor, outbox) => {
    const started = performance.now();
    try {
      return await published(cursor, outbox);
    } finally {
      publishing = Math.max(publishing, performance.now() - started);
      writing = false;
    }
  };
  let writes = 0;
  const writer = (async () => {
    while (writing) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      await first.records.commit({
        operationId: `agent-${writes}`,
        edits: [{ recordId: `card-${writes}`, set: { "/done": true } }],
      });
      writes++;
    }
  })();
  const join = await whileReading(first.db, projectId, async () => {
    try {
      await first.sync.synchronize();
    } finally {
      writing = false;
      await writer;
    }
  });
  await first.sync.synchronize();
  expect(writes).toBeGreaterThan(5);
  // Before held saves were left out, the founding state carried them and publishing adopted every record.
  expect(staged).toEqual([{ found: true, outbox: 0 }]);
  expect(publishing).toBeLessThan(700);
  expect(join.longest).toBeLessThan(700);
  expect(join.listed.every(Boolean)).toBe(true);
  expect(await first.pending()).toEqual([]);
  const agents = (await first.operationIds()).filter((id) => id.startsWith("agent-")).sort();
  expect((await first.operationIds()).sort()).toEqual(agents);
  await second.sync.synchronize();
  // Saves settled before the founding read travel in its state; the held and later ones arrive as updates.
  const uploaded = new Set(await second.operationIds());
  expect(heldAtStaging.size).toBeGreaterThan(0);
  expect(agents.filter((id) => !settledAtStaging.has(id) && !uploaded.has(id))).toEqual([]);
  expect([...uploaded].filter((id) => settledAtStaging.has(id))).toEqual([]);
  for (let index = 0; index < writes; index++)
    expect((await second.records.read(`card-${index}`)).value).toEqual({ title: `Card ${index}`, done: true });
  expect([...first.failures, ...second.failures]).toEqual([]);
}, 120_000);

test("a failed founding upload releases its hold so later saves settle locally again", async () => {
  const { wire, first } = await peers();
  await seed(first.records, 600);
  const replace = wire.relay.replace;
  wire.relay.replace = async () => {
    throw new Error("Network unavailable");
  };
  await expect(first.sync.synchronize()).rejects.toThrow("Network unavailable");
  wire.relay.replace = replace;
  // A never-joined owner settles a save on commit unless a founding upload still holds settlement.
  await first.records.commit({ operationId: "after-failure", edits: [{ recordId: "card-4", set: { "/done": true } }] });
  expect(await first.pending()).toEqual([]);
});
