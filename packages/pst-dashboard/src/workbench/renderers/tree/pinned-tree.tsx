import { Flex } from "@chakra-ui/react";
import { TreeList } from "@pstdio/ui";
import type { ComponentProps } from "react";
import { workbenchBackgrounds } from "../../shell/theme/workbench-theme-background";
export const PinnedTree = (props: {
  slot: "header" | "footer";
  tree: ComponentProps<typeof TreeList>;
  onReorderSections(slot: "header" | "footer", ids: string[]): void;
}) => {
  const { slot, tree, onReorderSections } = props;
  if (!tree.sections.length) return null;
  return (
    <Flex bg={workbenchBackgrounds.sidenav} flexShrink={0}>
      <TreeList
        {...tree}
        rowVariant="compact"
        nodeGap="1px"
        sectionGap={slot === "header" ? "1px" : "md"}
        onReorderSections={(ids) => onReorderSections(slot, ids)}
      />
    </Flex>
  );
};
