import { stat } from "node:fs/promises";
import {
  defineCommand,
  defineHook,
  defineSchedule,
  type ExtensionContextBase,
  params,
  projectEvents,
  workspaceEvents,
  worktreeEvents,
} from "@pstdio/sdk/extensions";
import { runPreviewOperation } from "./isolation-cleanup";
import { releaseRegisteredPreview } from "./isolation-commands";
import { listPreviews, type PreviewRecord, readPreview, workspaceKey, writePreview } from "./preview-records";

const retryIntervalMs = 10 * 60_000;
const currentRetryWindow = () => Math.floor(Date.now() / retryIntervalMs) * retryIntervalMs;

const enqueueCleanupRun = async (
  ctx: ExtensionContextBase,
  workspaceId: string,
  generation: string,
  retryAt?: number,
) => {
  const home = await ctx.workspaces.getDefault();
  // The removed worktree can no longer run processes. The automation runs from the project folder.
  await ctx.automation.enqueue({
    command: cleanupPreviewRun.ref,
    input: { workspaceId: home?.id, params: { workspaceId, generation } },
    key: `isolated-preview-cleanup:${workspaceId}:${generation}${retryAt === undefined ? "" : `:${retryAt}`}`,
    ...(retryAt === undefined ? {} : { notBefore: new Date(retryAt).toISOString() }),
  });
};

export const cleanupPreviewRun = defineCommand({
  id: "workspace.cleanup-preview",
  title: "Clean up a removed workspace preview",
  automation: true,
  params: { workspaceId: params.text({ required: true }), generation: params.text({ required: true }) },
  async run(ctx, { workspaceId, generation }) {
    await runPreviewOperation(workspaceKey(workspaceId), async () => {
      const current = await readPreview(ctx, workspaceId);
      if (current?.state !== "cleanup-pending" || current.generation !== generation) return;
      try {
        // A queued successor survives a host restart even if this attempt becomes interrupted.
        await enqueueCleanupRun(ctx, workspaceId, generation, currentRetryWindow() + retryIntervalMs);
      } catch (error) {
        ctx.logger.warn("Could not schedule the next preview cleanup attempt.", { workspaceId, error: String(error) });
      }
      await releaseRegisteredPreview(ctx, workspaceId, generation);
    });
  },
});

const markPending = async (ctx: ExtensionContextBase, workspaceId: string, record: PreviewRecord) => {
  if (record.state !== "cleanup-pending") await writePreview(ctx, workspaceId, { ...record, state: "cleanup-pending" });
};

const enqueuePreviewCleanup = async (ctx: ExtensionContextBase, workspaceId: string) => {
  const id = workspaceKey(workspaceId);
  await runPreviewOperation(id, async () => {
    const record = await readPreview(ctx, id);
    if (!record) return;
    await markPending(ctx, id, record);
    await enqueueCleanupRun(ctx, id, record.generation);
  });
};

export const cleanupDeletedPreview = defineHook({
  id: "workspace.cleanup-deleted-preview",
  event: workspaceEvents.deleted,
  async run(ctx, { workspace }) {
    await enqueuePreviewCleanup(ctx, workspace.id);
  },
});

export const cleanupRemovedPreview = defineHook({
  id: "workspace.cleanup-removed-preview",
  event: worktreeEvents.removed,
  async run(ctx, { workspaceId }) {
    if (workspaceId) await enqueuePreviewCleanup(ctx, workspaceId);
  },
});

const hasWorkspaceBacking = async (ctx: ExtensionContextBase, id: string) => {
  const workspace = await ctx.workspaces.get(id);
  const path = workspace?.rootPath || workspace?.root_path;
  if (!workspace || workspace.device || !path) return false;
  // The ID lookup includes tombstones. The shorthand lookup includes archived workspaces and excludes tombstones.
  const shorthand = workspace.shorthand ?? workspace.workspace_shorthand;
  if (shorthand && (await ctx.workspaces.getByShorthand(shorthand))?.id !== id) return false;
  return stat(path).then(
    (backing) => backing.isDirectory(),
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT" || error.code === "ENOTDIR") return false;
      throw error;
    },
  );
};

const reconcilePreviews = async (
  ctx: ExtensionContextBase,
  queue: (id: string, generation: string) => Promise<unknown>,
) => {
  for (const id of await listPreviews(ctx)) {
    try {
      await runPreviewOperation(id, async () => {
        const record = await readPreview(ctx, id);
        if (!record || (record.state === "active" && (await hasWorkspaceBacking(ctx, id)))) return;
        await markPending(ctx, id, record);
        await queue(id, record.generation);
      });
    } catch (error) {
      ctx.logger.warn("Could not clean up isolated preview.", { workspaceId: id, error: String(error) });
    }
  }
};

export const recoverPreviewCleanup = defineHook({
  id: "workspace.recover-preview-cleanup",
  event: projectEvents.opened,
  async run(ctx) {
    await reconcilePreviews(ctx, (id, generation) => enqueueCleanupRun(ctx, id, generation, currentRetryWindow()));
  },
});

export const retryPreviewCleanup = defineCommand({
  id: "workspace.retry-preview-cleanup",
  title: "Clean up previews whose workspaces were removed",
  cli: true,
  async run(ctx) {
    await reconcilePreviews(ctx, (id, generation) => releaseRegisteredPreview(ctx, id, generation));
  },
});

export const retryPreviewCleanupSchedule = defineSchedule({
  id: "workspace.retry-preview-cleanup",
  title: "Clean up previews whose workspaces were removed",
  schedule: "*/10 * * * *",
  command: retryPreviewCleanup.ref,
});
