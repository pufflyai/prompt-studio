import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RecordState } from "../core/types";
import { countPlan } from "./count";
import { explainQuery } from "./query";
import { openStore } from "./store";

const row = (id: string, title: string) =>
  ({
    id,
    kind: "example/item",
    val: { title },
    canon: null,
    stamps: {},
    rev: 0,
    deleted: false,
    vdeleted: false,
  }) satisfies RecordState;

for (const groupCommit of [true, false]) {
  test(`commit observations use the previous value and skip rolled back writes (group=${groupCommit})`, async () => {
    const seen: unknown[] = [];
    const store = openStore({
      path: ":memory:",
      schema: { "example/item": {} },
      groupCommit,
      prepareNotification(read, puts) {
        const previous = read.get("kept")?.val.title;
        const title = puts[0]?.val.title;
        return () => {
          seen.push([previous, title]);
        };
      },
    });
    try {
      store.commit({ puts: [row("kept", "first")] });
      expect(() =>
        store.commit({ puts: [row("kept", "rolled back"), { ...row("invalid", "bad"), kind: "unqualified" }] }),
      ).toThrow();
      store.plan("reset", () => ({ batch: { puts: [row("kept", "second")] }, value: undefined }));
      expect(seen).toEqual([]);
      await store.durable();
      expect(seen).toEqual([
        [undefined, "first"],
        ["first", "second"],
      ]);
    } finally {
      store.close();
    }
  });

  test(`Store planning commits its read-dependent records and metadata together (group=${groupCommit})`, async () => {
    const root = mkdtempSync(join(tmpdir(), "records-plan-"));
    const store = openStore({ path: join(root, "state.db"), schema: { "example/item": {} }, groupCommit });
    const reader = new Database(store.path, { readonly: true });
    try {
      store.commit({ puts: [row("source", "before")] });
      await store.durable();
      const previous = store.plan("commit", (read) => {
        const before = read.get("source")!;
        expect(Object.isFrozen(read)).toBe(true);
        return {
          batch: {
            puts: [row("source", `${String(before.val.title)}-after`)],
            meta: { counter: read.meta().counter + 1 },
            stagedAdd: [{ owner: "native-reference", operation: "pin", expected: ["immutable-checksum"] }],
          },
          value: before.val.title,
        };
      });
      expect(previous).toBe("before");
      expect(store.get("source")?.val.title).toBe("before-after");
      expect(store.meta().counter).toBe(1);
      if (groupCommit)
        expect(reader.query<{ val: string }, []>("SELECT val FROM items WHERE id = 'source'").get()?.val).toBe(
          '{"title":"before"}',
        );
      await store.durable();
      expect(reader.query<{ val: string }, []>("SELECT val FROM items WHERE id = 'source'").get()?.val).toBe(
        '{"title":"before-after"}',
      );
      expect(store.staged("native-reference", "pin")?.expected).toEqual(["immutable-checksum"]);
    } finally {
      reader.close();
      store.close();
      rmSync(root, { recursive: true, force: true });
    }
  });

  test(`failed planning and failed SQL leave earlier same-tick work intact (group=${groupCommit})`, async () => {
    const store = openStore({ path: ":memory:", schema: { "example/item": {} }, groupCommit });
    const failure = new Error("planning unavailable");
    try {
      store.commit({ puts: [row("kept", "before")] });
      expect(() =>
        store.plan("reset", (read) => {
          expect(read.get("kept")?.val.title).toBe("before");
          throw failure;
        }),
      ).toThrow(failure);
      expect(() =>
        store.plan("commit", () => ({
          batch: { puts: [row("not-written", "new"), { ...row("invalid", "new"), kind: "unqualified" }] },
          value: "must not return",
        })),
      ).toThrow();
      expect(store.get("not-written")).toBeUndefined();
      expect(store.get("kept")?.val.title).toBe("before");
      store.plan("commit", () => ({ batch: { meta: { counter: 2 } }, value: undefined }));
      await store.durable();
      expect(store.meta().counter).toBe(2);
    } finally {
      store.close();
    }
  });
}

test("a reset plan can capture the old source before atomically replacing it", async () => {
  const store = openStore({ path: ":memory:", schema: { "example/item": {} } });
  try {
    store.commit({ puts: [row("old", "old body")] });
    const copiedHash = store.plan("reset", (read) => ({
      batch: {
        puts: [row("new", "new body")],
        stagedAdd: [{ owner: "native-reference", operation: "survivor", expected: [String(read.get("old")?.rev)] }],
      },
      value: read.get("old")?.rev,
    }));
    await store.durable();
    expect(copiedHash).toBe(0);
    expect(store.get("old")).toBeUndefined();
    expect(store.get("new")?.val.title).toBe("new body");
    expect(store.staged("native-reference", "survivor")?.expected).toEqual(["0"]);
  } finally {
    store.close();
  }
});

test("async and reentrant mutation cannot escape a Store plan", async () => {
  const store = openStore({ path: ":memory:", schema: { "example/item": {} } });
  try {
    expect(() => Reflect.apply(store.plan, store, ["commit", async () => ({ batch: {}, value: 1 })])).toThrow(
      /synchronous/,
    );
    for (const mutate of [
      () => store.commit({ meta: { counter: 999 } }),
      () => store.reset({}),
      () => store.registerKinds({ "other/item": {} }),
      () => store.checkpoint(),
      () => store.close(),
    ])
      expect(() => store.plan("commit", () => ({ batch: {}, value: mutate() }))).toThrow(/reentrant/i);
    expect(store.meta().counter).toBe(0);
    expect(store.kinds()["other/item"]).toBeUndefined();
    store.commit({ puts: [row("still-open", "usable")] });
    await store.durable();
    expect(store.get("still-open")?.val.title).toBe("usable");
  } finally {
    store.close();
  }
});

test("group counts combine equivalent JSON keys and do not silently truncate a high-cardinality result", () => {
  const kind = "example/item";
  const dir = mkdtempSync(join(tmpdir(), "records-group-"));
  const store = openStore({
    dir,
    schema: { [kind]: { indexes: [["status", "rank"]] } },
    groupCommit: false,
  });
  try {
    const values = [null, "null", true, 1, "1", "__proto__", "constructor"];
    store.commit({
      puts: Array.from({ length: 1000 }, (_, i) => ({
        ...row(String(i), "row"),
        val: { status: "open", rank: i < values.length ? values[i]! : "other" },
      })),
    });
    expect(store.countMatching({ kind, groupBy: "rank", where: { status: "open" } })).toEqual({
      "1": 3,
      null: 2,
      ["__proto__"]: 1,
      constructor: 1,
      other: 993,
    });
    expect(store.countMatching({ kind, groupBy: "status", where: { status: "missing" } })).toEqual({});
    expect(store.countMatching({ kind, groupBy: "/status", where: { status: "open" } })).toEqual({ open: 1000 });
    expect(Object.keys(store.countMatching({ kind, groupBy: "id" }) as object)).toHaveLength(1000);
    store.commit({ puts: [row("extra", "extra"), row("last", "last")] });
    expect(() => store.countMatching({ kind, groupBy: "id" })).toThrow("1000 groups");
    store.checkpoint();
    expect(store.countMatching({ kind })).toBe(1002);
    expect(store.countMatching({ kind, groupBy: "status" })).toEqual({ open: 1000, null: 2 });
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("grouped counts use index order without a temporary grouping tree", () => {
  const kind = "example/item";
  const definition = { indexes: [["status", "rank"]] };
  const store = openStore({ path: ":memory:", schema: { [kind]: definition } });
  try {
    for (const input of [
      { groupBy: "status" },
      { groupBy: "id" },
      { groupBy: "rank", where: { status: "open" } },
      { groupBy: "/status", where: { status: "open" } },
    ]) {
      const { sql, filters } = countPlan({ kind, ...input }, definition);
      const plan = explainQuery(store.idx.db, sql, filters).join(" ");
      expect(plan).not.toContain("TEMP B-TREE");
      expect(plan).toContain("INDEX");
    }
  } finally {
    store.close();
  }
});
