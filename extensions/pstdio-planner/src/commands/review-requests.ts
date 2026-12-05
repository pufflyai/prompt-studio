// Expose Planner's review requests to people, agents, the timeline, and attempt workflows.
import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import type { AttemptState } from "../data/attempt-types";
import { findTicket } from "../data/resolve";
import { pendingReviewRequest } from "../data/review-query-indexes";
import { type CreateReviewRequestInput, createReviewRequest } from "../data/review-request-create";
import { answerReviewRequest, cancelReviewRequest, openReviewRequestSession } from "../data/review-request-service";
import { readReviewRequest, readReviewRequestPage } from "../data/review-request-storage";
import type { ReviewRequestBody, ReviewRequestReason, ReviewResponse } from "../data/review-request-types";

const reviewRequestReasons: ReviewRequestReason[] = [
  "approved-revision",
  "ambiguous-dependency-attempt",
  "divergent-dependency-attempts",
  "dependency-cycle",
  "dependency-missing",
  "implementation-disconnected",
  "review-disconnected",
  "workspace-adoption-required",
];

const attemptStates: AttemptState[] = [
  "implementing",
  "review_ready",
  "reviewing",
  "approved",
  "changes_requested",
  "blocked",
  "abandoned",
];

export const requestReviewCommand = defineCommand({
  id: "request-review",
  title: l10n("commands.requestReview.title", "Request review"),
  cli: {
    description: l10n(
      "commands.requestReview.description",
      "Create a review request and mark the ticket as needing attention.",
    ),
  },
  mutating: true,
  params: {
    ticket: params.text({ required: true }),
    title: params.text({ required: true }),
    instructions: params.longText({ required: true }),
    request: params.json<ReviewRequestBody, { required: true }>({ required: true }),
    affectedAction: params.select({
      options: [
        { label: "Implementation", value: "implementation" },
        { label: "Merge", value: "merge" },
      ],
    }),
    reason: params.select({ options: reviewRequestReasons.map((reason) => ({ label: reason, value: reason })) }),
    attemptId: params.text(),
    workspaceId: params.text(),
    revision: params.number(),
    sessionId: params.text(),
    expectedTicketStatusId: params.text(),
    /** @deprecated Use the workspace owner and revision guard. Removed in 0.45. */
    expectedAttemptState: params.select({
      description: l10n(
        "reviewRequests.expectedAttemptState.deprecated",
        "Deprecated in 0.44. Use the workspace owner and revision guard. Removed in 0.45.",
      ),
      options: attemptStates.map((state) => ({ label: state, value: state })),
    }),
  },
  async run(ctx, commandParams) {
    return createReviewRequest(ctx, commandParams as CreateReviewRequestInput);
  },
});

export const reviewCommand = defineCommand({
  id: "review",
  title: "Answer a review request",
  cli: { description: "Save an answer or revise a saved decision. Code reviews use run-review." },
  mutating: true,
  params: {
    requestId: params.text({ required: true }),
    response: params.json<ReviewResponse, { required: true }>({ required: true }),
  },
  async run(ctx, { requestId, response }) {
    return answerReviewRequest(ctx, requestId, response);
  },
});

export const readReviewRequestCommand = defineCommand({
  id: "review-requests.read",
  title: "Read a review request",
  cli: { description: "Read a request with its questions, choices, and saved outcome." },
  params: { requestId: params.text({ required: true }) },
  async run(ctx, { requestId }) {
    const request = await readReviewRequest(ctx.storage, requestId);
    if (!request) throw new Error(`Unknown review request "${requestId}".`);
    return request;
  },
});

export const listReviewRequestsCommand = defineCommand({
  id: "review-requests.list",
  title: "List review requests",
  cli: { description: "List a ticket's review requests and their history." },
  params: { ticket: params.text({ required: true }), openOnly: params.boolean(), offset: params.number() },
  async run(ctx, { ticket, openOnly, offset }) {
    const found = await findTicket(ctx, ticket);
    if (!found) throw new Error(`Unknown ticket "${ticket}"`);
    return readReviewRequestPage(
      ctx.storage,
      { all: [{ field: "ticketId", op: "eq", value: found.id }, ...(openOnly ? [pendingReviewRequest] : [])] },
      offset,
    );
  },
});

export const pendingReviewRequestsCommand = defineCommand({
  id: "review-requests.pending",
  title: "List pending review requests",
  cli: { description: "List open review requests across the project, oldest first." },
  params: { offset: params.number() },
  async run(ctx, { offset }) {
    return readReviewRequestPage(ctx.storage, pendingReviewRequest, offset);
  },
});

export const cancelReviewRequestCommand = defineCommand({
  id: "review-requests.cancel",
  title: "Cancel a review request",
  cli: { description: "Withdraw an open request. Correct it by creating a new request." },
  mutating: true,
  params: { requestId: params.text({ required: true }), reason: params.text({ required: true }) },
  async run(ctx, { requestId, reason }) {
    return cancelReviewRequest(ctx, requestId, reason);
  },
});

export const openReviewRequestCommand = defineCommand({
  id: "review-requests.open",
  title: "Open a review request chat",
  cli: { description: "Start or reopen a request conversation. Opening it records no answer." },
  mutating: true,
  params: { requestId: params.text({ required: true }) },
  async run(ctx, { requestId }) {
    return openReviewRequestSession(ctx, requestId);
  },
});
