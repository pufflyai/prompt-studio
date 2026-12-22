// Start a request conversation only after the person opens it.
import type { CommandContext, ResourceAnchor } from "@pstdio/sdk/extensions";
import { emitPlannerTicketsChanged } from "../events";
import { findTicket } from "./resolve";
import { reviewRequestsCollection } from "./review-request-storage";
import type { ReviewRequest } from "./review-request-types";
import { parseStoredRequest } from "./review-request-validation";
import { withQueuedWriteGuard } from "./write-guard";

type SessionRecord = { id: string; anchors_json?: ResourceAnchor[] };

const canReuseSession = (session: SessionRecord, ticketId: string) =>
  (session.anchors_json ?? []).some(({ type, id, metadata }) =>
    type === "ticket"
      ? id === ticketId
      : (type === "planner-review" || type === "planner-attempt") && metadata?.ticketId === ticketId,
  );

const sessionPrompt = (shorthand: string, input: Pick<ReviewRequest, "title" | "instructions">, requestId: string) =>
  [
    `Review requested for ${shorthand}: ${input.title}`,
    input.instructions,
    `Request: ${requestId}`,
    `Help the person complete this request. Read it, including question and choice IDs, with: pst pstdio.planner review-requests read --request-id ${requestId}`,
    "Ask the person for any decision or confirmation it needs. Do not ask for secret values in chat.",
    `Save their response only after they give it: pst pstdio.planner review --request-id ${requestId} --response '<JSON>'. Tasks use {"confirmed":true}; decisions use {"answers":{"<question-id>":"<answer>"}}.`,
    "Saving a response does not perform the requested action. Use the matching Planner command for that.",
  ].join("\n\n");

// The request payload keeps its imported collection address. Sessions link to the public request ID.
const ensureRequestAnchor = async (ctx: CommandContext, request: ReviewRequest) => {
  const { records } = ctx.storage;
  const { id, ticketId } = request;
  const kind = "planner-review-request";
  let anchor = await records.get(id);
  if (!anchor) {
    await records.commit({
      operationId: crypto.randomUUID(),
      conditional: true,
      localGuards: [{ id, at: null }],
      edits: [{ kind, id, set: { "/ticketId": ticketId } }],
    });
    anchor = await records.get(id);
  }
  if (anchor?.kind !== kind || anchor.value.ticketId !== ticketId)
    throw new Error("Could not link this review request.");
};

const startReviewRequestSession = async (ctx: CommandContext, requestId: string) => {
  const stored = await reviewRequestsCollection(ctx.storage).get(requestId);
  if (!stored) throw new Error(`Unknown review request "${requestId}".`);
  const request = parseStoredRequest(stored);
  if (request.context.sessionId) {
    const session = await ctx.sessions.get(request.context.sessionId);
    if (!session) throw new Error("The linked chat session was removed.");
    return session;
  }
  const ticket = await findTicket(ctx, request.ticketId);
  if (!ticket) throw new Error("The ticket was removed.");
  const requestAnchor: ResourceAnchor = {
    type: "planner-review-request",
    id: request.id,
    // The host only infers owners for older anchor kinds, so new kinds must name Planner.
    extensionId: ctx.extensionId,
    projectId: ctx.projectId,
    label: request.title,
    metadata: { ticketId: request.ticketId, requestId: request.id, phase: "other" },
  };
  const prompt = sessionPrompt(ticket.shorthand, request, request.id);
  const relatedSession = request.context.relatedSessionId
    ? await ctx.sessions.get(request.context.relatedSessionId)
    : null;
  const reusable = relatedSession && canReuseSession(relatedSession, ticket.id) ? relatedSession : null;
  await ensureRequestAnchor(ctx, request);
  const session =
    reusable ??
    (await ctx.sessions.create({
      title: `Review requested: ${ticket.shorthand}`,
      prompt,
      anchors: [
        {
          type: "ticket",
          id: ticket.id,
          projectId: ctx.projectId,
          extensionId: ctx.extensionId,
          label: ticket.shorthand,
          role: "primary",
          shorthand: ticket.shorthand,
        },
        requestAnchor,
      ],
    }));
  if (reusable) {
    await ctx.sessions.addAnchors(session.id, [requestAnchor]);
    await ctx.sessions.followup({ sessionId: session.id, prompt });
  }

  const requests = reviewRequestsCollection(ctx.storage);
  for (let attempt = 0; attempt < 5; attempt++) {
    const latest = await requests.read(request.id);
    if (!latest) throw new Error("The request was removed.");
    const linked = await requests.updateIfUnchanged(request.id, latest.observed, {
      ...latest.value,
      context: { ...latest.value.context, sessionId: session.id },
    });
    if (linked) {
      await emitPlannerTicketsChanged(ctx, { ticketId: request.ticketId });
      return session;
    }
  }
  throw new Error("The review request kept changing while linking its conversation.");
};

// Opening and cancellation share ownership of the saved conversation link, including after handler reloads.
export const withReviewRequestSession = <T>(ctx: CommandContext, requestId: string, run: () => Promise<T>) =>
  withQueuedWriteGuard(ctx, `review-request-session:${requestId}`, run);

export const getReviewRequestSession = (ctx: CommandContext, requestId: string) =>
  withReviewRequestSession(ctx, requestId, () => startReviewRequestSession(ctx, requestId));
