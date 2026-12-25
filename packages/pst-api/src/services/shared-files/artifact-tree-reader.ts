import { posix } from "node:path";
import type { ArtifactStorage as Storage } from "./artifact-storage";
import { type createFileProjectionIO, sameFile } from "./file-io";
import type { fileProjection } from "./file-state";
import { createFileTree, fileRecordId, within } from "./file-tree";

/** Listings come from shared data even while an older source keeps private disk edits. */
export const artifactTreeReader = (storage: Storage, prefix: string, roots: string[]) => {
  const tree = createFileTree(roots);
  const entries = async () =>
    [...tree.active(await storage.records.list('["artifact-file",')).live.values()].filter((entry) =>
      within(entry.node.path, prefix),
    );
  const relative = (path: string) => posix.relative(prefix, path);
  return {
    list: async (pattern = "**/*") => {
      const glob = new Bun.Glob(pattern);
      return (await entries())
        .flatMap(({ node, record }) =>
          node.kind === "file" && glob.match(relative(node.path))
            ? [
                {
                  path: relative(node.path),
                  size: record.document?.byteLength ?? record.asset?.byteLength,
                  updatedAt: node.updatedAt,
                },
              ]
            : [],
        )
        .sort((a, b) => a.path.localeCompare(b.path));
    },
    listDirs: async (path: string) =>
      (await entries())
        .filter(({ node }) => node.kind === "directory" && posix.dirname(node.path) === path)
        .map(({ node }) => relative(node.path))
        .sort(),
  };
};

export const readPathEntries = ({ records }: Storage, paths: string[]) => {
  const ids = paths.map(fileRecordId);
  return records.readMany ? records.readMany(ids) : Promise.all(ids.map((id) => records.read(id)));
};

export const createImportCheck = (input: {
  assertBoundary: (path: string) => Promise<void>;
  prefix: string;
  tree: ReturnType<typeof createFileTree>;
  open: () => Promise<Storage>;
  projection: ReturnType<typeof fileProjection>;
  io: ReturnType<typeof createFileProjectionIO>;
}) => {
  const { assertBoundary, prefix, tree, open, projection, io } = input;
  // A point read can reuse its projection when both the journal and local bytes still match.
  // Recheck ancestors and the real-path boundary each time; remote edits and deletes fall back
  // to reconciliation, as do external filesystem edits and cold reads.
  return async (path: string, source: "read" | "watch" = "read") => {
    await assertBoundary(posix.relative(prefix, path));
    const paths = [...tree.ancestors(path), path];
    const storage = await open();
    const state = await projection.read(paths);
    if (paths.some((current) => !state[current]?.node)) return;
    const records = await readPathEntries(storage, paths);
    for (const [index, current] of paths.entries()) {
      const previous = state[current];
      // A reported directory can have different children even when its kind matches.
      if (!previous?.node || (source === "watch" && current === path && previous.node.kind === "directory")) return;
      const record = records[index];
      if (!record.exists || record.deleted || record.revision !== previous.revision) return;
      const disk = await io.source(current);
      if (!disk || !sameFile(disk, { kind: previous.node.kind, hash: previous.hash })) return;
    }
    return { storage, records };
  };
};
