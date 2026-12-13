import { join } from "node:path";
import { createRoute, z } from "@hono/zod-openapi";
import { apiLogger } from "../../../lib/logger";
import { cloudMembershipUnverified } from "../../../services/account/account-status";
import type { AppRouteHandler } from "../../../types";
import { resolvePstdioHome } from "../../extensions/install-extension-source";
import { removeProjectAfterProvisioning } from "../../workspaces/provision-coordinator";
import { cleanupProjectArtifacts } from "../cleanup-project";
import type { ProjectsRouteDeps } from "../deps";
import { notFoundResponseSchema } from "../dto";
import { withFolderCreation } from "../project-folder";

export const removeProjectRoute = createRoute({
  method: "delete",
  path: "/projects/{id}",
  description: "Delete project data and provider-owned resources. Preserve user-selected folders.",
  tags: ["Projects"],
  request: {
    query: z.object({}).strict(),
    params: z
      .object({
        id: z.string().openapi({ description: "Project ID" }),
      })
      .strict(),
  },
  responses: {
    204: {
      description: "Project deleted.",
    },
    404: {
      description: "Project not found.",
      content: { "application/json": { schema: notFoundResponseSchema } },
    },
    409: {
      description: "The project syncs with the account. Make it local first.",
      content: { "application/json": { schema: notFoundResponseSchema } },
    },
  },
});

const refreshCloudBeforeDeletion = async (refresh: () => Promise<void>) => {
  const timeout = Promise.withResolvers<boolean>();
  // A stalled manager must not outlive the host's HTTP response window.
  const timer = setTimeout(() => timeout.resolve(false), 3_000);
  try {
    return await Promise.race([refresh().then(() => true), timeout.promise]);
  } finally {
    clearTimeout(timer);
  }
};

const projectDeletionConflict = async (service: ProjectsRouteDeps["accountService"], id: string) => {
  const refreshed = await refreshCloudBeforeDeletion(service.refresh);
  const account = await service.status();
  if (account.cloudProjects.includes(id) || account.teamProjects?.[id])
    return "This project syncs with your Cloud account. Make it local in Cloud settings before deleting it.";

  const teamAccountId = account.teamProjectOwners?.[id];
  if (teamAccountId && !(await service.catalogProjects(teamAccountId)).membershipKnown)
    return "Connect to the owning Cloud team to check this project's copy before deleting it.";

  if ((!refreshed || cloudMembershipUnverified(account)) && !(await service.localProjectIds()).includes(id))
    return "Connect to Cloud so this device can check whether this project syncs.";
};

const retireProjectWork = async (deps: ProjectsRouteDeps, id: string) => {
  const work = deps.projectService.work;
  const results = await Promise.allSettled(
    [() => deps.automationService.cancelProjectRuns(id), () => work.closeResources(id), () => work.drain(id)].map(
      (run) => Promise.resolve().then(run),
    ),
  );
  // An admitted open can install its room after suspension, so withdraw only after that work joins.
  const native = await Promise.allSettled([Promise.resolve().then(() => deps.nativeDocuments.withdrawProject(id))]);
  const failures = [...results, ...native].filter((result) => result.status === "rejected");
  if (failures.length === 1) throw failures[0]!.reason;
  if (failures.length)
    throw new AggregateError(
      failures.map((result) => result.reason),
      "Project work cleanup failed",
    );
};

const deleteProjectData = async (deps: ProjectsRouteDeps, id: string, folder?: string | null) => {
  const work = deps.projectService.work;
  const remove = async (prepareInstructionRemoval?: () => Promise<() => Promise<void>>) => {
    await cleanupProjectArtifacts(deps, id, {
      removeProjectStorage: deps.fileService.removeProjectStorage,
    });
    const removeSecrets = await deps.extensionConnectionService.prepareProjectRemoval(id);
    const finishInstructionRemoval = await prepareInstructionRemoval?.();
    await deps.projectService.delete(id);
    await finishInstructionRemoval?.();
    return removeSecrets;
  };
  const removeConnectionSecrets = await deps.accountService.privateData.withProjectRemoval(id, () =>
    removeProjectAfterProvisioning(deps, id, async () => {
      work.suspend(id);
      try {
        // Admitted commands may still need the instruction serializer while joining.
        await retireProjectWork(deps, id);
        return await (deps.sessionInstructionFiles
          ? deps.sessionInstructionFiles.withProjectRemoval(id, remove)
          : remove());
      } finally {
        work.release(id);
      }
    }),
  );
  if (!removeConnectionSecrets) return false;
  await deps.accountService
    .forgetLocalProject(id)
    .catch((error) =>
      apiLogger.warn({ error, projectId: id }, "Could not clear local project ownership after deletion"),
    );
  // The project's own extensions were installed from its folder. Without an instance they would
  // stay installed, watched and rebuilt for every later project in this runtime. A project in the
  // home folder shares that folder with the user's installed extensions, which it does not own.
  const folderExtensions = folder ? join(folder, ".pstdio", "extensions") : null;
  if (folderExtensions && folderExtensions !== join(resolvePstdioHome({ env: process.env }), "extensions")) {
    try {
      await deps.extensionService.removeUnusedFolderSources(folderExtensions);
    } catch (error) {
      apiLogger.error(
        { err: error, event: "extension.project_source_cleanup.failed", projectId: id },
        "Extensions from the deleted project's folder stay installed",
      );
    }
  }
  try {
    await removeConnectionSecrets();
  } catch (error) {
    apiLogger.error(
      { err: error, event: "extension.project_secret_cleanup.deferred", projectId: id },
      "Project connection secret cleanup will retry at startup",
    );
  }
  return true;
};

const privateDataConflict = "Remove this project's private data in the owner dashboard before deleting the project.";

export const removeProjectHandler = (deps: ProjectsRouteDeps): AppRouteHandler<typeof removeProjectRoute> => {
  return async (c) => {
    const { id } = c.req.valid("param");

    const project = await deps.projectService.get(id);
    if (!project) {
      return c.json({ error: "Project not found" }, 404);
    }

    const home = await deps.workspaceService.getDefault(id);
    return withFolderCreation(home?.root_path ?? null, () =>
      deps.accountService.withProjectMembership(id, async () => {
        if (!(await deps.projectService.get(id))) return c.json({ error: "Project not found" }, 404);

        const conflict = await projectDeletionConflict(deps.accountService, id);
        if (conflict) return c.json({ error: conflict }, 409);

        if (!(await deleteProjectData(deps, id, home?.root_path))) return c.json({ error: privateDataConflict }, 409);
        return c.body(null, 204);
      }),
    );
  };
};
