import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ticketViewIndex } from "planner/testing/records";
import { openRecordStore } from "pst-db/test-fixtures";
import type { StoragePredicate, StorageRecordIndex } from "pst-sync-contracts";
import { createProject, openProject, ticket } from "./planner-host.fixture";
import { selection } from "./selection.fixture";
import { ticketLookup } from "./ticket-lookup.fixture";

test("one-row search in a thousand disjoint cycles retains only edge keys during filtering", async () => {
  const root = mkdtempSync(join(tmpdir(), "ps-edges-"));
  try {
    await createProject(root, 2000, "local", {
      tags: [],
      ticket(i) {
        const row = ticket(i);
        return { ...row, replace: { ...row.replace, parentId: `row-${i ^ 1}`, blockedReason: `Needs ${i}` } };
      },
    });
    using db = openRecordStore({
      authority: "local",
      scope: { workbenchId: "p", extensionId: "pstdio.planner", accountId: "account" },
      path: join(root, "records.sqlite"),
      layout: "cards/3",
      project: () => {
        throw Error("unexpected write");
      },
      verifyComplete: async () => {
        throw Error("unexpected asset");
      },
    });
    const keys = db.selection.keys;
    const get = db.selection.get;
    let edges = 0;
    db.selection.get = () => {
      throw Error("read a whole parent summary during selection");
    };
    db.selection.keys = (id, paths) => {
      const values = keys(id, paths);
      if (
        !values ||
        values.length !== 3 ||
        !String(values[0]).startsWith("P-") ||
        !String(values[1]).startsWith("row-") ||
        values[2] !== false
      )
        throw Error("unexpected fields");
      edges++;
      return values;
    };
    const lookup = ticketLookup(db, () => undefined);
    const { select } = selection(lookup, ticketViewIndex as StorageRecordIndex, {
      field: "breadcrumb",
      op: "contains",
      value: "P-8999",
    });
    const { rows, next } = db.selection.ordered(select, "$.createdInstant", 1);
    expect(edges).toBe(2000);
    expect(rows.map((row) => row.id)).toEqual([ticket(1998).recordId]);
    expect(next).toBeDefined();
    db.selection.get = get;
    expect(lookup.parents(["row-1999"])[0]?.fields.title).toBe("Card 1999");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 15000);
test("ID filters agree with full paths for descendants before parents, missing links, negation and cycles", async () => {
  const root = mkdtempSync(join(tmpdir(), "ps-path-"));
  const parent = [1, 2, 3, null, 1, 6, 7, 5, 7, 999, 10];
  const paths = parent.map((_, start) => {
    const labels = [];
    const seen = new Set<number>();
    for (let i: number | null = start; i != null && i < parent.length && !seen.has(i); i = parent[i] ?? null) {
      seen.add(i);
      labels.unshift(`P-${7000 + i}`);
    }
    return labels.join(" / ");
  });
  try {
    await createProject(root, parent.length, "local", {
      tags: [],
      ticket(i) {
        const row = ticket(i);
        return { ...row, replace: { ...row.replace, parentId: parent[i] == null ? null : `row-${parent[i]}` } };
      },
    });
    using host = openProject(root, "local");
    const { storage, page } = host.connect("p", "pstdio.planner");
    const first = await page();
    expect(first.rows.map((row) => row.attributes.id)).toEqual(paths);
    for (const term of [
      "p-7003",
      "P-7001",
      "7006",
      "P-7005",
      "P-7009",
      "7010",
      "absent",
      "7003 / P-7002",
      "P-7007 / P-7006",
      " / ",
      "P-",
    ]) {
      const where: StoragePredicate = {
        all: [
          {
            any: [
              { field: "breadcrumb", op: "textContains", value: term },
              { field: "id", op: "eq", value: "row-10" },
            ],
          },
          { not: { field: "breadcrumb", op: "contains", value: "P-7004" } },
        ],
      };
      const result = await storage.records.query({
        index: "ticket-view-native",
        where,
        fields: ["breadcrumb"],
        limit: 20,
        orderBy: [
          { field: "createdInstant", direction: "desc" },
          { field: "position", direction: "asc" },
        ],
      });
      const wanted = paths.filter(
        (path, i) => (path.toLowerCase().includes(term.toLowerCase()) || i === 10) && !path.includes("P-7004"),
      );
      expect(result.records.map((r) => r.fields.breadcrumb)).toEqual(wanted);
      expect((await storage.records.aggregate({ index: "ticket-view-native", where })).count).toBe(wanted.length);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
