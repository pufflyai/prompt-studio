import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { ownedAgent } from "./commands";
import { agentKind } from "./profiles";
import { refreshRun } from "./runs";
import { limitPage } from "./storage";

const runId = params.text({ required: true, label: "Run" });
const agentId = params.text({ required: true, label: "Agent" });
const page = { limit: params.number({ label: "Page size" }), cursor: params.text({ label: "Page cursor" }) };
const runsRefresh = defineCommand({
  id: "runs.refresh",
  title: l10n("agents.runsRefresh", "Refresh exact request"),
  cli: true,
  params: { runId },
  run: (ctx, input) => refreshRun(ctx, input.runId),
});
const runsStop = defineCommand({
  id: "runs.stop",
  title: l10n("agents.runsStop", "Stop agent run"),
  cli: true,
  params: { runId },
  async run(ctx, input) {
    const run = await refreshRun(ctx, input.runId);
    if (!run.sessionId || !run.requestId)
      throw new Error("Recover the exact request with runs refresh before stopping.");
    if (!["completed", "failed", "cancelled"].includes(run.requestStatus ?? "")) await ctx.sessions.stop(run.sessionId);
    return refreshRun(ctx, input.runId);
  },
});
const recall = defineCommand({
  id: "recall",
  title: l10n("agents.recall", "Find prior sessions"),
  cli: true,
  params: { agentId, ...page, query: params.text({ label: "Search text" }) },
  async run(ctx, input) {
    const agent = await ownedAgent(ctx, input.agentId);
    if (input.query) return { available: false, code: "bounded_history_unavailable", items: [], nextCursor: null };
    const { items, nextCursor } = await ctx.sessions.query({
      anchor: { type: agentKind, id: agent.id, extensionId: ctx.extensionId, projectId: ctx.projectId },
      limit: limitPage(input.limit),
      cursor: input.cursor,
      includeArchived: true,
    });
    return { available: true, capability: "session-metadata", items, nextCursor };
  },
});

export const historyCommands = [runsRefresh, runsStop, recall];
