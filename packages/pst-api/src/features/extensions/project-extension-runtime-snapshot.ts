import type { ExtensionRuntime, LoadedExtensionSource } from "pst-extensions";
import type { createExtensionService } from "../../services/extension-service";
import { ProjectNotFoundError } from "../../services/extension-service";
import { canonicalSourcePath } from "./project-extension-runtime-sources";
import type { RuntimeRecordStorage } from "./project-runtime-record-storage";

export type EnabledExtensionSource = Awaited<
  ReturnType<ReturnType<typeof createExtensionService>["listEnabledSourcesForProject"]>
>[number] & { adoptedSource?: { sourcePath: string; revisionId?: string } };

export type RuntimeInvalidationReason =
  | "source_changed"
  | "source_reloaded"
  | "webviews_built"
  | "enablement_changed"
  | "project_deleted"
  | "project_workspace_changed"
  | "runtime_refresh";

export type RuntimeInvalidationInput = {
  projectId?: string;
  sourcePath?: string;
  reason: RuntimeInvalidationReason;
};

// Set on a retained last-healthy snapshot when a replacement load failed as a whole.
type SnapshotStaleMarker = {
  code: "extension_runtime_load_failed";
  extensionId?: string;
  message: string;
};

export type ProjectExtensionRuntimeSnapshot = {
  /** Process-wide monotonic counter; increases only when a snapshot publishes. */
  generation: number;
  project: { id: string; name: string; shorthand: string };
  enabledSources: EnabledExtensionSource[];
  runtime: ExtensionRuntime;
  /** Owned normalized metadata from this same candidate/admitted runtime; never a loader definition alias. */
  recordStorage?: readonly RuntimeRecordStorage[];
  stale: SnapshotStaleMarker | null;
};

export const runtimeStaleDiagnostic = (snapshot: ProjectExtensionRuntimeSnapshot) =>
  snapshot.stale
    ? {
        code: snapshot.stale.code,
        severity: "warning" as const,
        ...(snapshot.stale.extensionId ? { extensionId: snapshot.stale.extensionId } : {}),
        message: "Extension contributions could not be refreshed. The last available version is still in use.",
      }
    : undefined;

// Freezes only the levels the catalog itself creates. Nested loader and DB
// records stay untouched so their owners keep their own mutation rules.
export const freezeSnapshot = (snapshot: ProjectExtensionRuntimeSnapshot) => {
  Object.freeze(snapshot.project);
  Object.freeze(snapshot.enabledSources);
  Object.freeze(snapshot.runtime);
  if (snapshot.stale) Object.freeze(snapshot.stale);
  return Object.freeze(snapshot);
};

// Extends ProjectNotFoundError so existing route handlers keep mapping the
// missing-project case to a 404 without knowing about the catalog.
export class ExtensionRuntimeProjectMissingError extends ProjectNotFoundError {
  code = "extension_runtime_project_missing" as const;

  constructor(projectId: string) {
    super(projectId);
    this.name = "ExtensionRuntimeProjectMissingError";
  }
}

export class ExtensionRuntimeLoadFailedError extends Error {
  code = "extension_runtime_load_failed" as const;

  constructor(projectId: string, cause: unknown) {
    super(`Extension runtime load failed for project ${projectId}`, { cause });
    this.name = "ExtensionRuntimeLoadFailedError";
  }
}

export class ExtensionRuntimeGenerationStaleError extends Error {
  code = "extension_runtime_generation_stale" as const;

  constructor(projectId: string) {
    super(`Extension runtime load for project ${projectId} was invalidated before it could publish`);
    this.name = "ExtensionRuntimeGenerationStaleError";
  }
}

// Attributes a normalized runtime record back to the enabled source that produced it.
// The record's sourcePath is the extension entry file, so the longest source_path that
// contains it is the owner. This keeps repo-local override attribution consistent with
// normalizeExtensionSources(), which selects one source per extension id.
export const resolveEnabledSourceForRecord = (
  recordSourcePath: string,
  enabledSources: ProjectExtensionRuntimeSnapshot["enabledSources"],
  extensions: ProjectExtensionRuntimeSnapshot["runtime"]["extensions"] = [],
) => {
  const original = extensions.find((extension) => extension.sourcePath === recordSourcePath)?.originalPackagePath;
  const ownedPath = original ?? recordSourcePath;
  const normalizedRecordSourcePath = ownedPath.replaceAll("\\", "/");
  let match: EnabledExtensionSource | undefined;
  let matchLength = -1;

  for (const source of enabledSources) {
    // A cached revision may have been loaded through another project's path. Only
    // bindAdoptedSourceRevisions verifies the package identity and resolves aliases.
    if (original && source.adoptedSource?.sourcePath === original) return source;
    const root = source.installedSource.source_path.replaceAll("\\", "/");
    const prefix = root.endsWith("/") ? root : `${root}/`;
    if (normalizedRecordSourcePath !== root && !normalizedRecordSourcePath.startsWith(prefix)) continue;
    if (root.length <= matchLength) continue;
    match = source;
    matchLength = root.length;
  }

  return match;
};

// Authorization follows the adopted package, independently of how the registered source describes itself.
export const bindAdoptedSourceRevisions = (
  enabledSources: EnabledExtensionSource[],
  runtime: ExtensionRuntime,
  cachedSources: readonly { source: LoadedExtensionSource }[],
) => {
  const revisions = new Map(cachedSources.map(({ source }) => [source.sourcePath, source.preparedRevision?.id]));
  const adoptedSources = new Map<string, ExtensionRuntime["extensions"][number] | null>();
  for (const extension of runtime.extensions) {
    adoptedSources.set(extension.id, adoptedSources.has(extension.id) ? null : extension);
  }
  return enabledSources.map((source) => {
    const { extension_id: id, source_path: path } = source.installedSource;
    const adopted = adoptedSources.get(id);
    const sourcePath = adopted?.originalPackagePath;
    if (!sourcePath || canonicalSourcePath(sourcePath) !== canonicalSourcePath(path)) return source;
    return { ...source, adoptedSource: { sourcePath, revisionId: revisions.get(adopted.sourcePath) } };
  });
};
