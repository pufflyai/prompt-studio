import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Change, Schema } from "../core/types";
import { openStore, type Store } from "../store/store";
import { BUCKETS } from "../store/types";
import { LocalOrderer, Replica } from "./replica";

const schema: Schema = { "test/item": {} };
const roots: string[] = [];
const stores: Store[] = [];
const open = (dir?: string, local = false) => {
  if (!dir) {
    dir = mkdtempSync(join(tmpdir(), "records-admission-"));
    roots.push(dir);
  }
  const store = openStore({ dir, schema });
  stores.push(store);
  const replica = new Replica({ store, device: "A", schema });
  if (local) replica.orderer = new LocalOrderer();
  return replica;
};
const edit: Change = { id: "record", kind: "test/item", set: { "/title": "Saved" } };
afterEach(() => {
  for (const store of stores.splice(0)) store.close();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

test("caller operation identity and admission result survive an offline store reopen", async () => {
  const first = open();
  const save = first.save([edit], {
    id: "operation:one",
    admission: { fingerprint: "original-request", result: { ids: ["record"] } },
  });
  expect(save.id).toBe("operation:one");
  await first.store.durable();
  const dir = first.store.opts.dir!;
  first.store.close();
  const second = open(dir);
  expect(second.admission(save.id)).toEqual({ fingerprint: "original-request", result: { ids: ["record"] } });
  expect(second.pendingCount()).toBe(1);
  expect(() => second.save([edit], { id: save.id, admission: { fingerprint: "changed-request" } })).toThrow(
    "operation_id_reused",
  );
  expect(second.pendingCount()).toBe(1);
});

test("clean ordered receipts and known no-op receipts remain durable without retaining a draft", async () => {
  const first = open(undefined, true);
  const save = first.save([edit], { id: "operation:create", admission: { fingerprint: "create" } });
  const noop = first.save([edit], { id: "operation:noop", admission: { fingerprint: "noop" } });
  await first.store.durable();
  const dir = first.store.opts.dir!;
  first.store.close();
  const second = open(dir, true);
  expect(await second.outcome(save.id)).toMatchObject({ status: "synced" });
  expect(await second.outcome(noop.id)).toMatchObject({ status: "synced" });
  expect(second.admission(save.id)).toEqual({ fingerprint: "create" });
  expect(second.admission(noop.id)).toEqual({ fingerprint: "noop" });
  expect(second.store.outcome(save.id)?.detail).not.toHaveProperty("save");
  expect(await second.outcome("never-authored")).toBeUndefined();
});

test("remote settlement preserves local admission data and terminal history cannot evict pending admission", async () => {
  const replica = open();
  const pending = replica.save([edit], {
    id: "operation:pending",
    admission: { fingerprint: "pending", result: ["record"] },
  });
  replica.store.commit({
    outcomes: Array.from({ length: 10_001 }, (_, index) => ({
      save: `old:${index}`,
      status: "refused",
      detail: { status: "refused" },
    })),
  });
  await replica.store.durable();
  expect(replica.admission(pending.id)).toEqual({ fingerprint: "pending", result: ["record"] });
  expect(await replica.outcome("old:0")).toBeUndefined();
  replica.applyBatches([{ seq: 1, device: "A", counter: 1, saves: [pending] }]);
  await replica.store.durable();
  expect(replica.admission(pending.id)).toEqual({ fingerprint: "pending", result: ["record"] });
  expect(await replica.outcome(pending.id)).toMatchObject({ status: "synced" });
  expect(replica.pendingCount()).toBe(0);
});

test("folded operation aliases retain their own admission and clean ordered result across restart", async () => {
  const replica = open();
  Object.assign(replica.opts, { foldThreshold: 2 });
  const ids = Array.from({ length: 4 }, (_, n) => {
    const id = `operation:${n}`;
    replica.save([{ ...edit, set: { "/title": `value${n}` } }], {
      id,
      admission: { fingerprint: `fingerprint${n}` },
    });
    return id;
  });
  expect(replica.pendingCount()).toBeLessThan(ids.length);
  replica.applyBatches([
    { seq: 1, device: "A", counter: 1, saves: replica.store.pending().map((entry) => entry.save) },
  ]);
  await replica.store.durable();
  const dir = replica.store.opts.dir!;
  replica.store.close();
  const reopened = open(dir);
  for (const [n, id] of ids.entries()) {
    expect(reopened.admission(id)).toEqual({ fingerprint: `fingerprint${n}` });
    expect(await reopened.outcome(id)).toMatchObject({ status: "synced" });
  }
});

test("summarized unknown operation retains its admission and recovery draft without a fabricated result", async () => {
  const replica = open();
  const save = replica.save([edit], { id: "operation:unknown", admission: { fingerprint: "original" } });
  replica.store.commit({ pendingAssign: { ids: [save.id], counter: 1 } });
  await replica.store.durable();
  const dir = replica.store.opts.dir!;
  replica.store.close();
  const restarted = open(dir);
  restarted.adopt({
    buckets: Array.from({ length: BUCKETS }, (_, n) => n),
    records: [],
    upToSeq: 5,
    upToPos: 5 * 4096,
    epoch: 1,
    manifest: "state",
    pages: {},
    devices: { A: 1 },
  });
  await restarted.store.durable();
  expect(restarted.admission(save.id)).toEqual({ fingerprint: "original" });
  expect(await restarted.outcome(save.id)).toBeUndefined();
  expect(restarted.store.outcome(save.id)?.detail).toMatchObject({ status: "unconfirmed", save });
  expect(restarted.pendingCount()).toBe(0);
});
