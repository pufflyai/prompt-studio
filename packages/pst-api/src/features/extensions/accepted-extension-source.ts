import { realpathSync } from "node:fs";
import { type PreparedExtensionRevision, readAcceptedRevision } from "pst-extensions";
import type { LoadedExtension } from "./extension-runtime";
import { hashExtensionSource } from "./hash-extension-source";

// Published releases ship a runtime without build dependencies. Recheck edits from source.
export const readUnchangedPrebuiltRelease = async (path: string) => {
  const revision = await readAcceptedRevision(path);
  if (!revision?.prebuiltRelease) return;
  try {
    if (revision.sourceHash === hashExtensionSource(path)) return revision;
  } catch {
    // Let source validation diagnose missing or unreadable files.
  }
};

const loadedByPath = new Map<string, { key: string; loaded: LoadedExtension }>();
type PendingLoad = { promise: Promise<LoadedExtension>; acceptance: { key: string | null } };
const loadingByPath = new Map<string, Map<string | null, PendingLoad>>();
const retainedSourceLimit = 128;
const revisionKey = (revision: PreparedExtensionRevision | null) =>
  revision ? JSON.stringify([revision.host, revision.id, revision.entryPath]) : null;

const retainLoadedSource = (path: string, entry: { key: string; loaded: LoadedExtension }) => {
  loadedByPath.delete(path);
  loadedByPath.set(path, entry);
  if (loadedByPath.size > retainedSourceLimit) loadedByPath.delete(loadedByPath.keys().next().value!);
};

// Discovery shares accepted callbacks across projects. Authoring/check loads deliberately
// remain outside this cache so a failed evaluation can recover without editing its source.
export const loadAcceptedExtensionSource = async (
  sourcePath: string,
  load: (
    accepted: PreparedExtensionRevision | null,
    markAccepting: (revision: PreparedExtensionRevision) => void,
  ) => Promise<LoadedExtension>,
): Promise<LoadedExtension> => {
  let path = sourcePath;
  try {
    path = realpathSync(sourcePath);
  } catch {}
  const accepted = await readAcceptedRevision(sourcePath);
  const key = revisionKey(accepted);
  const cached = loadedByPath.get(path);
  if (key && cached?.key === key) {
    retainLoadedSource(path, cached);
    return cached.loaded;
  }
  if (cached) loadedByPath.delete(path);
  const pending = loadingByPath.get(path) ?? new Map<string | null, PendingLoad>();
  const current = pending.get(key);
  if (current) return current.promise;
  const admission = pending.get(null);
  if (admission && admission.acceptance.key === key) {
    await admission.promise;
    // Admission can publish the marker before its successful result reaches this cache.
    // Re-read it after joining: a different revision may also have been accepted meanwhile.
    return loadAcceptedExtensionSource(sourcePath, load);
  }
  const acceptance = { key: null as string | null };
  const loading = load(accepted, (revision) => {
    acceptance.key = revisionKey(revision);
  })
    .then(async (loaded) => {
      const actual = revisionKey(await readAcceptedRevision(sourcePath));
      const loadedKey = loaded.preparedRevision ? revisionKey(loaded.preparedRevision) : key;
      const replaced = actual !== null && actual !== loadedKey;
      if (
        actual &&
        !replaced &&
        loaded.preparedRevision &&
        !loaded.diagnostics.some(({ severity }) => severity === "error")
      )
        retainLoadedSource(path, { key: actual, loaded });
      return { loaded, replaced };
    })
    .finally(() => {
      if (pending.get(key)?.promise === loading) pending.delete(key);
      if (pending.size === 0 && loadingByPath.get(path) === pending) loadingByPath.delete(path);
    })
    .then(
      ({ loaded, replaced }) => (replaced ? loadAcceptedExtensionSource(sourcePath, load) : loaded),
      async (error) => {
        const current = revisionKey(await readAcceptedRevision(sourcePath));
        // Release the old load before joining a newer revision. A replacement may appear during a failed import or CAS.
        if (current && current !== key) return loadAcceptedExtensionSource(sourcePath, load);
        throw error;
      },
    );
  pending.set(key, { promise: loading, acceptance });
  loadingByPath.set(path, pending);
  return loading;
};
