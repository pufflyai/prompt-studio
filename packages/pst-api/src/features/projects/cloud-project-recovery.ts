import { apiLogger } from "../../lib/logger";
import { readCloudProjectInfo } from "../../services/relay/cloud-project-info";
import { legacyProjectInfo } from "../../services/relay/legacy-project-info";
import type { RelayWorkbench } from "../../services/relay/runtime";
import { inProjectWorkspaceQueue } from "../workspaces/provision-coordinator";
import type { ProjectsRouteDeps } from "./deps";
import { recordNewProjectExtensionDefaults } from "./project-extension-setup";

const RECOVERY_TIMEOUT_MS = 30_000;

export const ensureRecoveredWorkspace = (deps: ProjectsRouteDeps, projectId: string) =>
  deps.workspaceService.ensureDefault({
    project_id: projectId,
    name: "Project folder",
    // The device may sign out or the project may become local before its first open.
    provider_params_json: { backgroundTools: true, toolSetupPending: true },
  });

/**
 * Creates a cloud project of the account on a device that does not have it yet. Its data needs no
 * folder, so discovery starts without one. Opening the project prepares its local folder.
 */
export const recoverCloudProject = async (
  deps: ProjectsRouteDeps,
  connection: RelayWorkbench,
  signal: AbortSignal,
  created?: () => void,
) => {
  const discovery = await readCloudProjectInfo(
    connection,
    AbortSignal.any([signal, AbortSignal.timeout(RECOVERY_TIMEOUT_MS)]),
    deps.extensionApiMode,
  );
  const { info } = discovery;
  if (!info.name) {
    // A device that has the project publishes its info after its next full sync.
    apiLogger.info(
      { event: "account.cloud_project.info_pending", projectId: connection.workbenchId },
      "Cloud project waits for its info",
    );
    return;
  }
  signal.throwIfAborted();
  await deps.accountService.recordCloudDiscovery(connection, info.name);
  await createRecoveredProject(deps, { id: connection.workbenchId, name: info.name }, discovery, signal);
  created?.();
};

// Project queries can see the row before its default workspace exists. Queue the local
// creation with first folder attachment so that it always sees the pending tool setup.
export const createRecoveredProject = (
  deps: ProjectsRouteDeps,
  input: { id: string; name: string },
  discovery: Awaited<ReturnType<typeof readCloudProjectInfo>>,
  signal: AbortSignal,
) =>
  inProjectWorkspaceQueue(deps, input.id, async () => {
    signal.throwIfAborted();
    await deps.projectService.create(input, async (project) => {
      await recordNewProjectExtensionDefaults(deps, project.id);
      // Keep the downloaded history, so a rename here before the first full sync builds on it.
      if (discovery.storage === "legacy") await legacyProjectInfo(deps).merge(project.id, discovery.state);
      else {
        if (!deps.recordsService) throw new Error("Records project bootstrap is unavailable");
        await discovery.initialize(deps.recordsService, signal);
      }
      await ensureRecoveredWorkspace(deps, project.id);
      signal.throwIfAborted();
    });
  });
