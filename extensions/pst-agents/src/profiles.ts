import type { ExtensionContextBase, ExtensionStorageApi, ResourceRef } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { agentIndex } from "./indexes";
import { stageRoutine } from "./stage-routine";
import {
  agentKey,
  identityKey,
  memoryKey,
  normalizeMarkdown,
  readMarkdown,
  requireRecord,
  StaleRevision,
  saveRecords,
  stageMarkdown,
} from "./storage";
import { projectStatusCheck, supervisorInstructions } from "./supervisor-defaults";

export const agentKind = "persistent-agent";
export const supervisorName = "supervisor";
export const supervisorId = "project-agent";
export const supportsSupervisorHarness = (harnessId: string) =>
  harnessId === "pstdio.harness-codex.harness.codex" || harnessId === "pstdio.harness-open-code.harness.opencode";
const requireSupervisorHarness = (harnessId: string) => {
  if (!supportsSupervisorHarness(harnessId)) throw new Error("Choose Codex or OpenCode for Supervisor.");
};
const identityLimit = 12_000;
const workspaceParam = z.string().trim().min(1).max(200);
const harnessSchema = z
  .strictObject({
    harnessId: z.string().trim().min(1).max(160),
    model: z.string().trim().min(1).max(160).optional(),
    params: z.record(z.string().max(80), z.union([z.string().max(256), z.boolean()])).optional(),
  })
  .refine(({ params }) => !params || Object.keys(params).length <= 32, "Choose at most 32 harness settings.");

export const settingsSchema = z.object({
  name: z.string().trim().min(1).max(100).default(supervisorName),
  harness: harnessSchema,
  workspaceId: workspaceParam.optional(),
});
type AgentSettings = z.input<typeof settingsSchema>;

export const agentSchema = settingsSchema.extend({
  workspaceId: workspaceParam,
  id: z.string(),
  configRevision: z.string(),
  generation: z.string().optional(),
  identityRevision: z.string(),
  memoryRevision: z.string(),
  learningPolicyRevision: z.string().optional(),
  deviceId: z.string(),
  createdAt: z.string(),
  activeRunId: z.string().nullable(),
  deleting: z.literal(true).optional(),
  enabled: z.boolean().default(true),
});

export type Agent = z.infer<typeof agentSchema>;

// Profiles saved before one-time wakes only have their original creation timestamp.
export const profileGeneration = (agent: Agent) => agent.generation ?? agent.createdAt;

export function requireProfileGeneration(expected: string | undefined, agent: Agent) {
  if (expected === profileGeneration(agent)) return;
  const error = new Error("This wake belongs to an earlier Supervisor profile.");
  error.name = "SessionCreateRefused";
  throw error;
}

export async function projectAgents(storage: ExtensionStorageApi) {
  const { records } = await storage.records.query({
    index: agentIndex.name,
    limit: 2,
    fields: ["id", "name", "deviceId", "deleting"],
  });
  return records.map(({ fields }) => ({
    id: String(fields.id),
    name: String(fields.name),
    deviceId: String(fields.deviceId),
    deleting: fields.deleting === true,
  }));
}

export async function projectSupervisor(storage: ExtensionStorageApi) {
  const canonical = await storage.records.read(storage.records.id(agentKey(supervisorId)));
  if (canonical.exists && !canonical.deleted) return agentSchema.parse(canonical.value);
  const agents = await projectAgents(storage);
  return agents[0];
}

const existingAgentMessage = "This project already has Supervisor. Open Supervisor on its assigned device.";

export function agentRef(
  ctx: Pick<ExtensionContextBase, "projectId" | "extensionId">,
  agent: Pick<Agent, "id" | "name">,
): ResourceRef {
  return { type: agentKind, id: agent.id, label: agent.name, extensionId: ctx.extensionId, projectId: ctx.projectId };
}

export async function requireLocalProject(ctx: Pick<ExtensionContextBase, "account">) {
  if ((await ctx.account.projectSyncStatus()).state !== "local") {
    throw new Error("Supervisor currently requires a local single-owner project.");
  }
}

// Only instruction writes need to detect a change of audience during staging.
// A project already using sync can keep editing its shared instructions.
async function startedLocal(ctx: ExtensionContextBase) {
  return (await ctx.account.projectSyncStatus().catch(() => undefined))?.state === "local";
}

async function resolveWorkspace(ctx: ExtensionContextBase, workspaceId?: string) {
  const workspace = await ctx.workspaces.getDefault();
  if (workspaceId && workspaceId !== workspace?.id && workspaceId !== workspace?.shorthand) {
    throw new Error("Choose the default project folder for Supervisor.");
  }
  if (
    !workspace?.rootPath ||
    workspace.projectId !== ctx.projectId ||
    workspace.initializing ||
    workspace.setupError ||
    workspace.executionKind === "remote"
  ) {
    throw new Error("The local project folder is unavailable.");
  }
  return workspace;
}

export async function requireDevice(ctx: ExtensionContextBase, agent: Pick<Agent, "deviceId">) {
  if ((await ctx.workspaces.getDevice()).deviceId !== agent.deviceId) {
    throw new Error("Use the device that runs Supervisor.");
  }
}

export async function requireExecutionWorkspace(ctx: ExtensionContextBase, agent: Agent) {
  const workspace = await resolveWorkspace(ctx, agent.workspaceId);
  if (workspace.id !== agent.workspaceId || (workspace.device && workspace.device.id !== agent.deviceId)) {
    throw new Error("Open the project folder on the device running Supervisor.");
  }
  return workspace;
}

export async function readAgentProfile(storage: ExtensionStorageApi, id: string) {
  const record = requireRecord(await storage.records.read(storage.records.id(agentKey(id))), "Supervisor not found.");
  return { record, agent: agentSchema.parse(record.value) };
}

export async function loadAgent(storage: ExtensionStorageApi, id: string) {
  const { record, agent } = await readAgentProfile(storage, id);
  if (agent.deleting) throw new Error("Supervisor deletion is in progress. Repeat delete to finish cleanup.");
  return { record, agent };
}

function identityText(input: string) {
  const markdown = normalizeMarkdown(input);
  if (Array.from(markdown).length > identityLimit) {
    throw new Error(`Keep instructions within ${identityLimit} characters.`);
  }
  return markdown;
}

export async function createAgent(ctx: ExtensionContextBase, input: AgentSettings & { identity: string }) {
  const existing = await projectAgents(ctx.storage);
  if (existing.length) {
    const { deviceId } = await ctx.workspaces.getDevice();
    if (existing.length === 1 && existing[0]!.deviceId !== deviceId)
      throw new Error("This project already has Supervisor. Use the device that runs Supervisor.");
    throw new Error(existingAgentMessage);
  }
  // Storage is already scoped to this project/extension. Every creation surface shares this CAS.
  const id = supervisorId;
  const baseline = await ctx.storage.records.read(ctx.storage.records.id(agentKey(id)));
  if (baseline.exists && !baseline.deleted) throw new Error(existingAgentMessage);
  const settings = settingsSchema.parse(input);
  requireSupervisorHarness(settings.harness.harnessId);
  const markdown = identityText(input.identity.trim() ? input.identity : supervisorInstructions);
  const [workspace, { deviceId }] = await Promise.all([
    resolveWorkspace(ctx, settings.workspaceId),
    ctx.workspaces.getDevice(),
  ]);
  if (workspace.device && workspace.device.id !== deviceId) throw new Error("Open the project folder on this device.");
  const identityRevision = crypto.randomUUID();
  const memoryRevision = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const wasLocal = await startedLocal(ctx);
  const [identity, memory, projectCheck] = await Promise.all([
    stageMarkdown(ctx.storage, markdown),
    stageMarkdown(ctx.storage, ""),
    stageRoutine(ctx.storage, deviceId, { ...projectStatusCheck, agentId: id }),
  ]);
  if (wasLocal) await requireLocalProject(ctx);
  await requireDevice(ctx, { deviceId });
  const agent: Agent = {
    ...settings,
    name: supervisorName,
    workspaceId: workspace.id,
    id,
    deviceId,
    createdAt,
    configRevision: crypto.randomUUID(),
    generation: crypto.randomUUID(),
    identityRevision,
    memoryRevision,
    activeRunId: null,
    enabled: true,
  };
  const { records } = ctx.storage;
  try {
    await saveRecords(ctx.storage, [
      projectCheck,
      { recordId: records.id(agentKey(id)), expectedRevision: baseline.revision, replace: agent, deleted: false },
      {
        recordId: records.id(identityKey(identityRevision)),
        replace: { agentId: id, createdAt, provenance: "user-authored" },
        asset: identity,
      },
      {
        recordId: records.id(memoryKey(memoryRevision)),
        replace: { agentId: id, revision: memoryRevision, createdAt, used: 0, entries: [] },
        asset: memory,
      },
    ]);
  } catch (error) {
    if (error instanceof StaleRevision) throw new Error(existingAgentMessage);
    throw error;
  }
  return agent;
}

export async function configureAgent(
  ctx: ExtensionContextBase,
  input: AgentSettings & { agentId: string; expectedRevision: string },
) {
  const { agent, record } = await loadAgent(ctx.storage, input.agentId);
  await requireDevice(ctx, agent);
  if (agent.configRevision !== input.expectedRevision) throw new StaleRevision();
  const settings = settingsSchema.parse(input);
  requireSupervisorHarness(settings.harness.harnessId);
  const workspace = await resolveWorkspace(ctx, settings.workspaceId);
  if (workspace.device && workspace.device.id !== agent.deviceId)
    throw new Error("Open the project folder on this device.");
  const updated = {
    ...agent,
    ...settings,
    name: agent.id === supervisorId ? supervisorName : agent.name,
    workspaceId: workspace.id,
    configRevision: crypto.randomUUID(),
  };
  await saveRecords(ctx.storage, [{ recordId: record.recordId, expectedRevision: record.revision, replace: updated }]);
  return updated;
}

export async function readIdentity(storage: ExtensionStorageApi, agentId: string, revision?: string) {
  const selected = revision ?? (await loadAgent(storage, agentId)).agent.identityRevision;
  const record = requireRecord(
    await storage.records.read(storage.records.id(identityKey(selected))),
    "Instructions revision not found.",
  );
  if (!z.object({ agentId: z.literal(agentId) }).safeParse(record.value).success)
    throw new Error("Instructions revision not found.");
  return { revision: selected, markdown: await readMarkdown(storage, record.asset) };
}

export async function updateIdentity(
  ctx: ExtensionContextBase,
  agentId: string,
  expectedRevision: string,
  input: string,
) {
  const { agent, record } = await loadAgent(ctx.storage, agentId);
  await requireDevice(ctx, agent);
  if (agent.identityRevision !== expectedRevision) throw new StaleRevision();
  const markdown = identityText(input);
  const wasLocal = await startedLocal(ctx);
  const asset = await stageMarkdown(ctx.storage, markdown);
  if (wasLocal) await requireLocalProject(ctx);
  await requireDevice(ctx, agent);
  const revision = crypto.randomUUID();
  await saveRecords(ctx.storage, [
    { recordId: record.recordId, expectedRevision: record.revision, set: { "/identityRevision": revision } },
    {
      recordId: ctx.storage.records.id(identityKey(revision)),
      replace: {
        agentId,
        createdAt: new Date().toISOString(),
        previousRevision: expectedRevision,
        provenance: "user-authored",
      },
      asset,
    },
  ]);
  return { revision, markdown };
}
