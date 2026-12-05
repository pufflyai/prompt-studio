// Remove a deleted ticket's review requests and outcomes so no orphan request stays pending.
import { defineHook } from "@pstdio/sdk/extensions";
import { deleteTicketReviewRequests } from "../data/review-request-storage";
import { isDeletedTicket } from "../data/ticket-records";
import { plannerTicketsChanged } from "../events";

export const reviewRequestCleanupHook = defineHook({
  id: "review-request-cleanup",
  event: plannerTicketsChanged,
  async run(ctx, { ticketId, deleted, legacyRecordId }) {
    if (!deleted || !ticketId || !(await isDeletedTicket(ctx.storage, ticketId, legacyRecordId))) return;
    await deleteTicketReviewRequests(ctx.storage, ticketId);
  },
});
