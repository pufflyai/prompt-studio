import { expect, test } from "bun:test";
import { createMemoryStorage } from "@pstdio/sdk/testing";
import { resolveEpicType } from "../data/resolve-epic-type";
import { putTicket } from "../data/ticket-context.fixture";
import type { Ticket } from "../data/types";
import { makeCommandContext } from "./command-context.fixture";
import { queryEpicRowsCommand, readEpicDetailsCommand } from "./query-epic-rows";

test("pages eligible epic titles in position order and counts every direct non-epic child", async () => {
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
  const binding = await resolveEpicType(storage, {});
  if (binding.status !== "resolved") throw new Error("The fixture project requires one Epic binding");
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
  const scope = { epicOptionId: binding.optionId, columnKeys: ["ready", "blocked"] };
  const ids = [];
  let cursor: string | undefined;
  do {
    const page = (await queryEpicRowsCommand.run(ctx, { ...scope, limit: 1, cursor }))!;
    ids.push(...page.rows.map((row) => [row.id, row.columnKey]));
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  expect(ids).toEqual([
    ["parent", "ready"],
    ["nested", "ready"],
    ["empty", "blocked"],
  ]);
  expect(await queryEpicRowsCommand.run(ctx, { ...scope, rowId: "hidden" })).toMatchObject({
    rows: [],
    nextCursor: null,
  });
  expect(
    await queryEpicRowsCommand.run(ctx, { ...scope, columnKeys: ["ready", "No statut"], rowId: "orphaned" }),
  ).toMatchObject({ rows: [{ id: "orphaned", columnKey: "No statut" }], nextCursor: null });
  const sorted = await queryEpicRowsCommand.run(ctx, { ...scope, sorts: [{ attributeId: "title", direction: "asc" }] });
  expect(sorted?.rows.map((row) => row.id)).toEqual(["empty", "nested", "parent"]);
  const mixed = await readEpicDetailsCommand.run(ctx, { ...scope, id: "parent", archived: "all", draft: "all" });
  expect(mixed?.linkedTicketCount).toBe(5);
  const details = (id: string) => readEpicDetailsCommand.run(ctx, { ...scope, id });
  expect(await details("parent")).toEqual({
    shorthand: "T-1",
    type: binding.optionId,
    priority: ["high", "urgent"],
    linkedTicketCount: 3,
  });
  expect((await details("empty"))?.linkedTicketCount).toBe(0);
  expect(await details("ordinary")).toBeNull();
  expect(await details("legacy-bug")).toBeNull();
  expect(await details("hidden")).toBeNull();
});
