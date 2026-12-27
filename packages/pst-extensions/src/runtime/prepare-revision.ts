import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import {
  type ExtensionApiMode,
  legacyExtensionApi,
  recordsExtensionApi,
  sameExtensionApi,
} from "pst-api-contracts/extension-host";
import { withFileMutationLock } from "pst-paths";
import { hashExtensionSource } from "../authoring/hash-extension-source";
import { bundleEntry } from "./bundle-entry";
import { type ExtensionApiProvider, readPackageManifest, unavailableManifestLoadKey } from "./package-manifest";
import { PreparedEntryUnavailableError, retainPreparedRevision } from "./prepared-cache";
import {
  acceptedRevisionPath,
  canRebuildAdoptedSource,
  type PreparedExtensionRevision,
  preparationHostIdentity,
  preparedCacheRoot,
  preparedRevisionState,
  runsOnThisHost,
  sourceRevisionId,
} from "./prepared-revision";
import { copyRevisionCompilerInputs, revisionCompilerPaths } from "./revision-compiler-inputs";
import {
  collectRevisionDependencies,
  copyRevisionDependencies,
  copyRevisionSource,
  hashRevisionDependencies,
  hashRevisionDependenciesAsync,
  hashRevisionSource,
} from "./revision-dependencies";
import { revisionSnapshot, revisionSnapshotPath } from "./revision-snapshot-path";

const readRevisionInputs = (
  sourcePath: string,
  apiProvider?: ExtensionApiProvider,
  extensionApiMode: ExtensionApiMode = recordsExtensionApi,
) => {
  const read = readPackageManifest(sourcePath, { apiProvider, extensionApiMode });
  if (!read.manifest || !read.entryPath)
    throw Object.assign(new Error(read.diagnostics.map((d) => d.message).join("; ")), {
      diagnostics: read.diagnostics,
    });
  const dependencies = collectRevisionDependencies(sourcePath);
  return { ...read, manifest: read.manifest, entryPath: read.entryPath, dependencies, extensionApiMode };
};
const identifyRevisionInputs = (
  sourcePath: string,
  read: ReturnType<typeof readRevisionInputs>,
  dependencyHash: string,
) => {
  const sourceHash = hashExtensionSource(sourcePath, read.dependencies.readSource);
  const contentKey = `${hashRevisionSource(sourcePath, undefined, read.dependencies.readSource)}:${dependencyHash}`;
  const id = sourceRevisionId(contentKey, read.extensionApiMode);
  // Every input that can change the accepted runtime also changes its live load identity.
  const loadKey = id;
  return { ...read, sourceHash, loadKey, id, contentKey };
};
export const inspectRevisionInputs = (
  sourcePath: string,
  apiProvider?: ExtensionApiProvider,
  extensionApiMode?: ExtensionApiMode,
) => {
  const read = readRevisionInputs(sourcePath, apiProvider, extensionApiMode);
  return identifyRevisionInputs(sourcePath, read, hashRevisionDependencies(read.dependencies, sourcePath));
};
export const inspectRevisionInputsAsync = async (
  sourcePath: string,
  apiProvider?: ExtensionApiProvider,
  extensionApiMode?: ExtensionApiMode,
) => {
  const read = readRevisionInputs(sourcePath, apiProvider, extensionApiMode);
  return identifyRevisionInputs(sourcePath, read, await hashRevisionDependenciesAsync(read.dependencies, sourcePath));
};
// Discovery must reach the loader's diagnostics for an invalid manifest. Handle local
// inspection errors here; transport failures still reject callers in the worker client.
export const inspectRevisionLoadKeyAsync = async (sourcePath: string, extensionApiMode?: ExtensionApiMode) => {
  const unavailable = unavailableManifestLoadKey(sourcePath, { extensionApiMode });
  if (unavailable) return unavailable;
  try {
    return (await inspectRevisionInputsAsync(sourcePath, undefined, extensionApiMode)).loadKey;
  } catch (error) {
    return `manifest-${JSON.stringify(error instanceof Error ? error.message : error)}`;
  }
};
function* snapshotInputs(sourcePath: string, dependencies: ReturnType<typeof collectRevisionDependencies>) {
  yield realpathSync(sourcePath);
  for (const [path, entry] of dependencies) {
    yield path;
    yield* entry.bindings.keys();
  }
  for (const [path, input] of dependencies.compilerInputs) {
    yield path;
    yield* revisionCompilerPaths(input);
  }
}
const changedWhilePreparing = "Extension changed while preparing its revision.";

/**
 * A change made while preparing leaves the copy unlike the folder, so an explanation of the
 * failure would compare the two and blame the copy. Such a failure is reported as the change.
 */
export const preparationFailure = async (
  error: unknown,
  sourcePath: string,
  inspectedId: string,
  apiProvider?: ExtensionApiProvider,
  extensionApiMode?: ExtensionApiMode,
) => {
  if (error instanceof Error && error.message === changedWhilePreparing) return error;
  const current = await inspectRevisionInputsAsync(sourcePath, apiProvider, extensionApiMode).catch(() => undefined);
  return current && current.id !== inspectedId ? new Error(changedWhilePreparing, { cause: error }) : error;
};

export const prepareRevision = async (
  sourcePath: string,
  apiProvider?: ExtensionApiProvider,
  extensionApiMode?: ExtensionApiMode,
): Promise<PreparedExtensionRevision> => {
  const inputs = await inspectRevisionInputsAsync(sourcePath, apiProvider, extensionApiMode);
  // The source identity is excluded: a staged install and its promoted folder must reuse
  // the very same artifacts rather than building again at the final path.
  const root = join(preparedCacheRoot(), "revisions", inputs.id);
  const descriptorPath = join(root, "revision.json");
  let cached: PreparedExtensionRevision | undefined;
  try {
    const descriptor: PreparedExtensionRevision = JSON.parse(readFileSync(descriptorPath, "utf8"));
    if (
      descriptor.id === inputs.id &&
      descriptor.host === preparationHostIdentity(inputs.extensionApiMode) &&
      sameExtensionApi(descriptor.extensionApiMode ?? legacyExtensionApi, inputs.extensionApiMode) &&
      existsSync(descriptor.entryPath)
    )
      cached = { ...descriptor, extensionApiMode: inputs.extensionApiMode };
  } catch {}
  if (cached) {
    try {
      await retainPreparedRevision(cached);
      return { ...cached, contentKey: inputs.contentKey };
    } catch (error) {
      // Only eviction calls for a rebuild. A second wait would reset the lock deadline.
      if (!(error instanceof PreparedEntryUnavailableError)) throw error;
    }
  }
  // Unique immutable paths also keep Bun's resolver from retaining a replaced package's exports.
  // Partial directories are never described or accepted and can be removed by cache maintenance.
  // A short name keeps dependency executables within Windows' path limit; see revisionSnapshot.
  const generationRoot = join(root, crypto.randomUUID().slice(0, 8));
  const snapshot = revisionSnapshot(generationRoot, snapshotInputs(sourcePath, inputs.dependencies));
  const packagePath = revisionSnapshotPath(snapshot, realpathSync(sourcePath));
  try {
    await copyRevisionSource(sourcePath, packagePath);
    await copyRevisionDependencies(inputs.dependencies, sourcePath, packagePath, snapshot);
    copyRevisionCompilerInputs(inputs.dependencies.compilerInputs, snapshot);
    const entryPath = await bundleEntry(
      join(packagePath, relative(sourcePath, inputs.entryPath)),
      packagePath,
      packagePath,
      snapshot,
    );
    const after = await inspectRevisionInputsAsync(sourcePath, apiProvider, extensionApiMode);
    if (after.id !== inputs.id) throw new Error(changedWhilePreparing);
    const revision: PreparedExtensionRevision = {
      id: inputs.id,
      host: preparationHostIdentity(inputs.extensionApiMode),
      packagePath,
      entryPath,
      sourceHash: inputs.sourceHash,
      loadKey: inputs.loadKey,
      contentKey: inputs.contentKey,
      extensionApiMode: inputs.extensionApiMode,
      manifest: inputs.manifest,
      diagnostics: inputs.diagnostics,
    };
    const staging = `${descriptorPath}.${crypto.randomUUID()}.tmp`;
    writeFileSync(staging, JSON.stringify(revision));
    renameSync(staging, descriptorPath);
    await retainPreparedRevision(revision);
    return revision;
  } catch (error) {
    rmSync(generationRoot, { recursive: true, force: true });
    throw await preparationFailure(error, sourcePath, inputs.id, apiProvider, extensionApiMode);
  }
};
const completesSameRevision = (current: PreparedExtensionRevision | null, incoming: PreparedExtensionRevision) =>
  current?.id === incoming.id &&
  Object.entries(current.webviews ?? {}).every(
    ([id, view]) => incoming.webviews?.[id]?.id === view.id && incoming.webviews[id]?.distDir === view.distDir,
  );

export const acceptRevision = (
  sourcePath: string,
  revision: PreparedExtensionRevision,
  expectedId?: string | null,
  expectedState?: string | null,
) => {
  // A failed reload may need to restore a still-unbuilt inherited pointer.
  const mode = revision.extensionApiMode ?? legacyExtensionApi;
  const restoring = typeof expectedState === "string" && canRebuildAdoptedSource(revision, mode);
  if (!restoring && (!runsOnThisHost(revision) || !existsSync(revision.entryPath)))
    throw new Error("Prepared extension revision is unavailable or incompatible.");
  const path = acceptedRevisionPath(sourcePath);
  mkdirSync(dirname(path), { recursive: true });
  return withFileMutationLock(path, () => {
    let current: PreparedExtensionRevision | null = null;
    try {
      current = JSON.parse(readFileSync(path, "utf8"));
    } catch {}
    // A host update may rebuild the same package. Keep verified origin only when all preparation
    // inputs match, so a locally edited replacement never inherits it.
    const verifiedInstall =
      revision.verifiedInstall ??
      (revision.contentKey &&
      current?.contentKey === revision.contentKey &&
      sameExtensionApi(current.extensionApiMode ?? legacyExtensionApi, mode)
        ? current.verifiedInstall
        : undefined);
    // Match readAcceptedRevision for this provider. A concurrently adopted
    // snapshot still participates even when it needs to be rebuilt first.
    // A provider conversion names the exact old acceptance it rebuilt. Keep
    // that pointer in the comparison without authorizing its executable.
    const replacing = mode.storage === "records" && expectedState && preparedRevisionState(current) === expectedState;
    if (!replacing && !runsOnThisHost(current, mode) && !canRebuildAdoptedSource(current, mode)) current = null;
    if (
      expectedState !== undefined &&
      preparedRevisionState(current) !== expectedState &&
      preparedRevisionState(current) !== preparedRevisionState(revision) &&
      !completesSameRevision(current, revision)
    )
      throw new Error("Accepted extension revision changed before activation.");
    if (expectedId !== undefined && (current?.id ?? null) !== expectedId && current?.id !== revision.id)
      throw new Error("Accepted extension revision changed before activation.");
    const temporary = `${path}.${crypto.randomUUID()}.tmp`;
    writeFileSync(temporary, JSON.stringify({ ...revision, verifiedInstall }));
    renameSync(temporary, path);
  });
};
