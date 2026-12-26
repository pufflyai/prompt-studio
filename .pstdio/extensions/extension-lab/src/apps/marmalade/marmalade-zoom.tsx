import { Button, HStack, IconButton, Text } from "@chakra-ui/react";
import { type RefObject, useEffect, useState } from "react";
import { ExampleIcon } from "../../icon";
import type { MarmaladeState } from "./marmalade.types";
import { marmaladeStore } from "./marmalade-store";

const zoomTo = (zoom: number) =>
  void marmaladeStore.dispatch({ type: "viewport", zoom: Math.min(4, Math.max(0.25, zoom)) });

/** The stored zoom starts at "fits the window". People see the real scale: at 100% one unit is one pixel. */
export const MarmaladeZoom = (props: { canvas: RefObject<SVGSVGElement | null>; state: MarmaladeState }) => {
  const { canvas, state } = props;
  const [size, setSize] = useState<{ width: number; height: number }>();
  useEffect(() => {
    if (!canvas.current) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(canvas.current);
    return () => observer.disconnect();
  }, [canvas]);
  const fit = size && Math.min(size.width / state.document.width, size.height / state.document.height);
  return (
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
        disabled={state.zoom <= 0.25}
        onClick={() => zoomTo(state.zoom - 0.25)}
      >
        <ExampleIcon name="Minus" />
      </IconButton>
      <Text textStyle="label/S/regular" minW="9" textAlign="center" aria-label="Zoom">
        {fit ? `${Math.round(fit * state.zoom * 100)}%` : ""}
      </Text>
      <IconButton
        aria-label="Zoom in"
        size="xs"
        variant="ghost"
        disabled={state.zoom >= 4}
        onClick={() => zoomTo(state.zoom + 0.25)}
      >
        <ExampleIcon name="Plus" />
      </IconButton>
      <Button
        variant="ghost"
        size="xs"
        disabled={state.zoom === 1 && !state.pan.x && !state.pan.y}
        onClick={() => void marmaladeStore.dispatch({ type: "viewport", zoom: 1, pan: { x: 0, y: 0 } })}
      >
        Fit to content
      </Button>
    </HStack>
  );
};
