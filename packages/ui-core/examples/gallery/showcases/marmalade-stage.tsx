import { CanvasViewport, type CanvasViewportHandle } from "@pstdio/ui-core/canvas";
import { Circle, Hand, MousePointer2, Paintbrush, Square, Type, ZoomIn } from "lucide-react";
import { type PointerEvent, type RefObject, useRef, useState } from "react";
import { ArtworkLayer, type CanvasPoint, documentSize, drawnLayer, type Layer, LayerArtwork } from "./marmalade-layers";

export const marmaladeTools = [
  { id: "move", label: "Move tool", icon: MousePointer2, shortcut: "V" },
  { id: "text", label: "Text tool", icon: Type, shortcut: "T" },
  { id: "rectangle", label: "Rectangle tool", icon: Square, shortcut: "R" },
  { id: "ellipse", label: "Ellipse tool", icon: Circle, shortcut: "E" },
  { id: "brush", label: "Brush tool", icon: Paintbrush, shortcut: "B" },
  { id: "hand", label: "Hand tool", icon: Hand, shortcut: "H" },
  { id: "zoom", label: "Zoom tool", icon: ZoomIn, shortcut: "Z" },
] as const;
export type Tool = (typeof marmaladeTools)[number]["id"];
type DrawTool = Extract<Tool, "rectangle" | "ellipse" | "brush">;
export const isDrawTool = (tool: Tool): tool is DrawTool =>
  tool === "rectangle" || tool === "ellipse" || tool === "brush";
export const fitBounds = { left: 0, top: 0, right: documentSize.width, bottom: documentSize.height };
export type LayerGeometry = Pick<Layer, "x" | "y" | "width" | "height">;

interface Stroke {
  pointer: number;
  surface: HTMLDivElement;
  kind: DrawTool;
  points: CanvasPoint[];
}

interface StageProps {
  layers: readonly Layer[];
  selected: string | null;
  tool: Tool;
  showTransforms: boolean;
  drawingColor: string;
  editing?: { id: string; seed?: string };
  viewport: RefObject<CanvasViewportHandle | null>;
  onSelect: (id: string | null) => void;
  onTool: (tool: Tool) => void;
  onEdit: (id: string, seed?: string) => void;
  onFinishText: (id: string, text: string | undefined) => void;
  onPlaceText: (point: CanvasPoint) => void;
  onDraw: (kind: DrawTool, points: readonly CanvasPoint[]) => void;
  onGeometry: (geometry: Record<string, Partial<LayerGeometry>>) => void;
}

export const MarmaladeStage = ({
  layers,
  selected,
  tool,
  showTransforms,
  drawingColor,
  editing,
  viewport,
  onSelect,
  onTool,
  onEdit,
  onFinishText,
  onPlaceText,
  onDraw,
  onGeometry,
}: StageProps) => {
  const pointer = useRef<Stroke>(null);
  const [draft, setDraft] = useState<Layer>();
  const movable = tool === "move";
  const boxes = Object.fromEntries(
    layers
      .filter(({ locked, visible }) => visible && !locked)
      .map(({ id, x, y, width, height }) => [id, { x, y, width, height }]),
  );

  const cancel = () => {
    const active = pointer.current;
    pointer.current = null;
    if (active?.surface.hasPointerCapture(active.pointer)) active.surface.releasePointerCapture(active.pointer);
    setDraft(undefined);
  };
  const pointFor = (event: PointerEvent) => viewport.current?.toCanvas(event.clientX, event.clientY);
  return (
    <div className="marmalade-stage" data-tool={tool}>
      <CanvasViewport
        ref={viewport}
        label="Drawing canvas"
        background="plain"
        fill
        fitBounds={fitBounds}
        panOnPointerDown={movable || tool === "hand"}
        boxes={boxes}
        itemLabel={(id) => layers.find((layer) => layer.id === id)?.name}
        onMove={movable ? onGeometry : undefined}
        onResize={movable ? onGeometry : undefined}
        surfaceProps={{
          onPointerDown: (event) => {
            if (event.target !== event.currentTarget || event.button !== 0 || !event.isPrimary) return;
            if (movable) {
              onSelect(null);
              return;
            }
            if (tool === "zoom") {
              viewport.current?.zoomBy(event.altKey ? 0.8 : 1.25, { x: event.clientX, y: event.clientY });
              return;
            }
            const point = pointFor(event);
            if (!point) return;
            if (tool === "text") {
              event.preventDefault();
              onPlaceText(point);
            }
            if (!isDrawTool(tool)) return;
            event.currentTarget.focus({ preventScroll: true });
            event.currentTarget.setPointerCapture(event.pointerId);
            pointer.current = { pointer: event.pointerId, surface: event.currentTarget, kind: tool, points: [point] };
          },
          onPointerMove: (event) => {
            const active = pointer.current;
            const point = pointFor(event);
            if (!active || active.pointer !== event.pointerId || !point) return;
            active.points = active.kind === "brush" ? [...active.points, point] : [active.points[0], point];
            setDraft(drawnLayer("draft", active.kind, active.points, drawingColor));
          },
          onPointerUp: (event) => {
            const active = pointer.current;
            const point = pointFor(event);
            if (!active || active.pointer !== event.pointerId || !point) return;
            const first = active.points[0];
            if (active.points.length > 1 || Math.hypot(point.x - first.x, point.y - first.y) > 2)
              onDraw(active.kind, [...active.points, point]);
            cancel();
          },
          onPointerCancel: cancel,
          onKeyDown: (event) => {
            if (
              event.defaultPrevented ||
              event.nativeEvent.isComposing ||
              event.ctrlKey ||
              event.metaKey ||
              event.altKey
            )
              return;
            if (event.target instanceof Element && event.target.closest("input, textarea, [contenteditable=true]"))
              return;
            if (event.key === "Escape" && pointer.current) {
              event.preventDefault();
              cancel();
              return;
            }
            const next = marmaladeTools.find(({ shortcut }) => shortcut.toLowerCase() === event.key.toLowerCase());
            if (!next) return;
            event.preventDefault();
            cancel();
            onTool(next.id);
          },
        }}
      >
        {() => (
          <>
            {layers
              .filter(({ visible }) => visible)
              .map((layer) => (
                <ArtworkLayer
                  key={layer.id}
                  layer={layer}
                  selected={layer.id === selected}
                  showHandles={movable && showTransforms}
                  editing={editing?.id === layer.id ? editing : undefined}
                  onSelect={() => onSelect(layer.id)}
                  onEdit={(seed) => onEdit(layer.id, seed)}
                  onFinish={(value) => onFinishText(layer.id, value)}
                />
              ))}
            {draft && (
              <div
                aria-hidden="true"
                className="marmalade-draft marmalade-layer-content"
                style={{
                  left: draft.x,
                  top: draft.y,
                  width: draft.width,
                  height: draft.height,
                }}
              >
                <LayerArtwork layer={draft} />
              </div>
            )}
          </>
        )}
      </CanvasViewport>
    </div>
  );
};
