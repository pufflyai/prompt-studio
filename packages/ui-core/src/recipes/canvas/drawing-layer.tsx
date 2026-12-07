import { isComposing } from "@ui-sdk/core";
import { Input } from "@ui-sdk/react/input";
import { useLayoutEffect, useRef, useState } from "react";
import type { CanvasShape } from "../../canvas";
import { CanvasItem, CanvasResizeHandle } from "./viewport";

const corners = [
  ["nw", "top left"],
  ["ne", "top right"],
  ["sw", "bottom left"],
  ["se", "bottom right"],
] as const;
const layerNudges = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as const;

export const DrawingLayer = ({
  shape,
  selected,
  onSelect,
  onChange,
}: {
  shape: CanvasShape;
  selected: boolean;
  onSelect: () => void;
  onChange: (patch: Partial<CanvasShape>) => void;
}) => {
  const { id, kind, label, opacity, fill, x, y } = shape;
  const [text, setText] = useState<string>();
  const shapeButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  useLayoutEffect(() => {
    if (text !== undefined || !restoreFocus.current) return;
    restoreFocus.current = false;
    shapeButton.current?.focus({ preventScroll: true });
  }, [text]);
  const finish = (value?: string, keyboard = false) => {
    restoreFocus.current = keyboard;
    setText(undefined);
    if (value?.trim() && value !== label) onChange({ label: value });
  };
  const edit = () => {
    if (kind === "text") setText(label);
  };

  return (
    <CanvasItem value={id} className="pstdio-drawing-item" data-selected={selected || undefined}>
      {text === undefined ? (
        <button
          ref={shapeButton}
          type="button"
          className="pstdio-drawing-shape"
          data-kind={kind}
          aria-label={label}
          aria-pressed={selected}
          style={{ opacity, backgroundColor: kind !== "text" ? fill : undefined }}
          onClick={onSelect}
          onFocus={onSelect}
          onDoubleClick={edit}
          onKeyDown={(event) => {
            if (event.key === "F2") edit();
            const direction = layerNudges[event.key as keyof typeof layerNudges];
            if (!direction || event.altKey) return;
            event.preventDefault();
            const amount = event.shiftKey ? 10 : 1;
            onChange({ x: x + direction[0] * amount, y: y + direction[1] * amount });
          }}
        >
          {kind === "text" && label}
        </button>
      ) : (
        <Input
          autoFocus
          aria-label={`Edit ${label}`}
          className="pstdio-drawing-inline-text"
          value={text}
          onChange={(event) => setText(event.currentTarget.value)}
          onBlur={(event) => finish(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (isComposing(event.nativeEvent) || (event.key !== "Escape" && event.key !== "Enter")) return;
            event.preventDefault();
            event.stopPropagation();
            finish(event.key === "Enter" ? event.currentTarget.value : undefined, true);
          }}
        />
      )}
      {selected &&
        text === undefined &&
        corners.map(([handle, corner]) => (
          <CanvasResizeHandle
            key={handle}
            aria-label={`Resize ${label} from ${corner}`}
            type="button"
            className="pstdio-drawing-resize"
            id={`${id}-${handle}`}
            box={id}
            handle={handle}
          />
        ))}
    </CanvasItem>
  );
};
