import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import { labKey, readSnapshot } from "../../lab-records";
import { createMarmaladeState } from "./marmalade-data";
import type { MarmaladeHistory } from "./marmalade-history";
import { marmaladeLayerIndex, reconcileMarmaladePresentation } from "./marmalade-presentation";
import {
  type MarmaladeDocumentRecord,
  type MarmaladePresentationRecord,
  marmaladeKeys,
  marmaladePresentationRecord,
} from "./marmalade-storage-values";

export {
  marmaladeJson,
  marmaladeKeys,
  marmaladePresentationEdits,
  marmaladePresentationRecord,
} from "./marmalade-storage-values";
export const readMarmaladePresentationRecord = async (storage: ExtensionStorageApi) => {
  const recordId = labKey(storage, marmaladeKeys.presentation);
  const record = await storage.records.get(recordId);
  const saved = record ? (record.value as unknown as MarmaladePresentationRecord) : undefined;
  const initial = marmaladePresentationRecord(createMarmaladeState());
  const value = {
    ...initial,
    ...saved,
    values: {
      ...initial.values,
      ...saved?.values,
      pan: { ...initial.values.pan, ...saved?.values?.pan },
    },
  };
  return { ...value, values: reconcileMarmaladePresentation(value.values, value.layers) };
};
export const readMarmaladeDocument = async (storage: ExtensionStorageApi) => {
  const presentation = await readMarmaladePresentationRecord(storage);
  const keys = [marmaladeKeys.document, marmaladeKeys.history].map((key) => labKey(storage, key));
  const rows = await storage.records.getMany(keys);
  const localGuards = keys.map((id, index) => ({ id, at: rows[index]?.at ?? null }));
  const [record, savedHistory] = rows;
  const stored = record ? await readSnapshot<MarmaladeDocumentRecord>(storage, record.value) : undefined;
  // Records contain authored fields; the bundled scene supplies untouched fields without a write.
  const document = { ...createMarmaladeState().document, ...stored?.document };
  const values = reconcileMarmaladePresentation(presentation.values, marmaladeLayerIndex(document));
  const history: MarmaladeHistory = {
    past: [],
    future: [],
    boundary: "",
    ...(savedHistory ? await readSnapshot<MarmaladeHistory>(storage, savedHistory.value) : {}),
  };
  return { state: { document, ...values }, history, presentation, localGuards };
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
