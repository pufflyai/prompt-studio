import { Box, chakra, HStack, IconButton, Input, Stack } from "@chakra-ui/react";
import { useWebviewVisibility } from "@pstdio/sdk/extensions/react";
import { Tooltip } from "@pstdio/ui";
import { type PointerEvent, useEffect, useRef, useState } from "react";
import { EditingError } from "../../editing-error";
import { ExampleIcon } from "../../icon";
import { MarmaladeCanvasLayer } from "./marmalade-canvas-layer";
import { type MarmaladeDrawing, marmaladeDrawingAction } from "./marmalade-drawing";
import { MarmaladeExport } from "./marmalade-export";
import { useMarmaladeGesture } from "./marmalade-gesture";
import { MarmaladeGroupOutlines } from "./marmalade-group-outlines";
import { marmaladeLayers } from "./marmalade-layers";
import { marmaladeStore, useMarmalade } from "./marmalade-store";
import { MarmaladeZoom } from "./marmalade-zoom";

const defaultDrawingColor = "#f4b860";

type DrawingGesture = MarmaladeDrawing & { boundary: ReturnType<typeof marmaladeStore.getGestureBoundary> };

/** The drawing color, undo/redo and export float over the canvas, so it needs no bar of its own. */
const MarmaladeToolOptions = (props: { drawingColor: string; onDrawingColorChange(color: string): void }) => {
  const { drawingColor, onDrawingColorChange } = props;
  const state = useMarmalade((projection) => projection.state);
  const drawingTool = state.tool === "rectangle" || state.tool === "ellipse" || state.tool === "brush";
  return (
    <HStack
      position="absolute"
      left="sm"
      bottom="sm"
      gap="1"
      p="1"
      borderWidth="1px"
      borderColor="border"
      borderRadius="xs"
      bg="bg.panel"
    >
      {drawingTool ? (
        <HStack gap="1" mx="xs">
          <chakra.label
            htmlFor="marmalade-drawing-color"
            fontSize="xs"
            color="fg.muted"
            whiteSpace="nowrap"
            hideBelow="sm"
          >
            Drawing color
          </chakra.label>
          <Input
            id="marmalade-drawing-color"
            aria-label="Drawing color"
            type="color"
            size="xs"
            w="8"
            p="0.5"
            value={drawingColor}
            onChange={(event) => onDrawingColorChange(event.target.value)}
          />
        </HStack>
      ) : null}
      {(["undo", "redo"] as const).map((type) => (
        <Tooltip key={type} content={type === "undo" ? "Undo" : "Redo"}>
          <IconButton
            aria-label={type === "undo" ? "Undo" : "Redo"}
            size="xs"
            variant="ghost"
            disabled={!state.history[type]}
            onClick={() => void marmaladeStore.dispatch({ type })}
          >
            <ExampleIcon name={type === "undo" ? "Undo2" : "Redo2"} />
          </IconButton>
        </Tooltip>
      ))}
      <MarmaladeExport />
    </HStack>
  );
};

export const MarmaladeCanvas = () => {
  const visible = useWebviewVisibility();
  return visible ? <MarmaladeCanvasContent /> : null;
};

const MarmaladeCanvasContent = () => {
  const state = useMarmalade((projection) => projection.state);
  const error = useMarmalade((projection) => projection.error);
  const gesture = useMarmaladeGesture();
  const svg = useRef<SVGSVGElement>(null);
  const documentGroup = useRef<SVGGElement>(null);
  const drawing = useRef<DrawingGesture | null>(null);
  const [draft, setDraft] = useState<DrawingGesture>();
  // The showcase keeps the drawing color with the tool options; it colors new shapes and strokes.
  const [drawingColor, setDrawingColor] = useState(defaultDrawingColor);
  const [editingId, setEditingId] = useState<string>();
  const createdText = useRef<string | undefined>(undefined);
  const boundary = marmaladeStore.getGestureBoundary();
  useEffect(() => {
    const current = drawing.current;
    if (current && (current.boundary.owner !== boundary.owner || current.boundary.history !== boundary.history)) {
      drawing.current = null;
      setDraft(undefined);
    }
  }, [boundary.owner, boundary.history]);
  const [pan, setPan] = useState<{ startX: number; startY: number; x: number; y: number; dx: number; dy: number }>();
  const point = (event: PointerEvent, target: SVGSVGElement | SVGGElement | null) => {
    const matrix = target?.getScreenCTM();
    return matrix ? new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse()) : { x: 0, y: 0 };
  };
  const clearSelection = () => {
    if (state.selectedIds.length) void marmaladeStore.dispatch({ type: "select", ids: [] });
  };
  const workspaceKey = (event: import("react").KeyboardEvent) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      clearSelection();
    }
    if (event.target !== event.currentTarget) return;
    if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      void marmaladeStore.dispatch({ type: "viewport", zoom: Math.min(4, state.zoom + 0.25) });
    }
    if (event.key === "-") {
      event.preventDefault();
      void marmaladeStore.dispatch({ type: "viewport", zoom: Math.max(0.25, state.zoom - 0.25) });
    }
  };
  const draftStart = draft?.points[0];
  const draftEnd = draft?.points.at(-1);
  return (
    <Stack h="full" minH="0" gap="0" bg="bg" position="relative">
      {error ? <EditingError error={error} retry={() => marmaladeStore.retry()} /> : null}
      <Box
        flex="1"
        minH="0"
        minW="0"
        p="lg"
        bg="bg.muted"
        overflow="hidden"
        position="relative"
        role="region"
        aria-label="Drawing workspace"
        tabIndex={0}
        onKeyDown={workspaceKey}
      >
        <svg
          ref={svg}
          role="application"
          aria-label="Marmalade document canvas"
          width="100%"
          height="100%"
          viewBox={`0 0 ${state.document.width} ${state.document.height}`}
          onPointerDown={(event) => {
            // Pointer work needs the shortcuts, not the keyboard focus ring.
            event.currentTarget.parentElement?.focus({ focusVisible: false, preventScroll: true });
            // The first press outside text only saves it.
            if (editingId) return;
            // Editable layers stop this event, so it means the empty artboard or a locked layer.
            if (state.tool === "move" && !event.metaKey && !event.ctrlKey) clearSelection();
            if (state.tool === "hand") {
              gesture.begin("presentation");
              event.currentTarget.setPointerCapture(event.pointerId);
              const next = point(event, svg.current);
              setPan({ startX: next.x, startY: next.y, ...state.pan, dx: 0, dy: 0 });
            } else if (state.tool === "text") {
              const next = point(event, documentGroup.current);
              createdText.current = crypto.randomUUID();
              void marmaladeStore.dispatch({
                type: "create",
                id: createdText.current,
                kind: "text",
                x: Math.round(next.x),
                y: Math.round(next.y),
              });
            } else if (state.tool === "rectangle" || state.tool === "ellipse" || state.tool === "brush") {
              const next = point(event, documentGroup.current);
              event.currentTarget.setPointerCapture(event.pointerId);
              drawing.current = {
                tool: state.tool,
                points: [[next.x, next.y]],
                boundary: marmaladeStore.getGestureBoundary(),
              };
              setDraft(drawing.current);
            }
          }}
          onPointerMove={(event) => {
            if (pan) {
              const next = point(event, svg.current);
              setPan({ ...pan, dx: next.x - pan.startX, dy: next.y - pan.startY });
              gesture.update({
                type: "viewport",
                pan: { x: pan.x + next.x - pan.startX, y: pan.y + next.y - pan.startY },
              });
            }
            if (drawing.current) {
              const next = point(event, documentGroup.current);
              const prior = drawing.current;
              const points: [number, number][] =
                prior.tool === "brush" ? [...prior.points, [next.x, next.y]] : [prior.points[0], [next.x, next.y]];
              drawing.current = { ...prior, points };
              setDraft(drawing.current);
            }
          }}
          onPointerUp={(event) => {
            // The press that made the text would take the focus away again, so typing starts on release.
            if (createdText.current) setEditingId(createdText.current);
            createdText.current = undefined;
            if (pan) {
              const next = point(event, svg.current);
              void gesture.complete({
                type: "viewport",
                pan: { x: pan.x + next.x - pan.startX, y: pan.y + next.y - pan.startY },
              });
              setPan(undefined);
            }
            const current = drawing.current;
            if (!current) return;
            const next = point(event, documentGroup.current);
            const points: [number, number][] = [...current.points, [next.x, next.y]];
            void marmaladeStore.dispatch(
              { ...marmaladeDrawingAction({ tool: current.tool, points }), color: drawingColor },
              current.boundary,
            );
            drawing.current = null;
            setDraft(undefined);
          }}
          onPointerCancel={() => {
            void gesture.cancel();
            drawing.current = null;
            setDraft(undefined);
            setPan(undefined);
          }}
          onKeyDown={workspaceKey}
          onClick={(event) => {
            if (state.tool === "zoom")
              void marmaladeStore.dispatch({
                type: "viewport",
                zoom: Math.min(4, Math.max(0.25, state.zoom + (event.altKey ? -0.25 : 0.25))),
              });
          }}
        >
          <g
            ref={documentGroup}
            transform={`translate(${pan ? pan.x + pan.dx : state.pan.x} ${pan ? pan.y + pan.dy : state.pan.y}) scale(${state.zoom})`}
          >
            <rect
              width={state.document.width}
              height={state.document.height}
              fill={state.document.background || "none"}
              stroke="var(--chakra-colors-border-emphasized)"
              vectorEffect="non-scaling-stroke"
            />
            {marmaladeLayers(state).map((layer) => (
              <MarmaladeCanvasLayer
                key={layer.id}
                layer={layer}
                state={state}
                editing={layer.id === editingId}
                onEditing={(editing) => setEditingId(editing ? layer.id : undefined)}
              />
            ))}
            <MarmaladeGroupOutlines state={state} />
            {draftStart && draftEnd && draft?.tool === "brush" ? (
              <polyline
                points={draft.points.map((p) => p.join(",")).join(" ")}
                stroke={drawingColor}
                strokeWidth={8}
                fill="none"
                strokeLinecap="round"
                pointerEvents="none"
              />
            ) : null}
            {draftStart && draftEnd && draft?.tool === "rectangle" ? (
              <rect
                x={Math.min(draftStart[0], draftEnd[0])}
                y={Math.min(draftStart[1], draftEnd[1])}
                width={Math.abs(draftStart[0] - draftEnd[0])}
                height={Math.abs(draftStart[1] - draftEnd[1])}
                fill={drawingColor}
                pointerEvents="none"
              />
            ) : null}
            {draftStart && draftEnd && draft?.tool === "ellipse" ? (
              <ellipse
                cx={(draftStart[0] + draftEnd[0]) / 2}
                cy={(draftStart[1] + draftEnd[1]) / 2}
                rx={Math.abs(draftStart[0] - draftEnd[0]) / 2}
                ry={Math.abs(draftStart[1] - draftEnd[1]) / 2}
                fill={drawingColor}
                pointerEvents="none"
              />
            ) : null}
          </g>
        </svg>
        <MarmaladeToolOptions drawingColor={drawingColor} onDrawingColorChange={setDrawingColor} />
        <MarmaladeZoom canvas={svg} state={state} />
      </Box>
    </Stack>
  );
};
