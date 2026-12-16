import { type CommandContext, defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { changed } from "./events";
import { loadAgent } from "./profiles";
import { recallAgent, recallSchema } from "./recall";
import { isTerminalRequest } from "./run-expiry";
import { type AgentRun, refreshRun } from "./runs";
import { requireSaved } from "./storage";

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
async function hasEarlierWork(ctx: CommandContext, run: AgentRun) {
  let id = run.previousRunId;
  while (id) {
    const prior = await refreshRun(ctx, id);
    if (!isTerminalRequest(prior)) return true;
    id = prior.previousRunId;
  }
  return false;
}

async function stopQueued(ctx: CommandContext, run: AgentRun, sessionId: string) {
  const { agent, record } = await loadAgent(ctx.storage, run.agentId);
  if (
    agent.activeRunId !== run.id ||
    (agent.queuedStopUntil ?? 0) > Date.now() ||
    (await hasEarlierWork(ctx, run)) ||
    (await ctx.sessions.get(sessionId))?.status !== "queued"
  ) {
    throw new Error("Cannot stop this queued request separately from other work in the session.");
  }
  // The host cancels the entire session. Fence reply publication on the same
  // profile revision, including other workers. Expire the claim after a crash.
  const until = Date.now() + 30_000;
  const setStop = (revision: string, value: number) =>
    ctx.storage.records.commitIfCurrent({
      operationId: crypto.randomUUID(),
      edits: [
        {
          recordId: record.recordId,
          expectedRevision: revision,
          set: { "/activeRunId": run.id, "/queuedStopUntil": value },
        },
      ],
    });
  requireSaved(await setStop(record.revision, until));
  try {
    await ctx.sessions.stop(sessionId);
  } finally {
    const current = await loadAgent(ctx.storage, run.agentId);
    if (current.agent.activeRunId === run.id && current.agent.queuedStopUntil === until)
      await setStop(current.record.revision, 0);
    await changed(ctx, run.agentId).catch(() => undefined);
  }
}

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
    if (run.requestStatus === "queued") await stopQueued(ctx, run, run.sessionId);
    else await ctx.sessions.stop(run.sessionId);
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
