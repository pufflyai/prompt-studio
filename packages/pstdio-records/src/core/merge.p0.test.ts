import { describe, expect, test } from "bun:test";
import { applyCanonical, applyVisible, conflicts, fold } from "./merge";
import { diff, flatten } from "./paths";
import { between } from "./positions";
import { mergeText, textEdit } from "./text";
import { type Change, type JsonObject, pos, type RecordState, type Save } from "./types";

const mk = (device: string, base: number, changes: Change[], extra: Partial<Save> = {}) => ({
  id: `${device}:${Math.random()}`,
  device,
  base,
  changes,
  at: 0,
  ...extra,
});

/** Apply saves in relay order, starting at seq 1. */
function run(saves: Save[], start?: RecordState) {
  let s = start;
  const dropped: string[][] = [];
  saves.forEach((sv, i) => {
    const p = pos(i + 1, 0);
    if (sv.conditional && sv.changes.some((c) => conflicts(s, c, sv).length)) {
      dropped.push(["REFUSED"]);
      return;
    }
    for (const c of sv.changes) {
      const r = applyCanonical(s, c, sv, p);
      if (r.state) s = r.state;
      dropped.push(r.dropped);
    }
  });
  return { s: s!, dropped };
}

const P1 = pos(1, 0);
const create = (device: string, val: JsonObject) => mk(device, 0, [{ id: "r", kind: "k", set: flatten(val) }]);

describe("relay order and per-field base", () => {
  test("concurrent edits of different fields both survive", () => {
    const { s } = run([
      create("A", { a: 1, b: 1 }),
      mk("A", P1, [{ id: "r", kind: "k", set: { "/a": 2 } }]),
      mk("B", P1, [{ id: "r", kind: "k", set: { "/b": 3 } }]),
    ]);
    expect(s.val).toEqual({ a: 2, b: 3 });
  });

  test("a device that was away never overrides a change made after its base", () => {
    // B edits /a at seq 2. A (base seq 1, away) edits /a later in relay order: A loses.
    const { s, dropped } = run([
      create("A", { a: 1 }),
      mk("B", P1, [{ id: "r", kind: "k", set: { "/a": "B" } }]),
      mk("A", P1, [{ id: "r", kind: "k", set: { "/a": "A" } }]),
    ]);
    expect(s.val.a).toBe("B");
    expect(dropped[2]).toEqual(["/a"]);
  });

  test("a device's own sequential saves do not conflict with each other", () => {
    const { s } = run([
      create("A", { a: 1 }),
      mk("A", P1, [{ id: "r", kind: "k", set: { "/a": 2 } }]),
      mk("A", P1, [{ id: "r", kind: "k", set: { "/a": 3 } }]),
    ]);
    expect(s.val.a).toBe(3);
  });

  test("a save that saw the latest change wins", () => {
    const { s } = run([
      create("A", { a: 1 }),
      mk("B", P1, [{ id: "r", kind: "k", set: { "/a": "B" } }]),
      mk("A", pos(2, 0), [{ id: "r", kind: "k", set: { "/a": "A" } }]),
    ]);
    expect(s.val.a).toBe("A");
  });

  test("nested keys merge independently; ancestor replacement conflicts with descendants", () => {
    const { s } = run([
      create("A", { m: { x: 1, y: 1 } }),
      mk("A", P1, [{ id: "r", kind: "k", set: { "/m/x": 2 } }]),
      mk("B", P1, [{ id: "r", kind: "k", set: { "/m/y": 3 } }]),
      mk("C", P1, [{ id: "r", kind: "k", set: { "/m": "flat" }, unset: [] }]),
    ]);
    expect(s.val.m).toEqual({ x: 2, y: 3 }); // C's replacement of /m is stale for /m/x and /m/y
  });

  test("arrays and strings are whole values", () => {
    const { s } = run([
      create("A", { l: [1, 2], t: "x" }),
      mk("A", P1, [{ id: "r", kind: "k", set: { "/l": [1, 2, 3] } }]),
      mk("B", P1, [{ id: "r", kind: "k", set: { "/l": [0] } }]),
    ]);
    expect(s.val.l).toEqual([1, 2, 3]);
  });

  test("maps keyed by member merge concurrent adds and removes", () => {
    const { s } = run([
      create("A", { links: { "x:1": true } }),
      mk("A", P1, [{ id: "r", kind: "k", set: { "/links/x:2": true } }]),
      mk("B", P1, [{ id: "r", kind: "k", set: { "/links/x:3": true }, unset: ["/links/x:1"] }]),
    ]);
    expect(s.val.links).toEqual({ "x:2": true, "x:3": true });
  });
});

describe("delete wins", () => {
  test("an edit ordered after a delete cannot revive it", () => {
    const { s } = run([
      create("A", { a: 1 }),
      mk("A", P1, [{ id: "r", kind: "k", del: true }]),
      mk("B", P1, [{ id: "r", kind: "k", set: { "/a": 9 } }]),
    ]);
    expect(s.deleted).toBe(true);
  });
  test("a delete ordered after a concurrent edit still deletes", () => {
    const { s } = run([
      create("A", { a: 1 }),
      mk("B", P1, [{ id: "r", kind: "k", set: { "/a": 9 } }]),
      mk("A", P1, [{ id: "r", kind: "k", del: true }]),
    ]);
    expect(s.deleted).toBe(true);
  });
});

describe("conditional groups", () => {
  test("an overlapping change refuses the whole group", () => {
    const { s, dropped } = run([
      create("A", { a: 1, b: 1 }),
      mk("B", P1, [{ id: "r", kind: "k", set: { "/a": "B" } }]),
      mk("A", P1, [{ id: "r", kind: "k", set: { "/a": "A", "/b": "A" } }], { conditional: true }),
    ]);
    expect(dropped[2]).toEqual(["REFUSED"]);
    expect(s.val).toEqual({ a: "B", b: 1 });
  });
  test("an unrelated sibling change does not refuse it", () => {
    const { s } = run([
      create("A", { a: 1, b: 1, c: 1 }),
      mk("B", P1, [{ id: "r", kind: "k", set: { "/c": "B" } }]),
      mk("A", P1, [{ id: "r", kind: "k", set: { "/a": "A", "/b": "A" } }], { conditional: true }),
    ]);
    expect(s.val).toEqual({ a: "A", b: "A", c: "B" });
  });
  test("a conditional save on a deleted record is refused", () => {
    const { dropped } = run([
      create("A", { a: 1 }),
      mk("B", P1, [{ id: "r", kind: "k", del: true }]),
      mk("A", P1, [{ id: "r", kind: "k", set: { "/a": 2 } }], { conditional: true }),
    ]);
    expect(dropped[2]).toEqual(["REFUSED"]);
  });
});

describe("collaborative text", () => {
  test("concurrent typing merges", () => {
    const base = mergeText([textEdit(undefined, "hello world", 1)]).state;
    const a = textEdit(base, "hello brave world", 2);
    const b = textEdit(base, "hello world!", 3);
    expect(mergeText([base, a, b]).text).toBe("hello brave world!");
    expect(mergeText([base, b, a]).text).toBe("hello brave world!");
  });
});

describe("positions", () => {
  test("between any two, unique per device, no rebalancing", () => {
    let a = between(null, null, "A", 1);
    let b = between(a, null, "A", 2);
    for (let i = 0; i < 500; i++) {
      const m = between(a, b, "A", 3 + i);
      expect(a < m && m < b).toBe(true);
      b = m;
    }
    const x = between(a, b, "A", 9999);
    const y = between(a, b, "B", 9999);
    expect(x).not.toBe(y);
    expect(a < x && x < b && a < y && y < b).toBe(true);
    a = between(null, a, "C", 1);
    expect(a.length).toBeLessThan(30);
  });

  test("appending 100k and prepending 10k keeps keys short and ordered (class 9)", () => {
    // Regression: appends used to copy the previous key, so key length grew linearly and a
    // 100k-item list used gigabytes of index and latest-state pages.
    let last = between(null, null, "A", 0);
    let first = last;
    let maxLen = 0;
    for (let i = 1; i <= 100_000; i++) {
      const k = between(last, null, i % 2 ? "A" : "B", i);
      expect(k > last).toBe(true);
      last = k;
      maxLen = Math.max(maxLen, k.length);
    }
    for (let i = 1; i <= 10_000; i++) {
      const k = between(null, first, "C", i);
      expect(k < first).toBe(true);
      first = k;
      maxLen = Math.max(maxLen, k.length);
    }
    expect(maxLen).toBeLessThan(20);
  });

  test("random inserts anywhere stay ordered; concurrent inserts at one spot stay distinct", () => {
    let seed = 7;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const keys = [between(null, null, "A", 0)];
    for (let i = 1; i < 3000; i++) {
      const at = Math.floor(rnd() * (keys.length + 1));
      const k = between(keys[at - 1] ?? null, keys[at] ?? null, rnd() < 0.5 ? "A" : "B", i);
      if (at > 0) expect(keys[at - 1] < k).toBe(true);
      if (at < keys.length) expect(k < keys[at]).toBe(true);
      keys.splice(at, 0, k);
    }
    // Two devices insert at the same place at once, then someone inserts between them.
    const [p, q] = [keys[10], keys[11]];
    const x = between(p, q, "A", 99_999);
    const y = between(p, q, "B", 99_999);
    expect(x).not.toBe(y);
    const [lo, hi] = x < y ? [x, y] : [y, x];
    const z = between(lo, hi, "C", 1);
    expect(p < lo && lo < z && z < hi && hi < q).toBe(true);
  });
});

describe("folding", () => {
  test("folds to one save per record, keeps per-path bases", () => {
    const saves = [
      mk("A", 10, [{ id: "r1", kind: "k", set: { "/a": 1 } }]),
      mk("A", 20, [{ id: "r1", kind: "k", set: { "/b": 1 } }]),
      mk("A", 30, [{ id: "r1", kind: "k", set: { "/a": 2 } }]),
      mk("A", 30, [{ id: "r2", kind: "k", set: { "/x": 1 } }]),
      mk("A", 40, [{ id: "r3", kind: "k", set: { "/y": 1 } }], { conditional: true }),
    ];
    let n = 0;
    const out = fold(saves, "A", () => `A:f${n++}`);
    expect(out.length).toBe(3);
    const r1 = out.find((s) => s.changes[0].id === "r1")!;
    expect(r1.changes[0].set).toEqual({ "/a": 2, "/b": 1 });
    expect(r1.changes[0].pbase).toEqual({ "/a": 30, "/b": 20 });
    expect(out[out.length - 1].conditional).toBe(true);
  });
  test("diff produces leaf sets and unsets", () => {
    expect(diff({ a: 1, m: { x: 1, y: 2 } }, { a: 1, m: { x: 2 }, n: [1] })).toEqual({
      set: { "/m/x": 2, "/n": [1] },
      unset: ["/m/y"],
    });
  });

  test("conditional and multi-record groups keep their original sequence and boundary", () => {
    const first = mk("A", 0, [{ id: "r", kind: "k", set: { "/a": 1 } }]);
    const conditional = mk("A", 0, [{ id: "r", kind: "k", set: { "/a": 2 } }], { conditional: true });
    const group = mk("A", 0, [
      { id: "r", kind: "k", set: { "/a": 3 } },
      { id: "s", kind: "k", set: { "/a": 1 } },
    ]);
    let n = 0;
    const output = fold([first, conditional, group], "A", () => `A:f${n++}`);
    expect(output[1]).toEqual(conditional);
    expect(output[2]).toEqual(group);
  });

  test("folding shape changes keeps the same visible value as sequential edits", () => {
    for (const after of [{ unset: ["/m/y"] }, { set: { "/m/y": 2 } }]) {
      const saves = [
        mk("A", 0, [{ id: "r", kind: "k", set: { "/m": 1 } }]),
        mk("A", 0, [{ id: "r", kind: "k", ...after }]),
      ];
      let n = 0;
      const folded = fold(saves, "A", () => `A:f${n++}`);
      const apply = (input: Save[]) =>
        input.reduce((value, save) => save.changes.reduce((val, change) => applyVisible(val, change, {}), value), {
          m: { old: 1 },
        } as JsonObject);
      expect(apply(folded)).toEqual(apply(saves));
    }
  });
});

test("escaped object keys remain data through a shape merge", () => {
  const { s } = run([create("A", JSON.parse('{"__proto__":{"polluted":true},"a/b":{"~key":1}}'))]);
  expect(s.val).toEqual(JSON.parse('{"__proto__":{"polluted":true},"a/b":{"~key":1}}'));
  expect(Object.hasOwn({}, "polluted")).toBe(false);
});

test("real existing Planner positions remain sortable neighbours", () => {
  // Captured from Planner ticket positions, including the old long hexadecimal prefix.
  const positions = [
    "ffffffffffffffffffffffffffffffffffffffc33623d833623130313734362d663462662d346433362d383465312d376462656536613336383238061d79bb5d49f2fa6c63b15d225e646731",
    "ffffffffffffffffffffffffffffffffffffffc33623d933623130313734362d663462662d346433362d383465312d37646265653661333638323800ce13d67a668bab9b75ed4fc60976a1f1",
  ];
  const middle = between(positions[0], positions[1], "new-device", 1);
  expect(positions[0] < middle && middle < positions[1]).toBe(true);
  expect(between(null, positions[0], "new-device", 2) < positions[0]).toBe(true);
  expect(between(positions[1], null, "new-device", 3) > positions[1]).toBe(true);
});

test("text edits keep shared surrogate halves inside the replaced range", () => {
  for (const [before, after] of [
    ["a😀z", "a😁z"],
    ["a😀z", "a🨀z"],
  ]) {
    const initial = textEdit(undefined, before, 1);
    expect(mergeText([initial, textEdit(initial, after, 2)]).text).toBe(after);
  }
});

test("folding keeps edits of a new kind separate from an earlier conflicting create", () => {
  const prior = mk("a", 0, [{ id: "x", kind: "test/item", set: { value: "old" } }]);
  const edit = mk("a", 1, [{ id: "x", kind: "test/other", set: { value: "current" } }]);
  const saves = fold([prior, edit], "a", () => crypto.randomUUID());
  expect(saves.map((save) => save.changes[0].kind)).toEqual(["test/item", "test/other"]);
  expect(saves.map((save) => save.supersedes)).toEqual([[prior.id], [edit.id]]);
});
