import { defineCommand, l10n, params, type ResourceAnchor } from "@pstdio/sdk/extensions";
import { attemptId } from "../data/attempt-identity";
import { readAttempt } from "../data/attempt-storage";
import { findTicket } from "../data/resolve";
import { selectedReviewHarness } from "../data/review-harness";
import { renderOwnedTemplate } from "../data/template-store";
import { isLiveSession } from "./auto-build-sessions";

// This step runs inside the implementation, before a revision exists. It records no verdict.
export const startAdversarialReviewCommand = defineCommand({
  id: "start-adversarial-review",
  title: l10n("commands.startAdversarialReview.title", "Start adversarial review"),
  mutating: true,
  cli: { examples: ["pst pstdio.planner start-adversarial-review --ticket PS-1 --workspace-id <workspace-id>"] },
  params: {
    ticket: params.text({ required: true }),
    workspaceId: params.text({ required: true }),
    attemptId: params.text({ label: l10n("params.attemptId", "Attempt ID") }),
  },
  async run(ctx, input) {
    const harness = selectedReviewHarness(await ctx.settings.all());
    const ticket = await findTicket(ctx, input.ticket);
    if (!ticket) throw new Error(`Unknown ticket "${input.ticket}"`);
    const attempt = await readAttempt(ctx.storage, input.attemptId ?? input.workspaceId);
    if (input.attemptId && !attempt) throw new Error(`Unknown attempt "${input.attemptId}"`);
    if (attempt && (attempt.ticketId !== ticket.id || attempt.workspaceId !== input.workspaceId))
      throw new Error("The attempt does not belong to this ticket and workspace.");

    const metadata = { ticketId: ticket.id, workspaceId: input.workspaceId, phase: "review" };
    const label = `${ticket.shorthand} adversarial review`;
    const anchors: ResourceAnchor[] = [{ type: "planner-review", id: ctx.storage.ids.create(), label, metadata }];
    if (attempt)
      anchors.push({ type: "planner-attempt", id: attemptId(attempt), label: attempt.workspaceShorthand, metadata });
    const session = await ctx.sessions.create({
      title: `Adversarial review: ${ticket.shorthand}`,
      workspaceId: input.workspaceId,
      originalSessionId: attempt?.implementationSessionId,
      anchors,
      harness,
      prompt: await renderOwnedTemplate(ctx, "adversarial-review", {
        ticket: ticket.shorthand,
        content: ticket.content,
        base: attempt?.base?.headSha ?? "not recorded",
      }),
    });
    return { sessionId: session.id };
  },
});

export const readAdversarialReviewCommand = defineCommand({
  id: "read-adversarial-review",
  title: l10n("commands.readAdversarialReview.title", "Read adversarial review"),
  cli: { examples: ["pst pstdio.planner read-adversarial-review --session-id <session-id>"] },
  params: { sessionId: params.text({ required: true }) },
  async run(ctx, input) {
    const session = await ctx.sessions.get(input.sessionId);
    if (!session?.anchors_json?.some(({ type }) => type === "planner-review"))
      throw new Error("This session is not an adversarial review.");
    const result = { status: session.status, finished: !isLiveSession(session) };
    // An interrupted reviewer's last message is progress, not findings.
    if (session.status !== "completed") return { ...result, findings: null };
    const { messages } = await ctx.sessions.getConversation(session.id);
    const replies = messages
      .filter(({ role }) => role === "assistant")
      .map(({ parts }) =>
        parts
          .flatMap((part) => (part.type === "text" ? [part.text] : []))
          .join("\n")
          .trim(),
      );
    return { ...result, findings: replies.findLast(Boolean) ?? null };
  },
});
