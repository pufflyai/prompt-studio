import { artifactFileNodeSchema, assetReferenceSchema } from "pst-api-contracts";
import type { RecordEdit, Records, RecordView } from "pst-api-contracts/extension-kernel";
import { initialRecordRevision, type NativeRecordSources } from "pst-sync/records";
import type { StorageGroup, StorageRecord } from "pst-sync-contracts";
import { z } from "zod";
import type { LegacyStorage } from "../../features/legacy-storage";
import { requestHash } from "../records/identity";
import type { RecordsOwner, RecordsService } from "../records/types";
import { fileRecordId } from "./file-tree";

type Entry = Pick<StorageRecord, "recordId" | "exists" | "revision" | "asset" | "deleted" | "value"> & {
  nativeSources?: NativeRecordSources;
};
type LegacyRecords = Awaited<ReturnType<LegacyStorage["open"]>>["records"];
export interface ArtifactStorage {
  records: {
    read(id: string): Promise<Entry>;
    list(prefix: string): Promise<Entry[]>;
    commit(group: StorageGroup): Promise<unknown>;
    writeTextAsset?: LegacyRecords["writeTextAsset"];
  };
}

export const artifactRecordKind = "pstdio.artifact-file";
const kind = artifactRecordKind;
export const fileValue = z.strictObject({
  node: artifactFileNodeSchema.nullable(),
  bytes: z.strictObject({ $asset: assetReferenceSchema }).nullable(),
  change: z.union([z.uuid(), z.string().regex(/^legacy:[0-9a-f]{64}$/)]),
});
// A sibling write must claim its parent without changing the directory's identity.
// A replacement directory carries a new ID, even at the same path.
export const artifactRecordRevision = (recordId: string, raw: RecordView["value"]) => {
  const { node } = fileValue.parse(raw);
  return requestHash([recordId, node?.kind === "directory" ? node : raw]);
};
const parseEntry = (recordId: string, row?: RecordView): Entry => {
  if (!row)
    return { recordId, exists: false, deleted: false, value: null, asset: null, revision: initialRecordRevision() };
  if (row.kind !== kind) throw new Error("Artifact file ID is already in use");
  const { node, bytes } = fileValue.parse(row.value);
  if ((node && fileRecordId(node.path) !== recordId) || (node?.kind === "file") !== Boolean(bytes))
    throw new Error("Invalid artifact identity or file reference");
  return {
    recordId,
    exists: true,
    deleted: !node,
    value: node,
    asset: bytes?.$asset ?? null,
    revision: artifactRecordRevision(recordId, row.value),
  };
};
const listFiles = async (records: Records, prefix: string) => {
  const result: Entry[] = [];
  let after: string | undefined;
  do {
    const page = await records.query({ kind, limit: 100, after });
    for (const row of page.rows) if (row.id.startsWith(prefix)) result.push(parseEntry(row.id, row));
    after = page.next ?? undefined;
  } while (after);
  return result;
};

// The path is stable across re-creation. A cleared slot retains its change identity,
// so a delayed write cannot overwrite a later delete or a new file at the same path.
export const openRecordArtifacts = async (service: RecordsService, owner: RecordsOwner): Promise<ArtifactStorage> => {
  const records = service.forOwner(owner);
  const read = async (id: string) => parseEntry(id, await records.get(id));
  return {
    records: {
      read,
      list: (prefix) => listFiles(records, prefix),
      async commit(group) {
        const { at } = await records.query({ kind, limit: 1 });
        const edits: RecordEdit[] = [];
        for (const edit of group.edits) {
          const { recordId: id } = edit;
          const current = await read(id);
          if ((edit.expectedRevision ?? edit.observedRevision) !== current.revision)
            throw new Error("An artifact changed in another workspace. The local file was kept.");
          const node = edit.deleted ? null : artifactFileNodeSchema.parse(edit.replace);
          if (node && fileRecordId(node.path) !== id) throw new Error("Artifact path does not match its slot");
          const bytes = edit.asset ? { $asset: edit.asset } : null;
          const replace = fileValue.parse({ node, bytes, change: crypto.randomUUID() });
          edits.push({ id, kind, replace });
        }
        const result = await records.commit({ operationId: group.operationId, edits, conditional: true, observed: at });
        if (result.state === "refused") throw new Error("Artifact files changed while saving");
      },
    },
  };
};
