import { defineRecipe } from "@chakra-ui/react";

export const chatOutlineRecipe = defineRecipe({
  base: {
    position: "absolute",
    insetInlineStart: "xs",
    insetBlock: "0",
    pointerEvents: "none",
    width: "9",
    zIndex: 2,
    "& [data-chat-outline]": { position: "relative", display: "flex", alignItems: "center", height: "full" },
    "& [data-outline-trigger]": { boxSize: "9", borderRadius: "full", bg: "bg", pointerEvents: "auto" },
    "& [data-outline-rail]": {
      position: "absolute",
      insetInlineStart: "100%",
      width: "full",
      height: "var(--chat-outline-height)",
      maxHeight: "min(100%, {sizes.48})",
      borderWidth: "1px",
      borderRadius: "xs",
      bg: "bg",
      shadow: "md",
      visibility: "hidden",
    },
    "& [data-outline-open] [data-outline-rail]": { visibility: "visible", pointerEvents: "auto" },
    // The reading column is 46rem wide. The inline outline fits when each side has a 3rem gutter.
    "@container (min-width: 52rem)": {
      "& [data-outline-trigger]": { display: "none" },
      "& [data-outline-rail]": {
        position: "static",
        height: "full",
        maxHeight: "full",
        borderWidth: "0",
        bg: "transparent",
        shadow: "none",
        visibility: "visible",
      },
      "& [data-outline-open] [data-outline-rail]": { pointerEvents: "none" },
    },
    // The inline rail leaves the space between buttons transparent to pointer input.
    "& [data-outline-entry]": { display: "flex", alignItems: "center", width: "full", px: "xs", pointerEvents: "auto" },
    "& [data-outline-entry] > span": {
      width: "2",
      h: "0.5",
      bg: "fg.muted",
      transition:
        "width {durations.panel-close} {easings.enter}, background-color {durations.panel-close} {easings.enter}",
      _motionReduce: { transition: "none" },
    },
    "& [data-outline-entry][aria-current] > span": { bg: "fg" },
    "& [data-outline-entry]:is(:hover, :focus-visible) > span": { width: "5", bg: "fg" },
  },
});
