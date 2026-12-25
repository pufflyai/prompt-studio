import type { ControlGroup, ControlParam, ControlValue, VectorValue } from "@pstdio/sdk/extensions";
import type { MarmaladeAction, MarmaladeLayer, MarmaladeProperties } from "./marmalade.types";
import { marmaladeLayerDimension } from "./marmalade-layer-properties";
import { defaultAdjustments } from "./marmalade-layers";

/** One field: what the host shows, its current value, and the edit it stands for. */
export interface MarmaladeControl {
  param: ControlParam;
  value?: ControlValue;
  edit(value: ControlValue): MarmaladeAction;
}
export interface MarmaladeControlGroup extends Omit<ControlGroup, "params"> {
  controls: MarmaladeControl[];
}

export const shown = (value: number) => Math.round(value * 100) / 100;
export const sizeControl = (
  size: { width: number; height: number },
  edit: (size: { width: number; height: number }) => MarmaladeAction,
): MarmaladeControl => ({
  param: {
    id: "size",
    type: "vector",
    name: "Size",
    xLabel: "W",
    yLabel: "H",
    defaultValue: { x: 1, y: 1 },
    ...marmaladeLayerDimension,
  },
  value: { x: shown(size.width), y: shown(size.height) },
  edit: (value) => {
    const { x, y } = value as VectorValue;
    return edit({ width: x, height: y });
  },
});

export const layerControls = (layer: MarmaladeLayer) => {
  const change = (changes: Partial<MarmaladeProperties>): MarmaladeAction => ({
    type: "properties",
    id: layer.id,
    changes,
  });
  const property = (key: keyof MarmaladeProperties, param: ControlParam, value: ControlValue): MarmaladeControl => ({
    param: { ...param, id: key } as ControlParam,
    value,
    edit: (next) => change({ [key]: next }),
  });
  return { change, property };
};

export const geometryGroup = (layer: MarmaladeLayer): MarmaladeControlGroup => {
  const { change, property } = layerControls(layer);
  const position: MarmaladeControl = {
    param: { id: "position", type: "vector", name: "Position", defaultValue: { x: 0, y: 0 } },
    value: { x: shown(layer.x), y: shown(layer.y) },
    edit: (value) => ({ type: "position", id: layer.id, ...(value as VectorValue) }),
  };
  if (layer.kind === "group") return { id: "geometry", title: "Placement", controls: [position] };
  return {
    id: "geometry",
    title: "Position and size",
    controls: [
      position,
      sizeControl(layer, change),
      property(
        "rotation",
        { id: "rotation", type: "number", name: "Rotation (°)", defaultValue: 0, min: -360, max: 360, step: 1 },
        shown(layer.rotation ?? 0),
      ),
    ],
  };
};

export const textGroup = (layer: MarmaladeLayer): MarmaladeControlGroup => {
  const { property } = layerControls(layer);
  return {
    id: "text",
    title: "Text",
    controls: [
      {
        param: { id: "text", type: "text", name: "Content", defaultValue: "", singleLine: false },
        value: layer.text ?? "",
        edit: (value) => ({ type: "text", id: layer.id, text: value as string }),
      },
      property(
        "fontFamily",
        {
          id: "fontFamily",
          type: "selection",
          name: "Typeface",
          defaultValue: "sans-serif",
          options: [
            { id: "sans-serif", name: "Sans serif" },
            { id: "serif", name: "Serif" },
            { id: "monospace", name: "Monospace" },
          ],
        },
        layer.fontFamily ?? "sans-serif",
      ),
      property(
        "fontSize",
        { id: "fontSize", type: "number", name: "Font size", defaultValue: 40, min: 1, max: 500, step: 1 },
        shown(layer.fontSize ?? layer.height * 0.8),
      ),
      property(
        "fontWeight",
        {
          id: "fontWeight",
          type: "segmented",
          name: "Weight",
          defaultValue: "400",
          options: [
            { id: "400", name: "Regular" },
            { id: "600", name: "Semibold" },
            { id: "700", name: "Bold" },
          ],
        },
        layer.fontWeight ?? "400",
      ),
      property(
        "align",
        {
          id: "align",
          type: "segmented",
          name: "Alignment",
          defaultValue: "left",
          options: [
            { id: "left", name: "Left" },
            { id: "center", name: "Center" },
            { id: "right", name: "Right" },
          ],
        },
        layer.align ?? "left",
      ),
    ],
  };
};

export const adjustmentsGroup = (layer: MarmaladeLayer): MarmaladeControlGroup => {
  const values = { ...defaultAdjustments, ...layer.adjustments };
  const names = { brightness: "Brightness (%)", contrast: "Contrast (%)", saturation: "Saturation (%)", blur: "Blur" };
  const changed = Object.entries(defaultAdjustments).some(
    ([key, value]) => values[key as keyof typeof values] !== value,
  );
  return {
    id: "adjustments",
    title: "Adjustments",
    controls: [
      ...(Object.keys(names) as (keyof typeof names)[]).map(
        (key): MarmaladeControl => ({
          param: {
            id: key,
            type: "number",
            name: names[key],
            defaultValue: defaultAdjustments[key],
            min: 0,
            max: key === "blur" ? 30 : 200,
            step: 1,
          },
          value: values[key],
          edit: (value) => ({ type: "adjustments", id: layer.id, changes: { [key]: value as number } }),
        }),
      ),
      {
        param: {
          id: "reset",
          type: "actions",
          name: "Original image",
          options: [{ id: "reset", name: "Reset adjustments", disabled: !changed }],
        },
        edit: () => ({ type: "adjustments", id: layer.id, changes: defaultAdjustments }),
      },
    ],
  };
};
