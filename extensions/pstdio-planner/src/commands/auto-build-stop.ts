import { type CommandContext, defineCommand, l10n } from "@pstdio/sdk/extensions";
import { workspaceEventSessionPages } from "../data/attempt-queries";
import { readAttempt } from "../data/attempt-storage";
import { autoBuildDispatchPages } from "../data/auto-build-dispatches";
import { readAutoBuildMode, saveAutoBuildMode } from "../data/auto-build-mode";
import { linkedAutoBuildRequestPages } from "../data/auto-build-request-links";
import { readAutoBuildSupervisor } from "../data/auto-build-supervisor";
import { withReviewRequestSession } from "../data/review-request-session";
import { reviewRequestsCollection } from "../data/review-request-storage";
import { withQueuedWriteGuard, withWriteGuard } from "../data/write-guard";
import { activeAdversarialReviewPages } from "./adversarial-review";

async function stopAttemptSessions(
  ctx: CommandContext,
  attemptId: string,
  stop: (id: string | null | undefined) => Promise<void>,
  failures: unknown[],
) {
  const attempt = await readAttempt(ctx.storage, attemptId);
  await stop(attempt?.implementationSessionId);
  // An implementation can request a review just before it acknowledges cancellation.
  await withQueuedWriteGuard(ctx, `attempt:${attemptId}`, async () => {
    const latest = await readAttempt(ctx.storage, attemptId);
    for (const revision of latest?.revisions ?? []) {
      for (const review of revision.reviews) await stop(review.sessionId);
    }
    try {
      for await (const reviewers of activeAdversarialReviewPages(ctx, attemptId)) {
        for (const reviewer of reviewers) await stop(reviewer.id);
      }
    } catch (reason) {
      failures.push(reason);
    }
    for await (const ids of workspaceEventSessionPages(ctx.storage, [attemptId])) {
      for (const id of ids) await stop(id);
    }
  });
}

async function stopLinkedSessions(ctx: CommandContext, supervisorId: string | undefined) {
  if (!supervisorId) return;
  const linked = new Set<string>();
  const failures: unknown[] = [];
  const stop = async (id: string | null | undefined) => {
    if (!id || linked.has(id)) return;
    linked.add(id);
    try {
      // A finished conversation can still have queued follow-ups. Deleted conversations need no stop.
      if (await ctx.sessions.get(id)) await ctx.sessions.stop(id);
    } catch (reason) {
      failures.push(reason);
    }
  };
  await stop(supervisorId);
  const attemptIds = new Set<string>();
  for await (const dispatches of autoBuildDispatchPages(ctx, supervisorId))
    for (const { attemptId } of dispatches) {
      attemptIds.add(attemptId);
      await stopAttemptSessions(ctx, attemptId, stop, failures);
    }
  // A supervisor or worker can ask for input before a workspace is attached to the request.
  const visited = new Set<string>();
  let found = true;
  while (found) {
    found = false;
    for await (const requests of linkedAutoBuildRequestPages(ctx.storage, {
      attemptIds,
      sessionIds: linked,
    }))
      for (const request of requests) {
        if (visited.has(request.id)) continue;
        visited.add(request.id);
        found = true;
        await withReviewRequestSession(ctx, request.id, async () => {
          const current = await reviewRequestsCollection(ctx.storage).get(request.id);
          await stop(current?.context.sessionId);
        });
      }
  }
  if (failures.length) throw new Error(failures.map(String).join("\n"));
}

export const stopAutoBuildCommand = defineCommand({
  id: "auto-build.stop",
  title: l10n("commands.autoBuild.stop", "Stop Auto Build"),
  cli: { description: "Stop the paused Auto Build and all its linked sessions." },
  mutating: true,
  async run(ctx) {
    return withWriteGuard(ctx, "auto-build-mode", async () => {
      const mode = await readAutoBuildMode(ctx);
      if (mode.state !== "paused") throw new Error("Pause Auto Build before stopping it.");
      // Launch and wake record ownership before releasing these guards. Pause already gates new work.
      return withQueuedWriteGuard(ctx, "attempt-launch", () =>
        withQueuedWriteGuard(ctx, "auto-build-supervisor", async () => {
          const owner = await readAutoBuildSupervisor(ctx);
          await stopLinkedSessions(ctx, owner.sessionId);
          // Failure leaves the paused run and its ownership intact so the same stop can be retried.
          return saveAutoBuildMode(ctx, { ...mode, state: "stopped", enabled: false, revision: crypto.randomUUID() });
        }),
      );
    });
  },
});
