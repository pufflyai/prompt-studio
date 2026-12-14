import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { wakePrompt } from "./commands";
import { loadAgent, profileGeneration, projectAgents, requireDevice, requireLocalProject } from "./profiles";
import { wakeSchema } from "./run-schema";
import { retrySavedRun, scheduledWakeRunId, wakeAgent, wakeRunId } from "./runs";
import { runKey, saveRecords } from "./storage";

const scheduledWake = wakeSchema.pick({ agentId: true, key: true, prompt: true }).extend({
  at: z.iso.datetime({ offset: true }),
});
const dispatchInput = scheduledWake.extend({ profileGeneration: z.string().min(1) });
// The host keeps terminal job keys for 30 days. Older requests can no longer be replayed safely.
const wakeRecoveryWindowMs = 30 * 24 * 60 * 60 * 1000;
const dispatchId = "wakes.dispatch";
const dispatchCommandId = `pstdio.agents.command.${dispatchId}`;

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
    const run = await wakeAgent(
      ctx,
      { agentId, key, prompt },
      { kind: "scheduled", profileGeneration, jobId: subject.runId },
    );
    // The host may have accepted the task before its submission response was lost.
    const receipt = run.status === "uncertain" ? await retrySavedRun(ctx, run.id, "scheduled") : run;
    if (receipt.status !== "submitted" || !receipt.requestId) {
      throw new Error(receipt.reason ?? `Supervisor has no confirmed request for run ${receipt.id}.`);
    }
    return receipt;
  },
});

export const scheduleWake = defineCommand({
  id: "wakes.schedule",
  title: l10n("wakes.schedule", "Schedule a one-time Supervisor wake"),
  cli: true,
  params: { ...settings, agentId: params.text({ label: l10n("agents.agent", "Supervisor") }) },
  async run(ctx, input) {
    await requireLocalProject(ctx);
    let agentId = input.agentId;
    if (!agentId) {
      const agents = await projectAgents(ctx.storage);
      if (agents.length !== 1) throw new Error("Provide --agent-id to choose the Supervisor for this wake.");
      agentId = agents[0]!.id;
    }
    const wake = scheduledWake.parse({ ...input, agentId });
    const when = new Date(wake.at);
    if (when.getTime() <= Date.now() - wakeRecoveryWindowMs)
      throw new Error("This wake time is outside the recovery window.");
    const { agent } = await loadAgent(ctx.storage, wake.agentId);
    await requireDevice(ctx, agent);
    const at = when.toISOString();
    return ctx.automation.enqueue({
      command: dispatchScheduledWake.ref,
      input: { params: { ...wake, at, profileGeneration: profileGeneration(agent) } },
      key: await wakeRunId(wake.agentId, wake.key),
      notBefore: at,
    });
  },
});

const listScheduledWakes = defineCommand({
  id: "wakes.list",
  title: l10n("wakes.list", "List recent scheduled Supervisor wakes"),
  cli: true,
  async run(ctx) {
    await requireLocalProject(ctx);
    return ctx.automation.list({ commandId: dispatchCommandId, order: "newest", limit: 25 });
  },
});

export const cancelScheduledWake = defineCommand({
  id: "wakes.cancel",
  title: l10n("wakes.cancel", "Cancel a scheduled Supervisor wake"),
  cli: true,
  params: { runId: params.text({ required: true, label: l10n("agents.run", "Run") }) },
  async run(ctx, { runId }) {
    await requireLocalProject(ctx);
    const run = await ctx.automation.get(runId);
    if (run?.commandId !== dispatchCommandId) throw new Error("Scheduled wake not found.");
    if (run.status === "cancelled") return run;
    if (run.status !== "queued" && run.status !== "running") throw new Error("This wake has already finished.");
    const record = await ctx.storage.records.read(ctx.storage.records.id(runKey(await scheduledWakeRunId(runId))));
    if (record.exists && !record.deleted) throw new Error("This wake has already started. Open Supervisor Activity.");
    // The wake competes for this same record before it can reserve a Supervisor task.
    if (!record.deleted) {
      await saveRecords(ctx.storage, [{ recordId: record.recordId, expectedRevision: record.revision, deleted: true }]);
    }
    return ctx.automation.cancel(runId);
  },
});

export const scheduledWakeCommands = [dispatchScheduledWake, scheduleWake, listScheduledWakes, cancelScheduledWake];
