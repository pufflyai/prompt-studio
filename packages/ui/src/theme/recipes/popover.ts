import { defineSlotRecipe } from "@chakra-ui/react";
import { popoverAnatomy } from "@chakra-ui/react/anatomy";

export const popoverRecipe = defineSlotRecipe({
  slots: popoverAnatomy.keys(),
  base: {
    positioner: {
      _focus: { outline: "none" },
    },
    closeTrigger: {
      textStyle: "label/M/medium",
      color: "fg",
    },
    arrow: {
      bg: "background-primary !important",
      borderColor: "button-secondary-stroke",
    },
    content: {
      gap: "8px",
      px: "sm",
      py: "xs",
      borderRadius: "xs",
      // Keeps the popover off the edge of the panel it opens from.
      my: "2xs",
      bg: "bg",
      borderWidth: "1px",
      borderStyle: "solid",
      borderColor: "border.subtle",
      overflow: "visible",
      _focus: { outline: "none" },
    },
    title: {
      borderBottom: "none",
      textStyle: "label/M/medium",
      bg: "bg",
    },
    header: { padding: "0" },
    body: { padding: "0", textStyle: "primary" },
    footer: { padding: "0" },
  },
  variants: {
    variant: {
      panel: {
        content: { "--popover-size": "sizes.popover-panel", gap: "md", borderColor: "border" },
        title: { textStyle: "label/M/medium" },
      },
      responsive: {
        content: { width: "unset" },
      },
      // The webview scrolls within the space available at the popover's placement.
      widget: {
        content: {
          "--status-widget-fill": "{colors.bg}",
          bg: "var(--status-widget-fill)",
          px: "0",
          py: "0",
          gap: "0",
          m: "2xs",
          width: "performance-popover",
          "&:has([data-popover-fit-content])": { width: "max-content", minWidth: "2xs" },
          maxW: "calc(100vw - var(--chakra-spacing-md) * 2)",
          maxH: "var(--available-height)",
          overflow: "hidden",
        },
        body: {
          minH: "0",
          display: "flex",
          flexDirection: "column",
          // Keep the frame within the popover's top and bottom borders.
          "& iframe": { maxHeight: "calc(var(--available-height) - 2px)" },
        },
      },
    },
    size: {
      "2xl": {
        content: { width: "2xl" },
      },
    },
  },
});
