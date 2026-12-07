import type { CanvasViewportHandle } from "@pstdio/ui-core/canvas";
import {
  type DockPosition,
  Panel,
  ToolbarSpacer,
  useStackedWorkbench,
  Workbench,
  WorkbenchActionBar,
  WorkbenchIconButton,
  WorkbenchStatusBar,
  WorkbenchToolbar,
} from "@pstdio/ui-core/workbench";
import { Copy, FilePlus, Paintbrush, Redo2, RotateCcw, Settings, Undo2 } from "lucide-react";
import { useRef, useState } from "react";
import { usePaneIcons } from "../workbench/use-pane-icons";
import { sample, useMarmaladeDocument } from "./marmalade-document";
import { EffectsDialog, useMarmaladeEffects } from "./marmalade-effects";
import { Inspector } from "./marmalade-inspector";
import {
  type CanvasPoint,
  defaultDrawingColor,
  documentSize,
  drawnLayer,
  type Layer,
  textLayer,
} from "./marmalade-layers";
import { MarmaladeSettings } from "./marmalade-settings";
import { fitBounds, type LayerGeometry, MarmaladeStage, marmaladeTools, type Tool } from "./marmalade-stage";
import { MarmaladeDocumentHeader } from "./marmalade-tool-options";

interface Edit {
  id: string;
  seed?: string;
  pending?: Layer;
  previousSelection?: string | null;
}

const InspectorToggle = ({ open, onToggle }: { open: boolean; onToggle: () => void }) => {
  const { side: Icon } = usePaneIcons();
  return (
    <WorkbenchIconButton
      aria-label={open ? "Hide inspector" : "Show inspector"}
      aria-pressed={open}
      data-panel-toggle="side"
      onClick={onToggle}
    >
      <Icon aria-hidden="true" />
    </WorkbenchIconButton>
  );
};

export const MarmaladeApp = () => {
  const { document, canUndo, canRedo, commit, undo, redo } = useMarmaladeDocument();
  const [selected, select] = useState<string | null>("title");
  const [tool, setTool] = useState<Tool>("move");
  const [showTransforms, setShowTransforms] = useState(true);
  const [drawingColor, setDrawingColor] = useState(defaultDrawingColor);
  const [editing, setEditing] = useState<Edit>();
  const stacked = useStackedWorkbench();
  const [showInspector, setShowInspector] = useState(!stacked);
  const [inspectorPosition, setInspectorPosition] = useState<DockPosition>("right");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const viewport = useRef<CanvasViewportHandle>(null);
  const nextLayer = useRef(1);
  const id = () => `layer-${nextLayer.current++}`;
  const layers = editing?.pending ? [...document.layers, editing.pending] : document.layers;
  const current = layers.find((layer) => layer.id === selected);
  const updateLayers = (change: (layers: readonly Layer[]) => readonly Layer[]) =>
    commit((document) => {
      const layers = change(document.layers);
      return layers === document.layers ? document : { ...document, layers };
    });
  const update = (id: string, patch: Partial<Layer>) => {
    if (editing?.pending?.id === id) {
      setEditing((edit) => (edit?.pending?.id === id ? { ...edit, pending: { ...edit.pending, ...patch } } : edit));
      return;
    }
    updateLayers((layers) => {
      const layer = layers.find((layer) => layer.id === id);
      if (!layer || Object.entries(patch).every(([key, value]) => layer[key as keyof Layer] === value)) return layers;
      return layers.map((item) => (item === layer ? { ...item, ...patch } : item));
    });
  };
  const effects = useMarmaladeEffects(layers, update);

  const updateGeometry = (geometry: Record<string, Partial<LayerGeometry>>) =>
    updateLayers((layers) => layers.map((layer) => (geometry[layer.id] ? { ...layer, ...geometry[layer.id] } : layer)));
  const add = (layer: Layer) => {
    updateLayers((layers) => [...layers, layer]);
    select(layer.id);
  };

  const placeText = (point: CanvasPoint) => {
    const pending = textLayer(id(), point);
    setEditing({ id: pending.id, pending, previousSelection: selected });
    select(pending.id);
  };
  const addText = () => {
    const view = viewport.current?.visible() ?? fitBounds;
    setTool("move");
    placeText({ x: (view.left + view.right) / 2 - 140, y: (view.top + view.bottom) / 2 - 28 });
  };
  const finishText = (id: string, value: string | undefined) => {
    if (editing?.id !== id) return;
    setEditing(undefined);
    if (editing.pending) {
      if (value?.trim()) add({ ...editing.pending, text: value });
      else select(editing.previousSelection ?? null);
    } else if (value !== undefined) update(id, { text: value });
  };
  const editText = (id: string, seed?: string) => {
    if (tool !== "move" && tool !== "text") setTool("move");
    select(id);
    setEditing({ id, seed });
  };
  const duplicate = () => {
    if (!current || current.locked) return;
    add({ ...current, id: id(), name: `${current.name} copy`, x: current.x + 16, y: current.y + 16 });
  };
  const remove = () => {
    if (!current || current.locked) return;
    setEditing(undefined);
    updateLayers((layers) => layers.filter(({ id }) => id !== current.id));
    select(null);
  };
  const reset = () => {
    setEditing(undefined);
    commit(() => sample);
    select("title");
    setTool("move");
    viewport.current?.fit();
  };
  const newDocument = () => {
    setEditing(undefined);
    commit(() => ({ title: "Untitled", layers: [] }));
    select(null);
    setTool("move");
    viewport.current?.fit();
  };

  return (
    <>
      <Workbench
        label="Marmalade workbench"
        titleBar={
          <WorkbenchToolbar>
            <Paintbrush aria-hidden="true" />
            <strong>Marmalade</strong>
            <ToolbarSpacer />
            <InspectorToggle open={showInspector} onToggle={() => setShowInspector(!showInspector)} />
          </WorkbenchToolbar>
        }
        activity={{
          label: "Drawing tools",
          resizable: false,
          collapsible: false,
          positions: ["left", "right"],
          content: (
            <WorkbenchActionBar
              label="Drawing tools"
              footer={
                <WorkbenchIconButton aria-label="Settings" aria-haspopup="dialog" onClick={() => setSettingsOpen(true)}>
                  <Settings aria-hidden="true" />
                </WorkbenchIconButton>
              }
              tools={marmaladeTools.map((item) => ({
                ...item,
                pressed: tool === item.id,
                run: () => setTool(item.id),
              }))}
              menu={{
                label: "Document actions",
                groups: [
                  [
                    { id: "undo", label: "Undo", icon: Undo2, disabled: !canUndo, run: undo },
                    { id: "redo", label: "Redo", icon: Redo2, disabled: !canRedo, run: redo },
                    {
                      id: "duplicate",
                      label: "Duplicate selection",
                      icon: Copy,
                      disabled: !current || current.locked,
                      run: duplicate,
                    },
                  ],
                  [
                    { id: "new", label: "New document", icon: FilePlus, run: newDocument },
                    { id: "reset", label: "Restore sample", icon: RotateCcw, run: reset },
                  ],
                ],
              }}
            />
          ),
        }}
        main={
          <Panel
            aria-label="Drawing document"
            header={
              <MarmaladeDocumentHeader
                title={document.title}
                tool={tool}
                showTransforms={showTransforms}
                onTransformsChange={setShowTransforms}
                drawingColor={drawingColor}
                onDrawingColorChange={setDrawingColor}
                canUndo={canUndo}
                canRedo={canRedo}
                undo={undo}
                redo={redo}
              />
            }
          >
            <MarmaladeStage
              layers={effects.preview}
              selected={selected}
              tool={tool}
              showTransforms={showTransforms}
              drawingColor={drawingColor}
              editing={editing}
              viewport={viewport}
              onSelect={select}
              onTool={setTool}
              onEdit={editText}
              onFinishText={finishText}
              onPlaceText={placeText}
              onDraw={(kind, points) => add(drawnLayer(id(), kind, points, drawingColor))}
              onGeometry={updateGeometry}
            />
          </Panel>
        }
        side={{
          label: "Inspector",
          position: inspectorPosition,
          onPositionChange: setInspectorPosition,
          size: 304,
          minSize: 224,
          maxSize: 336,
          visible: showInspector,
          onVisibleChange: setShowInspector,
          content: (
            <Inspector
              layers={layers}
              current={current}
              onSelect={select}
              onUpdate={update}
              onAddText={addText}
              onEditText={editText}
              onEffects={() => effects.open(current)}
              onDuplicate={duplicate}
              onDelete={remove}
            />
          ),
        }}
        status={
          <WorkbenchStatusBar>
            <span>
              {documentSize.width} × {documentSize.height} px
            </span>
            <ToolbarSpacer />
            <span>{document.layers.length} layers</span>
          </WorkbenchStatusBar>
        }
      />
      {effects.dialog && <EffectsDialog {...effects.dialog} />}
      <MarmaladeSettings
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        inspectorVisible={showInspector}
        onInspectorVisibilityChange={setShowInspector}
        inspectorPosition={inspectorPosition}
        onInspectorPositionChange={setInspectorPosition}
      />
    </>
  );
};
