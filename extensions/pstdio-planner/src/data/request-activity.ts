import type { CommandContext } from "@pstdio/sdk/extensions";
import type { ReviewRequest, ReviewRequestView } from "./review-request-types";

type ActivityContext = Pick<CommandContext, "activity" | "extensionId" | "projectId" | "logger">;

const closedText = (request: ReviewRequestView) =>
  request.outcome?.kind === "cancelled"
    ? `withdrew request "${request.title}": ${request.outcome.reason}`
    : `closed request "${request.title}" as answered`;

// The request stays the source of truth. Planner owns the ticket, so the feed shows each step as a
// change rather than a discussion someone must resolve.
export const publishRequestActivity = async (
  ctx: ActivityContext,
  request: ReviewRequest | ReviewRequestView,
  phase: "open" | "closed",
) => {
  const body =
    phase === "open"
      ? `opened request "${request.title}" (${request.id}). Read it with pst pstdio.planner review-requests read --request-id ${request.id}`
      : closedText(request as ReviewRequestView);
  try {
    await ctx.activity.publish(
      { type: "ticket", id: request.ticketId, extensionId: ctx.extensionId, projectId: ctx.projectId },
      { key: `request:${request.id}:${phase}`, kind: "change", body },
    );
  } catch (error) {
    ctx.logger.warn("Could not publish the request to ticket Activity", {
      request: request.id,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
