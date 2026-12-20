import type { CreateProjectInput } from "pstdio-api-contracts";
import { rootProviderId } from "../workspaces/workspace-provider-identity";
import type { ProjectsRouteDeps } from "./deps";

const creations = new Map<string, Promise<unknown>>();
export const withFolderCreation = async <T>(path: string | null, create: () => Promise<T>) => {
  if (!path) return create();
  const previous = creations.get(path) ?? Promise.resolve();
  const pending = previous.catch(() => undefined).then(create);
  creations.set(path, pending);
  try {
    return await pending;
  } finally {
    if (creations.get(path) === pending) creations.delete(path);
  }
};

type WorkspaceService = ProjectsRouteDeps["workspaceService"];
type Folder = NonNullable<Awaited<ReturnType<WorkspaceService["getDefault"]>>>;
const setups = new WeakMap<WorkspaceService, Map<string, Promise<Folder>>>();

// The workspace queue serializes setup. A concurrent Open must join the foreground
// operation even after provisioning has released the session gate.
export const pendingFolderSetup = (service: WorkspaceService, id: string) => setups.get(service)?.get(id);

export const trackFolderSetup = async (service: WorkspaceService, id: string, setup: Promise<Folder>) => {
  const running = setups.get(service) ?? new Map<string, Promise<Folder>>();
  setups.set(service, running);
  running.set(id, setup);
  try {
    return await setup;
  } finally {
    if (running.get(id) === setup) running.delete(id);
  }
};

// Only previously prepared folders can release sessions before checking extension files.
export const restoreBeforeProvisioning = (workspace: Folder) =>
  workspace.provider_id !== rootProviderId ||
  Boolean(workspace.setup_error || workspace.provider_params_json.initialFileRestorePending);

export const finishInitialRestore = async (service: WorkspaceService, id: string) => {
  const current = await service.get(id);
  if (!current) return;
  const { initialFileRestorePending: _pending, ...params } = current.provider_params_json;
  await service.updateProviderProjection(id, { provider_params_json: params });
};

// Stored root bindings also carry setup state. Only the path is a provider input.
export const folderProviderParams = (initial: CreateProjectInput["initial_workspace"], retry: boolean) =>
  retry && initial.provider_id === rootProviderId ? { path: initial.params.path } : initial.params;
