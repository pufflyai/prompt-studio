import type { CommandContext } from "@pstdio/sdk/extensions";
import { loadAgent, requireDevice } from "./profiles";
import { requireAdmissionOwner } from "./run-owner";
import { readRunWorkspaceSessions } from "./run-workspace";
import { type AgentRun, loadRun, projectRunStatus, runKind } from "./runs";
import { requireSaved } from "./storage";
export async function reconcileRun(ctx: CommandContext, id: string, decision: "adopt" | "abandon") {
  const saved = await loadRun(ctx.storage, id);
  if (!saved) throw new Error("Run not found.");
  const { run, record } = saved;
  const dismissWake = run.triggerKind === "scheduled" && decision === "abandon";
  if (run.admissionKey && !dismissWake) throw new Error("Use runs refresh for durable submission receipts.");
  const { agent, record: profile } = await loadAgent(ctx.storage, run.agentId);
  await requireDevice(ctx, agent);
  if (projectRunStatus(run.projectId, run.id, run.status) !== "uncertain" || agent.activeRunId !== id) {
    throw new Error("Only the current uncertain run can be resolved.");
  }
  const result = dismissWake ? await sessionForDismissedWake(ctx, run) : await matchingSession(ctx, run, decision);
  const terminal = dismissWake ? terminalStatus(result?.status) : undefined;
  const updated = {
    ...run,
    status: result ? "submitted" : "abandoned",
    sessionId: result?.id ?? null,
    ...(terminal ? { requestStatus: terminal } : {}),
  } satisfies AgentRun;
  requireSaved(
    await ctx.storage.records.commitIfCurrent({
      operationId: crypto.randomUUID(),
      edits: [
        {
          recordId: profile.recordId,
          expectedRevision: profile.revision,
          set: { "/activeRunId": result && !dismissWake ? id : null },
        },
        { recordId: record.recordId, expectedRevision: record.revision, replace: updated },
      ],
    }),
  );
  return updated;
}

async function sessionForDismissedWake(ctx: CommandContext, run: AgentRun) {
  // Without a submission claim, clearing the profile pointer also fences any pending admission.
  if (!run.submissionStarted) return;
  await requireAdmissionOwner(ctx, run);
  if (run.admissionKey && (await ctx.sessions.submissions.get({ key: run.admissionKey }))) {
    throw new Error("A session was accepted. Retry the wake to recover its receipt.");
  }
  if (!run.contextWorkspaceId) throw new Error("The saved wake workspace is unavailable.");
  const workspaceId = run.contextWorkspaceId;
  const { items, nextCursor } = await readRunWorkspaceSessions(ctx, workspaceId);
  if (nextCursor || items.some((item) => item.workspaceId !== workspaceId || !terminalStatus(item.status))) {
    throw new Error("A matching session may still be active. Check Sessions before dismissing this wake.");
  }
  if (items.length !== 1) return;
  const { items: linked } = await readRunWorkspaceSessions(ctx, workspaceId, {
    type: runKind,
    id: run.id,
    projectId: ctx.projectId,
    extensionId: ctx.extensionId,
  });
  if (linked.some((item) => item.id === items[0]!.id)) return items[0];
}

async function matchingSession(ctx: CommandContext, run: AgentRun, decision: "adopt" | "abandon") {
  const { items, nextCursor } = await ctx.sessions.query({
    anchor: { type: runKind, id: run.id, projectId: ctx.projectId, extensionId: ctx.extensionId },
    limit: 2,
    includeArchived: true,
  });
  const result = items[0];
  const failedBeforeWorkspaceLink =
    result && !result.workspaceId && (result.status === "failed" || result.status === "cancelled");
  if (
    items.length > 1 ||
    nextCursor ||
    (result && result.workspaceId !== run.workspaceId && !failedBeforeWorkspaceLink)
  ) {
    throw new Error("The linked session is ambiguous. Verify the run in Sessions before resolving it.");
  }
  if (decision === "adopt" && !result) throw new Error("No matching session was found.");
  if (decision === "abandon") {
    if (result) throw new Error("A matching session was found. Adopt it before waking again.");
    // Older receipts carry no fence and may have already entered the host.
    if (run.submissionStarted !== false) {
      throw new Error(
        "Prompt Studio may still create a session for this wake. Link its matching session when it appears.",
      );
    }
  }
  return result;
}

function terminalStatus(status: string | undefined) {
  if (status === "completed" || status === "failed" || status === "cancelled") return status;
}
