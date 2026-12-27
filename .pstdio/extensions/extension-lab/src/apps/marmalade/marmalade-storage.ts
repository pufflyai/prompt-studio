import type { ExtensionStorageApi, RecordView } from "@pstdio/sdk/extensions";
import { labKey, labRows, readSnapshot, snapshot } from "../../lab-records";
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
  marmaladeJson,
  marmaladeKeys,
  marmaladePresentationEdits,
  marmaladePresentationRecord,
} from "./marmalade-storage-values";

export const marmaladeDocumentSnapshot = async (
  storage: ExtensionStorageApi,
  document: MarmaladeState["document"],
  createdAt?: string,
) => {
  const now = new Date().toISOString();
  return {
    ...(document.id === marmaladeSampleId ? {} : { kind: marmaladeDocumentRecordKind, createdAt: createdAt ?? now }),
    editedAt: now,
    ...(await snapshot(storage, { version: 2, document })),
  };
};

const startingState = (documentId: string) =>
  documentId === marmaladeSampleId ? createMarmaladeState() : createBlankMarmaladeState(documentId, "Untitled");

const presentationRecord = (documentId: string, record?: RecordView) => {
  const saved = record?.value as unknown as MarmaladePresentationRecord | undefined;
  const initial = marmaladePresentationRecord(startingState(documentId));
  // Named fields drop anything an earlier version stored beside them.
  const { selectedIds, tool, zoom, pan } = { ...initial.values, ...saved?.values };
  const layers = saved?.layers ?? initial.layers;
  const values = { selectedIds, tool, zoom, pan: { ...initial.values.pan, ...pan } };
  return { ...initial, ...saved, layers, values: reconcileMarmaladePresentation(values, layers) };
};

export const readMarmaladePresentationRecord = async (storage: ExtensionStorageApi, documentId: string) => {
  const keys = marmaladeKeys(documentId);
  const [document, presentation] = await storage.records.getMany(
    [keys.document, keys.presentation].map((key) => labKey(storage, key)),
  );
  if (!document && documentId !== marmaladeSampleId) throw new Error("This document no longer exists.");
  return presentationRecord(documentId, presentation);
};

const documentEntry = async (storage: ExtensionStorageApi, row: RecordView) => {
  const { document } = await readSnapshot<MarmaladeDocumentRecord>(storage, row.value);
  return {
    document,
    createdAt: typeof row.value.createdAt === "string" ? row.value.createdAt : undefined,
    editedAt: typeof row.value.editedAt === "string" ? row.value.editedAt : undefined,
  };
};

export const readMarmaladeEntry = async (storage: ExtensionStorageApi, documentId: string) => {
  const row = await storage.records.get(labKey(storage, marmaladeKeys(documentId).document));
  const entry = row ? await documentEntry(storage, row) : undefined;
  if (documentId !== marmaladeSampleId) return entry;
  // The bundled sample supplies any fields an earlier version left untouched.
  return { ...entry, document: { ...createMarmaladeState().document, ...entry?.document } };
};

export const readMarmaladeDocument = async (storage: ExtensionStorageApi, documentId: string) => {
  const keys = marmaladeKeys(documentId);
  const ids = [keys.document, keys.history, keys.presentation].map((key) => labKey(storage, key));
  const rows = await storage.records.getMany(ids);
  const [record, savedHistory, savedPresentation] = rows;
  if (!record && documentId !== marmaladeSampleId) throw new Error("This document no longer exists.");
  const [stored, historyRecord] = await Promise.all([
    record && documentEntry(storage, record),
    savedHistory && readSnapshot<MarmaladeHistory>(storage, savedHistory.value),
  ]);
  const presentation = presentationRecord(documentId, savedPresentation);
  const document = { ...startingState(documentId).document, ...stored?.document };
  const values = reconcileMarmaladePresentation(presentation.values, marmaladeLayerIndex(document));
  const history: MarmaladeHistory = { ...emptyMarmaladeHistory, ...historyRecord };
  const localGuards = ids.slice(0, 2).map((id, index) => ({ id, at: rows[index]?.at ?? null }));
  return { state: { document, ...values }, history, presentation, localGuards, createdAt: stored?.createdAt };
};

/** Every document in the project: the latest work first, then the untouched sample. */
export const readMarmaladeDocuments = async (storage: ExtensionStorageApi) => {
  const sample = await readMarmaladeEntry(storage, marmaladeSampleId);
  const entries = sample ? [sample] : [];
  for await (const row of labRows(storage, "marmalade")) {
    if (row.value.kind !== marmaladeDocumentRecordKind) continue;
    entries.push(await documentEntry(storage, row));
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
