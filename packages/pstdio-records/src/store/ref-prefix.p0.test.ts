import { expect, test } from "bun:test";
import type { RecordState } from "../core/types";
import { referencePlan } from "./ref-query";
import { openStore } from "./store";

test("fixed outgoing prefix continuation seeks the actual cursor and stops at the literal range boundary", async () => {
  const store = openStore({ path: ":memory:", schema: { "example/item": { refs: "links" } } });
  try {
    const source = "example:a";
    const prefix = "example:topic[?]";
    const targets = ["example:aa", `${prefix}a`, `${prefix}b`, `${prefix}c`, "example:zz"];
    const record: RecordState = {
      id: source,
      kind: "example/item",
      val: {
        links: Object.fromEntries(targets.map((target) => [`context:${target}`, true])),
      },
      canon: null,
      stamps: {},
      rev: 1,
      deleted: false,
      vdeleted: false,
    };
    store.commit({ puts: [record] });
    await store.durable();
    const query = {
      id: source,
      dir: "out" as const,
      role: "context",
      dstPrefix: prefix,
      owner: "example",
      kind: "example/item",
      limit: 1,
    };
    const first = store.referencePage(query);
    expect(first.rows.map(({ dst }) => dst)).toEqual([`${prefix}a`]);
    const second = store.referencePage({ ...query, after: first.next! });
    expect(second.rows.map(({ dst }) => dst)).toEqual([`${prefix}b`]);
    const last = store.referencePage({ ...query, after: second.next! });
    expect(last.rows.map(({ dst }) => dst)).toEqual([`${prefix}c`]);
    expect(last.next).toBeNull();
    expect(store.referencePage({ ...query, owner: "other" }).rows).toEqual([]);
    expect(store.referencePage({ ...query, after: ["aaa", source, "example:zz"] }).rows[0]?.dst).toBe(`${prefix}a`);
    expect(store.referencePage({ ...query, after: ["zzz", source, ""] }).rows).toEqual([]);
    expect(store.referencePage({ ...query, after: ["context", "example:0", "example:zz"] }).rows[0]?.dst).toBe(
      `${prefix}a`,
    );
    expect(store.referencePage({ ...query, after: ["context", "example:z", ""] }).rows).toEqual([]);
    const plan = referencePlan({ ...query, after: first.next! });
    const code = store.idx.db.query(`EXPLAIN ${plan.sql}`).all(...plan.params) as {
      opcode: string;
      p1: number;
      p2: number;
      p3: number;
      p4: string | null;
    }[];
    const root = store.idx.db
      .query<{ rootpage: number }, []>("SELECT rootpage FROM sqlite_master WHERE name='refs'")
      .get()!.rootpage;
    const cursor = code.find((row) => row.opcode === "OpenRead" && row.p2 === root)!.p1;
    const seek = code.find((row) => row.opcode === "SeekGT" && row.p1 === cursor && row.p4 === "3");
    expect(seek).toBeDefined();
    const valueIndex = plan.params.indexOf(first.next![2]) + 1;
    expect(
      code.some(
        (row) =>
          row.opcode === "Variable" &&
          row.p1 === valueIndex &&
          row.p2 === seek!.p3 + 2 &&
          code.indexOf(row) < code.indexOf(seek!),
      ),
    ).toBe(true);
    const details = store.idx.db.query(`EXPLAIN QUERY PLAN ${plan.sql}`).all(...plan.params) as { detail: string }[];
    expect(details.some(({ detail }) => /SEARCH refs USING PRIMARY KEY/.test(detail))).toBe(true);
    expect(details.some(({ detail }) => /TEMP B-TREE|SCAN refs/.test(detail))).toBe(false);
  } finally {
    store.close();
  }
});
