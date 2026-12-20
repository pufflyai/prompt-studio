import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, parse, relative, resolve, sep } from "node:path";

/** Where a revision's files live: below `root`, relative to `base` when they are inside it. */
export interface RevisionSnapshot {
  root: string;
  base?: string;
}

const isInside = (base: string, path: string) => {
  const rel = relative(base, path);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
};

// Mirroring every input relative to their closest shared folder keeps relative compiler and source
// paths intact while keeping the copy short. Windows cannot start programs past MAX_PATH, and
// agent CLIs shipped as dependencies are started from inside the copy.
export const revisionSnapshot = (root: string, inputs: Iterable<string>): RevisionSnapshot => {
  let base: string | undefined;
  // Bindings keep their original symlink spelling and targets are canonical, so both count.
  for (const input of inputs) {
    for (const path of new Set([resolve(input), canonicalPath(input)])) {
      if (base === undefined) base = path;
      while (base !== undefined && !isInside(base, path)) {
        const parent = dirname(base);
        base = parent === base ? undefined : parent;
      }
      if (base === undefined) return { root };
    }
  }
  return base === undefined ? { root } : { root, base };
};

// Resolve symlinks in the part of the path that exists; keep the rest as written.
const canonicalPath = (source: string) => {
  let prefix = resolve(source);
  const suffix: string[] = [];
  while (!existsSync(prefix)) {
    suffix.unshift(basename(prefix));
    const parent = dirname(prefix);
    if (parent === prefix) break;
    prefix = parent;
  }
  return existsSync(prefix) ? join(realpathSync(prefix), ...suffix) : resolve(source);
};

export const revisionSnapshotPath = (snapshot: RevisionSnapshot, source: string) =>
  revisionSnapshotLocation(snapshot, canonicalPath(source));
// Binding locations preserve the original symlink spelling; targets use canonical paths.
export const revisionSnapshotLocation = ({ root, base }: RevisionSnapshot, source: string) => {
  const canonical = resolve(source);
  if (base && isInside(base, canonical)) return join(root, "tree", relative(base, canonical));
  // Inputs found only while bundling can sit outside the shared folder. Encode the volume
  // separately so Windows drives/UNC roots cannot escape or collide in the cache.
  const volumeRoot = parse(canonical).root;
  const volume = Buffer.from(process.platform === "win32" ? volumeRoot.toLowerCase() : volumeRoot).toString("hex");
  return join(root, "fs", volume, relative(volumeRoot, canonical));
};

/** Where a path inside a revision's copy came from: the inverse of `revisionSnapshotLocation`. */
export const revisionSnapshotSource = ({ root, base }: RevisionSnapshot, location: string) => {
  const tree = join(root, "tree");
  if (base && isInside(tree, location)) return join(base, relative(tree, location));
  const fs = join(root, "fs");
  if (!isInside(fs, location) || resolve(location) === resolve(fs)) return undefined;
  const [volume = "", ...rest] = relative(fs, location).split(sep);
  return join(Buffer.from(volume, "hex").toString(), ...rest);
};
