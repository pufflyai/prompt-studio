import { expect, test } from "bun:test";
import { createMemoryStorage } from "@pstdio/sdk/testing";
import { archiveTicketColumnAction } from "../commands/archive-ticket";
import { makeCommandContext } from "../commands/command-context.fixture";
import { queryTicketProperties } from "../commands/ticket-properties/query";
import { readTicketTagsCommand } from "../commands/ticket-tags";
import { readPlanCommand } from "../timeline/commands/read-plan";
import { timelineViewSchema } from "../timeline/commands/view-schema";
import { tagsCollection } from "./collections";
import { migratePlannerStorage } from "./migrate-storage";
import { seedTicketIdentity, ticketsCollection } from "./ticket-context.fixture";
import { changeTicketRecord, ticketRecords } from "./ticket-records";
import { queueTicketWrite } from "./ticket-write-queue";
import type { Ticket } from "./types";

const ticket = {
  id: "ticket-1",
  shorthand: "PS-1",
  title: "Ticket",
  content: "# Ticket",
  statusId: "ready",
  archived: false,
  sortOrder: 0,
  createdAt: "2026-10-02T09:00:00.000Z",
  updatedAt: "2026-10-02T09:00:00.000Z",
  parallelizable: "no",
} as Ticket;

test("a project that already imported its templates gets the remaining cleanups once", async () => {
  const storage = createMemoryStorage({
    legacyData: {
      templates: {
        version: "0027-before-removal",
        records: [{ id: "file", name: "custom", template_type: "prompt", file_id: "file", deleted_at: null }],
      },
    },
  });
  await storage.migrate(1, async () => {});
  // Before storage version 5, tickets live in their collection; Planner writes would upgrade first.
  seedTicketIdentity(storage, ticket);
  await storage.collection("tickets").put(ticket.id, ticket);
  await storage.set("workspace-status-definitions-initialized", true);
  const ctx = makeCommandContext({ storage, params: {} });

  await migratePlannerStorage(ctx);

  expect(await ticketsCollection(storage).get(ticket.id)).not.toHaveProperty("parallelizable");
  expect(await storage.get("workspace-status-definitions-initialized")).toBeUndefined();
  expect(await storage.collection("templates").list()).toEqual([]);
});

test.each([
  "migration",
  "timeline",
  "tags",
  "schema",
  "properties",
])("%s upgrades preserve custom flags, ticket edits, and requests", async (entry) => {
  const storage = createMemoryStorage();
  await storage.migrate(2, async () => {});
  const option = { id: "custom-flag", name: "Follow up", color: "blue", sortOrder: 1, icon: null, description: null };
  await tagsCollection(storage).put("default-human-requested", {
    id: "default-human-requested",
    name: "Workflow",
    type: "multi_select",
    sortOrder: 3,
    options: [{ ...option, id: "default-human-requested-true", name: "Needs attention" }, option],
  });
  const original = { ...ticket, tags: { "default-human-requested": [option.id] }, content: "Keep this body" };
  seedTicketIdentity(storage, original);
  await storage.collection("tickets").put(ticket.id, original);
  const requests = storage.collection("planner-review-requests");
  const request = { id: "request", ticketId: ticket.id, title: "Choose the scope" };
  await requests.put(request.id, request);
  const ctx = makeCommandContext({ storage, params: {} });

  if (entry === "timeline") await readPlanCommand.run(ctx, {});
  else if (entry === "tags") await readTicketTagsCommand.run(ctx, {});
  else if (entry === "schema") await timelineViewSchema(ctx);
  else if (entry === "properties") await queryTicketProperties(ctx, { type: "ticket", id: ticket.id });
  else await migratePlannerStorage(ctx);

  expect(await tagsCollection(storage).get("default-human-requested")).toMatchObject({
    name: "Workflow",
    options: [option],
  });
  expect(await ticketsCollection(storage).get(ticket.id)).toMatchObject({
    content: "Keep this body",
    tags: { "default-human-requested": [option.id] },
  });
  expect(await requests.get(request.id)).toEqual(request);
  await migratePlannerStorage(ctx);
  expect(await requests.get(request.id)).toEqual(request);
});

test("concurrent first reads of an upgraded project wait for the move instead of reading empty records", async () => {
  const storage = createMemoryStorage({
    collections: {
      tickets: Object.fromEntries(["a", "b", "c"].map((id) => [id, { id, title: id.toUpperCase(), content: "" }])),
    },
  });
  // A project at version 4 has not moved its tickets yet.
  await storage.migrate(4, async () => {});

  const records = ticketRecords(storage);
  const read = await Promise.all(["a", "b", "c"].map((id) => records.get(id)));

  expect(read.map((ticket) => ticket?.title)).toEqual(["A", "B", "C"]);
});

test("a ticket write queued by another command during an old project's upgrade does not block it", async () => {
  const storage = createMemoryStorage({
    collections: {
      tickets: Object.fromEntries(
        ["a", "b", "c"].map((id, index) => [id, { id, title: id, content: "", sortOrder: index + 1 }]),
      ),
    },
  });
  // Below version 4 the upgrade also imports ticket order.
  await storage.migrate(3, async () => {});
  const upgrade = migratePlannerStorage({ storage });
  // Another command holds the same ticket's write queue with its own storage object.
  const save = queueTicketWrite("c", () =>
    changeTicketRecord({ ...storage }, "c", (ticket) => ({ ...ticket, title: "edited" })),
  );
  await Promise.all([upgrade, save]);

  expect((await ticketRecords(storage).get("c"))?.title).toBe("edited");
  expect((await ticketRecords(storage).get("c"))?.position).toBeString();
});

test("a local override reads indexed and individual tickets before and after the publication moves them", async () => {
  const storage = createMemoryStorage();
  await storage.migrate(4, async () => {});
  await storage.collection("tickets").put(ticket.id, ticket);
  const override = { ...storage, canMigrate: async () => false, migrate: async () => {} };
  const { ticketRecordPages } = await import("./ticket-selection");
  const board = async () => {
    const rows = [];
    for await (const page of ticketRecordPages(override)) rows.push(...page);
    return rows;
  };
  expect(await board()).toMatchObject([{ id: ticket.id, title: ticket.title }]);
  expect(await ticketRecords(override).get(ticket.id)).toMatchObject({ title: ticket.title });
  await migratePlannerStorage({ storage });
  expect(await board()).toMatchObject([{ id: ticket.id, title: ticket.title }]);
  expect(await ticketRecords(override).get(ticket.id)).toMatchObject({ title: ticket.title });
});

test("a ticket opened from a mixed board before its move marker is saved at its native address", async () => {
  const storage = createMemoryStorage();
  await storage.migrate(4, async () => {});
  await storage.collection("tickets").put("old", { ...ticket, id: "old" });
  const native = { ...ticket, id: "native", title: "Native" };
  await storage.set("ticket:native", native);
  const override = { ...storage, canMigrate: async () => false, migrate: async () => {} };
  const { ticketRecordPages } = await import("./ticket-selection");
  const boardIds = async () => {
    const listed = [];
    for await (const page of ticketRecordPages(override)) listed.push(...page.map((row) => row.id));
    return listed.sort();
  };
  expect(await boardIds()).toEqual(["native", "old"]);
  // A separate command for the same owner must not change the first command's board declaration.
  const tickets = ticketRecords({ ...override });
  expect((await tickets.get("old"))?.id).toBe("old");
  expect(await boardIds()).toEqual(["native", "old"]);
  expect((await tickets.get("native"))?.title).toBe("Native");
  expect(await tickets.createIfAbsent("native", native)).toBe(false);
  await tickets.update("native", { ...native, title: "Edited" });
  expect(await storage.get("ticket:native")).toMatchObject({ title: "Edited" });
  const observed = await tickets.read("native");
  expect(await tickets.updateIfUnchanged("native", observed!.revision, { ...native, title: "Final" })).toBe(true);
  expect(await tickets.delete("native")).toBe(true);
  expect(await tickets.get("native")).toBeUndefined();
  expect((await tickets.get("old"))?.id).toBe("old");
});

test("archive all updates both legacy and native tickets while a publication move is pending", async () => {
  const storage = createMemoryStorage();
  await storage.migrate(4, async () => {});
  const legacy = { ...ticket, id: "legacy", statusId: "done" };
  const native = { ...ticket, id: "native", statusId: "done" };
  await storage.collection("tickets").put(legacy.id, legacy);
  await storage.set("ticket:native", native);
  const override = { ...storage, canMigrate: async () => false, migrate: async () => {} };
  const ctx = makeCommandContext({ storage: override, params: {} });

  expect(await archiveTicketColumnAction(ctx, { columnId: "done", actionId: "archive_all" })).toEqual({
    archivedCount: 2,
  });
  expect(await storage.collection("tickets").get(legacy.id)).toMatchObject({ archived: true });
  expect(await storage.get("ticket:native")).toMatchObject({ archived: true });
});

test("indexed traversal retains a ticket moved before the selected batch is read", async () => {
  const storage = createMemoryStorage();
  await storage.migrate(4, async () => {});
  await storage.collection("tickets").put(ticket.id, ticket);
  let moved = false;
  const override = {
    ...storage,
    canMigrate: async () => false,
    migrate: async () => {},
    records: {
      ...storage.records,
      readMany: async (ids: string[]) => {
        if (!moved) {
          moved = true;
          await migratePlannerStorage({ storage });
        }
        return storage.records.readMany(ids);
      },
    },
  };
  const { ticketRecordPages } = await import("./ticket-selection");
  const ids = [];
  for await (const page of ticketRecordPages(override)) ids.push(...page.map((row) => row.id));

  expect(moved).toBe(true);
  expect(ids).toEqual([ticket.id]);
});
