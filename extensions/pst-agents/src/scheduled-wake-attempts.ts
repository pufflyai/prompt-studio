import type { CommandContext } from "@pstdio/sdk/extensions";
import { changed } from "./events";
import type { AgentBusy } from "./runs";
import {
  cancelWakeJob,
  readScheduledWake,
  readWakeOwner,
  rememberWakeAttempt,
  reserveWakeAttempt,
  type ScheduledWake,
  wakeAutomationInput,
} from "./scheduled-wake-store";

export async function enqueueWake(
  ctx: CommandContext,
  wakeId: string,
  at: string,
  attempt: number,
  notBefore?: string,
) {
  const reserved = await reserveWakeAttempt(ctx.storage, wakeId, attempt, notBefore);
  const knownJob = reserved.job?.attempt === attempt ? reserved.job : undefined;
  const existing = knownJob && (await ctx.automation.get(knownJob.id));
  if (knownJob && !existing) throw new Error("The host no longer has this attempt. Use wakes retry to try again.");
  // Reusing the enqueue key lets the host re-arm an existing queued job after a failed claim.
  const job =
    existing && existing.status !== "queued"
      ? existing
      : await ctx.automation.enqueue(wakeAutomationInput(wakeId, reserved.notBefore ?? at, attempt));
  if (job.id !== knownJob?.id) await rememberWakeAttempt(ctx.storage, wakeId, job.id, attempt);
  const { wake } = await readScheduledWake(ctx.storage, wakeId);
  if (!wake || wake.cancelled || (await readWakeOwner(ctx.storage, wake)).deleted) {
    await cancelWakeJob(ctx, job.id);
    throw new Error("This wake was cancelled before scheduling finished.");
  }
  if (job.id !== knownJob?.id) await changed(ctx, wake.agentId).catch(() => undefined);
  return { ...job, wakeId };
}

// A wake that comes due while Supervisor answers someone else waits for it,
// up to about two hours, instead of being dropped.
const busyRetryMs = 5 * 60_000;
const maxBusyAttempts = 24;

// The host can accept an attempt and lose its response before the job ID is saved.
// Recover that attempt by its saved key and start time so it can schedule the next one.
async function invokingAttempt(ctx: CommandContext, wake: ScheduledWake, jobId: string | undefined) {
  if (wake.job && wake.job.id === jobId) return wake.job.attempt;
  const reservation = wake.reservation;
  if (!reservation || reservation.attempt === wake.job?.attempt) return;
  const input = wakeAutomationInput(wake.id, reservation.notBefore ?? wake.at, reservation.attempt);
  const job = await ctx.automation.enqueue(input);
  await rememberWakeAttempt(ctx.storage, wake.id, job.id, reservation.attempt);
  return job.id === jobId ? reservation.attempt : undefined;
}

export async function deferBusyWake(
  ctx: CommandContext,
  wake: ScheduledWake,
  jobId: string | undefined,
  busy: AgentBusy,
) {
  const current = await invokingAttempt(ctx, wake, jobId);
  if (current === undefined) {
    // A repeated older job reports the retry that is already waiting.
    const latest = (await readScheduledWake(ctx.storage, wake.id)).wake?.job;
    const pending = latest && (await ctx.automation.get(latest.id));
    if (!latest || pending?.status !== "queued") throw busy;
    return { wakeId: wake.id, status: "deferred" as const, attempt: latest.attempt, jobId: pending.id };
  }
  if (current >= maxBusyAttempts) throw busy;
  const attempt = current + 1;
  const job = await enqueueWake(ctx, wake.id, wake.at, attempt, new Date(Date.now() + busyRetryMs).toISOString());
  return { wakeId: wake.id, status: "deferred" as const, attempt, jobId: job.id };
}
