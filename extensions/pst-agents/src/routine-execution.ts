import type { CommandContext } from "@pstdio/sdk/extensions";
import { loadOccurrence, loadRoutine, readRoutinePrompt, updateOccurrence } from "./routine-store";
import { loadRun, refreshRun, wakeAgent, wakeRunId } from "./runs";

const working = new Set<string>();

export async function executeOccurrence(ctx: CommandContext, id: string) {
  const saved = await loadOccurrence(ctx, id);
  if (!saved) throw new Error("Occurrence not found.");
  if (!["checking", "ready"].includes(saved.occurrence.status)) return saved.occurrence;
  const flight = `${ctx.projectId}/${id}`;
  if (working.has(flight)) return saved.occurrence;
  working.add(flight);
  try {
    let current = await loadRoutine(ctx, saved.occurrence.routineId);
    // Admission may commit before its occurrence link. Recovery never starts new work,
    // and must precede Off/pause/configuration checks for already accepted requests.
    const runId = saved.occurrence.runId ?? (await wakeRunId(current.agent.id, `routine:${id}`));
    if (await loadRun(ctx.storage, runId)) {
      const run = await refreshRun(ctx, runId);
      if (run.requestId) return updateOccurrence(ctx, saved, { runId, status: "submitted" });
    }
    if (!current.agent.enabled) return updateOccurrence(ctx, saved, { status: "cancelled", reason: "agent_off" });
    if (!current.routine.enabled || current.routine.revision !== saved.occurrence.revision) {
      return updateOccurrence(ctx, saved, { status: "cancelled", reason: "routine_changed" });
    }
    const prompt = await readRoutinePrompt(ctx.storage, saved.record.asset);
    ctx.signal.throwIfAborted();
    current = await loadRoutine(ctx, saved.occurrence.routineId);
    if (!current.routine.enabled || current.routine.revision !== saved.occurrence.revision) {
      return updateOccurrence(ctx, saved, { status: "cancelled", reason: "routine_changed" });
    }
    if (!current.agent.enabled) return updateOccurrence(ctx, saved, { status: "cancelled", reason: "agent_off" });
    const run = await wakeAgent(
      ctx,
      { agentId: current.agent.id, key: `routine:${id}`, prompt },
      { kind: "routine", routineId: current.routine.id, routineRevision: saved.occurrence.revision },
    );
    if (run.status === "refused")
      return updateOccurrence(ctx, saved, {
        runId: run.id,
        status: "failed",
        reason: run.reason ?? "admission_refused",
      });
    return updateOccurrence(ctx, saved, { runId: run.id, status: run.requestId ? "submitted" : "ready" });
  } finally {
    working.delete(flight);
  }
}
