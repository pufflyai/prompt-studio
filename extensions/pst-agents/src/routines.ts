import type { CommandContext, ExtensionContextBase, StorageGroup } from "@pstdio/sdk/extensions";
import { changed } from "./events";
import { loadAgent, requireDevice } from "./profiles";
import { nextOccurrence, type Routine, type RoutineSettings, routineSettings } from "./routine-config";
import { executeOccurrence } from "./routine-execution";
import { notifyChannel } from "./routine-report";
import {
  loadOccurrence,
  loadRoutine,
  type Occurrence,
  occurrenceKey,
  stageCurrentProjectCheckPrompt,
  updateOccurrence,
} from "./routine-store";
import { hash, isTerminalRequest, refreshRun } from "./runs";
import { stageRoutine } from "./stage-routine";
import { StaleRevision, saveRecords, stageMarkdown } from "./storage";
import { projectStatusCheck } from "./supervisor-defaults";

export { loadRoutine, readRoutine } from "./routine-store";

export async function createRoutine(ctx: ExtensionContextBase, input: RoutineSettings) {
  const settings = routineSettings.parse(input);
  const { agent, record: owner } = await loadAgent(ctx.storage, settings.agentId);
  await requireDevice(ctx, agent);
  const edit = await stageRoutine(ctx.storage, agent.deviceId, settings);
  const routine = edit.replace;
  await requireDevice(ctx, agent);
  await saveRecords(ctx.storage, [
    { recordId: owner.recordId, expectedRevision: owner.revision, set: { "/enabled": agent.enabled } },
    edit,
  ]);
  await changed(ctx, routine.agentId).catch(() => undefined);
  return routine;
}

// Editing a prompt or toggling a routine must preserve any runs the user already cancelled.
function nextScheduledTime(
  routine: Routine,
  { time, timezone, cadence }: Pick<Routine, "time" | "timezone" | "cadence">,
) {
  const now = new Date();
  if (
    (routine.cadence ?? "daily") === (cadence ?? "daily") &&
    routine.time === time &&
    routine.timezone === timezone &&
    routine.nextDueAt > now.toISOString()
  )
    return routine.nextDueAt;
  // Switching interval length must never bring the next check forward over cancelled runs.
  if (
    (routine.cadence === "hourly" && cadence === "every-two-hours") ||
    (routine.cadence === "every-two-hours" && cadence === "hourly")
  )
    return nextOccurrence(
      time,
      timezone,
      new Date(Math.max(now.getTime(), Date.parse(routine.nextDueAt) - 1)),
      cadence,
    );
  return nextOccurrence(time, timezone, now, cadence);
}

export async function configureRoutine(
  ctx: ExtensionContextBase,
  id: string,
  expectedRevision: string,
  input: RoutineSettings,
) {
  const { routine, record, agent } = await loadRoutine(ctx, id);
  if (routine.revision !== expectedRevision) throw new StaleRevision();
  if (routine.active)
    throw new Error("Wait for the current routine and pending continuation before changing its configuration.");
  const settings = routineSettings.parse({
    ...input,
    cadence: input.cadence ?? routine.cadence ?? "daily",
    name: input.name ?? routine.name,
    overlap: input.overlap ?? routine.overlap,
  });
  if (settings.cadence !== "daily" && (settings.time !== routine.time || settings.timezone !== routine.timezone))
    throw new Error(
      "An interval routine has no daily time or time zone. Keep its saved schedule when editing the prompt.",
    );
  if (settings.agentId !== routine.agentId) throw new Error("A routine cannot change agent.");
  const { prompt, ...metadata } = settings;
  const asset = await stageMarkdown(ctx.storage, JSON.stringify({ prompt }));
  const updated = {
    ...routine,
    ...metadata,
    revision: crypto.randomUUID(),
    nextDueAt: nextScheduledTime(routine, settings),
  };
  await requireDevice(ctx, agent);
  await saveRecords(ctx.storage, [
    { recordId: record.recordId, expectedRevision: record.revision, replace: updated, asset },
  ]);
  await changed(ctx, routine.agentId).catch(() => undefined);
  return updated;
}

export async function pauseRoutine(ctx: ExtensionContextBase, id: string, expectedRevision: string, enabled: boolean) {
  const { routine, record } = await loadRoutine(ctx, id);
  if (routine.revision !== expectedRevision) throw new StaleRevision();
  const pending = routine.pendingOccurrenceId ? await loadOccurrence(ctx, routine.pendingOccurrenceId) : null;
  const updated = {
    ...routine,
    enabled,
    revision: crypto.randomUUID(),
    pendingOccurrenceId: null,
    nextDueAt: nextScheduledTime(routine, routine),
  };
  const edits: StorageGroup["edits"] = [
    { recordId: record.recordId, expectedRevision: record.revision, replace: updated },
  ];
  if (pending)
    edits.push({
      recordId: pending.record.recordId,
      expectedRevision: pending.record.revision,
      replace: { ...pending.occurrence, status: "cancelled", reason: "routine_paused" },
    });
  await saveRecords(ctx.storage, edits);
  await changed(ctx, routine.agentId).catch(() => undefined);
  return updated;
}

function occurrenceDisposition(routine: Routine, agentEnabled: boolean, due: Date, manual?: boolean) {
  let status: Occurrence["status"] = "ready";
  let reason: string | undefined;
  if (!agentEnabled || !routine.enabled) {
    status = "skipped";
    reason = agentEnabled ? "routine_paused" : "agent_off";
  } else if (!manual && Math.floor(due.getTime() / 60_000) !== Math.floor(Date.now() / 60_000)) {
    status = "skipped";
    reason = "missed_occurrence";
  } else if (routine.activeOccurrenceId) {
    status = routine.overlap === "coalesce" && !routine.pendingOccurrenceId ? "coalesced" : "skipped";
    reason = "overlap";
  }
  return { status, reason };
}

function occurrenceId(routine: Routine, dueAt: string) {
  return hash(JSON.stringify([routine.id, routine.revision, dueAt]));
}

export async function cancelUpcoming(ctx: ExtensionContextBase, agentId: string, routineId: string, dueAt: string) {
  const { routine, record, agent } = await loadRoutine(ctx, routineId);
  if (
    routine.agentId !== agentId ||
    !agent.enabled ||
    !routine.enabled ||
    routine.nextDueAt !== dueAt ||
    dueAt <= new Date().toISOString()
  )
    throw new StaleRevision();

  const id = await occurrenceId(routine, dueAt);
  if (await loadOccurrence(ctx, id)) throw new StaleRevision();
  const nextDueAt = nextOccurrence(routine.time, routine.timezone, new Date(dueAt), routine.cadence);
  // Record the same key a dispatch would use, without changing the revision of an active run.
  const occurrence: Occurrence = {
    id,
    routineId,
    dueAt,
    revision: routine.revision,
    status: "cancelled",
    reason: "user_cancelled",
  };
  await saveRecords(ctx.storage, [
    { recordId: record.recordId, expectedRevision: record.revision, set: { "/nextDueAt": nextDueAt } },
    { recordId: ctx.storage.records.id(occurrenceKey(id)), replace: occurrence },
  ]);
  await changed(ctx, agentId).catch(() => undefined);
  return { nextDueAt };
}

async function findConcurrentOccurrence(ctx: CommandContext, occurrence: Occurrence, updatedPrompt: boolean) {
  if (await loadOccurrence(ctx, occurrence.id)) return occurrence.id;
  if (updatedPrompt) {
    const { routine } = await loadRoutine(ctx, occurrence.routineId);
    const id = await occurrenceId(routine, occurrence.dueAt);
    if (await loadOccurrence(ctx, id)) return id;
  }
}

export async function dispatchOccurrence(
  ctx: CommandContext,
  routineId: string,
  dueAt: string,
  options: { manual?: boolean } = {},
) {
  const { routine, record, agent } = await loadRoutine(ctx, routineId);
  const due = new Date(dueAt);
  if (!Number.isFinite(due.getTime()) || due.toISOString() !== dueAt) throw new Error("Use an exact UTC occurrence.");
  const priorId = await occurrenceId(routine, dueAt);
  if (await loadOccurrence(ctx, priorId)) return executeOccurrence(ctx, priorId);
  const { status, reason } = occurrenceDisposition(routine, agent.enabled, due, options.manual);
  const updatedPrompt =
    status === "ready" && record.asset && routine.name === projectStatusCheck.name
      ? await stageCurrentProjectCheckPrompt(ctx.storage, record.asset)
      : undefined;
  // Approval and occurrence identity are both tied to the exact routine revision.
  const revision = updatedPrompt ? crypto.randomUUID() : routine.revision;
  const id = updatedPrompt ? await occurrenceId({ ...routine, revision }, dueAt) : priorId;
  const asset = updatedPrompt ?? record.asset;
  const occurrence: Occurrence = {
    id,
    routineId,
    dueAt,
    revision,
    status,
    ...(reason ? { reason } : {}),
  };
  const changes = {
    ...(updatedPrompt ? { revision } : {}),
    ...(status === "ready" ? { activeOccurrenceId: id, active: true } : {}),
    ...(status === "coalesced" ? { pendingOccurrenceId: id } : {}),
    ...(!options.manual
      ? { nextDueAt: nextOccurrence(routine.time, routine.timezone, new Date(), routine.cadence) }
      : {}),
  };
  try {
    await saveRecords(ctx.storage, [
      {
        recordId: record.recordId,
        expectedRevision: record.revision,
        set: Object.fromEntries(Object.entries(changes).map(([key, value]) => [`/${key}`, value])),
        ...(updatedPrompt ? { asset: updatedPrompt } : {}),
      },
      {
        recordId: ctx.storage.records.id(occurrenceKey(id)),
        replace: occurrence,
        ...(asset ? { asset } : {}),
      },
    ]);
  } catch (error) {
    if (!(error instanceof StaleRevision)) throw error;
    const committedId = await findConcurrentOccurrence(ctx, occurrence, Boolean(updatedPrompt));
    if (!committedId) throw error;
    return executeOccurrence(ctx, committedId);
  }
  return executeOccurrence(ctx, id);
}

async function settleOccurrence(
  ctx: CommandContext,
  saved: NonNullable<Awaited<ReturnType<typeof loadOccurrence>>>,
  worker: boolean,
) {
  if (!saved.occurrence.runId) throw new Error("The submitted occurrence has no request receipt.");
  const run = await refreshRun(ctx, saved.occurrence.runId);
  if (!isTerminalRequest(run)) return;
  const success = run.requestStatus === "completed" && run.exitCause === "completed";
  const current = await loadRoutine(ctx, saved.occurrence.routineId);
  const edits: StorageGroup["edits"] = [];
  let status: Occurrence["status"] = "failed";
  if (success) status = "completed";
  else if (run.requestStatus === "cancelled") status = "cancelled";
  let reason: string = run.exitCause ?? "unknown_terminal";
  if (success) {
    const canNotify =
      current.routine.enabled && current.agent.enabled && current.routine.revision === saved.occurrence.revision;
    const notification = await notifyChannel(ctx, saved.occurrence, run, worker, edits, canNotify).catch(() => {
      if (canNotify) return worker ? "retry" : "defer";
    });
    // Active occurrences are picked up by the next minute's scheduled worker.
    if (notification === "defer") return;
    if (notification === "retry") {
      const attempts = saved.occurrence.notificationAttempts ?? 0;
      if (attempts < 3) {
        await updateOccurrence(ctx, saved, { notificationAttempts: attempts + 1 }, edits);
        return;
      }
      reason = "channel_unavailable";
    } else if (notification) reason = notification;
  }
  if (success && saved.occurrence.checkpointCandidate !== undefined)
    edits.push({
      recordId: current.record.recordId,
      expectedRevision: current.record.revision,
      set: { "/successfulCheckpoint": saved.occurrence.checkpointCandidate },
    });
  await updateOccurrence(ctx, saved, { status, reason }, edits);
}

const dispatchWorkers = new Set([
  "pstdio.agents.command.routines.dispatch",
  "pstdio.agents.command.routines.dispatch-batch",
]);

export async function reconcileRoutine(ctx: CommandContext, id: string, dispatch = false) {
  const subject = ctx.invocation.authority?.subject;
  // A legacy scheduler can settle a run but cannot authorize a channel send.
  const worker =
    dispatch &&
    (subject ? subject.kind === "automation" && dispatchWorkers.has(subject.commandRef) : ctx.source === "automation");
  let current = await loadRoutine(ctx, id);
  if (!current.routine.activeOccurrenceId) return current.routine;
  let saved = await loadOccurrence(ctx, current.routine.activeOccurrenceId);
  if (!saved) throw new Error("The active occurrence is unavailable.");
  if (saved.occurrence.status === "checking" || saved.occurrence.status === "ready") {
    await executeOccurrence(ctx, saved.occurrence.id);
    saved = (await loadOccurrence(ctx, saved.occurrence.id))!;
  }
  if (saved.occurrence.status === "submitted") {
    await settleOccurrence(ctx, saved, worker);
    saved = (await loadOccurrence(ctx, saved.occurrence.id))!;
  }
  if (["checking", "ready", "submitted"].includes(saved.occurrence.status)) return current.routine;
  current = await loadRoutine(ctx, id);
  if (current.routine.activeOccurrenceId !== saved.occurrence.id) return current.routine;
  const pending = current.routine.pendingOccurrenceId
    ? await loadOccurrence(ctx, current.routine.pendingOccurrenceId)
    : null;
  const start = pending && current.routine.enabled && pending.occurrence.revision === current.routine.revision;
  const updated = {
    ...current.routine,
    activeOccurrenceId: start ? pending.occurrence.id : null,
    pendingOccurrenceId: null,
    active: Boolean(start),
  };
  const edits: StorageGroup["edits"] = [
    { recordId: current.record.recordId, expectedRevision: current.record.revision, replace: updated },
  ];
  if (pending)
    edits.push({
      recordId: pending.record.recordId,
      expectedRevision: pending.record.revision,
      replace: { ...pending.occurrence, status: start ? "ready" : "cancelled" },
    });
  await saveRecords(ctx.storage, edits);
  if (start) await executeOccurrence(ctx, pending.occurrence.id);
  await changed(ctx, updated.agentId).catch(() => undefined);
  return updated;
}
