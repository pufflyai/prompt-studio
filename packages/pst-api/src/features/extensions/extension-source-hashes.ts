import { runExtensionPreparation } from "./extension-preparation";

// Bounds memory when many folders come and go; an evicted source is hashed again on its next read.
const maxRememberedSources = 1_000;
const remembered = new Map<string, { fingerprint: string; hash: string }>();

/**
 * Reads the current hash of each source folder. A full hash reads every file, so a source is
 * hashed again only when its file metadata changed since the hash was taken. The fingerprint is
 * read before the hash, so an edit made while hashing changes the next fingerprint and is hashed then.
 */
export const readExtensionSourceHashes = async (sourcePaths: string[], signal?: AbortSignal) => {
  // Inventory checks discover edits; polling status must not repeatedly retire a
  // live frontend validation as though every source were a requested tool.
  // Each request owns at most one queued inspection, including while live work
  // holds admission. Abandoning its read releases that waiter's queue ownership.
  const options = { preserveActiveContinuation: true, signal };
  const fingerprints = await runExtensionPreparation<string[]>("source.fingerprint", { sourcePaths }, options);
  const hashes = new Map<string, string>();
  for (const [index, sourcePath] of sourcePaths.entries()) {
    const fingerprint = fingerprints[index]!;
    let entry = remembered.get(sourcePath);
    remembered.delete(sourcePath);
    if (entry?.fingerprint !== fingerprint)
      entry = { fingerprint, hash: await runExtensionPreparation<string>("source.hash", { sourcePath }, options) };
    remembered.set(sourcePath, entry);
    if (remembered.size > maxRememberedSources) remembered.delete(remembered.keys().next().value!);
    hashes.set(sourcePath, entry.hash);
  }
  return hashes;
};
