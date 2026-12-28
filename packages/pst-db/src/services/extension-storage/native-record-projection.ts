import { and, eq, sql } from "drizzle-orm";
import { isEmptyDocument, type StorageOwner } from "pst-sync";
import { type NativeRecordSources, setNativeFieldValue } from "pst-sync/records";
import { readTextDocumentSeed } from "pst-sync/text";
import { fingerprint, type Json, type StorageRecord } from "pst-sync-contracts";
import * as Y from "yjs";
import type { DbClient } from "../../db/connection.pglite";
import { projects, owners as recordOwners, records } from "../../db/schemas.pg";
import { dialectExpression } from "../../db/sqlite/dialect";
import { noteStoragePublication } from "./asset-collection-revision";
import { orderedAssetRevision } from "./ordered-native-assets";
import { derivedQueryValues, readDerivedQueryIndexes } from "./record-derived-fields";
import { decodeProjectionValue, encodeProjectionValue, projectionKey } from "./record-projection-codec";
import { loadResourceDocuments } from "./resource-document-persistence";
import { storageOwnerKey } from "./storage-owner-key";

type Transaction = Parameters<Parameters<DbClient["transaction"]>[0]>[0];
export type NativeProjectedRecord = StorageRecord & {
  recordLifetime?: string;
  nativeSources?: NativeRecordSources;
  nativeVersions?: Record<string, string>;
};
export const nativeDocumentId = (key: string) => JSON.stringify(["native-markdown", key]);

/** Record and text writes take this lock first so their shared SQL projections commit together. */
export const lockStorageProject = async (tx: Transaction, projectId: string) => {
  const rows = await tx.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId)).for("update");
  noteStoragePublication(projectId);
  return rows;
};

export const readNativeTextIn = async (tx: Transaction, owner: StorageOwner, key: string) => {
  const id = nativeDocumentId(key);
  const { sources } = await loadResourceDocuments(tx, owner, [id]);
  const saved = sources.get(id);
  if (!saved) return undefined;
  const document = new Y.Doc();
  try {
    for (const state of saved.states) Y.applyUpdate(document, state);
    if (isEmptyDocument(document)) return undefined;
    await readTextDocumentSeed(document);
    return document.getText("content").toString();
  } finally {
    document.destroy();
  }
};

export const materializeNativeRecord = async (record: NativeProjectedRecord, texts: Map<string, string>) => {
  if (!Object.keys(record.nativeSources ?? {}).length || record.deleted) return record;
  const value = structuredClone(record.value) as Record<string, Json>;
  const nativeVersions = { ...record.nativeVersions };
  for (const [key, source] of Object.entries(record.nativeSources!)) {
    const text = texts.get(key);
    if (text !== undefined) {
      if ("field" in source) setNativeFieldValue(value, source.field, text);
      nativeVersions[key] = await fingerprint(text);
    }
  }
  const { asset, shared, deleted, nativeSources } = record;
  return {
    ...record,
    value,
    nativeVersions,
    revision: await fingerprint({ value, asset, shared, deleted, nativeSources: nativeSources ?? {}, nativeVersions }),
  };
};

export const projectNativeRecordText = async (tx: Transaction, owner: StorageOwner, record: NativeProjectedRecord) => {
  const texts = new Map<string, string>();
  for (const key of Object.keys(record.nativeSources ?? {})) {
    const text = await readNativeTextIn(tx, owner, key);
    if (text !== undefined) texts.set(key, text);
  }
  return materializeNativeRecord(record, texts);
};

/** Only indexed bindings for this standalone text are refreshed; no record documents are loaded. */
export const refreshNativeRecordText = async (tx: Transaction, owner: StorageOwner, key: string, content: string) => {
  const rows = await tx
    .select()
    .from(records)
    .where(
      and(
        eq(records.owner_id, storageOwnerKey(owner)),
        eq(records.deleted, false),
        sql`${records.revision} IS NOT NULL`,
        dialectExpression(
          sql`${records.native_sources} ? ${projectionKey(key)}`,
          sql`EXISTS(SELECT 1 FROM json_each(${records.native_sources}) source WHERE source.key=${projectionKey(key)})`,
        ),
      ),
    );
  let changed = 0;
  const derived = await readDerivedQueryIndexes(tx, owner);
  for (const row of rows) {
    const record = await materializeNativeRecord(
      {
        recordId: row.record_id,
        exists: true,
        deleted: row.deleted,
        value: decodeProjectionValue(row.value),
        asset: decodeProjectionValue(row.asset) as StorageRecord["asset"],
        shared: decodeProjectionValue(row.shared) as StorageRecord["shared"],
        revision: row.revision!,
        nativeSources: decodeProjectionValue(row.native_sources as never) as unknown as NativeRecordSources,
        nativeVersions: row.native_versions,
      },
      new Map([[key, content]]),
    );
    if (!("asset" in record.nativeSources![key]!)) throw new Error("An ordered field must use its record text owner");
    record.revision = await orderedAssetRevision(row.revision!, record.nativeVersions ?? {});
    if (record.revision === row.revision) continue;
    await tx
      .update(records)
      .set({
        value: encodeProjectionValue(record.value),
        query_values: encodeProjectionValue(derivedQueryValues(derived, record)) as typeof row.query_values,
        revision: record.revision,
        native_versions: record.nativeVersions ?? {},
      })
      .where(and(eq(records.owner_id, storageOwnerKey(owner)), eq(records.record_id, row.record_id)));
    changed++;
  }
  if (changed)
    await tx
      .update(recordOwners)
      .set({ revision: sql`${recordOwners.revision} + 1` })
      .where(and(eq(recordOwners.id, storageOwnerKey(owner))));
  return changed;
};
