import { Box, Button, chakra, HStack, IconButton, Input, Stack, Text } from "@chakra-ui/react";
import { useWebviewVisibility } from "@pstdio/sdk/extensions/react";
import { EmptyState, Tooltip } from "@pstdio/ui";
import { type PointerEvent, useEffect, useRef, useState } from "react";
import { EditingError } from "../../editing-error";
import { ExampleIcon } from "../../icon";
import { MarmaladeCanvasLayer } from "./marmalade-canvas-layer";
import { type MarmaladeDrawing, marmaladeDrawingAction } from "./marmalade-drawing";
import { MarmaladeExport } from "./marmalade-export";
import { useMarmaladeGesture } from "./marmalade-gesture";
import { marmaladeLayers } from "./marmalade-layers";
import { marmaladeStore, useMarmalade } from "./marmalade-store";
import { marmaladeTools } from "./marmalade-tools";

const defaultDrawingColor = "#f4b860";

type DrawingGesture = MarmaladeDrawing & { boundary: ReturnType<typeof marmaladeStore.getGestureBoundary> };

/** The active tool, its options and undo/redo, above the canvas as in the showcase. */
const MarmaladeToolOptions = (props: { drawingColor: string; onDrawingColorChange(color: string): void }) => {
  const { drawingColor, onDrawingColorChange } = props;
  const state = useMarmalade((projection) => projection.state);
  const tool = marmaladeTools.find((item) => item.id === state.tool);
  const drawingTool = state.tool === "rectangle" || state.tool === "ellipse" || state.tool === "brush";
  return (
    <HStack px="sm" h="10" gap="xs" flexShrink={0} borderBottomWidth="1px" borderColor="border.subtle">
      <ExampleIcon name={tool?.icon ?? "MousePointer2"} size={14} />
      <Text fontWeight="medium">{tool?.label.default}</Text>
      {drawingTool ? (
        <HStack gap="1" ms="xs">
          <chakra.label htmlFor="marmalade-drawing-color" fontSize="xs" color="fg.muted">
            Drawing color
          </chakra.label>
          <Input
            id="marmalade-drawing-color"
            type="color"
            size="xs"
            w="8"
            p="0.5"
            value={drawingColor}
            onChange={(event) => onDrawingColorChange(event.target.value)}
          />
        </HStack>
      ) : null}
      <Box flex="1" />
      <MarmaladeExport />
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
  const zoomKey = (event: import("react").KeyboardEvent) => {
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
      <MarmaladeToolOptions drawingColor={drawingColor} onDrawingColorChange={setDrawingColor} />
      {error ? <EditingError error={error} retry={() => marmaladeStore.retry()} /> : null}
      <Box
        flex="1"
        minH="0"
        minW="0"
        p="lg"
        overflow="hidden"
        position="relative"
        role="region"
        aria-label="Drawing workspace"
        tabIndex={0}
        onKeyDown={zoomKey}
      >
        <svg
          ref={svg}
          role="application"
          aria-label="Marmalade document canvas"
          width="100%"
          height="100%"
          viewBox={`0 0 ${state.document.width} ${state.document.height}`}
          onPointerDown={(event) => {
            event.currentTarget.parentElement?.focus();
            if (state.tool === "hand") {
              gesture.begin("presentation");
              event.currentTarget.setPointerCapture(event.pointerId);
              const next = point(event, svg.current);
              setPan({ startX: next.x, startY: next.y, ...state.pan, dx: 0, dy: 0 });
            } else if (state.tool === "text") {
              const next = point(event, documentGroup.current);
              void marmaladeStore.dispatch({
                type: "create",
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
          onKeyDown={zoomKey}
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
            {marmaladeLayers(state).map((layer) => (
              <MarmaladeCanvasLayer key={layer.id} layer={layer} state={state} />
            ))}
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
        {!state.document.layers.length ? (
          <Box position="absolute" inset="0" display="grid" placeItems="center" pointerEvents="none">
            <EmptyState title="No layers" />
          </Box>
        ) : null}
        <HStack
          position="absolute"
          right="sm"
          bottom="sm"
          gap="1"
          p="1"
          borderWidth="1px"
          borderColor="border"
          borderRadius="xs"
          bg="bg.panel"
        >
          <IconButton
            aria-label="Zoom out"
            size="xs"
            variant="ghost"
            onClick={() => void marmaladeStore.dispatch({ type: "viewport", zoom: Math.max(0.25, state.zoom - 0.25) })}
          >
            <ExampleIcon name="Minus" />
          </IconButton>
          <IconButton
            aria-label="Zoom in"
            size="xs"
            variant="ghost"
            onClick={() => void marmaladeStore.dispatch({ type: "viewport", zoom: Math.min(4, state.zoom + 0.25) })}
          >
            <ExampleIcon name="Plus" />
          </IconButton>
          <Button
            variant="ghost"
            size="xs"
            onClick={() => void marmaladeStore.dispatch({ type: "viewport", zoom: 1, pan: { x: 0, y: 0 } })}
          >
            Fit to content
          </Button>
        </HStack>
      </Box>
    </Stack>
  );
};
