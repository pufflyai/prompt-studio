import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Cursor, RecordState, Schema, WindowQuery } from "../core/types";
import { LocalOrderer, Replica } from "../engine/replica";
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

  test("a crashed writer releases its OS lock without removing the lock file", async () => {
    const dir = root();
    const module = new URL("./store.ts", import.meta.url).href;
    const child = Bun.spawn(
      [
        process.execPath,
        "-e",
        `import { openStore } from ${JSON.stringify(module)}; openStore({ dir: ${JSON.stringify(dir)}, schema: {} }); console.log('ready'); setInterval(() => {}, 1000);`,
      ],
      { stdout: "pipe", stderr: "pipe" },
    );
    try {
      const reader = child.stdout.getReader();
      const first = await reader.read();
      expect(new TextDecoder().decode(first.value)).toContain("ready");
      reader.releaseLock();
      expect(() => openStore({ dir, schema })).toThrow(/already open/);
    } finally {
      child.kill("SIGKILL");
      await child.exited;
    }
    open(dir).close();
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
    const saves = Array.from({ length: 20 }, (_, index) =>
      r.save([{ id: `ticket:${index}`, kind: "pstdio.planner/ticket", set: { "/title": "x" } }]),
    );
    let settled = false;
    const outcome = r.outcome(saves.at(-1)!.id).then(() => {
      settled = true;
    });
    expect(seen).toEqual([]);
    expect(settled).toBe(false);
    expect(reader.query("SELECT 1 FROM items").get()).toBeNull();
    await store.durable();
    await outcome;
    expect(seen).toEqual(Array(20).fill(true));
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
    expect(() =>
      store.commit({
        puts: [store.get("first")!, { ...store.get("first")!, id: "wrong", kind: "unqualified" }],
        meta: { counter: 999 },
        stagedAdd: [{ owner: "pstdio.planner", operation: "upload", expected: ["abc"] }],
      }),
    ).toThrow();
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

  test("a real commit failure rejects durability and outcomes without publishing live data", async () => {
    const store = open();
    store.idx.db.exec(
      "CREATE TABLE durable_parent (id INTEGER PRIMARY KEY); CREATE TABLE durable_child (parent INTEGER REFERENCES durable_parent(id) DEFERRABLE INITIALLY DEFERRED)",
    );
    const r = replica(store);
    let events = 0;
    r.on(() => events++);
    const save = r.save([{ id: "r", kind: "pstdio.planner/ticket", set: { "/title": "uncommitted" } }]);
    store.idx.db.exec("INSERT INTO durable_child VALUES (123)");
    const durability = store.durable();
    const outcome = r.outcome(save.id);
    const results = await Promise.allSettled([durability, outcome]);
    expect(results.map((result) => result.status)).toEqual(["rejected", "rejected"]);
    for (const result of results) {
      if (result.status === "rejected") expect(result.reason.message).toMatch(/FOREIGN KEY/);
    }
    expect(store.get("r")).toBeUndefined();
    expect(events).toBe(0);
    expect(() => r.save([{ id: "next", kind: "pstdio.planner/ticket", set: { "/title": "refused" } }])).toThrow(
      /FOREIGN KEY/,
    );
  });
});

describe("indexed bounded windows (bug class 6)", () => {
  test("all declared windows use indexes without sorting the collection", () => {
    const store = open();
    const queries: WindowQuery[] = [
      {
        kind: "pstdio.planner/ticket",
        where: { status: "todo" },
        orderBy: "updatedAt",
        desc: true,
        limit: 50,
        count: true,
      },
      { kind: "pstdio.planner/ticket", where: { assignee: "u" }, orderBy: "updatedAt", limit: 50 },
      {
        kind: "pstdio.planner/ticket",
        where: { assignee: "u" },
        orderBy: "updatedAt",
        desc: true,
        limit: 50,
        count: true,
      },
      { kind: "pstdio.planner/ticket", where: { project: "p" }, orderBy: "pos", limit: 50 },
      { kind: "pstdio.planner/ticket", orderBy: "nested.rank", limit: 50 },
      { kind: "pstdio.notes/note", orderBy: "updatedAt", limit: 50 },
      { kind: "pstdio.notes/note", orderBy: "updatedAt", desc: true, limit: 50, count: true },
      {
        kind: "pstdio.planner/ticket",
        where: { status: "todo" },
        orderBy: "updatedAt",
        desc: true,
        limit: 50,
        after: [5, "x"],
      },
      { kind: "pstdio.planner/ticket", orderBy: "nested.rank", limit: 50, after: [null, "a"] },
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
    const items = [
      ["a", null],
      ["b", null],
      ["c", 1],
      ["d", 1],
      ["e", 1],
      ["f", 1],
      ["g", 2],
      ["h", 2],
      ["i", 3],
    ] as const;
    for (const [id, rank] of items) r.save([{ id, kind: "pstdio.planner/ticket", set: { "/nested/rank": rank } }]);
    const query = { kind: "pstdio.planner/ticket", orderBy: "nested.rank", limit: 2, count: true };
    const first = store.query(query);
    expect(first.rows.map((row) => row.id)).toEqual(["a", "b"]);
    expect(first.total).toBe(9);
    expect(first.next).toEqual([null, "b"]);
    expect(store.query({ ...query, after: first.next! }).rows.map((row) => row.id)).toEqual(["c", "d"]);
    const collect = (q: WindowQuery) => {
      let after: Cursor | undefined;
      const ids: string[] = [];
      for (let pageNumber = 0; pageNumber < 20; pageNumber++) {
        const page = store.query({ ...q, after });
        expect(page.rows.length).toBeGreaterThan(0);
        expect(page.total).toBe(9);
        ids.push(...page.rows.map((row) => row.id));
        if (!page.next) return ids;
        after = page.next;
      }
      throw new Error("Cursor did not reach the end of the bounded collection");
    };
    const ascending = items.map(([id]) => id);
    for (const limit of [1, 2, 3]) {
      expect(collect({ ...query, limit })).toEqual(ascending);
      expect(collect({ ...query, limit, desc: true })).toEqual([...ascending].reverse());
    }
    expect(collect({ kind: query.kind, limit: 2, count: true })).toEqual(ascending);
    expect(collect({ kind: query.kind, limit: 2, desc: true, count: true })).toEqual([...ascending].reverse());
  });

  test("NULL-heavy windows seek to the first scalar and preserve scalar ties", () => {
    const store = open();
    const r = replica(store);
    r.save(
      Array.from({ length: 128 }, (_, i) => ({
        id: `null-${i.toString().padStart(3, "0")}`,
        kind: "pstdio.planner/ticket",
        set: { "/status": "todo", "/updatedAt": null },
      })),
    );
    for (const [id, value] of [
      ["false", false],
      ["zero", 0],
      ["number", 1],
      ["text", "a"],
    ] as const)
      r.save([{ id, kind: "pstdio.planner/ticket", set: { "/status": "todo", "/updatedAt": value } }]);
    const query: WindowQuery = {
      kind: "pstdio.planner/ticket",
      where: { status: "todo" },
      orderBy: "updatedAt",
      after: [null, "null-126"],
      limit: 2,
      count: true,
    };
    const first = store.query(query);
    expect(first.rows.map((row) => row.id)).toEqual(["null-127", "false"]);
    expect(first.next).toEqual([false, "false"]);
    expect(first.total).toBe(132);
    const second = store.query({ ...query, after: first.next! });
    expect(second.rows.map((row) => row.id)).toEqual(["zero", "number"]);
    const last = store.query({ ...query, after: second.next! });
    expect(last.rows.map((row) => row.id)).toEqual(["text"]);
    expect(last.next).toBeNull();
    const plans = store.idx.explain(query);
    expect(plans.some((plan) => /USING INDEX .*<expr>>\?/.test(plan))).toBe(true);
    expect(plans.join(" | ")).not.toMatch(/USE TEMP B-TREE|SCAN items(?! USING)/);
  });
});

describe("kind and reference registry", () => {
  test("declarations survive restart and rebuild refs for nested links and assets", async () => {
    const dir = root();
    const store = open(dir);
    const r = replica(store);
    const sha256 = "a".repeat(64);
    r.save([
      {
        id: "r",
        kind: "pstdio.planner/ticket",
        set: {
          "/links/related:target": true,
          "/attachment": { $asset: { sha256, byteLength: 3, mediaType: "text/plain" } },
        },
      },
    ]);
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
    id: "r",
    kind: "pstdio.planner/ticket",
    val: { a: 1 },
    canon: null,
    stamps: { "/a": [4096, "A"], "/removed": [8192, "B"] },
    texts: { "/description": "AAE=" },
    rev: 8192,
    deleted: false,
    vdeleted: false,
  };
  store.commit({ puts: [row] });
  await store.durable();
  expect(store.get("r")).toEqual(row);
});

test("only the latest 10,000 refused or dropped outcomes survive", async () => {
  const store = open();
  store.commit({
    outcomes: Array.from({ length: 10_002 }, (_, index) => ({
      save: `A:${index}`,
      status: "refused",
      detail: { index },
    })),
  });
  store.commit({ outcomes: [{ save: "A:2", status: "refused", detail: { index: "updated" } }] });
  await store.durable();
  expect(store.outcome("A:0")).toBeUndefined();
  expect(store.outcome("A:1")).toBeUndefined();
  expect(store.outcome("A:2")?.detail).toEqual({ index: "updated" });
  expect(store.outcome("A:10001")?.detail).toEqual({ index: 10_001 });
  expect(store.idx.db.query("SELECT count(*) AS n FROM outcomes").get()).toEqual({ n: 10_000 });
});

test("asset staging and its record publication share one durable transaction", async () => {
  const store = open();
  store.commit({ stagedAdd: [{ owner: "pstdio.planner", operation: "upload", expected: ["sha256:abc"] }] });
  const row: RecordState = {
    id: "r",
    kind: "pstdio.planner/ticket",
    val: { title: "ready" },
    canon: null,
    stamps: {},
    texts: {},
    rev: 1,
    deleted: false,
    vdeleted: false,
  };
  store.commit({ puts: [row], stagedRemove: [{ owner: "pstdio.planner", operation: "upload" }] });
  await store.durable();
  expect(store.staged("pstdio.planner", "upload")).toBeUndefined();
  expect(store.get("r")?.val.title).toBe("ready");
});

test("outcome retention counts unique saves and keeps a later update to an older save", async () => {
  const store = open();
  store.commit({
    outcomes: [
      ...Array.from({ length: 10_001 }, (_, index) => ({ save: `A:${index}`, status: "refused", detail: { index } })),
      { save: "A:0", status: "refused", detail: { index: "updated" } },
    ],
  });
  await store.durable();
  expect(store.outcome("A:0")?.detail).toEqual({ index: "updated" });
  expect(store.outcome("A:1")).toBeUndefined();
  expect(store.outcome("A:2")?.detail).toEqual({ index: 2 });
  expect(store.idx.db.query("SELECT count(*) AS n FROM outcomes").get()).toEqual({ n: 10_000 });
});

test("an offline delete survives restart as pending and cannot authorize final cleanup", async () => {
  const dir = root();
  const store = open(dir);
  const r = replica(store);
  const key = { id: "pstdio.planner:ticket", kind: "pstdio.planner/ticket" };
  r.save([{ ...key, set: { "/title": "Pending" } }]);
  r.orderer = null;
  r.save([{ ...key, del: true }]);
  await store.durable();
  expect(store.deletion(key.id)).toBe("pending");
  store.close();
  expect(open(dir).deletion(key.id)).toBe("pending");
});

test("new spaces use 8 KiB pages and existing 4 KiB spaces keep their format and durability", () => {
  const fresh = open();
  expect(fresh.idx.db.query("PRAGMA page_size").get()).toEqual({ page_size: 8192 });
  const dir = root();
  const db = new Database(join(dir, "state.db"), { create: true });
  db.exec(
    "PRAGMA page_size=4096; CREATE TABLE existing (id INTEGER); INSERT INTO existing VALUES(1); PRAGMA journal_mode=WAL",
  );
  db.close();
  const existing = open(dir);
  expect(existing.idx.db.query("PRAGMA page_size").get()).toEqual({ page_size: 4096 });
  expect(existing.idx.db.query("SELECT id FROM existing").get()).toEqual({ id: 1 });
  for (const store of [fresh, existing]) {
    expect(store.idx.db.query("PRAGMA synchronous").get()).toEqual({ synchronous: 2 });
    expect(store.idx.db.query("PRAGMA journal_mode").get()).toEqual({ journal_mode: "wal" });
  }
});

test("varying single-row predicates evicts old statements without losing the index or data", () => {
  const store = open();
  const kind = "pstdio.notes/note";
  replica(store).save([{ id: "a", kind, set: { "/updatedAt": 1 } }]);
  const query = { kind, orderBy: "updatedAt", limit: 1 };
  const page = store.query(query);
  expect(page.rows[0].id).toBe("a");
  for (let i = 0; i < 300; i++) {
    expect(store.query({ kind, where: { id: "a", [`key${i}`]: null }, limit: 1 }).rows).toEqual(page.rows);
  }
  expect(store.query(query)).toEqual(page);
  expect(store.idx.explain(query).join(" ")).toContain("ixk_");
});

test("inspecting a query plan releases the reader before the next count and WAL checkpoint", async () => {
  const store = open();
  const kind = "pstdio.notes/note";
  replica(store).save([{ id: "a", kind, set: { "/updatedAt": 1 } }]);
  await store.durable();
  store.idx.explain({ kind, limit: 10 });
  expect(store.countMatching({ kind, groupBy: "updatedAt" })).toEqual({ "1": 1 });
  store.checkpoint();
});
