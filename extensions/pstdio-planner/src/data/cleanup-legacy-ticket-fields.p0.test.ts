import { expect, test } from "bun:test";
import { cleanupLegacyTicketFields } from "./cleanup-legacy-ticket-fields";
import { plannerStorage } from "./planner-storage.fixture";
import { putTicket, ticketsCollection } from "./ticket-context.fixture";

import type { Ticket } from "./types";

const storedTicket: Ticket = {
  id: "ticket-1",
  shorthand: "PS-1",
  title: "Ticket",
  content: "# Ticket",
  statusId: "ready",
  tags: {},
  attachments: [],
  parentId: null,
  dependsOn: [],
  blockedReason: null,
  userPrompt: null,
  draft: false,
  archived: false,
  position: "A",
  createdAt: "2026-10-02T09:00:00.000Z",
  updatedAt: "2026-10-02T09:00:00.000Z",
};

test("removes the old parallelizable field from stored tickets", async () => {
  const storage = plannerStorage();
  await putTicket(storage, { ...storedTicket, parallelizable: "no" } as Ticket);

  await cleanupLegacyTicketFields(storage);

  expect(await ticketsCollection(storage).get("ticket-1")).toEqual(storedTicket);
});

test("keeps an edit made after the tickets were listed", async () => {
  const storage = plannerStorage();
  await putTicket(storage, { ...storedTicket, parallelizable: "no" } as Ticket);
  const query = storage.records.readModels.project.bind(storage.records.readModels);
  storage.records.readModels.project = async (input) => {
    const selected = await query(input);
    await putTicket(storage, { ...storedTicket, title: "Edited", content: "# Edited", parallelizable: "no" } as Ticket);
    return selected;
  };
  await cleanupLegacyTicketFields(storage);

  expect(await ticketsCollection(storage).get("ticket-1")).toEqual({
    ...storedTicket,
    title: "Edited",
    content: "# Edited",
  });
});
