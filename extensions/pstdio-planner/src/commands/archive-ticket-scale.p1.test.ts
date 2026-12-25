import { expect } from "bun:test";
import { createTicketRecordStorage } from "../data/planner-storage.fixture";
import { testAtScale } from "../data/scale.fixture";
import { seedTicketIdentity } from "../data/ticket-context.fixture";
import { ticketColumnModel } from "../data/ticket-order-model";
import { ticketRecords } from "../data/ticket-records";
import type { Ticket } from "../data/types";
import { queuedRun } from "./archive-context.fixture";
import { archiveTicketColumnAction } from "./archive-ticket";
import { makeCommandContext } from "./command-context.fixture";

const row = (index: number): Ticket => ({
  id: `ticket-${String(index).padStart(4, "0")}`,
  shorthand: `T-${index + 1}`,
  title: `Ticket ${index}`,
  content: "Body ".repeat(1000),
  tags: {},
  archived: false,
  statusId: index < 205 ? "done" : "backlog",
  createdAt: "2026-11-14",
  updatedAt: "2026-11-14",
});

testAtScale(
  "archive all selects bounded column pages and never reads unrelated tickets or workspaces",
  async () => {
    const rows = Array.from({ length: 5000 }, (_, index) => row(index));
    const storage = await createTicketRecordStorage(rows);
    for (const ticket of rows.slice(0, 205)) seedTicketIdentity(storage, ticket);
    const index = await storage.records.readModels.prepare({ bundle: ticketColumnModel.id });
    await index.close();
    return { storage, rows };
  },
  async ({ storage, rows }) => {
    const original = ticketRecords(storage);
    const readIds: string[] = [];
    const { records } = storage;
    const get = records.get.bind(records),
      getMany = records.getMany.bind(records),
      query = records.query.bind(records);
    records.get = async (id) => {
      readIds.push(id);
      return get(id);
    };
    records.getMany = async (ids) => {
      readIds.push(...ids);
      return getMany(ids);
    };
    records.query = async (input) => {
      const page = await query(input);
      if (input.kind === "ticket" || input.kind === "tickets") readIds.push(...page.rows.map((row) => row.id));
      return page;
    };
    const commit = records.commit.bind(records);
    let largestBatch = 0,
      commitCount = 0;
    let writing = 0;
    let peak = 0;
    storage.records.commit = async (group) => {
      largestBatch = Math.max(largestBatch, group.edits.length);
      commitCount++;
      expect(group.edits.every((edit) => "set" in edit && edit.set?.["/archived"] === true)).toBe(true);
      writing++;
      peak = Math.max(peak, writing);
      try {
        await Promise.resolve();
        return await commit(group);
      } finally {
        writing--;
      }
    };
    const ctx = makeCommandContext({
      storage,
      params: {},
      overrides: {
        automation: { enqueue: async () => queuedRun() },
        workspaces: {
          list: async () => {
            throw Error("Full workspace list");
          },
        },
      },
    });
    const result = await archiveTicketColumnAction(ctx, { columnId: "done", actionId: "archive_all" });
    expect(result).toEqual({ archivedCount: 205 });
    expect(peak).toBeLessThanOrEqual(8);
    expect(readIds).toEqual([]);
    expect(largestBatch).toBe(100);
    expect(commitCount).toBe(3);
    expect(readIds.every((id) => Number(id.slice(7)) < 205)).toBe(true);
    expect((await original.get(rows[204].id))?.archived).toBe(true);
    expect((await original.get(rows[205].id))?.archived).toBe(false);
  },
);
