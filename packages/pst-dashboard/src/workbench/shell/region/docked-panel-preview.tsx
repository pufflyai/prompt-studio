import { Flex, Text } from "@chakra-ui/react";

/** Marks the exact area a dragged panel or tab takes on release. The layout below it stays still. */
export const DockedPanelPreview = ({ title }: { title?: string }) => (
  <Flex layerStyle="panelDropPreview" align="center" justify="center" p="xs" h="full" w="full" data-panel-preview="">
    {title ? (
      <Text layerStyle="panelDropLabel" textStyle="label/S/medium" truncate>
        {title}
      </Text>
    ) : null}
  </Flex>
);
