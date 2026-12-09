import type { CommandContext } from "@pstdio/sdk/extensions";
import type { ReviewRequest, ReviewRequestView } from "./review-request-types";

type ActivityContext = Pick<CommandContext, "activity" | "extensionId" | "projectId" | "logger">;

const closedText = (request: ReviewRequestView) =>
  request.outcome?.kind === "cancelled"
    ? `Request withdrawn: ${request.title}\n\nReason: ${request.outcome.reason}`
    : `Request answered: ${request.title}`;

// The request stays the source of truth. The feed entry only shows it in the ticket's Activity.
export const publishRequestActivity = async (
  ctx: ActivityContext,
  request: ReviewRequest | ReviewRequestView,
  phase: "open" | "closed",
) => {
  const body =
    phase === "open"
      ? `Needs attention: ${request.title}\n\nRequest \`${request.id}\`. Read it with \`pst pstdio.planner review-requests read --request-id ${request.id}\`.`
      : closedText(request as ReviewRequestView);
  try {
    await ctx.activity.publish(
      { type: "ticket", id: request.ticketId, extensionId: ctx.extensionId, projectId: ctx.projectId },
      { key: `request:${request.id}:${phase}`, kind: "comment", body },
    );
  } catch (error) {
    ctx.logger.warn("Could not publish the request to ticket Activity", {
      request: request.id,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
