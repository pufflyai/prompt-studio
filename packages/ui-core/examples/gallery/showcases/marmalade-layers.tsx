import { CanvasItem, CanvasResizeHandle, CanvasTextInput } from "@pstdio/ui-core/canvas";
import { Button } from "@pstdio/ui-core/components";
import { Circle, Image, Paintbrush, Square, Type } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import greatWave from "./assets/marmalade-great-wave.jpg?url";
import { type Typography, textAppearance } from "./marmalade-text";

export const documentSize = { width: 1200, height: 810 };
export const defaultDrawingColor = "#f4b860";
export const layerIcons = { image: Image, rectangle: Square, ellipse: Circle, brush: Paintbrush, text: Type };

export interface Layer extends Typography {
  id: string;
  name: string;
  kind: keyof typeof layerIcons;
  x: number;
  y: number;
  width: number;
  height: number;
  opacity: number;
  visible: boolean;
  locked: boolean;
  fill: string;
  text?: string;
  points?: CanvasPoint[];
}

const layer = (input: Pick<Layer, "id" | "name" | "kind" | "width" | "height"> & Partial<Layer>): Layer => ({
  x: 0,
  y: 0,
  opacity: 1,
  visible: true,
  locked: false,
  fill: defaultDrawingColor,
  ...input,
});

export const greatWaveLayers = [
  layer({ id: "artwork", name: "Great Wave", kind: "image", ...documentSize, locked: true }),
  layer({
    id: "caption",
    name: "Caption card",
    kind: "rectangle",
    x: 60,
    y: 600,
    width: 680,
    height: 150,
    fill: "#10263b",
    opacity: 0.9,
  }),
  layer({
    id: "title",
    name: "Title",
    kind: "text",
    x: 85,
    y: 620,
    width: 630,
    height: 62,
    fill: "#ffffff",
    text: "The Great Wave",
    fontSize: 48,
  }),
  layer({
    id: "credit",
    name: "Credit",
    kind: "text",
    x: 85,
    y: 690,
    width: 630,
    height: 38,
    fill: "#ffffff",
    text: "Katsushika Hokusai · c. 1831 · public domain",
    fontSize: 23,
  }),
];

export const textLayer = (id: string, point: CanvasPoint) =>
  layer({
    id,
    kind: "text",
    name: "Text",
    width: 280,
    height: 56,
    x: Math.round(point.x),
    y: Math.round(point.y),
    text: "",
    fontSize: 36,
    fill: "#ffffff",
  });

const corners = [
  ["nw", "top left"],
  ["ne", "top right"],
  ["sw", "bottom left"],
  ["se", "bottom right"],
] as const;

export type CanvasPoint = { x: number; y: number };

export const drawnLayer = (
  id: string,
  kind: "rectangle" | "ellipse" | "brush",
  points: readonly CanvasPoint[],
  fill: string,
) => {
  const x = Math.min(...points.map((point) => point.x));
  const y = Math.min(...points.map((point) => point.y));
  const width = Math.max(1, Math.max(...points.map((point) => point.x)) - x);
  const height = Math.max(1, Math.max(...points.map((point) => point.y)) - y);
  return layer({
    id,
    kind,
    name: { rectangle: "Rectangle", ellipse: "Ellipse", brush: "Brush stroke" }[kind],
    x,
    y,
    width,
    height,
    fill,
    ...(kind === "brush" && {
      points: points.map((point) => ({ x: (point.x - x) / width, y: (point.y - y) / height })),
    }),
  });
};

export const LayerArtwork = ({ layer }: { layer: Layer }) => {
  const { kind, width, height, fill, text, points } = layer;
  if (kind === "image") return <img src={greatWave} alt="" draggable={false} />;
  if (kind === "text")
    return (
      <span className="marmalade-artwork-text" style={textAppearance(layer)}>
        {text}
      </span>
    );
  return (
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
      {kind === "rectangle" && <rect width={width} height={height} rx={8} fill={fill} />}
      {kind === "ellipse" && <ellipse cx={width / 2} cy={height / 2} rx={width / 2} ry={height / 2} fill={fill} />}
      {kind === "brush" && (
        <polyline
          points={points?.map(({ x, y }) => `${x * width},${y * height}`).join(" ")}
          fill="none"
          stroke={fill}
          strokeWidth={8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
};

export const ArtworkLayer = ({
  layer,
  selected,
  showHandles,
  editing,
  onSelect,
  onEdit,
  onFinish,
}: {
  layer: Layer;
  selected: boolean;
  showHandles: boolean;
  editing?: { seed?: string };
  onSelect: () => void;
  onEdit: (seed?: string) => void;
  onFinish: (text: string | undefined) => void;
}) => {
  const { id, kind, x, y, width, height, opacity, text, locked } = layer;
  const name = layer.name || "Untitled layer";
  const item = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef(false);
  useLayoutEffect(() => {
    if (editing || !restoreFocus.current) return;
    restoreFocus.current = false;
    item.current?.focus({ preventScroll: true });
  }, [editing]);

  const artwork = editing ? (
    <CanvasTextInput
      label={`Edit ${name}`}
      initialValue={editing.seed ?? text ?? ""}
      selectAll={editing.seed === undefined}
      className="marmalade-text-input"
      style={{ ...textAppearance(layer), opacity }}
      onFinish={(value, keyboard) => {
        restoreFocus.current = keyboard;
        onFinish(value);
      }}
    />
  ) : (
    <Button
      className="pstdio-drawing-shape marmalade-artwork"
      data-variant="ghost"
      aria-label={`Canvas layer: ${name}`}
      aria-pressed={selected}
      tabIndex={locked ? undefined : -1}
      onFocus={onSelect}
      onClick={() => {
        onSelect();
        if (kind === "text" && !locked) onEdit();
      }}
    >
      <span className="marmalade-layer-content" style={{ opacity }} aria-hidden="true">
        <LayerArtwork layer={layer} />
      </span>
    </Button>
  );

  if (locked) {
    return (
      <div className="pstdio-drawing-item" data-kind={kind} style={{ left: x, top: y, width, height }}>
        {artwork}
      </div>
    );
  }
  return (
    <CanvasItem
      value={id}
      ref={item}
      className="pstdio-drawing-item"
      data-kind={kind}
      tabIndex={0}
      role="group"
      aria-label={`Move ${name}`}
      aria-keyshortcuts={
        kind === "text"
          ? "F2 Enter Alt+ArrowUp Alt+ArrowDown Alt+ArrowLeft Alt+ArrowRight"
          : "Alt+ArrowUp Alt+ArrowDown Alt+ArrowLeft Alt+ArrowRight"
      }
      onFocus={onSelect}
      onKeyDown={(event) => {
        if (kind !== "text" || event.target !== event.currentTarget || event.nativeEvent.isComposing) return;
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        if (event.key === "F2" || event.key === "Enter") {
          event.preventDefault();
          onEdit();
        } else if (event.key.length === 1) {
          event.preventDefault();
          onEdit(event.key);
        }
      }}
    >
      {artwork}
      {selected &&
        showHandles &&
        !editing &&
        corners.map(([handle, corner]) => (
          <CanvasResizeHandle
            key={handle}
            id={`${id}-${handle}`}
            box={id}
            handle={handle}
            className="pstdio-drawing-resize"
            aria-label={`Resize ${name} from ${corner}`}
            type="button"
          />
        ))}
    </CanvasItem>
  );
};
