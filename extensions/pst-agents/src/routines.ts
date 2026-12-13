import type { CommandContext, ExtensionContextBase, StorageGroup } from "@pstdio/sdk/extensions";
import { changed } from "./events";
import { loadAgent, requireDevice } from "./profiles";
import { nextOccurrence, type Routine, type RoutineSettings, routineSettings } from "./routine-config";
import { executeOccurrence } from "./routine-execution";
import {
  loadOccurrence,
  loadRoutine,
  type Occurrence,
  occurrenceKey,
  routineKey,
  updateOccurrence,
} from "./routine-store";
import { hash, isTerminalRequest, refreshRun } from "./runs";
import { StaleRevision, saveRecords, stageMarkdown } from "./storage";

export { loadRoutine, readRoutine } from "./routine-store";

export async function createRoutine(ctx: ExtensionContextBase, input: RoutineSettings) {
  const settings = routineSettings.parse(input);
  const { agent, record: owner } = await loadAgent(ctx.storage, settings.agentId);
  await requireDevice(ctx, agent);
  const { prompt, ...metadata } = settings;
  const asset = await stageMarkdown(ctx.storage, JSON.stringify({ prompt }));
  const routine = {
    ...metadata,
    id: ctx.storage.ids.create("routine"),
    deviceId: agent.deviceId,
    revision: crypto.randomUUID(),
    enabled: true,
    nextDueAt: nextOccurrence(settings.time, settings.timezone, new Date()),
    lastEvaluatedAt: null,
    successfulCheckpoint: null,
    activeOccurrenceId: null,
    pendingOccurrenceId: null,
    active: false,
  };
  await requireDevice(ctx, agent);
  await saveRecords(ctx.storage, [
    { recordId: owner.recordId, expectedRevision: owner.revision, set: { "/enabled": agent.enabled } },
    { recordId: ctx.storage.records.id(routineKey(routine.id)), replace: routine, asset },
  ]);
  await changed(ctx, routine.agentId).catch(() => undefined);
  return routine;
}

// Editing a prompt or toggling a routine must preserve any runs the user already cancelled.
function nextScheduledTime(routine: Routine, { time, timezone }: Pick<Routine, "time" | "timezone">) {
  const now = new Date();
  if (routine.time === time && routine.timezone === timezone && routine.nextDueAt > now.toISOString())
    return routine.nextDueAt;
  return nextOccurrence(time, timezone, now);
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
    name: input.name ?? routine.name,
    overlap: input.overlap ?? routine.overlap,
  });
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
  const nextDueAt = nextOccurrence(routine.time, routine.timezone, new Date(dueAt));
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

export async function dispatchOccurrence(
  ctx: CommandContext,
  routineId: string,
  dueAt: string,
  options: { manual?: boolean } = {},
) {
  const { routine, record, agent } = await loadRoutine(ctx, routineId);
  const due = new Date(dueAt);
  if (!Number.isFinite(due.getTime()) || due.toISOString() !== dueAt) throw new Error("Use an exact UTC occurrence.");
  const id = await occurrenceId(routine, dueAt);
  const existing = await loadOccurrence(ctx, id);
  if (existing) return executeOccurrence(ctx, id);
  const { status, reason } = occurrenceDisposition(routine, agent.enabled, due, options.manual);
  const occurrence: Occurrence = {
    id,
    routineId,
    dueAt,
    revision: routine.revision,
    status,
    ...(reason ? { reason } : {}),
  };
  const changes = {
    ...(status === "ready" ? { activeOccurrenceId: id, active: true } : {}),
    ...(status === "coalesced" ? { pendingOccurrenceId: id } : {}),
    ...(!options.manual ? { nextDueAt: nextOccurrence(routine.time, routine.timezone, new Date()) } : {}),
  };
  try {
    await saveRecords(ctx.storage, [
      {
        recordId: record.recordId,
        expectedRevision: record.revision,
        set: Object.fromEntries(Object.entries(changes).map(([key, value]) => [`/${key}`, value])),
      },
      {
        recordId: ctx.storage.records.id(occurrenceKey(id)),
        replace: occurrence,
        ...(record.asset ? { asset: record.asset } : {}),
      },
    ]);
  } catch (error) {
    if (!(error instanceof StaleRevision)) throw error;
    if (!(await loadOccurrence(ctx, id))) throw error;
  }
  return executeOccurrence(ctx, id);
}

async function settleOccurrence(ctx: CommandContext, saved: NonNullable<Awaited<ReturnType<typeof loadOccurrence>>>) {
  if (!saved.occurrence.runId) throw new Error("The submitted occurrence has no request receipt.");
  const run = await refreshRun(ctx, saved.occurrence.runId);
  if (!isTerminalRequest(run)) return;
  const success = run.requestStatus === "completed" && run.exitCause === "completed";
  const current = await loadRoutine(ctx, saved.occurrence.routineId);
  const edits: StorageGroup["edits"] = [];
  if (success && saved.occurrence.checkpointCandidate !== undefined)
    edits.push({
      recordId: current.record.recordId,
      expectedRevision: current.record.revision,
      set: { "/successfulCheckpoint": saved.occurrence.checkpointCandidate },
    });
  let status: Occurrence["status"] = "failed";
  if (success) status = "completed";
  else if (run.requestStatus === "cancelled") status = "cancelled";
  await updateOccurrence(ctx, saved, { status, reason: run.exitCause ?? "unknown_terminal" }, edits);
}

export async function reconcileRoutine(ctx: CommandContext, id: string) {
  let current = await loadRoutine(ctx, id);
  if (!current.routine.activeOccurrenceId) return current.routine;
  let saved = await loadOccurrence(ctx, current.routine.activeOccurrenceId);
  if (!saved) throw new Error("The active occurrence is unavailable.");
  if (saved.occurrence.status === "checking" || saved.occurrence.status === "ready") {
    await executeOccurrence(ctx, saved.occurrence.id);
    saved = (await loadOccurrence(ctx, saved.occurrence.id))!;
  }
  if (saved.occurrence.status === "submitted") {
    await settleOccurrence(ctx, saved);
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
  return updated;
}
