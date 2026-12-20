import type { CommandContext } from "@pstdio/sdk/extensions";
import {
  loadOccurrence,
  loadRoutine,
  matchesRoutineSession,
  readRoutinePrompt,
  updateOccurrence,
} from "./routine-store";
import { AgentBusy, loadRun, retrySavedRun, wakeAgent, wakeRunId } from "./runs";
import { markdownFile } from "./storage";

const working = new Set<string>();

type SavedOccurrence = NonNullable<Awaited<ReturnType<typeof loadOccurrence>>>;

async function retryOccurrence(ctx: CommandContext, saved: SavedOccurrence, runId: string) {
  const run = await retrySavedRun(ctx, runId, "routine");
  if (run.status === "refused") {
    return updateOccurrence(ctx, saved, { runId, status: "cancelled", reason: run.reason ?? "admission_refused" });
  }
  return updateOccurrence(ctx, saved, { runId, status: run.requestId ? "submitted" : "ready" });
}

async function routineThread(ctx: CommandContext, { routine, agent }: Awaited<ReturnType<typeof loadRoutine>>) {
  if (!routine.conversation) return;
  const root = (await loadRun(ctx.storage, routine.conversation.root))?.run;
  if (
    !root?.sessionId ||
    root.threadId ||
    root.triggerKind !== "routine" ||
    root.routineId !== routine.id ||
    root.routineRevision !== routine.revision ||
    root.projectId !== ctx.projectId ||
    root.deviceId !== agent.deviceId ||
    root.agentId !== agent.id ||
    root.configRevision !== agent.configRevision ||
    root.identityRevision !== agent.identityRevision ||
    root.memoryRevision !== agent.memoryRevision
  )
    return;
  const session = await ctx.sessions.get(root.sessionId);
  if (matchesRoutineSession(root, session)) return root.id;
}

async function executeSavedOccurrence(ctx: CommandContext, initial: SavedOccurrence) {
  const saved = initial;
  const id = initial.occurrence.id;
  let current = await loadRoutine(ctx, saved.occurrence.routineId);
  // An existing intent reconciles the exact key. Admission checks current On and routine state
  // before submitting new work, and recovers any request accepted before Off or Pause.
  const runId = saved.occurrence.runId ?? (await wakeRunId(current.agent.id, `routine:${id}`));
  if (await loadRun(ctx.storage, runId)) return retryOccurrence(ctx, saved, runId);
  if (!current.agent.enabled) return updateOccurrence(ctx, saved, { status: "cancelled", reason: "agent_off" });
  if (!current.routine.enabled || current.routine.revision !== saved.occurrence.revision) {
    return updateOccurrence(ctx, saved, { status: "cancelled", reason: "routine_changed" });
  }
  const prompt = await readRoutinePrompt(ctx.storage, markdownFile(saved.record));
  ctx.signal.throwIfAborted();
  current = await loadRoutine(ctx, saved.occurrence.routineId);
  if (!current.routine.enabled || current.routine.revision !== saved.occurrence.revision) {
    return updateOccurrence(ctx, saved, { status: "cancelled", reason: "routine_changed" });
  }
  if (!current.agent.enabled) return updateOccurrence(ctx, saved, { status: "cancelled", reason: "agent_off" });
  const run = await wakeAgent(
    ctx,
    { agentId: current.agent.id, key: `routine:${id}`, prompt, threadId: await routineThread(ctx, current) },
    { kind: "routine", routineId: current.routine.id, routineRevision: saved.occurrence.revision },
  );
  if (run.status === "refused")
    return updateOccurrence(ctx, saved, {
      runId: run.id,
      status: "failed",
      reason: run.reason ?? "admission_refused",
    });
  return updateOccurrence(ctx, saved, { runId: run.id, status: run.requestId ? "submitted" : "ready" });
}

export async function executeOccurrence(ctx: CommandContext, id: string) {
  const saved = await loadOccurrence(ctx, id);
  if (!saved) throw new Error("Occurrence not found.");
  if (!["checking", "ready"].includes(saved.occurrence.status)) return saved.occurrence;
  const flight = `${ctx.projectId}/${id}`;
  if (working.has(flight)) return saved.occurrence;
  working.add(flight);
  try {
    return await executeSavedOccurrence(ctx, saved);
  } catch (error) {
    if (!(error instanceof AgentBusy)) throw error;
    const current = await loadRoutine(ctx, saved.occurrence.routineId);
    if (current.routine.overlap !== "skip") throw error;
    const latest = await loadOccurrence(ctx, id);
    if (!latest || !["checking", "ready"].includes(latest.occurrence.status)) throw error;
    return await updateOccurrence(ctx, latest, { status: "skipped", reason: "active_request" });
  } finally {
    working.delete(flight);
  }
}
