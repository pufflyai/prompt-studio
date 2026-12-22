import { expect, test } from "bun:test";
import { putTag } from "../data/collections";
import { plannerStorage } from "../data/planner-storage.fixture";

import { putTicket } from "../data/ticket-context.fixture";
import { makeCommandContext } from "./command-context.fixture";
import { queryTickets } from "./query-tickets";

const groupedBoard = async () => {
  const storage = plannerStorage();
  const ctx = makeCommandContext({ storage, params: {} });
  await putTag(storage, {
    id: "track",
    name: "Track",
    type: "single_select",
    sortOrder: 7,
    options: ["alpha", "beta"].map((id, sortOrder) => ({
      id,
      name: id,
      color: "blue",
      sortOrder,
      icon: null,
      description: null,
    })),
  });
  for (const [position, statusId, values] of [
    ["a", "ready", ["alpha", "beta"]],
    ["b", "backlog", ["beta"]],
    ["c", "ready", ["removed"]],
    ["d", "backlog", ["alpha"]],
  ] as const) {
    await putTicket(storage, {
      id: position,
      shorthand: `T-${position}`,
      title: position,
      content: `# ${position}`,
      statusId,
      tags: { track: [...values] },
      position,
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
      archived: false,
    });
  }
  return ctx;
};
const settings = { viewMode: "board" as const, columnGrouping: "track", rowGrouping: "status", displayProperties: [] };
const page = {
  limit: 1,
  offset: 0,
  fields: ["title"],
  search: "",
  presentation: {
    track: {
      emptyGroup: "No track",
      options: [
        { value: "alpha", label: "Team Blue" },
        { value: "beta", label: "Team Red" },
      ],
    },
  },
};
test("Board rolls up nested groups before excluding collapsed columns and paging", async () => {
  const ctx = await groupedBoard();
  const result = await queryTickets(ctx, { settings, page: { ...page, collapsedGroups: ["alpha", "No track"] } });
  expect(result.rows.map((row) => row.id)).toEqual(["b"]);
  expect(result.page).toMatchObject({ total: 4, filteredTotal: 1, cursor: null });
  expect(result.page.groups).toHaveLength(7);
  expect(result.page.groups).toContainEqual({ field: "track", value: "alpha", count: 2 });
  expect(result.page.groups).toContainEqual({ field: "track", value: null, count: 1 });
  expect(result.page.groups).toContainEqual({
    field: "status",
    value: "backlog",
    count: 1,
    parent: { field: "track", value: "alpha" },
  });
  const statistic = result.page.statistics?.track;
  expect(statistic?.type === "top-values" && statistic.values.map(({ label, count }) => [label, count])).toEqual([
    ["alpha", 2],
    ["beta", 1],
  ]);
});
test("Board pages by the first active grouping and keeps counts when all rows are hidden", async () => {
  const ctx = await groupedBoard();
  const rows = { ...settings, columnGrouping: "none", rowGrouping: "track" };
  const initial = { ...page, collapsedGroups: ["alpha"] };
  const first = await queryTickets(ctx, { settings: rows, page: initial });
  expect(first.rows.map((row) => row.id)).toEqual(["b"]);
  expect(first.page.groups).toHaveLength(3);
  const next = await queryTickets(ctx, {
    settings: rows,
    page: { ...initial, offset: 1, revision: first.page.revision, cursor: first.page.cursor! },
  });
  expect(next.rows.map((row) => row.id)).toEqual(["c"]);
  const hidden = await queryTickets(ctx, {
    settings: rows,
    page: { ...page, collapsedGroups: ["alpha", "beta", "No track"] },
  });
  expect(hidden.page).toMatchObject({ total: 4, filteredTotal: 0, cursor: null, groups: first.page.groups });
  expect(hidden.rows).toHaveLength(0);
});
test("Board searches presentation labels and groups missing options under their parent", async () => {
  const ctx = await groupedBoard();
  const swapped = { ...settings, columnGrouping: "status", rowGrouping: "track" };
  const all = await queryTickets(ctx, { settings: swapped, page });
  expect(all.page.groups).toContainEqual({
    field: "track",
    value: null,
    count: 1,
    parent: { field: "status", value: "ready" },
  });
  const result = await queryTickets(ctx, {
    settings: swapped,
    page: { ...page, searchFields: ["track"], search: "TEAM Blue", limit: 10 },
  });
  expect(result.rows.map((row) => row.id)).toEqual(["a", "d"]);
  expect(result.page).toMatchObject({ total: 4, filteredTotal: 2 });
});
