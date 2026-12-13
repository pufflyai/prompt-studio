import {
  defineCommand,
  defineHook,
  defineSchedule,
  type ExtensionContextBase,
  params,
  workspaceEvents,
  workspaceSlots,
  worktreeEvents,
} from "@pstdio/sdk/extensions";
import {
  ensurePreviewBuilder,
  getPreviewDockerTarget,
  inspectPreviewStack,
  releasePreviewStack,
  runPreviewOperation,
} from "./isolation-cleanup";
import {
  createPreviewScratch,
  forgetPreview,
  listPreviews,
  type PreviewRecord,
  type PreviewResource,
  previewResourceRef,
  readPreview,
  releasePreviewScratch,
  requirePreviewScratchOutsideSources,
  stackNameFrom,
  workspaceKey,
  writePreview,
} from "./preview-records";

const legacyRunner = ["bun", "run", "dev:isolated"];
const managedRunner = ["bun", "--no-env-file", "./scripts/dev/dev-isolated.ts"];

export const browserOpenCommand = (url: string, platform = process.platform as string) => {
  if (platform === "darwin") return ["open", url];
  if (platform === "win32") return ["cmd", "/c", "start", "", url];
  return ["xdg-open", url];
};

const dashboardUrlFrom = (output: string) => {
  const match = output.match(/Dashboard:\s*(https?:\/\/\S+)/);
  if (!match) throw new Error("Dashboard URL was not printed by the isolated dev command.");
  return match[1];
};

const workspaceIdFrom = (ctx: { resource?: { type: string; id: string } }, args: { workspaceId?: string }) => {
  const id = args.workspaceId?.trim() || (ctx.resource?.type === "workspace" ? ctx.resource.id : undefined);
  if (!id) throw new Error("Workspace is required.");
  return workspaceKey(id);
};

const workspaceRef = (ctx: ExtensionContextBase, id: string) =>
  ({ id, type: "workspace", extensionId: "pstdio", projectId: ctx.project.id }) as const;

const releaseRegisteredPreview = async (
  ctx: ExtensionContextBase,
  workspaceId: string,
  generation?: string,
): Promise<boolean> => {
  const record = await readPreview(ctx, workspaceId);
  if (!record || (generation && record.generation !== generation)) return false;
  if (!record.cleanupPending) await writePreview(ctx, workspaceId, { ...record, cleanupPending: true });
  await releasePreviewStack(ctx.process, stackNameFrom(workspaceId), record.dockerContext, record.dockerDaemonId);
  await releasePreviewScratch(workspaceId);
  for (const resource of record.resources) await ctx.resources.removed(previewResourceRef(ctx, workspaceId, resource));
  await forgetPreview(ctx, workspaceId);
  return true;
};

export const cleanupPreview = (ctx: ExtensionContextBase, workspaceId: string) =>
  runPreviewOperation(workspaceKey(workspaceId), () => releaseRegisteredPreview(ctx, workspaceId));

const linkPreviewResources = async (
  ctx: ExtensionContextBase,
  workspaceId: string,
  record: PreviewRecord,
  resources: PreviewResource[],
) => {
  const refs = resources.map((resource) => previewResourceRef(ctx, workspaceId, resource));
  const ids = new Set(refs.map(({ id }) => id));
  const obsolete = record.resources.filter((resource) => !ids.has(previewResourceRef(ctx, workspaceId, resource).id));
  await writePreview(ctx, workspaceId, { ...record, resources: [...resources, ...obsolete] });
  await ctx.resources.addAnchors(
    workspaceRef(ctx, workspaceId),
    refs.map((resource) => ({ ...resource, role: "result" })),
  );
  for (const resource of obsolete) await ctx.resources.removed(previewResourceRef(ctx, workspaceId, resource));
  if (obsolete.length) await writePreview(ctx, workspaceId, { ...record, resources });
};

export const openInIsolationCommand = defineCommand({
  id: "workspace.open-in-isolation",
  title: "Open workspace in isolation",
  cli: true,
  menus: [{ slot: workspaceSlots.headerOverflow, label: "Open in isolation", icon: "container" }],
  params: { workspaceId: params.text({ label: "Workspace ID" }) },
  async run(ctx, args) {
    const workspaceId = workspaceIdFrom(ctx, args);
    return runPreviewOperation(workspaceId, async () => {
      const workspace = await ctx.workspaces.get(workspaceId);
      const worktreePath = workspace?.rootPath?.trim() ?? workspace?.root_path?.trim();
      if (!worktreePath || workspace?.device) throw new Error("A local workspace folder is required.");
      const home = await ctx.workspaces.getDefault();
      const sources = [worktreePath, home?.rootPath ?? home?.root_path].filter((path): path is string => !!path);
      await requirePreviewScratchOutsideSources(sources);

      const { stdout: runnerHelp } = await ctx.process.runOrThrow({
        command: [...managedRunner, "--help"],
        cwd: worktreePath,
      });
      if (!runnerHelp.includes("PSTDIO_ISOLATED_BUILDER"))
        throw new Error("Update the workspace’s dev runner to a revision that supports managed preview storage.");

      let previous = await readPreview(ctx, workspaceId);
      if (previous?.cleanupPending) {
        await releaseRegisteredPreview(ctx, workspaceId);
        previous = undefined;
      }
      const record = previous ?? {
        ...(await getPreviewDockerTarget(ctx.process)),
        generation: crypto.randomUUID(),
        resources: [],
      };
      const stackName = stackNameFrom(workspaceId);
      await writePreview(ctx, workspaceId, record);

      let dashboardUrl: string;
      try {
        const path = await createPreviewScratch(workspaceId);
        await ensurePreviewBuilder(ctx.process, stackName, record);
        const result = await ctx.process.runOrThrow({
          command: [...managedRunner, "--name", stackName],
          cwd: worktreePath,
          env: {
            DOCKER_CONTEXT: record.dockerContext,
            COMPOSE_DISABLE_ENV_FILE: "1",
            PSTDIO_ISOLATED_SCRATCH: path,
            PSTDIO_ISOLATED_BUILDER: stackName,
            PSTDIO_ISOLATED_DOCKER_DAEMON: record.dockerDaemonId,
          },
        });
        dashboardUrl = dashboardUrlFrom(result.stdout);
        const resources = [
          ...(await inspectPreviewStack(ctx.process, stackName, record)),
          { kind: "scratch" as const, name: "preview" },
        ];
        await linkPreviewResources(ctx, workspaceId, record, resources);
      } catch (error) {
        try {
          await releaseRegisteredPreview(ctx, workspaceId);
        } catch (cleanupError) {
          ctx.logger.warn("Preview cleanup will be retried.", { workspaceId, error: String(cleanupError) });
        }
        throw error;
      }

      await ctx.process.spawnDetached({ command: browserOpenCommand(dashboardUrl), cwd: worktreePath });
      return { dashboardUrl, stackName, worktreePath };
    });
  },
});

export const stopIsolationCommand = defineCommand({
  id: "workspace.stop-isolation",
  title: "Stop workspace isolation",
  cli: true,
  menus: [{ slot: workspaceSlots.headerOverflow, label: "Stop isolation", icon: "square" }],
  params: { workspaceId: params.text({ label: "Workspace ID" }) },
  async run(ctx, args) {
    const workspaceId = workspaceIdFrom(ctx, args);
    return runPreviewOperation(workspaceId, async () => {
      const stackName = stackNameFrom(workspaceId);
      if (await releaseRegisteredPreview(ctx, workspaceId)) return { stackName };
      const workspace = await ctx.workspaces.get(workspaceId);
      const worktreePath = workspace?.rootPath?.trim() ?? workspace?.root_path?.trim();
      if (!worktreePath || workspace?.device) throw new Error("A local workspace folder is required.");
      await ctx.process.runOrThrow({
        command: [...legacyRunner, "--", "--name", stackName, "--down"],
        cwd: worktreePath,
      });
      return { stackName, worktreePath };
    });
  },
});

export const cleanupPreviewRun = defineCommand({
  id: "workspace.cleanup-preview",
  title: "Clean up a removed workspace preview",
  automation: true,
  params: { workspaceId: params.text({ required: true }), generation: params.text({ required: true }) },
  async run(ctx, { workspaceId, generation }) {
    await runPreviewOperation(workspaceKey(workspaceId), () => releaseRegisteredPreview(ctx, workspaceId, generation));
  },
});

const enqueuePreviewCleanup = async (ctx: ExtensionContextBase, workspaceId: string) => {
  const record = await readPreview(ctx, workspaceId);
  if (!record) return;
  const home = await ctx.workspaces.getDefault();
  // The removed worktree can no longer run processes. The automation runs from the project folder.
  await ctx.automation.enqueue({
    command: cleanupPreviewRun.ref,
    input: { workspaceId: home?.id, params: { workspaceId, generation: record.generation } },
    key: `isolated-preview-cleanup:${workspaceId}:${record.generation}`,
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

export const retryPreviewCleanup = defineCommand({
  id: "workspace.retry-preview-cleanup",
  title: "Clean up previews whose workspaces were removed",
  cli: true,
  async run(ctx) {
    const ids = await listPreviews(ctx);
    if (!ids.length) return;
    const active = new Set(
      (await ctx.workspaces.list())
        .filter((workspace) => !workspace.device && (workspace.rootPath || workspace.root_path))
        .map(({ id }) => id.toLowerCase()),
    );
    for (const id of ids) {
      try {
        await runPreviewOperation(id, async () => {
          if (!active.has(id) || (await readPreview(ctx, id))?.cleanupPending) await releaseRegisteredPreview(ctx, id);
        });
      } catch (error) {
        ctx.logger.warn("Could not clean up isolated preview.", { workspaceId: id, error: String(error) });
      }
    }
  },
});

export const retryPreviewCleanupSchedule = defineSchedule({
  id: "workspace.retry-preview-cleanup",
  title: "Clean up previews whose workspaces were removed",
  schedule: "*/10 * * * *",
  command: retryPreviewCleanup.ref,
});
