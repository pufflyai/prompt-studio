import { defineSlotRecipe } from "@chakra-ui/react";

export const kanbanBoardColumnSlotRecipe = defineSlotRecipe({
  slots: ["root", "header", "entry", "empty", "scrollbar"],
  base: {
    root: {
      paddingY: "compact",
      "&[data-has-groups]": { borderColor: "border.subtle", bg: "bg.subtle" },
      // Reserve the outside target before dragging to keep the cards stationary.
      '&[data-has-groups="true"]': { pb: "lg" },
      '&[data-drop-target="column"]': { borderColor: "border.accent", borderStyle: "solid", bg: "bg.active" },
    },
    header: { paddingX: "compact" },
    entry: {
      paddingX: "compact",
      paddingBottom: "xs",
      "&[data-drop-group]": {
        bg: "border.accent/10",
        _before: {
          content: '""',
          position: "absolute",
          inset: "0",
          pointerEvents: "none",
          borderColor: "border.accent",
          borderInlineWidth: "2px",
          borderRadius: "inherit",
        },
      },
      '&[data-drop-first="true"]': { borderTopRadius: "sm", _before: { borderTopWidth: "2px" } },
      '&[data-drop-last="true"]': { borderBottomRadius: "sm", _before: { borderBottomWidth: "2px" } },
    },
    empty: { paddingX: "compact" },
    scrollbar: { margin: "0" },
  },
});
