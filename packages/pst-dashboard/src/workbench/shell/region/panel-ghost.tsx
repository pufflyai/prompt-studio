import { Flex } from "@chakra-ui/react";
import { DropPlaceholder } from "@pstdio/ui";

/** A see-through copy of the panel a dragged tab opens as, shown where a release puts it. */
export const PanelGhost = ({ title }: { title?: string }) => (
  <Flex
    layerStyle="panelDropPreview"
    direction="column"
    flex="1"
    h="full"
    minW="0"
    minH="0"
    // The card is already see-through; fading its tab again would hide the name.
    css={{ "& [data-drop-placeholder]": { opacity: 1 } }}
  >
    <Flex flexShrink={0} h="10" px="sm" align="center" borderBottomWidth="1px" borderColor="border.subtle">
      <DropPlaceholder title={title} />
    </Flex>
  </Flex>
);
