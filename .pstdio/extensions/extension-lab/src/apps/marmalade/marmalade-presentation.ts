import type { MarmaladeAction, MarmaladeLayer, MarmaladeState } from "./marmalade.types";
import { finite, range } from "./marmalade-layers";

export type MarmaladePresentation = Omit<MarmaladeState, "document">;
export type MarmaladeLayerIndex = Pick<MarmaladeLayer, "id" | "kind" | "disabled">[];
export type MarmaladePresentationAction = Extract<MarmaladeAction, { type: "select" | "tool" | "viewport" }>;
export const isMarmaladePresentationAction = (action: MarmaladeAction): action is MarmaladePresentationAction =>
  ["select", "tool", "viewport"].includes(action.type);
export const marmaladePresentation = ({ selectedIds, tool, zoom, pan }: MarmaladePresentation) => ({
  selectedIds,
  tool,
  zoom,
  pan,
});
export const marmaladeLayerIndex = (document: MarmaladeState["document"]) =>
  document.layers.map(({ id, kind, disabled }) => ({ id, kind, ...(disabled === undefined ? {} : { disabled }) }));
export const reconcileMarmaladePresentation = (values: MarmaladePresentation, layers: MarmaladeLayerIndex) => ({
  ...values,
  selectedIds: values.selectedIds.filter((id) => layers.some((layer) => layer.id === id && !layer.disabled)),
});
export const applyMarmaladePresentation = (
  current: MarmaladePresentation,
  layers: MarmaladeLayerIndex,
  action: MarmaladePresentationAction,
) => {
  const next = structuredClone(current);
  switch (action.type) {
    case "select":
      next.selectedIds = [...new Set(action.ids)];
      for (const id of next.selectedIds) {
        const layer = layers.find((layer) => layer.id === id);
        if (!layer) throw new Error(`Unknown layer: ${id}`);
        if (layer.disabled) throw new Error("The layer is unavailable");
      }
      break;
    case "tool":
      if (!["move", "text", "rectangle", "ellipse", "brush", "hand", "zoom"].includes(action.tool))
        throw new Error("Unknown tool");
      next.tool = action.tool;
      break;
    case "viewport":
      if (action.zoom !== undefined) {
        range(action.zoom, 0.25, 4);
        next.zoom = action.zoom;
      }
      if (action.pan) {
        finite(action.pan.x);
        finite(action.pan.y);
        next.pan = structuredClone(action.pan);
      }
      break;
  }
  return next;
};
