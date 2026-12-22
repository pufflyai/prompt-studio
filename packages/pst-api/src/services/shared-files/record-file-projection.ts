import { artifactFileNodeSchema } from "pst-api-contracts";
import type { createRecordProjectionStore } from "../record-storage/projections";
import type { RecordsOwner } from "../records/types";
import type { FileProjection } from "./file-state";
import { fileRecordId, within } from "./file-tree";

export const artifactProjectionGeneration = "artifact-node-v1";
export const recordFileProjection = (
  store: ReturnType<typeof createRecordProjectionStore>,
  owner: RecordsOwner,
  root: string,
  signal?: AbortSignal,
) => {
  const address = (path: string) => ({ owner, itemId: fileRecordId(path), textPath: "/node", path, root });
  const readNode = async (path: string) => {
    const row = await store.read(address(path), signal);
    if (!row) return;
    if (row.pending || row.baseline.generation !== artifactProjectionGeneration)
      throw new Error("Artifact baseline needs recovery");
    const { revision, state: bytes, contentSha256: hash } = row.baseline;
    const node = bytes ? artifactFileNodeSchema.parse(JSON.parse(new TextDecoder().decode(bytes))) : null;
    if ((node && node.path !== path) || (node?.kind === "file") !== Boolean(hash))
      throw new Error("Invalid artifact baseline");
    return { revision, node, hash };
  };
  return {
    async read(paths?: string[], descendantsOf?: string) {
      const selected = new Set(paths);
      if (!paths || descendantsOf) {
        for await (const path of store.paths(owner.projectId, root, signal)) {
          if (!descendantsOf || within(path, descendantsOf)) selected.add(path);
        }
      }
      const state: FileProjection = Object.create(null);
      for (const path of selected) {
        const entry = await readNode(path);
        if (entry) state[path] = entry;
      }
      return state;
    },
    async write(changes: FileProjection) {
      for (const [path, { node, hash, revision }] of Object.entries(changes)) {
        await store.recordInstalled(
          address(path),
          {
            generation: artifactProjectionGeneration,
            revision,
            contentSha256: hash,
            state: node ? new TextEncoder().encode(JSON.stringify(node)) : null,
          },
          signal,
        );
      }
    },
  };
};
