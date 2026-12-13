import type { CommandContext } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { agentWorkspaceProvider } from "./agent-workspace";
import { StaleRevision, saveRecords } from "./storage";

const bindingSchema = z.object({ workspaceId: z.string() });

const workspaceUnavailable = () =>
  Object.assign(new Error("The Slack thread workspace is unavailable."), { code: "target_unavailable" });

export async function removeUnadmittedExternalWorkspace(ctx: CommandContext, key: string, id: string) {
  try {
    if (!(await ctx.sessions.submissions.get({ key }))) await ctx.workspaces.delete(id);
  } catch {
    // Preserve the folder when admission cannot be verified or removal needs another attempt.
  }
}

export async function externalWorkspace(
  ctx: CommandContext,
  key: string,
  snapshot: { agentId: string; identityRevision: string; memoryRevision: string },
) {
  const recordId = ctx.storage.records.id(`external-workspace:${key}`);
  const binding = await ctx.storage.records.read(recordId);
  const previous = bindingSchema.safeParse(binding.value);
  if (previous.success && !binding.deleted) {
    const saved = await ctx.workspaces.get(previous.data.workspaceId);
    if (saved?.rootPath && !saved.initializing && !saved.setupError) return saved.id;
    if (saved?.initializing) throw new Error("The Slack thread workspace is still being prepared.");
  }

  const anchor = { type: "persistent-agent-run", id: key, extensionId: ctx.extensionId, projectId: ctx.projectId };
  const existing = (await ctx.workspaces.query({ anchors: [anchor], limit: 10 })).items.find(
    (workspace) => workspace.providerId === agentWorkspaceProvider,
  );
  const workspace =
    existing ??
    (await ctx.workspaces.create({
      providerId: agentWorkspaceProvider,
      shorthandBase: `SUPERVISOR-SLACK-${key.slice(-24)}`,
      anchors: [{ ...anchor, role: "context" }],
      params: snapshot,
    }));
  if (workspace.initializing) throw new Error("The Slack thread workspace is still being prepared.");
  if (!workspace.rootPath || workspace.setupError) {
    await removeUnadmittedExternalWorkspace(ctx, key, workspace.id);
    throw workspaceUnavailable();
  }

  try {
    await saveRecords(ctx.storage, [
      { recordId, expectedRevision: binding.revision, replace: { workspaceId: workspace.id } },
    ]);
    return workspace.id;
  } catch (error) {
    if (!(error instanceof StaleRevision)) throw error;
    const winner = bindingSchema.parse((await ctx.storage.records.read(recordId)).value);
    if (!existing && workspace.id !== winner.workspaceId)
      await ctx.workspaces.delete(workspace.id).catch(() => undefined);
    return winner.workspaceId;
  }
}
