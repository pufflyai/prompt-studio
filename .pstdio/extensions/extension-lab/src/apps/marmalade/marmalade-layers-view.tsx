import { l10n, params, type TreeAction as TreeCommand, type TreeNode } from "@pstdio/sdk/extensions";
import { defineComponentView, renderTreeRow, TreeAction } from "@pstdio/sdk/extensions/components";
import { treePresentation } from "../../presentations";
import type { MarmaladeAction, MarmaladeLayer, MarmaladeState } from "./marmalade.types";
import { executeMarmalade } from "./marmalade-commands";
import { marmaladeChanged } from "./marmalade-events";
import { renameMarmaladeLayer } from "./marmalade-layer-commands";
import { marmaladeAncestors, marmaladeLocked, selectedRoots } from "./marmalade-layers";
import { mutateMarmalade } from "./marmalade-mutations";
import { marmaladeDocumentId } from "./marmalade-refs";
import { inMarmaladeOrder, readMarmaladeDocument } from "./marmalade-storage";

const layerIcon = (layer: MarmaladeLayer) => {
  if (layer.kind === "shape") return layer.shape === "ellipse" ? "circle" : "square";
  return { image: "image", text: "type", brush: "paintbrush", group: "folder" }[layer.kind];
};
const run = (documentId: string, action: MarmaladeAction) => ({
  command: executeMarmalade.ref,
  params: { documentId, action: { ...action } },
});

const layerActions = (state: MarmaladeState, layer: MarmaladeLayer): TreeCommand[] => [
  {
    id: "visibility",
    label: layer.visible ? "Hide" : "Show",
    icon: layer.visible ? "eye" : "eye-off",
    ...run(state.document.id, { type: "visibility", id: layer.id, visible: !layer.visible }),
  },
  {
    id: "lock",
    label: layer.locked ? "Unlock" : "Lock",
    icon: layer.locked ? "lock" : "lock-open",
    ...run(state.document.id, { type: "lock", id: layer.id, locked: !layer.locked }),
  },
];
const renderLayerMenu = (state: MarmaladeState, layer: MarmaladeLayer) => {
  const documentId = state.document.id;
  const selected = state.selectedIds.includes(layer.id);
  const several = selected && state.selectedIds.length > 1;
  // A row inside the selection acts for all of it, as on the canvas.
  const ids = several ? state.selectedIds : [layer.id];
  const locked = ids.some((id) =>
    marmaladeLocked(state, state.document.layers.find((item) => item.id === id) ?? layer),
  );
  return renderTreeRow(
    <>
      <TreeAction
        id="rename"
        label="Rename"
        icon="pencil"
        command={renameMarmaladeLayer.ref}
        params={{ documentId, id: layer.id }}
        input={{ name: params.text({ required: true, label: "Layer name", defaultValue: layer.name }) }}
        inputPresentation={{ kind: "inline", field: "name", placement: "replace" }}
        disabled={locked}
      />
      <TreeAction
        id="selection"
        label={selected ? "Remove from selection" : "Add to selection"}
        icon={selected ? "square-minus" : "square-plus"}
        {...run(documentId, {
          type: "select",
          ids: selected ? state.selectedIds.filter((id) => id !== layer.id) : [...state.selectedIds, layer.id],
        })}
      />
      <TreeAction
        id="duplicate"
        label={several ? `Duplicate ${ids.length} layers` : "Duplicate"}
        icon="copy"
        disabled={locked}
        {...run(documentId, { type: "duplicate", ids })}
      />
      <TreeAction
        id="group"
        label={several ? `Group ${ids.length} layers` : "Group"}
        icon="folder-plus"
        disabled={locked}
        {...run(documentId, { type: "group", ids })}
      />
      {layer.kind === "group" && !several ? (
        <TreeAction
          id="ungroup"
          label="Ungroup"
          icon="folder-minus"
          disabled={locked}
          {...run(documentId, { type: "ungroup", ids })}
        />
      ) : null}
      <TreeAction
        id="delete"
        label={several ? `Delete ${ids.length} layers` : "Delete"}
        icon="trash-2"
        disabled={locked}
        {...run(documentId, { type: "delete", ids })}
      />
    </>,
  );
};

const layerNode = (state: MarmaladeState, layer: MarmaladeLayer): TreeNode => {
  const locked = marmaladeLocked(state, layer);
  const hidden = [layer, ...marmaladeAncestors(state, layer)].some((item) => !item.visible);
  return {
    id: layer.id,
    label: layer.name,
    icon: layerIcon(layer),
    tone: hidden ? "muted" : "default",
    tags: [
      ...(layer.locked ? [{ id: "locked", label: "Locked" }] : []),
      ...(layer.visible ? [] : [{ id: "hidden", label: "Hidden" }]),
      ...(layer.mask ? [{ id: "mask", label: "Mask" }] : []),
    ],
    disabled: layer.disabled,
    selected: state.selectedIds.includes(layer.id),
    canDrag: !locked,
    canDrop: !locked,
    target: {
      kind: "command",
      target: run(state.document.id, { type: "select", ids: [layer.id] }),
    },
    actions: layerActions(state, layer),
    ...renderLayerMenu(state, layer),
    ...(layer.kind === "group" && {
      // A click on a row that can fold also folds it, and here a click selects. So groups stay open.
      collapsible: false,
      children: state.document.layers
        .filter((child) => child.parentId === layer.id)
        .map((child) => layerNode(state, child)),
    }),
  };
};

const sectionActions = (state: MarmaladeState): TreeCommand[] => {
  const roots = selectedRoots(state);
  const locked = roots.some((layer) => marmaladeLocked(state, layer));
  const { id: documentId, width, height } = state.document;
  return [
    {
      id: "add-text",
      label: "Add text",
      icon: "type",
      ...run(documentId, {
        type: "create",
        kind: "text",
        x: Math.round(width / 2 - 120),
        y: Math.round(height / 2 - 24),
      }),
    },
    ...(roots.length && !locked
      ? [
          { id: "duplicate", label: "Duplicate selection", icon: "copy", ...run(documentId, { type: "duplicate" }) },
          { id: "group", label: "Group selection", icon: "folder-plus", ...run(documentId, { type: "group" }) },
          { id: "delete", label: "Delete selection", icon: "trash-2", ...run(documentId, { type: "delete" }) },
        ]
      : []),
  ];
};

export const marmaladeLayersView = defineComponentView({
  id: "marmalade-layers",
  title: l10n("views.marmaladeLayers", "Layers"),
  presentation: treePresentation,
  source: {
    refreshEvents: [marmaladeChanged],
    body: (ctx, { renderer }) =>
      inMarmaladeOrder(ctx.projectId, async () => {
        const { state } = await readMarmaladeDocument(ctx.storage, marmaladeDocumentId(renderer.resource));
        return [
          {
            id: "layers",
            label: state.document.title,
            collapsible: false,
            actions: sectionActions(state),
            emptyState: {
              title: "Nothing here yet",
              description: "Draw on the canvas to add one.",
              icon: "layers",
            },
            nodes: state.document.layers.filter((layer) => !layer.parentId).map((layer) => layerNode(state, layer)),
          },
        ];
      }),
    onMove: (ctx, { renderer, source, target, position }) =>
      inMarmaladeOrder(ctx.projectId, async () => {
        await mutateMarmalade(ctx, {
          documentId: marmaladeDocumentId(renderer.resource),
          action: { type: "reorder", source: source.id, target: target?.id, position },
          operationId: ctx.storage.records.ids.create(),
        });
      }),
  },
});
