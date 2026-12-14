import {
  defineCommand,
  type ExtensionContextBase,
  params,
  type SessionSubmissionReceipt,
} from "@pstdio/sdk/extensions";
import { activityAttach, activityCancel, activityImage, upcomingRoutines } from "./activity-actions";
import {
  activityExcerpt,
  readActivityAnswers,
  readSessionActions,
  readSessions,
  readTurnReceipt,
  taskText,
} from "./activity-details";
import { showAgentState } from "./agent-state";
import { listChannels } from "./channel-management";
import { identityUpdate, memoryApply, ownedAgent, wake, wakePrompt } from "./commands";
import { openConfiguration, openSettings, runPage } from "./editors";
import { changed } from "./events";
import { openExternalApproval } from "./external-approval-ui";
import { approveExternal } from "./external-targets";
import { runIndex } from "./indexes";
import {
  configureLearningCommand,
  learningApproveCommand,
  learningPolicyCommand,
  learningRejectCommand,
  learningShowCommand,
  reflectCommand,
} from "./learning-commands";
import { openPolicy } from "./learning-settings";
import { learningIndex, readPolicy } from "./learning-storage";
import { openLearning } from "./learning-views";
import { readMemory } from "./memory";
import { readIdentity, supervisorName } from "./profiles";
import { configure, create, pause, run as runRoutine, show } from "./routine-commands";
import { routineIndex } from "./routine-indexes";
import { routineReport } from "./routine-report";
import { loadOccurrence, loadRoutine, readRoutinePrompt } from "./routine-store";
import { taskFiles } from "./run-schema";
import { loadRun, openRunSession, refreshRun, runKind, wakeAgent } from "./runs";
import { stateSetEnabled } from "./state-commands";

const agentId = params.text({ required: true, label: "Supervisor" });
const cursor = params.text({ label: "Page cursor" });
const canReflectOnReceipt = (receipt: SessionSubmissionReceipt | null) =>
  receipt?.status === "completed" && receipt.exitCause === "completed";
type Answer = Awaited<ReturnType<ReturnType<typeof readActivityAnswers>>>;

function visibleAnswer(answer: Answer, isRoutine: boolean) {
  if (!isRoutine || !answer) return answer;
  const report = routineReport(answer);
  if (report) return { ...answer, ...activityExcerpt(report.activity) };
  // Keep plain replies from existing routines. Never expose a broken report or its private channel field.
  if (/^\s*(?:`{3}(?:json)?\s*)?\{|"(?:activity|channel)"\s*:/i.test(answer.text)) return null;
  return { ...answer, ...activityExcerpt(answer.text) };
}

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
    await ownedAgent(ctx, input.agentId);
    const result = await wakeAgent(ctx, { ...input, attachments: taskFiles.optional().parse(input.attachments) });
    await changed(ctx, input.agentId);
    return result;
  },
});

export const activityList = defineCommand({
  id: "ui.activity.list",
  title: "Read Supervisor activity",
  params: { agentId, cursor, threadId: params.text() },
  async run(ctx, input) {
    const agent = await ownedAgent(ctx, input.agentId);
    const state = await showAgentState(ctx, agent.id);
    const learning = state.enabled && (await readPolicy(ctx, agent.id)).enabled;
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
    const page = await ctx.storage.records.query({
      index: runIndex.name,
      fields: ["id"],
      limit: 12,
      ...(input.cursor ? { cursor: input.cursor } : {}),
      where:
        thread && threadSessionId
          ? {
              all: [
                matchAgent,
                {
                  any: [
                    { field: "id", op: "eq", value: thread.id },
                    { field: "sessionId", op: "eq", value: threadSessionId },
                    { field: "threadId", op: "eq", value: thread.id },
                  ],
                },
              ],
            }
          : matchAgent,
    });
    const readSession = readSessions(ctx);
    const readAnswer = readActivityAnswers(ctx);
    const sessionActions = new Map<string, ReturnType<typeof readSessionActions>>();
    const actionsFor = (id: string, routine: boolean) => {
      if (routine) return [];
      const existing = sessionActions.get(id);
      if (existing) return existing;
      const reading = readSessionActions(ctx, id);
      sessionActions.set(id, reading);
      return reading;
    };
    const upcoming = state.enabled && !input.cursor ? upcomingRoutines(ctx, agent) : Promise.resolve([]);
    const items = await Promise.all(
      page.records.map(async ({ fields }) => {
        const saved = await loadRun(ctx.storage, String(fields.id));
        if (!saved || saved.run.agentId !== agent.id) throw new Error("This Activity item is unavailable.");
        const run = saved.run;
        const { receipt, status } = await readTurnReceipt(ctx, run, readSession);
        const sessionId = receipt?.sessionId ?? run.sessionId;
        const needsResolution = !sessionId && ["uncertain", "refused"].includes(run.status);
        const session = sessionId ? await readSession(sessionId) : null;
        const isLearning = run.triggerKind === "learning";
        const isRoutine = run.triggerKind === "routine";
        const task = isRoutine ? "" : await taskText(ctx, saved, Boolean(session));
        const [answer, actions] =
          sessionId && receipt && !isLearning
            ? await Promise.all([readAnswer(receipt, isRoutine), actionsFor(sessionId, isRoutine)])
            : [null, []];

        return {
          id: run.id,
          threadId: run.threadId ?? run.id,
          createdAt: run.createdAt,
          actor: { name: isRoutine ? agent.name : "You" },
          markdown: task,
          attachments: run.attachments,
          status,
          answer: visibleAnswer(answer, isRoutine),
          actions: actions.filter((action) => action.requestId === receipt?.requestId),
          canReply: Boolean(state.enabled && session && !session.archived && run.deviceId === agent.deviceId),
          startsSession: Boolean(session && !run.threadId),
          isLearning,
          isRoutine,
          canReflect: learning && run.triggerKind !== "learning" && canReflectOnReceipt(receipt),
          canOpen: Boolean(session) || needsResolution,
          needsResolution,
        };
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

const proposalsList = defineCommand({
  id: "ui.proposals.list",
  title: "List memory proposals",
  params: { agentId, cursor, history: params.boolean() },
  async run(ctx, input) {
    const agent = await ownedAgent(ctx, input.agentId);
    const match = { field: "agentId", op: "eq" as const, value: agent.id };
    const page = await ctx.storage.records.query({
      index: learningIndex.name,
      fields: ["id", "state", "createdAt"],
      limit: 12,
      ...(input.cursor ? { cursor: input.cursor } : {}),
      where: input.history ? match : { all: [match, { field: "state", op: "eq", value: "pending" }] },
    });
    return {
      items: page.records.map(({ fields }) => ({
        id: String(fields.id),
        state: String(fields.state),
        createdAt: String(fields.createdAt),
      })),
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

async function routineInProgress(ctx: ExtensionContextBase, occurrenceId: string | null) {
  if (!occurrenceId) return false;
  const saved = await loadOccurrence(ctx, occurrenceId);
  if (!saved) return false;
  const { status, runId } = saved.occurrence;
  if (status !== "submitted") return status === "checking" || status === "ready";
  const task = runId && (await loadRun(ctx.storage, runId));
  if (!task) return false;
  const { status: state } = await readTurnReceipt(ctx, task.run);
  return !["completed", "failed", "cancelled", "stopped", "refused", "abandoned"].includes(state);
}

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
    const items = await Promise.all(
      page.records.map(async ({ fields }) => {
        const { record, routine } = await loadRoutine(ctx, String(fields.id));
        if (routine.agentId !== agent.id) throw new Error("This routine is unavailable.");
        const prompt = await readRoutinePrompt(ctx.storage, record.asset);
        return {
          id: routine.id,
          name: routine.name,
          cadence: routine.cadence,
          time: routine.time,
          timezone: routine.timezone,
          enabled: routine.enabled,
          active: await routineInProgress(ctx, routine.activeOccurrenceId),
          revision: routine.revision,
          promptPreview: prompt.slice(0, 200),
        };
      }),
    );
    return { items, nextCursor: page.cursor };
  },
});

export const activityOpen = defineCommand({
  id: "ui.activity.open",
  title: "Open Activity item",
  params: { agentId, itemId: params.text({ required: true, label: "Activity item" }) },
  async run(ctx, input) {
    const agent = await ownedAgent(ctx, input.agentId);
    const saved = await loadRun(ctx.storage, input.itemId);
    if (!saved || saved.run.agentId !== agent.id) throw new Error("This Activity item is unavailable.");
    if (saved.run.admissionKey) {
      const current = await refreshRun(ctx, saved.run.id);
      if (current.sessionId) return openRunSession(ctx, current);
      if (current.status === "refused")
        throw new Error(current.reason ?? "The task was refused. Repair the reported problem, then send it again.");
      if (current.triggerKind !== "manual") {
        throw new Error("Acceptance for this scheduled task is still unconfirmed.");
      }
    }
    if (saved.run.sessionId) return openRunSession(ctx, saved.run);
    if (saved.run.status === "uncertain" || saved.run.status === "refused")
      ctx.navigation.open({
        kind: "dialog",
        page: runPage.ref,
        resource: { id: saved.run.id, type: runKind, projectId: ctx.projectId, extensionId: ctx.extensionId },
      });
  },
});

export const uiCommands = [
  listChannels,
  activityAttach,
  activityImage,
  activityCancel,
  activitySubmit,
  activityList,
  settingsRead,
  proposalsList,
  routinesList,
  activityOpen,
  openExternalApproval,
];
export const uiCommandMap = {
  "ui.channels.list": listChannels,
  "external-approve": approveExternal,
  "ui.activity.attach": activityAttach,
  "ui.activity.image": activityImage,
  "ui.activity.cancel": activityCancel,
  "ui.activity.submit": activitySubmit,
  "ui.activity.list": activityList,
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
  "routines.run": runRoutine,
  "open-settings": openSettings,
  "ui.proposals.list": proposalsList,
  "learning.configure": configureLearningCommand,
  "learning.policy": learningPolicyCommand,
  "learning.open": openLearning,
  "learning.open-settings": openPolicy,
  "learning.show": learningShowCommand,
  "learning.approve": learningApproveCommand,
  "learning.reject": learningRejectCommand,
  reflect: reflectCommand,
  "open-configuration": openConfiguration,
  "open-external-approval": openExternalApproval,
};
