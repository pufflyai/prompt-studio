import { isAbsolute, join, relative, sep } from "node:path";
import {
  viewDataEvents,
  type WorkspaceAttachment,
  type WorkspaceAttachmentsApi,
  type WorkspaceProviderRef,
} from "pstdio-api-contracts/extension-kernel";
import { canonicalRuntimeId } from "pstdio-extensions";
import { resolvePstdioHome } from "pstdio-paths";
import { canonicalResource } from "../extensions/command-environment/resource-link-policy";
import { executeWorkspaceCleanupCommand } from "../extensions/execute-project-extension-command";
import type { WorkspacesRouteDeps } from "./deps";
import { createWorkspaceAttachmentStore, type WorkspaceAttachmentEntry } from "./workspace-attachments";
import { canonicalWorkspacePath } from "./workspace-directory-paths";
import type { WorkspaceRecord } from "./workspace-provider-projection";
import { findWorkspaceProvider, runWorkspaceProviderOperation } from "./workspace-provider-runtime";

// Disposers can wait for an engine to remove large volumes or build caches.
const cleanupCommandTimeoutMs = 120_000;

const stores = new Map<string, ReturnType<typeof createWorkspaceAttachmentStore>>();
const attachmentStore = () => {
  const root = resolvePstdioHome();
  const existing = stores.get(root);
  if (existing) return existing;
  const store = createWorkspaceAttachmentStore(root);
  stores.set(root, store);
  return store;
};

const publicAttachment = (entry: WorkspaceAttachmentEntry): WorkspaceAttachment => ({
  id: entry.id,
  label: entry.label,
  ownerId: entry.ownerId,
  kind: entry.cleanup.kind === "command" ? "resource" : "scratch",
  ...(entry.resource ? { resource: entry.resource } : {}),
  ...(entry.cleanupFailed ? { cleanupFailed: true } : {}),
});

const providerScratch = async (deps: WorkspacesRouteDeps, workspace: WorkspaceRecord, signal?: AbortSignal) => {
  const handle = await findWorkspaceProvider(deps, {
    projectId: workspace.project_id,
    providerId: workspace.provider_id,
    workspaceId: workspace.id,
  });
  const providerRef = workspace.provider_ref_json as WorkspaceProviderRef | null;
  const allocate = handle?.provider.allocateScratch;
  const release = handle?.provider.releaseScratch;
  if (!handle || !providerRef || !allocate || !release) throw new Error("Workspace provider scratch is unavailable.");
  const input = (attachmentId: string) => ({
    projectId: workspace.project_id,
    workspaceId: workspace.id,
    providerRef,
    attachmentId,
    relativePath: `scratch/${workspace.id}/${attachmentId}`,
  });
  return {
    allocate: (attachmentId: string) =>
      runWorkspaceProviderOperation(
        handle,
        (ctx, operationSignal) => allocate(ctx, { ...input(attachmentId), signal: operationSignal }),
        { signal },
      ),
    release: (attachmentId: string) =>
      runWorkspaceProviderOperation(handle, (ctx, operationSignal) =>
        release(ctx, { ...input(attachmentId), signal: operationSignal }),
      ),
  };
};

const assertScratchOutsideSources = async (deps: WorkspacesRouteDeps, workspace: WorkspaceRecord) => {
  const home = await deps.workspaceService.getDefault(workspace.project_id);
  const scratch = await canonicalWorkspacePath(join(resolvePstdioHome(), "scratch", workspace.id));
  const sources = new Set([workspace.root_path, home?.root_path]);
  for (const source of sources) {
    if (!source) continue;
    const path = relative(await canonicalWorkspacePath(source), scratch);
    if (!isAbsolute(path) && path !== ".." && !path.startsWith(`..${sep}`))
      throw new Error("Workspace scratch is unavailable inside project sources.");
  }
};

const disposeAttachment =
  (deps: WorkspacesRouteDeps, workspace: WorkspaceRecord) => async (entry: WorkspaceAttachmentEntry) => {
    if (entry.cleanup.kind === "provider-scratch") {
      await (await providerScratch(deps, workspace)).release(entry.id);
    } else if (entry.cleanup.kind === "command") {
      const result = await executeWorkspaceCleanupCommand(deps, {
        projectId: workspace.project_id,
        commandId: entry.cleanup.commandId,
        cleanupOwnerId: entry.ownerId,
        body: { workspaceId: workspace.id, params: entry.cleanup.params },
        signal: AbortSignal.timeout(cleanupCommandTimeoutMs),
      });
      if (!result.outcome.ok) throw new Error(`Could not release workspace attachment: ${entry.label}`);
    }
  };

const publishChange = (deps: WorkspacesRouteDeps, projectId: string, workspaceId: string) => {
  deps.eventBus.emit("extension_events", "set", {
    id: crypto.randomUUID(),
    eventId: viewDataEvents.workspaceAttachmentsChanged.id,
    projectId,
    workspaceId,
  });
};

export const releaseWorkspaceAttachments = (
  deps: WorkspacesRouteDeps,
  workspace: WorkspaceRecord,
  complete?: () => Promise<void>,
) =>
  attachmentStore().releaseAll(workspace.id, disposeAttachment(deps, workspace), {
    didChange: () => publishChange(deps, workspace.project_id, workspace.id),
    complete,
  });

export const createWorkspaceAttachmentsApi = (
  deps: WorkspacesRouteDeps,
  context: { projectId: string; extensionId?: string; signal?: AbortSignal },
): WorkspaceAttachmentsApi => {
  const requireWorkspace = async (workspaceId: string, allocation = false) => {
    context.signal?.throwIfAborted();
    const workspace = await deps.workspaceService.get(workspaceId);
    context.signal?.throwIfAborted();
    if (!workspace || workspace.deleted_at || workspace.project_id !== context.projectId)
      throw new Error("Workspace is unavailable in this project.");
    if (allocation) {
      deps.projectService.work.assertAvailable(context.projectId);
      if (workspace.provider_state !== "ready") throw new Error("Workspace is not ready for attachments.");
    }
    return workspace;
  };
  const ownerId = () => {
    if (!context.extensionId) throw new Error("Workspace attachment operations require an owning tool.");
    return context.extensionId;
  };
  const registration = async (input: Pick<WorkspaceAttachment, "id" | "label" | "resource">) => {
    if (!input.label.trim() || input.label.length > 200)
      throw new Error("A workspace attachment needs a label of up to 200 characters.");
    const resource = input.resource && (await canonicalResource(deps, context, input.resource));
    return {
      id: input.id,
      label: input.label,
      ...(resource ? { resource } : {}),
      ownerId: ownerId(),
    };
  };
  return {
    async list(workspaceId) {
      await requireWorkspace(workspaceId);
      return (await attachmentStore().list(workspaceId)).map(publicAttachment);
    },
    async register(workspaceId, input, start) {
      await requireWorkspace(workspaceId, true);
      const attachment = await registration(input);
      const { runtime } = await deps.extensionRuntimeCatalog.get(context.projectId);
      const commandId = canonicalRuntimeId(runtime, input.commandId);
      if (!runtime.commands.some((command) => command.id === commandId && command.extensionId === attachment.ownerId))
        throw new Error("The cleanup command must be registered by the allocating tool.");
      const entry: WorkspaceAttachmentEntry = {
        ...attachment,
        cleanup: { kind: "command", commandId, params: input.params ?? {} },
      };
      const result = await attachmentStore()
        .register(workspaceId, entry, start, () => requireWorkspace(workspaceId, true))
        .finally(() => publishChange(deps, context.projectId, workspaceId));
      return { attachment: publicAttachment(entry), result };
    },
    async allocateScratch(workspaceId, input) {
      const workspace = await requireWorkspace(workspaceId, true);
      const provider =
        workspace.execution_kind === "remote" ? await providerScratch(deps, workspace, context.signal) : undefined;
      const entry: WorkspaceAttachmentEntry = {
        ...(await registration(input)),
        cleanup: { kind: provider ? "provider-scratch" : "scratch" },
      };
      const path = await attachmentStore()
        .allocate(workspaceId, entry, provider && (() => provider.allocate(entry.id)), async () => {
          const current = await requireWorkspace(workspaceId, true);
          if (!provider) await assertScratchOutsideSources(deps, current);
        })
        .finally(() => publishChange(deps, context.projectId, workspaceId));
      return { attachment: publicAttachment(entry), path };
    },
    async release(workspaceId, id) {
      const workspace = await requireWorkspace(workspaceId);
      await attachmentStore()
        .release(workspaceId, id, ownerId(), disposeAttachment(deps, workspace))
        .finally(() => publishChange(deps, context.projectId, workspaceId));
    },
  };
};
