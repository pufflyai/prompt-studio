import type { CommandContext, ExtensionWorkspace, StorageRecord } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { agentWorkspaceProvider } from "./agent-workspace";
import { StaleRevision, saveRecords } from "./storage";

const bindingSchema = z.object({ workspaceId: z.string(), retired: z.boolean().optional() });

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

async function provision(
  ctx: CommandContext,
  key: string,
  snapshot: { agentId: string; identityRevision: string; memoryRevision: string },
) {
  const anchor = { type: "persistent-agent-run", id: key, extensionId: ctx.extensionId, projectId: ctx.projectId };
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

export async function externalWorkspace(ctx: CommandContext, key: string, snapshot: Parameters<typeof provision>[2]) {
  const recordId = ctx.storage.records.id(`external-workspace:${key}`);
  const binding = await ctx.storage.records.read(recordId);
  if (binding.exists && !binding.deleted) {
    const bound = selection(binding);
    const saved = await ctx.workspaces.get(bound.id);
    if (saved && ready(saved)) return bound;
    if (saved && pending(saved)) throw new Error("The Slack thread workspace is still being prepared.");
  }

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
  return selection(current);
}
