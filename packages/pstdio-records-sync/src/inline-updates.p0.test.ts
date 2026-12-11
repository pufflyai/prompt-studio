import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore, Replica } from "pstdio-records";
import { createSyncSpace, sealUpdate } from "pstdio-sync/encryption";
import { createDocumentRelay } from "pstdio-sync/relay";
import { applyInlineUpdate } from "./remote-reader";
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
  return { input, envelope, batch, controller };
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
