import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ticketViewIndex } from "planner/testing/records";
import { openRecordStore } from "pst-db/test-fixtures";
import type { StorageRecordIndex } from "pst-sync-contracts";
import { createProject, ticket } from "./planner-host.fixture";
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
