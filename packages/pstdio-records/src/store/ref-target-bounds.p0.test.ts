import { expect, test } from "bun:test";
import type { RecordState } from "../core/types";
import { openStore } from "./store";

test("repair metadata advances across high fan-in and empty eligible windows before reading source bodies", async () => {
  const store = openStore({
    path: ":memory:",
    schema: {
      "core/history-session": { refs: "links" },
      "core/history-workspace": { refs: "links" },
    },
  });
  try {
    const row = (id: string, kind: string, target: string): RecordState => ({
      id,
      kind,
      val: { title: id, links: { [`context:${target}`]: true } },
      canon: null,
      stamps: {},
      rev: 1,
      deleted: false,
      vdeleted: false,
    });
    store.commit({
      puts: [
        ...Array.from({ length: 12 }, (_, i) =>
          row(`core:w${String(i).padStart(2, "0")}`, "core/history-workspace", "core:history-item-a"),
        ),
        row("core:session", "core/history-session", "core:history-item-b"),
        row("core:boundary", "core/history-session", "core:other"),
      ],
    });
    await store.durable();
    const page = store.referenceTargetPage;
    const query = { prefix: "core:history-item-", owner: "core", kind: "core/history-session", limit: 3 };
    const first = page(query);
    // Eligibility cannot make a three-candidate page skip twelve preceding references.
    expect(first.targets).toEqual([]);
    expect(first.scanned).toHaveLength(3);
    expect(first.next).toEqual(first.scanned.at(-1)!);
    const targets = new Set(first.targets);
    const cursors = new Set([JSON.stringify(first.next)]);
    let after = first.next;
    let scanned = first.scanned.length;
    while (after) {
      const current = page({ ...query, after });
      expect(current.scanned.length).toBeLessThanOrEqual(query.limit);
      scanned += current.scanned.length;
      for (const target of current.targets) targets.add(target);
      if (current.next) {
        expect(cursors.has(JSON.stringify(current.next))).toBe(false);
        cursors.add(JSON.stringify(current.next));
      }
      after = current.next;
    }
    expect(scanned).toBe(13);
    expect([...targets]).toEqual(["core:history-item-b"]);
  } finally {
    store.close();
  }
});
