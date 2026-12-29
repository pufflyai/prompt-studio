import { Box, Icon, Text } from "@chakra-ui/react";
import { MousePointer2 } from "lucide-react";
import type { People } from "./board-motion";
import { type LiveBoardAdapter, pointerPosition, screenPoint } from "./board-state";
import type { CanvasPoint } from "./canvas.types";

export type Highlight = { id: string; name: string };

export const Marks = ({
  people,
  pointers,
  board,
  highlight,
}: {
  pointers: boolean;
  people: People;
  board: LiveBoardAdapter;
  highlight?: Highlight;
}) => {
  const { camera, width, height } = board.read();
  const outline = (id: string, label: string, position?: CanvasPoint, flash = false) => {
    const bounds = board.bounds(id);
    if (!bounds) return null;
    const { x, y } = position ?? bounds;
    const point = screenPoint(camera, x, y);
    return (
      <Box
        position="absolute"
        left="0"
        top="0"
        style={{
          transform: `translate(${point.x}px, ${point.y}px)`,
          width: bounds.width * camera.zoom,
          height: bounds.height * camera.zoom,
        }}
        borderWidth={flash ? "4px" : "2px"}
        data-drag-preview={position ? id : undefined}
        borderStyle={position ? "dashed" : "solid"}
        borderColor={flash ? "fg.warning" : "border.accent"}
        borderRadius="sm"
      >
        {label && (
          <Text
            position="absolute"
            bottom={point.y >= 28 ? "100%" : undefined}
            top={point.y < 28 ? "100%" : undefined}
            whiteSpace="nowrap"
            textStyle="paragraph/XS/regular"
            bg="bg.inverted"
            color="fg.inverted"
            px="xs"
            width="fit-content"
          >
            {label}
          </Text>
        )}
      </Box>
    );
  };
  return (
    <Box position="absolute" inset="0" pointerEvents="none" overflow="hidden" zIndex="2">
      {people.flatMap((person) =>
        person.views.map(({ viewId, state }) => {
          if (!state) return null;
          const point =
            state.x !== null && state.y !== null
              ? pointerPosition(screenPoint(camera, state.x, state.y), width, height)
              : undefined;
          const alias = person.self ? "Your other view" : person.displayName;
          const label = pointers && point ? "" : alias;
          return (
            <Box key={viewId}>
              {state.dragging && state.left !== null && state.top !== null
                ? outline(state.dragging, label, { x: state.left, y: state.top })
                : state.selected && outline(state.selected, label)}
              {pointers && point && (
                <>
                  <Icon
                    as={MousePointer2}
                    aria-hidden
                    color="fg.inverted"
                    fill="bg.inverted"
                    boxSize="5"
                    position="absolute"
                    left="0"
                    top="0"
                    style={{ transform: `translate(${point.x - 3}px, ${point.y - 3}px)` }}
                  />
                  <Text
                    position="absolute"
                    data-live-pointer
                    left="0"
                    top="0"
                    style={{
                      transform: `translate(clamp(0px, ${point.x + 14}px, ${width}px - 100%), clamp(0px, ${point.y + 16}px, ${height}px - 100%))`,
                    }}
                    maxW="full"
                    truncate
                    whiteSpace="nowrap"
                    bg="bg.inverted"
                    color="fg.inverted"
                    px="xs"
                    borderRadius="sm"
                    textStyle="paragraph/XS/regular"
                  >
                    {point.direction}
                    {alias}
                  </Text>
                </>
              )}
            </Box>
          );
        }),
      )}
      {highlight && outline(highlight.id, `${highlight.name} highlighted`, undefined, true)}
    </Box>
  );
};
