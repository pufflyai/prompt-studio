import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { wakePrompt } from "./commands";
import { scheduledWakeIndex } from "./indexes";
import { loadAgent, profileGeneration, projectAgents, requireDevice, requireLocalProject } from "./profiles";
import { wakeSchema } from "./run-schema";
import { hash, retrySavedRun, scheduledWakeRunId, wakeAgent } from "./runs";
import {
  readScheduledWake,
  rememberWakeAttempt,
  requireMatchingWake,
  reserveWakeAttempt,
  saveScheduledWake,
} from "./scheduled-wake-store";
import { runKey, saveRecords } from "./storage";

const scheduledWake = wakeSchema.pick({ agentId: true, key: true, prompt: true }).extend({
  at: z.iso.datetime({ offset: true }),
});
const dispatchInput = scheduledWake.extend({ profileGeneration: z.string().min(1) });
const dispatchId = "wakes.dispatch";
const dispatchCommandId = `pstdio.agents.command.${dispatchId}`;
// The public host contract keeps completed automation jobs and their keys for 30 days.
const jobRetentionMs = 30 * 24 * 60 * 60 * 1000;
const automationInputBytes = 64 * 1024;

const settings = {
  agentId: params.text({ required: true, label: l10n("agents.agent", "Supervisor") }),
  at: params.text({ required: true, label: l10n("wakes.at", "Wake time (ISO timestamp with time zone)") }),
  key: params.text({ required: true, label: l10n("agents.wakeKey", "Request key") }),
  prompt: wakePrompt,
};

export const dispatchScheduledWake = defineCommand({
  id: dispatchId,
  title: l10n("wakes.dispatch", "Start scheduled Supervisor wake"),
  automation: true,
  params: {
    ...settings,
    profileGeneration: params.text({ required: true }),
  },
  async run(ctx, input) {
    const { agentId, at, key, prompt, profileGeneration } = dispatchInput.parse(input);
    if (Date.parse(at) > Date.now()) throw new Error("This Supervisor wake is not due yet.");
    const subject = ctx.invocation.authority?.subject;
    if (subject?.kind !== "automation" || subject.commandRef !== dispatchCommandId) {
      throw new Error("Use wakes schedule to schedule a Supervisor wake.");
    }
    const id = await scheduledWakeRunId(agentId, key);
    const { wake } = await readScheduledWake(ctx.storage, id);
    requireMatchingWake(wake, { at, promptHash: await hash(prompt), profileGeneration });
    const run = await wakeAgent(ctx, { agentId, key, prompt }, { kind: "scheduled", profileGeneration });
    // The host may have accepted the task before its submission response was lost.
    const receipt = run.status === "uncertain" ? await retrySavedRun(ctx, run.id, "scheduled") : run;
    if (receipt.status !== "submitted" || !receipt.requestId) {
      throw new Error(receipt.reason ?? `Supervisor has no confirmed request for run ${receipt.id}.`);
    }
    return receipt;
  },
});

function wakeJob(wake: z.infer<typeof dispatchInput>, id: string, attempt: number) {
  const request = { commandId: dispatchCommandId, input: { params: wake }, notBefore: wake.at };
  if (new TextEncoder().encode(JSON.stringify(request)).byteLength > automationInputBytes) {
    throw new Error("Shorten the wake prompt so the complete scheduled request fits within 64 KiB.");
  }
  return {
    command: dispatchScheduledWake.ref,
    input: request.input,
    notBefore: request.notBefore,
    key: `${id}:${attempt}`,
  };
}

export const scheduleWake = defineCommand({
  id: "wakes.schedule",
  title: l10n("wakes.schedule", "Schedule a one-time Supervisor wake"),
  cli: true,
  params: {
    ...settings,
    agentId: params.text({ label: l10n("agents.agent", "Supervisor") }),
    attempt: params.number({ label: l10n("wakes.attempt", "Attempt number") }),
  },
  async run(ctx, { attempt, ...input }) {
    await requireLocalProject(ctx);
    const attemptNumber = z.int().positive().default(1).parse(attempt);
    let agentId = input.agentId;
    if (!agentId) {
      const agents = await projectAgents(ctx.storage);
      if (agents.length !== 1) throw new Error("Provide --agent-id to choose the Supervisor for this wake.");
      agentId = agents[0]!.id;
    }
    const wake = scheduledWake.parse({ ...input, agentId });
    const { agent, record: owner } = await loadAgent(ctx.storage, wake.agentId);
    await requireDevice(ctx, agent);
    const generation = profileGeneration(agent);
    const wakeId = await scheduledWakeRunId(agent.id, wake.key);
    const record = await ctx.storage.records.read(ctx.storage.records.id(runKey(wakeId)));
    if (record.deleted) throw new Error("This wake was cancelled. Use a new key to schedule a different wake.");
    const at = new Date(wake.at).toISOString();
    const request = wakeJob({ ...wake, at, profileGeneration: generation }, wakeId, attemptNumber);
    await saveScheduledWake(
      ctx.storage,
      {
        id: wakeId,
        agentId,
        profileGeneration: generation,
        at,
        key: wake.key,
        promptHash: await hash(wake.prompt),
        createdAt: new Date().toISOString(),
      },
      owner.recordId,
    );
    const reserved = await reserveWakeAttempt(ctx.storage, wakeId, attemptNumber);
    if (reserved.id) {
      const job = await ctx.automation.get(reserved.id);
      if (job) return { ...job, wakeId };
    }
    if (reserved.id || Date.now() - Date.parse(reserved.reservedAt) >= jobRetentionMs) {
      throw new Error("This attempt is out of the host's recovery window. Use the next attempt number to retry.");
    }
    const job = await ctx.automation.enqueue(request);
    await rememberWakeAttempt(ctx.storage, wakeId, job.id, attemptNumber);
    return { ...job, wakeId };
  },
});

export const listScheduledWakes = defineCommand({
  id: "wakes.list",
  title: l10n("wakes.list", "List recent scheduled Supervisor wakes"),
  cli: true,
  params: { cursor: params.text({ label: l10n("agents.cursor", "Page cursor") }) },
  async run(ctx, { cursor }) {
    await requireLocalProject(ctx);
    const page = await ctx.storage.records.query({
      index: scheduledWakeIndex.name,
      fields: ["id"],
      limit: 25,
      cursor,
    });
    const rows = await Promise.all(
      page.records.map(async ({ fields }) => {
        const wakeId = String(fields.id);
        const { wake } = await readScheduledWake(ctx.storage, wakeId);
        if (!wake) return [];
        const record = await ctx.storage.records.read(ctx.storage.records.id(runKey(wakeId)));
        const job = wake.job?.id ? await ctx.automation.get(wake.job.id) : undefined;
        return [
          {
            wakeId,
            agentId: wake.agentId,
            key: wake.key,
            at: wake.at,
            attempt: wake.job?.attempt,
            status: record.deleted ? "cancelled" : (job?.status ?? "unconfirmed"),
            error: record.deleted ? null : job?.error,
          },
        ];
      }),
    );
    return { items: rows.flat(), nextCursor: page.cursor };
  },
});

export const cancelScheduledWake = defineCommand({
  id: "wakes.cancel",
  title: l10n("wakes.cancel", "Cancel a scheduled Supervisor wake"),
  cli: true,
  params: { wakeId: params.text({ required: true, label: l10n("wakes.id", "Scheduled wake ID") }) },
  async run(ctx, input) {
    await requireLocalProject(ctx);
    const wakeId = z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .parse(input.wakeId);
    const { wake } = await readScheduledWake(ctx.storage, wakeId);
    if (!wake) throw new Error("Scheduled wake not found.");
    const record = await ctx.storage.records.read(ctx.storage.records.id(runKey(wakeId)));
    if (record.exists && !record.deleted) throw new Error("This wake has already started. Open Supervisor Activity.");
    // The wake competes for this same record before it can reserve a Supervisor task.
    if (!record.deleted) {
      await saveRecords(ctx.storage, [{ recordId: record.recordId, expectedRevision: record.revision, deleted: true }]);
    }
    if (wake.job?.id && (await ctx.automation.get(wake.job.id))) await ctx.automation.cancel(wake.job.id);
    return { wakeId, status: "cancelled" as const };
  },
});

export const scheduledWakeCommands = [dispatchScheduledWake, scheduleWake, listScheduledWakes, cancelScheduledWake];
