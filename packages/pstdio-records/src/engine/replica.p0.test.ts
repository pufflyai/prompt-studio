import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bucketOf } from "../core/ids";
import { textEdit } from "../core/text";
import { type Change, type JsonObject, type OrderedBatch, pos, type Save, type Schema } from "../core/types";
import { openStore, type Store } from "../store/store";
import { BUCKETS } from "../store/types";
import { LocalOrderer, Replica } from "./replica";

const schema: Schema = { "test/item": { text: ["/body", "/nested/text"] } };
const roots: string[] = [];
const stores: Store[] = [];
const open = (dir?: string, device = "A", options: Partial<ConstructorParameters<typeof Replica>[0]> = {}) => {
  if (!dir) {
    dir = mkdtempSync(join(tmpdir(), "records-replica-"));
    roots.push(dir);
  }
  const store = openStore({ dir, schema });
  stores.push(store);
  return new Replica({ store, device, schema, ...options });
};
const batch = (seq: number, device: string, changes: Change[], extra: Partial<Save> = {}, counter = seq) =>
  ({
    seq,
    device,
    counter,
    saves: [{ id: `${device}:${counter}`, device, base: 0, at: 0, changes, ...extra }],
  }) satisfies OrderedBatch;
const edit = (id: string, set: Change["set"]) => ({ id, kind: "test/item", set }) satisfies Change;
const allBuckets = Array.from({ length: BUCKETS }, (_, bucket) => bucket);
afterEach(() => {
  for (const store of stores.splice(0)) store.close();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

test("unknown and evicted outcomes never imply success, including invented no-op IDs", async () => {
  const r = open();
  expect(await r.outcome("A:unknown")).toBeUndefined();
  expect(await r.outcome("invented:noop")).toBeUndefined();
  expect(await r.outcome("A:noop")).toBeUndefined();
  r.orderer = new LocalOrderer();
  r.save([edit("r", { "/value": 1 })]);
  const noop = r.save([edit("r", { "/value": 1 })]);
  expect(await r.outcome(noop.id)).toEqual({ status: "synced" });
  r.store.commit({
    outcomes: Array.from({ length: 10_001 }, (_, index) => ({
      save: `old:${index}`,
      status: "refused",
      detail: { status: "refused" },
    })),
  });
  await r.store.durable();
  expect(await r.outcome("old:0")).toBeUndefined();
  expect(await r.outcome("old:10000")).toEqual({ status: "refused" });
});

test("adopting a summarized own save settles its unknown outcome without fabricating success", async () => {
  const r = open();
  const save = r.save([edit("r", { "/title": "draft" })]);
  r.store.commit({ pendingAssign: { ids: [save.id], counter: 1 } });
  // Reload the durable assigned queue as a restart would before state adoption.
  await r.store.durable();
  const dir = r.store.opts.dir!;
  r.store.close();
  const restarted = open(dir);
  const outcome = restarted.outcome(save.id);
  restarted.adopt({
    buckets: allBuckets,
    records: [],
    upToSeq: 5,
    upToPos: pos(5, 0),
    epoch: 1,
    manifest: "state",
    pages: {},
    devices: { A: 1 },
  });
  expect(await outcome).toBeUndefined();
  expect(await restarted.outcome(save.id)).toBeUndefined();
});

test("state adoption clears covered quarantines and a re-founded epoch clears all old positions", async () => {
  const r = open();
  r.store.commit({ meta: { epoch: 1, appliedSeq: 10, appliedPos: pos(10, 0), quarantined: [3, 12] } });
  r.adopt({
    buckets: allBuckets,
    records: [],
    upToSeq: 10,
    upToPos: pos(10, 0),
    epoch: 1,
    manifest: "same-epoch",
    pages: {},
    devices: {},
  });
  expect(r.meta().quarantined).toEqual([12]);
  r.adopt({
    buckets: allBuckets,
    records: [],
    upToSeq: 0,
    upToPos: 0,
    epoch: 2,
    manifest: "new-epoch",
    pages: {},
    devices: {},
    refound: true,
  });
  await r.store.durable();
  expect(r.meta().quarantined).toEqual([]);
});

describe("ordered merge and durable outcomes", () => {
  test("a conditional group refuses every record and text update together", async () => {
    const r = open(undefined, "B");
    r.applyBatches([batch(1, "A", [edit("r", { "/title": "base" })])]);
    const save = r.save(
      [
        edit("r", { "/title": "draft" }),
        { id: "other", kind: "test/item", text: { "/body": textEdit(undefined, "draft text") } },
      ],
      { conditional: true },
    );
    r.applyBatches([batch(2, "A", [edit("r", { "/title": "newer" })], { base: pos(1, 0) })]);
    r.applyBatches([{ seq: 3, device: "B", counter: 1, saves: [save] }]);
    expect(await r.outcome(save.id)).toMatchObject({ status: "refused", conflicts: [{ id: "r", path: "/title" }] });
    expect(r.store.get("r")?.val.title).toBe("newer");
    expect(r.store.get("other")?.vdeleted).toBe(true);
    const dir = r.store.opts.dir!;
    r.store.close();
    const restarted = open(dir, "B");
    expect(await restarted.outcome(save.id)).toMatchObject({ status: "refused", save: { changes: save.changes } });
  });

  test("partly dropped paths are retained with the original draft across restart", async () => {
    const r = open(undefined, "B");
    r.applyBatches([batch(1, "A", [edit("r", { "/title": "base" })])]);
    const save = r.save([edit("r", { "/title": "draft", "/kept": true })]);
    r.applyBatches([
      batch(2, "A", [edit("r", { "/title": "newer" })], { base: pos(1, 0) }),
      { seq: 3, device: "B", counter: 1, saves: [save] },
    ]);
    const [one, two] = await Promise.all([r.outcome(save.id), r.outcome(save.id)]);
    expect(one).toEqual(two);
    expect(one?.dropped).toEqual([{ id: "r", path: "/title" }]);
    expect(r.store.get("r")?.val).toEqual({ title: "newer", kept: true });
    const dir = r.store.opts.dir!;
    r.store.close();
    expect((await open(dir, "B").outcome(save.id))?.dropped).toEqual(one?.dropped);
  });

  test("duplicate counters after relay pruning advance sequence without replay or events", async () => {
    const r = open();
    r.applyBatches([batch(1, "B", [edit("r", { "/value": 1 })], {}, 1)]);
    await r.store.durable();
    let events = 0;
    r.on(() => events++);
    r.applyBatches([batch(2, "B", [edit("r", { "/value": 99 })], { base: pos(1, 0) }, 1)]);
    await r.store.durable();
    expect(r.store.get("r")?.val.value).toBe(1);
    expect(r.meta().appliedSeq).toBe(2);
    expect(r.meta().appliedPos).toBe(pos(2, 0));
    expect(r.meta().devices.B).toBe(1);
    expect(events).toBe(0);
  });

  test("pending creates stay out of latest-state pages until ordered", () => {
    const r = open();
    const save = r.save([edit("new", { "/title": "local" })]);
    const bucket = bucketOf("new", BUCKETS);
    expect(r.pageRecords(bucket)).toEqual([]);
    r.applyBatches([{ seq: 1, device: "A", counter: 1, saves: [save] }]);
    expect(r.pageRecords(bucket)[0].val.title).toBe("local");
  });

  test("nested declared text is edited from its merged visible state", async () => {
    const r = open();
    r.orderer = new LocalOrderer();
    r.saveValue("r", "test/item", { nested: { text: "hello" } });
    r.saveValue("r", "test/item", { nested: { text: "hello world" } });
    await r.store.durable();
    expect(r.store.get("r")?.val).toEqual({ nested: { text: "hello world" } });
    expect(() => r.save([edit("r", { "/nested/text": "bypass" })])).toThrow(/text update/);
    expect(() => r.save([{ id: "r", kind: "test/item", text: { "/undeclared": textEdit(undefined, "no") } }])).toThrow(
      /Undeclared/,
    );
  });

  test("several edits to one record replay once in their original order", () => {
    const r = open();
    r.orderer = new LocalOrderer();
    r.save([edit("r", { "/value": 1 })]);
    r.orderer = null;
    const saved = r.save([edit("r", { "/value": 2 }), edit("r", { "/value": 1 })]);
    expect(r.store.get("r")?.val.value).toBe(1);
    saved.changes[0].set!["/value"] = 999;
    r.applyBatches([{ seq: 2, device: "A", counter: 2, saves: r.store.pending().map((entry) => entry.save) }]);
    expect(r.store.get("r")?.val.value).toBe(1);
  });

  test.each([
    "set",
    "unset",
  ])("folding a nested %s preserves object siblings through restart and ordering", async (op) => {
    const replica = open(undefined, "A", { foldThreshold: 1 });
    const first = replica.save([edit("r", { "/a": { b: 1, c: 2 } })]);
    const second = replica.save([
      op === "set" ? edit("r", { "/a/b": 3 }) : { id: "r", kind: "test/item", unset: ["/a/b"] },
    ]);
    const expected: JsonObject = op === "set" ? { a: { b: 3, c: 2 } } : { a: { c: 2 } };
    await replica.store.durable();
    const dir = replica.store.opts.dir!;
    replica.store.close();
    const restored = open(dir);
    const saves = restored.store.pending().map((entry) => entry.save);
    restored.applyBatches([{ seq: 1, device: "A", counter: 1, saves }]);
    expect(restored.store.get("r")?.val).toEqual(expected);
    expect((await restored.outcome(first.id))?.status).toBe("synced");
    expect((await restored.outcome(second.id))?.status).toBe("synced");
  });

  for (const [op, patch, value] of [
    ["set", edit("r", { "/nested/text": "new" }), { nested: { text: "new" } }],
    ["unset", { id: "r", kind: "test/item", unset: ["/nested/text"] }, {}],
    ["parent", edit("r", { "/nested": "new" }), { nested: "new" }],
    ["child", edit("r", { "/nested/text/title": "new" }), { nested: { text: { title: "new" } } }],
  ] satisfies [string, Change, JsonObject][]) {
    test(`folding after a text declaration is removed preserves a later plain ${op} through restart and ordering`, async () => {
      const replica = open(undefined, "A", { foldThreshold: 1 });
      const first = replica.saveValue("r", "test/item", { nested: { text: "draft" }, kept: true })!;
      replica.store.registerKinds({ "test/item": {} });
      const second = replica.save([patch]);
      const expected = { ...value, kept: true };
      expect(replica.store.get("r")?.val).toEqual(expected);
      await replica.store.durable();
      const dir = replica.store.opts.dir!;
      replica.store.close();
      const restored = open(dir);
      restored.store.registerKinds({ "test/item": {} });
      const saves = restored.store.pending().map((entry) => entry.save);
      restored.applyBatches([{ seq: 1, device: "A", counter: 1, saves }]);
      expect(restored.store.get("r")?.val).toEqual(expected);
      expect((await restored.outcome(first.id))?.status).toBe("synced");
      expect((await restored.outcome(second.id))?.status).toBe("synced");
    });
  }

  for (const child of ["set", "unset"]) {
    test.each(["set", "unset"])(`folding keeps a child ${child} when a later parent %s conflicts`, async (parent) => {
      const r = open(undefined, "A", { foldThreshold: 1 });
      r.applyBatches([batch(1, "B", [edit("r", { "/a/b": 0 })])]);
      const first = r.save([
        child === "set" ? edit("r", { "/a/b": 1 }) : { id: "r", kind: "test/item", unset: ["/a/b"] },
      ]);
      const second = r.save([
        parent === "set" ? edit("r", { "/a": 2 }) : { id: "r", kind: "test/item", unset: ["/a"] },
      ]);
      r.applyBatches([batch(2, "B", [edit("r", { "/a/c": 3 })])]);
      r.applyBatches([{ seq: 3, device: "A", counter: 1, saves: r.store.pending().map((entry) => entry.save) }]);
      expect(r.store.get("r")?.val).toEqual({ a: child === "set" ? { b: 1, c: 3 } : { c: 3 } });
      expect(await r.outcome(first.id)).toEqual({ status: "synced" });
      expect((await r.outcome(second.id))?.dropped).toEqual([{ id: "r", path: "/a" }]);
    });
  }

  test("folding retains a child unset within a change whose parent replacement conflicts", async () => {
    const r = open(undefined, "A", { foldThreshold: 1 });
    r.applyBatches([batch(1, "B", [edit("r", { "/a/b": 0 })])]);
    const first = r.save([{ ...edit("r", { "/a": 2 }), unset: ["/a/b"] }]);
    r.save([edit("r", { "/other": 1 })]);
    r.applyBatches([batch(2, "B", [edit("r", { "/a/c": 3 })])]);
    r.applyBatches([{ seq: 3, device: "A", counter: 1, saves: r.store.pending().map((entry) => entry.save) }]);
    expect(r.store.get("r")?.val).toEqual({ a: { c: 3 }, other: 1 });
    expect((await r.outcome(first.id))?.dropped).toEqual([{ id: "r", path: "/a" }]);
  });

  test("folding keeps the accepted write before a same-field edit at an older base", async () => {
    const r = open(undefined, "A", { foldThreshold: 1 });
    r.applyBatches([batch(1, "B", [edit("r", { "/a": 0 })])]);
    const first = r.save([edit("r", { "/a": 1 })]);
    const second = r.save([edit("r", { "/a": 2 })], { base: 0 });
    r.applyBatches([{ seq: 2, device: "A", counter: 1, saves: r.store.pending().map((entry) => entry.save) }]);
    expect(r.store.get("r")?.val).toEqual({ a: 2 });
    expect(await r.outcome(first.id)).toEqual({ status: "synced" });
    expect(await r.outcome(second.id)).toEqual({ status: "synced" });
  });

  test("folded source outcomes wait for ordering and retain dropped edits durably", async () => {
    const r = open(undefined, "A", { foldThreshold: 1 });
    const first = r.save([edit("r", { "/title": "one" })]);
    let settled = false;
    const one = r.outcome(first.id).then((outcome) => {
      settled = true;
      return outcome;
    });
    const second = r.save([edit("r", { "/title": "two" })]);
    expect(r.pendingCount()).toBe(1);
    await r.store.durable();
    expect(settled).toBe(false);
    r.applyBatches([batch(1, "B", [edit("r", { "/title": "remote" })])]);
    r.applyBatches([{ seq: 2, device: "A", counter: 1, saves: r.store.pending().map((entry) => entry.save) }]);
    expect((await one)?.dropped).toEqual([{ id: "r", path: "/title" }]);
    expect((await r.outcome(second.id))?.dropped).toEqual([{ id: "r", path: "/title" }]);
    const dir = r.store.opts.dir!;
    r.store.close();
    expect((await open(dir).outcome(first.id))?.dropped).toEqual([{ id: "r", path: "/title" }]);
  });
});

describe("joining an existing stream without losing local edits", () => {
  test("joining replays only the text graphs that still match their canonical fields", async () => {
    const replica = open();
    const retained = textEdit(undefined, "current", 1);
    // A previous schema stored these two plain fields as collaborative text.
    replica.applyBatches([
      batch(1, "B", [
        {
          id: "r",
          kind: "test/item",
          text: {
            "/body": retained,
            "/title": textEdit(undefined, "old", 2),
            "/removed": textEdit(undefined, "gone", 3),
          },
        },
      ]),
    ]);
    replica.applyBatches([batch(2, "B", [{ ...edit("r", { "/title": "replacement" }), unset: ["/removed"] }])]);
    const expected = { body: "current", title: "replacement" };
    expect(replica.store.get("r")?.val).toEqual(expected);
    replica.prepareJoin();
    await replica.store.durable();
    expect(replica.store.get("r")?.val).toEqual(expected);
    const dir = replica.store.opts.dir!;
    replica.store.close();
    const restored = open(dir);
    const saves = restored.store.pending().map((entry) => entry.save);
    expect(saves[0]?.changes[0].set).toEqual({ "/title": "replacement" });
    expect(saves[0]?.changes[0].text).toEqual({ "/body": retained });
    restored.applyBatches([{ seq: 1, device: "A", counter: 1, saves }]);
    expect(restored.store.get("r")?.val).toEqual(expected);
  });

  test("pending changes survive preparation, restart, adoption and final ordered conflict", async () => {
    const r = open(undefined, "A");
    r.orderer = new LocalOrderer();
    r.save([edit("r", { "/title": "local base", "/local": true })]);
    r.orderer = null;
    const draft = r.save([edit("r", { "/title": "unsent draft", "/draft": true })]);
    r.prepareJoin();
    await r.store.durable();
    expect(r.store.get("r")?.val.title).toBe("unsent draft");
    const dir = r.store.opts.dir!;
    r.store.close();
    const restarted = open(dir, "A");
    expect(restarted.pendingCount()).toBe(2);
    restarted.adopt({
      buckets: allBuckets,
      records: [
        {
          id: "r",
          kind: "test/item",
          val: { title: "remote newer" },
          stamps: { "/title": [pos(5, 0), "B"] },
          rev: pos(5, 0),
          deleted: false,
        },
      ],
      upToSeq: 5,
      upToPos: pos(5, 0),
      epoch: 1,
      manifest: "state",
      pages: {},
      devices: { B: 1 },
    });
    expect(restarted.store.get("r")?.val).toEqual({ title: "unsent draft", local: true, draft: true });
    const queued = restarted.store.pending().map((entry) => entry.save);
    expect(queued.every((save) => save.base === 0)).toBe(true);
    restarted.applyBatches([{ seq: 6, device: "A", counter: 1, saves: queued }]);
    expect((await restarted.outcome(draft.id))?.dropped).toEqual([{ id: "r", path: "/title" }]);
    expect(restarted.store.get("r")?.val).toEqual({ title: "remote newer", local: true, draft: true });
  });

  test("repeating preparation preserves the same durable queue", async () => {
    const r = open();
    r.save([edit("r", { "/value": "pending" })]);
    r.prepareJoin();
    const before = r.store.pending();
    r.prepareJoin();
    await r.store.durable();
    expect(r.store.pending()).toEqual(before);
    expect(r.store.get("r")?.val.value).toBe("pending");
  });
});

test("only one upload is in flight and assignment is durable before push", async () => {
  const r = open(undefined, "A", { maxBatchSaves: 1 });
  const pushed: { counter: number; saves: Save[] }[] = [];
  r.orderer = {
    push: (counter, saves) => {
      pushed.push({ counter, saves });
    },
  };
  r.online = true;
  r.save([edit("a", { "/a": 1 })]);
  r.save([edit("b", { "/b": 2 })]);
  await r.store.durable();
  await r.store.durable();
  await Promise.resolve();
  expect(pushed).toHaveLength(1);
  expect(r.store.pending()[0].batch).toBe(1);
  r.applyBatches([{ seq: 1, device: "A", ...pushed[0] }]);
  await r.store.durable();
  await r.store.durable();
  await Promise.resolve();
  expect(pushed).toHaveLength(2);
  expect(pushed[1].counter).toBe(2);
});

test("batch assignment bounds serialized saves while preserving an atomic save", async () => {
  const r = open();
  r.orderer = { push() {} };
  for (let index = 0; index < 21; index++) r.save([edit(`r${index}`, { "/value": "x".repeat(200 * 1024) })]);
  r.online = true;
  r.flush();
  await r.store.durable();
  const assigned = r.store.pending().filter((entry) => entry.batch !== null);
  expect(assigned.length).toBeGreaterThan(0);
  expect(assigned.length).toBeLessThan(21);
  expect(Buffer.byteLength(JSON.stringify(assigned.map((entry) => entry.save)))).toBeLessThanOrEqual(4 * 1024 * 1024);
});
