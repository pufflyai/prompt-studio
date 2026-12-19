import { defineSlotRecipe } from "@chakra-ui/react";

export const kanbanLaneRowSlotRecipe = defineSlotRecipe({
  slots: ["row", "handle", "grip", "swatch", "add", "header", "title"],
  base: {
    header: { alignSelf: "stretch", justifyContent: "flex-start", px: "xs", bg: "bg.subtle" },
    title: { textStyle: "label/S/medium" },
    row: {
      alignItems: "center",
      gap: "2xs",
      borderRadius: "sm",
      position: "relative",
      "&[data-dragging]": { zIndex: 1, bg: "bg.muted" },
    },
    handle: {
      alignItems: "center",
      flex: "1",
      minW: "0",
      gap: "xs",
      px: "xs",
      minH: "kanban-lane-row",
      borderRadius: "sm",
      userSelect: "none",
      "&[data-reorderable]": {
        cursor: "grab",
        _active: { cursor: "grabbing" },
        _hover: { bg: "bg.hover" },
        focusVisibleRing: "inside",
      },
    },
    grip: { boxSize: "icon-xs", color: "fg.muted" },
    swatch: { bg: "colorPalette.solid", boxSize: "2", flexShrink: 0, borderRadius: "xs" },
    add: { width: "full", height: "auto", minH: "kanban-lane-row", justifyContent: "flex-start", color: "fg.muted" },
  },
});
