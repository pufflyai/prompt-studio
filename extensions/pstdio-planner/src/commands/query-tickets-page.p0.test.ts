import { expect, test } from "bun:test";
import { putTag } from "../data/collections";
import { createTicketRecordStorage, plannerStorage } from "../data/planner-storage.fixture";

import { putTicket } from "../data/ticket-context.fixture";
import { createDeadlineCommand } from "../milestones/deadline-commands";
import { milestonePlacements } from "../milestones/store";
import { makeCommandContext } from "./command-context.fixture";
import { queryTickets } from "./query-tickets";

test("Board restarts an unpinned read when a ticket syncs and rejects a stale pinned revision", async () => {
  const storage = plannerStorage();
  const ctx = makeCommandContext({ storage, params: {} });
  const ticket = {
    id: "synced-ticket",
    shorthand: "T-1",
    title: "Synced ticket",
    content: "# Synced ticket",
    statusId: "ready",
    archived: false,
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
  };
  const models = storage.records.readModels;
  const query = models.project.bind(models);
  let syncPending = true;
  models.project = async (input) => {
    if (syncPending && input.fields?.includes("title")) {
      syncPending = false;
      await putTicket(storage, ticket);
    }
    return query(input);
  };
  const page = { limit: 10, offset: 0, fields: ["title"], search: "" };
  const result = await queryTickets(ctx, { page });
  expect(result.rows.map(({ title }) => title)).toEqual(["Synced ticket"]);

  await putTicket(storage, { ...ticket, content: "# Updated ticket" });
  await expect(queryTickets(ctx, { page: { ...page, revision: result.page.revision } })).rejects.toThrow(
    "model_read_stale",
  );
});

test("Board stops when its scoped storage read is cancelled", async () => {
  const storage = plannerStorage();
  const ctx = makeCommandContext({ storage, params: {} });
  const models = storage.records.readModels;
  const query = models.project.bind(models);
  const cancelled = new DOMException("The view closed", "AbortError");
  let pageReads = 0;
  models.project = async (input) => {
    if (input.fields?.includes("title")) {
      pageReads++;
      throw cancelled;
    }
    return query(input);
  };

  await expect(queryTickets(ctx, {})).rejects.toBe(cancelled);
  expect(pageReads).toBe(1);
});

test("Board milestone date controls select active tickets with that date", async () => {
  const storage = plannerStorage();
  const ctx = makeCommandContext({ storage, params: {} });
  const deadline = (await createDeadlineCommand.run(ctx, { name: "Release", date: "2030-01-02" }))!;
  for (const archived of [false, true]) {
    const id = archived ? "archived" : "active";
    await putTicket(storage, {
      id,
      shorthand: archived ? "T-2" : "T-1",
      title: id,
      content: `# ${id}`,
      statusId: "ready",
      archived,
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
    });
    await milestonePlacements(storage).put(id, { ticketId: id, deadlineId: deadline.id });
  }

  const result = await queryTickets(ctx, {
    filter: {
      conjunction: "and",
      rules: [{ attributeId: "milestoneDate", condition: "is", value: "2030-01-02" }],
    },
    sorts: [{ attributeId: "milestoneDate", direction: "asc" }],
    page: { limit: 10, offset: 0, fields: ["milestoneDate"], searchFields: ["milestoneDate"], search: "2030" },
  });

  expect(result.page.statistics?.milestone).toMatchObject({
    values: [{ label: deadline.id, count: 1, percentage: 100 }],
  });
  expect(result.page.statistics?.milestoneState).toMatchObject({
    values: [{ label: "open", count: 1, percentage: 100 }],
  });
  expect(result.rows.map(({ id }) => id)).toEqual(["active"]);
  for (const condition of ["is-on-or-after", "is-on-or-before"] as const) {
    const inclusive = await queryTickets(ctx, {
      filter: { conjunction: "and", rules: [{ attributeId: "milestoneDate", condition, value: "2030-01-02" }] },
    });
    expect(inclusive.rows.map((row) => row.id)).toEqual(["active"]);
  }
});

const largeBoard = async () => {
  const storage = plannerStorage();
  let previous: string | undefined;
  const tickets = [];
  for (let i = 0; i < 1003; i++) {
    const position = storage.records.positions.between(previous ?? null, null);
    previous = position;
    tickets.push({
      id: `ticket-${String(i).padStart(4, "0")}`,
      parentId: i === 1002 ? "ticket-0000" : undefined,
      shorthand: `T-${i + 1}`,
      title: "Stored title",
      content: `# ${i > 999 ? "Late match" : "Background"} ${i}\n\n${"Body. ".repeat(1000)}`,
      statusId: i > 999 ? "ready" : "backlog",
      archived: false,
      position,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
  }
  await createTicketRecordStorage(tickets, storage);
  const ctx = makeCommandContext({ storage, params: {} });
  const get = storage.records.get.bind(storage.records);
  const getMany = storage.records.getMany.bind(storage.records);
  const guard = (id: string) => {
    if (id.includes("ticket-0") || id.includes("ticket-1")) throw new Error("Board loaded a ticket body");
  };
  storage.records.get = async (id, ...args) => {
    guard(id);
    return get(id, ...args);
  };
  storage.records.getMany = async (ids, ...args) => {
    ids.forEach(guard);
    return getMany(ids, ...args);
  };
  const read = storage.records.query.bind(storage.records);
  storage.records.query = async (input, ...args) => {
    if (
      !input.limit ||
      input.limit > 500 ||
      [
        "tickets",
        "ticket",
        "planner-review-requests",
        "planner-review-request-outcomes",
        "timeline.placements",
      ].includes(input.kind)
    )
      throw new Error("Unbounded read or ticket body query");
    return read(input, ...args);
  };
  const models = storage.records.readModels;
  const project = models.project.bind(models);
  const selectedFields: string[][] = [];
  models.project = (input, ...args) => {
    if (input.limit && input.limit > 500) throw new Error("Unbounded projection");
    selectedFields.push([...(input.fields ?? [])]);
    return project(input, ...args);
  };
  return { ctx, selectedFields };
};

test("Board selects late matching tickets and global counts without loading ticket bodies or collections", async () => {
  const { ctx, selectedFields } = await largeBoard();
  const result = await queryTickets(ctx, {
    filter: { conjunction: "and", rules: [{ attributeId: "title", condition: "contains", value: "Late match" }] },
    page: { limit: 2, offset: 0, fields: ["id", "status"], search: "" },
    settings: { viewMode: "board", columnGrouping: "status", rowGrouping: "none", displayProperties: ["id"] },
  } as never);
  expect(result.rows.map((row) => row.title)).toEqual(["Late match 1000", "Late match 1001"]);
  expect(result.page?.total).toBe(3);
  expect(result.page?.groups).toContainEqual({ field: "status", value: "ready", count: 3 });
  expect(result.page?.cursor).toBeString();
  expect(result.rows.map((row) => row.resource.extensionId)).toEqual(["pstdio.planner", "pstdio.planner"]);
  expect(selectedFields.flat()).not.toContain("needsAttention");
  expect(selectedFields.flat()).not.toContain("reviewRequests");
}, 20_000);

test("Board searches ticket numbers and parent breadcrumbs with bounded identity reads", async () => {
  const { ctx } = await largeBoard();
  const batches: number[] = [];
  const identities = ctx.resources.identityMany;
  ctx.resources.identityMany = async (input) => {
    if (input.ids.length > 100) throw new Error("Unbounded number lookup");
    batches.push(input.ids.length);
    return identities(input);
  };
  const page = { limit: 1, offset: 0, fields: ["id"], searchFields: ["id"], search: "t-100" };
  const numbers = await queryTickets(ctx, { page });
  expect(numbers.page.filteredTotal).toBe(5);
  expect(numbers.rows[0]?.attributes.id).toBe("T-100");
  expect(numbers.page.cursor).toBeString();
  const next = await queryTickets(ctx, {
    page: { ...page, cursor: numbers.page.cursor!, revision: numbers.page.revision },
  });
  expect(next.rows[0]?.attributes.id).toBe("T-1000");
  expect(next.page.filteredTotal).toBe(5);
  expect(batches).toContain(100);
  const descendant = await queryTickets(ctx, { page: { ...page, search: "T-1 / T-1003" } });
  expect(descendant.page.filteredTotal).toBe(1);
  expect(descendant.rows[0]?.attributes.id).toBe("T-1 / T-1003");
}, 20_000);

test("Board filter counts include unloaded tickets and count multi-select options independently", async () => {
  const storage = plannerStorage();
  const ctx = makeCommandContext({ storage, params: {} });
  await putTag(storage, {
    id: "labels",
    name: "Labels",
    type: "multi_select",
    sortOrder: 0,
    options: ["defect", "urgent"].map((id, sortOrder) => ({
      id,
      name: id,
      color: "blue",
      sortOrder,
      icon: null,
      description: null,
    })),
  });
  for (const [position, title, statusId, labels] of [
    ["a", "Matching A", "ready", ["defect", "urgent"]],
    ["b", "Matching B", "ready", ["urgent"]],
    ["c", "Matching C", "backlog", ["defect"]],
    ["d", "Excluded D", "ready", ["defect", "urgent"]],
  ] as const) {
    await putTicket(storage, {
      id: position,
      shorthand: `T-${position}`,
      title,
      content: `# ${title}`,
      statusId,
      tags: { labels: [...labels] },
      archived: false,
      position,
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
    });
  }
  const page = { limit: 1, offset: 0, fields: ["title"], searchFields: ["title"], search: "Matching" };
  const requested: string[] = [];
  const models = storage.records.readModels;
  const summarize = models.summarize.bind(models);
  models.summarize = (input, ...args) => {
    requested.push(input.summary);
    return summarize(input, ...args);
  };
  const first = await queryTickets(ctx, { page });
  expect(first.rows.map(({ id }) => id)).toEqual(["a"]);
  const counts = (field: string) => {
    const statistic = first.page.statistics?.[field];
    return statistic?.type === "top-values"
      ? Object.fromEntries(statistic.values.map(({ label, count }) => [label, count]))
      : undefined;
  };
  expect(counts("status")).toEqual({ ready: 2, backlog: 1 });
  expect(counts("labels")).toEqual({ defect: 2, urgent: 2 });
  expect(counts("archived")).toEqual({ active: 3 });
  expect(counts("milestone")).toEqual({});
  expect(counts("milestoneState")).toEqual({ unscheduled: 3 });
  expect(counts("reviewRequests")).toEqual({});
  expect(counts("needsAttention")).toEqual({ no: 3 });
  expect(requested.filter((name) => name.startsWith("milestone"))).toEqual([]);
  expect(requested.filter((name) => name === "attentionAndReviews")).toHaveLength(1);
  const second = await queryTickets(ctx, {
    page: { ...page, offset: 1, cursor: first.page.cursor!, revision: first.page.revision },
  });
  expect(second.rows.map(({ id }) => id)).toEqual(["b"]);
  expect(second.page.statistics).toEqual(first.page.statistics);
  const numbered = await queryTickets(ctx, {
    page: { ...page, searchFields: ["id"], search: "T-b" },
    sorts: [{ attributeId: "title", direction: "desc" }],
  });
  expect(numbered.rows.map(({ id }) => id)).toEqual(["b"]);
  expect(numbered.page.statistics?.labels).toMatchObject({
    type: "top-values",
    values: [{ label: "urgent", count: 1, percentage: 100 }],
  });
  const combined = await queryTickets(ctx, { page: { ...page, searchFields: ["title", "id"], search: "T-c" } });
  expect(combined.rows.map(({ id }) => id)).toEqual(["c"]);
});

test("Board does not resolve hidden relationship badges or query reviews for an empty page", async () => {
  const storage = plannerStorage();
  const ctx = makeCommandContext({ storage, params: {} });
  await putTicket(storage, {
    id: "visible",
    shorthand: "T-1",
    title: "Visible",
    content: "# Visible",
    statusId: "ready",
    archived: false,
    position: "a",
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
  });
  ctx.resources.queryRelated = async () => {
    throw new Error("Hidden links must not be resolved");
  };
  const models = storage.records.readModels;
  const prepare = models.prepare.bind(models);
  models.prepare = async (input, ...args) => {
    if (input.bundle === "reviews") throw new Error("Unrequested reviews must not be counted");
    return prepare(input, ...args);
  };
  const input = {
    page: { limit: 100, offset: 0, fields: ["id", "priority"], search: "" },
    settings: {
      viewMode: "board",
      columnGrouping: "status",
      rowGrouping: "none",
      displayProperties: ["id", "priority"],
    },
  } as const;
  const visible = await queryTickets(ctx, input as never);
  expect(visible.rows.map(({ id }) => id)).toEqual(["visible"]);
  const empty = await queryTickets(ctx, {
    ...input,
    page: { ...input.page, fields: ["reviewRequests"] },
    filter: { conjunction: "and", rules: [{ attributeId: "status", condition: "is-any-of", value: ["done"] }] },
  } as never);
  expect(empty.rows).toEqual([]);
  expect(empty.page.total).toBe(0);
});

test.each([
  "created",
  "updated",
])("Board preserves viewer-zone ordering for historical date-only %s metadata", async (attributeId) => {
  const storage = plannerStorage();
  for (const [id, date] of [
    ["calendar", "2026-01-01"],
    ["instant", "2026-01-01T03:00:00.000Z"],
  ]) {
    await putTicket(storage, {
      id,
      shorthand: `T-${id}`,
      title: id,
      content: `# ${id}`,
      statusId: "ready",
      archived: false,
      position: id,
      createdAt: date,
      updatedAt: date,
    });
  }
  const ctx = makeCommandContext({ storage, params: {} });
  const result = await queryTickets(ctx, {
    sorts: [{ attributeId, direction: "asc" }],
    page: {
      limit: 100,
      offset: 0,
      fields: ["id"],
      search: "",
      viewer: { locale: "en-US", timeZone: "America/New_York", now: "2026-01-01T00:00:00.000Z" },
    },
    settings: { viewMode: "list", columnGrouping: "none", rowGrouping: "none", displayProperties: ["id"] },
  } as never);
  expect(result.rows.map(({ id }) => id)).toEqual(["instant", "calendar"]);
});

test("Board filters on the current parent shorthand before counting and paging", async () => {
  const storage = plannerStorage();
  const ctx = makeCommandContext({ storage, params: {} });
  const save = (id: string, shorthand: string, parentId?: string, aliases?: string[]) =>
    putTicket(storage, {
      id,
      shorthand,
      parentId,
      aliases,
      title: id,
      content: `# ${id}`,
      statusId: "ready",
      archived: false,
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
    });
  await save("parent", "T-1");
  await save("other", "T-10", undefined, ["T-1"]);
  await save("one", "T-2", "parent");
  await save("two", "T-3", "parent");
  await save("third", "T-4", "other");
  const query = (value: string, condition: "is" | "is-not" = "is") =>
    queryTickets(ctx, {
      filter: { conjunction: "and", rules: [{ attributeId: "parent", condition, value }] },
      page: { limit: 1, offset: 0, fields: ["parent"], search: "" },
    });
  const result = await query("t-1");
  expect(result.page.total).toBe(2);
  expect(result.rows).toHaveLength(1);
  expect(result.rows[0]!.attributes.parent).toBe("T-1");
  expect((await query("T-1", "is-not")).page.total).toBe(3);
  expect((await query("T-404")).page.total).toBe(0);
  await save("parent", "T-99", undefined, ["T-1"]);
  expect((await query("T-1")).page.total).toBe(0);
  expect((await query("T-99")).page.total).toBe(2);
});

test("Board matches visible ID breadcrumbs and parent numbers before paging, including renumbering", async () => {
  const storage = plannerStorage();
  const ctx = makeCommandContext({ storage, params: {} });
  const save = (id: string, shorthand: string, parentId?: string, aliases?: string[]) =>
    putTicket(storage, {
      id,
      shorthand,
      parentId,
      aliases,
      title: "Example",
      content: "# Example",
      statusId: "ready",
      archived: false,
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
    });
  await save("root-key", "PS-998");
  await save("branch-key", "PS-22", "root-key");
  await save("leaf-key", "PS-31", "branch-key");
  await save("other-key", "PS-2", undefined, ["PS-998"]);
  await save("orphan-key", "PS-40", "missing-key");
  const search = (term: string, field = "id", offset = 0) =>
    queryTickets(ctx, {
      page: { limit: 1, offset, fields: ["id", "parent"], searchFields: [field], search: term },
    });
  const filter = (
    attributeId: string,
    condition: "is" | "contains" | "does-not-contain" | "is-empty" | "is-not",
    value: string,
  ) =>
    queryTickets(ctx, {
      filter: { conjunction: "and", rules: [{ attributeId, condition, value }] },
      page: { limit: 1, offset: 0, fields: ["id", "parent"], search: "" },
    });
  const result = await search("s-99");
  expect(result.page.total).toBe(5);
  expect(result.page.filteredTotal).toBe(3);
  expect(result.rows).toHaveLength(1);
  expect((await search("PS-998", "id", 2)).rows).toHaveLength(1);
  expect((await search("22 / ps-31")).rows[0]?.attributes.id).toBe("PS-998 / PS-22 / PS-31");
  expect((await search("root-key", "parent")).page.filteredTotal).toBe(0);
  expect((await search("-99", "parent")).rows[0]?.id).toBe("branch-key");
  expect((await filter("parent", "contains", "s-2")).rows[0]?.id).toBe("leaf-key");
  expect((await filter("parent", "does-not-contain", "s-2")).page.total).toBe(4);
  expect((await filter("parent", "is-empty", "")).page.total).toBe(3);
  expect((await filter("id", "is", "ps-998 / ps-22")).rows[0]?.id).toBe("branch-key");
  expect((await filter("id", "is-not", "ps-998 / ps-22")).page.total).toBe(4);
  await save("root-key", "PS-57", undefined, ["PS-998"]);
  expect((await search("PS-998")).page.filteredTotal).toBe(0);
  expect((await search("PS-57")).page.filteredTotal).toBe(3);
  await save("branch-key", "PS-22", "other-key");
  expect((await search("PS-57")).page.filteredTotal).toBe(1);
  expect((await search("PS-2 / PS-22")).page.filteredTotal).toBe(2);
}, 15000);
