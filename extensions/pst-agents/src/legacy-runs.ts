import type { CommandContext } from "@pstdio/sdk/extensions";
import { loadAgent, requireDevice } from "./profiles";
import { type AgentRun, loadRun, projectRunStatus, runKind } from "./runs";
import { requireSaved } from "./storage";
export async function reconcileRun(ctx: CommandContext, id: string, decision: "adopt" | "abandon") {
  const saved = await loadRun(ctx.storage, id);
  if (!saved) throw new Error("Run not found.");
  if (saved.run.admissionKey) throw new Error("Use runs refresh for durable submission receipts.");
  const { run, record } = saved;
  const { agent, record: profile } = await loadAgent(ctx.storage, run.agentId);
  await requireDevice(ctx, agent);
  if (projectRunStatus(run.projectId, run.id, run.status) !== "uncertain" || agent.activeRunId !== id) {
    throw new Error("Only the current uncertain run can be resolved.");
  }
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
  const updated = {
    ...run,
    status: result ? "submitted" : "abandoned",
    sessionId: result?.id ?? null,
  } satisfies AgentRun;
  requireSaved(
    await ctx.storage.records.commitIfCurrent({
      operationId: crypto.randomUUID(),
      edits: [
        {
          recordId: profile.recordId,
          expectedRevision: profile.revision,
          set: { "/activeRunId": result ? id : null },
        },
        { recordId: record.recordId, expectedRevision: record.revision, replace: updated },
      ],
    }),
  );
  return updated;
}
