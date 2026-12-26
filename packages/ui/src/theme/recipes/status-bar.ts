import { defineSlotRecipe } from "@chakra-ui/react";

export const statusBarSlotRecipe = defineSlotRecipe({
  slots: ["root", "item"],
  base: {
    root: {
      display: "flex",
      alignItems: "stretch",
      marginRight: "panel-gap",
      gap: "2xs",
      height: "full",
      minWidth: "0",
    },
    item: {
      position: "absolute",
      insetBlock: "0",
      width: "max-content",
      minWidth: "0",
      marginBlock: "status-widget-inset",
      paddingBlock: "status-widget-inset",
      paddingInline: "xs",
      borderRadius: "xs",
      display: "flex",
      alignItems: "stretch",
      outline: "none",
      textStyle: "label/XS/medium",
      "--status-widget-fill": "{colors.bg}",
      bg: "var(--status-widget-fill)",
      // A frame can paint its own canvas. Give it the same fill as the status surface.
      "& iframe": { bg: "var(--status-widget-fill)" },
      _focusWithin: { "--status-widget-fill": "{colors.bg.muted}" },
      "&[data-state=open]": { "--status-widget-fill": "{colors.bg.muted}" },
      _hover: { "--status-widget-fill": "{colors.bg.hover}", color: "fg" },
      "&[data-sortable]": { cursor: "grab" },
      "&[data-dragging]": { zIndex: "docked", pointerEvents: "none", cursor: "grabbing", shadow: "md" },
    },
  },
});
