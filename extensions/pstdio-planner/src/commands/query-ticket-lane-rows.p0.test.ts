import { expect, test } from "bun:test";
import { createMemoryStorage } from "@pstdio/sdk/testing";
import { putTag } from "../data/collections";
import { seedDefaultStatuses, seedDefaultTags } from "../data/seed";
import { plannerStorageIndexes } from "../data/storage-indexes";
import { countStorageWrites } from "../data/storage-writes.fixture";
import { putTicket } from "../data/ticket-context.fixture";
import type { Ticket } from "../data/types";
import { makeCommandContext } from "./command-context.fixture";
import { discloseParent, parentLaneOptions, queryParentLane } from "./parent-lane";
import { queryTicketLaneRowsCommand, readTicketLaneDetailsCommand } from "./query-ticket-lane-rows";

test("pages eligible parent tickets and counts direct children outside the selected tag option", async () => {
  const storage = createMemoryStorage();
  const ctx = makeCommandContext({ storage, params: {} });
  let sequence = 0;
  const add = async (id: string, fields: Partial<Ticket> = {}) => {
    sequence++;
    await putTicket(storage, {
      id,
      shorthand: `T-${sequence}`,
      title: id,
      content: `# ${id}`,
      position: String(sequence).padStart(3, "0"),
      statusId: "ready",
      archived: false,
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
      ...fields,
    });
  };
  const tag = (await seedDefaultTags(storage)).find(({ id }) => id === "default-type")!;
  const binding = { tagId: tag.id, optionId: "default-type-feature" };
  const tags = { [binding.tagId]: binding.optionId, "default-priority": ["high", "urgent"] };
  await add("parent", { tags });
  await add("ordinary", { parentId: "parent" });
  await add("nested", { parentId: "parent", tags });
  await add("empty", { statusId: "blocked", tags });
  await add("late", { parentId: "parent", statusId: "blocked" });
  await add("grandchild", { parentId: "ordinary" });
  await add("dependency", { dependsOn: ["parent"] });
  await add("draft", { parentId: "parent", draft: true });
  await add("archived", { parentId: "parent", archived: true });
  await add("hidden", { tags, statusId: "backlog" });
  await add("orphaned", { tags, statusId: "removed-status" });
  await add("legacy-bug", {
    parentId: "parent",
    tags: { [binding.tagId]: ["default-type-bug", binding.optionId] },
  });
  const scope = { ...binding, columnKeys: ["ready", "blocked"] };
  const first = await queryTicketLaneRowsCommand.run(ctx, { ...scope, limit: 1 });
  expect(first).toMatchObject({
    baseRule: { attributeId: "type", condition: "has-none-of", value: [binding.optionId] },
  });
  const ids = [];
  let cursor: string | undefined;
  do {
    const page = (await queryTicketLaneRowsCommand.run(ctx, { ...scope, limit: 1, cursor }))!;
    ids.push(...page.rows.map((row) => [row.id, row.columnKey]));
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  expect(ids).toEqual([
    ["parent", "ready"],
    ["nested", "ready"],
    ["empty", "blocked"],
  ]);
  expect(await queryTicketLaneRowsCommand.run(ctx, { ...scope, rowId: "hidden" })).toMatchObject({
    rows: [],
    nextCursor: null,
  });
  expect(
    await queryTicketLaneRowsCommand.run(ctx, { ...scope, columnKeys: ["ready", "No statut"], rowId: "orphaned" }),
  ).toMatchObject({ rows: [{ id: "orphaned", columnKey: "No statut" }], nextCursor: null });
  const sorted = await queryTicketLaneRowsCommand.run(ctx, {
    ...scope,
    sorts: [{ attributeId: "title", direction: "asc" }],
  });
  expect(sorted?.rows.map((row) => row.id)).toEqual(["empty", "nested", "parent"]);
  const mixed = await readTicketLaneDetailsCommand.run(ctx, { ...scope, id: "parent", archived: "all", draft: "all" });
  expect(mixed?.linkedTicketCount).toBe(5);
  const details = (id: string) => readTicketLaneDetailsCommand.run(ctx, { ...scope, id });
  expect(await details("parent")).toEqual({
    shorthand: "T-1",
    optionId: binding.optionId,
    priority: ["high", "urgent"],
    linkedTicketCount: 3,
  });
  expect((await details("empty"))?.linkedTicketCount).toBe(0);
  expect(await details("ordinary")).toBeNull();
  expect(await details("legacy-bug")).toBeNull();
  expect(await details("hidden")).toBeNull();
});

test("uses an existing multi-select tag and clears the lane after its option is removed", async () => {
  const { storage, counter } = countStorageWrites(createMemoryStorage());
  const ctx = makeCommandContext({ storage, params: {} });
  const options = [
    { id: "initiative", name: "Initiative", color: "blue", sortOrder: 0, icon: null, description: null },
    { id: "milestone", name: "Milestone", color: "gray", sortOrder: 1, icon: null, description: null },
  ];
  const tag = { id: "planning-level", name: "Planning level", type: "multi_select" as const, sortOrder: 0, options };
  await putTag(storage, tag);
  await putTicket(storage, {
    id: "parent",
    shorthand: "T-1",
    title: "Parent",
    content: "",
    statusId: "ready",
    archived: false,
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
    tags: { [tag.id]: ["milestone", "initiative"] },
  });
  const scope = { tagId: tag.id, optionId: "initiative" };
  await queryTicketLaneRowsCommand.run(ctx, scope);
  counter.writes = 0;
  expect(await queryTicketLaneRowsCommand.run(ctx, scope)).toMatchObject({
    rows: [{ id: "parent", title: "Parent" }],
    baseRule: { attributeId: tag.id, condition: "has-none-of", value: ["initiative"] },
  });
  expect(await readTicketLaneDetailsCommand.run(ctx, { ...scope, id: "parent" })).toMatchObject({
    linkedTicketCount: 0,
  });
  expect(counter.writes).toBe(0);

  const query = storage.records.query.bind(storage.records);
  let deleting = true;
  storage.records.query = async (input) => {
    if (deleting && input.index === "ticket-view" && input.fields?.includes("id")) {
      deleting = false;
      await putTag(storage, { ...tag, options: [options[1]!] });
    }
    return query(input);
  };
  expect(await queryTicketLaneRowsCommand.run(ctx, scope)).toMatchObject({ rows: [], baseRule: undefined });
  await putTag(storage, tag);
  deleting = true;
  expect(await readTicketLaneDetailsCommand.run(ctx, { ...scope, id: "parent" })).toBeNull();

  // Sync restores the configured option just after its missing definition was read.
  ctx.settings.get = async () => "initiative";
  let restoring = true;
  storage.records.query = async (input) => {
    const page = await query(input);
    if (restoring && input.index === "definitions:ticket-tags") {
      restoring = false;
      await putTag(storage, tag);
    }
    return page;
  };
  const lane = { projectId: ctx.projectId, viewId: "tickets", columnKeys: ["ready"], limit: 5 };
  expect(await queryParentLane.run(ctx, lane)).toMatchObject({
    rows: [{ id: "parent" }],
    baseRule: { attributeId: tag.id, value: ["initiative"] },
  });
});

test("the built-in lane finds parents without a tag and retains nested parents as direct children", async () => {
  const { storage, counter } = countStorageWrites(createMemoryStorage());
  const ctx = makeCommandContext({ storage, params: {} });
  for (const [id, parentId] of [
    ["root", null],
    ["nested", "root"],
    ["leaf", "nested"],
    ["unrelated", null],
    ["old", null],
    ["old-child", "old"],
  ] as const) {
    await putTicket(storage, {
      id,
      title: id,
      shorthand: id,
      content: "",
      parentId,
      position: id,
      statusId: "ready",
      archived: id.startsWith("old"),
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
    });
  }
  const input = {
    projectId: ctx.projectId,
    viewId: "pstdio.planner.view.tickets",
    columnKeys: ["ready"],
    limit: 1,
    filter: {
      conjunction: "and" as const,
      rules: [{ attributeId: "archived", condition: "is-any-of" as const, value: ["active"] }],
    },
  };
  const page = await queryParentLane.run(ctx, input);
  expect(page?.rows).toEqual([
    {
      id: "nested",
      title: "nested",
      columnKey: "ready",
      rule: { attributeId: "parentId", condition: "is", value: "nested" },
    },
  ]);
  expect(page?.nextCursor).toBeString();
  counter.writes = 0;
  const next = await queryParentLane.run(ctx, { ...input, cursor: page!.nextCursor! });
  expect(next?.rows.map((row) => row.id)).toEqual(["root"]);
  expect(next?.nextCursor).toBeNull();
  expect(await queryParentLane.run(ctx, { ...input, rowId: "leaf" })).toMatchObject({ rows: [], nextCursor: null });
  expect(await discloseParent.run(ctx, { ...input, rowId: "root" })).toMatchObject({ fields: [{ value: "1" }] });
  expect(counter.writes).toBe(0);
});

test("opening a saved lane does not seed project data or migrate records", async () => {
  const { storage, counter } = countStorageWrites(createMemoryStorage());
  await storage.records.defineIndexes(plannerStorageIndexes());
  const ctx = makeCommandContext({ storage, params: {} });
  const input = {
    projectId: ctx.projectId,
    viewId: "pstdio.planner.view.tickets",
    columnKeys: ["ready"],
    limit: 5,
    sorts: [{ attributeId: "created", direction: "desc" as const }],
  };
  await queryParentLane.run(ctx, input);
  const staleSort = await queryParentLane.run(ctx, {
    ...input,
    sorts: [{ attributeId: "removed-tag", direction: "desc" }],
  });
  expect(staleSort?.rows).toEqual([]);
  await discloseParent.run(ctx, { ...input, rowId: "missing" });
  expect(await parentLaneOptions.run(ctx, {})).toContainEqual(expect.objectContaining({ id: "default-type-feature" }));
  expect(counter.writes).toBe(0);
});

test("a concurrent sync restarts a first lane read but invalidates a continuation", async () => {
  const storage = createMemoryStorage();
  await seedDefaultStatuses(storage);
  const ctx = makeCommandContext({ storage, params: {} });
  const query = storage.records.query.bind(storage.records);
  let pending = true;
  storage.records.query = async (input) => {
    if (pending && input.index === "ticket-view" && input.revision && input.fields?.includes("title")) {
      pending = false;
      await storage.set("synced", true);
    }
    return query(input);
  };
  const page = await queryTicketLaneRowsCommand.run(ctx, { sorts: [{ attributeId: "created", direction: "desc" }] });
  expect(page?.rows).toEqual([]);
  const lookup = { revision: page!.revision, rowId: "missing" };
  expect(await queryTicketLaneRowsCommand.run(ctx, lookup)).toMatchObject({ rows: [], revision: page!.revision });
  await storage.set("synced", false);
  await expect(queryTicketLaneRowsCommand.run(ctx, lookup)).rejects.toThrow("stale");
  await expect(queryTicketLaneRowsCommand.run(ctx, { revision: page!.revision })).rejects.toThrow("stale");
});
