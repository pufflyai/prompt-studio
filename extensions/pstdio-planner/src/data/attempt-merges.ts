import type { ExtensionContextBase, JsonObject, MergePayload } from "@pstdio/sdk/extensions";
import { actorFromSource } from "./attempt-actors";
import { attemptId, selectedAttemptId } from "./attempt-identity";
import { readTicketAttempts } from "./attempt-queries";
import { readRetiredWorkspaceIds } from "./attempt-retirement";
import { attemptEventsCollection, attemptSelectionsCollection, readAttempt } from "./attempt-storage";
import type { AttemptRecord } from "./attempt-types";

const attemptOwnsTicket = async (storage: ExtensionContextBase["storage"], attempt: AttemptRecord) => {
  const id = attemptId(attempt);
  const selection = await attemptSelectionsCollection(storage).get(attempt.ticketId);
  if (selection && selectedAttemptId(selection) !== id) return false;
  const variants = selection ? [attempt] : await readTicketAttempts(storage, [attempt.ticketId]);
  const retired = await readRetiredWorkspaceIds(storage, variants.map(attemptId));
  return !retired.has(id) && variants.every((variant) => attemptId(variant) === id || retired.has(attemptId(variant)));
};

export const recordAttemptMerge = async (ctx: ExtensionContextBase, payload: MergePayload) => {
  const attempt = payload.workspace ? await readAttempt(ctx.storage, payload.workspace.id) : null;
  const latest = attempt?.revisions.at(-1);
  // Older hosts send the same merge event without a source revision.
  const source =
    "sourceCommitSha" in payload && typeof payload.sourceCommitSha === "string" ? payload.sourceCommitSha : undefined;
  if (!attempt || (!source && !latest)) return { complete: true };
  const matching = source ? attempt.revisions.filter(({ headSha }) => headSha === source) : [];
  if (matching.length > 1) throw new Error("The merged workspace commit matches multiple submitted attempt revisions.");
  const revision = source ? matching[0] : latest;
  if (!revision) throw new Error("The merged workspace commit does not match a submitted attempt revision.");
  let commitSha = payload.commitSha;
  if (!commitSha) {
    const path = payload.repoPath ?? (await ctx.workspaces.getDefault())?.root_path;
    if (!path) throw new Error("The merge has no target Git folder.");
    const result = await ctx.process.run({ command: ["git", "-C", path, "rev-parse", "HEAD"] });
    if (result.exitCode !== 0) throw new Error(result.stderr);
    commitSha = result.stdout.trim();
  }
  const event = await recordMergedRevision(ctx, attempt, revision, commitSha);
  if (!source) return { complete: true };
  if (event?.metadata.ticketCompletion === "started")
    throw new Error("The earlier merge's ticket status update could not be verified. Reconcile the ticket manually.");
  return {
    complete:
      revision === latest &&
      event?.metadata.ticketCompletion !== "applied" &&
      (await attemptOwnsTicket(ctx.storage, attempt)),
    ticketId: attempt.ticketId,
    event,
  };
};

export const recordSubmittedMerge = async (
  ctx: ExtensionContextBase,
  attempt: AttemptRecord,
  commitSha: string,
  delivery: JsonObject = {},
) => {
  const revision = attempt.revisions.at(-1);
  if (!revision) return;
  await recordMergedRevision(ctx, attempt, revision, commitSha);
};

const recordMergedRevision = async (
  ctx: ExtensionContextBase,
  attempt: AttemptRecord,
  revision: AttemptRecord["revisions"][number],
  commitSha: string,
) => {
  const id = `attempt-merged:${attempt.workspaceId}:${revision.headSha}:${commitSha}`;
  const events = attemptEventsCollection(ctx.storage);
  await events.createIfAbsent(id, {
    id,
    createdAt: new Date().toISOString(),
    workspaceId: attempt.workspaceId,
    revision: revision.revision,
    type: "attempt_merged",
    actor: actorFromSource(ctx.source),
    sessionId: attempt.implementationSessionId,
    reportId: revision.changeRequestReportId,
    activityId: revision.changeRequestActivityId,
    reviewId: null,
    threadId: null,
    commitSha,
    metadata: { ...delivery, headSha: revision.headSha },
  });
  return events.get(id);
};
