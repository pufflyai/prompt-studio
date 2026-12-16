import type {
  ListWorkspaceFilesInput,
  MergeWorkspaceInput,
  MergeWorkspaceResponse,
  Page,
  PageQuery,
  RemoveWorktreeResponse,
  RenameWorkspaceInput,
  WorkspaceFileContent,
  WorkspaceFileEntry,
  WorkspaceFilesResponse,
  WorkspaceProviderDescriptor,
  WorkspaceQuery,
  WorkspaceResolvedEntry,
  WriteWorkspaceFileInput,
} from "pstdio-api-contracts";
import type { ExtensionWorkspace, ExtensionWorkspaceCreateInput } from "pstdio-api-contracts/extension-kernel";
import type { Workspace, WorkspaceListItem } from "../resources";
import { pageQuery } from "./page-query";
import type { RequestFn } from "./request";
import type { createSessionStreamTransport } from "./session-stream";
import { type WorkspaceDiffWatchInput, watchWorkspaceDiff, watchWorkspaceFiles } from "./workspace-diff-stream";
import { createWorkspaceDiffClient } from "./workspace-diffs";

export type WorkspaceClient = ReturnType<typeof createWorkspaceDiffClient> & {
  /** Observe external file and Git changes while a local diff is presented. */
  watchDiff(workspaceId: string, input: WorkspaceDiffWatchInput): Promise<void>;
  /** Observe external changes while a local file explorer is presented. */
  watchFiles(workspaceId: string, input: WorkspaceDiffWatchInput): Promise<void>;
  /** Resolve a protected existing local entry for platform integrations. */
  resolveEntry(workspaceId: string, path: string): Promise<WorkspaceResolvedEntry>;
  queryProviders(
    projectId: string,
    input?: PageQuery,
    options?: { signal?: AbortSignal },
  ): Promise<Page<WorkspaceProviderDescriptor>>;
  query(
    projectId: string,
    input?: WorkspaceQuery,
    options?: { signal?: AbortSignal },
  ): Promise<Page<WorkspaceListItem & ExtensionWorkspace>>;
  getByShorthand(projectId: string, shorthand: string): Promise<Workspace & ExtensionWorkspace>;
  create(
    projectId: string,
    input: Omit<ExtensionWorkspaceCreateInput, "projectId"> & { deviceId?: string },
  ): Promise<Workspace & ExtensionWorkspace>;
  rename(workspaceId: string, input: RenameWorkspaceInput): Promise<Workspace & ExtensionWorkspace>;
  merge(workspaceId: string, input?: MergeWorkspaceInput): Promise<MergeWorkspaceResponse>;
  listFiles(
    workspaceId: string,
    input?: ListWorkspaceFilesInput,
    options?: { signal?: AbortSignal },
  ): Promise<WorkspaceFilesResponse>;
  createDirectory(workspaceId: string, path: string): Promise<WorkspaceFileEntry>;
  createFile(workspaceId: string, path: string, input: WriteWorkspaceFileInput): Promise<WorkspaceFileContent>;
  readFile(workspaceId: string, path: string, options?: { signal?: AbortSignal }): Promise<WorkspaceFileContent>;
  writeFile(workspaceId: string, path: string, input: WriteWorkspaceFileInput): Promise<WorkspaceFileContent>;
  moveEntry(workspaceId: string, path: string, destinationPath: string): Promise<void>;
  deleteEntry(workspaceId: string, path: string): Promise<void>;
  removeWorktree(workspaceId: string): Promise<RemoveWorktreeResponse>;
  /** Forget only a remote missing-provider record without a backing reference or local path. Abandons recovery; remote resources are not deleted. */
  delete(workspaceId: string, options?: { forget?: boolean }): Promise<void>;
};

export const createWorkspaceClient = (
  request: RequestFn,
  streams: ReturnType<typeof createSessionStreamTransport>,
): WorkspaceClient => ({
  merge: (id, body = {}) => request(`/v1/workspaces/${encodeURIComponent(id)}/merge`, { method: "POST", body }),
  watchDiff: (id, input) => watchWorkspaceDiff(streams, id, input),
  watchFiles: (id, input) => watchWorkspaceFiles(streams, id, input),
  ...createWorkspaceDiffClient(request),
  resolveEntry: (workspaceId, path) =>
    request(`/v1/workspaces/${encodeURIComponent(workspaceId)}/entry?${new URLSearchParams({ path })}`),
  queryProviders: (projectId, input, options) =>
    request(`/v1/projects/${encodeURIComponent(projectId)}/workspace-providers/query${pageQuery(input)}`, options),
  listFiles: (workspaceId, input = {}, options) => {
    const params = new URLSearchParams();
    if (input.path !== undefined) params.append("path", input.path);
    if (input.query !== undefined) params.append("query", input.query);
    if (input.limit !== undefined) params.append("limit", String(input.limit));
    const query = params.toString();
    return request(`/v1/workspaces/${encodeURIComponent(workspaceId)}/files${query ? `?${query}` : ""}`, options);
  },
  readFile: (workspaceId, path, options) => {
    const params = new URLSearchParams({ path });
    return request(`/v1/workspaces/${encodeURIComponent(workspaceId)}/file?${params.toString()}`, options);
  },
  createDirectory: (workspaceId, path) => {
    const params = new URLSearchParams({ path });
    return request(`/v1/workspaces/${encodeURIComponent(workspaceId)}/directory?${params.toString()}`, {
      method: "POST",
    });
  },
  createFile: (workspaceId, path, input) => {
    const params = new URLSearchParams({ path });
    return request(`/v1/workspaces/${encodeURIComponent(workspaceId)}/file?${params.toString()}`, {
      method: "POST",
      body: input,
    });
  },
  writeFile: (workspaceId, path, input) => {
    const params = new URLSearchParams({ path });
    return request(`/v1/workspaces/${encodeURIComponent(workspaceId)}/file?${params.toString()}`, {
      method: "PUT",
      body: input,
    });
  },
  moveEntry: (workspaceId, path, destinationPath) => {
    const params = new URLSearchParams({ path });
    const body = { destinationPath };
    return request(`/v1/workspaces/${encodeURIComponent(workspaceId)}/entry?${params.toString()}`, {
      method: "PATCH",
      body,
    });
  },
  deleteEntry: (workspaceId, path) => {
    const params = new URLSearchParams({ path });
    return request(`/v1/workspaces/${encodeURIComponent(workspaceId)}/entry?${params.toString()}`, {
      method: "DELETE",
    });
  },
  query: (projectId, input, options) => {
    const query = new URLSearchParams(pageQuery(input).replace(/^\?/, ""));
    if (input?.anchors !== undefined) query.set("anchors", JSON.stringify(input.anchors));
    return request(`/v1/projects/${encodeURIComponent(projectId)}/workspaces${query.size ? "?" + query : ""}`, options);
  },
  getByShorthand: (projectId, shorthand) =>
    request(
      `/v1/workspaces/by-shorthand?projectId=${encodeURIComponent(projectId)}&shorthand=${encodeURIComponent(shorthand)}`,
    ),
  create: (projectId, input) => request("/v1/workspaces", { method: "POST", body: { ...input, projectId } }),
  rename: (workspaceId, input) => request(`/v1/workspaces/${workspaceId}`, { method: "PATCH", body: input }),
  removeWorktree: (workspaceId) => request(`/v1/workspaces/${workspaceId}/remove-worktree`, { method: "POST" }),
  delete: (workspaceId, options) =>
    request(`/v1/workspaces/${encodeURIComponent(workspaceId)}${options?.forget ? "?forget=true" : ""}`, {
      method: "DELETE",
    }),
});
