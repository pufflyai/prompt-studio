import { expect, test } from "bun:test";
import { makeCommandArgs, makeCommandContext } from "../commands/command-context.fixture";
import { createTicketCommand } from "../commands/create-ticket";
import { getTicketCommand } from "../commands/get-ticket";
import { queryTickets } from "../commands/query-tickets";
import { ticketsCollection } from "./collections";
import { plannerStorage } from "./planner-storage.fixture";
import { ticketRecords } from "./ticket-records";

// Shared record text is materialized without running a provider's save callback.
test("ticket reads derive titles from canonical bodies on every lookup surface", async () => {
  const storage = plannerStorage();
  const ticket = await createTicketCommand.run(...makeCommandArgs({ storage, params: { title: "Initial ticket" } }));
  const ctx = makeCommandContext({ storage, params: {} });
  const records = ticketRecords(storage);
  const stored = (await records.get(ticket.id))!;
  await records.update(ticket.id, { ...stored, content: "# Shared title\n\nPeer ticket" });

  expect((await ticketsCollection(ctx).get(ticket.id))?.title).toBe("Shared title");
  expect((await ticketsCollection(ctx).getMany([ticket.id]))[0]?.title).toBe("Shared title");
  expect((await queryTickets(ctx, {})).rows[0]?.title).toBe("Shared title");
  expect(await getTicketCommand.run(ctx, { id: ticket.shorthand })).toMatchObject({ title: "Shared title" });
  // Reading current titles must not create another record save or rewrite shared text.
  expect(await records.get(ticket.id)).toEqual({ ...stored, content: "# Shared title\n\nPeer ticket" });
});

test("a ticket created with a title keeps it until its body supplies a title", async () => {
  const storage = plannerStorage();
  const ticket = await createTicketCommand.run(...makeCommandArgs({ storage, params: { title: "Initial ticket" } }));
  const ctx = makeCommandContext({ storage, params: {} });
  expect(await ticketsCollection(ctx).get(ticket.id)).toMatchObject({ title: "Initial ticket", content: "" });
});
