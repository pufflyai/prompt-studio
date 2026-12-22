// Save review requests without starting or continuing an agent session.
import type { CommandContext } from "@pstdio/sdk/extensions";
import { actorFromSource } from "./actors";
import { notifyRequestActivity } from "./request-activity";
import { findTicket } from "./resolve";
import { withReviews } from "./review-query-indexes";
import { keepOwnedRequest, publishRequestChange } from "./review-request-service";
import { readReviewRequest, reviewRequestsCollection } from "./review-request-storage";
import type { ReviewRequest, ReviewRequestReason } from "./review-request-types";
import { parseRequestBody } from "./review-request-validation";
import { readWorkflowStatuses, usableWorkflowStatuses } from "./workflow-statuses";

export interface CreateReviewRequestInput {
  ticket: string;
  title: string;
  instructions: string;
  request: unknown;
  reason?: ReviewRequestReason;
  workspaceId?: string;
  sessionId?: string;
  expectedTicketStatusId?: string;
}

const assertIncompleteTicket = async (ctx: CommandContext, statusId: string | null | undefined) => {
  if (usableWorkflowStatuses(await readWorkflowStatuses(ctx)).completedStatusIds.includes(statusId ?? ""))
    throw new Error("The ticket is complete.");
};

export const createReviewRequest = async (ctx: CommandContext, input: CreateReviewRequestInput) => {
  const ticket = await findTicket(ctx, input.ticket);
  if (!ticket) throw new Error(`Unknown ticket "${input.ticket}"`);
  await assertIncompleteTicket(ctx, ticket.statusId);
  if (input.expectedTicketStatusId !== undefined && ticket.statusId !== input.expectedTicketStatusId) {
    throw new Error("Ticket status changed before the handoff.");
  }
  const body = parseRequestBody(input.request);
  if (!input.title.trim() || !input.instructions.trim()) throw new Error("A title and instructions are required.");

  // Workflow producers retry; an open request with the same handoff key is the same request.
  if (input.reason) {
    const selected = await withReviews(
      ctx.storage,
      "existing",
      {
        ticketId: ticket.id,
        reason: input.reason,
        workspaceId: input.workspaceId ?? null,
        relatedSessionId: input.sessionId ?? null,
      },
      (models, selection) => models.project({ selection, limit: 1 }),
    );
    const id = selected.rows[0]?.fields.logical;
    if (typeof id === "string") {
      await notifyRequestActivity(ctx, id);
      return (await readReviewRequest(ctx.storage, id))!;
    }
  }

  const requestId = ctx.storage.records.ids.create();

  const request: ReviewRequest = {
    id: requestId,
    ticketId: ticket.id,
    title: input.title.trim(),
    instructions: input.instructions.trim(),
    request: body,
    requestedAt: new Date().toISOString(),
    requestedBy: actorFromSource(ctx.source, ctx.invocationId),
    context: {
      reason: input.reason ?? null,
      workspaceId: input.workspaceId ?? null,
      sessionId: null,
      relatedSessionId: input.sessionId ?? null,
    },
  };
  await reviewRequestsCollection(ctx.storage).createIfAbsent(request.id, {
    ...request,
    // Older Planner installations still require this field when they read synced requests.
    context: { ...request.context, attemptRevision: null },
    activityPending: true,
  });
  await keepOwnedRequest(ctx, request);
  await publishRequestChange(ctx, ticket.id);
  await notifyRequestActivity(ctx, request.id);
  return (await readReviewRequest(ctx.storage, request.id))!;
};
