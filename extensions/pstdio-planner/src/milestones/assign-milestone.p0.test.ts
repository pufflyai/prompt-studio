import { expect, test } from "bun:test";
import { createMemoryStorage } from "@pstdio/sdk/testing";
import { makeCommandContext } from "../commands/command-context.fixture";
import { createTicketCommand } from "../commands/create-ticket";
import { assignMilestone } from "./assign-milestone";

test("assigning a ticket by an old number changes that ticket's milestone", async () => {
  const storage = createMemoryStorage();
  const ctx = makeCommandContext({ storage, params: {} });
  const first = await createTicketCommand.run(ctx, { title: "First" });
  const second = await createTicketCommand.run(ctx, { title: "Second" });
  await storage.set("timeline.plan", {
    deadlines: [
      { id: "first-date", date: "2026-11-01" },
      { id: "second-date", date: "2026-11-02" },
    ],
    order: [
      { ticketId: first.id, deadlineId: "first-date" },
      { ticketId: second.id, deadlineId: "second-date" },
    ],
  });
  const identity = { id: second.id, kind: "ticket", shorthand: "T-3", aliases: ["T-2"] };
  const core = ctx.resources.identity;
  ctx.resources.identity = (input) => (input.id === second.id ? Promise.resolve(identity) : core(input));
  ctx.resources.findByShorthand = async () => [identity];
  expect(await assignMilestone(ctx, { ticket: "T-2", deadline: "2026-11-01" })).toEqual({
    ticketId: second.id,
    deadlineId: "first-date",
  });
  expect(await assignMilestone(ctx, { ticket: "T-2", deadline: "none" })).toEqual({
    ticketId: second.id,
    deadlineId: null,
  });
});

test("archived tickets cannot be assigned to a milestone", async () => {
  const storage = createMemoryStorage();
  const ctx = makeCommandContext({ storage, params: {} });
  const archived = await createTicketCommand.run(ctx, { title: "Archived" });
  const records = storage.collection<Record<string, unknown>>("tickets");
  await records.put(archived.id, { ...(await records.get(archived.id)), archived: true });
  await expect(assignMilestone(ctx, { ticket: archived.id, deadline: "none" })).rejects.toThrow(
    `Unknown ticket "${archived.id}".`,
  );
});
