import {
  type CommandContext,
  defineCommand,
  l10n,
  params,
  type ResourceAnchor,
  workbenchResourceKinds,
  workspaceSlots,
} from "@pstdio/sdk/extensions";
import { actorFromSource } from "../data/attempt-actors";
import { appendAttemptEvent, putAttempt, readAttempt, reviewLaunchClaimsCollection } from "../data/attempt-storage";
import type { AttemptReview } from "../data/attempt-types";
import { renderOwnedTemplate } from "../data/template-store";
import { withWriteGuard } from "../data/write-guard";

const workspaceIdFrom = (
  ctx: {
    resource?: { type: string; id: string; metadata?: Record<string, unknown> };
  },
  commandParams: { workspaceId?: string },
) => {
  const workspaceId = commandParams.workspaceId?.trim();
  if (workspaceId) return workspaceId;
  if (ctx.resource?.type !== "workspace") throw new Error("Workspace is required.");
  const metadataId = ctx.resource.metadata?.workspaceId;
  return typeof metadataId === "string" ? metadataId : ctx.resource.id;
};

const readReviewLaunchHarness = async (
  ctx: CommandContext,
  session: Awaited<ReturnType<CommandContext["sessions"]["create"]>>,
  requested: AttemptReview["harness"],
) => {
  if (!session.agent) return undefined;
  const started = await ctx.sessions.get(session.id).catch(() => null);
  const sameSelection = started?.agent === session.agent && started.lastSelectedModel === session.lastSelectedModel;
  return {
    harnessId: session.agent,
    model: session.lastSelectedModel ?? requested?.model,
    params: (sameSelection ? started.params : undefined) ?? requested?.params,
  };
};

export const runReviewCommand = defineCommand({
  id: "run-review",
  title: l10n("commands.runReview.title", "Run review"),
  cli: true,
  menus: [
    {
      slot: workspaceSlots.headerOverflow,
      label: l10n("commands.runReview.menuLabel", "Run review"),
      icon: "clipboard-check",
      when: { resourceType: [workbenchResourceKinds.workspace] },
    },
  ],
  params: {
    workspaceId: params.text({ label: "Workspace", required: false, resolvedFrom: "resource" }),
    expectedRevision: params.number(),
    harness: params.harness({ label: "Harness", required: false }),
  },
  async run(ctx, commandParams) {
    const workspaceId = workspaceIdFrom(ctx, commandParams);
    return withWriteGuard(ctx, `attempt:${workspaceId}`, async () => {
      const attempt = await readAttempt(ctx.storage, workspaceId);
      if (!attempt) throw new Error(`Unknown managed attempt "${workspaceId}"`);
      const revision = attempt.revisions.at(-1);
      if (!revision) throw new Error("The attempt has no submitted revision.");
      if (commandParams.expectedRevision !== undefined && revision.revision !== commandParams.expectedRevision)
        throw new Error("Attempt revision changed before review launch.");

      const reviewId = ctx.storage.ids.create();
      const timestamp = new Date().toISOString();
      const claimId = `${workspaceId}:${revision.revision}`;
      const claims = reviewLaunchClaimsCollection(ctx.storage);
      if (
        !(await claims.createIfAbsent(claimId, {
          workspaceId,
          revision: revision.revision,
          reviewId,
          createdAt: timestamp,
        }))
      ) {
        throw new Error("A review is already running or completed for this revision.");
      }
      const review: AttemptReview = {
        id: reviewId,
        sessionId: null,
        reportId: null,
        reviewedHeadSha: revision.headSha,
        reviewer: actorFromSource(ctx.source, ctx.invocationId),
        state: "started",
        verdict: null,
        startedAt: timestamp,
        completedAt: null,
        supersedesReviewId: null,
        ...(commandParams.harness ? { harness: commandParams.harness } : {}),
      };
      const anchors: ResourceAnchor[] = [
        {
          type: "planner-review",
          id: reviewId,
          label: `${attempt.ticketShorthand} review ${revision.revision}`,
          metadata: {
            workspaceId,
            ticketId: attempt.ticketId,
            revision: revision.revision,
            headSha: revision.headSha,
            phase: "review",
          },
        },
        {
          type: "planner-attempt",
          id: workspaceId,
          label: attempt.workspaceShorthand,
          metadata: {
            workspaceId,
            ticketId: attempt.ticketId,
            revision: revision.revision,
            headSha: revision.headSha,
            phase: "review",
          },
        },
      ];

      try {
        const session = await ctx.sessions.create({
          workspaceId,
          title: `Code review: ${attempt.ticketShorthand} revision ${revision.revision}`,
          anchors,
          harness: commandParams.harness,
          prompt: await renderOwnedTemplate(ctx, "review-code", {
            ticket: attempt.ticketShorthand,
            workspaceId,
            reviewId,
            revision: String(revision.revision),
            headSha: revision.headSha,
          }),
        });
        review.sessionId = session.id;
        review.resolvedHarness = await readReviewLaunchHarness(ctx, session, commandParams.harness);
        const revisions = attempt.revisions.map((candidate) =>
          candidate.revision === revision.revision
            ? { ...candidate, reviews: [...candidate.reviews, review] }
            : candidate,
        );
        await putAttempt(ctx.storage, { ...attempt, revisions, updatedAt: timestamp });
        await appendAttemptEvent(ctx.storage, {
          workspaceId,
          revision: revision.revision,
          type: "review_started",
          actor: review.reviewer,
          sessionId: session.id,
          reportId: null,
          reviewId,
          threadId: null,
          commitSha: revision.headSha,
          metadata: {},
        });
        return { review, session };
      } catch (error) {
        review.state = "failed";
        review.completedAt = new Date().toISOString();
        const revisions = attempt.revisions.map((candidate) =>
          candidate.revision === revision.revision
            ? { ...candidate, reviews: [...candidate.reviews, review] }
            : candidate,
        );
        await putAttempt(ctx.storage, { ...attempt, revisions, updatedAt: review.completedAt });
        await claims.delete(claimId);
        throw error;
      }
    });
  },
});
