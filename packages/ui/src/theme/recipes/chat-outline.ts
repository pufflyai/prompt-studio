import { defineRecipe } from "@chakra-ui/react";

export const chatOutlineRecipe = defineRecipe({
  base: {
    "& [data-chat-outline-host]": {
      position: "absolute",
      insetInlineStart: "0",
      insetBlock: "0",
      pointerEvents: "none",
      width: "9",
      zIndex: 2,
    },
    "& [data-chat-transcript]": { px: "xs" },
    // Reserve room only for the closed trigger. The open outline can float over the transcript.
    "&[data-has-outline=true] [data-chat-transcript]": {
      paddingInlineStart: "9",
    },
    "& [data-chat-outline]": {
      position: "relative",
      display: "flex",
      alignItems: "center",
      height: "full",
      "--chat-outline-bubble-height": "min(100%, {sizes.60}, calc(var(--chat-outline-height) + 2px))",
    },
    // Make the gutter beside the open bubble hoverable so the pointer can travel diagonally to any row.
    "& [data-outline-open]::before": {
      content: '""',
      position: "absolute",
      insetInline: "0",
      insetBlockStart: "50%",
      transform: "translateY(-50%)",
      height: "var(--chat-outline-bubble-height)",
      pointerEvents: "auto",
    },
    "& [data-outline-trigger]": {
      position: "relative",
      boxSize: "9",
      insetInlineStart: "calc(-1 * {spacing.xs})",
      transition: "inset-inline-start {durations.panel-close} {easings.enter}",
      _motionReduce: { transition: "none" },
      shadow: "sm",
      borderRadius: "full",
      bg: "bg",
      pointerEvents: "auto",
    },
    "& [data-outline-open] [data-outline-trigger], & [data-outline-trigger]:focus-visible": { insetInlineStart: "0" },
    "& [data-outline-rail]": {
      position: "absolute",
      insetInlineStart: "100%",
      width: "min({sizes.60}, calc(100cqw - {sizes.9} - 2 * {spacing.xs}))",
      height: "var(--chat-outline-bubble-height)",
      borderWidth: "1px",
      borderRadius: "xs",
      bg: "bg",
      shadow: "md",
      visibility: "hidden",
    },
    "& [data-outline-open] [data-outline-rail]": { visibility: "visible", pointerEvents: "auto" },
    // The reading column is 46rem wide. The inline outline fits when each side has a 3rem gutter.
    "@container (min-width: 52rem)": {
      "& [data-chat-outline-host]": { insetInlineStart: "xs" },
      "&[data-has-outline=true] [data-chat-transcript]": { paddingInlineStart: "xs" },
      "& [data-outline-trigger], & [data-outline-open]::before": { display: "none" },
      "& [data-outline-rail]": {
        position: "static",
        width: "full",
        height: "full",
        borderWidth: "0",
        bg: "transparent",
        shadow: "none",
        visibility: "visible",
      },
      "& [data-outline-open] [data-outline-rail]": { pointerEvents: "none" },
    },
    // The inline rail leaves the space between buttons transparent to pointer input.
    "& [data-outline-entry]": { display: "flex", alignItems: "center", width: "full", px: "xs", pointerEvents: "auto" },
    "& [data-outline-label]": {
      minWidth: "0",
      overflow: "hidden",
      textOverflow: "ellipsis",
      whiteSpace: "nowrap",
      textStyle: "label/S/regular",
      textAlign: "start",
      marginInlineStart: "xs",
    },
    "& [data-outline-entry]:has([data-outline-label]):is(:hover, :focus-visible, [aria-current])": { bg: "bg.subtle" },
    "& [data-outline-mark]": {
      flexShrink: "0",
      width: "2",
      h: "0.5",
      bg: "fg.muted",
      transition:
        "width {durations.panel-close} {easings.enter}, background-color {durations.panel-close} {easings.enter}",
      _motionReduce: { transition: "none" },
    },
    "& [data-outline-entry][aria-current] [data-outline-mark]": { bg: "fg" },
    "& [data-outline-entry]:is(:hover, :focus-visible) [data-outline-mark]": { width: "5", bg: "fg" },
  },
});
