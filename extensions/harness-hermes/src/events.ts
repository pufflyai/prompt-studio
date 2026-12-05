import { defineHook, eventRef, sessionEvents } from "@pstdio/sdk/extensions";
import { enqueueWake } from "./supervision";

const plannerTicketsChanged = eventRef<{ ticketId?: string; deleted?: true }>({
  extensionId: "pstdio.planner",
  id: "tickets.changed",
});
export const eventHooks = [
  defineHook({
    id: "events-ticket-changed",
    event: plannerTicketsChanged,
    run: (ctx) => enqueueWake(ctx),
  }),
  defineHook({
    id: "events-session-completed",
    event: sessionEvents.completed,
    run: (ctx) => enqueueWake(ctx),
  }),
];
