import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { loadAgent } from "./profiles";
import { recallAgent, recallSchema } from "./recall";
import { isTerminalRequest } from "./run-expiry";
import { refreshRun } from "./runs";

const runId = params.text({ required: true, label: "Run" });
const agentId = params.text({ required: true, label: "Supervisor" });
const page = { limit: params.number({ label: "Page size" }), cursor: params.text({ label: "Page cursor" }) };
const runsRefresh = defineCommand({
  id: "runs.refresh",
  title: l10n("agents.runsRefresh", "Refresh exact request"),
  cli: true,
  params: { runId },
  run: (ctx, input) => refreshRun(ctx, input.runId),
});
export const runsStop = defineCommand({
  id: "runs.stop",
  title: l10n("agents.runsStop", "Stop Supervisor run"),
  cli: true,
  params: { runId },
  async run(ctx, input) {
    const run = await refreshRun(ctx, input.runId);
    if (!run.sessionId || !run.requestId)
      throw new Error("Recover the exact request with runs refresh before stopping.");
    if (isTerminalRequest(run)) return run;
    if (run.triggerKind === "scheduled") {
      throw new Error("Open the wake's session to stop the active request.");
    }
    if (run.threadId && run.requestStatus === "queued") {
      const { agent } = await loadAgent(ctx.storage, run.agentId);
      const prior = run.previousRunId ? await refreshRun(ctx, run.previousRunId) : null;
      const session = await ctx.sessions.get(run.sessionId);
      if (agent.activeRunId !== run.id || (prior && !isTerminalRequest(prior)) || session?.status !== "queued") {
        throw new Error("Cannot stop this queued reply separately from other work in the session.");
      }
    }
    await ctx.sessions.stop(run.sessionId);
    return refreshRun(ctx, input.runId);
  },
});
const recall = defineCommand({
  id: "recall",
  title: l10n("agents.recall", "Find prior sessions"),
  cli: true,
  params: {
    agentId,
    ...page,
    query: params.text({ label: "Search text" }),
    createdFrom: params.text({ label: "Messages from (ISO date)" }),
    createdTo: params.text({ label: "Messages through (ISO date)" }),
    outcome: params.select({
      options: [
        { value: "completed", label: "Completed" },
        { value: "failed", label: "Failed" },
        { value: "cancelled", label: "Stopped" },
      ],
    }),
    maxBytes: params.number({ label: "Maximum excerpt bytes" }),
  },
  run: (ctx, input) => recallAgent(ctx, recallSchema.parse(input)),
});

export const historyCommands = [runsRefresh, runsStop, recall];
