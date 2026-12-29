import { defineRecipe, defineSlotRecipe } from "@chakra-ui/react";
import { canvasTokens } from "../tokens/canvas";

export const canvasFrameRecipe = defineRecipe({
  base: {
    ...canvasTokens,
    position: "relative",
    height: "full",
    minHeight: "0",
    minWidth: "0",
    overflow: "hidden",
    bg: "bg",
    color: "fg",
    backgroundImage:
      "radial-gradient(circle, var(--canvas-dot-color) var(--canvas-dot-radius), transparent var(--canvas-dot-radius))",
    backgroundSize: "{spacing.lg} {spacing.lg}",
  },
});

export const canvasZoomControlsRecipe = defineRecipe({
  base: {
    position: "absolute",
    left: "50%",
    transform: "translateX(-50%)",
    bottom: "sm",
    zIndex: "10",
    display: "flex",
    alignItems: "center",
    gap: "2xs",
    p: "2xs",
    bg: "bg",
    color: "fg",
    borderWidth: "1px",
    borderColor: "border",
    borderRadius: "md",
  },
});

export const canvasRecipe = defineRecipe({
  className: "pstdio-canvas",
  base: {
    position: "absolute",
    inset: "0",
    isolation: "isolate",
    height: "full",
    minHeight: "0",
    minWidth: "0",
    overflow: "hidden",
    overscrollBehavior: "none",
    color: "fg",
    _focusVisible: { outline: "2px solid", outlineColor: "border.accent", outlineOffset: "-2px" },
    "&[data-panning]": { userSelect: "none" },
    "& [data-canvas-control]": { cursor: "auto" },
  },
  variants: {
    variant: {
      plain: { cursor: "default" },
      pan: { cursor: "grab", "&[data-panning]": { cursor: "grabbing" } },
    },
  },
  defaultVariants: { variant: "plain" },
});

const liveLabel = {
  position: "absolute",
  whiteSpace: "nowrap",
  textStyle: "paragraph/XS/regular",
  bg: "bg.inverted",
  color: "fg.inverted",
  px: "xs",
} as const;

export const liveBoardMarksSlotRecipe = defineSlotRecipe({
  slots: ["layer", "outline", "label", "pointer", "alias"],
  base: {
    layer: { position: "absolute", inset: "0", pointerEvents: "none", overflow: "hidden", zIndex: "2" },
    outline: {
      position: "absolute",
      left: "0",
      top: "0",
      borderWidth: "liveOutline",
      borderStyle: "solid",
      borderColor: "border.accent",
      borderRadius: "sm",
    },
    label: { ...liveLabel, width: "fit-content" },
    pointer: {
      position: "absolute",
      left: "0",
      top: "0",
      color: "fg.inverted",
      fill: "bg.inverted",
      boxSize: "5",
    },
    alias: { ...liveLabel, left: "0", top: "0", maxW: "full", truncate: true, borderRadius: "sm" },
  },
  variants: {
    variant: {
      selection: {},
      drag: { outline: { borderStyle: "dashed" } },
      highlight: { outline: { borderWidth: "liveHighlight", borderColor: "fg.warning" } },
    },
  },
  defaultVariants: { variant: "selection" },
});
