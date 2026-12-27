import { type ExtensionApiMode, extensionApiIdentity, legacyExtensionApi } from "pst-api-contracts/extension-host";
import {
  getExtensionApiVersionError,
  inspectExtensionLoadKey,
  prepareExtensionRevision,
  readAcceptedRevision,
  readPackageManifestMetadata,
  readRevisionForActivation,
} from "pst-extensions";
import { hashRevisionSource } from "pst-extensions/revision-dependencies";
import { runExtensionPreparation } from "./extension-preparation";
import { type LoadedExtension, type LoadedExtensionSnapshot, loadExtensionSource } from "./extension-runtime";

export const inspectWebviewSource = (
  sourcePath: string,
  signal?: AbortSignal,
  extensionApiMode: ExtensionApiMode = legacyExtensionApi,
) => runExtensionPreparation<LoadedExtension>("source.inspect", { sourcePath, extensionApiMode }, { signal });

export const inspectWebviewLoadKey = (sourcePath: string, extensionApiMode: ExtensionApiMode = legacyExtensionApi) =>
  runExtensionPreparation<string>("source.webview-key", { sourcePath, extensionApiMode });

export const inspectWebviewLoadKeyInWorker = async (input: {
  sourcePath: string;
  extensionApiMode?: ExtensionApiMode;
}) => {
  const accepted = await readAcceptedRevision(input.sourcePath, input.extensionApiMode ?? legacyExtensionApi);
  // Runtime dependencies are frozen. Own bytes separate edits; frontend dependency
  // and compiler inputs still have fresh whole-batch guards before publication.
  return accepted
    ? `accepted:${accepted.id}:${hashRevisionSource(input.sourcePath)}`
    : inspectExtensionLoadKey(input.sourcePath, input.extensionApiMode ?? legacyExtensionApi);
};

export const isWebviewSnapshotCurrent = async (sourcePath: string, snapshot: LoadedExtensionSnapshot, key: string) => {
  const runtimeId = snapshot.loaded.preparedRevision?.id;
  if (!key.startsWith("accepted:")) return snapshot.loadKey === key;
  if (!runtimeId || !key.startsWith(`accepted:${runtimeId}:`)) return false;
  // Explicit adoption has already accepted its supplied candidate. Bind that
  // immutable metadata to the current own-source guard, then keep the same guard.
  if (snapshot.loadKey !== key && snapshot.loadKey !== runtimeId) return false;
  return (
    (await readAcceptedRevision(sourcePath, snapshot.loaded.preparedRevision?.extensionApiMode ?? legacyExtensionApi))
      ?.id === runtimeId
  );
};

const inspections = new Map<string, { id: string; loaded: LoadedExtension }>();
// Asset refresh belongs to the adopted contribution graph. Preparing a new mutable
// runtime here would both inspect unadopted callbacks and detach frontend acceptance
// from the runtime revision that serving still uses.
export const inspectWebviewSourceInWorker = async (input: {
  sourcePath: string;
  extensionApiMode?: ExtensionApiMode;
}) => {
  const accepted = await readRevisionForActivation(input.sourcePath, input.extensionApiMode ?? legacyExtensionApi);
  if (!accepted) {
    const { manifest } = readPackageManifestMetadata(input.sourcePath);
    if (
      manifest &&
      getExtensionApiVersionError(manifest.name, manifest.enginesPstdio, {
        extensionApiMode: input.extensionApiMode ?? legacyExtensionApi,
      })
    )
      return loadExtensionSource(input.sourcePath, { extensionApiMode: input.extensionApiMode ?? legacyExtensionApi });
  }
  const revision =
    accepted ??
    (await prepareExtensionRevision(input.sourcePath, {
      extensionApiMode: input.extensionApiMode ?? legacyExtensionApi,
    }));
  const cacheKey = JSON.stringify([
    input.sourcePath,
    extensionApiIdentity(input.extensionApiMode ?? legacyExtensionApi),
  ]);
  const cached = inspections.get(cacheKey);
  if (cached?.id === revision.id) return cached.loaded;
  const loaded = JSON.parse(
    JSON.stringify(
      await loadExtensionSource(input.sourcePath, {
        preparedRevision: revision,
        extensionApiMode: input.extensionApiMode ?? legacyExtensionApi,
      }),
    ),
  ) as LoadedExtension;
  inspections.set(cacheKey, { id: revision.id, loaded });
  return loaded;
};
