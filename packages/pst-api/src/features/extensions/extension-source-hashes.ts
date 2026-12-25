import { isAccessDenied } from "../runtime/folder-access";
import { runExtensionPreparation } from "./extension-preparation";

// Bounds memory when many folders come and go; an evicted source is hashed again on its next read.
const maxRememberedSources = 1_000;
const remembered = new Map<string, { fingerprint: string; hash: string }>();

/**
 * Reads the current hash of each source folder. A full hash reads every file, so a source is
 * hashed again only when its file metadata changed since the hash was taken. The fingerprint is
 * read before the hash, so an edit made while hashing changes the next fingerprint and is hashed then.
 * A folder the operating system refuses to open is reported in `denied`, so it cannot hide the others.
 */
export const readExtensionSourceHashes = async (sourcePaths: string[], signal?: AbortSignal) => {
  // Inventory checks discover edits; polling status must not repeatedly retire a
  // live frontend validation as though every source were a requested tool.
  // Each request owns at most one queued inspection, including while live work
  // holds admission. Abandoning its read releases that waiter's queue ownership.
  const options = { preserveActiveContinuation: true, signal };
  const denied = new Set<string>();
  const allowed = async <T>(sourcePath: string, read: () => Promise<T>) => {
    try {
      return await read();
    } catch (error) {
      if (!isAccessDenied(error)) throw error;
      denied.add(sourcePath);
    }
  };
  const fingerprint = (paths: string[]) =>
    runExtensionPreparation<string[]>("source.fingerprint", { sourcePaths: paths }, options);
  const fingerprints: Array<string | undefined> = await fingerprint(sourcePaths).catch(async (error) => {
    if (!isAccessDenied(error)) throw error;
    // One refused folder fails the whole batch. Ask again per folder to keep the readable ones.
    const separate: Array<string | undefined> = [];
    for (const path of sourcePaths) separate.push((await allowed(path, () => fingerprint([path])))?.[0]);
    return separate;
  });
  const hashes = new Map<string, string>();
  for (const [index, sourcePath] of sourcePaths.entries()) {
    const current = fingerprints[index];
    if (current === undefined) continue;
    let entry = remembered.get(sourcePath);
    remembered.delete(sourcePath);
    if (entry?.fingerprint !== current) {
      const hash = await allowed(sourcePath, () =>
        runExtensionPreparation<string>("source.hash", { sourcePath }, options),
      );
      if (hash === undefined) continue;
      entry = { fingerprint: current, hash };
    }
    remembered.set(sourcePath, entry);
    if (remembered.size > maxRememberedSources) remembered.delete(remembered.keys().next().value!);
    hashes.set(sourcePath, entry.hash);
  }
  return { hashes, denied };
};
