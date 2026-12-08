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
    const failures: unknown[] = [];
    const sync = createRecordStreamSync({
      space,
      documentId,
      relay: wire.relay,
      store: service.documents.recordStream(owner),
      quarantine: async (failure) => {
        failures.push(failure);
      },
    });
    const pending = async () =>
      (await db.select().from(storage_ordered_operations)).filter((row) => row.envelope && !row.settled_epoch);
    return { db, records, sync, failures, pending };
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
  // Before bounded founding, one owner transaction rewrote every record and held the database for seconds.
  expect(join.longest).toBeLessThan(1_000);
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
  await second.sync.synchronize();
  expect((await second.records.read("card-1")).value).toEqual({ title: "Card 1", done: true });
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
