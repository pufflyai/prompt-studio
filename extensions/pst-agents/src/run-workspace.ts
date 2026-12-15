import type {
  CommandContext,
  ExtensionContextBase,
  ExtensionSessionQuery,
  ResourceRef,
  StorageRecord,
} from "@pstdio/sdk/extensions";
import { sessionBrowser } from "@pstdio/sdk/extensions";
import { agentWorkspaceProvider } from "./agent-workspace";
import { supportsSupervisorHarness } from "./profiles";
import { type AgentRun, runSchema } from "./run-schema";
import { StaleRevision, saveRecords } from "./storage";

type SavedRun = { record: StorageRecord; run: AgentRun };

export async function bindRunWorkspace(ctx: CommandContext, saved: SavedRun, anchor: ResourceRef) {
  const { run } = saved;
  if (run.contextWorkspaceId) {
    const current = await ctx.workspaces.get(run.contextWorkspaceId);
    if (current?.rootPath && !current.initializing && !current.setupError) return saved;
    if (current?.initializing) throw new Error("The run folder is still being prepared.");
  }
  const source = await ctx.workspaces.getDefault();
  if (source?.id !== run.workspaceId || !source.rootPath || source.setupError || source.initializing) {
    const error = new Error("Choose the default project folder for Supervisor.");
    error.name = "SessionCreateRefused";
    throw error;
  }
  if (!supportsSupervisorHarness(run.harness)) {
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

export async function readRunWorkspaceSessions(
  ctx: ExtensionContextBase,
  workspaceId: string,
  filters?: Pick<ExtensionSessionQuery, "status">,
) {
  try {
    return await ctx.sessions.query({ ...filters, workspaceId, limit: 2, includeArchived: true });
  } catch (error) {
    if (
      !(error instanceof Error) ||
      error.message !== `Workspace not found: ${workspaceId}` ||
      (await ctx.workspaces.get(workspaceId))
    ) {
      throw error;
    }
    return { items: [], nextCursor: null };
  }
}

export async function openRunSession(ctx: ExtensionContextBase, run: AgentRun) {
  if (!run.sessionId) throw new Error("This run has no confirmed session.");
  const session = await ctx.sessions.get(run.sessionId);
  if (!session) throw new Error("This session is unavailable.");
  ctx.navigation.open({
    kind: "page",
    page: sessionBrowser.pages.session,
    resource: {
      type: "session",
      id: session.id,
      extensionId: "pstdio",
      projectId: ctx.projectId,
      label: session.title,
      device: session.device,
    },
  });
}
