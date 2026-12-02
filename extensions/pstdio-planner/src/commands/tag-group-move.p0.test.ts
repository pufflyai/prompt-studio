import { expect, test } from "bun:test";
import { createMemoryStorage } from "@pstdio/sdk/testing";
import { ticketRecords } from "../data/ticket-records";
import { makeCommandArgs } from "./command-context.fixture";
import { createTicketCommand } from "./create-ticket";
import { setTicketAttributeCommand } from "./set-ticket-attribute";
import { createTagOptionCommand, createTicketTagCommand, updateTicketTagCommand } from "./ticket-tags";

test("a stale lane destination does not clear an existing tag value", async () => {
  const [ctx] = makeCommandArgs({ storage: createMemoryStorage(), params: {} });
  const tag = await createTicketTagCommand.run(ctx, { name: "Team" });
  const option = await createTagOptionCommand.run(ctx, { tagId: tag.id, name: "Product" });
  const ticket = await createTicketCommand.run(ctx, { title: "Work", tagIds: [option.id] });
  await expect(
    setTicketAttributeCommand.run(ctx, {
      rowId: ticket.id,
      attributeId: tag.id,
      value: "deleted-option",
      expectedTagType: "single_select",
    }),
  ).rejects.toThrow();
  expect((await ticketRecords(ctx.storage).get(ticket.id))?.tags?.[tag.id]).toBe(option.id);
});

test("a lane drop rejects a tag changed to multi-select after the view loaded", async () => {
  const [ctx] = makeCommandArgs({ storage: createMemoryStorage(), params: {} });
  const tag = await createTicketTagCommand.run(ctx, { name: "Team" });
  const first = await createTagOptionCommand.run(ctx, { tagId: tag.id, name: "Product" });
  const second = await createTagOptionCommand.run(ctx, { tagId: tag.id, name: "Platform" });
  await updateTicketTagCommand.run(ctx, { tagId: tag.id, type: "multi_select" });
  const ticket = await createTicketCommand.run(ctx, { title: "Work", tagIds: [first.id, second.id] });
  await expect(
    setTicketAttributeCommand.run(ctx, {
      rowId: ticket.id,
      attributeId: tag.id,
      value: first.id,
      expectedTagType: "single_select",
    }),
  ).rejects.toThrow();
  expect((await ticketRecords(ctx.storage).get(ticket.id))?.tags?.[tag.id]).toEqual([first.id, second.id]);
});
