import { afterEach, expect, test } from "bun:test";
import {
  createSyncSpace,
  openState,
  openSummary,
  openUpdate,
  sealState,
  sealUpdate,
  UnreadableSyncData,
} from "pstdio-sync/encryption";
import {
  editResourceDocument,
  prepareOrderedOperation,
  readDocumentRecord,
  recordTextBindingUpdate,
} from "pstdio-sync/records";
import {
  createRecordStreamSync,
  decodeRecordFrame,
  encodeOrderedEntry,
  encodeRecordFrame,
  type RecordStreamStore,
  type SyncFailure,
} from "pstdio-sync/relay";
import type { UpdateEnvelope } from "pstdio-sync-contracts";
import * as Y from "yjs";
import { createDb } from "../../db/connection.pglite";
import { projects, owners as storage_ordered_owners } from "../../db/schemas.pg";
import { dataMigrationContext } from "./data-migration-context";
import { createDocumentStorageDBService } from "./document-storage";
import { createAssets, createRelay } from "./record-stream-relay.fixture";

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
      // A Bun timeout does not stop the body from making further database calls.
      await body;
    } finally {
      for (const close of cleanup.splice(0).reverse()) await close();
      if (body)
        console.log(JSON.stringify({ phase: "quarantine-fixture-drain", elapsedMs: performance.now() - started }));
    }
  },
  process.env.E2E_TEST_LANE === "quarantine" ? 120_000 : undefined,
);

const projectId = crypto.randomUUID();
const owner = { workbenchId: projectId, extensionId: "ext.notes" };
const space = await createSyncSpace({ projectId, spaceOwner: null, keys: [{ generation: 1, secret: "A".repeat(43) }] });
const documentId = await space.documentId(JSON.stringify([owner.extensionId, "record-stream"]));

const device = async (
  relay: ReturnType<typeof createRelay>["relay"],
  limits?: { bytes: number; updates: number },
  wrap: (store: RecordStreamStore) => RecordStreamStore = (store) => store,
) => {
  const { db, close } = await createDb({ path: ":memory:" });
  cleanup.push(close);
  const timestamp = new Date().toISOString();
  await db
    .insert(projects)
    .values({ id: projectId, name: "Notes", shorthand: "N", created_at: timestamp, updated_at: timestamp });
  const service = createDocumentStorageDBService(db);
  const assets = createAssets();
  const failures: unknown[] = [];
  const start = (startLimits = limits, readOnly = false) =>
    createRecordStreamSync({
      canWrite: readOnly ? async () => false : undefined,
      trackReadOnlyChanges: readOnly,
      space,
      documentId,
      relay,
      store: wrap(service.documents.recordStream(owner)),
      assets: assets.store,
      limits: startLimits,
      quarantine: async (failure) => {
        failures.push(failure);
      },
    });
  const records = service.open({ owner, assets: assets.store }).records;
  const value = async (recordId: string) => (await records.read(recordId)).value;
  // `restart` starts a new sync over the same database, as after an app restart or a reconnect.
  return { db, records, service, sync: start(), restart: start, assets, failures, value };
};

test("quiet holders republish a complete state before a reset device downloads a same-through state that omits an accepted save", async () => {
  const fixture = createRelay();
  const first = await device(fixture.relay);
  const second = await device(fixture.relay);
  await first.records.commit({ operationId: "seed", edits: [{ recordId: "note", replace: { title: "Seeded" } }] });
  await first.sync.synchronize();
  await second.sync.synchronize();
  const earlier = fixture.latest()!;
  await first.records.commit({
    operationId: "later",
    edits: [{ recordId: "later", replace: { title: "Retained quiet edit" } }],
  });
  await first.sync.synchronize();
  await second.sync.synchronize();
  expect(await second.value("later")).toEqual({ title: "Retained quiet edit" });

  // The ciphertext authenticates these headers, but the earlier manifest and receipt root omit an
  // accepted save both holders already applied.
  const incomplete = await sealState(space, documentId, {
    baseStateId: fixture.latest()!.stateId,
    through: fixture.updates().at(-1)!.sequence,
    state: await openState(space, documentId, earlier, Buffer.from(earlier.payload, "base64")),
    summary: await openSummary(space, documentId, earlier),
    blobIds: earlier.blobIds,
  });
  expect(await fixture.relay.replace(incomplete)).toBe(true);
  fixture.trim();
  for (const holder of [first, second]) {
    await holder.sync.synchronize();
    expect(await holder.value("later")).toEqual({ title: "Retained quiet edit" });
    expect(holder.failures).toEqual([]);
  }
  expect(fixture.latest()!.stateId).not.toBe(incomplete.stateId);
  const reset = await device(fixture.relay);
  await reset.sync.synchronize();
  expect(await reset.value("later")).toEqual({ title: "Retained quiet edit" });
  expect(await reset.sync.status()).toEqual({ downloaded: true, pending: false, needsAttention: false });

  const before = { ...fixture.requests };
  for (const holder of [first, second, reset]) await holder.sync.synchronize();
  expect(fixture.requests.updates).toBe(before.updates);
  expect(fixture.requests.states).toBe(before.states);
  expect(fixture.requests.blobs).toBe(before.blobs);
});

const replaceWithEarlierManifest = async (fixture: ReturnType<typeof createRelay>, earlier: { stateId: string }) => {
  const state = fixture.latest()!;
  const source = earlier as typeof state;
  const incomplete = await sealState(space, documentId, {
    baseStateId: state.stateId,
    through: fixture.updates().at(-1)!.sequence,
    state: await openState(space, documentId, source, Buffer.from(source.payload, "base64")),
    summary: await openSummary(space, documentId, source),
    blobIds: source.blobIds,
  });
  expect(await fixture.relay.replace(incomplete)).toBe(true);
  fixture.trim();
  return incomplete;
};

test(
  "a device that adopted a state omitting an accepted save loads the complete replacement",
  retainQuarantinedBody(async () => {
    const fixture = createRelay();
    const first = await device(fixture.relay);
    const second = await device(fixture.relay);
    await first.records.commit({ operationId: "seed", edits: [{ recordId: "note", replace: { title: "Seeded" } }] });
    for (const peer of [first, second]) await peer.sync.synchronize();
    const earlier = fixture.latest()!;
    await first.records.commit({
      operationId: "later",
      edits: [{ recordId: "later", replace: { title: "Retained" } }],
    });
    for (const peer of [first, second]) await peer.sync.synchronize();
    await replaceWithEarlierManifest(fixture, earlier);
    // The holders are offline while a reset device joins from the incomplete state.
    const reset = await device(fixture.relay, { bytes: 1_000_000, updates: 0 });
    await reset.sync.synchronize();
    expect((await reset.records.read("later")).exists).toBe(false);
    for (const holder of [first, second]) await holder.sync.synchronize();
    await reset.sync.synchronize();
    expect(await reset.value("later")).toEqual({ title: "Retained" });
    await reset.records.commit({ operationId: "x", edits: [{ recordId: "x", replace: 1 }] });
    await reset.sync.synchronize();
    const late = await device(fixture.relay);
    await late.sync.synchronize();
    expect(await late.value("later")).toEqual({ title: "Retained" });
    expect(await late.value("x")).toBe(1);
  }),
);

test("a device behind the relay keeps an accepted save that a replacing state omits", async () => {
  const fixture = createRelay();
  const first = await device(fixture.relay);
  const second = await device(fixture.relay);
  await first.records.commit({ operationId: "seed", edits: [{ recordId: "note", replace: { title: "Seeded" } }] });
  for (const peer of [first, second]) await peer.sync.synchronize();
  const earlier = fixture.latest()!;
  await first.records.commit({ operationId: "later", edits: [{ recordId: "later", replace: { title: "Retained" } }] });
  for (const peer of [first, second]) await peer.sync.synchronize();
  // The second device is offline while the first saves again and the relay replaces its updates.
  await first.records.commit({ operationId: "more", edits: [{ recordId: "more", replace: 1 }] });
  await first.sync.synchronize();
  await replaceWithEarlierManifest(fixture, earlier);
  await second.sync.synchronize();
  expect(await second.value("later")).toEqual({ title: "Retained" });
  await first.sync.synchronize();
  await second.sync.synchronize();
  for (const peer of [first, second]) {
    expect(await peer.value("later")).toEqual({ title: "Retained" });
    expect(await peer.value("more")).toBe(1);
  }
  const late = await device(fixture.relay);
  await late.sync.synchronize();
  expect(await late.value("later")).toEqual({ title: "Retained" });
  expect(await late.value("more")).toBe(1);
});

test("an ordered client retains local work and the encrypted legacy frame when its older format cannot be adopted", async () => {
  const { relay } = createRelay();
  const initial = await editResourceDocument(
    [],
    { recordId: "ticket", replace: { content: "Saved remotely before binding" } },
    true,
  );
  const bytes = Y.mergeUpdates([
    initial.checkpoint!,
    recordTextBindingUpdate("ticket", "a".repeat(64), {
      field: "/content",
      original: "Saved remotely before binding",
      lifetime: initial.record.recordLifetime!,
    }),
  ]);
  await relay.update(
    await sealUpdate(
      space,
      documentId,
      encodeRecordFrame({ records: [{ recordId: "ticket", bytes }], assets: [] }),
      [],
    ),
  );
  const second = await device(relay);
  const stream = second.service.documents.recordStream(owner);
  await stream.open();
  await second.records.commit({
    operationId: "second",
    edits: [{ recordId: "ticket", replace: { content: "Saved locally before binding" } }],
  });
  await second.sync.synchronize();
  expect(await second.value("ticket")).toEqual({ content: "Saved locally before binding" });
  expect(await stream.pending()).toBe(true);
  expect(await stream.open()).toMatchObject({ joined: false, after: 0 });
  expect(await second.sync.status()).toMatchObject({ pending: true, needsAttention: true });
  const failure = second.failures[0] as SyncFailure;
  expect(JSON.stringify(failure)).not.toContain("Saved remotely before binding");
  const frame = decodeRecordFrame(await openUpdate(space, documentId, failure.envelope as UpdateEnvelope));
  const document = new Y.Doc();
  for (const record of frame.records) if (record.recordId === "ticket") Y.applyUpdate(document, record.bytes);
  expect((await readDocumentRecord(document, "ticket")).value).toEqual({ content: "Saved remotely before binding" });
  document.destroy();
});

test("a joined device cannot advance its CAS base to an opposite-format compaction it need not load", async () => {
  const remote = createRelay();
  const first = await device(remote.relay);
  await first.records.commit({ operationId: "seed", edits: [{ recordId: "note", replace: "Saved" }] });
  await first.sync.synchronize();
  const stream = first.service.documents.recordStream(owner);
  const before = await stream.open();
  const foreign = await sealState(space, documentId, {
    baseStateId: before.stateId,
    through: before.after,
    state: new TextEncoder().encode(JSON.stringify({ version: 1, chunks: [] })),
    summary: new TextEncoder().encode(JSON.stringify({ records: 0, bytes: 0 })),
    blobIds: [],
  });
  expect(await remote.relay.replace(foreign)).toBe(true);
  await expect(first.sync.synchronize()).rejects.toBeInstanceOf(UnreadableSyncData);
  expect(await stream.open()).toEqual(before);
  expect(remote.latest()?.stateId).toBe(foreign.stateId);
  expect(first.failures).toMatchObject([{ kind: "state", id: foreign.stateId }]);
  expect(await first.sync.status()).toMatchObject({ needsAttention: true });
});

test("records saved offline on two devices reach both, and a multi-record save arrives whole", async () => {
  const { relay, updates } = createRelay();
  const first = await device(relay);
  const second = await device(relay);
  await first.records.commit({ operationId: "seed", edits: [{ recordId: "note", replace: { title: "Draft" } }] });
  await first.sync.synchronize();
  await second.sync.synchronize();
  expect(await second.value("note")).toEqual({ title: "Draft" });

  await first.records.commit({
    operationId: "pair",
    edits: [
      { recordId: "ticket", replace: { title: "Ticket" } },
      { recordId: "link", replace: { from: "ticket" } },
    ],
  });
  await second.records.commit({
    operationId: "edit",
    edits: [{ recordId: "note", replace: { title: "Draft", body: "B" } }],
  });
  const before = updates().length;
  await first.sync.synchronize();
  // The two-record save is one relay update.
  expect(updates().length).toBe(before + 1);
  await second.sync.synchronize();
  await first.sync.synchronize();
  for (const peer of [first, second]) {
    expect(await peer.value("ticket")).toEqual({ title: "Ticket" });
    expect(await peer.value("link")).toEqual({ from: "ticket" });
    expect(await peer.value("note")).toEqual({ title: "Draft", body: "B" });
    expect(await peer.sync.status()).toEqual({ downloaded: true, pending: false, needsAttention: false });
  }
});

test("a device that saved the same records on its own adopts the first device's records and keeps its later edits", async () => {
  const { relay } = createRelay();
  const first = await device(relay);
  const second = await device(relay);
  // Both devices moved the same record into its own document separately, so the histories differ.
  for (const peer of [first, second])
    await peer.records.commit({ operationId: "upgrade", edits: [{ recordId: "note", replace: "line 1\nline 2" }] });
  await second.records.commit({
    operationId: "later",
    edits: [{ recordId: "note", replace: "line 1\nline 2\nline 3" }],
  });
  await second.records.commit({ operationId: "own", edits: [{ recordId: "mine", replace: "only on the second" }] });
  await first.records.commit({ operationId: "gone", edits: [{ recordId: "old", replace: 1 }] });
  await first.records.commit({ operationId: "delete", edits: [{ recordId: "old", deleted: true }] });

  await first.sync.synchronize();
  await second.sync.synchronize();
  await first.sync.synchronize();
  for (const peer of [first, second]) {
    expect(await peer.value("note")).toBe("line 1\nline 2\nline 3");
    expect(await peer.value("mine")).toBe("only on the second");
    expect((await peer.records.read("old")).deleted).toBe(true);
  }
});

test("two devices that run the same data migration offline end with the same records and text", async () => {
  const { relay } = createRelay();
  const first = await device(relay);
  const second = await device(relay);
  await first.records.commit({ operationId: "seed", edits: [{ recordId: "seed", replace: 1 }] });
  for (const peer of [first, second]) await peer.sync.synchronize();
  const migrate = (peer: typeof first) =>
    dataMigrationContext.run(
      { key: JSON.stringify([owner.extensionId, "project", projectId, 2]), histories: new Map() },
      () =>
        peer.records.commit({
          operationId: crypto.randomUUID(),
          edits: [{ recordId: "template", replace: { body: "# Template\n\nFill this in." } }],
        }),
    );
  await migrate(first);
  await migrate(second);
  await first.sync.synchronize();
  await second.sync.synchronize();
  await first.sync.synchronize();
  for (const peer of [first, second])
    expect(await peer.value("template")).toEqual({ body: "# Template\n\nFill this in." });
});

test("a new device downloads a large owner from chunked latest states with a bounded number of requests", async () => {
  const fixture = createRelay();
  const first = await device(fixture.relay, { bytes: 1_048_576, updates: 3 });
  for (let round = 0; round < 5; round++) {
    await first.records.commit({
      operationId: `round-${round}`,
      edits: Array.from({ length: 60 }, (_, index) => ({
        recordId: `record-${round}-${index}`,
        replace: { round, index, text: "x".repeat(2_000) },
      })),
    });
    await first.sync.synchronize();
  }
  expect(fixture.requests.states).toBeGreaterThan(0);
  fixture.trim();
  const reads = fixture.requests.reads;
  const third = await device(fixture.relay);
  await third.sync.synchronize();
  expect((await third.records.list()).length).toBe(300);
  expect(fixture.requests.reads - reads).toBeLessThanOrEqual(3);
  for (const round of [0, 4]) expect(await third.value(`record-${round}-59`)).toMatchObject({ round, index: 59 });
  // 300 records arrive through a few reads and chunk downloads, not one request per record.
  expect(fixture.requests.reads - reads + fixture.requests.blobs).toBeLessThan(20);
});

test("a record's file reaches the other device before the record does", async () => {
  const { relay } = createRelay();
  const first = await device(relay);
  const second = await device(relay);
  const bytes = new TextEncoder().encode("image bytes");
  const hash = new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
  const asset = { sha256: hash, byteLength: bytes.length, mediaType: "image/png" };
  first.assets.files.set(hash, bytes);
  await first.records.commit({ operationId: "image", edits: [{ recordId: "image", replace: "cover", asset }] });
  await first.sync.synchronize();
  await second.sync.synchronize();
  expect((await second.records.read("image")).asset).toEqual(asset);
  expect(second.assets.files.get(hash)).toEqual(bytes);
});

test("a later interrupted file download clears verified completion until the retry succeeds", async () => {
  const fixture = createRelay();
  const first = await device(fixture.relay);
  let interrupted = false;
  const second = await device({
    ...fixture.relay,
    blobs: {
      ...fixture.relay.blobs,
      get: async (id) => {
        if (interrupted) throw new Error("File download interrupted");
        return fixture.relay.blobs.get(id);
      },
    },
  });
  await first.records.commit({ operationId: "seed", edits: [{ recordId: "seed", replace: 1 }] });
  for (const peer of [first, second]) await peer.sync.synchronize();
  expect((await second.sync.status()).downloaded).toBe(true);
  const { bytes, asset } = file("a later file");
  first.assets.files.set(asset.sha256, bytes);
  await first.records.commit({ operationId: "file", edits: [{ recordId: "file", replace: "cover", asset }] });
  expect((await first.sync.status()).pending).toBe(true);
  await first.sync.synchronize();
  expect((await first.sync.status()).pending).toBe(false);
  interrupted = true;
  await expect(second.sync.synchronize()).rejects.toThrow("File download interrupted");
  expect((await second.sync.status()).downloaded).toBe(false);
  interrupted = false;
  await second.sync.synchronize();
  expect((await second.sync.status()).downloaded).toBe(true);
  expect(second.assets.files.get(asset.sha256)).toEqual(bytes);
});

test("a save larger than one relay update still arrives as one unit", async () => {
  const fixture = createRelay();
  const first = await device(fixture.relay);
  const second = await device(fixture.relay);
  await first.records.commit({ operationId: "seed", edits: [{ recordId: "seed", replace: 1 }] });
  for (const peer of [first, second]) await peer.sync.synchronize();
  // Together the records are larger than one relay frame; each stays under the record limit.
  const large = (seed: string) => `${seed}\n${"y".repeat(250_000)}`;
  const ids = ["left", "right", "top", "bottom"];
  await first.records.commit({
    operationId: "large",
    edits: ids.map((id) => ({ recordId: id, replace: large(id) })),
  });
  const before = fixture.updates().length;
  await first.sync.synchronize();
  expect(fixture.updates().length).toBe(before + 1);
  await second.sync.synchronize();
  for (const id of ids) expect(await second.value(id)).toBe(large(id));
});

test("a network error while joining is retried instead of skipping the founding records", async () => {
  const fixture = createRelay();
  const first = await device(fixture.relay);
  await first.records.commit({ operationId: "seed", edits: [{ recordId: "note", replace: { title: "Draft" } }] });
  await first.sync.synchronize();
  let failing = true;
  const flaky = {
    ...fixture.relay,
    state: async () => {
      if (failing) {
        failing = false;
        throw new Error("Network unavailable");
      }
      return fixture.relay.state();
    },
  };
  const second = await device(flaky);
  await expect(second.sync.synchronize()).rejects.toThrow("Network unavailable");
  await second.sync.synchronize();
  expect(await second.value("note")).toEqual({ title: "Draft" });
  expect(second.failures).toEqual([]);
});

test("a large record save compacts when its encrypted frame exceeds the latest-state threshold", async () => {
  const fixture = createRelay();
  const first = await device(fixture.relay);
  await first.records.commit({ operationId: "seed", edits: [{ recordId: "seed", replace: 1 }] });
  await first.sync.synchronize();
  const previous = fixture.latest()!.stateId;
  const ids = Array.from({ length: 8 }, (_, index) => `large-${index}`);
  const body = "x".repeat(150_000);
  await first.records.commit({ operationId: "large", edits: ids.map((recordId) => ({ recordId, replace: body })) });
  await first.sync.synchronize();
  expect(fixture.latest()!.stateId).not.toBe(previous);
  expect(fixture.latest()!.through).toBe(fixture.updates().at(-1)!.sequence);
  const joining = await device(fixture.relay);
  await joining.sync.synchronize();
  for (const id of ids) expect(await joining.value(id)).toBe(body);
});

test("a peer latest state preserves byte accounting for an already downloaded newer tail", async () => {
  const fixture = createRelay();
  const first = await device({
    ...fixture.relay,
    replace: async (state) => (state.baseStateId ? false : fixture.relay.replace(state)),
  });
  await first.records.commit({ operationId: "seed", edits: [{ recordId: "seed", replace: 1 }] });
  await first.sync.synchronize();
  await first.records.commit({
    operationId: "large",
    edits: Array.from({ length: 8 }, (_, index) => ({ recordId: `large-${index}`, replace: "x".repeat(150_000) })),
  });
  await first.sync.synchronize();
  let raced = false;
  const second = await device({
    ...fixture.relay,
    async replace(state) {
      if (state.baseStateId && !raced) {
        raced = true;
        await first.records.commit({
          operationId: "tail",
          edits: [{ recordId: "tail", replace: "y".repeat(200_000) }],
        });
        await first.sync.synchronize();
      }
      return fixture.relay.replace(state);
    },
  });
  await second.sync.synchronize();
  expect(raced).toBe(true);
  expect(fixture.latest()!.through).toBe(1);
  const uploaded = fixture.requests.updates;
  await first.sync.synchronize();
  expect(fixture.requests.updates).toBe(uploaded);
  const cursor = await first.service.documents.recordStream(owner).open();
  const actualTail = fixture
    .updates()
    .filter((update) => update.sequence > 1)
    .reduce((sum, update) => sum + Buffer.from(update.payload, "base64").length, 0);
  expect(actualTail).toBeGreaterThan(0);
  expect(cursor.pendingBytes).toBe(actualTail);
  for (const peer of [first, second]) expect(await peer.value("tail")).toBe("y".repeat(200_000));
});

test("a joining device compacts the downloaded tail after another device's latest-state upload fails", async () => {
  const fixture = createRelay();
  let unavailable = false;
  const first = await device({
    ...fixture.relay,
    replace: async (state) => {
      if (unavailable && state.baseStateId) throw new Error("Latest-state network failure");
      return fixture.relay.replace(state);
    },
  });
  await first.records.commit({ operationId: "seed", edits: [{ recordId: "seed", replace: 1 }] });
  await first.sync.synchronize();
  unavailable = true;
  const body = "y".repeat(200_000);
  const left = ["left-a", "left-b", "left-c"];
  const right = ["right-a", "right-b", "right-c"];
  await first.records.commit({ operationId: "left", edits: left.map((recordId) => ({ recordId, replace: body })) });
  await first.sync.synchronize();
  await first.records.commit({ operationId: "right", edits: right.map((recordId) => ({ recordId, replace: body })) });
  await expect(first.sync.synchronize()).rejects.toThrow("Latest-state network failure");
  const previous = fixture.latest()!.stateId;
  const joining = await device(fixture.relay);
  await joining.sync.synchronize();
  expect(fixture.latest()!.stateId).not.toBe(previous);
  expect(fixture.latest()!.through).toBe(fixture.updates().at(-1)!.sequence);
  for (const id of [...left, ...right]) expect(await joining.value(id)).toBe(body);
});

test("a read-only holder reports lost records pending until a writer restores the stream", async () => {
  const fixture = createRelay();
  const writer = await device(fixture.relay);
  const local = await device(fixture.relay);
  const reader = local.restart(undefined, true);
  await reader.synchronize();
  expect((await reader.status()).pending).toBe(false);
  await writer.records.commit({ operationId: "seed", edits: [{ recordId: "note", replace: "Saved" }] });
  await writer.sync.synchronize();
  await reader.synchronize();
  expect(await local.value("note")).toBe("Saved");
  fixture.lose();
  await reader.synchronize();
  expect((await reader.status()).pending).toBe(true);
  expect(fixture.latest()).toBeFalsy();
  await writer.sync.synchronize();
  await reader.synchronize();
  expect((await reader.status()).pending).toBe(false);
  expect(await local.value("note")).toBe("Saved");
});

test("a device catches up without looping when another device founds a stream the relay lost", async () => {
  const fixture = createRelay();
  const first = await device(fixture.relay);
  const second = await device(fixture.relay);
  for (let index = 0; index < 3; index++) {
    await first.records.commit({
      operationId: `save-${index}`,
      edits: [{ recordId: `note-${index}`, replace: index }],
    });
    await first.sync.synchronize();
  }
  await second.sync.synchronize();
  fixture.lose();
  await first.records.commit({ operationId: "after-loss", edits: [{ recordId: "late", replace: "written later" }] });
  await first.sync.synchronize();
  await second.sync.synchronize();
  expect(await second.value("late")).toBe("written later");
  expect(await second.value("note-2")).toBe(2);
});

test("a frame with a record that cannot be merged is skipped whole", async () => {
  const fixture = createRelay();
  const first = await device(fixture.relay);
  await first.records.commit({ operationId: "seed", edits: [{ recordId: "seed", replace: 1 }] });
  await first.sync.synchronize();
  const [row] = await first.db.select().from(storage_ordered_owners);
  const valid = await prepareOrderedOperation(
    { operationId: "malformed-pair", edits: [{ recordId: "a", replace: { value: "half of a save" } }] },
    new Map(),
  );
  const frame = encodeRecordFrame({
    format: "ordered",
    records: [
      encodeOrderedEntry({ type: "admission", admission: { operation: valid, epoch: row!.epoch!, dependencies: [] } }),
      { recordId: "b", bytes: new Uint8Array([255, 1, 2, 3]) },
    ],
    assets: [],
  });
  const update = await sealUpdate(space, documentId, frame, []);
  await fixture.relay.update(update);
  const second = await device(fixture.relay);
  await second.sync.synchronize();
  expect((await second.records.read("a")).exists).toBe(false);
  expect(second.failures).toContainEqual(expect.objectContaining({ id: update.updateId }));
  expect((await second.sync.status()).needsAttention).toBe(true);
});

test("loading a checkpoint applies its retained tail and sets an unreadable tail save aside whole", async () => {
  const fixture = createRelay();
  // Compacts after every upload, so the receiver must load the checkpoint before the tail.
  const first = await device(fixture.relay, { bytes: 1_000_000, updates: 0 });
  const receiver = await device(fixture.relay);
  await first.records.commit({ operationId: "seed", edits: [{ recordId: "seed", replace: 1 }] });
  await first.sync.synchronize();
  await receiver.sync.synchronize();
  await first.records.commit({ operationId: "kept", edits: [{ recordId: "kept", replace: { title: "Kept" } }] });
  await first.sync.synchronize();
  fixture.trim();
  const [row] = await first.db.select().from(storage_ordered_owners);
  const admission = async (operationId: string, recordId: string) =>
    encodeOrderedEntry({
      type: "admission",
      admission: {
        operation: await prepareOrderedOperation(
          { operationId, edits: [{ recordId, replace: { value: operationId } }] },
          new Map(),
        ),
        epoch: row!.epoch!,
        dependencies: [],
      },
    });
  const unreadable = await sealUpdate(
    space,
    documentId,
    encodeRecordFrame({
      format: "ordered",
      records: [await admission("half", "half"), { recordId: "broken", bytes: new Uint8Array([255, 1, 2, 3]) }],
      assets: [],
    }),
    [],
  );
  await fixture.relay.update(unreadable);
  await fixture.relay.update(
    await sealUpdate(
      space,
      documentId,
      encodeRecordFrame({ format: "ordered", records: [await admission("tail", "tail")], assets: [] }),
      [],
    ),
  );
  await receiver.sync.synchronize();
  expect(await receiver.value("kept")).toEqual({ title: "Kept" });
  expect(await receiver.value("tail")).toBe("tail");
  expect((await receiver.records.read("half")).exists).toBe(false);
  expect(receiver.failures).toContainEqual(expect.objectContaining({ id: unreadable.updateId }));
  expect((await receiver.sync.status()).needsAttention).toBe(true);
});

test("a device that joins again with history it already shares merges instead of overwriting", async () => {
  const fixture = createRelay();
  const first = await device(fixture.relay);
  const second = await device(fixture.relay);
  await first.records.commit({ operationId: "seed", edits: [{ recordId: "note", replace: { title: "W", body: "" } }] });
  await first.sync.synchronize();
  await second.sync.synchronize();
  await first.records.commit({
    operationId: "body",
    edits: [{ recordId: "note", replace: { title: "W", body: "from first" } }],
  });
  await first.sync.synchronize();
  await second.records.commit({
    operationId: "title",
    edits: [{ recordId: "note", replace: { title: "Y", body: "" } }],
  });
  // The second device lost its place in the stream, for example after its owner data was reset.
  await second.db
    .update(storage_ordered_owners)
    .set({ joined: false, after: 0, state_id: null, through: 0, pending_bytes: 0, state_bytes: 0 });
  await second.sync.synchronize();
  await first.sync.synchronize();
  for (const peer of [first, second]) expect(await peer.value("note")).toEqual({ title: "Y", body: "from first" });
});

test("a record whose file cannot be decrypted is set aside instead of stopping the stream", async () => {
  const fixture = createRelay();
  const first = await device(fixture.relay);
  const second = await device(fixture.relay);
  await first.records.commit({ operationId: "seed", edits: [{ recordId: "seed", replace: 1 }] });
  for (const peer of [first, second]) await peer.sync.synchronize();
  const known = new Set(fixture.blobIds());
  const bytes = new TextEncoder().encode("image bytes");
  const hash = new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
  first.assets.files.set(hash, bytes);
  const asset = { sha256: hash, byteLength: bytes.length, mediaType: "image/png" };
  await first.records.commit({ operationId: "image", edits: [{ recordId: "image", replace: "cover", asset }] });
  await first.sync.synchronize();
  for (const blobId of fixture.blobIds()) if (!known.has(blobId)) fixture.damageBlob(blobId);
  await first.records.commit({ operationId: "after", edits: [{ recordId: "after", replace: "still syncs" }] });
  await first.sync.synchronize();
  await second.sync.synchronize();
  expect((await second.records.read("image")).exists).toBe(false);
  expect(await second.value("after")).toBe("still syncs");
  expect((await second.sync.status()).needsAttention).toBe(true);
});

test("a device does not join while the stream's latest state cannot be read", async () => {
  const fixture = createRelay();
  const first = await device(fixture.relay);
  await first.records.commit({ operationId: "seed", edits: [{ recordId: "note", replace: "line 1\nline 2" }] });
  await first.sync.synchronize();
  fixture.damageState();
  const second = await device(fixture.relay);
  await second.records.commit({ operationId: "own", edits: [{ recordId: "note", replace: "line 1\nline 2" }] });
  await second.sync.synchronize();
  // Uploading its own history of "note" now would duplicate the text once the state is readable.
  expect(fixture.updates()).toEqual([]);
  expect((await second.sync.status()).needsAttention).toBe(true);
});

// Every pass that finds updates after the latest state replaces it.
const compactEveryPass = { bytes: 1_048_576, updates: 0 };

const file = (text: string) => {
  const bytes = new TextEncoder().encode(text);
  const hash = new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
  return { bytes, asset: { sha256: hash, byteLength: bytes.length, mediaType: "image/png" } };
};

test("a joined device retries a latest state it could not read instead of skipping its records", async () => {
  const fixture = createRelay();
  const first = await device(fixture.relay, compactEveryPass);
  const second = await device(fixture.relay);
  await first.records.commit({ operationId: "seed", edits: [{ recordId: "seed", replace: 1 }] });
  for (const peer of [first, second]) await peer.sync.synchronize();
  await first.records.commit({ operationId: "missed", edits: [{ recordId: "missed", replace: "in the state" }] });
  await first.sync.synchronize();
  // The relay removed the update, so the second device must load the latest state.
  fixture.trim();
  fixture.damageState();
  const updates = fixture.updates().length;
  await second.sync.synchronize();
  // Uploading its records against an unread state would repeat what the stream already holds.
  expect(fixture.updates().length).toBe(updates);
  expect((await second.sync.status()).needsAttention).toBe(true);
  fixture.repairState();
  await second.sync.synchronize();
  expect(await second.value("missed")).toBe("in the state");
});

test("a device that skipped an update does not replace the latest state after a restart", async () => {
  const fixture = createRelay();
  const first = await device(fixture.relay);
  const second = await device(fixture.relay);
  await first.records.commit({ operationId: "seed", edits: [{ recordId: "seed", replace: 1 }] });
  for (const peer of [first, second]) await peer.sync.synchronize();
  const frame = encodeRecordFrame({
    format: "ordered",
    records: [{ recordId: "b", bytes: new Uint8Array([255, 1, 2, 3]) }],
    assets: [],
  });
  await fixture.relay.update(await sealUpdate(space, documentId, frame, []));
  await second.sync.synchronize();
  const latest = fixture.latest();
  const restarted = second.restart(compactEveryPass);
  await second.records.commit({ operationId: "later", edits: [{ recordId: "later", replace: 2 }] });
  await restarted.synchronize();
  // A latest state from this device would claim to cover the update it never applied.
  expect(fixture.latest()).toBe(latest);
  expect((await restarted.status()).needsAttention).toBe(true);
});

test("a device with quarantined updates cannot refound a lost stream", async () => {
  const fixture = createRelay();
  const first = await device(fixture.relay);
  const second = await device(fixture.relay);
  await first.records.commit({ operationId: "seed", edits: [{ recordId: "seed", replace: 1 }] });
  for (const peer of [first, second]) await peer.sync.synchronize();
  const update = await sealUpdate(space, documentId, new Uint8Array([255, 1, 2, 3]), []);
  await fixture.relay.update(update);
  await second.sync.synchronize();
  expect((await second.sync.status()).needsAttention).toBe(true);
  await second.records.commit({ operationId: "pending", edits: [{ recordId: "pending", replace: 2 }] });
  fixture.lose();
  const restarted = second.restart();
  await restarted.synchronize();
  expect(fixture.latest()).toBeNull();
  expect(await restarted.status()).toMatchObject({ needsAttention: true, pending: true });
  expect((await second.records.read("pending"))?.value).toBe(2);

  await first.restart().synchronize();
  expect(fixture.latest()).not.toBeNull();
  await restarted.synchronize();
  await first.restart().synchronize();
  expect((await first.records.read("pending"))?.value).toBe(2);
});

test("a latest state lists the files its records point to, even when a file changes while it uploads", async () => {
  const fixture = createRelay();
  const cover = file("first cover");
  const replacement = file("second cover");
  let racing = false;
  let first: Awaited<ReturnType<typeof device>>;
  first = await device(fixture.relay, compactEveryPass, (store) => ({
    ...store,
    async snapshot() {
      const snapshot = await store.snapshot();
      if (racing) {
        racing = false;
        // The user replaces the file after the latest state read its records.
        first.assets.files.set(replacement.asset.sha256, replacement.bytes);
        await first.records.commit({
          operationId: "replace",
          edits: [{ recordId: "image", replace: "cover", asset: replacement.asset }],
        });
        fixture.failUpdates(true);
      }
      return snapshot;
    },
  }));
  first.assets.files.set(cover.asset.sha256, cover.bytes);
  await first.records.commit({
    operationId: "image",
    edits: [{ recordId: "image", replace: "cover", asset: cover.asset }],
  });
  await first.sync.synchronize();
  await first.records.commit({ operationId: "other", edits: [{ recordId: "other", replace: 1 }] });
  racing = true;
  await expect(first.sync.synchronize()).rejects.toThrow("Network unavailable");
  fixture.failUpdates(false);
  const second = await device(fixture.relay);
  await second.sync.synchronize();
  expect((await second.records.read("image")).asset).toEqual(cover.asset);
  expect(second.assets.files.get(cover.asset.sha256)).toEqual(cover.bytes);
});

test(
  "a save with thousands of files still fits in one relay update",
  retainQuarantinedBody(async () => {
    const fixture = createRelay();
    const first = await device(fixture.relay);
    const second = await device(fixture.relay);
    await first.records.commit({ operationId: "seed", edits: [{ recordId: "seed", replace: 1 }] });
    for (const peer of [first, second]) await peer.sync.synchronize();
    const edits = Array.from({ length: 4_500 }, (_, index) => {
      const { bytes, asset } = file(`image ${index}`);
      first.assets.files.set(asset.sha256, bytes);
      return { recordId: `image-${index}`, replace: index, asset };
    });
    await first.records.commit({ operationId: "import", edits });
    await first.sync.synchronize();
    await second.sync.synchronize();
    expect((await second.records.read("image-4499")).asset).toEqual(edits[4_499]!.asset);
  }),
  60_000,
);

test("devices that ran the same data migration on unrelated histories adopt instead of duplicating text", async () => {
  const { relay } = createRelay();
  const first = await device(relay);
  const second = await device(relay);
  for (const peer of [first, second]) {
    // Each device moved the record into its own document separately.
    await peer.records.commit({
      operationId: "upgrade",
      edits: [{ recordId: "note", replace: { body: "line 1\nline 2" } }],
    });
    // The migration adds the same new field on both devices, written by the same deterministic author.
    await dataMigrationContext.run(
      { key: JSON.stringify([owner.extensionId, "project", projectId, 4]), histories: new Map() },
      () =>
        peer.records.commit({
          operationId: crypto.randomUUID(),
          edits: [{ recordId: "note", replace: { body: "line 1\nline 2", track: "now" } }],
        }),
    );
  }
  await first.sync.synchronize();
  await second.sync.synchronize();
  await first.sync.synchronize();
  for (const peer of [first, second])
    expect(await peer.value("note")).toEqual({ body: "line 1\nline 2", track: "now" });
});

test("a device that skipped an update while joining does not replace the latest state after a restart", async () => {
  const fixture = createRelay();
  const first = await device(fixture.relay);
  await first.records.commit({ operationId: "seed", edits: [{ recordId: "seed", replace: 1 }] });
  await first.sync.synchronize();
  const frame = encodeRecordFrame({ records: [], assets: [] });
  const unreadable = await sealUpdate(space, documentId, frame, []);
  await fixture.relay.update({ ...unreadable, payload: Buffer.from("not a frame").toString("base64") });
  const second = await device(fixture.relay);
  await second.sync.synchronize();
  const latest = fixture.latest();
  const restarted = second.restart(compactEveryPass);
  await second.records.commit({ operationId: "later", edits: [{ recordId: "later", replace: 2 }] });
  await restarted.synchronize();
  // A latest state from this device would claim to cover the update it could not read.
  expect(fixture.latest()).toBe(latest);
  expect((await restarted.status()).needsAttention).toBe(true);
});

test("an immutable asset intent remains downloadable when a peer restores its tombstone before relay admission", async () => {
  const fixture = createRelay();
  let restoreBeforeUpdate: (() => Promise<void>) | undefined;
  const first = await device({
    ...fixture.relay,
    update: async (envelope) => {
      const restore = restoreBeforeUpdate;
      restoreBeforeUpdate = undefined;
      if (restore) await restore();
      return fixture.relay.update(envelope);
    },
  });
  const second = await device(fixture.relay);
  const restorer = await device(fixture.relay);
  await first.records.commit({ operationId: "seed-asset-race", edits: [{ recordId: "file", replace: "cover" }] });
  await first.sync.synchronize();
  await second.sync.synchronize();
  await restorer.sync.synchronize();
  const { bytes, asset } = file("immutable replacement bytes");
  first.assets.files.set(asset.sha256, bytes);
  await first.records.commit({ operationId: "asset-before-delete", edits: [{ recordId: "file", asset }] });
  await second.records.commit({ operationId: "delete-before-upload", edits: [{ recordId: "file", deleted: true }] });
  await second.sync.synchronize();
  await restorer.sync.synchronize();
  restoreBeforeUpdate = async () => {
    await restorer.records.commit({
      operationId: "restore-before-admission",
      edits: [{ recordId: "file", deleted: false }],
    });
    await restorer.sync.synchronize();
  };
  await first.sync.synchronize();
  await second.sync.synchronize();
  expect((await second.records.read("file")).asset).toEqual(asset);
  expect(second.assets.files.get(asset.sha256)).toEqual(bytes);
});

test("a tombstone checkpoint retains the file required by a later explicit restore", async () => {
  const fixture = createRelay();
  const first = await device(fixture.relay, compactEveryPass);
  const { bytes, asset } = file("restorable asset bytes");
  first.assets.files.set(asset.sha256, bytes);
  await first.records.commit({
    operationId: "restorable-file",
    edits: [{ recordId: "file", replace: "cover", asset }],
  });
  await first.sync.synchronize();
  await first.records.commit({ operationId: "tombstone-file", edits: [{ recordId: "file", deleted: true }] });
  await first.sync.synchronize();
  fixture.trim();
  const second = await device(fixture.relay);
  await second.sync.synchronize();
  expect((await second.records.read("file")).deleted).toBe(true);
  await first.records.commit({ operationId: "restore-file", edits: [{ recordId: "file", deleted: false }] });
  await first.sync.synchronize();
  await second.sync.synchronize();
  expect((await second.records.read("file")).asset).toEqual(asset);
  expect(second.assets.files.get(asset.sha256)).toEqual(bytes);
});

test("an offline file binding cannot replace an earlier peer asset authority", async () => {
  const fixture = createRelay();
  const first = await device(fixture.relay);
  const second = await device(fixture.relay);
  const original = file("original file");
  const replacement = file("peer replacement");
  first.assets.files.set(original.asset.sha256, original.bytes);
  await first.records.commit({
    operationId: "bind-file-base",
    edits: [{ recordId: "file", replace: { path: "note.md" }, asset: original.asset }],
  });
  await first.sync.synchronize();
  await second.sync.synchronize();
  const key = "5".repeat(64);
  await second.records.bindText({ recordId: "file", documentKey: key, content: "original file" });
  first.assets.files.set(replacement.asset.sha256, replacement.bytes);
  await first.records.commit({
    operationId: "bind-file-peer",
    edits: [{ recordId: "file", asset: replacement.asset }],
  });
  await first.sync.synchronize();
  await second.sync.synchronize();
  await first.sync.synchronize();
  for (const peer of [first, second]) {
    const record = await peer.records.read("file");
    expect(record.asset).toEqual(replacement.asset);
    const sources = "nativeSources" in record ? record.nativeSources : undefined;
    expect(Object.keys(sources ?? {})).toHaveLength(0);
    expect(peer.failures).toEqual([]);
  }
});

test("downloaded record changes notify views without being reported as local writes", async () => {
  const fixture = createRelay();
  const first = await device(fixture.relay);
  const second = await device(fixture.relay);
  await first.records.commit({ operationId: "seed", edits: [{ recordId: "note", replace: "Downloaded" }] });
  await first.sync.synchronize();
  const events: { workbenchId: string; extensionId: string; origin?: string }[] = [];
  const stop = second.service.watch((event, origin) => events.push({ ...event, origin }));
  try {
    await second.sync.synchronize();
    expect(await second.value("note")).toBe("Downloaded");
    expect(events).toEqual([expect.objectContaining({ ...owner, origin: "relay" })]);
    events.length = 0;
    await second.records.commit({ operationId: "edit", edits: [{ recordId: "note", replace: "Local edit" }] });
    expect(events.length).toBeGreaterThan(0);
    expect(events.every((event) => event.origin !== "relay")).toBe(true);
  } finally {
    stop();
  }
});
