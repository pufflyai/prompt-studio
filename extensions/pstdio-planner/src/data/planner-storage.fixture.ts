import { afterEach } from "bun:test";
import { createMemoryRecordDevices } from "@pstdio/sdk/testing/bun";
import { plannerRecords, plannerSchema } from "./planner-records.fixture";
import { seedTicketIdentity } from "./ticket-context.fixture";
import { ticketValue } from "./ticket-records";
import type { Ticket } from "./types";

const fixtures = new Set<{ close(): Promise<void> }>();
export const plannerDevices = () => {
  const pair = createMemoryRecordDevices(plannerSchema);
  fixtures.add(pair);
  return pair;
};
export const plannerStorage = (options: Parameters<typeof plannerRecords>[0] = {}) => {
  const fixture = plannerRecords(options);
  fixtures.add(fixture);
  return fixture.storage;
};
afterEach(async () => {
  for (const fixture of fixtures) await fixture.close();
  fixtures.clear();
});

// Bulk fixtures enter at the current storage version and keep core numbers separate.
export const createTicketRecordStorage = async (tickets: Ticket[]) => {
  const storage = plannerStorage();
  const { records } = storage;
  await records.migrate(5, async () => {});
  for (let offset = 0; offset < tickets.length; offset += 100) {
    const edits = tickets.slice(offset, offset + 100).map((ticket) => {
      seedTicketIdentity(storage, ticket);
      return { kind: "ticket", id: ticket.id, replace: ticketValue(ticket) };
    });
    const result = await records.commit({ operationId: records.ids.create(), edits });
    if (result.state === "refused") throw new Error("Could not seed ticket records");
  }
  return storage;
};
