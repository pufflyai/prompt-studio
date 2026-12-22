import { strict as assert } from "node:assert";
import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import { plannerRecords } from "../data/planner-records.fixture";
import { queryTicketPage } from "../data/query-ticket-page";
import { seedDefaultStatuses, seedDefaultTags } from "../data/seed";
import { ticketsCollection } from "../data/ticket-context.fixture";
import type { Ticket } from "../data/types";
import { sortedByTicketOrder } from "../utils/sort";
import { makeCommandContext } from "./command-context.fixture";
import { reorderTicket } from "./reorder-ticket";

// Diagnostic only: no timing budget. Real browser/database measurements live in e2e/src/perf.
for (const count of [50, 500, 1_000]) {
  const fixture = plannerRecords();
  const { storage } = fixture;
  try {
    await Promise.all([seedDefaultStatuses(storage), seedDefaultTags(storage)]);
    const collection = ticketsCollection(storage);
    const now = new Date().toISOString();
    let position: string | undefined;
    for (let index = 0; index < count; index += 1) {
      position = storage.records.positions.between(position ?? null, null);
      const ticket: Ticket = {
        id: `ticket-${index}`,
        shorthand: `ST-${index + 1}`,
        title: `Stress ticket ${index + 1}`,
        content: "Synthetic ticket instructions.\n".repeat(128),
        statusId: "backlog",
        tags: { "default-type": "default-type-bug", "default-priority": "default-priority-high" },
        archived: false,
        position,
        createdAt: now,
        updatedAt: now,
      };
      await collection.put(ticket.id, ticket);
    }
    let writes = 0;
    let unchangedWrites = 0;
    let bytes = 0;
    const observed: ExtensionStorageApi = {
      ...storage,
      records: {
        ...storage.records,
        async commit(group) {
          const edits = group.edits.filter((edit) => edit.kind === "ticket");
          const previous = await storage.records.getMany(edits.map((edit) => edit.id));
          const outcome = await storage.records.commit(group);
          if (outcome.state !== "refused" && edits.length) {
            const current = await storage.records.getMany(edits.map((edit) => edit.id));
            edits.forEach((edit, index) => {
              writes++;
              bytes += Buffer.byteLength(JSON.stringify(edit));
              if (JSON.stringify(previous[index]?.value) === JSON.stringify(current[index]?.value)) unchangedWrites++;
            });
          }
          return outcome;
        },
      },
    };
    const ctx = makeCommandContext({ storage, params: {} });
    const start = performance.now();
    await reorderTicket(
      { ...ctx, storage: observed },
      {
        rowId: "ticket-1",
        beforeRowId: "ticket-0",
      },
    );
    const reorderMs = performance.now() - start;
    const ordered = sortedByTicketOrder(await collection.list());
    assert.deepEqual(
      ordered.slice(0, 3).map(({ id }) => id),
      ["ticket-1", "ticket-0", "ticket-2"],
    );
    assert.equal(new Set(ordered.map(({ position }) => position)).size, count);
    const queryStart = performance.now();
    const ids = new Set<string>();
    let cursor: string | undefined;
    let revision: string | undefined;
    do {
      const query = await queryTicketPage(
        ctx,
        { page: { limit: 100, fields: ["title"], search: "", offset: 0, cursor, revision } },
        undefined,
        false,
      );
      assert.equal(query.page.total, count);
      for (const row of query.rows) ids.add(row.id);
      cursor = query.page.cursor ?? undefined;
      revision = query.page.revision;
    } while (cursor);
    assert.equal(ids.size, count);
    console.info(
      JSON.stringify({ count, writes, unchangedWrites, bytes, reorderMs, queryMs: performance.now() - queryStart }),
    );
  } finally {
    await fixture.close();
  }
}
