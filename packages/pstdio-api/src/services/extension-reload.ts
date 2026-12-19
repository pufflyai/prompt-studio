import { dirname } from "node:path";
import { type ExtensionApiMode, legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import type { createInstalledExtensionSourcesDBService } from "pstdio-db";
import {
  acceptPreparedRevision,
  inspectExtensionLoadKey,
  type PreparedExtensionRevision,
  preparedRevisionState,
  readAcceptedRevision,
  restartBackendWorker,
} from "pstdio-extensions";
import { checkCandidateSource } from "../features/extensions/extension-candidate";
import { hasBlockingErrors } from "../features/extensions/extension-diagnostics";
import { runExtensionPreparation } from "../features/extensions/extension-preparation";
import {
  type checkExtensionSource,
  type hashExtensionSource,
  hashExtensionSourceAsync,
  type LoadedExtensionSnapshot,
} from "../features/extensions/extension-runtime";
import { updateWebviewFailure, webviewFailures } from "../features/extensions/webview-failures";
import type { createExtensionSourceMutations } from "./extension-source-mutations";

type JsonRecord = Record<string, unknown>;

type ReloadDeps = {
  extensionApiMode?: ExtensionApiMode;
  mutateSource?: ReturnType<typeof createExtensionSourceMutations>;
  authorizeChange?: (sourceId: string) => Promise<void>;
  installedExtensionSourcesService: ReturnType<typeof createInstalledExtensionSourcesDBService>;
  emitInstalledSource: (source: unknown) => void;
  notifyInstalledSourcesChanged: (sourcePath?: string, validatedSource?: LoadedExtensionSnapshot) => Promise<void>;
  hashExtension?: typeof hashExtensionSource;
  checkExtension?: typeof checkExtensionSource;
};

type InstalledSource = NonNullable<
  Awaited<ReturnType<ReturnType<typeof createInstalledExtensionSourcesDBService>["get"]>>
>;

export type ExpectedWebviewBuildSource = {
  sourceHash?: string | null;
  sourcePath: string;
  updatedAt: string;
};

export const buildErrorJson = (code: string, error: unknown, details: JsonRecord = {}) => {
  const diagnostics =
    typeof error === "object" && error !== null && "diagnostics" in error
      ? (error as { diagnostics?: unknown }).diagnostics
      : undefined;

  return {
    code,
    message: error instanceof Error ? error.message : String(error),
    ...(Array.isArray(diagnostics) ? { diagnostics } : {}),
    ...details,
  };
};

// Carries the first validation error, so the stored load error names the actual problem
// (for example an unsupported API version) instead of a generic reload failure.
class ExtensionValidationError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly diagnostics: unknown[],
  ) {
    super(message);
  }
}

const validationError = (diagnostics: Array<{ code: string; message: string; severity: string }>) => {
  const first = diagnostics.find((diagnostic) => diagnostic.severity === "error");
  return new ExtensionValidationError(
    first?.code ?? "extension_reload_failed",
    first?.message ?? "Extension validation failed",
    diagnostics,
  );
};

const restoreFailedReload = async (
  deps: ReloadDeps,
  existing: InstalledSource,
  previous: PreparedExtensionRevision | null,
  adopted?: PreparedExtensionRevision,
) => {
  if (
    adopted &&
    (await readAcceptedRevision(existing.source_path, deps.extensionApiMode ?? legacyExtensionApi))?.id === adopted.id
  ) {
    if (previous)
      await acceptPreparedRevision(existing.source_path, previous, { expectedState: preparedRevisionState(adopted) });
    else await runExtensionPreparation("runtime.forget", { sourcePath: existing.source_path });
    await deps.installedExtensionSourcesService.updateRegistration(existing.id, { ...existing });
  }
};

const recordFailedReload = async (
  deps: ReloadDeps,
  existing: InstalledSource,
  pending: InstalledSource | undefined,
  candidateHash: string | null,
  error: unknown,
) => {
  const code = error instanceof ExtensionValidationError ? error.code : "extension_reload_failed";
  const current = await deps.installedExtensionSourcesService.get(existing.id);
  if (!current) throw new Error(`Installed extension not found: ${existing.id}`);
  const ownPending = pending?.updated_at === current.updated_at && current.status === "pending";
  if (
    current.source_path !== existing.source_path ||
    // A view publication advances loaded_revision without adopting new source.
    current.last_loaded_at !== existing.last_loaded_at ||
    (!ownPending && current.status === "pending") ||
    (!ownPending && current.source_hash !== existing.source_hash)
  )
    throw error;
  // Validation runs without ownership. A watcher may already have reconciled
  // the accepted files while that validation was still running.
  if (
    !pending &&
    code === "extension_webview_build_failed" &&
    candidateHash &&
    candidateHash !== existing.source_hash
  ) {
    const diskHash = await (deps.hashExtension ?? hashExtensionSourceAsync)(existing.source_path);
    if (diskHash === current.source_hash) {
      const restored = await reconcileRestoredSource(deps.installedExtensionSourcesService, current, diskHash);
      if (restored) deps.emitInstalledSource(restored);
      return restored ?? current;
    }
  }
  const views = webviewFailures((ownPending ? existing : current).last_error_json);
  const currentErrorJson = buildErrorJson(code, error, {
    ...(views.length && { otherWebviewFailures: views }),
    ...(code === "extension_webview_build_failed" &&
      candidateHash &&
      candidateHash !== existing.source_hash && { rejectedSourceHash: candidateHash }),
  });
  // Source that failed validation is never adopted: keep the hash the project accepted so the
  // extension still reports an update waiting rather than looking up to date and broken.
  const updated = await deps.installedExtensionSourcesService.updateLoadStateIfUnchanged(
    existing.id,
    current.updated_at,
    {
      source_hash: existing.source_hash,
      status: "error",
      last_error_json: currentErrorJson,
    },
  );
  if (!updated) throw error;

  deps.emitInstalledSource(updated);
  return updated;
};

// Only clear validation feedback for a different candidate. A view still
// needs its own successful rebuild, even if the source hash matches again.
export const reconcileRestoredSource = async (
  service: ReloadDeps["installedExtensionSourcesService"],
  source: InstalledSource,
  diskHash: string,
) => {
  const error = source.last_error_json;
  if (!error?.rejectedSourceHash || source.source_hash !== diskHash || source.status !== "error") return;
  const [primary, ...others] = webviewFailures(error);
  return service.updateLoadStateIfUnchanged(source.id, source.updated_at, {
    status: primary ? "error" : "loaded",
    last_error_json: primary ? { ...primary, ...(others.length && { otherWebviewFailures: others }) } : null,
  });
};

const reloadInstalledSourceRow = async (deps: ReloadDeps, existing: InstalledSource) => {
  const extensionApiMode = deps.extensionApiMode ?? legacyExtensionApi;
  const hash = deps.hashExtension ?? hashExtensionSourceAsync;
  const check = deps.checkExtension ?? checkCandidateSource;
  const previous = await readAcceptedRevision(existing.source_path, extensionApiMode);
  let pending: InstalledSource | undefined;
  let adopted: PreparedExtensionRevision | undefined;
  let nextSourceHash: string | null = null;

  try {
    nextSourceHash = await hash(existing.source_path);
    const result = await check(existing.source_path, dirname(existing.source_path), {
      extensionApiMode: extensionApiMode,
    });
    if (!result.loaded || hasBlockingErrors(result.check)) throw validationError(result.check.diagnostics);
    const loadKey = await inspectExtensionLoadKey(existing.source_path, extensionApiMode);

    const nextRevision = crypto.randomUUID();
    const updated = await deps.installedExtensionSourcesService.updateRegistration(existing.id, {
      display_name: result.loaded.metadata.displayName,
      extension_id: result.loaded.metadata.id,
      manifest_json: result.loaded.manifest,
      source_hash: nextSourceHash,
      status: "pending",
      version: result.loaded.metadata.version ?? null,
      last_error_json: null,
    });
    if (!updated) throw new Error(`Installed extension not found: ${existing.id}`);

    pending = updated;
    if (result.loaded.preparedRevision) {
      await acceptPreparedRevision(existing.source_path, result.loaded.preparedRevision, {
        expectedState: preparedRevisionState(previous),
      });
      adopted = result.loaded.preparedRevision;
    }
    // An unchanged revision still needs fresh module state for the reloaded source.
    if (adopted && previous?.id === adopted.id) await restartBackendWorker(existing.source_path, adopted);
    await deps.notifyInstalledSourcesChanged(existing.source_path, { loaded: result.loaded, loadKey });
    const refreshed = await deps.installedExtensionSourcesService.get(existing.id);
    if (!refreshed) throw new Error(`Installed extension not found: ${existing.id}`);

    const completed =
      refreshed.status === "pending"
        ? await deps.installedExtensionSourcesService.updateLoadState(existing.id, {
            loaded_revision:
              refreshed.loaded_revision !== existing.loaded_revision ? refreshed.loaded_revision : nextRevision,
            status: "loaded",
            last_loaded_at: new Date().toISOString(),
            last_error_json: null,
          })
        : refreshed;
    if (!completed) throw new Error(`Installed extension not found: ${existing.id}`);

    deps.emitInstalledSource(completed);
    return { installedSource: completed, check: result.check };
  } catch (error) {
    await restoreFailedReload(deps, existing, previous, adopted);
    const record = () => recordFailedReload(deps, existing, pending, nextSourceHash, error);
    const installedSource = deps.mutateSource ? await deps.mutateSource(existing.source_path, record) : await record();
    // Refresh can report builds through the same source lock.
    await deps.notifyInstalledSourcesChanged(existing.source_path);
    return { installedSource, check: null };
  }
};

export const reloadInstalledSourceBySourcePath = async (deps: ReloadDeps, sourcePath: string) => {
  const existing = await deps.installedExtensionSourcesService.getBySourcePath(sourcePath);
  if (!existing) throw new Error(`Installed extension not found at source path: ${sourcePath}`);
  await deps.authorizeChange?.(existing.id);
  return reloadInstalledSourceRow(deps, existing);
};

export const reportWebviewBuildFailure = async (
  deps: ReloadDeps,
  installedExtensionId: string,
  webviewId: string,
  error: unknown,
  expectedSource: ExpectedWebviewBuildSource,
) => {
  const existing = await deps.installedExtensionSourcesService.get(installedExtensionId);
  if (!existing) return { status: "obsolete" as const };
  if (existing.source_path !== expectedSource.sourcePath) return { status: "obsolete" as const };
  if (existing.source_hash !== (expectedSource.sourceHash ?? null)) return { status: "source-changed" as const };

  const currentErrorJson = buildErrorJson("extension_webview_build_failed", error, { webviewId });
  const updated = await deps.installedExtensionSourcesService.updateLoadStateIfUnchanged(
    existing.id,
    expectedSource.updatedAt,
    {
      status: "error",
      last_error_json: updateWebviewFailure(existing.last_error_json, webviewId, currentErrorJson),
    },
  );
  if (!updated) return { status: "source-changed" as const };

  deps.emitInstalledSource(updated);
  return { status: "reported" as const, source: updated };
};

export const reportWebviewBuildSuccess = async (
  deps: ReloadDeps,
  installedExtensionId: string,
  webviewId: string,
  expectedSource: ExpectedWebviewBuildSource,
) => {
  const existing = await deps.installedExtensionSourcesService.get(installedExtensionId);
  if (!existing) return { status: "obsolete" as const };
  if (existing.source_path !== expectedSource.sourcePath) return { status: "obsolete" as const };
  if (existing.source_hash !== (expectedSource.sourceHash ?? null)) return { status: "source-changed" as const };

  const currentError = existing.last_error_json;
  const shouldClear = webviewFailures(currentError).some((item) => item.webviewId === webviewId);
  const remaining = updateWebviewFailure(currentError, webviewId);
  const updated = await deps.installedExtensionSourcesService.updateLoadStateIfUnchanged(
    existing.id,
    expectedSource.updatedAt,
    {
      loaded_revision: crypto.randomUUID(),
      ...(shouldClear && { status: remaining ? ("error" as const) : ("loaded" as const), last_error_json: remaining }),
    },
  );
  if (!updated) return { status: "source-changed" as const };

  deps.emitInstalledSource(updated);
  return { status: "reported" as const, source: updated };
};

export const createWebviewBuildReports = (
  deps: ReloadDeps,
  mutateSource: ReturnType<typeof createExtensionSourceMutations>,
) => ({
  reportWebviewPublication: (
    installedExtensionId: string,
    publicationId: string,
    expectedSource: ExpectedWebviewBuildSource,
  ) =>
    mutateSource(expectedSource.sourcePath, async () => {
      const existing = await deps.installedExtensionSourcesService.get(installedExtensionId);
      if (!existing || existing.source_path !== expectedSource.sourcePath) return { status: "obsolete" as const };
      if (existing.source_hash !== (expectedSource.sourceHash ?? null)) return { status: "source-changed" as const };
      if (existing.loaded_revision === publicationId) return { status: "reported" as const };
      const updated = await deps.installedExtensionSourcesService.updateLoadStateIfUnchanged(
        existing.id,
        expectedSource.updatedAt,
        { loaded_revision: publicationId },
      );
      if (!updated) return { status: "source-changed" as const };
      deps.emitInstalledSource(updated);
      return { status: "reported" as const };
    }),
  // Compilation happens outside source ownership. Its database result and reload
  // history still commit together before an uninstall can remove their source.
  reportWebviewBuildFailure: (
    installedExtensionId: string,
    webviewId: string,
    error: unknown,
    expectedSource: ExpectedWebviewBuildSource,
  ) =>
    mutateSource(expectedSource.sourcePath, () =>
      reportWebviewBuildFailure(deps, installedExtensionId, webviewId, error, expectedSource),
    ),
  reportWebviewBuildSuccess: (
    installedExtensionId: string,
    webviewId: string,
    expectedSource: ExpectedWebviewBuildSource,
  ) =>
    mutateSource(expectedSource.sourcePath, () =>
      reportWebviewBuildSuccess(deps, installedExtensionId, webviewId, expectedSource),
    ),
});
