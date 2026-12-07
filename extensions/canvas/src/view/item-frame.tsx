import { Box, Icon, Text } from "@chakra-ui/react";
import { resolveIconComponent, Tooltip } from "@pstdio/ui";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { CanvasItem } from "../canvas-model";
import { Button } from "../components/themed-primitives";
import type { CanvasRuntime } from "../controller/runtime";
import { FramePreview } from "../frames/frame";
import { FrameThemePicker } from "./frame-theme-picker";

const Grip = resolveIconComponent("grip-vertical")!;

interface ItemProps {
  visible: boolean;
  item: CanvasItem;
  instructions: string;
  runtime: CanvasRuntime;
}
export const ItemFrame = (props: ItemProps) => {
  const { item, runtime } = props;
  const selected = useSyncExternalStore(runtime.selection.subscribe, () => runtime.selection.get() === item.id);
  const [feedback, setFeedback] = useState<"" | "Copied" | "Select and copy the name">("");
  const wrapper = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    runtime.register(item.id, wrapper.current);
    return () => runtime.register(item.id, null);
  }, [item.id, runtime]);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(timer.current);
    };
  }, []);
  const copy = async () => {
    clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(item.name);
      if (!mounted.current) return;
      setFeedback("Copied");
      timer.current = setTimeout(() => setFeedback(""), 1500);
    } catch {
      if (mounted.current) setFeedback("Select and copy the name");
    }
  };
  return (
    <Box
      data-canvas-item={item.id}
      data-canvas-selected={selected}
      data-canvas-control
      onClickCapture={() => runtime.select(item.id)}
      ref={wrapper}
      position="absolute"
      top="0"
      left="0"
      w={`${item.width}px`}
      borderRadius="xs"
      outline={selected ? "2px solid" : "none"}
      outlineColor="border.accent"
      outlineOffset="2px"
    >
      {props.visible && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "var(--pstdio-space-md)",
            flexWrap: "wrap",
            paddingBottom: "var(--pstdio-space-md)",
            cursor: "default",
          }}
        >
          <Tooltip content="Move with the arrow keys. Hold Shift for larger steps." openDelay={300}>
            <Button
              variant="ghost-static"
              size="sm"
              cursor="default"
              data-canvas-handle={item.id}
              aria-label={`Move ${item.name}`}
              touchAction="none"
              aria-describedby={props.instructions}
            >
              <Icon as={Grip} boxSize="icon-md" />
            </Button>
          </Tooltip>
          <Tooltip content="Copy this name to reference the design" openDelay={300}>
            <Button
              variant="display-link"
              size="xs"
              cursor="default"
              onClick={() => void copy()}
              aria-label={item.name}
            >
              {item.name}
            </Button>
          </Tooltip>
          <FrameThemePicker item={item} runtime={runtime} />
          <Text role="status" aria-live="polite" textStyle="label/XS" color="fg.muted">
            {feedback}
          </Text>
          {feedback === "Select and copy the name" && (
            <Text tabIndex={0} userSelect="text" textStyle="label/S/medium">
              {item.name}
            </Text>
          )}
        </div>
      )}
      <Box
        minH={`${item.height}px`}
        position="relative"
        display="flow-root"
        borderWidth="1px"
        borderColor="border.subtle"
        bg="bg"
        borderRadius="xs"
        data-canvas-preview={item.id}
      >
        <div inert={!selected} style={{ pointerEvents: selected ? "auto" : "none" }}>
          {/* A new build of this canvas restarts only its own frames. */}
          <FramePreview
            key={item.preview.revision}
            item={item}
            runtime={runtime}
            container={wrapper}
            selected={selected}
          />
        </div>
        {!selected && (
          <Button
            position="absolute"
            inset="0"
            w="full"
            h="full"
            p="0"
            variant="ghost-static"
            cursor="default"
            aria-label={`Select ${item.name}`}
            aria-describedby={props.instructions}
            data-canvas-select
            onClick={() => runtime.select(item.id)}
          >
            <Text srOnly>Select {item.name} to interact</Text>
          </Button>
        )}
      </Box>
    </Box>
  );
};
