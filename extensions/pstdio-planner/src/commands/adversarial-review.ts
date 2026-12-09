import { type CommandContext, defineCommand, l10n, params, type ResourceAnchor } from "@pstdio/sdk/extensions";
import { attemptId } from "../data/attempt-identity";
import { readAttempt } from "../data/attempt-storage";
import { findTicket } from "../data/resolve";
import { selectedReviewHarness } from "../data/review-harness";
import { renderOwnedTemplate } from "../data/template-store";
import { withQueuedWriteGuard } from "../data/write-guard";
import { isLiveSession } from "./auto-build-sessions";

export const isAdversarialReviewSession = (session: { anchors_json?: ResourceAnchor[] }) =>
  session.anchors_json?.some(({ type, metadata }) => type === "planner-review" && metadata?.purpose === "adversarial");

export async function* activeAdversarialReviewPages(ctx: CommandContext, id: string) {
  let cursor: string | undefined;
  do {
    const page = await ctx.sessions.query({
      anchor: { type: "planner-attempt", id, extensionId: ctx.extensionId, projectId: ctx.projectId },
      status: ["queued", "in_progress", "awaiting_input"],
      includeArchived: true,
      limit: 100,
      cursor,
    });
    yield page.items.filter(isAdversarialReviewSession);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
}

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
    const recorded = await readAttempt(ctx.storage, input.attemptId ?? input.workspaceId);
    if (input.attemptId && !recorded) throw new Error(`Unknown attempt "${input.attemptId}"`);
    const attempt = recorded?.ticketId === ticket.id && recorded.workspaceId === input.workspaceId ? recorded : null;
    if (input.attemptId && !attempt) throw new Error("The attempt does not belong to this ticket and workspace.");

    if (!attempt) {
      const workspace = await ctx.workspaces.get(input.workspaceId);
      if (!workspace || workspace.project_id !== ctx.projectId)
        throw new Error("The workspace must belong to this project.");
      if (!workspace.anchors_json?.some((anchor) => anchor.type === "ticket" && anchor.id === ticket.id))
        throw new Error("The workspace must be linked to this ticket.");
    }
    const metadata = { ticketId: ticket.id, workspaceId: input.workspaceId, phase: "review", purpose: "adversarial" };
    const label = `${ticket.shorthand} adversarial review`;
    const anchors: ResourceAnchor[] = [{ type: "planner-review", id: ctx.storage.ids.create(), label, metadata }];
    if (attempt)
      anchors.push({ type: "planner-attempt", id: attemptId(attempt), label: attempt.workspaceShorthand, metadata });
    const prompt = await renderOwnedTemplate(ctx, "adversarial-review", {
      ticket: ticket.shorthand,
      title: ticket.title,
      content: ticket.content,
      base: attempt?.base?.headSha ?? "not recorded",
    });
    const owner = attempt?.implementationSessionId;
    const ownerWasLive = owner ? isLiveSession(await ctx.sessions.get(owner)) : false;
    const launch = async () => {
      const implementation = owner ? await ctx.sessions.get(owner) : null;
      if (implementation?.status === "cancelled" || (ownerWasLive && !isLiveSession(implementation)))
        throw new Error("The implementation session has ended.");
      const session = await ctx.sessions.create({
        title: `Adversarial review: ${ticket.shorthand}`,
        workspaceId: input.workspaceId,
        originalSessionId: attempt?.implementationSessionId,
        anchors,
        harness,
        prompt,
      });
      // The implementing session is holding a slot while it waits for the review.
      if (session.status === "queued") {
        await ctx.sessions.stop(session.id);
        throw new Error("The reviewer could not start because all session slots are in use.");
      }
      return { sessionId: session.id };
    };
    return attempt ? withQueuedWriteGuard(ctx, `attempt:${attemptId(attempt)}`, launch) : launch();
  },
});

export const readAdversarialReviewCommand = defineCommand({
  id: "read-adversarial-review",
  title: l10n("commands.readAdversarialReview.title", "Read adversarial review"),
  cli: { examples: ["pst pstdio.planner read-adversarial-review --session-id <session-id>"] },
  params: { sessionId: params.text({ required: true }) },
  async run(ctx, input) {
    const session = await ctx.sessions.get(input.sessionId);
    if (!session || !isAdversarialReviewSession(session)) throw new Error("This session is not an adversarial review.");
    const result = { status: session.status, finished: !isLiveSession(session) };
    // An interrupted reviewer's last message is progress, not findings.
    if (session.status !== "completed") return { ...result, findings: null };
    const { session: observed, messages } = await ctx.sessions.getConversation(session.id);
    const latest = await ctx.sessions.get(session.id);
    if (!latest || !isAdversarialReviewSession(latest)) throw new Error("This session is not an adversarial review.");
    if (
      observed.status !== "completed" ||
      latest.status !== "completed" ||
      latest.lastRequestStarted !== observed.lastRequestStarted
    )
      return { status: latest.status, finished: false, findings: null };
    const prompt = messages.findIndex(({ role }) => role === "user");
    const followup = messages.findIndex(({ role }, index) => role === "user" && index > prompt);
    const replies = messages
      .slice(prompt + 1, followup === -1 ? undefined : followup)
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
