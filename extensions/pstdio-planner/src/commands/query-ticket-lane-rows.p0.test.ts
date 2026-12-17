import { expect, test } from "bun:test";
import { createMemoryStorage } from "@pstdio/sdk/testing";
import { putTag } from "../data/collections";
import { seedDefaultTags } from "../data/seed";
import { countStorageWrites } from "../data/storage-writes.fixture";
import { putTicket } from "../data/ticket-context.fixture";
import type { Ticket } from "../data/types";
import { makeCommandContext } from "./command-context.fixture";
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

  await putTag(storage, { ...tag, options: [options[1]!] });
  expect(await queryTicketLaneRowsCommand.run(ctx, scope)).toMatchObject({ rows: [], baseRule: undefined });
  expect(await readTicketLaneDetailsCommand.run(ctx, { ...scope, id: "parent" })).toBeNull();
});
