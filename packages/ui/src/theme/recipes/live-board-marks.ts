import { defineSlotRecipe } from "@chakra-ui/react";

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
