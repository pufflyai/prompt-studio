import { type CommandContext, defineCommand, params, type StoragePredicate } from "@pstdio/sdk/extensions";
import { activityAttach, activityCancel, activityImage, upcomingActions } from "./activity-actions";
import { activityAnswers, activityIds } from "./activity-answers";
import { readActivityAnswers, readActivityTurn, readSessions, readTurnReceipt, taskText } from "./activity-details";
import { readPosts } from "./activity-post";
import { activityResources } from "./activity-resources";
import { activityMessage, activitySessions } from "./activity-sessions";
import { readSessionActions } from "./activity-tickets";
import { ensureSupervisor } from "./agent-directory";
import { showAgentState } from "./agent-state";
import { identityUpdate, memoryApply, ownedAgent, wake, wakePrompt } from "./commands";
import { deleteRoutine } from "./delete-routine";
import { openConfiguration, openSettings, runPage } from "./editors";
import { changed } from "./events";
import { runIndex } from "./indexes";
import { readMemory } from "./memory";
import { activitySessionTarget } from "./navigation";
import { readIdentity, supervisorName } from "./profiles";
import { configure, create, pause, run as runRoutine, show } from "./routine-commands";
import { routineIndex } from "./routine-indexes";
import { loadStoredRoutine, readRoutinePrompt } from "./routine-store";
import { type AgentRun, taskFiles } from "./run-schema";
import { submitInOrder } from "./run-thread";
import { getRunSession } from "./run-workspace";
import { loadRun, refreshRun, runKind, wakeAgent } from "./runs";
import { cancelScheduledWake } from "./scheduled-wakes";
import { stateSetEnabled } from "./state-commands";

const agentId = params.text({ required: true, label: "Supervisor" });
const cursor = params.text({ label: "Page cursor" });
export const activitySubmit = defineCommand({
  id: "ui.activity.submit",
  title: wake.title,
  params: {
    agentId,
    prompt: wakePrompt,
    key: params.text({ required: true }),
    threadId: params.text(),
    attachments: params.json(),
  },
  async run(ctx, input) {
    const result = await submitInOrder(ctx, input.threadId, async () => {
      await ownedAgent(ctx, input.agentId);
      return wakeAgent(ctx, { ...input, attachments: taskFiles.optional().parse(input.attachments) });
    });
    await changed(ctx, input.agentId).catch(() => undefined);
    return result;
  },
});

async function threadStart(ctx: CommandContext, run: AgentRun, thread?: AgentRun) {
  if (!run.threadId) return run.createdAt;
  const root = thread ?? (await loadRun(ctx.storage, run.threadId))?.run;
  return (root ?? run).createdAt;
}

export const activityList = defineCommand({
  id: "ui.activity.list",
  title: "Read Supervisor activity",
  params: { agentId, cursor, threadId: params.text(), deferAnswers: params.boolean(), ids: params.json() },
  async run(ctx, input) {
    const agent = await ownedAgent(ctx, input.agentId);
    const state = await showAgentState(ctx, agent.id);
    const thread = input.threadId ? (await loadRun(ctx.storage, input.threadId))?.run : undefined;
    if (
      input.threadId &&
      (!thread || thread.agentId !== agent.id || thread.projectId !== ctx.projectId || thread.threadId)
    ) {
      throw new Error("This conversation is unavailable. Return to Activity.");
    }
    const threadReceipt =
      thread && !thread.sessionId && thread.admissionKey
        ? await ctx.sessions.submissions.get({ key: thread.admissionKey })
        : null;
    const threadSessionId = thread?.sessionId ?? threadReceipt?.sessionId;
    if (thread && !threadSessionId) throw new Error("This conversation is unavailable. Return to Activity.");
    const matchAgent = { field: "agentId", op: "eq" as const, value: agent.id };
    const all: StoragePredicate[] = [matchAgent];
    if (thread && threadSessionId)
      all.push({
        any: [
          { field: "id", op: "eq", value: thread.id },
          { field: "sessionId", op: "eq", value: threadSessionId },
          { field: "threadId", op: "eq", value: thread.id },
        ],
      });
    if (input.ids)
      all.push({ any: activityIds.parse(input.ids).map((value) => ({ field: "id", op: "eq" as const, value })) });
    const page = await ctx.storage.records.query({
      index: runIndex.name,
      fields: ["id"],
      limit: 12,
      ...(input.cursor ? { cursor: input.cursor } : {}),
      where: { all },
    });
    const readSession = readSessions(ctx);
    const readAnswer = readActivityAnswers(ctx);

    const upcoming =
      state.enabled && !input.cursor && !input.ids && !input.threadId
        ? upcomingActions(ctx, agent)
        : Promise.resolve([]);
    const items = await Promise.all(
      page.records.map(async ({ fields }) => {
        const saved = await loadRun(ctx.storage, String(fields.id));
        if (!saved || saved.run.agentId !== agent.id) throw new Error("This Activity item is unavailable.");
        const run = saved.run;
        const { receipt, status, sessionId, session, needsResolution } = await readActivityTurn(ctx, run, readSession);
        // Reviews from the removed memory proposals feature stay hidden.
        const isLearning = run.triggerKind === "learning";

        const isAutomated = automated(run);
        const task = isAutomated ? "" : await taskText(ctx, saved, Boolean(session));
        const answer = sessionId && !isLearning ? await readAnswer(receipt, run, session, input.deferAnswers) : null;

        return {
          id: run.id,
          threadId: run.threadId ?? run.id,
          threadCreatedAt: await threadStart(ctx, run, thread),
          createdAt: run.createdAt,
          actor: { name: isAutomated ? agent.name : "You" },
          markdown: task,
          attachments: run.attachments,
          status,
          posts: await readPosts(ctx, agent.id, sessionId, receipt?.requestId ?? run.requestId),
          opening: run.opening ?? (await readAnswer.readOpening(receipt, session, answer)),
          answer: answer ?? null,
          answerPending: answer === undefined,
          sessionId,
          workspaceId: run.workspaceId,
          actions: [] as Awaited<ReturnType<typeof readSessionActions>>,
          canReply: Boolean(
            state.enabled &&
              session &&
              !session.archived &&
              run.status !== "abandoned" &&
              run.deviceId === agent.deviceId,
          ),
          startsSession: Boolean(session && !run.threadId),
          isLearning,
          isAutomated,
          isScheduled: run.triggerKind === "scheduled",
          canOpen: Boolean(session) || needsResolution,
          needsResolution,
        };
      }),
    );
    // Carry each session's events once per page, independent of submission receipts.
    const seen = new Set<string>();
    await Promise.all(
      items.map(async (item) => {
        if (!item.sessionId || item.isLearning || seen.has(item.sessionId)) return;
        seen.add(item.sessionId);
        item.actions = await readSessionActions(ctx, item.sessionId);
      }),
    );
    return {
      agent: { id: agent.id, name: agent.name === supervisorName ? "Supervisor" : agent.name, enabled: state.enabled },
      stateRevision: state.revision,
      items,
      upcoming: await upcoming,
      threadId: input.threadId,
      nextCursor: page.cursor,
    };
  },
});

export const settingsRead = defineCommand({
  id: "ui.settings.read",
  title: "Read Supervisor settings",
  params: { agentId },
  async run(ctx, input) {
    const agent = await ownedAgent(ctx, input.agentId);
    const [identity, memory] = await Promise.all([
      readIdentity(ctx.storage, agent.id, agent.identityRevision),
      readMemory(ctx.storage, agent.id, agent.memoryRevision),
    ]);
    return {
      agent: {
        id: agent.id,
        name: "Supervisor",
        enabled: agent.enabled,
        harness: agent.harness,
      },
      identity,
      memory,
    };
  },
});

export const routinesList = defineCommand({
  id: "ui.routines.list",
  title: "Read routine prompts",
  params: { agentId, cursor },
  async run(ctx, input) {
    const agent = await ownedAgent(ctx, input.agentId);
    const page = await ctx.storage.records.query({
      index: routineIndex.name,
      fields: ["id"],
      limit: 20,
      ...(input.cursor ? { cursor: input.cursor } : {}),
      where: { field: "agentId", op: "eq", value: agent.id },
    });
    const canDelete = (await ctx.account.projectSyncStatus().catch(() => undefined))?.state === "local";
    const items = await Promise.all(
      page.records.map(async ({ fields, recordId }) => {
        const current = await ctx.storage.records.read(recordId);
        if (current.deleted) return null;
        const { record, routine } = await loadStoredRoutine(ctx, String(fields.id), current);
        if (routine.agentId !== agent.id) throw new Error("This routine is unavailable.");
        const prompt = routine.deleting ? "" : await readRoutinePrompt(ctx.storage, record.asset);
        return {
          id: routine.id,
          name: routine.name,
          deleting: routine.deleting,
          canDelete,
          cadence: routine.cadence,
          time: routine.time,
          timezone: routine.timezone,
          enabled: routine.enabled,
          // The worker still owns a completed request until it settles delivery.
          active: Boolean(routine.activeOccurrenceId),
          revision: routine.revision,
          promptPreview: prompt.slice(0, 200),
        };
      }),
    );
    return { items: items.filter((item) => item !== null), nextCursor: page.cursor };
  },
});

async function refreshActivityRun(ctx: CommandContext, run: AgentRun) {
  const isScheduled = run.triggerKind === "scheduled";
  if (isScheduled && run.status === "abandoned") {
    const { receipt } = await readTurnReceipt(ctx, run);
    return { run: receipt ? { ...run, sessionId: receipt.sessionId } : run };
  }
  if (!run.admissionKey || (isScheduled && run.status === "refused")) return { run };
  try {
    return { run: await refreshRun(ctx, run.id) };
  } catch (error) {
    if (!isScheduled || (run.status !== "uncertain" && !run.sessionId)) throw error;
    return { run, receiptUnavailable: true };
  }
}

export const activityOpen = defineCommand({
  id: "ui.activity.open",
  title: "Open Activity item",
  params: { agentId, itemId: params.text({ required: true, label: "Activity item" }) },
  async run(ctx, input) {
    const agent = await ownedAgent(ctx, input.agentId);
    const saved = await loadRun(ctx.storage, input.itemId);
    if (!saved || saved.run.agentId !== agent.id) throw new Error("This Activity item is unavailable.");
    const isScheduled = saved.run.triggerKind === "scheduled";
    const { run, receiptUnavailable } = await refreshActivityRun(ctx, saved.run);
    if (run.sessionId) return ctx.navigation.open(activitySessionTarget(ctx, await getRunSession(ctx, run)));
    if (run.admissionKey && !isScheduled) {
      if (run.status === "refused")
        throw new Error(run.reason ?? "The task was refused. Repair the reported problem, then send it again.");
      if (run.triggerKind !== "manual") throw new Error("Acceptance for this scheduled task is still unconfirmed.");
    }
    if (run.status === "uncertain" || run.status === "refused")
      ctx.navigation.open({
        kind: "dialog",
        page: runPage.ref,
        resource: {
          id: run.id,
          type: runKind,
          projectId: ctx.projectId,
          extensionId: ctx.extensionId,
          ...(receiptUnavailable ? { metadata: { receiptUnavailable: true } } : {}),
        },
      });
  },
});

export const uiCommands = [
  ensureSupervisor,
  activityAttach,
  activityImage,
  activityCancel,
  activitySubmit,
  activityList,
  activityAnswers,
  activityMessage,
  activitySessions,
  activityResources,
  settingsRead,
  routinesList,
  activityOpen,
];
export const uiCommandMap = {
  "wakes.cancel": cancelScheduledWake,
  "ui.activity.ensure": ensureSupervisor,
  "ui.activity.attach": activityAttach,
  "ui.activity.image": activityImage,
  "ui.activity.cancel": activityCancel,
  "ui.activity.submit": activitySubmit,
  "ui.activity.list": activityList,
  "ui.activity.answers": activityAnswers,
  "ui.activity.message": activityMessage,
  "ui.activity.sessions": activitySessions,
  "ui.activity.resources": activityResources,
  "ui.settings.read": settingsRead,
  "ui.routines.list": routinesList,
  "ui.activity.open": activityOpen,
  "state.set-enabled": stateSetEnabled,
  "identity.update": identityUpdate,
  "memory.apply": memoryApply,
  "routines.create": create,
  "routines.configure": configure,
  "routines.show": show,
  "routines.pause": pause,
  "routines.delete": deleteRoutine,
  "routines.run": runRoutine,
  "open-settings": openSettings,
  "open-configuration": openConfiguration,
};

function automated(run: AgentRun) {
  return run.triggerKind === "routine" || run.triggerKind === "scheduled";
}
