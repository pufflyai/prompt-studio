import type { CommandContext, ExtensionWorkspace, StorageRecord } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { agentWorkspaceProvider } from "./agent-workspace";
import { hash } from "./runs";
import { StaleRevision, saveRecords } from "./storage";

const bindingSchema = z.object({
  workspaceId: z.string(),
  retired: z.boolean().optional(),
  identityRevision: z.string().optional(),
  memoryRevision: z.string().optional(),
});
type Snapshot = { agentId: string; identityRevision: string; memoryRevision: string };

const workspaceUnavailable = () =>
  Object.assign(new Error("The Slack thread workspace is unavailable."), { code: "target_unavailable" });

const pending = (workspace: ExtensionWorkspace) => workspace.initializing || workspace.providerState === "provisioning";

const ready = (workspace: ExtensionWorkspace) =>
  workspace.providerState === "ready" && !workspace.initializing && workspace.rootPath && !workspace.setupError;

function selection(record: StorageRecord) {
  const binding = bindingSchema.parse(record.value);
  if (binding.retired || record.deleted) throw workspaceUnavailable();
  return { id: binding.workspaceId, guard: { recordId: record.recordId, revision: record.revision } };
}

async function cleanUnadmittedFolder(ctx: CommandContext, key: string, id: string) {
  const receipt = await ctx.sessions.submissions.get({ key });
  if (receipt) return receipt;
  try {
    await ctx.workspaces.delete(id);
  } catch {
    // Cleanup can be retried independently of the confirmed refusal.
  }
  return null;
}

export async function retireExternalWorkspace(
  ctx: CommandContext,
  key: string,
  workspace: ReturnType<typeof selection>,
) {
  try {
    await saveRecords(ctx.storage, [
      {
        recordId: workspace.guard.recordId,
        expectedRevision: workspace.guard.revision,
        set: { "/retired": true },
      },
    ]);
  } catch (error) {
    if (!(error instanceof StaleRevision)) throw error;
    return ctx.sessions.submissions.get({ key });
  }
  // With the binding retired, any queued submission either already has a receipt or fails its guard.
  return cleanUnadmittedFolder(ctx, key, workspace.id);
}

async function provision(ctx: CommandContext, key: string, snapshot: Snapshot) {
  // Each Instructions and memory snapshot gets its own folder, so a retry never finds an outdated one.
  const id = await hash(JSON.stringify([key, snapshot.identityRevision, snapshot.memoryRevision]));
  const anchor = { type: "persistent-agent-run", id, extensionId: ctx.extensionId, projectId: ctx.projectId };
  const lookup = async () =>
    (await ctx.workspaces.query({ anchors: [anchor], limit: 10 })).items.find(
      (workspace) => workspace.providerId === agentWorkspaceProvider,
    );
  const existing = await lookup();
  if (existing) return { workspace: existing, created: false };
  try {
    const workspace = await ctx.workspaces.create({
      providerId: agentWorkspaceProvider,
      shorthandBase: `SUPERVISOR-SLACK-${key.slice(-24)}`,
      anchors: [{ ...anchor, role: "context" }],
      params: snapshot,
    });
    return { workspace, created: true };
  } catch (error) {
    const failed = await lookup().catch(() => undefined);
    if (!failed || pending(failed) || ready(failed)) throw error;
    return { workspace: failed, created: false };
  }
}

// Reuses a bound folder for the same snapshot, or names an unadmitted folder made before an edit.
async function boundFolder(ctx: CommandContext, key: string, binding: StorageRecord, snapshot: Snapshot) {
  if (!binding.exists || binding.deleted) return {};
  const bound = selection(binding);
  const { identityRevision, memoryRevision } = bindingSchema.parse(binding.value);
  if (identityRevision !== snapshot.identityRevision || memoryRevision !== snapshot.memoryRevision) {
    // Instructions or memory changed before admission. An admitted request keeps its folder.
    return (await ctx.sessions.submissions.get({ key })) ? { bound } : { outdated: bound.id };
  }
  const saved = await ctx.workspaces.get(bound.id);
  if (saved && ready(saved)) return { bound };
  if (saved && pending(saved)) throw new Error("The Slack thread workspace is still being prepared.");
  return {};
}

export async function externalWorkspace(ctx: CommandContext, key: string, snapshot: Snapshot) {
  const recordId = ctx.storage.records.id(`external-workspace:${key}`);
  const binding = await ctx.storage.records.read(recordId);
  const { bound, outdated } = await boundFolder(ctx, key, binding, snapshot);
  if (bound) return bound;

  const { workspace, created } = await provision(ctx, key, snapshot);
  if (pending(workspace)) throw new Error("The Slack thread workspace is still being prepared.");
  if (!ready(workspace)) {
    await cleanUnadmittedFolder(ctx, key, workspace.id);
    throw workspaceUnavailable();
  }

  try {
    await saveRecords(ctx.storage, [
      { recordId, expectedRevision: binding.revision, replace: { workspaceId: workspace.id, key, ...snapshot } },
    ]);
  } catch (error) {
    if (!(error instanceof StaleRevision)) throw error;
  }
  const current = await ctx.storage.records.read(recordId);
  const chosen = bindingSchema.parse(current.value);
  if (created && chosen.workspaceId !== workspace.id) await ctx.workspaces.delete(workspace.id).catch(() => undefined);
  // Replacing the binding fences admissions guarded by the outdated folder before it is removed.
  if (outdated && chosen.workspaceId !== outdated) await cleanUnadmittedFolder(ctx, key, outdated);
  return selection(current);
}
