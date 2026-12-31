import { createRoute, z } from "@hono/zod-openapi";
import type { ExtensionSetupWarning } from "pst-api-contracts";
import { apiLogger } from "../../../lib/logger";
import { traceSetupPhase } from "../../../lib/setup-phase";
import { AccountRequestError } from "../../../services/account/native-account";
import type { AppRouteHandler } from "../../../types";
import { applyProjectHarnessSelection } from "../../harnesses/apply-harness-selection";
import { ensureWorkspaceConfig } from "../../workspaces/workspace-config";
import { InvalidWorkspaceParamsError } from "../../workspaces/workspace-provider-params";
import type { ProjectsRouteDeps } from "../deps";
import { createProjectBodySchema, projectResponseSchema, toProjectResponse } from "../dto";
import {
  prepareDefaultProjectExtensions,
  recordNewProjectExtensionDefaults,
  retryProjectExtensions,
  setupProjectExtensions,
} from "../project-extension-setup";
import {
  initializeProjectWorkspace,
  projectWorkspaceNeedsSetup,
  resolveInitialWorkspace,
  withFolderCreation,
} from "../project-folder";

export const createProjectRoute = createRoute({
  method: "post",
  path: "/projects",
  description: "Create a new project.",
  tags: ["Projects"],
  request: {
    query: z.object({}).strict(),
    body: {
      content: { "application/json": { schema: createProjectBodySchema } },
    },
  },
  responses: {
    200: {
      description: "Existing project opened.",
      content: { "application/json": { schema: projectResponseSchema } },
    },
    400: {
      description: "Invalid project folder.",
      content: { "application/json": { schema: z.object({ error: z.string() }) } },
    },
    503: {
      description: "The application is shutting down.",
      content: { "application/json": { schema: z.object({ error: z.string() }) } },
    },
    201: {
      description: "Project created. An early response can indicate that workspace setup is still pending.",
      content: {
        "application/json": { schema: projectResponseSchema.extend({ setupPending: z.boolean().optional() }) },
      },
    },
  },
});

const openExistingProject = async (
  deps: ProjectsRouteDeps,
  initial: Awaited<ReturnType<typeof resolveInitialWorkspace>>,
) => {
  if (!initial.path) return null;
  const owner = await deps.workspaceService.findByPath(initial.path);
  if (!owner) return null;
  const project = await deps.projectService.get(owner.project_id);
  if (!project) return null;
  let extensionWarnings: ExtensionSetupWarning[] = [];
  // Opening a worktree folder opens its project; only the project folder has setup to repair.
  if (owner.is_default) {
    if (projectWorkspaceNeedsSetup(owner))
      await initializeProjectWorkspace(
        deps,
        project.id,
        initial.initial,
        async () => {
          extensionWarnings = await retryProjectExtensions(deps, project.id);
          return extensionWarnings;
        },
        { onlyWhenNeeded: true },
      );
    else if (owner.root_path) {
      try {
        await ensureWorkspaceConfig(owner.root_path, owner.root_path, owner.id, project.id, deps);
      } catch (error) {
        await deps.workspaceService.setSetupError(owner.id, error instanceof Error ? error.message : String(error));
      }
    }
  }
  const response = toProjectResponse(project);
  return extensionWarnings.length
    ? { ...response, extension_warnings: extensionWarnings, extensionWarnings }
    : response;
};

const openExistingForTeam = async (
  deps: ProjectsRouteDeps,
  context: Parameters<AppRouteHandler<typeof createProjectRoute>>[0],
  existing: NonNullable<Awaited<ReturnType<typeof openExistingProject>>>,
  teamAccountId?: string,
  team?: Awaited<ReturnType<ProjectsRouteDeps["accountService"]["prepareTeamProject"]>>,
) => {
  if (await team?.matches(existing.id)) await team?.sync(existing.id);
  else if (await team?.inAnotherTeam(existing.id))
    throw new AccountRequestError(
      "This folder's project already belongs to another team. Choose a different folder, or move the project instead.",
    );
  else if (team) await deps.accountService.moveProject(existing.id, teamAccountId);
  return context.json({ ...existing, created: false }, 200);
};

const needsFirstInstall = async (deps: ProjectsRouteDeps) => {
  // A downloaded project can be visible before this device prepares any tools.
  for (const { id } of (await deps.projectService.list()).reverse()) {
    const home = await deps.workspaceService.getDefault(id);
    if (!home?.provider_params_json.backgroundTools) return false;
    if (!home.provider_params_json.toolSetupPending && !home.provider_params_json.toolSetupError) return false;
  }
  return true;
};

const createProjectInFolder = async (
  deps: ProjectsRouteDeps,
  context: Parameters<AppRouteHandler<typeof createProjectRoute>>[0],
  input: ReturnType<typeof createProjectBodySchema.parse>,
  initial: Awaited<ReturnType<typeof resolveInitialWorkspace>>,
  team?: Awaited<ReturnType<ProjectsRouteDeps["accountService"]["prepareTeamProject"]>>,
  onSetupAvailable?: (project: ReturnType<typeof toProjectResponse>) => void,
) => {
  const preparationWarnings = (await needsFirstInstall(deps)) ? await prepareDefaultProjectExtensions(deps) : [];
  let extensionWarnings: ExtensionSetupWarning[] = preparationWarnings;
  const id = crypto.randomUUID();
  if (team) await team.reserve(id);
  else await deps.accountService.registerLocalProject(id);
  const project = await deps.projectService
    .create({ id, name: initial.name }, async (project, publishProject) => {
      await recordNewProjectExtensionDefaults(deps, project.id);
      await deps.projectInfoService.write(project.id, { dataOwnerInventoryComplete: true });
      // Required tools need the team grant before setup; the local project must exist before publishing it.
      await team?.sync(project.id);
      await initializeProjectWorkspace(
        deps,
        project.id,
        initial.initial,
        async () => {
          extensionWarnings = [...preparationWarnings, ...(await setupProjectExtensions(deps, project.id, false))];
          if (input.agents)
            await applyProjectHarnessSelection(deps, { projectId: project.id, selectedHarnessIds: input.agents });
          return extensionWarnings;
        },
        {
          onSetupAvailable:
            onSetupAvailable &&
            (() => {
              publishProject();
              onSetupAvailable(toProjectResponse(project));
            }),
        },
      );
    })
    .catch(async (error) => {
      if (!team)
        await deps.accountService
          .forgetLocalProject(id)
          .catch((cleanupError) =>
            apiLogger.warn(
              { error: cleanupError, projectId: id },
              "Could not clear local ownership after creation failed",
            ),
          );
      throw error;
    });
  const response = { ...toProjectResponse(project), created: true };
  return context.json(
    extensionWarnings.length ? { ...response, extension_warnings: extensionWarnings, extensionWarnings } : response,
    201,
  );
};

const openOrCreateProject = async (
  deps: ProjectsRouteDeps,
  context: Parameters<AppRouteHandler<typeof createProjectRoute>>[0],
  input: ReturnType<typeof createProjectBodySchema.parse>,
  initial: Awaited<ReturnType<typeof resolveInitialWorkspace>>,
  onSetupAvailable?: (project: ReturnType<typeof toProjectResponse>) => void,
) => {
  if (input.teamAccountId && !initial.path)
    return context.json({ error: "Choose a local folder for the team project" }, 400);
  const team = input.teamAccountId ? await deps.accountService.prepareTeamProject(input.teamAccountId) : undefined;
  return await withFolderCreation(initial.path, async () => {
    const existing = await openExistingProject(deps, initial);
    if (existing) return openExistingForTeam(deps, context, existing, input.teamAccountId, team);
    return createProjectInFolder(deps, context, input, initial, team, onSetupAvailable);
  });
};

const openProjectWithEarlyReceipt = async (
  deps: ProjectsRouteDeps,
  context: Parameters<AppRouteHandler<typeof createProjectRoute>>[0],
  input: ReturnType<typeof createProjectBodySchema.parse>,
  initial: Awaited<ReturnType<typeof resolveInitialWorkspace>>,
) => {
  const available = Promise.withResolvers<ReturnType<typeof toProjectResponse>>();
  // Keep the folder lock and project work lease until initialization finishes.
  const opening = deps.projectService.trackSetup(() =>
    openOrCreateProject(deps, context, input, initial, available.resolve),
  );
  if (!opening) return context.json({ error: "Prompt Studio is shutting down." }, 503);
  return Promise.race([
    opening,
    available.promise.then((project) => context.json({ ...project, created: true, setupPending: true }, 201)),
  ]);
};

export const createProjectHandler = (deps: ProjectsRouteDeps): AppRouteHandler<typeof createProjectRoute> => {
  return (c) =>
    traceSetupPhase("project.create", {}, async () => {
      const input = c.req.valid("json");
      let initial: Awaited<ReturnType<typeof resolveInitialWorkspace>>;
      try {
        initial = await resolveInitialWorkspace(input);
      } catch (error) {
        return c.json({ error: error instanceof Error ? error.message : String(error) }, 400);
      }
      try {
        if (initial.path && !input.teamAccountId && c.req.header("prefer") === "respond-async")
          return await openProjectWithEarlyReceipt(deps, c, input, initial);
        return await openOrCreateProject(deps, c, input, initial);
      } catch (error) {
        if (error instanceof InvalidWorkspaceParamsError || error instanceof AccountRequestError)
          return c.json({ error: error.message }, 400);
        throw error;
      }
    });
};
