import type { ControlValue } from "@pstdio/sdk/extensions";
import type { MarmaladeAction, MarmaladeLayer, MarmaladeState } from "./marmalade.types";
import { marmaladeBlendModes } from "./marmalade-blend-modes";
import {
  adjustmentsGroup,
  geometryGroup,
  layerControls,
  type MarmaladeControl,
  type MarmaladeControlGroup,
  shown,
  sizeControl,
  textGroup,
} from "./marmalade-layer-controls";
import { findLayer, marmaladeLocked, selectedRoots } from "./marmalade-layers";

const kindNames: Record<MarmaladeLayer["kind"], string> = {
  image: "Image",
  text: "Text",
  shape: "Shape",
  brush: "Brush stroke",
  group: "Group",
};
const fallbackColors: Partial<Record<MarmaladeLayer["kind"], string>> = {
  shape: "#10263b",
  brush: "#f4b860",
  text: "#ffffff",
};
const allEqual = <Value>(values: Value[]) => values.every((value) => value === values[0]);

const documentGroups = (state: MarmaladeState): MarmaladeControlGroup[] => {
  const { title, width, height, background } = state.document;
  const change = (changes: Extract<MarmaladeAction, { type: "document" }>["changes"]): MarmaladeAction => ({
    type: "document",
    changes,
  });
  return [
    {
      id: "document",
      title: "Document",
      controls: [
        {
          param: { id: "title", type: "text", name: "Title", defaultValue: "", singleLine: true },
          value: title,
          edit: (value) => change({ title: value as string }),
        },
        sizeControl({ width, height }, change),
      ],
    },
    {
      id: "background",
      title: "Background",
      controls: [
        {
          param: { id: "transparent", type: "boolean", name: "Transparent", defaultValue: true },
          value: !background,
          edit: (value) => change({ background: value ? "" : "#ffffff" }),
        },
        ...(background
          ? [
              {
                param: { id: "background", type: "color", name: "Color", defaultValue: "#ffffff" } as const,
                value: background,
                edit: (value: ControlValue) => change({ background: value as string }),
              },
            ]
          : []),
      ],
    },
  ];
};

/** Opacity, blend mode and colour read the same for one layer and for several. */
const appearanceGroup = (layers: MarmaladeLayer[]): MarmaladeControlGroup => {
  const ids = layers.map((layer) => layer.id);
  const change = (changes: Extract<MarmaladeAction, { type: "selection-properties" }>["changes"]): MarmaladeAction => ({
    type: "selection-properties",
    ids,
    changes,
  });
  const opacities = layers.map((layer) => shown(layer.opacity * 100));
  const modes = layers.map((layer) => layer.blendMode ?? "normal");
  const colors = layers.map((layer) => layer.color ?? fallbackColors[layer.kind]);
  const groups = layers.some((layer) => layer.kind === "group");
  const controls: MarmaladeControl[] = [
    {
      param: {
        id: "opacity",
        type: "number",
        name: allEqual(opacities) ? "Opacity (%)" : "Opacity (%), mixed",
        defaultValue: 100,
        min: 0,
        max: 100,
        step: 1,
      },
      value: opacities[0],
      edit: (value) => change({ opacity: (value as number) / 100 }),
    },
  ];
  // Groups pass their opacity on to their layers but blend nothing themselves.
  if (!groups)
    controls.push({
      param: {
        id: "blendMode",
        type: "selection",
        name: "Blend mode",
        defaultValue: "",
        placeholder: "Mixed",
        searchable: true,
        searchPlaceholder: "Find a blend mode",
        options: marmaladeBlendModes,
      },
      value: allEqual(modes) ? modes[0] : "",
      edit: (value) => change({ blendMode: value as MarmaladeLayer["blendMode"] }),
    });
  const color = colors[0];
  if (color && !colors.includes(undefined))
    controls.push({
      param: { id: "color", type: "color", name: allEqual(colors) ? "Color" : "Color, mixed", defaultValue: color },
      value: color,
      edit: (value) => change({ color: value as string }),
    });
  return { id: "appearance", title: "Appearance", controls };
};

const layerGroups = (state: MarmaladeState, layer: MarmaladeLayer): MarmaladeControlGroup[] => {
  const { property } = layerControls(layer);
  const groups: MarmaladeControlGroup[] = [
    {
      id: "layer",
      title: `${kindNames[layer.kind]} layer`,
      controls: [
        property("name", { id: "name", type: "text", name: "Name", defaultValue: "", singleLine: true }, layer.name),
      ],
    },
  ];
  if (layer.kind === "text") groups.push(textGroup(layer));
  groups.push(geometryGroup(layer));
  const appearance = appearanceGroup([layer]);
  if (layer.kind === "brush")
    appearance.controls.push(
      property(
        "strokeWidth",
        { id: "strokeWidth", type: "number", name: "Stroke width", defaultValue: 8, min: 1, max: 100, step: 1 },
        shown(layer.strokeWidth ?? 8),
      ),
    );
  groups.push(appearance);
  if (layer.kind === "image") groups.push(adjustmentsGroup(layer));
  if (!marmaladeLocked(state, layer)) return groups;
  const readOnly = groups.map((group) => ({
    ...group,
    controls: group.controls
      .filter(({ param }) => param.type !== "actions")
      .map((control) => ({ ...control, param: { ...control.param, readOnly: true } })),
  }));
  return [lockGroup(state, layer), ...readOnly];
};
const lockGroup = (state: MarmaladeState, layer: MarmaladeLayer): MarmaladeControlGroup => {
  let owner = layer;
  while (!owner.locked && owner.parentId) owner = findLayer(state, owner.parentId);
  const name = owner === layer ? "This layer is locked" : `Locked by ${owner.name}`;
  return {
    id: "lock",
    title: "Locked",
    controls: [
      {
        param: { id: "unlock", type: "actions", name, options: [{ id: "unlock", name: "Unlock" }] },
        edit: () => ({ type: "lock", id: owner.id, locked: false }),
      },
    ],
  };
};

const selectionGroups = (state: MarmaladeState, ids: string[]): MarmaladeControlGroup[] => {
  const layers = ids.map((id) => findLayer(state, id));
  const locked = layers.filter((layer) => marmaladeLocked(state, layer));
  const title = `${layers.length} layers`;
  if (locked.length)
    return [
      {
        id: "selection",
        title,
        controls: [
          {
            param: {
              id: "locked",
              type: "readOnly",
              name: "Locked",
              value: locked.map((layer) => layer.name).join(", "),
              description: "Unlock these layers to edit the selection together.",
            },
            edit: () => ({ type: "select", ids }),
          },
        ],
      },
    ];
  const roots = selectedRoots({ ...state, selectedIds: ids });
  const sameParent = roots.every((layer) => layer.parentId === roots[0].parentId);
  return [
    {
      id: "selection",
      title,
      controls: [
        {
          param: {
            id: "arrange",
            type: "actions",
            name: "Selection",
            options: [
              { id: "group", name: "Group", disabled: !sameParent },
              { id: "duplicate", name: "Duplicate" },
              { id: "delete", name: "Delete" },
            ],
          },
          edit: (value) => ({ type: value as "group" | "duplicate" | "delete", ids }),
        },
      ],
    },
    appearanceGroup(layers),
  ];
};

/** Fields for these layers, or for the document when there are none. */
export const marmaladeControls = (state: MarmaladeState, ids: string[]) => {
  if (!ids.length) return documentGroups(state);
  if (ids.length === 1) return layerGroups(state, findLayer(state, ids[0]));
  return selectionGroups(state, ids);
};
