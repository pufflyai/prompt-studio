import type { ExtensionContextBase, JsonObject, MergePayload } from "@pstdio/sdk/extensions";
import { actorFromSource } from "./attempt-actors";
import { appendAttemptEvent, readAttempt } from "./attempt-storage";
import type { AttemptRecord } from "./attempt-types";

export const recordAttemptMerge = async (ctx: ExtensionContextBase, payload: MergePayload) => {
  const attempt = payload.workspace ? await readAttempt(ctx.storage, payload.workspace.id) : null;
  const latest = attempt?.revisions.at(-1);
  if (!attempt || !latest) return true;
  // Older hosts send the same merge event without a source revision.
  const source =
    "sourceCommitSha" in payload && typeof payload.sourceCommitSha === "string" ? payload.sourceCommitSha : undefined;
  const revision = source ? attempt.revisions.findLast(({ headSha }) => headSha === source) : latest;
  if (!revision) throw new Error("The merged workspace commit does not match a submitted attempt revision.");
  let commitSha = payload.commitSha;
  if (!commitSha) {
    const path = payload.repoPath ?? (await ctx.workspaces.getDefault())?.root_path;
    if (!path) throw new Error("The merge has no target Git folder.");
    const result = await ctx.process.run({ command: ["git", "-C", path, "rev-parse", "HEAD"] });
    if (result.exitCode !== 0) throw new Error(result.stderr);
    commitSha = result.stdout.trim();
  }
  await recordMergedRevision(ctx, attempt, revision, commitSha);
  return revision === latest;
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
  await appendAttemptEvent(ctx.storage, {
    id: `attempt-merged:${attempt.workspaceId}:${revision.headSha}:${commitSha}`,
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
};
