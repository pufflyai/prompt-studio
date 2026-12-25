import { Flex, Text } from "@chakra-ui/react";

/** The panel a dragged tab opens, already in place before the release. */
export const DockedPanelPreview = ({ title }: { title?: string }) => (
  <Flex layerStyle="panelDropPreview" direction="column" flex="1" h="full" minW="0" minH="0" data-panel-preview="">
    <Flex flexShrink={0} h="10" px="sm" align="center" borderBottomWidth="1px" borderColor="border.subtle">
      <Text textStyle="label/S/medium" truncate>
        {title}
      </Text>
    </Flex>
  </Flex>
);
