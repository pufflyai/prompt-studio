import { Box, Icon, Text, useSlotRecipe } from "@chakra-ui/react";
import { MousePointer2 } from "lucide-react";
import type { People } from "./board-motion";
import { type LiveBoardAdapter, pointerPosition, screenPoint } from "./board-state";
import type { CanvasPoint } from "./canvas.types";

export type Highlight = { id: string; name: string };

const useMarkStyles = () => {
  const recipe = useSlotRecipe({ key: "liveBoardMarks" });
  return {
    styles: recipe({}),
    drag: recipe({ variant: "drag" }).outline,
    flashOutline: recipe({ variant: "highlight" }).outline,
  };
};

interface MarksProps {
  pointers: boolean;
  people: People;
  board: LiveBoardAdapter;
  highlight?: Highlight;
}

export const Marks = (props: MarksProps) => {
  // The adapter keeps its identity when the local camera or shape bounds change.
  // Read its current geometry on every redraw, even if all peers are stationary.
  "use no memo";

  const { people, pointers, board, highlight } = props;
  const { styles, drag, flashOutline } = useMarkStyles();
  const { camera, width, height } = board.read();
  const outline = (id: string, label: string, position?: CanvasPoint, flash = false) => {
    const bounds = board.bounds(id);
    if (!bounds) return null;
    const { x, y } = position ?? bounds;
    const point = screenPoint(camera, x, y);
    const selection = position ? drag : styles.outline;
    return (
      <Box
        css={flash ? flashOutline : selection}
        style={{
          transform: `translate(${point.x}px, ${point.y}px)`,
          width: bounds.width * camera.zoom,
          height: bounds.height * camera.zoom,
        }}
        data-drag-preview={position ? id : undefined}
        data-live-selection={!position && !flash ? id : undefined}
      >
        {label && (
          <Text css={styles.label} bottom={point.y >= 28 ? "100%" : undefined} top={point.y < 28 ? "100%" : undefined}>
            {label}
          </Text>
        )}
      </Box>
    );
  };
  return (
    <Box css={styles.layer}>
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
                    css={styles.pointer}
                    style={{ transform: `translate(${point.x - 3}px, ${point.y - 3}px)` }}
                  />
                  <Text
                    css={styles.alias}
                    data-live-pointer
                    style={{
                      transform: `translate(clamp(0px, ${point.x + 14}px, ${width}px - 100%), clamp(0px, ${point.y + 16}px, ${height}px - 100%))`,
                    }}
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
