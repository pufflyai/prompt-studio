import { defineCommand, l10n, params, type ResourceAnchor } from "@pstdio/sdk/extensions";
import { linkedWorkspacePages } from "../data/linked-workspaces";
import { selectedReviewHarness } from "../data/review-harness";
import { renderOwnedTemplate } from "../data/template-store";
import { resolveTicketAnchor } from "./ticket-actions";

const isAdversarialReviewSession = (session: { anchors_json?: ResourceAnchor[] }) =>
  session.anchors_json?.some(
    ({ type, metadata }) =>
      (type === "ticket" && metadata?.purpose === "adversarial-review") ||
      (type === "planner-review" && metadata?.purpose === "adversarial"),
  );

const isLiveSession = (session: { status: string }) =>
  ["queued", "in_progress", "awaiting_input"].includes(session.status);

export const startAdversarialReviewCommand = defineCommand({
  id: "start-adversarial-review",
  title: l10n("commands.startAdversarialReview.title", "Start adversarial review"),
  mutating: true,
  cli: { examples: ["pst pstdio.planner start-adversarial-review --ticket PS-1 --workspace-id <workspace-id>"] },
  params: {
    ticket: params.text({ required: true }),
    workspaceId: params.text({ required: true }),
    base: params.text({ description: "Comparison commit for a Git workspace." }),
  },
  async run(ctx, input) {
    const { anchor, ticket } = await resolveTicketAnchor(ctx, input.ticket);
    if (!("title" in ticket)) throw new Error(`Unknown ticket "${input.ticket}"`);
    const workspace = await ctx.workspaces.get(input.workspaceId);
    if (!workspace || workspace.project_id !== ctx.projectId)
      throw new Error("The workspace must belong to this project.");
    let linked = false;
    for await (const workspaces of linkedWorkspacePages(ctx, [ticket])) {
      if (workspaces.some(({ id }) => id === workspace.id)) {
        linked = true;
        break;
      }
    }
    if (!linked) throw new Error("The workspace must be linked to this ticket.");
    const prompt = await renderOwnedTemplate(ctx, "adversarial-review", {
      ticket: ticket.shorthand,
      title: ticket.title,
      content: ticket.content,
      base: input.base,
    });
    const session = await ctx.sessions.create({
      title: `Adversarial review: ${ticket.shorthand}`,
      workspaceId: workspace.id,
      anchors: [{ ...anchor, metadata: { ...anchor.metadata, purpose: "adversarial-review" } }],
      harness: selectedReviewHarness(await ctx.settings.all()),
      prompt,
    });
    // The implementing session is holding a slot while it waits for the review.
    if (session.status === "queued") {
      await ctx.sessions.stop(session.id);
      throw new Error("The reviewer could not start because all session slots are in use.");
    }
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
