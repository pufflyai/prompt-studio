import type { CommandContext, ResourceRef, StorageRecord } from "@pstdio/sdk/extensions";
import { agentWorkspaceProvider } from "./agent-workspace";
import { type AgentRun, runSchema } from "./run-schema";
import { StaleRevision, saveRecords } from "./storage";

type SavedRun = { record: StorageRecord; run: AgentRun };

export async function bindRunWorkspace(ctx: CommandContext, saved: SavedRun, anchor: ResourceRef) {
  if (saved.run.contextWorkspaceId) return saved;
  const { run } = saved;
  const source = await ctx.workspaces.getDefault();
  if (source?.id !== run.workspaceId || !source.rootPath || source.setupError || source.initializing) {
    const error = new Error("Choose the default project folder for Supervisor.");
    error.name = "SessionCreateRefused";
    throw error;
  }
  if (
    run.harness !== "pstdio.harness-codex.harness.codex" &&
    run.harness !== "pstdio.harness-open-code.harness.opencode"
  ) {
    const error = new Error("Choose Codex or OpenCode for Supervisor.");
    error.name = "SessionCreateRefused";
    throw error;
  }
  const existing = (await ctx.workspaces.query({ anchors: [anchor], limit: 10 })).items.find(
    (workspace) =>
      workspace.providerId === agentWorkspaceProvider &&
      workspace.rootPath &&
      !workspace.initializing &&
      !workspace.setupError,
  );
  const workspace =
    existing ??
    (await ctx.workspaces.create({
      providerId: agentWorkspaceProvider,
      shorthandBase: `SUPERVISOR-${run.id.slice(0, 24)}`,
      anchors: [{ ...anchor, role: "context" }],
      params: { agentId: run.agentId, identityRevision: run.identityRevision, memoryRevision: run.memoryRevision },
    }));
  if (!workspace.rootPath || workspace.initializing || workspace.setupError)
    throw new Error(workspace.setupError ?? "The run workspace is unavailable.");
  try {
    await saveRecords(ctx.storage, [
      {
        recordId: saved.record.recordId,
        expectedRevision: saved.record.revision,
        set: { "/contextWorkspaceId": workspace.id },
      },
    ]);
  } catch (error) {
    if (!(error instanceof StaleRevision)) throw error;
  }
  const record = await ctx.storage.records.read(saved.record.recordId);
  const current = runSchema.parse(record.value);
  if (!current.contextWorkspaceId) throw new Error("The run workspace could not be saved.");
  if (!existing && current.contextWorkspaceId !== workspace.id) {
    await ctx.workspaces.delete(workspace.id).catch(() => undefined);
  }
  return { record, run: current };
}
