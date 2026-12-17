import { defineRecipe } from "@chakra-ui/react";

export const skillChipRecipe = defineRecipe({
  className: "ps-skill-chip",
  base: {
    display: "inline-flex",
    alignItems: "center",
    verticalAlign: "middle",
    gap: "2xs",
    bg: "bg.muted",
    color: "fg",
    borderRadius: "md",
    py: "2xs",
    px: "xs",
    textStyle: "label/S/medium",
    maxW: "full",
    "& > svg": { boxSize: "3.5", flexShrink: "0" },
    "& > span": { truncate: true },
  },
});
