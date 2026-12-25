import { defineRecipe } from "@chakra-ui/react";
import { chatWorkspaceBackground } from "./chat-composer";

export const chatOutlineRecipe = defineRecipe({
  base: {
    "& [data-chat-outline-host]": {
      position: "absolute",
      insetInlineStart: "0",
      insetBlock: "0",
      display: "flex",
      alignItems: "center",
      pointerEvents: "none",
      width: "9",
      zIndex: 2,
    },
    "& [data-outline-measure]": {
      position: "absolute",
      visibility: "hidden",
      height: "{spacing.xs}",
      minHeight: "0",
    },
    "& [data-chat-transcript]": { px: "xs" },
    "@container (width < 52rem)": {
      "@media (pointer: coarse)": { "& [data-outline-measure]": { height: "{spacing.lg}" } },
      "& [data-outline-rail]": {
        // Keep the entire hit area inside the transcript padding until the rail expands.
        width: "{spacing.xs}",
        height: "min(45%, {sizes.60}, calc(var(--chat-outline-height) + 2 * {spacing.xs}))",
        py: "xs",
        pointerEvents: "auto",
        "&:not(:hover, :has(:focus-visible))": {
          // A native scrollbar can be wider than the resting strip in beveled themes.
          "--chakra-pstdio-scrollbar-size": "0px",
          // Keep :has() on the rail so text edits elsewhere don't invalidate its descendants.
          "--chat-outline-scrollbar": "hidden",
          "--chat-outline-mark": "50%",
          "--chat-outline-current-mark": "75%",
        },
        "& [data-part=scrollbar]": { visibility: "var(--chat-outline-scrollbar, inherit)" },
        "&:is(:hover, :has(:focus-visible))": {
          width: "full",
          bg: chatWorkspaceBackground,
          borderEndRadius: "xs",
          transition: "width {durations.panel-close} {easings.enter}",
          _motionReduce: { transition: "none" },
        },
      },
    },
    "& [data-outline-entry]": {
      display: "flex",
      alignItems: "center",
      width: "full",
      cursor: "pointer",
      pointerEvents: "auto",
      focusVisibleRing: "inside",
    },
    "& [data-outline-mark]": {
      width: "var(--chat-outline-mark, {sizes.2})",
      h: "0.5",
      bg: "fg.muted",
      transition:
        "width {durations.panel-close} {easings.enter}, background-color {durations.panel-close} {easings.enter}",
      _motionReduce: { transition: "none" },
    },
    "& [data-outline-entry][aria-current] [data-outline-mark]": {
      width: "var(--chat-outline-current-mark, {sizes.3})",
      bg: "fg",
    },
    "& [data-outline-entry]:is(:hover, :focus-visible) [data-outline-mark]": { width: "5", bg: "fg" },
    // The inline rail fits beside the 46rem reading column when each side has a 3rem gutter.
    "@container (min-width: 52rem)": {
      "& [data-chat-outline-host]": { insetInlineStart: "xs" },
      "& [data-outline-measure]": { minHeight: "{spacing.2xs}" },
      "& [data-outline-rail]": { width: "full", height: "full" },
      "& [data-outline-entry]": { px: "xs" },
      "& [data-outline-entry][aria-current]:not(:hover, :focus-visible) [data-outline-mark]": { width: "2" },
    },
  },
});
