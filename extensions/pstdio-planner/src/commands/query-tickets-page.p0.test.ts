import { expect, test } from "bun:test";
import { createMemoryStorage } from "@pstdio/sdk/testing";
import { putTag } from "../data/collections";
import { DEFAULT_TAGS } from "../data/seed";
import { nativeTicketViewIndex } from "../data/storage-indexes";
import { putTicket } from "../data/ticket-context.fixture";
import { createDeadlineCommand } from "../milestones/deadline-commands";
import { milestonePlacements } from "../milestones/store";
import { makeCommandContext } from "./command-context.fixture";
import { queryTickets } from "./query-tickets";

test("Board restarts an unpinned read when a ticket syncs and rejects a stale pinned revision", async () => {
  const storage = createMemoryStorage();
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
  const query = storage.records.query.bind(storage.records);
  let syncPending = true;
  storage.records.query = async (input) => {
    if (syncPending && input.index === nativeTicketViewIndex && input.revision !== undefined) {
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
    "revision is stale",
  );
});

test("Board stops when its scoped storage read is cancelled", async () => {
  const storage = createMemoryStorage();
  const ctx = makeCommandContext({ storage, params: {} });
  const query = storage.records.query.bind(storage.records);
  const cancelled = new DOMException("The view closed", "AbortError");
  let pageReads = 0;
  storage.records.query = async (input) => {
    if (input.index === nativeTicketViewIndex && input.revision !== undefined) {
      pageReads++;
      throw cancelled;
    }
    return query(input);
  };

  await expect(queryTickets(ctx, {})).rejects.toBe(cancelled);
  expect(pageReads).toBe(1);
});

test("Board milestone date controls select active tickets with that date", async () => {
  const storage = createMemoryStorage();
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

  expect(result.rows.map(({ id }) => id)).toEqual(["active"]);
});

test("Board selects late matching tickets and global counts without loading ticket bodies or collections", async () => {
  const storage = createMemoryStorage();
  let previous: string | undefined;
  for (let i = 0; i < 1003; i++) {
    const position = storage.positions.between(previous);
    previous = position;
    await putTicket(storage, {
      id: `ticket-${String(i).padStart(4, "0")}`,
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
  const ctx = makeCommandContext({ storage, params: {} });
  const collection = storage.collection.bind(storage);
  storage.collection = <T>(name: string) => {
    const items = collection<T>(name);
    if (
      !["tickets", "planner-review-requests", "planner-review-request-outcomes", "timeline.placements"].includes(name)
    )
      return items;
    return {
      ...items,
      list: async () => {
        throw new Error(`Unbounded ${name}`);
      },
      ...(name === "tickets"
        ? {
            get: async () => {
              throw new Error("Board loaded a ticket body");
            },
          }
        : {}),
    };
  };
  storage.records.list = async () => {
    throw new Error("Unbounded records");
  };
  const query = storage.records.query.bind(storage.records);
  const selectedFields: string[][] = [];
  storage.records.query = (input) => {
    if (input.index === nativeTicketViewIndex || input.index === "ticket-view") selectedFields.push(input.fields ?? []);
    return query(input);
  };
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

test("Board filter counts include unloaded tickets and count multi-select options independently", async () => {
  const storage = createMemoryStorage();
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
  const second = await queryTickets(ctx, {
    page: { ...page, offset: 1, cursor: first.page.cursor!, revision: first.page.revision },
  });
  expect(second.rows.map(({ id }) => id)).toEqual(["b"]);
  expect(second.page.statistics).toEqual(first.page.statistics);
});

test("Board does not resolve hidden relationship badges or query reviews for an empty page", async () => {
  const storage = createMemoryStorage();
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
  const aggregate = storage.records.aggregate;
  storage.records.aggregate = async (query) => {
    if (query.index === "review-request-state") throw new Error("Unrequested reviews must not be counted");
    return aggregate(query);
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
  const storage = createMemoryStorage();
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

test("filter statistics share bounded counts across single-select fields and preserve independent option totals", async () => {
  const storage = createMemoryStorage();
  const ctx = makeCommandContext({ storage, params: {} });
  const dimensions = new Map([
    ["color", ["z", "a"]],
    ["size", ["big", "small"]],
    ["shape", ["round", "square"]],
    ["wide", Array.from({ length: 22 }, (_, id) => String(id))],
    ["wider", Array.from({ length: 22 }, (_, id) => String(id))],
    ["tail", ["𐌀", "\ue001"]],
  ]);
  for (const [id, values] of dimensions)
    await putTag(storage, {
      id,
      name: id,
      type: "single_select",
      sortOrder: 0,
      options: values.map((id, sortOrder) => ({
        id,
        name: id,
        sortOrder,
        color: "blue",
        icon: null,
        description: null,
      })),
    });
  const assignments: Record<string, string[]>[] = [
    { color: ["z"], size: ["big"], shape: ["square"], tail: ["𐌀"] },
    { color: ["z"], size: ["small"], shape: ["round"], tail: ["\ue001"] },
    { color: ["a"], size: ["small"], shape: ["square"], wide: ["2"], wider: ["1"] },
    { color: ["retired"], size: ["big"] },
    {},
  ];
  for (const [i, tags] of assignments.entries()) {
    await putTicket(storage, {
      id: `row-${i}`,
      shorthand: `T-${i}`,
      title: "Test",
      content: "# Test",
      statusId: "ready",
      tags,
      archived: false,
      position: String(i),
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
    });
  }
  const requests: string[][] = [];
  const aggregate = storage.records.aggregate.bind(storage.records);
  storage.records.aggregate = async (input) => {
    if (Array.isArray(input.groupBy) && input.groupBy.length > 1) {
      requests.push(input.groupBy);
      expect(input.groupLimit).toBe(500);
    }
    return aggregate(input);
  };
  const response = await queryTickets(ctx, { page: { limit: 0, offset: 0, fields: ["title"], search: "" } });
  const totals = (id: string) => {
    const statistic = response.page.statistics?.[id];
    if (statistic?.type !== "top-values") throw Error("Expected filter statistic");
    return statistic.values.map(({ label, count }) => [label, count]);
  };
  expect(requests.some((fields) => fields.filter((field) => field.startsWith("tag:")).length >= 2)).toBe(true);
  expect(requests.some((fields) => fields.includes("tag:wide") && fields.includes("tag:wider"))).toBe(false);
  expect(totals("wide")).toEqual([["2", 1]]);
  expect(totals("wider")).toEqual([["1", 1]]);
  expect(totals("color")).toEqual([
    ["a", 1],
    ["z", 2],
  ]);
  expect(totals("size")).toEqual([
    ["big", 2],
    ["small", 2],
  ]);
  expect(totals("shape")).toEqual([
    ["round", 1],
    ["square", 2],
  ]);
  expect(totals("tail")).toEqual([
    ["\ue001", 1],
    ["𐌀", 1],
  ]);
});

test("dense UUID tag combinations keep repeated filter results small enough for local reuse", async () => {
  const storage = createMemoryStorage();
  const ctx = makeCommandContext({ storage, params: {} });
  for (const tag of DEFAULT_TAGS) await putTag(storage, tag());
  const dimensions = [6, 7, 7].map((size) => Array.from({ length: size }, () => crypto.randomUUID()));
  for (const [index, values] of dimensions.entries()) {
    await putTag(storage, {
      id: `dense-${index}`,
      name: `Dense ${index}`,
      type: "single_select",
      sortOrder: 100 + index,
      options: values.map((id, sortOrder) => ({
        id,
        name: id,
        sortOrder,
        color: "blue",
        icon: null,
        description: null,
      })),
    });
  }
  let i = 0;
  for (const a of dimensions[0])
    for (const b of dimensions[1])
      for (const c of dimensions[2]) {
        i++;
        await putTicket(storage, {
          id: `row-${i}`,
          shorthand: `T-${i}`,
          title: "Test",
          content: "# Test",
          statusId: "ready",
          tags: { "dense-0": [a], "dense-1": [b], "dense-2": [c] },
          archived: false,
          position: String(i),
          createdAt: "2026-01-01",
          updatedAt: "2026-01-01",
        });
      }
  const aggregate = storage.records.aggregate.bind(storage.records);
  const requests: string[] = [];
  storage.records.aggregate = async (input) => {
    const result = await aggregate(input);
    if (JSON.stringify(input.groupBy ?? "").includes("tag:dense-")) {
      requests.push(JSON.stringify(input));
      expect(JSON.stringify(input).length + JSON.stringify(result).length).toBeLessThan(32768 - 2048);
    }
    return result;
  };
  const page = { limit: 0, offset: 0, fields: ["title"], search: "" };
  const first = await queryTickets(ctx, { page });
  const initial = requests.splice(0);
  expect(initial.length).toBeGreaterThan(0);
  const second = await queryTickets(ctx, { page });
  expect(requests).toEqual(initial);
  expect(first.page.statistics).toEqual(second.page.statistics);
  for (const [index, values] of dimensions.entries()) {
    const stat = second.page.statistics?.[`dense-${index}`];
    if (stat?.type !== "top-values") throw Error("Expected dense option counts");
    expect(stat.values.map(({ count }) => count)).toEqual(values.map(() => 294 / values.length));
  }
});
