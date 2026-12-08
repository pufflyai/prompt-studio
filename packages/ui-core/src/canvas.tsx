import { Button } from "@ui-sdk/react/button";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import { Circle, Square, Type } from "lucide-react";
import { useId, useRef, useState } from "react";
import { NumberStepper } from "./components/number-stepper";
import { ValueSlider } from "./components/value-slider";
import { DrawingLayer } from "./recipes/canvas/drawing-layer";
import { CanvasViewport, type CanvasViewportHandle, canvasBounds } from "./recipes/canvas/viewport";

export { CanvasTextInput } from "./recipes/canvas/text-input";
export {
  CanvasItem,
  CanvasResizeHandle,
  CanvasViewport,
  type CanvasViewportHandle,
  type CanvasViewportProps,
} from "./recipes/canvas/viewport";

export interface CanvasShape {
  id: string;
  kind: "rectangle" | "ellipse" | "text";
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fill: string;
  opacity?: number;
}

const layerTools = [
  { kind: "rectangle", label: "Rectangle", Icon: Square },
  { kind: "ellipse", label: "Ellipse", Icon: Circle },
  { kind: "text", label: "Text", Icon: Type },
] as const;

export const DiagramCanvas = ({
  shapes,
  onChange,
}: {
  shapes: readonly CanvasShape[];
  onChange: (shapes: CanvasShape[]) => void;
}) => {
  const [selected, setSelected] = useState<string | undefined>(shapes[0]?.id);
  const viewport = useRef<CanvasViewportHandle>(null);
  const idPrefix = useId();
  const current = shapes.find(({ id }) => id === selected);
  const update = (id: string, patch: Partial<CanvasShape>) =>
    onChange(shapes.map((shape) => (shape.id === id ? { ...shape, ...patch } : shape)));
  const add = (kind: CanvasShape["kind"], label: string) => {
    const id = crypto.randomUUID();
    const width = 120;
    const height = 72;
    const visible = viewport.current?.visible();
    onChange([
      ...shapes,
      {
        id,
        kind,
        label,
        x: visible ? Math.round((visible.left + visible.right - width) / 2) : 32,
        y: visible ? Math.round((visible.top + visible.bottom - height) / 2) : 32,
        width,
        height,
        fill: "#527fd7",
      },
    ]);
    setSelected(id);
  };
  return (
    <div className="pstdio-drawing">
      <fieldset className="pstdio-diagram-actions" aria-label="Add layer">
        {layerTools.map(({ kind, label, Icon }) => (
          <Button key={kind} data-variant="ghost" onClick={() => add(kind, label)}>
            <Icon data-pstdio-icon="small" aria-hidden="true" />
            {label}
          </Button>
        ))}
      </fieldset>
      <CanvasViewport
        ref={viewport}
        label="Drawing canvas"
        fitBounds={canvasBounds(shapes)}
        boxes={Object.fromEntries(shapes.map(({ id, x, y, width, height }) => [id, { x, y, width, height }]))}
        itemLabel={(id) => shapes.find((shape) => shape.id === id)?.label}
        onMove={(positions) => onChange(shapes.map((shape) => ({ ...shape, ...positions[shape.id] })))}
        onResize={(boxes) => onChange(shapes.map((shape) => ({ ...shape, ...boxes[shape.id] })))}
      >
        {() =>
          shapes.map((shape) => (
            <DrawingLayer
              key={shape.id}
              shape={shape}
              selected={shape.id === selected}
              onSelect={() => setSelected(shape.id)}
              onChange={(patch) => update(shape.id, patch)}
            />
          ))
        }
      </CanvasViewport>
      <aside className="pstdio-diagram-inspector" aria-label="Layers">
        <h3>Layers</h3>
        <ul>
          {shapes.map(({ id, label }) => (
            <li key={id}>
              <Button data-variant="ghost" aria-pressed={selected === id} onClick={() => setSelected(id)}>
                {label}
              </Button>
            </li>
          ))}
        </ul>
        {current && (
          <fieldset>
            <legend>Layer properties</legend>
            <label htmlFor={`${idPrefix}-name`}>
              Name{" "}
              <Input
                id={`${idPrefix}-name`}
                value={current.label}
                onChange={(event) => update(current.id, { label: event.currentTarget.value })}
              />
            </label>
            <div className="pstdio-diagram-dimensions">
              {(["x", "y", "width", "height"] as const).map((dimension) => (
                <Field key={dimension}>
                  <FieldLabel>{dimension}</FieldLabel>
                  <NumberStepper
                    key={current.id}
                    label={dimension}
                    value={current[dimension]}
                    min={dimension === "width" || dimension === "height" ? 1 : undefined}
                    onValueChange={(value, details) => {
                      if (value === null || !Number.isInteger(value) || details.reason === "input-commit") {
                        details.cancel();
                        return;
                      }
                      update(current.id, { [dimension]: value });
                    }}
                  />
                </Field>
              ))}
            </div>
            {current.kind !== "text" && (
              <label htmlFor={`${idPrefix}-fill`}>
                Fill{" "}
                <Input
                  type="color"
                  id={`${idPrefix}-fill`}
                  value={current.fill}
                  onChange={(event) => update(current.id, { fill: event.currentTarget.value })}
                />
              </label>
            )}
            <div>
              <span>Opacity {Math.round((current.opacity ?? 1) * 100)}%</span>
              <ValueSlider
                label="Opacity"
                min={0}
                max={100}
                value={Math.round((current.opacity ?? 1) * 100)}
                onChange={(value) => update(current.id, { opacity: value / 100 })}
              />
            </div>
            <Button
              data-variant="destructive"
              onClick={() => {
                onChange(shapes.filter(({ id }) => id !== current.id));
                setSelected(undefined);
              }}
            >
              Remove layer
            </Button>
          </fieldset>
        )}
      </aside>
    </div>
  );
};
