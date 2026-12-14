import { realpath } from "node:fs/promises";
import { join } from "node:path";
import { defineCommand, type ExtensionContextBase, params, workspaceSlots } from "@pstdio/sdk/extensions";
import {
  ensurePreviewBuilder,
  getPreviewDockerTarget,
  inspectPreviewStack,
  openExistingPreview,
  releasePreviewStack,
  runPreviewOperation,
} from "./isolation-cleanup";
import {
  createPreviewScratch,
  forgetPreview,
  initializeScratchRoot,
  legacyPreviewScratch,
  type PreviewRecord,
  type PreviewResource,
  previewResourceRef,
  readPreview,
  releaseLegacyPreviewScratch,
  releasePreviewScratch,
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

const localWorkspacePath = async (ctx: ExtensionContextBase, id: string) => {
  const workspace = await ctx.workspaces.get(id);
  if (workspace && !workspace.device) return workspace.rootPath?.trim() || workspace.root_path?.trim();
};

const managedRunnerFor = async (ctx: ExtensionContextBase, worktreePath: string) => {
  const supportsStorage = async (runner: string[]) => {
    const help = await ctx.process.run({ command: [...runner, "--help"], cwd: worktreePath });
    return help.exitCode === 0 && help.stdout.includes("PSTDIO_ISOLATED_BUILDER");
  };
  if (await supportsStorage(managedRunner)) return managedRunner;
  const home = await ctx.workspaces.getDefault();
  const root = home?.rootPath || home?.root_path;
  if (!root || root === worktreePath) return;
  const projectRunner = ["bun", "--no-env-file", join(root, "scripts", "dev", "dev-isolated.ts")];
  if (await supportsStorage(projectRunner)) return projectRunner;
};

export const releaseRegisteredPreview = async (
  ctx: ExtensionContextBase,
  workspaceId: string,
  generation?: string,
): Promise<boolean> => {
  const record = await readPreview(ctx, workspaceId);
  if (!record || (generation && record.generation !== generation)) return false;
  if (record.state !== "cleanup-pending") await writePreview(ctx, workspaceId, { ...record, state: "cleanup-pending" });
  const stackName = stackNameFrom(workspaceId);
  const registeredVolumes = record.resources.filter(({ kind }) => kind === "volume").map(({ name }) => name);
  await releasePreviewStack(
    ctx.process,
    stackName,
    record.dockerContext,
    record.dockerDaemonId,
    record.ownsBuilder,
    registeredVolumes,
  );
  if (!record.legacyScratch) await releasePreviewScratch(record.scratchRoot, workspaceId);
  const legacyRoot = record.legacyScratch ? record.scratchRoot : record.legacyScratchRoot;
  if (legacyRoot) await releaseLegacyPreviewScratch(legacyRoot, stackName);
  for (const resource of record.resources) await ctx.resources.removed(previewResourceRef(ctx, workspaceId, resource));
  await forgetPreview(ctx, workspaceId);
  return true;
};

export const cleanupPreview = (ctx: ExtensionContextBase, workspaceId: string, generation: string) =>
  runPreviewOperation(workspaceKey(workspaceId), () => releaseRegisteredPreview(ctx, workspaceId, generation));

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
  await writePreview(ctx, workspaceId, { ...record, resources, state: "active" });
};

const managedScratchRoot = async (ctx: ExtensionContextBase, worktreePath: string) => {
  const home = await ctx.workspaces.getDefault();
  return initializeScratchRoot([worktreePath, home?.rootPath || home?.root_path || worktreePath]);
};

const preparePreview = async (ctx: ExtensionContextBase, workspaceId: string, worktreePath: string) => {
  const previous = await readPreview(ctx, workspaceId);
  if (previous?.state === "active") return previous;
  if (previous) await releaseRegisteredPreview(ctx, workspaceId);

  const target = await getPreviewDockerTarget(ctx.process);
  const stackName = stackNameFrom(workspaceId);
  const existing = await inspectPreviewStack(ctx.process, stackName, target);
  const legacy =
    existing.some(({ kind }) => kind === "container") && !!(await legacyPreviewScratch(worktreePath, stackName));
  const record: PreviewRecord = {
    ...target,
    generation: crypto.randomUUID(),
    resources: existing,
    state: existing.length ? "active" : "starting",
    scratchRoot: legacy ? await realpath(worktreePath) : await managedScratchRoot(ctx, worktreePath),
    ...(legacy ? { legacyScratch: true } : {}),
  };
  await writePreview(ctx, workspaceId, record);
  return record;
};

const launchManagedPreview = async (
  ctx: ExtensionContextBase,
  runner: string[],
  worktreePath: string,
  workspaceId: string,
  stackName: string,
  record: PreviewRecord,
) => {
  const path = await createPreviewScratch(record.scratchRoot, workspaceId);
  await ensurePreviewBuilder(ctx.process, stackName, record);
  if (!record.ownsBuilder) {
    record.ownsBuilder = true;
    await writePreview(ctx, workspaceId, record);
  }
  const result = await ctx.process.runOrThrow({
    command: [...runner, "--name", stackName],
    cwd: worktreePath,
    env: {
      DOCKER_CONTEXT: record.dockerContext,
      COMPOSE_DISABLE_ENV_FILE: "1",
      PSTDIO_ISOLATED_SCRATCH: path,
      PSTDIO_ISOLATED_BUILDER: stackName,
      PSTDIO_ISOLATED_DOCKER_DAEMON: record.dockerDaemonId,
      PSTDIO_ISOLATED_WORKTREE: worktreePath,
    },
  });
  return dashboardUrlFrom(result.stdout);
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
      const worktreePath = await localWorkspacePath(ctx, workspaceId);
      if (!worktreePath) throw new Error("A local workspace folder is required.");

      let record = await preparePreview(ctx, workspaceId, worktreePath);
      const stackName = stackNameFrom(workspaceId);

      let dashboardUrl: string;
      try {
        // Reopening never lets a new Compose launch replace a preview with live data.
        const existing = await openExistingPreview(ctx.process, stackName, record, ctx.signal);
        if (existing) {
          dashboardUrl = existing;
        } else {
          const runner = await managedRunnerFor(ctx, worktreePath);
          if (!runner)
            throw new Error("Update the workspace’s dev runner to a revision that supports managed preview storage.");
          if (record.legacyScratch) {
            record = {
              ...record,
              legacyScratch: undefined,
              legacyScratchRoot: record.scratchRoot,
              scratchRoot: await managedScratchRoot(ctx, worktreePath),
            };
            await writePreview(ctx, workspaceId, record);
          }
          dashboardUrl = await launchManagedPreview(ctx, runner, worktreePath, workspaceId, stackName, record);
        }
        const resources: PreviewResource[] = await inspectPreviewStack(ctx.process, stackName, record);
        if (
          !existing ||
          record.legacyScratch ||
          record.legacyScratchRoot ||
          record.resources.some(({ kind }) => kind === "scratch")
        )
          resources.push({ kind: "scratch", name: "preview" });
        await linkPreviewResources(ctx, workspaceId, record, resources);
      } catch (error) {
        if (record.state === "starting") {
          try {
            await releaseRegisteredPreview(ctx, workspaceId);
          } catch (cleanupError) {
            ctx.logger.warn("Preview cleanup will be retried.", { workspaceId, error: String(cleanupError) });
          }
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
      const worktreePath = await localWorkspacePath(ctx, workspaceId);
      if (!worktreePath) throw new Error("A local workspace folder is required.");
      await ctx.process.runOrThrow({
        command: [...legacyRunner, "--", "--name", stackName, "--down"],
        cwd: worktreePath,
      });
      return { stackName, worktreePath };
    });
  },
});
