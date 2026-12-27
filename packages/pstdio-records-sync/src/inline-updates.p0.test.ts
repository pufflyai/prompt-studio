import { afterEach, expect, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSyncSpace, sealBlob, sealState, sealUpdate } from "pst-sync/encryption";
import { createDocumentRelay } from "pst-sync/relay";
import type { StateEnvelope } from "pst-sync-contracts";
import { openStore, pos, Replica } from "pstdio-records";
import { createRecordsAssetReferences } from "./asset-references";
import type { RecordsAssetTransport } from "./asset-types";
import * as decoder from "./decoder/budget";
import { InvalidRecordsPayloadError } from "./decoder/errors";
import { adoptLatestState, publishLatestState } from "./latest-state";
import { drainPending, RelayTransport } from "./relay-transport";
import { applyInlineUpdate, readRemote } from "./remote-reader";
import { encode } from "./wire";

const close: (() => void)[] = [];
afterEach(() => {
  for (const work of close.splice(0).reverse()) work();
});
const setup = async () => {
  const dir = mkdtempSync(join(tmpdir(), "records-inline-"));
  close.push(() => rmSync(dir, { recursive: true, force: true }));
  const schema = { "test/item": {} };
  const store = openStore({ dir, schema });
  close.push(() => store.close());
  const replica = new Replica({ store, device: "reader", schema });
  const space = await createSyncSpace({
    projectId: "project",
    spaceOwner: null,
    keys: [{ generation: 1, secret: Buffer.alloc(32, 7).toString("base64url") }],
  });
  const documentId = await space.documentId("records-v2");
  const controller = new AbortController();
  const relay = createDocumentRelay({
    origin: "http://127.0.0.1:9",
    space,
    documentId,
    token: async () => "unused",
    signal: controller.signal,
    protocolVersion: 2,
  });
  const input = { replica, space, documentId, relay, origin: "http://127.0.0.1:9", signal: controller.signal };
  const envelope = async (value: unknown) => ({
    ...(await sealUpdate(space, documentId, encode(value), [])),
    sequence: 1,
    deviceId: "author",
    createdAt: new Date().toISOString(),
  });
  const batch = {
    device: "author",
    counter: 1,
    saves: [
      {
        id: "save",
        device: "author",
        base: 0,
        at: 0,
        changes: [{ id: "item", kind: "test/item", set: { "/value": "accepted" } }],
      },
    ],
  };
  return {
    input,
    envelope,
    batch,
    controller,
    reopen: () => {
      store.close();
      const saved = openStore({ dir, schema });
      close.push(() => saved.close());
      return new Replica({ store: saved, device: "reader", schema });
    },
  };
};

test("invalid optional bytes and referenced blobs do not advance or quarantine the replica", async () => {
  const { input, envelope } = await setup();
  let requests = 0;
  const fetch = globalThis.fetch;
  globalThis.fetch = ((...args) => {
    requests++;
    return fetch(...args);
  }) as typeof fetch;
  try {
    for (const update of [
      await envelope({ invalid: true }),
      await envelope({ blobId: "blob_0123456789012345" }),
      { ...(await envelope({})), payload: "AA==" },
    ])
      expect(await applyInlineUpdate(input, update)).toBeUndefined();
    expect(requests).toBe(0);
    expect(input.replica.meta().appliedSeq).toBe(0);
    expect(input.replica.meta().quarantined).toEqual([]);
    expect(input.replica.store.count()).toBe(0);
  } finally {
    globalThis.fetch = fetch;
  }
});

test("local decode exhaustion leaves a durable sequence retryable without quarantine", async () => {
  const { input, envelope, batch, reopen } = await setup();
  const update = await envelope(batch);
  input.relay.read = async () => ({ status: "updates", state: null, lastSequence: 1, updates: [update], more: false });
  const budget = Buffer.byteLength(JSON.stringify(batch)) - 1;
  const limited = spyOn(decoder, "decodeBudget").mockReturnValue(budget);
  try {
    await expect(applyInlineUpdate(input, update)).rejects.toThrow("decode budget");
    await expect(readRemote(input)).rejects.toThrow("decode budget");
  } finally {
    limited.mockRestore();
  }
  const replica = reopen();
  expect(replica.meta()).toMatchObject({ appliedSeq: 0, quarantined: [], tailBytes: 0 });
  expect(replica.store.count()).toBe(0);
  await readRemote({ ...input, replica });
  expect(replica.meta().appliedSeq).toBe(1);
  expect(replica.store.get("item")?.val.value).toBe("accepted");
});

test("a locally unreadable batch remains durable and pending until a successful retry", async () => {
  const { input, envelope, reopen } = await setup();
  const { replica, origin, space } = input;
  new RelayTransport(replica, { origin, space, access: async () => ({ token: "unused", expiresAt: "" }) });
  replica.saveValue("item", "test/item", { title: "pending" });
  const publish = () =>
    drainPending(replica, async (counter, saves) => {
      const update = await envelope({ device: replica.device, counter, saves });
      await applyInlineUpdate(input, update);
    });
  const limited = spyOn(decoder, "decodeBudget").mockReturnValue(32);
  try {
    await expect(publish()).rejects.toBeInstanceOf(decoder.RecordsDecodeBudgetError);
  } finally {
    limited.mockRestore();
  }
  expect(replica.pendingCount()).toBe(1);
  expect(replica.meta().appliedSeq).toBe(0);
  await publish();
  const saved = reopen();
  expect(saved.pendingCount()).toBe(0);
  expect(saved.meta().appliedSeq).toBe(1);
  expect(saved.store.get("item")?.val.title).toBe("pending");
});

for (const kind of ["frame", "control"] as const)
  test(`an unreadable ${kind} cannot publish a latest state or retire dirty pages`, async () => {
    const { input, envelope, batch } = await setup();
    await applyInlineUpdate(input, await envelope(batch));
    const { dirty } = input.replica.meta();
    expect(dirty.length).toBeGreaterThan(0);
    let replaced = 0;
    let uploaded = 0;
    input.relay.blobs.put = async () => {
      uploaded++;
    };
    input.relay.blobs.get = async () => {
      throw new Error("Unexpected page download");
    };
    input.relay.replace = async () => {
      replaced++;
      return true;
    };
    const original = decoder.decodeBudget;
    const limited = spyOn(decoder, "decodeBudget").mockImplementation((part) => (part === kind ? 32 : original(part)));
    try {
      await expect(publishLatestState(input, null)).rejects.toBeInstanceOf(decoder.RecordsDecodeBudgetError);
    } finally {
      limited.mockRestore();
    }
    if (kind === "frame") expect(uploaded).toBe(0);
    expect(replaced).toBe(0);
    expect(input.replica.meta()).toMatchObject({ dirty, manifest: null });
    expect(await publishLatestState(input, null)).toBe(true);
    expect(replaced).toBe(1);
    expect(input.replica.meta().dirty).toEqual([]);
  });

test("valid optional updates use the durable merge path and storage failures propagate", async () => {
  const { input, envelope, batch } = await setup();
  input.replica.store.idx.db.exec(
    "CREATE TRIGGER reject_inline BEFORE INSERT ON items BEGIN SELECT RAISE(ABORT, 'write refused'); END",
  );
  await expect(applyInlineUpdate(input, await envelope(batch))).rejects.toThrow("write refused");
  expect(input.replica.meta().appliedSeq).toBe(0);
  input.replica.store.idx.db.exec("DROP TRIGGER reject_inline");
  expect(await applyInlineUpdate(input, await envelope(batch))).toBeGreaterThan(0);
  expect(input.replica.meta().appliedSeq).toBe(1);
  expect(input.replica.store.get("item")?.val.value).toBe("accepted");
});

test("semantically invalid optional changes leave the durable replica untouched", async () => {
  const { input, envelope, batch } = await setup();
  for (const change of [
    { id: "item", kind: "bad", set: { "/value": "invalid" } },
    { id: "item", kind: "test/item", set: { "/bad~2": "invalid" } },
    { id: "item", kind: "test/item", text: { "/body": "AA==" } },
  ]) {
    const invalid = { ...batch, saves: [{ ...batch.saves[0], changes: [change] }] };
    expect(await applyInlineUpdate(input, await envelope(invalid))).toBeUndefined();
    expect(input.replica.meta().appliedSeq).toBe(0);
    expect(input.replica.meta().quarantined).toEqual([]);
    expect(input.replica.store.count()).toBe(0);
  }
});

test("SQLite reads while planning an optional update still propagate failures", async () => {
  const { input, envelope, batch } = await setup();
  input.replica.store.idx.db.exec("DROP TABLE items");
  await expect(applyInlineUpdate(input, await envelope(batch))).rejects.toThrow("no such table");
  expect(input.replica.meta().appliedSeq).toBe(0);
});

test("an aborted attempt cannot apply optional bytes after decoding", async () => {
  const { input, envelope, batch, controller } = await setup();
  const update = await envelope(batch);
  controller.abort(new Error("old attempt"));
  await expect(applyInlineUpdate(input, update)).rejects.toThrow("old attempt");
  expect(input.replica.meta().appliedSeq).toBe(0);
  expect(input.replica.store.count()).toBe(0);
});

const assetBatch = (batch: Awaited<ReturnType<typeof setup>>["batch"]) => {
  const asset = { sha256: "a".repeat(64), byteLength: 3, mediaType: "text/plain" };
  const reference = {
    ownerId: "test",
    asset,
    blobId: "ordinary_blob_0123456789",
    encrypted: { sha256: "b".repeat(64), byteLength: 36, mediaType: "application/octet-stream" },
  };
  return {
    ...batch,
    assets: [reference],
    saves: [{ ...batch.saves[0]!, changes: [{ id: "item", kind: "test/item", set: { "/file": { $asset: asset } } }] }],
  };
};

test("malformed descriptor metadata falls back inline and quarantines canonical HTTP without item exposure", async () => {
  const { input, envelope, batch } = await setup();
  const value = assetBatch(batch);
  const update = await envelope({ ...value, assets: [...value.assets, ...value.assets] });
  expect(await applyInlineUpdate(input, update)).toBeUndefined();
  expect(input.replica.meta().appliedSeq).toBe(0);
  const errors: unknown[] = [];
  await readRemote(
    {
      ...input,
      relay: {
        ...input.relay,
        read: async () => ({ status: "updates", state: null, lastSequence: 1, updates: [update], more: false }),
      },
    },
    (error) => errors.push(error),
  );
  expect(errors[0]).toBeInstanceOf(InvalidRecordsPayloadError);
  expect(input.replica.meta().quarantined).toEqual([1]);
  expect(input.replica.meta().appliedSeq).toBe(1);
  expect(input.replica.store.count()).toBe(0);
});

test("durable descriptor ingest failures propagate on inline and HTTP without quarantine or cursor movement", async () => {
  const { input, envelope, batch } = await setup();
  const references = createRecordsAssetReferences(input.replica.store);
  const assets: RecordsAssetTransport = {
    prepare: async () => [],
    ingest: async (_uses, descriptors) => references.remember(descriptors),
    missing: async () => {},
    ensureLocal: async () => {},
    ensureUploaded: async () => {},
    close: async () => {},
  };
  const update = await envelope(assetBatch(batch));
  input.replica.store.idx.db.exec(
    "CREATE TRIGGER reject_metadata BEFORE INSERT ON staged BEGIN SELECT RAISE(ABORT, 'metadata storage refused'); END",
  );
  await expect(applyInlineUpdate({ ...input, assets }, update)).rejects.toThrow("metadata storage refused");
  await expect(
    readRemote({
      ...input,
      assets,
      relay: {
        ...input.relay,
        read: async () => ({ status: "updates", state: null, lastSequence: 1, updates: [update], more: false }),
      },
    }),
  ).rejects.toThrow("metadata storage refused");
  expect(input.replica.meta().appliedSeq).toBe(0);
  expect(input.replica.meta().quarantined).toEqual([]);
  expect(input.replica.store.count()).toBe(0);
});

test("catch-up counts a referenced batch toward the durable tail and never charges its retry twice", async () => {
  const { input, batch, envelope, reopen } = await setup();
  const blob = await sealBlob(input.space, encode(batch));
  const update = await envelope({ blobId: blob.blobId });
  const relay = {
    ...input.relay,
    blobs: { put: async () => {}, get: async () => blob.bytes },
    read: async () => ({ status: "updates" as const, state: null, lastSequence: 1, updates: [update], more: false }),
  };
  const { bytesRead } = await readRemote({ ...input, relay });
  expect(bytesRead).toBeGreaterThanOrEqual(blob.bytes.byteLength + Buffer.from(update.payload, "base64").length);
  const replica = reopen();
  expect(replica.meta().tailBytes).toBe(bytesRead);
  expect((await readRemote({ ...input, replica, relay })).bytesRead).toBe(0);
  expect(replica.meta().tailBytes).toBe(bytesRead);
});

test("a restored older epoch at the same head cannot replace confirmed edits or pending drafts", async () => {
  const { input, batch, envelope, reopen } = await setup();
  const { replica, relay } = input;
  const pages = new Map<string, Uint8Array<ArrayBuffer>>();
  const states: StateEnvelope[] = [];
  relay.blobs.put = async (id, bytes) => {
    pages.set(id, new Uint8Array(bytes));
  };
  relay.blobs.get = async (id) => pages.get(id)!;
  relay.replace = async (state) => {
    states.push(state);
    return true;
  };
  await applyInlineUpdate(input, await envelope(batch));
  expect(await publishLatestState(input, null)).toBe(true);
  expect(replica.meta()).toMatchObject({ epoch: 0, appliedSeq: 1 });
  // The survivor founds a replacement on an empty relay, then confirms a new sequence one.
  expect(await publishLatestState(input, null, true)).toBe(true);
  const confirmed = await envelope({
    ...batch,
    saves: [
      { ...batch.saves[0], id: "confirmed", changes: [{ id: "next", kind: "test/item", set: { "/value": "new" } }] },
    ],
  });
  await applyInlineUpdate(input, confirmed);
  replica.save([{ id: "item", kind: "test/item", set: { "/draft": "pending" } }], { conditional: true });
  await replica.store.durable();
  expect(replica.meta()).toMatchObject({ epoch: 1, appliedSeq: 1 });
  expect(replica.store.get("next")?.val.value).toBe("new");
  expect(replica.pendingCount()).toBe(1);
  const snapshot = (copy: Replica) => ({
    meta: copy.meta(),
    rows: [...copy.store.scanAll()],
    pending: copy.store.pending(),
  });
  const before = snapshot(replica);
  let head = states[0]!;
  const state = () => ({
    ...head,
    byteLength: Buffer.from(head.payload, "base64").length,
    createdAt: confirmed.createdAt,
    deviceId: "other",
  });
  relay.read = async () => ({
    status: "updates",
    state: state(),
    lastSequence: 1,
    updates: [],
    more: false,
  });
  let downloads = 0;
  relay.state = async () => {
    downloads++;
    return Buffer.from(head.payload, "base64");
  };
  await expect(readRemote(input)).rejects.toThrow("Relay canonical epoch moved backward");
  expect(snapshot(replica)).toEqual(before);
  const saved = reopen();
  const restarted = { ...input, replica: saved };
  await expect(readRemote(restarted)).rejects.toThrow("Relay canonical epoch moved backward");
  expect(downloads).toBe(0);
  await expect(adoptLatestState(restarted, state(), true)).rejects.toThrow("Relay canonical epoch moved backward");
  expect(snapshot(saved)).toEqual(before);
  head = states[1]!;
  await readRemote(restarted);
  expect(snapshot(saved)).toEqual(before);
});

test("a complete replica repairs an authenticated state missing a batch at the same head even after compacting", async () => {
  const { input, batch, envelope } = await setup();
  const update = await envelope(batch);
  const summary = { format: 2, epoch: 0, upToSeq: 1, devices: {} };
  const state = await sealState(input.space, input.documentId, {
    baseStateId: null,
    through: 1,
    state: encode({ ...summary, upToPos: 0, pages: {} }),
    summary: encode(summary),
    blobIds: [],
  });
  let head = {
    ...state,
    byteLength: Buffer.from(state.payload, "base64").length,
    createdAt: update.createdAt,
    deviceId: "other",
  };
  let published = 0;
  const relay: import("pst-sync/relay").DocumentRelay = {
    ...input.relay,
    blobs: {
      put: async () => {},
      get: async () => {
        throw new Error("unexpected page download");
      },
    },
    read: async () => ({ status: "updates", state: head, lastSequence: 1, updates: [], more: false }),
    replace: async (next) => {
      expect(next.baseStateId).toBe(head.stateId);
      expect(next.through).toBe(1);
      expect(next.blobIds.length).toBeGreaterThan(0);
      published++;
      head = { ...head, ...next, byteLength: Buffer.from(next.payload, "base64").length };
      return true;
    },
  };
  await applyInlineUpdate(input, update);
  input.replica.store.commit({ meta: { manifestUpTo: 1, joined: true } });
  await expect(readRemote({ ...input, relay, readOnly: true })).rejects.toThrow("diverged");
  expect(published).toBe(0);
  await readRemote({ ...input, relay });
  expect(published).toBe(1);
  expect(input.replica.meta().tailBytes).toBe(0);
  expect(input.replica.store.get("item")?.val.value).toBe("accepted");
  await readRemote({ ...input, relay });
  expect(published).toBe(1);
});

test("canonical history quarantines an invalid edit and continues through the next durable save", async () => {
  const { input, envelope, batch, reopen } = await setup();
  const invalid = { ...batch.saves[0], changes: [{ id: "item", kind: "test/item", set: { "/bad~2": "invalid" } }] };
  const bad = await envelope({ ...batch, saves: [invalid] });
  const next = await envelope({ ...batch, counter: 2, saves: [{ ...batch.saves[0], id: "next" }] });
  input.relay.read = async () => ({
    status: "updates",
    state: null,
    lastSequence: 2,
    updates: [bad, { ...next, sequence: 2 }],
    more: false,
  });
  const errors: unknown[] = [];
  await readRemote(input, (error) => errors.push(error));
  expect(errors).toHaveLength(1);
  const reopened = reopen();
  expect(reopened.meta().quarantined).toEqual([1]);
  expect(reopened.meta().appliedSeq).toBe(2);
  expect(reopened.store.count()).toBe(1);
});

test("a gap discovered after confirmation pauses the next batch through restart until repaired", async () => {
  const { input, envelope, reopen } = await setup();
  const { replica, relay, space, origin } = input;
  const options = { space, origin, compact: false, access: async () => ({ token: "unused", expiresAt: "" }) };
  const transport = new RelayTransport(replica, options);
  replica.opts.maxBatchSaves = 1;
  replica.saveValue("first", "test/item", { title: "confirmed" });
  replica.saveValue("second", "test/item", { title: "pending" });
  const posts: number[] = [];
  await drainPending(replica, async (counter, saves) => {
    posts.push(counter);
    if (posts.length > 1) throw new Error("Uploaded through a gap");
    const own = await envelope({ device: replica.device, counter, saves });
    const invalid = await envelope({});
    relay.read = async () => ({
      status: "updates",
      state: null,
      lastSequence: 2,
      updates: [own, { ...invalid, sequence: 2 }],
      more: false,
    });
    await readRemote(input);
  });
  expect(transport.status().needsAttention).toBe(true);
  expect(replica.online).toBe(false);
  expect(posts).toEqual([1]);
  const restarted = reopen();
  const resumed = new RelayTransport(restarted, options);
  await drainPending(restarted, async () => {
    throw new Error("Retried before repair");
  });
  expect(restarted.online).toBe(false);
  expect(restarted.pendingCount()).toBe(1);
  restarted.adopt({
    buckets: [],
    records: [],
    upToSeq: 2,
    upToPos: pos(2, 0),
    epoch: 1,
    manifest: "repaired",
    pages: {},
    devices: { reader: 1 },
  });
  await drainPending(restarted, async (counter, saves) => {
    posts.push(counter);
    restarted.applyBatches([{ seq: 3, device: restarted.device, counter, saves }]);
  });
  expect(resumed.status().needsAttention).toBe(false);
  expect(posts).toEqual([1, 2]);
  expect(restarted.pendingCount()).toBe(0);
});

test("an unreadable upload leaves the local batch pending without reposting forever", async () => {
  const { input, envelope, reopen } = await setup();
  const { replica, relay, space, origin } = input;
  const transport = new RelayTransport(replica, {
    space,
    origin,
    compact: false,
    access: async () => ({ token: "unused", expiresAt: "" }),
  });
  const unreadable = { ...(await envelope({})), payload: "AA==" };
  let posts = 0;
  relay.read = async (after) => ({
    status: "updates",
    state: null,
    lastSequence: posts ? 1 : 0,
    updates: posts && !after ? [unreadable] : [],
    more: false,
  });
  replica.saveValue("item", "test/item", { title: "pending" });
  await expect(
    drainPending(replica, async () => {
      if (++posts > 2) throw new Error("Repeated upload");
      await readRemote(input);
    }),
  ).rejects.toThrow("unconfirmed");
  expect(posts).toBe(1);
  expect(transport.status().needsAttention).toBe(true);
  expect(replica.online).toBe(false);
  const restarted = reopen();
  expect(restarted.pendingCount()).toBe(1);
  await drainPending(restarted, async () => {
    throw new Error("Retried an unconfirmed upload during quarantine");
  });
  expect(restarted.online).toBe(false);
});
