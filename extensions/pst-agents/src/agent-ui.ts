import { defineCommand, params, type SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import { showAgentState } from "./agent-state";
import { identityUpdate, memoryApply, ownedAgent, wake, wakePrompt } from "./commands";
import { openConfiguration, openSettings, runPage } from "./editors";
import { changed } from "./events";
import { openExternalApproval } from "./external-approval-ui";
import { runIndex } from "./indexes";
import { reflectCommand } from "./learning-commands";
import { readPolicy } from "./learning-storage";
import { openLearning } from "./learning-views";
import { readMemory } from "./memory";
import { readIdentity } from "./profiles";
import { configure, create, pause, show } from "./routine-commands";
import { routineIndex } from "./routine-indexes";
import { loadRoutine, readRoutinePrompt } from "./routine-store";
import { loadRun, loadTask, openRunSession, projectRunStatus, refreshRun, runKind, wakeAgent } from "./runs";
import { stateSetEnabled } from "./state-commands";

const agentId = params.text({ required: true, label: "Agent" });
const cursor = params.text({ label: "Page cursor" });
const canReflectOnReceipt = (receipt: SessionSubmissionReceipt | null) =>
  receipt?.status === "completed" && receipt.exitCause === "completed";
const savedAdmissionStatus = (receipt: SessionSubmissionReceipt | null, status: string) =>
  receipt?.status ?? (status === "refused" ? "refused" : "receipt-unavailable");

export const activitySubmit = defineCommand({
  id: "ui.activity.submit",
  title: wake.title,
  params: { agentId, prompt: wakePrompt, key: params.text({ required: true }) },
  async run(ctx, input) {
    await ownedAgent(ctx, input.agentId);
    const result = await wakeAgent(ctx, input);
    await changed(ctx, input.agentId);
    return result;
  },
});

export const activityList = defineCommand({
  id: "ui.activity.list",
  title: "Read agent Activity",
  params: { agentId, cursor },
  async run(ctx, input) {
    const agent = await ownedAgent(ctx, input.agentId);
    const state = await showAgentState(ctx, agent.id);
    const learning = state.enabled && (await readPolicy(ctx, agent.id)).enabled;
    const page = await ctx.storage.records.query({
      index: runIndex.name,
      fields: ["id"],
      limit: 25,
      ...(input.cursor ? { cursor: input.cursor } : {}),
      where: { field: "agentId", op: "eq", value: agent.id },
    });
    const items = await Promise.all(
      page.records.map(async ({ fields }) => {
        const saved = await loadRun(ctx.storage, String(fields.id));
        if (!saved || saved.run.agentId !== agent.id) throw new Error("This Activity item is unavailable.");
        const run = saved.run;
        const receipt = run.admissionKey
          ? await ctx.sessions.submissions?.get({ key: run.admissionKey }).catch(() => null)
          : null;
        const session = !run.admissionKey && run.sessionId ? await ctx.sessions.get(run.sessionId) : null;
        const status = run.admissionKey
          ? savedAdmissionStatus(receipt, run.status)
          : (session?.status ?? projectRunStatus(ctx.projectId, run.id, run.status));
        // Reuse the verified task, never the older combined instructions/task payload.
        const task = await loadTask(ctx.storage, saved).catch(() => "");
        const needsResolution = !run.sessionId && ["uncertain", "refused"].includes(run.status);
        return {
          id: run.id,
          createdAt: run.createdAt,
          kind: "message" as const,
          actor: { name: run.triggerKind === "routine" ? "Routine" : "You" },
          markdown: Array.from(task).slice(0, 600).join(""),
          status,
          canReflect: learning && run.triggerKind !== "learning" && canReflectOnReceipt(receipt),
          canOpen: Boolean(run.sessionId) || needsResolution,
          needsResolution,
        };
      }),
    );
    return {
      agent: { id: agent.id, name: "Supervisor", enabled: state.enabled },
      stateRevision: state.revision,
      items,
      nextCursor: page.cursor,
    };
  },
});

export const settingsRead = defineCommand({
  id: "ui.settings.read",
  title: "Read agent settings",
  params: { agentId },
  async run(ctx, input) {
    const agent = await ownedAgent(ctx, input.agentId);
    const [identity, memory] = await Promise.all([
      readIdentity(ctx.storage, agent.id, agent.identityRevision),
      readMemory(ctx.storage, agent.id, agent.memoryRevision),
    ]);
    return {
      agent: { id: agent.id, name: "Supervisor", harness: agent.harness, workspaceId: agent.workspaceId },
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
    const items = await Promise.all(
      page.records.map(async ({ fields }) => {
        const { record, routine } = await loadRoutine(ctx, String(fields.id));
        if (routine.agentId !== agent.id) throw new Error("This routine is unavailable.");
        const prompt = await readRoutinePrompt(ctx.storage, record.asset);
        return {
          id: routine.id,
          name: routine.name,
          time: routine.time,
          timezone: routine.timezone,
          enabled: routine.enabled,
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
  activitySubmit,
  activityList,
  settingsRead,
  routinesList,
  activityOpen,
  openExternalApproval,
];
export const uiCommandMap = {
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
  "open-settings": openSettings,
  "learning.open": openLearning,
  reflect: reflectCommand,
  "open-configuration": openConfiguration,
  "open-external-approval": openExternalApproval,
};
