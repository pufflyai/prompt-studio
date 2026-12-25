import type { MarmaladeAction, MarmaladeDocumentSettings, MarmaladeLayer, MarmaladeState } from "./marmalade.types";
import { marmaladeBlendModes } from "./marmalade-blend-modes";
import { setMarmaladeProperties, validateColor, validateLayerDimension } from "./marmalade-layer-properties";
import {
  defaultAdjustments,
  editable,
  findLayer,
  finite,
  marmaladeAncestors,
  range,
  selectedBlock,
  selectedRoots,
  setMarmaladeParent,
} from "./marmalade-layers";

const validateStroke = (points: [number, number][] | undefined) => {
  if (!Array.isArray(points) || points.length < 2) throw new Error("A stroke needs two points");
  for (const point of points) {
    if (!Array.isArray(point) || point.length !== 2) throw new Error("Use coordinate pairs");
    point.forEach(finite);
  }
};
const create = (state: MarmaladeState, action: Extract<MarmaladeAction, { type: "create" }>) => {
  if (!["text", "rectangle", "ellipse", "brush"].includes(action.kind)) throw new Error("Unknown layer kind");
  finite(action.x);
  finite(action.y);
  const width = action.width ?? 240;
  const height = action.height ?? (action.kind === "text" ? 48 : 160);
  validateLayerDimension(width);
  validateLayerDimension(height);
  const fill = action.color ?? "#f4b860";
  validateColor(fill);
  range(action.strokeWidth ?? 8, 1, 100);
  if (action.kind === "brush") validateStroke(action.points);
  if (
    action.id !== undefined &&
    (typeof action.id !== "string" ||
      !action.id.length ||
      state.document.layers.some((layer) => layer.id === action.id))
  )
    throw new Error("Use a unique layer ID");
  const names = { text: "Text", rectangle: "Rectangle", ellipse: "Ellipse", brush: "Brush stroke" };
  const layer: MarmaladeLayer = {
    id: action.id ?? crypto.randomUUID(),
    name: names[action.kind],
    kind: "shape",
    shape: "rectangle",
    x: action.x,
    y: action.y,
    width,
    height,
    visible: true,
    locked: false,
    opacity: 1,
    color: fill,
  };
  if (action.kind === "text")
    Object.assign(layer, {
      kind: "text",
      text: "Your text",
      fontSize: 40,
      // White type suits the sample's dark artwork and would vanish on a filled artboard.
      color: action.color ?? (state.document.background ? "#1a1a1a" : "#ffffff"),
    });
  if (action.kind === "ellipse") layer.shape = "ellipse";
  if (action.kind === "brush")
    Object.assign(layer, {
      kind: "brush",
      points: structuredClone(action.points),
      strokeWidth: action.strokeWidth ?? 8,
    });
  state.document.layers.unshift(layer);
  state.selectedIds = [layer.id];
};
const properties = (state: MarmaladeState, action: Extract<MarmaladeAction, { type: "properties" }>) => {
  const layer = findLayer(state, action.id);
  editable(state, layer);
  setMarmaladeProperties(layer, action.changes);
};
const adjustments = (state: MarmaladeState, action: Extract<MarmaladeAction, { type: "adjustments" }>) => {
  const layer = findLayer(state, action.id);
  editable(state, layer);
  if (layer.kind !== "image") throw new Error("Select an image layer");
  const next = { ...defaultAdjustments, ...layer.adjustments };
  for (const [key, value] of Object.entries(action.changes)) {
    if (!(key in defaultAdjustments)) throw new Error("Unknown adjustment");
    range(value, 0, key === "blur" ? 30 : 200);
    Object.assign(next, { [key]: value });
  }
  layer.adjustments = next;
};
const documentSettings = (state: MarmaladeState, changes: Partial<MarmaladeDocumentSettings>) => {
  for (const [key, value] of Object.entries(changes)) {
    if (key === "title") {
      if (typeof value !== "string" || !value.trim()) throw new Error("Give the document a title");
      state.document.title = value.trim();
    } else if (key === "width" || key === "height") {
      validateLayerDimension(value);
      state.document[key] = value as number;
    } else if (key === "background") {
      if (value !== "") validateColor(value);
      state.document.background = value as string;
    } else throw new Error("Unknown document setting");
  }
};
const selectionAction = (state: MarmaladeState, type: "duplicate" | "delete" | "group" | "ungroup") => {
  const roots = selectedRoots(state);
  if (!roots.length) throw new Error("Select a layer");
  const block = selectedBlock(state);
  for (const layer of block) editable(state, layer);
  if (type === "delete") {
    state.document.layers = state.document.layers.filter((layer) => !block.includes(layer));
    state.selectedIds = [];
  } else if (type === "duplicate") {
    const ids = new Map(block.map((layer) => [layer.id, crypto.randomUUID()]));
    const copies = block.map((layer) => {
      const copy = {
        ...structuredClone(layer),
        id: ids.get(layer.id)!,
        name: `${layer.name} copy`,
        x: layer.x + 20,
        y: layer.y + 20,
      };
      setMarmaladeParent(copy, ids.get(layer.parentId ?? "") ?? layer.parentId);
      return copy;
    });
    const copiesById = new Map(block.map((layer, index) => [layer.id, copies[index]]));
    const subtrees = new Map(
      roots.map((root) => [
        root.id,
        block
          .filter((layer) => layer === root || marmaladeAncestors(state, layer).includes(root))
          .map((layer) => copiesById.get(layer.id)!),
      ]),
    );
    state.document.layers = state.document.layers.flatMap((layer) => [...(subtrees.get(layer.id) ?? []), layer]);
    state.selectedIds = roots.map((layer) => ids.get(layer.id)!);
  } else if (type === "group") {
    if (!roots.every((layer) => layer.parentId === roots[0].parentId))
      throw new Error("Select layers in the same group");
    const group: MarmaladeLayer = {
      id: crypto.randomUUID(),
      name: "Group",
      kind: "group",
      x: Math.min(...roots.map((l) => l.x)),
      y: Math.min(...roots.map((l) => l.y)),
      width: 1,
      height: 1,
      visible: true,
      locked: false,
      opacity: 1,
    };
    setMarmaladeParent(group, roots[0].parentId);
    group.width = Math.max(...roots.map((l) => l.x + l.width)) - group.x;
    group.height = Math.max(...roots.map((l) => l.y + l.height)) - group.y;
    const index = state.document.layers.indexOf(roots[0]);
    state.document.layers = state.document.layers.filter((layer) => !block.includes(layer));
    for (const layer of roots) layer.parentId = group.id;
    state.document.layers.splice(index, 0, group, ...block);
    state.selectedIds = [group.id];
  } else {
    if (!roots.every((layer) => layer.kind === "group")) throw new Error("Select a group");
    const children: string[] = [];
    for (const group of roots) {
      for (const child of state.document.layers.filter((layer) => layer.parentId === group.id)) {
        setMarmaladeParent(child, group.parentId);
        child.visible = child.visible && group.visible;
        child.opacity *= group.opacity;
        children.push(child.id);
      }
    }
    state.document.layers = state.document.layers.filter((layer) => !roots.includes(layer));
    state.selectedIds = children;
  }
};
const selectionProperties = (
  state: MarmaladeState,
  { ids, changes }: Extract<MarmaladeAction, { type: "selection-properties" }>,
) => {
  if (!ids.length) throw new Error("Select a layer");
  for (const id of new Set(ids)) {
    const layer = findLayer(state, id);
    editable(state, layer);
    if (changes.opacity !== undefined) {
      range(changes.opacity, 0, 1);
      layer.opacity = changes.opacity;
    }
    if (changes.blendMode !== undefined) {
      if (layer.kind === "group") throw new Error("Blend modes are available for individual layers only");
      if (!marmaladeBlendModes.some((mode) => mode.id === changes.blendMode)) throw new Error("Unknown blend mode");
      layer.blendMode = changes.blendMode;
    }
    if (changes.color !== undefined) setMarmaladeProperties(layer, { color: changes.color });
  }
};
export const applyMarmaladeAuthoring = (state: MarmaladeState, action: MarmaladeAction) => {
  switch (action.type) {
    case "document":
      documentSettings(state, action.changes);
      break;
    case "selection-properties":
      selectionProperties(state, action);
      break;
    case "create":
      create(state, action);
      break;
    case "properties":
      properties(state, action);
      break;
    case "adjustments":
      adjustments(state, action);
      break;
    case "duplicate":
    case "delete":
    case "group":
    case "ungroup":
      if (action.ids) state.selectedIds = [...new Set(action.ids)];
      selectionAction(state, action.type);
      break;
    default:
      throw new Error("Unknown Marmalade action");
  }
};
