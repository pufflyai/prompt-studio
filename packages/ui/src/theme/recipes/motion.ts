import { defineRecipe } from "@chakra-ui/react";

export const treeRevealRecipe = defineRecipe({
  base: {
    display: "grid",
    // An implicit column grows to the widest row; long labels must truncate inside the container instead.
    gridTemplateColumns: "minmax(0, 1fr)",
    gridTemplateRows: "0fr",
    visibility: "hidden",
    transition: "grid-template-rows {durations.tree-collapse} {easings.exit}, visibility 0s {durations.tree-collapse}",
    "&[data-open=true]": {
      gridTemplateRows: "1fr",
      visibility: "visible",
      transition: "grid-template-rows {durations.tree-expand} {easings.enter}, visibility 0s",
      _motionReduce: { transition: "none" },
    },
    // Clip the reveal without becoming the scroll container for sticky descendants.
    "& > *": { minHeight: "0", overflow: "clip" },
    _motionReduce: { transition: "none" },
  },
});

export const treeChevronRecipe = defineRecipe({
  base: {
    transform: "rotate(0deg)",
    transition: "transform {durations.tree-collapse} {easings.exit}",
    "&[data-open=true]": {
      transform: "rotate(90deg)",
      transition: "transform {durations.tree-expand} {easings.enter}",
      _motionReduce: { transition: "none" },
    },
    "&:is([data-tree-list-virtual] *)": { transition: "none" },
    _motionReduce: { transition: "none" },
  },
});
