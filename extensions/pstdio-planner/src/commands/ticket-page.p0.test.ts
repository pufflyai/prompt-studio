import { expect, test } from "bun:test";
import { createMemoryStorage } from "@pstdio/sdk/testing";
import { plannerStorageIndexes } from "../data/storage-indexes";
import { putTicket } from "../data/ticket-context.fixture";
import { presentTicketDetails } from "../data/ticket-presentation";
import { makeCommandContext } from "./command-context.fixture";
import { queryTickets } from "./query-tickets";
import { requestReviewCommand, reviewCommand } from "./review-requests";
import { ticketPageCommand } from "./ticket-page";
import { ticketDetailsCommand } from "./ticket-views";

test("Pending reviews use the same bounded selection as Tickets without a view or card metadata", async () => {
  const storage = createMemoryStorage();
  const ctx = makeCommandContext({ storage, params: {} });
  const requests = new Map<string, string>();
  for (let i = 1; i <= 29; i++) {
    const id = `ticket-${i}`;
    const createdAt = new Date(Date.UTC(2026, 1, i)).toISOString();
    const ticket = {
      id,
      shorthand: `T-${i}`,
      title: id,
      content: `# ${id}`,
      statusId: i === 29 ? "blocked" : "ready",
      archived: false,
      createdAt,
      updatedAt: createdAt,
      parentId: i === 26 ? "ticket-5" : null,
    };
    await putTicket(storage, ticket);
    if (i === 29) continue;
    const request = await requestReviewCommand.run(ctx, {
      ticket: id,
      title: "Check",
      instructions: "Check the preview",
      request: { kind: "task" },
    });
    requests.set(id, request.id);
    if (i === 28) await reviewCommand.run(ctx, { requestId: request.id, response: { confirmed: true } });
    if (i === 27) await putTicket(storage, { ...ticket, archived: true });
  }
  const input = {
    filter: {
      conjunction: "and" as const,
      rules: [{ attributeId: "reviewRequests", condition: "is-any-of" as const, value: ["requested"] }],
    },
    sorts: [{ attributeId: "created", direction: "desc" as const }],
    fields: ["id", "title", "status", "reviewRequests"],
    page: { limit: 25, offset: 0 },
  };
  const page = await ticketPageCommand.run(ctx, input);
  expect(page.page.filteredTotal).toBe(26);
  expect(page.rows).toHaveLength(25);
  expect(page.rows[0]).toEqual({
    id: "ticket-26",
    resource: {
      type: "ticket",
      projectId: "proj-1",
      extensionId: "pstdio.planner",
      id: "ticket-26",
      shorthand: "T-26",
    },
    values: { id: "ticket-26", title: "ticket-26", status: "ready", reviewRequests: "requested" },
  });
  const board = await queryTickets(ctx, {
    filter: input.filter,
    sorts: input.sorts,
    page: { ...input.page, fields: input.fields, search: "" },
  });
  expect(board.rows.map((r) => r.id)).toEqual(page.rows.map((r) => r.id));
  expect(board.page.filteredTotal).toBe(page.page.filteredTotal);
  const details = await ticketDetailsCommand.run(ctx, {
    page: { ...input.page, fields: input.fields, search: "" },
    filter: input.filter,
    sorts: input.sorts,
    groups: ["status"],
    reviews: true,
    relationships: false,
  });
  const wire = JSON.stringify(details);
  expect(wire).not.toMatch(/"(boardColumnConfigs|target|attributes|badgeItems)":/);
  const remote = presentTicketDetails(JSON.parse(wire));
  expect(remote.rows).toEqual(board.rows);
  expect(remote.page.groups).toEqual(board.page.groups);
  expect(board.rows[0].target).toBeDefined();
  expect(board.boardColumnConfigs).toBeDefined();
  expect(page.page.groups).toEqual([]);
  const last = await ticketPageCommand.run(ctx, { ...input, page: { limit: 25, offset: 25 } });
  expect(last.rows.map((row) => row.id)).toEqual(["ticket-1"]);
  await reviewCommand.run(ctx, { requestId: requests.get("ticket-26")!, response: { confirmed: true } });
  expect((await ticketPageCommand.run(ctx, input)).page.filteredTotal).toBe(25);
});

test("Ticket projections use stable IDs, projected tags and global counts even with a one-row window", async () => {
  const storage = createMemoryStorage();
  const ctx = makeCommandContext({ storage, params: {} });
  const createdAt = "2026-01-01T10:00:00Z";
  for (const [id, statusId] of [
    ["one", "ready"],
    ["two", "blocked"],
  ]) {
    await putTicket(storage, {
      id,
      title: "Shared title",
      shorthand: `T-${id}`,
      content: "# Shared title",
      statusId,
      parentId: id === "two" ? "one" : null,
      tags: { "default-priority": "default-priority-high" },
      archived: false,
      createdAt,
      updatedAt: createdAt,
    });
  }
  const input = {
    fields: ["priority"],
    groups: ["status"],
    search: "shared",
    searchFields: ["title"],
    page: { offset: 0, limit: 1 },
  };
  const page = await ticketPageCommand.run(ctx, input);
  expect(page.rows.map(({ values }) => values)).toEqual([{ priority: "default-priority-high" }]);
  expect(page.page.groups).toEqual(
    expect.arrayContaining([
      { field: "status", value: "ready", count: 1 },
      { field: "status", value: "blocked", count: 1 },
    ]),
  );
  const result = await ticketPageCommand.run(ctx, {
    ...input,
    search: "",
    filter: { conjunction: "and", rules: [{ attributeId: "id", condition: "is", value: "two" }] },
  });
  expect(result.rows.map((row) => row.id)).toEqual(["two"]);
  const roots = await ticketPageCommand.run(ctx, {
    ...input,
    filter: { conjunction: "and", rules: [{ attributeId: "parentId", condition: "is-empty" }] },
  });
  for (const [attributeId, condition, value, expected] of [
    ["parentId", "is-empty", undefined, ["one"]],
    ["parentId", "is", "one", ["two"]],
    ["id", "is", "two", ["two"]],
  ] as const) {
    const filter = { conjunction: "and" as const, rules: [{ attributeId, condition, value }] };
    const page = { limit: 25, offset: 0, fields: ["title", "id"], search: "" };
    const board = await queryTickets(ctx, { filter, page });
    const details = await ticketDetailsCommand.run(ctx, { filter, page });
    const projected = await ticketPageCommand.run(ctx, { filter, page, fields: ["id"] });
    expect(board.rows.map((r) => r.id)).toEqual([...expected]);
    expect(details.tickets.map((r) => r.id)).toEqual([...expected]);
    expect(projected.rows.map((r) => r.id)).toEqual([...expected]);
  }
  expect(roots.page.filteredTotal).toBe(1);
  expect(roots.rows[0].id).toBe("one");
  await expect(
    ticketPageCommand.run(ctx, {
      ...input,
      filter: { conjunction: "and", rules: [{ attributeId: "status", condition: "contains", value: "ready" }] },
    }),
  ).rejects.toThrow("Invalid filter");
  await expect(ticketPageCommand.run(ctx, { ...input, fields: ["content"] })).rejects.toThrow("Unknown ticket field");
  await expect(ticketPageCommand.run(ctx, { ...input, groups: ["unknown"] })).rejects.toThrow("Unknown ticket field");
  await expect(ticketPageCommand.run(ctx, { ...input, page: { ...input.page, revision: "obsolete" } })).rejects.toThrow(
    "stale",
  );
  // The ticket key is for exact filtering, while search matches the displayed shorthand.
  await putTicket(storage, {
    id: "hidden-uuid-fragment",
    title: "A different title",
    shorthand: "T-3",
    content: "# A different title",
    statusId: "ready",
    archived: false,
    createdAt,
    updatedAt: createdAt,
  });
  const search = { ...input, searchFields: ["id"], search: "hidden-uuid-fragment" };
  expect((await ticketPageCommand.run(ctx, search)).page.filteredTotal).toBe(0);
  expect((await ticketPageCommand.run(ctx, { ...search, search: "T-3" })).page.filteredTotal).toBe(1);
});

test("saved ID sorts and filters use ticket paths while projected values keep stable keys", async () => {
  const storage = createMemoryStorage();
  const ctx = makeCommandContext({ storage, params: {} });
  for (const [id, shorthand] of [
    ["z-key", "T-1"],
    ["a-key", "T-2"],
  ]) {
    await putTicket(storage, {
      id,
      shorthand,
      title: id,
      content: "# Ticket",
      statusId: "ready",
      archived: false,
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
    });
  }
  const page = { limit: 2, offset: 0, fields: ["id"], search: "" };
  const sorts = [{ attributeId: "id", direction: "asc" as const }];
  const expected = ["z-key", "a-key"];
  expect((await queryTickets(ctx, { page, sorts })).rows.map((row) => row.id)).toEqual(expected);
  expect((await ticketDetailsCommand.run(ctx, { page, sorts })).tickets.map((row) => row.id)).toEqual(expected);
  const projected = await ticketPageCommand.run(ctx, { page, sorts, fields: ["id"] });
  expect(projected.rows.map((row) => row.values.id)).toEqual(expected);
  for (const [condition, value, matches] of [
    ["is", "T-1", ["z-key"]],
    ["is", "z-key", ["z-key"]],
    ["is-not", "T-1", ["a-key"]],
    ["is-not", "z-key", ["a-key"]],
    ["contains", "T-", expected],
    ["contains", "key", []],
  ] as const) {
    const filter = { conjunction: "and" as const, rules: [{ attributeId: "id", condition, value }] };
    expect((await queryTickets(ctx, { page, filter, sorts })).rows.map((row) => row.id)).toEqual([...matches]);
    const result = await ticketPageCommand.run(ctx, { page, filter, sorts, fields: ["id"] });
    expect(result.rows.map((row) => row.values.id)).toEqual([...matches]);
  }
});

test("ticket discovery on a fresh project reads default fields without seeding or repairing storage", async () => {
  const storage = createMemoryStorage();
  await storage.records.defineIndexes(plannerStorageIndexes());
  const ctx = makeCommandContext({ storage, params: {} });
  const refuse = async () => {
    throw new Error("Unexpected background write");
  };
  storage.set = refuse;
  storage.records.defineIndexes = refuse;
  const input = { fields: ["title", "priority"], page: { limit: 25, offset: 0 } };
  expect((await ticketPageCommand.run(ctx, input)).rows).toEqual([]);
  await expect(ticketPageCommand.run(ctx, { ...input, page: { ...input.page, revision: "stale" } })).rejects.toThrow(
    "stale",
  );
});
