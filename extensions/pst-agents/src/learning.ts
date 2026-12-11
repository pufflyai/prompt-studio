import type { ExtensionContextBase, RestrictedSessionsApi, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import { withEnabledAgent } from "./agent-state";
import { changed } from "./events";
import { publishCandidate } from "./learning-candidate";
import { reviewPrompt, sourceContext } from "./learning-source";
import {
  cancelLearning,
  type LearningReview,
  policyRecord,
  readLearning,
  reviewKey,
  updateReview,
} from "./learning-storage";
import { qualifiedReviewApi, sameReviewHarness } from "./learning-targets";
import { requireExecutionWorkspace } from "./profiles";
import { type AgentRunV1, agentCommands } from "./public";
import { requireSaved, StaleRevision, saveRecords, stageMarkdown } from "./storage";

export { decideLearning } from "./learning-candidate";

async function digest(input: unknown) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(input)));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
function completedSource(ctx: ExtensionContextBase, run: AgentRunV1) {
  return (
    run.projectId === ctx.projectId &&
    run.status === "submitted" &&
    run.triggerKind !== "learning" &&
    run.requestStatus === "completed" &&
    run.exitCause === "completed" &&
    !!run.sessionId &&
    !!run.requestId &&
    !!run.deviceId
  );
}
function sourceMatchesPolicy(
  run: AgentRunV1,
  mode: "automatic" | "reflect",
  policy: Awaited<ReturnType<typeof policyRecord>>["policy"],
) {
  // Time bounds receipt retention. The frozen policy revision records opt-in.
  return (
    policy.enabled &&
    (mode === "reflect" ||
      (run.learningPolicyRevision === policy.revision && Date.parse(run.createdAt) >= Date.now() - 90 * 86400000))
  );
}

export async function admitLearning(
  ctx: ExtensionContextBase,
  runId: string,
  request = { mode: "automatic" as "automatic" | "reflect", key: "terminal" },
) {
  if (!request.key.trim() || request.key.length > 160)
    throw new Error("Choose a reflection key of at most 160 characters.");
  const outcome = await ctx.commands.execute(agentCommands.runsRefresh, { params: { runId } });
  if (!outcome.ok) throw new Error(outcome.reason);
  const run = outcome.value;
  if (run.id !== runId || !completedSource(ctx, run)) return null;
  const observed = await policyRecord(ctx, run.agentId);
  if (!sourceMatchesPolicy(run, request.mode, observed.policy)) return null;
  if (
    run.deviceId !== observed.agent.deviceId ||
    run.workspaceId !== observed.agent.workspaceId ||
    run.configRevision !== observed.agent.configRevision ||
    run.identityRevision !== observed.agent.identityRevision
  )
    throw new Error("The source request belongs to a different execution device or workspace.");
  const id = await digest([run.id, run.sessionId, run.requestId, run.memoryRevision, request.mode, request.key]);
  const record = await ctx.storage.records.read(ctx.storage.records.id(reviewKey(id)));
  if (record.exists && !record.deleted) {
    await reserveBudget(ctx, id);
    return (await readLearning(ctx, id)).review;
  }
  if (!observed.agent.enabled) return null;
  const api = await qualifiedReviewApi(ctx, observed.policy.reviewHarness);
  const day = new Date().toISOString().slice(0, 10);
  const used = observed.policy.day === day ? observed.policy.used : 0;
  let reason: string | undefined;
  if (!api) reason = "Choose an available qualified review executor in Learning settings.";
  else if (used >= observed.policy.maxReviewsPerDay) reason = "The daily review budget is exhausted.";
  const review: LearningReview = {
    id,
    agentId: run.agentId,
    revision: crypto.randomUUID(),
    policyRevision: observed.policy.revision,
    createdAt: new Date().toISOString(),
    sourceRunId: run.id,
    sourceSessionId: run.sessionId!,
    sourceRequestId: run.requestId!,
    deviceId: run.deviceId!,
    configRevision: run.configRevision,
    identityRevision: run.identityRevision,
    sourceMemoryRevision: run.memoryRevision,
    memoryRevision: observed.agent.memoryRevision,
    ...(observed.policy.reviewHarness ? { reviewHarness: observed.policy.reviewHarness } : {}),
    mode: request.mode,
    key: request.key,
    state: reason ? "skipped" : "admitting",
    ...(reason ? { reason } : {}),
  };
  // Admission receipts remain small; source bytes and later candidate bytes are assets.
  const admitted = await saveLearningAdmission(ctx, record, review);
  if (admitted.state === "skipped") {
    await changed(ctx, review.agentId);
    return admitted;
  }
  await reserveBudget(ctx, id);
  await changed(ctx, review.agentId);
  return (await readLearning(ctx, id)).review;
}

async function saveLearningAdmission(
  ctx: ExtensionContextBase,
  record: Awaited<ReturnType<ExtensionContextBase["storage"]["records"]["read"]>>,
  review: LearningReview,
) {
  try {
    await saveRecords(ctx.storage, [{ recordId: record.recordId, expectedRevision: record.revision, replace: review }]);
    return review;
  } catch (error) {
    if (!(error instanceof StaleRevision)) throw error;
    return (await readLearning(ctx, review.id)).review;
  }
}

async function sourceHasConsent(ctx: ExtensionContextBase, review: LearningReview) {
  if (review.mode !== "automatic") return true;
  const source = await ctx.commands.execute(agentCommands.runsShow, { params: { runId: review.sourceRunId } });
  if (!source.ok) throw new Error(source.reason);
  return source.value.id === review.sourceRunId && source.value.learningPolicyRevision === review.policyRevision;
}

async function reserveBudget(ctx: ExtensionContextBase, id: string) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const saved = await readLearning(ctx, id);
    if (saved.review.state !== "admitting") return;
    const observed = await currentPolicy(ctx, saved.review);
    if (!observed || !(await sourceHasConsent(ctx, saved.review))) {
      await cancelLearning(ctx, id);
      return;
    }
    if (!observed.agent.enabled) {
      await updateReview(ctx, saved, { state: "skipped", reason: "The Agent was turned Off before review admission." });
      return;
    }
    const day = new Date().toISOString().slice(0, 10);
    const used = observed.policy.day === day ? observed.policy.used : 0;
    if (used >= observed.policy.maxReviewsPerDay) {
      await updateReview(ctx, saved, { state: "skipped", reason: "The daily review budget is exhausted." });
      return;
    }
    const result = await ctx.storage.records.commitIfCurrent({
      operationId: crypto.randomUUID(),
      edits: [
        {
          recordId: observed.agentRecord.recordId,
          expectedRevision: observed.agentRecord.revision,
          set: { "/enabled": true },
        },
        {
          recordId: observed.record.recordId,
          expectedRevision: observed.record.revision,
          set: { "/day": day, "/used": used + 1 },
        },
        { recordId: saved.record.recordId, expectedRevision: saved.record.revision, set: { "/state": "queued" } },
      ],
    });
    if (result) {
      requireSaved(result);
      return;
    }
  }
  await cancelLearning(ctx, id);
}

async function currentPolicy(ctx: ExtensionContextBase, review: LearningReview) {
  const current = await policyRecord(ctx, review.agentId);
  return current.policy.enabled &&
    current.policy.revision === review.policyRevision &&
    sameReviewHarness(current.policy.reviewHarness, review.reviewHarness) &&
    current.agent.configRevision === review.configRevision &&
    current.agent.identityRevision === review.identityRevision
    ? current
    : null;
}
function checkReceipt(ctx: ExtensionContextBase, review: LearningReview, receipt: SessionSubmissionReceipt) {
  if (
    receipt.projectId !== ctx.projectId ||
    receipt.deviceId !== review.deviceId ||
    receipt.key !== reviewKey(review.id) ||
    (review.reviewSessionId && review.reviewSessionId !== receipt.sessionId) ||
    (review.reviewRequestId && review.reviewRequestId !== receipt.requestId)
  )
    throw new Error("The review receipt belongs to a different project, device or request.");
}
export async function processLearning(ctx: ExtensionContextBase, id: string) {
  let saved = await readLearning(ctx, id);
  if (saved.review.state === "admitting") {
    await reserveBudget(ctx, id);
    saved = await readLearning(ctx, id);
  }
  if (!["queued", "running"].includes(saved.review.state)) return saved.review;
  if (Date.now() - Date.parse(saved.review.createdAt) >= 600000) return cancelLearning(ctx, id);
  const observed = await currentPolicy(ctx, saved.review);
  if (!observed) return cancelLearning(ctx, id);
  const api = ctx.sessions.restricted;
  if (!api) return updateReview(ctx, saved, { state: "failed", reason: "Restricted review execution is unavailable." });
  try {
    const accepted = await api.get({ key: reviewKey(id) });
    if (!accepted && !(await sourceHasConsent(ctx, saved.review))) return cancelLearning(ctx, id);
    if (!accepted && !(await qualifiedReviewApi(ctx, saved.review.reviewHarness)))
      return updateReview(ctx, saved, {
        state: "failed",
        reason: "The selected review executor changed or is unavailable.",
      });
    if (!accepted) await requireExecutionWorkspace(ctx, observed.agent);
    if (!accepted && saved.review.state === "queued") {
      if (!(await prepareReviewSource(ctx, api, saved))) return cancelLearning(ctx, id);
      saved = await readLearning(ctx, id);
    }
    const prompt = accepted ? "" : await reviewPrompt(ctx, saved);
    if (!(await currentPolicy(ctx, saved.review))) return cancelLearning(ctx, id);
    // Accepted exact requests remain recoverable while the Agent is Off.
    const receipt = accepted ?? (await submitReview(ctx, api, saved.review, prompt));
    return await settleAdmittedReview(ctx, api, saved.review, receipt);
  } catch (error) {
    return processFailure(ctx, id, error);
  }
}

async function prepareReviewSource(
  ctx: ExtensionContextBase,
  api: RestrictedSessionsApi,
  saved: Awaited<ReturnType<typeof readLearning>>,
) {
  if (!(await currentPolicy(ctx, saved.review))) return false;
  const source = await sourceContext(ctx, api, saved.review);
  const observed = await currentPolicy(ctx, saved.review);
  if (!observed) return false;
  const asset = await stageMarkdown(ctx.storage, JSON.stringify(source));
  requireSaved(
    await ctx.storage.records.commitIfCurrent({
      operationId: crypto.randomUUID(),
      edits: [
        {
          recordId: saved.record.recordId,
          expectedRevision: saved.record.revision,
          set: { "/state": "running", "/revision": crypto.randomUUID() },
          asset,
        },
        {
          recordId: observed.record.recordId,
          expectedRevision: observed.record.revision,
          set: { "/revision": observed.policy.revision },
        },
      ],
    }),
  );
  return true;
}

async function settleAdmittedReview(
  ctx: ExtensionContextBase,
  api: RestrictedSessionsApi,
  review: LearningReview,
  receipt: SessionSubmissionReceipt,
) {
  checkReceipt(ctx, review, receipt);
  if (!(await currentPolicy(ctx, review))) return cancelLearning(ctx, review.id);
  let saved = await readLearning(ctx, review.id);
  if (saved.review.state !== "running") {
    await api.cancel({ key: reviewKey(review.id) });
    return saved.review;
  }
  if (!saved.review.reviewRequestId) {
    await updateReview(ctx, saved, { reviewSessionId: receipt.sessionId, reviewRequestId: receipt.requestId });
    saved = await readLearning(ctx, review.id);
  }
  return settleReview(ctx, api, saved);
}

async function submitReview(
  ctx: ExtensionContextBase,
  api: RestrictedSessionsApi,
  review: LearningReview,
  prompt: string,
) {
  return withEnabledAgent(ctx, review.agentId, async ({ agent, record }) => {
    if (agent.configRevision !== review.configRevision || agent.identityRevision !== review.identityRevision)
      throw new StaleRevision();
    const selected = review.reviewHarness;
    if (!selected || !(await qualifiedReviewApi(ctx, selected)))
      throw new Error("The selected review executor changed or is unavailable.");
    if (!(await currentPolicy(ctx, review))) throw new StaleRevision();
    return api.submit({
      contractVersion: 1,
      key: reviewKey(review.id),
      title: "Review proposed agent memory",
      harness: selected.harness,
      qualifiedTargetId: selected.id,
      workspaceId: agent.workspaceId,
      prompt,
      precondition: { recordId: record.recordId, revision: record.revision },
      limits: { timeoutMs: 10 * 60 * 1000, maxOutputBytes: 16 * 1024 },
    });
  });
}

async function processFailure(ctx: ExtensionContextBase, id: string, error: unknown) {
  const saved = await readLearning(ctx, id);
  if (!["running", "queued"].includes(saved.review.state)) return saved.review;
  if (!(await currentPolicy(ctx, saved.review))) return cancelLearning(ctx, id);
  if (error instanceof StaleRevision) return saved.review;
  return updateReview(ctx, saved, {
    reason: "Review progress is unavailable. The same request will be checked again within its time limit.",
  });
}

async function settleReview(
  ctx: ExtensionContextBase,
  api: RestrictedSessionsApi,
  saved: Awaited<ReturnType<typeof readLearning>>,
) {
  const terminal = await api.get({ key: reviewKey(saved.review.id) });
  if (!terminal) return saved.review;
  checkReceipt(ctx, saved.review, terminal);
  if (["failed", "cancelled"].includes(terminal.status))
    return updateReview(ctx, saved, {
      state: "failed",
      reason: "The restricted review did not complete successfully.",
    });
  if (terminal.status !== "completed" || terminal.exitCause !== "completed") return saved.review;
  const output = await api.output({ key: reviewKey(saved.review.id) });
  if (!output) return saved.review;
  checkReceipt(ctx, saved.review, output.receipt);
  if (output.receipt.status !== "completed" || output.receipt.exitCause !== "completed")
    throw new Error("Review output is not from a successful terminal request.");
  if (!(await currentPolicy(ctx, saved.review))) return cancelLearning(ctx, saved.review.id);
  try {
    return await publishCandidate(ctx, saved.review.id, output.text);
  } catch (error) {
    if (error instanceof StaleRevision) return (await readLearning(ctx, saved.review.id)).review;
    const current = await readLearning(ctx, saved.review.id);
    if (current.review.state !== "running" || current.record.revision !== saved.record.revision) return current.review;
    return updateReview(ctx, saved, {
      state: "failed",
      reason:
        "The restricted review did not produce a valid memory proposal. Inspect its source and request a new reflection.",
    });
  }
}
