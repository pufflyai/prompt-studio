import { Box, chakra, HStack, IconButton, Separator, Stack, Text } from "@chakra-ui/react";
import { useEffect, useRef, useState } from "react";
import { useExampleStore } from "../example-store";
import { ExampleIcon } from "../icon";
import { type ExampleViewInput, usePageSelection } from "../view-context";
import { selectedKilnObject } from "./kiln-edits";
import { createKilnScene, type KilnTool } from "./kiln-scene";
import { kilnStore } from "./kiln-state";

// The letters are the ones people know from Blender.
const tools: { id: KilnTool; label: string; icon: string; key: string }[] = [
  { id: "select", label: "Select", icon: "MousePointer2", key: "w" },
  { id: "translate", label: "Move", icon: "Move", key: "g" },
  { id: "rotate", label: "Rotate", icon: "RotateCw", key: "r" },
  { id: "scale", label: "Scale", icon: "Scaling", key: "s" },
];

const Tool = (props: { label: string; icon: string; active?: boolean; shortcut?: string; onClick(): void }) => (
  <IconButton
    aria-label={props.label}
    aria-pressed={props.active}
    aria-keyshortcuts={props.shortcut}
    title={props.shortcut ? `${props.label} (${props.shortcut})` : props.label}
    size="sm"
    variant={props.active ? "primary" : "ghost"}
    onClick={props.onClick}
  >
    <ExampleIcon name={props.icon} />
  </IconButton>
);

const Location = (props: { input: ExampleViewInput }) => {
  const { frame } = useExampleStore(kilnStore);
  const object = selectedKilnObject(usePageSelection(props.input.host));
  return (
    <Stack
      position="absolute"
      top="sm"
      left="16"
      gap="0"
      fontSize="xs"
      textShadow="0 1px 2px black"
      pointerEvents="none"
    >
      <Text>User Perspective</Text>
      <Text as="output">
        ({frame}) Still life | {object.name}
      </Text>
    </Stack>
  );
};

export const KilnViewport = (props: { input: ExampleViewInput }) => {
  const { input } = props;
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<ReturnType<typeof createKilnScene> | null>(null);
  const [wireframe, setWireframe] = useState(false);
  const [tool, setTool] = useState<KilnTool>("translate");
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
  useEffect(() => scene.current?.setTool(tool), [tool]);

  return (
    <Box position="relative" h="full" overflow="hidden">
      <chakra.canvas
        ref={canvas}
        display="block"
        w="full"
        h="full"
        touchAction="none"
        tabIndex={0}
        outline="none"
        aria-label="Viewport. Drag to orbit, scroll to zoom, and press G, R or S to move, rotate or scale."
        onKeyDown={(event) => {
          if (event.metaKey || event.ctrlKey || event.altKey) return;
          const next = tools.find(({ key }) => key === event.key.toLowerCase());
          if (next) setTool(next.id);
        }}
      />
      <Stack position="absolute" top="3.75rem" left="sm" gap="2xs" p="2xs" rounded="sm" bg="bg/80">
        {tools.map(({ id, label, icon, key }) => (
          <Tool
            key={id}
            label={label}
            icon={icon}
            shortcut={key.toUpperCase()}
            active={id === tool}
            onClick={() => setTool(id)}
          />
        ))}
        <Separator />
        <Tool label="Wireframe" icon="Grid3x3" active={wireframe} onClick={() => setWireframe(!wireframe)} />
        <Tool label="Reset camera" icon="RotateCcw" onClick={() => scene.current?.resetView()} />
      </Stack>
      <Location input={input} />
      <HStack position="absolute" bottom="xs" left="sm" gap="md" fontSize="xs" color="fg.muted" pointerEvents="none">
        <Text>Click to select</Text>
        <Text>Drag to orbit</Text>
        <Text>Scroll to zoom</Text>
      </HStack>
    </Box>
  );
};
