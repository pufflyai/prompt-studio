import { expect, test } from "bun:test";
import { projectCollectionItemId, projectRecordId } from "@pstdio/sdk/data";
import { archiveTicketColumnAction } from "../commands/archive-ticket";
import { makeCommandContext } from "../commands/command-context.fixture";
import { queryTicketProperties } from "../commands/ticket-properties/query";
import { readTicketTagsCommand } from "../commands/ticket-tags";
import { readMilestonesCommand } from "../milestones/read-milestones";
import { tagsCollection } from "./collections";
import { readImported, seedImported } from "./imported-ticket.fixture";
import { migratePlannerStorage } from "./migrate-storage";
import { plannerStorage } from "./planner-storage.fixture";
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
  const storage = plannerStorage();
  const { records } = storage;
  const marker = projectRecordId(records.projectId, "workspace-status-definitions-initialized");
  await storage.records.migrate(1, async () => {});
  // Before storage version 5, tickets live in their collection; Planner writes would upgrade first.
  seedTicketIdentity(storage, ticket);
  await seedImported(storage, ticket);
  await records.commit({
    operationId: "workspace",
    edits: [{ kind: "setting", id: marker, replace: { value: true } }],
  });
  const ctx = makeCommandContext({ storage, params: {} });

  await migratePlannerStorage(ctx);

  expect(await ticketsCollection(storage).get(ticket.id)).not.toHaveProperty("parallelizable");
  expect(await records.get(marker)).toBeUndefined();
  expect((await records.query({ kind: "templates", limit: 1 })).rows).toEqual([]);
});

test.each([
  "migration",
  "milestones",
  "tags",
  "properties",
])("%s upgrades preserve custom flags, ticket edits, and requests", async (entry) => {
  const storage = plannerStorage();
  await storage.records.migrate(2, async () => {});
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
  await seedImported(storage, original);
  const kind = "planner-review-requests";
  const request = { id: "request", ticketId: ticket.id, title: "Choose the scope" };
  const address = projectCollectionItemId(storage.records.projectId, kind, request.id);
  await storage.records.commit({ operationId: "request", edits: [{ id: address, kind, replace: { value: request } }] });
  const ctx = makeCommandContext({ storage, params: {} });

  if (entry === "milestones") await readMilestonesCommand.run(ctx, {});
  else if (entry === "tags") await readTicketTagsCommand.run(ctx, {});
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
  expect((await storage.records.get(address))?.value.value).toEqual(request);
  await migratePlannerStorage(ctx);
  expect((await storage.records.get(address))?.value.value).toEqual(request);
});

test("concurrent first reads of an upgraded project wait for the upgrade instead of reading empty records", async () => {
  const storage = plannerStorage();
  for (const id of ["a", "b", "c"]) {
    const row = { id, content: "", title: id.toUpperCase() };
    await seedImported(storage, row);
  }
  await storage.records.migrate(4, async () => {});

  const records = ticketRecords(storage);
  const read = await Promise.all(["a", "b", "c"].map((id) => records.get(id)));

  expect(read.map((ticket) => ticket?.title)).toEqual(["A", "B", "C"]);
});

test("a ticket write queued by another command during an old project's upgrade does not block it", async () => {
  const storage = plannerStorage();
  for (const [index, id] of ["a", "b", "c"].entries()) {
    const row = { id, content: "", title: id, sortOrder: index + 1 };
    await seedImported(storage, row);
  }
  await storage.records.migrate(3, async () => {});
  const upgrade = migratePlannerStorage({ storage });
  // Another command holds the same ticket's write queue with its own storage object.
  const save = queueTicketWrite("c", () =>
    changeTicketRecord({ ...storage }, "c", (ticket) => ({ ...ticket, title: "edited" })),
  );
  await Promise.all([upgrade, save]);

  expect((await ticketRecords(storage).get("c"))?.title).toBe("edited");
  expect((await ticketRecords(storage).get("c"))?.position).toBeString();
});

test("a local override reads indexed and individual tickets before and after the published version upgrades them", async () => {
  const storage = plannerStorage();
  await storage.records.migrate(4, async () => {});
  await seedImported(storage, ticket);
  const override = {
    ...storage,
    records: { ...storage.records, canMigrate: async () => false, migrate: async () => {} },
  };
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

test("a ticket opened from a mixed board during an upgrade is saved at its native address", async () => {
  const storage = plannerStorage();
  await storage.records.migrate(4, async () => {});
  await seedImported(storage, { ...ticket, id: "old" });
  const native = { ...ticket, id: "native", title: "Native" };
  await seedImported(storage, native, true);
  const override = {
    ...storage,
    records: { ...storage.records, canMigrate: async () => false, migrate: async () => {} },
  };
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
  expect((await storage.records.get(projectRecordId(storage.records.projectId, "ticket:native")))?.value).toMatchObject(
    { title: "Edited" },
  );
  const observed = await tickets.read("native");
  expect(await tickets.updateIfUnchanged("native", observed!, { ...native, title: "Final" })).toBe(true);
  expect(await tickets.delete("native")).toBe(true);
  expect(await tickets.get("native")).toBeUndefined();
  expect((await tickets.get("old"))?.id).toBe("old");
});

test("archive all updates both legacy and native tickets while an upgrade is pending", async () => {
  const storage = plannerStorage();
  await storage.records.migrate(4, async () => {});
  const legacy = { ...ticket, id: "legacy", statusId: "done" };
  const native = { ...ticket, id: "native", statusId: "done" };
  await seedImported(storage, legacy);
  await seedImported(storage, native, true);
  const override = {
    ...storage,
    records: { ...storage.records, canMigrate: async () => false, migrate: async () => {} },
  };
  const ctx = makeCommandContext({ storage: override, params: {} });

  expect(await archiveTicketColumnAction(ctx, { columnId: "done", actionId: "archive_all" })).toEqual({
    archivedCount: 2,
  });
  expect(await readImported(storage, legacy.id)).toMatchObject({ archived: true });
  expect((await storage.records.get(projectRecordId(storage.records.projectId, "ticket:native")))?.value).toMatchObject(
    { archived: true },
  );
});

test("indexed traversal retains a ticket upgraded before the selected batch is read", async () => {
  const storage = plannerStorage();
  await storage.records.migrate(4, async () => {});
  await seedImported(storage, ticket);
  let upgraded = false;
  const override = {
    ...storage,
    records: {
      ...storage.records,
      canMigrate: async () => false,
      migrate: async () => {},
      getMany: async (ids: string[]) => {
        if (!upgraded) {
          upgraded = true;
          await migratePlannerStorage({ storage });
        }
        return storage.records.getMany(ids);
      },
    },
  };
  const { ticketRecordPages } = await import("./ticket-selection");
  const ids = [];
  for await (const page of ticketRecordPages(override)) ids.push(...page.map((row) => row.id));

  expect(upgraded).toBe(true);
  expect(ids).toEqual([ticket.id]);
});
