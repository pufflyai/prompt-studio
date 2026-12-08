import { expect, test } from "bun:test";
import { createMemoryStorage } from "@pstdio/sdk/testing";
import { makeCommandArgs } from "../../commands/command-context.fixture";
import { createTicketCommand } from "../../commands/create-ticket";
import { createTagOptionCommand, createTicketTagCommand, deleteTicketTagCommand } from "../../commands/ticket-tags";
import { readPlanCommand } from "./read-plan";

for (const type of ["single_select", "multi_select"]) {
  test(`Timeline groups by an ordinary ${type} tag and tolerates its deletion`, async () => {
    const [ctx] = makeCommandArgs({ storage: createMemoryStorage(), params: {} });
    const tag = await createTicketTagCommand.run(ctx, { name: "Team", type });
    const first = await createTagOptionCommand.run(ctx, { tagId: tag.id, name: "Product" });
    const second = await createTagOptionCommand.run(ctx, { tagId: tag.id, name: "Platform" });
    const selected = type === "multi_select" ? [first.id, second.id] : [first.id];
    const ticket = await createTicketCommand.run(ctx, { title: "Grouped work", tagIds: selected });
    const other = await createTicketCommand.run(ctx, { title: "Unassigned work" });
    const display = { groupTagId: tag.id };
    const result = await readPlanCommand.run(ctx, { display });
    const rows = result.sections.flatMap(({ rows }) => rows);
    expect(result.trackProperty?.id).toBe(tag.id);
    expect(rows.find(({ id }) => id === ticket.id)?.trackId).toBe(first.id);
    expect(rows.find(({ id }) => id === other.id)?.trackId).toBeNull();
    const collapsed = await readPlanCommand.run(ctx, { display: { ...display, collapsedTracks: [first.id] } });
    expect(collapsed.sections.flatMap(({ rows }) => rows).map(({ id }) => id)).toEqual([other.id]);
    await deleteTicketTagCommand.run(ctx, { tag: tag.id });
    const deleted = await readPlanCommand.run(ctx, { display });
    expect(deleted.trackProperty).toBeUndefined();
    expect(deleted.sections.flatMap(({ rows }) => rows)).toHaveLength(2);
  });
}

test("Timeline groups by the standard priority tag", async () => {
  const [ctx] = makeCommandArgs({ storage: createMemoryStorage(), params: {} });
  const ticket = await createTicketCommand.run(ctx, { title: "Urgent work", tagIds: ["default-priority-high"] });
  const result = await readPlanCommand.run(ctx, { display: { groupTagId: "default-priority" } });
  expect(result.sections.flatMap(({ rows }) => rows).find(({ id }) => id === ticket.id)?.trackId).toBe(
    "default-priority-high",
  );
});
