import { canonicalExtensionId } from "pstdio-api-contracts/extension-host";
import { type ExtensionRuntime, normalizeExtensionSources } from "pstdio-extensions";
import type { createExtensionService } from "../../services/extension-service";
import type { createProjectService } from "../../services/project-service";
import type { createWorkspaceService } from "../../services/workspace-service";
import { blocksActivation } from "./extension-diagnostics";
import { liveSourceHealth } from "./live-source-health";
import { migrateRuntimeExtensionFiles } from "./migrate-runtime-extension-files";
import {
  bindAdoptedSourceRevisions,
  type EnabledExtensionSource,
  ExtensionRuntimeProjectMissingError,
} from "./project-extension-runtime-snapshot";
import type { createExtensionSourceCache } from "./project-extension-runtime-sources";
import { ownRuntimeRecordStorage } from "./project-runtime-record-storage";

type PreparationDeps = {
  extensionService: Pick<ReturnType<typeof createExtensionService>, "listEnabledSourcesForProject">;
  projectService: Pick<ReturnType<typeof createProjectService>, "get">;
  workspaceService: Pick<ReturnType<typeof createWorkspaceService>, "getDefault" | "list">;
};

export const prepareProjectRuntime = async (
  deps: PreparationDeps,
  sources: ReturnType<typeof createExtensionSourceCache>,
  projectId: string,
  sampledHealth: Map<string, string | undefined>,
  onEnabledSources: (sources: EnabledExtensionSource[]) => void,
) => {
  const project = await deps.projectService.get(projectId);
  if (!project) throw new ExtensionRuntimeProjectMissingError(projectId);

  const enabledSources = await deps.extensionService.listEnabledSourcesForProject(projectId);
  onEnabledSources(enabledSources);
  const workspace = await deps.workspaceService.getDefault(projectId);
  const conflicts = await migrateRuntimeExtensionFiles(deps.workspaceService, projectId, enabledSources);
  const cachedSources = await sources.collect(enabledSources);
  const runtime = normalizeExtensionSources(
    cachedSources
      .filter((cached) => !conflicts.has(canonicalExtensionId(cached.source.manifest.id)))
      .map((cached) => cached.source),
    [
      ...cachedSources.flatMap((cached) => cached.diagnostics),
      ...[...conflicts].map(([extensionId, message]) => ({
        code: "extension_file_migration_conflict",
        severity: "error" as const,
        extensionId,
        message,
      })),
    ],
    { projectFolder: workspace?.root_path ?? undefined },
  );
  // A checkout failure must not invalidate the accepted contributions.
  const live = await Promise.all(
    runtime.extensions.map(async (extension) => {
      const path = extension.originalPackagePath;
      if (
        !path ||
        !cachedSources.some(
          ({ source }) =>
            source.sourcePath === extension.sourcePath &&
            source.preparedRevision &&
            !source.preparedRevision.prebuiltRelease,
        )
      )
        return;
      const issue = await liveSourceHealth(path);
      sampledHealth.set(path, issue?.message);
      if (issue)
        return {
          ...issue,
          extensionId: extension.id,
          severity: "warning" as const,
          metadata: { liveSourcePath: path },
        };
    }),
  );
  runtime.diagnostics.push(...live.filter((issue) => issue !== undefined));
  const retainBackends = () => {
    const selected = new Set(runtime.extensions.map((extension) => extension.definition));
    const releases = cachedSources.flatMap(({ source }) =>
      source.retainBackend && selected.has(source.definition) ? [source.retainBackend()] : [],
    );
    return () => {
      for (const release of releases) release();
    };
  };
  const adoptedSources = bindAdoptedSourceRevisions(enabledSources, runtime, cachedSources);
  return {
    enabledSources: adoptedSources,
    recordStorage: ownRuntimeRecordStorage(projectId, runtime, adoptedSources),
    project,
    runtime,
    retainBackends,
  };
};

export const runtimeIndexSignature = (runtime: ExtensionRuntime) =>
  JSON.stringify({
    extensions: runtime.extensions
      .filter(({ definition }) => definition.storageIndexes?.length)
      .map(({ id, definition }) => [id, definition.storageIndexes] as const)
      .sort(([left], [right]) => left.localeCompare(right)),
    activity: runtime.resourceKinds.some(({ contribution }) =>
      Object.values(contribution.activity ?? {}).some(Boolean),
    ),
  });

export const validateRuntimeReplacement = (
  previous: ExtensionRuntime | undefined,
  candidate: Awaited<ReturnType<typeof prepareProjectRuntime>>,
) => {
  if (!previous) return;
  const healthyIds = new Set(previous.extensions.map(({ id }) => id));
  const runtimeIds = new Set(candidate.runtime.extensions.map(({ id }) => id));
  const affected = new Set<string>();
  for (const { installedSource } of candidate.enabledSources) {
    const id = canonicalExtensionId(installedSource.extension_id);
    if (healthyIds.has(id) && !runtimeIds.has(id)) affected.add(id);
  }
  for (const { severity, extensionId, message, code } of candidate.runtime.diagnostics) {
    if (!blocksActivation({ severity, code }) || !extensionId || !healthyIds.has(extensionId)) continue;
    if (
      !previous.diagnostics.some(
        (old) =>
          old.extensionId === extensionId && old.severity === severity && old.code === code && old.message === message,
      )
    )
      affected.add(extensionId);
  }
  if (affected.size) {
    throw Object.assign(new Error("An enabled extension could not be prepared for activation."), {
      extensionId: affected.size === 1 ? [...affected][0] : undefined,
    });
  }
};
