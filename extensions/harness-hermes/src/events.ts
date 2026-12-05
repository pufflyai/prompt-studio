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
    run: (ctx, { ticketId }) => enqueueWake(ctx, ticketId ? `Ticket ${ticketId} changed` : "Tickets changed"),
  }),
  defineHook({
    id: "events-session-completed",
    event: sessionEvents.completed,
    run: (ctx, { sessionId, sessionStatus }) =>
      enqueueWake(ctx, `Session ${sessionId} ${sessionStatus ?? "completed"}`),
  }),
];
