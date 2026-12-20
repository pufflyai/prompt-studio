import { expect, test } from "bun:test";
import { createTicketRecordStorage } from "../data/planner-storage.fixture";
import { observeTicketRecords } from "../data/storage-reads.fixture";
import { seedTicketIdentity } from "../data/ticket-context.fixture";
import { validateTicketDependencies } from "../data/ticket-dependencies";
import { ticketRecords } from "../data/ticket-records";
import type { Ticket } from "../data/types";
import { makeCommandContext } from "./command-context.fixture";
import { createTicketCommand } from "./create-ticket";
import { reorderTicket } from "./reorder-ticket";

test("create, reorder and cycle checks do not read a complete ticket collection", async () => {
  const rows: Ticket[] = Array.from({ length: 5000 }, (_, index) => ({
    id: `ticket-${String(index).padStart(4, "0")}`,
    shorthand: `T-${index + 1}`,
    title: `Ticket ${index}`,
    content: "Body ".repeat(1000),
    statusId: "backlog",
    archived: false,
    tags: {},
    position: `${(index + 1).toString(16).padStart(14, "0")}1`,
    createdAt: "2026-11-14",
    updatedAt: "2026-11-14",
  }));
  const storage = await createTicketRecordStorage(rows);
  for (const row of rows) seedTicketIdentity(storage, row);
  const observed = observeTicketRecords(storage);
  const collection = ticketRecords(storage);
  const ctx = makeCommandContext({ storage, params: {} });
  ctx.storage = observed.storage;
  const created = await createTicketCommand.run(ctx, { title: "New ticket" });
  expect(created.position! > rows.at(-1)!.position!).toBe(true);

  await reorderTicket(ctx, { rowId: rows[1].id, beforeRowId: rows[0].id });
  const moved = await collection.get(rows[1].id);
  expect(moved!.position! < rows[0].position!).toBe(true);
  await validateTicketDependencies(ctx, rows[0], [rows[1].id]);
  await collection.put(rows[1].id, { ...rows[1], dependsOn: [rows[0].id] });
  await expect(validateTicketDependencies(ctx, rows[0], [rows[1].id])).rejects.toThrow("dependency cycle");
  expect(observed.scans.filter((kind) => kind === "ticket" || kind === "tickets")).toEqual([]);
  expect(new Set(observed.reads).size).toBeLessThan(10);
}, 45_000);
