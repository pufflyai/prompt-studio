import { createHash } from "node:crypto";
import { artifactFileNodeSchema, assetReferenceSchema } from "pst-api-contracts";
import type { RecordEdit, Records, RecordView } from "pst-api-contracts/extension-kernel";
import { initialRecordRevision, type NativeRecordSources } from "pst-sync/records";
import type { StorageGroup, StorageRecord } from "pst-sync-contracts";
import { z } from "zod";
import type { LegacyStorage } from "../../features/legacy-storage";
import { requestHash } from "../records/identity";
import type { RecordsOwner, RecordsService } from "../records/types";
import { fileRecordId } from "./file-tree";
import { assertStorageRecord } from "./storage-observation";

type Entry = Pick<StorageRecord, "recordId" | "exists" | "revision" | "asset" | "deleted" | "value"> & {
  nativeSources?: NativeRecordSources;
  document?: { id: string; text: string; hash: string; byteLength: number; key: string };
};
type LegacyRecords = Awaited<ReturnType<LegacyStorage["open"]>>["records"];
export interface ArtifactStorage {
  records: {
    read(id: string): Promise<Entry>;
    readMany?(ids: string[]): Promise<Entry[]>;
    list(prefix: string): Promise<Entry[]>;
    commit(group: StorageGroup): Promise<unknown>;
    writeTextAsset?: LegacyRecords["writeTextAsset"];
  };
}

export const artifactRecordKind = "pstdio.artifact-file";
export const artifactDocumentKind = "pstdio.artifact-document";
export const artifactTextDigest = (text: string) => createHash("sha256").update(text).digest("hex");
const kind = artifactRecordKind;
export const fileValue = z.strictObject({
  node: artifactFileNodeSchema.nullable(),
  documentId: z.string().optional(),
  bytes: z.strictObject({ $asset: assetReferenceSchema }).nullable(),
  change: z.union([z.uuid(), z.string().regex(/^legacy:[0-9a-f]{64}$/)]),
});
// A sibling write must claim its parent without changing the directory's identity.
// A replacement directory carries a new ID, even at the same path.
export const artifactRecordRevision = (recordId: string, raw: RecordView["value"], digest?: string) => {
  if (digest) return requestHash([recordId, raw, digest]);
  const { node } = fileValue.parse(raw);
  return requestHash([recordId, node?.kind === "directory" ? node : raw]);
};
export const readArtifactEntry = async (records: Records, recordId: string, row?: RecordView): Promise<Entry> => {
  if (!row)
    return { recordId, exists: false, deleted: false, value: null, asset: null, revision: initialRecordRevision() };
  if (row.kind !== kind) throw new Error("Artifact file ID is already in use");
  const { node, bytes, documentId } = fileValue.parse(row.value);
  if ((node && fileRecordId(node.path) !== recordId) || (node?.kind === "file") !== Boolean(bytes))
    throw new Error("Invalid artifact identity or file reference");
  let document: Entry["document"];
  if (documentId !== undefined) {
    const doc = await records.get(documentId);
    if (
      !bytes ||
      doc?.kind !== artifactDocumentKind ||
      doc.value.file !== recordId ||
      typeof doc.value.text !== "string" ||
      typeof doc.value.key !== "string"
    )
      throw new Error("Invalid artifact text binding");
    const { text, key } = doc.value;
    document = { id: documentId, text, key, hash: artifactTextDigest(text), byteLength: Buffer.byteLength(text) };
  }
  return {
    document,
    recordId,
    exists: true,
    deleted: !node,
    value: node,
    asset: bytes?.$asset ?? null,
    revision: artifactRecordRevision(recordId, row.value, document?.hash),
  };
};
const listFiles = async (records: Records, prefix: string) => {
  const result: Entry[] = [];
  let after: string | undefined;
  do {
    const page = await records.query({ kind, limit: 100, after });
    for (const row of page.rows)
      if (row.id.startsWith(prefix)) result.push(await readArtifactEntry(records, row.id, row));
    after = page.next ?? undefined;
  } while (after);
  return result;
};

// The path is stable across re-creation. A cleared slot retains its change identity,
// so a delayed write cannot overwrite a later delete or a new file at the same path.
export const openRecordArtifacts = async (
  service: RecordsService,
  owner: RecordsOwner,
  readBytes: (asset: NonNullable<Entry["asset"]>) => Promise<ArrayBuffer>,
): Promise<ArtifactStorage> => {
  const records = service.forOwner(owner);
  const read = async (id: string) => readArtifactEntry(records, id, await records.get(id));
  const append = async (edits: RecordEdit[], edit: StorageGroup["edits"][number]) => {
    const { recordId: id } = edit;
    const current = await read(id);
    // A provider can run after a peer has edited the document. Its original
    // observation, not a second read inside the provider, fences the write.
    assertStorageRecord({ workbenchId: owner.projectId, extensionId: owner.ownerId }, current);
    if ((edit.expectedRevision ?? edit.observedRevision) !== current.revision)
      throw new Error("An artifact changed in another workspace. The local file was kept.");
    const node = edit.deleted ? null : artifactFileNodeSchema.parse(edit.replace);
    if (node && fileRecordId(node.path) !== id) throw new Error("Artifact path does not match its slot");
    const bytes = edit.asset ? { $asset: edit.asset } : null;
    const doc = current.document;
    if (doc) {
      const address = { id: doc.id, kind: artifactDocumentKind };
      if (!bytes) edits.push({ ...address, delete: true });
      else {
        const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await readBytes(bytes.$asset));
        edits.push({ ...address, replace: { file: id, key: doc.key, text } });
      }
    }
    const replace = fileValue.parse({
      node,
      bytes,
      change: crypto.randomUUID(),
      ...(doc && bytes ? { documentId: doc.id } : {}),
    });
    edits.push({ id, kind, replace });
  };
  return {
    records: {
      read,
      async readMany(ids) {
        const entries: Entry[] = [];
        for (let start = 0; start < ids.length; start += 100) {
          const page = ids.slice(start, start + 100);
          const rows = await records.getMany(page);
          for (const [i, id] of page.entries()) entries.push(await readArtifactEntry(records, id, rows[i]));
        }
        return entries;
      },
      list: (prefix) => listFiles(records, prefix),
      async commit(group) {
        const { at } = await records.query({ kind, limit: 1 });
        const edits: RecordEdit[] = [];
        for (const edit of group.edits) {
          await append(edits, edit);
        }
        const result = await records.commit({ operationId: group.operationId, edits, conditional: true, observed: at });
        if (result.state === "refused") throw new Error("Artifact files changed while saving");
      },
    },
  };
};
