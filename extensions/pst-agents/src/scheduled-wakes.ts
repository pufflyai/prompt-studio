import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { requireEnabledAgent } from "./agent-state";
import { wakePrompt } from "./commands";
import { projectSupervisor, requireLocalProject } from "./profiles";
import { wakeSchema } from "./run-schema";
import { retrySavedRun, wakeAgent, wakeRunId } from "./runs";

const scheduledWake = wakeSchema.pick({ agentId: true, key: true, prompt: true }).extend({
  at: z.iso.datetime({ offset: true }),
});
const settings = {
  agentId: params.text({ required: true, label: l10n("agents.agent", "Supervisor") }),
  at: params.text({ required: true, label: l10n("wakes.at", "Wake time (ISO timestamp with time zone)") }),
  key: params.text({ required: true, label: l10n("agents.wakeKey", "Request key") }),
  prompt: wakePrompt,
};

export const dispatchScheduledWake = defineCommand({
  id: "wakes.dispatch",
  title: l10n("wakes.dispatch", "Start scheduled Supervisor wake"),
  automation: true,
  params: settings,
  async run(ctx, input) {
    const { agentId, at, key, prompt } = scheduledWake.parse(input);
    if (Date.parse(at) > Date.now()) throw new Error("This Supervisor wake is not due yet.");
    const run = await wakeAgent(ctx, { agentId, key: `scheduled:${await wakeRunId(agentId, key)}`, prompt });
    // The host may have accepted the task before its submission response was lost.
    const receipt = run.status === "uncertain" ? await retrySavedRun(ctx, run.id, "manual") : run;
    if (receipt.status !== "submitted" || !receipt.requestId) {
      throw new Error(receipt.reason ?? `Supervisor has no confirmed request for run ${receipt.id}.`);
    }
    return receipt;
  },
});

const dispatchCommandId = `pstdio.agents.command.${dispatchScheduledWake.ref.id}`;

export const scheduleWake = defineCommand({
  id: "wakes.schedule",
  title: l10n("wakes.schedule", "Schedule a one-time Supervisor wake"),
  cli: true,
  params: { ...settings, agentId: params.text({ label: l10n("agents.agent", "Supervisor") }) },
  async run(ctx, input) {
    await requireLocalProject(ctx);
    const agentId = input.agentId ?? (await projectSupervisor(ctx.storage))?.id;
    const wake = scheduledWake.parse({ ...input, agentId });
    await requireEnabledAgent(ctx, wake.agentId);
    const at = new Date(wake.at).toISOString();
    return ctx.automation.enqueue({
      command: dispatchScheduledWake.ref,
      input: { params: { ...wake, at } },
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
    return ctx.automation.list({ commandId: dispatchCommandId, limit: 25 });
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
    return ctx.automation.cancel(runId);
  },
});

export const scheduledWakeCommands = [dispatchScheduledWake, scheduleWake, listScheduledWakes, cancelScheduledWake];
