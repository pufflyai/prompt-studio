// Remove a deleted ticket's agent gate. Planner removes the ticket's review requests itself.
import { defineHook } from "@pstdio/sdk/extensions";
import { isDeletedTicket } from "../../data/ticket-records";
import { plannerTicketsChanged } from "../../events";
import { gates } from "./gate-store";

export const gateCleanup = defineHook({
  id: "timeline.gate-cleanup",
  event: plannerTicketsChanged,
  async run(ctx, { ticketId, deleted, legacyRecordId }) {
    if (!deleted || !ticketId || !(await isDeletedTicket(ctx.storage, ticketId, legacyRecordId))) {
      return;
    }
    await gates(ctx).delete(ticketId);
  },
});
