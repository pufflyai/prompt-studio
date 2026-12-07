import { canonicalExtensionId } from "pstdio-api-contracts/extension-host";
import { type ExtensionRuntime, normalizeExtensionSources } from "pstdio-extensions";
import type { createExtensionService } from "../../services/extension-service";
import type { createProjectService } from "../../services/project-service";
import type { createWorkspaceService } from "../../services/workspace-service";
import { migrateRuntimeExtensionFiles } from "./migrate-runtime-extension-files";
import {
  bindAdoptedSourceRevisions,
  type EnabledExtensionSource,
  ExtensionRuntimeProjectMissingError,
} from "./project-extension-runtime-snapshot";
import type { createExtensionSourceCache } from "./project-extension-runtime-sources";

type PreparationDeps = {
  extensionService: ReturnType<typeof createExtensionService>;
  projectService: ReturnType<typeof createProjectService>;
  workspaceService: ReturnType<typeof createWorkspaceService>;
};

export const prepareProjectRuntime = async (
  deps: PreparationDeps,
  sources: ReturnType<typeof createExtensionSourceCache>,
  projectId: string,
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
  return { enabledSources: bindAdoptedSourceRevisions(enabledSources, runtime, cachedSources), project, runtime };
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
