import { chakra } from "@chakra-ui/react";
import { useEffect, useRef, useState } from "react";
import type { MarmaladeLayer } from "./marmalade.types";
import { marmaladeStore } from "./marmalade-store";
import { marmaladeBounds, marmaladeLineHeight, marmaladeTextAnchor, marmaladeTextStyle } from "./marmalade-text";

/** Types over the artwork in the layer's own font, so nothing moves when editing starts or ends. */
export const MarmaladeTextEditor = ({ layer, onClose }: { layer: MarmaladeLayer; onClose(): void }) => {
  const [text, setText] = useState(layer.text ?? "");
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  const style = marmaladeTextStyle(layer);
  const bounds = marmaladeBounds({ ...layer, text });
  const { x, anchor } = marmaladeTextAnchor(layer);
  // Room for the letter that is about to be typed, so a line never wraps.
  const width = bounds.width + style.fontSize * 2;
  const shift = { start: 0, middle: width / 2, end: width }[anchor];
  return (
    <>
      <rect
        {...bounds}
        fill="none"
        stroke="var(--chakra-colors-border-accent)"
        strokeWidth={2}
        vectorEffect="non-scaling-stroke"
      />
      <foreignObject x={x - shift} y={0} width={width} height={bounds.height}>
        <chakra.textarea
          aria-label={`Text of ${layer.name}`}
          ref={field}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onPointerDown={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Escape") event.currentTarget.blur();
          }}
          onBlur={() => {
            if (text !== layer.text) void marmaladeStore.dispatch({ type: "text", id: layer.id, text });
            onClose();
          }}
          style={{ ...style, lineHeight: marmaladeLineHeight, color: layer.color ?? "#ffffff" }}
          display="block"
          w="full"
          h="full"
          p="0"
          bg="transparent"
          border="none"
          outline="none"
          resize="none"
          overflow="hidden"
          whiteSpace="pre"
          textAlign={layer.align ?? "left"}
        />
      </foreignObject>
    </>
  );
};
