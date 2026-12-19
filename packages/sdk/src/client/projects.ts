import type {
  BindEnvironmentInput,
  ChooseProjectFolderInput,
  CreateProjectInput,
  EnvironmentBinding,
  InitialWorkspaceRequest,
  Page,
  PageQuery,
  ProjectComposition,
  ProjectCompositionInput,
  ProjectCreateRequest,
  ProjectDetails,
  ProjectFolder,
  ProjectFolderRecoveryStatus,
  ProjectFolderSource,
  ProjectFolderSourceRef,
  ProjectRecoveryPoint,
  ProjectUpdateRequest,
  RestoreProjectFolderInput,
  RestoreProjectInput,
  RestoreProjectResult,
  UpdateProjectInput,
} from "pstdio-api-contracts";
import type {
  ExtensionWorkspace,
  LinkedResourceResolution,
  ResourceRef,
  ResourceResolution,
} from "pstdio-api-contracts/extension-kernel";
import type { Project, Workspace } from "../resources";
import { pageQuery } from "./page-query";
import type { RequestFn } from "./request";

export type ProjectClient = {
  resolveResourceOpenings<Web extends boolean = false>(
    projectId: string,
    resources: ResourceRef[],
    options?: { signal?: AbortSignal; desktopSourceId?: string; includeWeb?: Web },
  ): Promise<Web extends true ? LinkedResourceResolution[] : ResourceResolution[]>;
  /** The project's editable default page and resource openers. */
  composition(projectId: string): Promise<ProjectComposition>;
  /** Replace composition choices. Enabling tools never overwrites an explicit configuration. */
  setComposition(projectId: string, input: ProjectCompositionInput): Promise<ProjectComposition>;
  /** Lists this device's recovery points for a cloud project, with their capture times. */
  recoveryPoints(projectId: string): Promise<ProjectRecoveryPoint[]>;
  /** Restores the project, or one extension, to a listed recovery point. The restore syncs like any edit. */
  restore(projectId: string, input: RestoreProjectInput): Promise<RestoreProjectResult>;
  query(input?: PageQuery): Promise<Page<Project & ProjectDetails>>;
  /** @deprecated Use query to read one bounded page. */
  list(): Promise<Project[]>;
  get(projectId: string, options?: { signal?: AbortSignal }): Promise<Project & ProjectDetails>;
  create(
    input: ProjectCreateRequest | CreateProjectInput,
    options?: { signal?: AbortSignal },
  ): Promise<Project & ProjectDetails>;
  bindEnvironment(
    workbenchId: string,
    input: BindEnvironmentInput,
  ): Promise<EnvironmentBinding & { workspace: Workspace & ExtensionWorkspace }>;
  attachInitialWorkspace(
    projectId: string,
    input: InitialWorkspaceRequest | CreateProjectInput["initial_workspace"],
  ): Promise<Workspace & ExtensionWorkspace>;
  /** Where the project's files are on this device, and the git remote a device without a folder can clone. */
  folder(projectId: string): Promise<ProjectFolder>;
  /** Prepares a local project folder and restores downloaded artifacts. Existing bindings are preserved. */
  open(projectId: string): Promise<Workspace & ExtensionWorkspace>;
  /** Gives a project without a folder on this device its folder, by cloning its git remote or using a checkout. */
  chooseFolder(projectId: string, input: ChooseProjectFolderInput): Promise<Workspace & ExtensionWorkspace>;
  /** @deprecated Folder copies were removed. Always rejects. */
  folderSources(projectId: string): Promise<ProjectFolderSource[]>;
  /** @deprecated Folder copies were removed. Always rejects. */
  folderRecovery(projectId: string): Promise<ProjectFolderRecoveryStatus>;
  /** @deprecated Folder copies were removed. Always rejects. */
  captureFolder(projectId: string): Promise<ProjectFolderRecoveryStatus>;
  /** @deprecated Folder copies were removed. Always rejects. */
  downloadFolder(projectId: string, source: ProjectFolderSourceRef): Promise<ProjectFolderRecoveryStatus>;
  /** @deprecated Folder copies were removed. Always rejects. */
  restoreFolder(projectId: string, input: RestoreProjectFolderInput): Promise<ProjectFolderRecoveryStatus>;
  /** @deprecated Folder copies were removed. Always rejects. */
  cancelFolderRecovery(projectId: string): Promise<ProjectFolderRecoveryStatus>;
  retrySetup(projectId: string, options?: { signal?: AbortSignal }): Promise<Workspace & ExtensionWorkspace>;
  update(
    projectId: string,
    input: ProjectUpdateRequest | UpdateProjectInput,
    options?: { signal?: AbortSignal },
  ): Promise<Project & ProjectDetails>;
  delete(projectId: string): Promise<void>;
};

const folderCopiesRemoved = async (): Promise<never> => {
  throw new Error("Folder copies were removed from Prompt Studio Cloud.");
};

export const createProjectClient = (request: RequestFn): ProjectClient => ({
  resolveResourceOpenings: (projectId, resources, options) =>
    request(`/v1/projects/${encodeURIComponent(projectId)}/resource-openings`, {
      method: "POST",
      body: {
        resources,
        ...(options?.includeWeb ? { includeWeb: true } : {}),
        ...(options?.desktopSourceId ? { desktopSourceId: options.desktopSourceId } : {}),
      },
      signal: options?.signal,
    }),
  composition: (projectId) => request(`/v1/projects/${encodeURIComponent(projectId)}/composition`),
  setComposition: (projectId, input) =>
    request(`/v1/projects/${encodeURIComponent(projectId)}/composition`, { method: "PUT", body: input }),
  recoveryPoints: (projectId) => request(`/v1/projects/${encodeURIComponent(projectId)}/recovery-points`),
  restore: (projectId, input) =>
    request(`/v1/projects/${encodeURIComponent(projectId)}/restore`, { method: "POST", body: input }),
  query: (input) => request(`/v1/projects/query${pageQuery(input)}`),
  list: () => request("/v1/projects"),
  get: (projectId, options) => request(`/v1/projects/${projectId}`, { signal: options?.signal }),
  create: (input, options) => request("/v1/projects", { method: "POST", body: input, signal: options?.signal }),
  bindEnvironment: (workbenchId, input) =>
    request(`/v1/projects/${encodeURIComponent(workbenchId)}/environment-binding`, { method: "PUT", body: input }),
  attachInitialWorkspace: (projectId, input) =>
    request(`/v1/projects/${encodeURIComponent(projectId)}/initial-workspace`, { method: "POST", body: input }),
  folder: (projectId) => request(`/v1/projects/${encodeURIComponent(projectId)}/folder`),
  open: (projectId) => request(`/v1/projects/${encodeURIComponent(projectId)}/open`, { method: "POST" }),
  chooseFolder: (projectId, input) =>
    request(`/v1/projects/${encodeURIComponent(projectId)}/folder`, { method: "POST", body: input }),
  folderSources: folderCopiesRemoved,
  folderRecovery: folderCopiesRemoved,
  captureFolder: folderCopiesRemoved,
  downloadFolder: folderCopiesRemoved,
  restoreFolder: folderCopiesRemoved,
  cancelFolderRecovery: folderCopiesRemoved,
  retrySetup: (projectId, options) =>
    request(`/v1/projects/${projectId}/retry-setup`, { method: "POST", signal: options?.signal }),
  update: (projectId, input, options) =>
    request(`/v1/projects/${projectId}`, { method: "PATCH", body: input, signal: options?.signal }),
  delete: (projectId) => request(`/v1/projects/${projectId}`, { method: "DELETE" }),
});
