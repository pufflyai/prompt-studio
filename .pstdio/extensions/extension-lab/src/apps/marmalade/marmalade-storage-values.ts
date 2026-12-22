import { diffEditingState, type JsonObject } from "@pstdio/sdk/extensions";
import type { MarmaladeState } from "./marmalade.types";
import {
  type MarmaladeLayerIndex,
  type MarmaladePresentation,
  marmaladeLayerIndex,
  marmaladePresentation,
  reconcileMarmaladePresentation,
} from "./marmalade-presentation";

export const marmaladeKeys = {
  document: "marmalade:document:great-wave",
  history: "marmalade:history",
  presentation: "marmalade:presentation",
};
export interface MarmaladeDocumentRecord {
  version: 2;
  document: MarmaladeState["document"];
}
export interface MarmaladePresentationRecord {
  version: 1;
  documentId: string;
  values: MarmaladePresentation;
  layers: MarmaladeLayerIndex;
}
export const marmaladeJson = (value: object) => JSON.parse(JSON.stringify(value)) as JsonObject;
export const marmaladePresentationRecord = (state: MarmaladeState) => {
  const layers = marmaladeLayerIndex(state.document);
  return {
    version: 1,
    documentId: state.document.id,
    values: reconcileMarmaladePresentation(marmaladePresentation(state), layers),
    layers,
  } satisfies MarmaladePresentationRecord;
};
export const marmaladePresentationEdits = (before: MarmaladePresentation, after: MarmaladePresentation) =>
  Object.fromEntries(diffEditingState(before, after).map(({ path, value }) => [`/values/${path.join("/")}`, value]));
