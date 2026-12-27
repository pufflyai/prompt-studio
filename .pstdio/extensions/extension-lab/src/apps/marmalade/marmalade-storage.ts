import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import type { MarmaladeState } from "./marmalade.types";
import { createBlankMarmaladeState, createMarmaladeState, marmaladeSampleId } from "./marmalade-data";
import { emptyMarmaladeHistory, type MarmaladeHistory } from "./marmalade-history";
import { marmaladeLayerIndex, reconcileMarmaladePresentation } from "./marmalade-presentation";
import {
  type MarmaladeDocumentRecord,
  type MarmaladePresentationRecord,
  marmaladeDocumentRecordKind,
  marmaladeKeys,
  marmaladePresentationRecord,
} from "./marmalade-storage-values";

export {
  assertMarmaladeSaved,
  marmaladeDocumentEdits,
  marmaladeJson,
  marmaladeKeys,
  marmaladePresentationEdits,
  marmaladePresentationRecord,
} from "./marmalade-storage-values";

const readRecord = async <Value>(storage: ExtensionStorageApi, key: string) => {
  const record = await storage.records.read(storage.records.id(key));
  return record.exists && !record.deleted ? (record.value as unknown as Value) : undefined;
};
const readDocumentRecord = async (storage: ExtensionStorageApi, documentId: string) => {
  const stored = await readRecord<MarmaladeDocumentRecord>(storage, marmaladeKeys(documentId).document);
  if (!stored && documentId !== marmaladeSampleId) throw new Error("This document no longer exists.");
  return stored;
};
// Records contain authored fields; the starting scene supplies untouched fields without a write.
const startingState = (documentId: string) =>
  documentId === marmaladeSampleId ? createMarmaladeState() : createBlankMarmaladeState(documentId, "Untitled");

export const readMarmaladePresentationRecord = async (storage: ExtensionStorageApi, documentId: string) => {
  await readDocumentRecord(storage, documentId);
  const saved = await readRecord<MarmaladePresentationRecord>(storage, marmaladeKeys(documentId).presentation);
  const initial = marmaladePresentationRecord(startingState(documentId));
  // Named fields drop anything an earlier version stored beside them.
  const { selectedIds, tool, zoom, pan } = { ...initial.values, ...saved?.values };
  const layers = saved?.layers ?? initial.layers;
  const values = { selectedIds, tool, zoom, pan: { ...initial.values.pan, ...pan } };
  return { ...initial, ...saved, layers, values: reconcileMarmaladePresentation(values, layers) };
};
export const readMarmaladeDocument = async (storage: ExtensionStorageApi, documentId: string) => {
  const [stored, presentation, savedHistory] = await Promise.all([
    readDocumentRecord(storage, documentId),
    readMarmaladePresentationRecord(storage, documentId),
    readRecord<MarmaladeHistory>(storage, marmaladeKeys(documentId).history),
  ]);
  const document = { ...startingState(documentId).document, ...stored?.document };
  const values = reconcileMarmaladePresentation(presentation.values, marmaladeLayerIndex(document));
  const history: MarmaladeHistory = { ...emptyMarmaladeHistory, ...savedHistory };
  return { state: { document, ...values }, history, presentation };
};

export interface MarmaladeDocumentEntry {
  document: MarmaladeState["document"];
  createdAt?: string;
  editedAt?: string;
}
/** Every document in the project: the latest work first, then the untouched sample. */
export const readMarmaladeDocuments = async (storage: ExtensionStorageApi) => {
  const [records, sample] = await Promise.all([storage.records.list(), readDocumentRecord(storage, marmaladeSampleId)]);
  const entries: MarmaladeDocumentEntry[] = [
    { document: { ...createMarmaladeState().document, ...sample?.document }, editedAt: sample?.editedAt },
  ];
  for (const record of records) {
    const value = record.value as unknown as MarmaladeDocumentRecord | null;
    if (record.deleted || value?.kind !== marmaladeDocumentRecordKind) continue;
    entries.push({ document: value.document, createdAt: value.createdAt, editedAt: value.editedAt });
  }
  return entries.sort((a, b) => (b.editedAt ?? "").localeCompare(a.editedAt ?? ""));
};
export const marmaladeViewState = (
  state: Awaited<ReturnType<typeof readMarmaladeDocument>>["state"],
  history: MarmaladeHistory,
) => ({
  ...state,
  history: { undo: history.past.length, redo: history.future.length, boundary: history.boundary },
});
const pending = new Map<string, Promise<unknown>>();
/** All read and mutation entry points retain the existing same-host domain order. */
export const inMarmaladeOrder = async <T>(projectId: string, run: () => Promise<T>) => {
  const next = (pending.get(projectId) ?? Promise.resolve()).catch(() => undefined).then(run);
  pending.set(projectId, next);
  try {
    return await next;
  } finally {
    if (pending.get(projectId) === next) pending.delete(projectId);
  }
};
