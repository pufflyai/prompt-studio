import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { recallAgent, recallSchema } from "./recall";
import { isTerminalRequest } from "./run-expiry";
import { isMatchingRunReceipt } from "./run-schema";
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
      const receipt = run.admissionKey ? await ctx.sessions.submissions.get({ key: run.admissionKey }) : null;
      if (!isMatchingRunReceipt(run, receipt))
        throw new Error("Confirm the exact wake request before stopping its session.");
      if (receipt.status === "completed" || receipt.status === "failed" || receipt.status === "cancelled") {
        return refreshRun(ctx, input.runId);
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
