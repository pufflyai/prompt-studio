import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import {
  NativeSourcePendingError,
  type StorageObserver,
  type StorageOwner,
  StorageRevisionChangedError,
} from "pst-sync";
import {
  type NativeRecordSources,
  nativeAssetBindingBaseline,
  nativeFieldValue,
  recordTextBindingUpdate,
} from "pst-sync/records";
import { importTextSource } from "pst-sync/text";
import { runDocumentTransaction } from "../../legacy/services/extension-storage/document-persistence";
import { nativeDocumentId, readNativeTextIn } from "../../legacy/services/extension-storage/native-record-projection";
import { lockRecordOwner, saveRecordChanges } from "../../legacy/services/extension-storage/record-changes";
import { readProjectedRecords } from "../../legacy/services/extension-storage/record-point-queries";
import { resourceDocumentId } from "../../legacy/services/extension-storage/resource-document-persistence";
import { storageOwnerKey } from "../../legacy/services/extension-storage/storage-owner-key";
import type { DbClient } from "../connection.pglite";
import { documents } from "../schemas/documents";
import { nativeSourceAddressIn } from "./native-source-address";
import { queueRecordUpload } from "./record-outbox";

type SourceInput = { recordId: string; documentKey: string; sourceKey?: string; field?: string; content?: string };
type SourceRecord = Awaited<ReturnType<typeof readProjectedRecords>>[number];
type Transaction = Parameters<Parameters<DbClient["transaction"]>[0]>[0];
const initialSource = (record: Awaited<ReturnType<typeof readProjectedRecords>>[number], input: SourceInput) => {
  if (input.field) {
    const value = nativeFieldValue(record.value, input.field);
    if (typeof value !== "string") throw new Error("A native text field must contain a string");
    if (input.content !== undefined && input.content !== value)
      throw new Error("A native file view must load its full source bytes");
    return { source: { field: input.field, original: value }, content: value };
  }
  if (!record.asset || input.content === undefined)
    throw new Error("A native file source needs its original asset bytes");
  const bytes = new TextEncoder().encode(input.content);
  if (
    bytes.byteLength !== record.asset.byteLength ||
    createHash("sha256").update(bytes).digest("hex") !== record.asset.sha256
  )
    throw new Error("A native file view must load its full source bytes");
  return { source: { asset: record.asset }, content: input.content };
};
const sameSource = (source: NativeRecordSources[string], field?: string) =>
  field ? "field" in source && source.field === field : "asset" in source;
const existingBinding = async (
  tx: Transaction,
  owner: StorageOwner,
  input: SourceInput,
  record: SourceRecord,
  sources: NativeRecordSources,
) => {
  const existing = Object.entries(sources).find(([, source]) => sameSource(source, input.field));
  if (!existing) return false;
  if (existing[0] !== input.documentKey) throw new Error("The source already belongs to another text document");
  if (input.content !== undefined) {
    const content = input.field
      ? nativeFieldValue(record.value, input.field)
      : await readNativeTextIn(tx, owner, input.documentKey);
    if (content === undefined) throw new NativeSourcePendingError();
    if (content !== input.content) throw new Error("A native file view must load its full source bytes");
  }
  return true;
};
const sourceLifetime = (record: Awaited<ReturnType<typeof readProjectedRecords>>[number]) => {
  if (!record.exists || record.deleted) throw new Error("The text source no longer exists");
  if (!("recordLifetime" in record) || !record.recordLifetime) throw new NativeSourcePendingError();
  return record.recordLifetime;
};

/** Attach a source with a metadata-only CRDT delta; editor opening never loads a record document. */
export const bindNativeRecordSource = async (
  db: DbClient,
  owner: StorageOwner,
  input: SourceInput,
  observer?: StorageObserver,
) =>
  db.transaction(async (tx) => {
    const revision = await lockRecordOwner(tx, owner);
    const address = await nativeSourceAddressIn(tx, owner, {
      recordId: input.recordId,
      documentKey: input.sourceKey ?? input.documentKey,
    });
    if (input.sourceKey && address.documentKey !== input.documentKey) throw new StorageRevisionChangedError();
    input = { ...input, documentKey: address.documentKey };
    const [record] = await readProjectedRecords(tx, owner, [input.recordId]);
    const lifetime = sourceLifetime(record);
    const sources = ("nativeSources" in record ? record.nativeSources : {}) ?? {};
    const expected = observer?.expected?.(owner, input.recordId);
    if (expected !== undefined && expected !== record.revision) throw new StorageRevisionChangedError();
    if (await existingBinding(tx, owner, input, record, sources)) {
      return { changed: false, record, ...address };
    }
    const original = initialSource(record, input);
    const { content } = original;
    const native = await runDocumentTransaction(
      tx,
      {
        owner,
        address: {
          workbench_id: owner.workbenchId,
          extension_id: owner.extensionId,
          document_id: nativeDocumentId(input.documentKey),
        },
      },
      async ({ document }) => importTextSource(document, input.documentKey, content),
    );
    const body =
      "asset" in original.source
        ? {
            ...original.source,
            baseline: Buffer.from(await nativeAssetBindingBaseline(native.document, content)).toString("base64"),
          }
        : original.source;
    const source = { ...body, lifetime };
    native.document.destroy();
    const id = resourceDocumentId(input.recordId);
    const [head] = await tx
      .select({ revision: documents.revision, folded: documents.folded_revision })
      .from(documents)
      .where(and(eq(documents.owner_id, storageOwnerKey(owner)), eq(documents.key, id)));
    if (!head) throw new Error("The source record needs its storage upgrade before binding");
    const update = recordTextBindingUpdate(input.recordId, input.documentKey, source);
    const prepared = {
      id,
      revision: head.revision + 1,
      foldedRevision: head.folded,
      checkpoint: null,
      update,
      record: { ...record, nativeSources: { ...sources, [input.documentKey]: source } },
    };
    await saveRecordChanges(tx, owner, revision, [prepared]);
    await queueRecordUpload(tx, owner, [prepared]);
    const [saved] = await readProjectedRecords(tx, owner, [input.recordId]);
    return { changed: true, record: saved, ...address };
  });
