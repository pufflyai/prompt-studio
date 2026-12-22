import { expect, test } from "bun:test";
import type { RecordState } from "../core/types";
import { referencePlan, referenceSourceMetadataSql, referenceTargetPlan } from "./ref-query";
import { openStore } from "./store";

test("history repair pages distinct indexed target identities without decoding source values (bug class 6)", async () => {
  const store = openStore({
    path: ":memory:",
    schema: { "core/history-session": { refs: "links" }, "other/item": { refs: "links" } },
  });
  try {
    const row = (id: string, kind: string, targets: string[]): RecordState => ({
      id,
      kind,
      val: {
        title: "x".repeat(32_768),
        links: Object.fromEntries(
          targets.flatMap((dst) => ["context", "result"].map((role) => [`${role}:${dst}`, true])),
        ),
      },
      canon: null,
      stamps: {},
      rev: 1,
      deleted: false,
      vdeleted: false,
    });
    store.commit({
      puts: [
        row("core:a", "core/history-session", ["core:history-item-a", "core:history-item-c"]),
        row("core:b", "core/history-session", ["core:history-item-b", "core:history-item-c", "core:other"]),
        row("other:c", "other/item", ["core:history-item-0"]),
        row("core:d", "core/history-session", ["core:literal[?]-a", "core:literalx-a"]),
      ],
    });
    await store.durable();
    const query = {
      prefix: "core:history-item-",
      owner: "core",
      kind: "core/history-session",
      role: "context",
      limit: 200,
    };
    const page = store.referenceTargetPage(query);
    expect(page.targets).toEqual(["core:history-item-a", "core:history-item-b", "core:history-item-c"]);
    expect(page.next).toBeNull();
    const literal = store.referenceTargetPage({ prefix: "core:literal[?]", limit: 1 });
    expect(literal.targets).toEqual(["core:literal[?]-a"]);
    expect(literal.next).not.toBeNull();
    const end = store.referenceTargetPage({ prefix: "core:literal[?]", limit: 1, after: literal.next! });
    expect(end.targets).toEqual(["core:literal[?]-a"]);
    expect(end.next).toBeNull();
    const plans = [
      { ...referenceTargetPlan(query), fields: "1", index: "refs_in" },
      {
        ...referenceTargetPlan({ ...query, after: ["core:history-item-a", "context", "core:a"] }),
        fields: "3",
        index: "refs_in",
      },
      {
        ...referencePlan({
          id: "core:history-item-a",
          dir: "in",
          role: "context",
          limit: 2,
          after: ["context", "core:a", "core:history-item-a"],
        }),
        fields: "3",
        index: "refs_in",
      },
      {
        ...referencePlan({
          id: "core:a",
          dir: "out",
          role: "context",
          limit: 2,
          after: ["context", "core:a", "core:history-item-a"],
        }),
        fields: "3",
        index: "refs",
      },
    ];
    for (const plan of plans) {
      const details = (
        store.idx.db.query(`EXPLAIN QUERY PLAN ${plan.sql}`).all(...plan.params) as { detail: string }[]
      ).map(({ detail }) => detail);
      expect(details.some((detail) => /SEARCH refs USING (?:COVERING INDEX refs_in|PRIMARY KEY)/.test(detail))).toBe(
        true,
      );
      expect(details.some((detail) => /TEMP B-TREE|SCAN (?:items|refs)/.test(detail))).toBe(false);
      const code = store.idx.db.query(`EXPLAIN ${plan.sql}`).all(...plan.params) as {
        opcode: string;
        p1: number;
        p2: number;
        p4: string | null;
      }[];
      const root = store.idx.db
        .query<{ rootpage: number }, [string]>("SELECT rootpage FROM sqlite_master WHERE name = ?")
        .get(plan.index)!.rootpage;
      const cursor = code.find((row) => row.opcode === "OpenRead" && row.p2 === root)!.p1;
      expect(code.some((row) => /SeekGE|SeekGT/.test(row.opcode) && row.p1 === cursor && row.p4 === plan.fields)).toBe(
        true,
      );
    }
    const metadata = store.idx.db.query(`EXPLAIN QUERY PLAN ${referenceSourceMetadataSql}`).all("core:a") as {
      detail: string;
    }[];
    expect(metadata.some(({ detail }) => /SEARCH items USING INDEX sqlite_autoindex_items_1.*id=/.test(detail))).toBe(
      true,
    );
  } finally {
    store.close();
  }
});
