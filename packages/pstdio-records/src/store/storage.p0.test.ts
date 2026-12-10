import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalOrderer, Replica } from "../engine/replica";
import type { RecordState, Schema } from "../core/types";
import { openStore, type Store } from "./store";

const schema: Schema = {
  "pstdio.planner/ticket": {
    indexes: [["status", "updatedAt"], ["assignee", "updatedAt"], ["project", "pos"], ["nested.rank"]],
    text: ["/description"],
    refs: "links",
  },
  "pstdio.notes/note": { indexes: [["updatedAt"]] },
};
const roots: string[] = [];
const stores: Store[] = [];
const root = () => {
  const dir = mkdtempSync(join(tmpdir(), "records-"));
  roots.push(dir);
  return dir;
};
const open = (dir = root(), options: Partial<Parameters<typeof openStore>[0]> = {}) => {
  const store = openStore({ dir, schema, ...options });
  stores.push(store);
  return store;
};
const replica = (store = open(), device = "A") => {
  const r = new Replica({ store, device, schema });
  r.orderer = new LocalOrderer();
  return r;
};
afterEach(() => {
  for (const store of stores.splice(0)) store.close();
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("one writer per SQLite file (bug class 4)", () => {
  test("refuses a second opener, including path aliases, until close", () => {
    const dir = root();
    const first = open(dir);
    expect(() => openStore({ dir, schema })).toThrow(/already open/);
    const alias = join(root(), "alias");
    symlinkSync(dir, alias);
    expect(() => openStore({ dir: alias, schema })).toThrow(/already open/);
    first.close();
    open(dir).close();
  });

  test("independent space files in one directory can open together", () => {
    const dir = root();
    open(dir, { path: join(dir, "project.db") });
    open(dir, { path: join(dir, "private-user.db") });
  });
});

describe("durability and commit boundary (bug class 8)", () => {
  test("WAL and FULL are enabled, and group commit is the default", () => {
    const store = open();
    expect(store.opts.groupCommit).toBe(true);
    expect(store.idx.db.query("PRAGMA journal_mode").get()).toEqual({ journal_mode: "wal" });
    expect(store.idx.db.query("PRAGMA synchronous").get()).toEqual({ synchronous: 2 });
  });

  test("live events and ordered outcomes follow durable commits", async () => {
    const store = open();
    const r = replica(store);
    const reader = new Database(store.path, { readonly: true });
    const seen: boolean[] = [];
    r.on((e) => {
      for (const id of e.ids) seen.push(!!reader.query("SELECT 1 FROM items WHERE id = ?").get(id));
    });
    const save = r.save([{ id: "ticket:1", kind: "pstdio.planner/ticket", set: { "/title": "x" } }]);
    let settled = false;
    const outcome = r.outcome(save.id).then(() => { settled = true; });
    expect(seen).toEqual([]);
    expect(settled).toBe(false);
    expect(reader.query("SELECT 1 FROM items").get()).toBeNull();
    await store.durable();
    await outcome;
    expect(seen).toEqual([true]);
    reader.close();
  });

  test("reopening retains canonical data, nested values, pending saves and declarations", async () => {
    const dir = root();
    const store = open(dir);
    const r = replica(store);
    r.save([{ id: "existing-address", kind: "pstdio.planner/ticket", set: { "/nested/rank": 3 } }]);
    r.orderer = null;
    const pending = r.save([{ id: "existing-address", kind: "pstdio.planner/ticket", set: { "/title": "offline" } }]);
    await store.durable();
    store.close();
    const reopened = open(dir, { schema: {} });
    expect(reopened.get("existing-address")?.val).toEqual({ nested: { rank: 3 }, title: "offline" });
    expect(reopened.get("existing-address")?.canon).toEqual({ nested: { rank: 3 } });
    expect(reopened.pending()[0].save).toEqual(pending);
    expect(reopened.kinds()).toEqual(schema);
  });

  test("a failed commit rolls back records, metadata and staging together", async () => {
    const store = open();
    const r = replica(store);
    r.save([{ id: "first", kind: "pstdio.planner/ticket", set: { "/title": "kept" } }]);
    const before = store.meta();
    expect(() => store.commit({
      puts: [store.get("first")!, { ...store.get("first")!, id: "wrong", kind: "unqualified" }],
      meta: { counter: 999 },
      stagedAdd: [{ owner: "pstdio.planner", operation: "upload", expected: ["abc"] }],
    })).toThrow();
    expect(store.meta()).toEqual(before);
    expect(store.get("wrong")).toBeUndefined();
    expect(store.staged("pstdio.planner", "upload")).toBeUndefined();
    await store.durable();
    expect(store.get("first")?.val.title).toBe("kept");
  });

  test("identical writes create no pending save or event", async () => {
    const store = open();
    const r = replica(store);
    r.save([{ id: "r", kind: "pstdio.planner/ticket", set: { "/title": "same" } }]);
    await store.durable();
    let events = 0;
    r.on(() => events++);
    const save = r.save([{ id: "r", kind: "pstdio.planner/ticket", set: { "/title": "same" } }]);
    await store.durable();
    expect(save.id).toBe("A:noop");
    expect(r.pendingCount()).toBe(0);
    expect(events).toBe(0);
  });
});

describe("indexed bounded windows (bug class 6)", () => {
  test("all declared windows use indexes without sorting the collection", () => {
    const store = open();
    const queries = [
      { kind: "pstdio.planner/ticket", where: { status: "todo" }, orderBy: "updatedAt", desc: true, limit: 50, count: true },
      { kind: "pstdio.planner/ticket", where: { assignee: "u" }, orderBy: "updatedAt", limit: 50 },
      { kind: "pstdio.planner/ticket", where: { project: "p" }, orderBy: "pos", limit: 50 },
      { kind: "pstdio.planner/ticket", orderBy: "nested.rank", limit: 50 },
      { kind: "pstdio.notes/note", orderBy: "updatedAt", limit: 50 },
    ];
    for (const q of queries) {
      const plans = store.idx.explain(q).join(" | ");
      expect(plans).toMatch(/USING INDEX/);
      expect(plans).not.toMatch(/USE TEMP B-TREE|SCAN items(?! USING)/);
    }
  });

  test("seek handles equal values, nested fields, nulls and descending order", () => {
    const store = open();
    const r = replica(store);
    for (const [id, rank] of [["a", null], ["b", 1], ["c", 1], ["d", 2]] as const) {
      r.save([{ id, kind: "pstdio.planner/ticket", set: { "/nested/rank": rank } }]);
    }
    const q = { kind: "pstdio.planner/ticket", orderBy: "nested.rank", limit: 2, count: true };
    const first = store.query(q);
    expect(first.rows.map((v) => v.id)).toEqual(["a", "b"]);
    expect(first.total).toBe(4);
    expect(first.next).toEqual([1, "b"]);
    expect(store.query({ ...q, after: first.next! }).rows.map((v) => v.id)).toEqual(["c", "d"]);
    expect(store.query({ ...q, after: [null, "a"] }).rows.map((v) => v.id)).toEqual(["b", "c"]);
    const desc = store.query({ ...q, desc: true, limit: 3 });
    expect(desc.rows.map((v) => v.id)).toEqual(["d", "c", "b"]);
    expect(store.query({ ...q, desc: true, after: desc.next! }).rows.map((v) => v.id)).toEqual(["a"]);
  });
});

describe("kind and reference registry", () => {
  test("declarations survive restart and rebuild refs for nested links and assets", async () => {
    const dir = root();
    const store = open(dir);
    const r = replica(store);
    const sha256 = "a".repeat(64);
    r.save([{ id: "r", kind: "pstdio.planner/ticket", set: {
      "/links/related:target": true,
      "/attachment": { $asset: { sha256, byteLength: 3, mediaType: "text/plain" } },
    } }]);
    expect(store.refs("r", "out")).toEqual([
      { src: "r", role: "asset", dst: `sha256:${sha256}` },
      { src: "r", role: "related", dst: "target" },
    ]);
    r.save([{ id: "r", kind: "pstdio.planner/ticket", del: true }]);
    expect(store.refs("target", "in")).toEqual([]);
    await store.durable();
    store.close();
    expect(open(dir).refs("r", "out")).toEqual([]);
  });

  test("changing a declaration replaces its indexes and rebuilds reference paths", async () => {
    const store = open();
    const r = replica(store);
    r.save([{ id: "r", kind: "pstdio.planner/ticket", set: { "/nested/links/parent:p": true } }]);
    await store.durable();
    store.registerKinds({ "pstdio.planner/ticket": { indexes: [["nested.rank"]], refs: "nested.links" } });
    expect(store.refs("p", "in")).toEqual([{ src: "r", role: "parent", dst: "p" }]);
    expect(() => r.save([{ id: "r", kind: "pstdio.notes/note", set: { "/x": 1 } }])).toThrow(/kind/);
    expect(() => r.save([{ id: "other", kind: "ticket", set: { "/x": 1 } }])).toThrow(/qualified/);
  });
});

test("compressed stamps and text survive storage exactly", async () => {
  const store = open();
  const row: RecordState = {
    id: "r", kind: "pstdio.planner/ticket", val: { a: 1 }, canon: null,
    stamps: { "/a": [4096, "A"], "/removed": [8192, "B"] }, texts: { "/description": "AAE=" },
    rev: 8192, deleted: false, vdeleted: false,
  };
  store.commit({ puts: [row] });
  await store.durable();
  expect(store.get("r")).toEqual(row);
});
