import { Box, chakra, HStack, IconButton, type StackProps, Text } from "@chakra-ui/react";
import { useEffect, useRef, useState } from "react";
import { ExampleIcon } from "../icon";
import type { ExampleViewInput } from "../view-context";
import { createKilnScene } from "./kiln-scene";

const Chip = (props: StackProps) => (
  <HStack
    position="absolute"
    gap="1.5"
    px="xs"
    py="1"
    borderRadius="xs"
    bg="bg/80"
    fontFamily="mono"
    fontSize="xs"
    {...props}
  />
);

export const KilnViewport = (props: { input: ExampleViewInput }) => {
  const { input } = props;
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<ReturnType<typeof createKilnScene> | null>(null);
  const [wireframe, setWireframe] = useState(false);
  useEffect(() => {
    if (!canvas.current) return;
    const editor = createKilnScene(canvas.current, input.host);
    scene.current = editor;
    return () => {
      editor.dispose();
      scene.current = null;
    };
  }, [input.host]);
  useEffect(() => scene.current?.setWireframe(wireframe), [wireframe]);

  return (
    <Box position="relative" h="full" overflow="hidden">
      <chakra.canvas
        ref={canvas}
        display="block"
        w="full"
        h="full"
        touchAction="none"
        tabIndex={0}
        aria-label="Perspective viewport, drag to orbit and scroll to zoom"
      />
      <Chip top="sm" left="sm">
        <ExampleIcon name="Camera" size={13} /> Perspective
      </Chip>
      <Chip top="sm" right="sm" p="1" gap="1">
        <IconButton
          aria-label="Wireframe"
          aria-pressed={wireframe}
          size="xs"
          variant="ghost"
          onClick={() => setWireframe(!wireframe)}
        >
          <ExampleIcon name="Grid3x3" />
        </IconButton>
        <IconButton aria-label="Reset camera" size="xs" variant="ghost" onClick={() => scene.current?.resetView()}>
          <ExampleIcon name="RotateCcw" />
        </IconButton>
      </Chip>
      <Chip bottom="sm" left="sm" aria-hidden="true" color="orange.300">
        X
        <Text as="span" color="green.300">
          Y
        </Text>
        Z
      </Chip>
    </Box>
  );
};
