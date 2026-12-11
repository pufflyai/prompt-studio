import type { CommandContext, ExtensionContextBase } from "@pstdio/sdk/extensions";
import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { setAgentEnabled, showAgentState } from "./agent-state";
import { changed } from "./events";
import { applyMemory, readMemory, rollbackMemory } from "./memory";
import {
  agentKind,
  agentSchema,
  configureAgent,
  createAgent,
  loadAgent,
  readIdentity,
  requireDevice,
  requireLocalProject,
  updateIdentity,
} from "./profiles";
import { openRunSession, readRun, reconcileRun, wakeAgent } from "./runs";
import { readRecordPage } from "./storage";

export async function ownedAgent(ctx: ExtensionContextBase, agentId: string) {
  const { agent } = await loadAgent(ctx.storage, agentId);
  await requireDevice(ctx, agent);
  return agent;
}

export const localWorkspaces = async (ctx: ExtensionContextBase) => {
  await requireLocalProject(ctx);
  const [{ items }, { deviceId }] = await Promise.all([
    ctx.workspaces.query({ limit: 100 }),
    ctx.workspaces.getCapacity(),
  ]);
  return items
    .filter(
      (workspace) =>
        workspace.projectId === ctx.projectId &&
        workspace.rootPath &&
        !workspace.initializing &&
        !workspace.setupError &&
        workspace.executionKind !== "remote" &&
        (!workspace.device || workspace.device.id === deviceId),
    )
    .map((workspace) => ({ id: workspace.id, label: workspace.name || workspace.shorthand || workspace.id }));
};

const workspaceChoices = defineCommand({
  id: "workspace-choices",
  title: l10n("agents.workspaceChoices", "Available workspaces"),
  run: localWorkspaces,
});

const agentId = params.text({ required: true, resolvedFrom: "resource", label: l10n("agents.agent", "Agent") });
export function selectedAgentId(ctx: CommandContext, id?: string) {
  const agentId = id || (ctx.resource?.type === agentKind ? ctx.resource.id : undefined);
  if (!agentId) throw new Error("Open an agent or provide --agent-id.");
  return agentId;
}

const runId = params.text({ required: true, resolvedFrom: "resource", label: l10n("agents.run", "Run") });
const revision = params.text({ required: true, label: l10n("agents.expectedRevision", "Current revision") });
const page = {
  limit: params.number({ label: l10n("agents.limit", "Page size") }),
  cursor: params.text({ label: l10n("agents.cursor", "Page cursor") }),
};
const agentSettings = {
  name: params.text({ required: true, label: l10n("agents.name", "Name") }),
  harness: params.harness({ required: true, label: l10n("agents.model", "Harness and model") }),
  workspaceId: params.select({
    label: l10n("agents.workspace", "Workspace"),
    description: l10n("agents.workspaceChoice", "Choose from recent workspaces or enter a workspace ID or shorthand."),
    options: { command: workspaceChoices.ref, valueField: "id", labelField: "label" },
    allowCustomValues: true,
  }),
};

export const create = defineCommand({
  id: "create",
  title: l10n("agents.create", "Add agent"),
  description: l10n("agents.createDescription", "Create a persistent agent on this device with an approved SOUL.md."),
  cli: true,
  palette: [{ group: "Persistent Agents", icon: "bot" }],
  params: {
    ...agentSettings,
    identity: params.markdown({ required: true, label: l10n("agents.identity", "Instructions (SOUL.md)") }),
  },
  async run(ctx, input) {
    const saved = await createAgent(ctx, input);
    await changed(ctx, saved.id);
    return saved;
  },
});

export const configure = defineCommand({
  id: "configure",
  title: l10n("agents.configure", "Configure agent"),
  cli: true,
  params: { ...agentSettings, agentId, expectedRevision: revision },
  async run(ctx, input) {
    const saved = await configureAgent(ctx, input);
    await changed(ctx, saved.id);
    return saved;
  },
});

const show = defineCommand({
  id: "show",
  title: l10n("agents.show", "Show agent"),
  cli: true,
  params: { agentId },
  run: (ctx, input) => ownedAgent(ctx, input.agentId),
});

const stateShow = defineCommand({
  id: "state.show",
  title: "Show agent On/Off state",
  cli: true,
  params: { agentId },
  run: (ctx, input) => showAgentState(ctx, input.agentId),
});

const stateSetEnabled = defineCommand({
  id: "state.set-enabled",
  title: "Set agent On/Off state",
  cli: true,
  params: { agentId, enabled: params.boolean({ required: true, label: "On" }), expectedRevision: revision },
  run: (ctx, input) => setAgentEnabled(ctx, input.agentId, input.enabled, input.expectedRevision),
});

const list = defineCommand({
  id: "list",
  title: l10n("agents.list", "List agents"),
  cli: true,
  params: page,
  async run(ctx, input) {
    await requireLocalProject(ctx);
    const { deviceId } = await ctx.workspaces.getCapacity();
    const result = await readRecordPage(ctx.storage, "agents", {
      ...input,
      where: { field: "deviceId", op: "eq", value: deviceId },
    });
    return { ...result, items: result.items.map((item) => agentSchema.parse(item)) };
  },
});

const identityRead = defineCommand({
  id: "identity.read",
  title: l10n("agents.identityRead", "Read instructions"),
  cli: true,
  params: { agentId },
  async run(ctx, input) {
    await ownedAgent(ctx, input.agentId);
    return readIdentity(ctx.storage, input.agentId);
  },
});

export const identityUpdate = defineCommand({
  id: "identity.update",
  title: l10n("agents.identityUpdate", "Save instructions"),
  cli: true,
  params: {
    agentId,
    expectedRevision: revision,
    markdown: params.markdown({ required: true, label: l10n("agents.identity", "Instructions (SOUL.md)") }),
  },
  async run(ctx, input) {
    const result = await updateIdentity(ctx, input.agentId, input.expectedRevision, input.markdown);
    await changed(ctx, input.agentId);
    return result;
  },
});

const memoryRead = defineCommand({
  id: "memory.read",
  title: l10n("agents.memoryRead", "Read project memory"),
  cli: true,
  params: { agentId, revision: params.text({ label: l10n("agents.revision", "Revision") }) },
  async run(ctx, input) {
    await ownedAgent(ctx, input.agentId);
    return readMemory(ctx.storage, input.agentId, input.revision);
  },
});

export const memoryApply = defineCommand({
  id: "memory.apply",
  title: l10n("agents.memoryApply", "Save project memory"),
  description: l10n(
    "agents.memoryApplyDescription",
    "Apply an entire batch to the current local MEMORY.md revision. The saved document fits 2,200 Unicode characters, including separators.",
  ),
  cli: true,
  params: {
    agentId,
    expectedRevision: revision,
    operations: params.json({ required: true, label: l10n("agents.operations", "Edits") }),
  },
  async run(ctx, input) {
    const agent = await ownedAgent(ctx, input.agentId);
    const result = await applyMemory(ctx.storage, agent.id, input.expectedRevision, input.operations, () =>
      requireDevice(ctx, agent),
    );
    await changed(ctx, agent.id);
    return result;
  },
});

const memoryHistory = defineCommand({
  id: "memory.history",
  title: l10n("agents.memoryHistory", "List project memory revisions"),
  cli: true,
  params: { agentId, ...page },
  async run(ctx, input) {
    await ownedAgent(ctx, input.agentId);
    return readRecordPage(ctx.storage, "memory-revisions", {
      limit: input.limit,
      cursor: input.cursor,
      where: {
        all: [
          { field: "agentId", op: "eq", value: input.agentId },
          { field: "visible", op: "eq", value: true },
        ],
      },
    });
  },
});

const memoryRollback = defineCommand({
  id: "memory.rollback",
  title: l10n("agents.memoryRollback", "Restore project memory"),
  cli: true,
  params: {
    agentId,
    expectedRevision: revision,
    fromRevision: params.text({ required: true, label: l10n("agents.fromRevision", "Revision to restore") }),
  },
  async run(ctx, input) {
    const agent = await ownedAgent(ctx, input.agentId);
    const result = await rollbackMemory(ctx.storage, agent.id, input.expectedRevision, input.fromRevision, () =>
      requireDevice(ctx, agent),
    );
    await changed(ctx, agent.id);
    return result;
  },
});

export const wakePrompt = params.longText({ required: true, label: l10n("agents.task", "Task") });

export const wake = defineCommand({
  id: "wake",
  title: l10n("agents.wake", "Wake agent"),
  description: l10n(
    "agents.wakeDescription",
    "Start a session on the local agent’s device with its approved instructions and project memory. Use the same key and task to check a prior wake.",
  ),
  cli: true,
  params: {
    agentId: params.text({ resolvedFrom: "resource", label: l10n("agents.agent", "Agent") }),
    prompt: wakePrompt,
    key: params.text({ label: l10n("agents.wakeKey", "Request key") }),
  },
  async run(ctx, input) {
    if (!input.key && ctx.invocation.source === "cli") throw new Error("Provide a request key with --key.");
    const id = selectedAgentId(ctx, input.agentId);
    const result = await wakeAgent(ctx, { agentId: id, prompt: input.prompt, key: input.key ?? ctx.invocationId });
    await changed(ctx, id);
    if (result.status === "submitted") await openRunSession(ctx, result).catch(() => undefined);
    return result;
  },
});

const runsList = defineCommand({
  id: "runs.list",
  title: l10n("agents.runsList", "List agent runs"),
  cli: true,
  params: { agentId, ...page },
  async run(ctx, input) {
    await ownedAgent(ctx, input.agentId);
    const data = await readRecordPage(ctx.storage, "agent-runs", {
      limit: input.limit,
      cursor: input.cursor,
      where: { field: "agentId", op: "eq", value: input.agentId },
    });
    const ids = data.items.map((item) => z.object({ id: z.string() }).parse(item).id);
    return { items: await Promise.all(ids.map((id) => readRun(ctx.storage, id))), nextCursor: data.nextCursor };
  },
});

const loadOwnedRun = async (ctx: ExtensionContextBase, id: string) => {
  const run = await readRun(ctx.storage, id);
  await ownedAgent(ctx, run.agentId);
  return run;
};

const runsShow = defineCommand({
  id: "runs.show",
  title: l10n("agents.runsShow", "Show agent run"),
  cli: true,
  params: { runId },
  run: (ctx, input) => loadOwnedRun(ctx, input.runId),
});

const decision = z.enum(["adopt", "abandon"]);
export const reconciliationChoices = {
  adopt: {
    value: "adopt",
    label: "Link the matching session",
    localizedLabel: l10n("agents.adoptRun", "Link the matching session"),
  },
  abandon: {
    value: "abandon",
    label: "Abandon the unsubmitted wake",
    localizedLabel: l10n("agents.abandonRun", "Abandon the unsubmitted wake"),
  },
};
export const runsReconcile = defineCommand({
  id: "runs.reconcile",
  title: l10n("agents.runsReconcile", "Resolve uncertain run"),
  description: l10n(
    "agents.runsReconcileDescription",
    "Link the uniquely matching session, or abandon a wake saved before submission started.",
  ),
  cli: true,
  params: {
    runId,
    decision: params.select({
      required: true,
      label: l10n("agents.decision", "Resolution"),
      options: Object.values(reconciliationChoices),
    }),
  },
  async run(ctx, input) {
    const run = await reconcileRun(ctx, input.runId, decision.parse(input.decision));
    await changed(ctx, run.agentId);
    if (run.status === "submitted") await openRunSession(ctx, run).catch(() => undefined);
    return run;
  },
});

const runsOpen = defineCommand({
  id: "runs.open",
  title: l10n("agents.runsOpen", "Open session"),
  cli: true,
  params: { runId },
  async run(ctx, input) {
    const run = await loadOwnedRun(ctx, input.runId);
    await openRunSession(ctx, run);
    return { sessionId: run.sessionId };
  },
});

export const commands = [
  stateShow,
  stateSetEnabled,
  workspaceChoices,
  create,
  configure,
  show,
  list,
  identityRead,
  identityUpdate,
  memoryRead,
  memoryApply,
  memoryHistory,
  memoryRollback,
  wake,
  runsList,
  runsShow,
  runsReconcile,
  runsOpen,
];
