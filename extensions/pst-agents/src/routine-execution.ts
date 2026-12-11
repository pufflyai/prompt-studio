import type { CommandContext } from "@pstdio/sdk/extensions";
import { changed } from "./events";
import { evaluateCheck, PrecheckFailure } from "./routine-check";
import { checkResult, routineSettings } from "./routine-config";
import { loadOccurrence, loadRoutine, type Occurrence, updateOccurrence } from "./routine-store";
import { loadRun, refreshRun, wakeAgent, wakeRunId } from "./runs";
import { readMarkdown, saveRecords, stageMarkdown } from "./storage";

const working = new Set<string>();
type SavedOccurrence = NonNullable<Awaited<ReturnType<typeof loadOccurrence>>>;
async function evaluateAndSave(
  ctx: CommandContext,
  saved: SavedOccurrence,
  settings: ReturnType<typeof routineSettings.parse>,
  payload: object,
) {
  let current = await loadRoutine(ctx, saved.occurrence.routineId);
  let result: ReturnType<typeof checkResult.parse>;
  try {
    result = await evaluateCheck(ctx, current.agent.workspaceId, settings, current.routine.successfulCheckpoint);
  } catch (error) {
    current = await loadRoutine(ctx, saved.occurrence.routineId);
    await updateOccurrence(
      ctx,
      saved,
      {
        status: ctx.signal.aborted ? "cancelled" : "failed",
        reason: error instanceof PrecheckFailure ? error.code : "precheck_failed",
      },
      [
        {
          recordId: current.record.recordId,
          expectedRevision: current.record.revision,
          set: { "/lastEvaluatedAt": saved.occurrence.dueAt },
        },
      ],
    );
    return (await loadOccurrence(ctx, saved.occurrence.id))!;
  }
  ctx.signal.throwIfAborted();
  const asset = await stageMarkdown(ctx.storage, JSON.stringify({ ...payload, result }));
  current = await loadRoutine(ctx, saved.occurrence.routineId);
  if (!current.routine.enabled || current.routine.revision !== saved.occurrence.revision) {
    await updateOccurrence(ctx, saved, { status: "cancelled", reason: "routine_changed" });
    return (await loadOccurrence(ctx, saved.occurrence.id))!;
  }
  const updated: Occurrence = {
    ...saved.occurrence,
    status: result.wakeAgent ? "ready" : "skipped",
    ...(result.checkpointCandidate !== undefined ? { checkpointCandidate: result.checkpointCandidate } : {}),
  };
  await saveRecords(ctx.storage, [
    {
      recordId: current.record.recordId,
      expectedRevision: current.record.revision,
      set: { "/lastEvaluatedAt": saved.occurrence.dueAt },
    },
    { recordId: saved.record.recordId, expectedRevision: saved.record.revision, replace: updated, asset },
  ]);
  await changed(ctx, current.routine.agentId).catch(() => undefined);
  return (await loadOccurrence(ctx, saved.occurrence.id))!;
}

export async function executeOccurrence(ctx: CommandContext, id: string) {
  let saved = await loadOccurrence(ctx, id);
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
    let payload = JSON.parse(await readMarkdown(ctx.storage, saved.record.asset));
    const settings = routineSettings.parse({
      agentId: current.routine.agentId,
      name: current.routine.name,
      time: current.routine.time,
      timezone: current.routine.timezone,
      overlap: current.routine.overlap,
      prompt: payload.prompt,
      check: payload.check,
    });
    if (saved.occurrence.status === "checking") {
      saved = await evaluateAndSave(ctx, saved, settings, payload);
      if (saved.occurrence.status !== "ready") return saved.occurrence;
      payload = JSON.parse(await readMarkdown(ctx.storage, saved.record.asset));
    }
    current = await loadRoutine(ctx, saved.occurrence.routineId);
    if (!current.routine.enabled || current.routine.revision !== saved.occurrence.revision) {
      return updateOccurrence(ctx, saved, { status: "cancelled", reason: "routine_changed" });
    }
    checkResult.parse(payload.result);
    if (!current.agent.enabled) return updateOccurrence(ctx, saved, { status: "cancelled", reason: "agent_off" });
    const run = await wakeAgent(
      ctx,
      { agentId: current.agent.id, key: `routine:${id}`, prompt: settings.prompt },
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
