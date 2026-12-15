import type { CommandExecuteRequest } from "@pstdio/sdk/api";
import type { ScopedQuery } from "@pstdio/sdk/extensions";
import { getApiClient } from "@/lib/api";
import { getProjectExtensionQueries } from "./project-extension-queries";

const readCatalog = async <T>(query: ScopedQuery<T>) => {
  const stop = query.subscribe(() => {});
  try {
    return await query.read();
  } finally {
    stop();
  }
};
export const getProjectExtensionMetadata = (projectId: string) =>
  readCatalog(getProjectExtensionQueries(projectId).metadata);

export const executeExtensionCommand = (
  projectId: string,
  commandId: string,
  body: Omit<CommandExecuteRequest, "projectId">,
  signal?: AbortSignal,
) => getApiClient().extensions.execute(commandId, { ...body, projectId }, { signal });
// Returns the command's value, or throws its failure.
export const executeExtensionCommandValue = async <T = unknown>(
  projectId: string,
  commandId: string,
  params: Record<string, unknown>,
  signal?: AbortSignal,
) => {
  const response = await executeExtensionCommand(projectId, commandId, { params }, signal);
  if (!response.outcome.ok) {
    throw new Error(response.outcome.error?.message ?? response.outcome.reason ?? `Command failed: ${commandId}`);
  }
  return response.outcome.value as T;
};

export const uploadExtensionCommandFile = async (projectId: string, commandId: string, file: File) =>
  getApiClient().extensions.uploadCommandFile(projectId, commandId, {
    name: file.name,
    data: await file.arrayBuffer(),
    mimeType: file.type || undefined,
  });
export const listExtensionArtifacts = (projectId: string, instanceId: string, mountId: string, prefix?: string) =>
  getApiClient().extensions.artifacts.list(projectId, instanceId, mountId, prefix);
export const readExtensionArtifactText = (projectId: string, instanceId: string, mountId: string, path: string) =>
  getApiClient().extensions.artifacts.readText(projectId, instanceId, mountId, path);
export const getExtensionArtifactImageUrl = (
  projectId: string,
  instanceId: string,
  mountId: string,
  path: string,
  webviewId: string,
) => getApiClient().extensions.artifacts.imageUrl(projectId, instanceId, mountId, path, webviewId);
