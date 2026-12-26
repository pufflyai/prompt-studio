import { Box, Text } from "@chakra-ui/react";
import { Header } from "@pstdio/ui";

/** The panel a release will open, sliding in over the layout at its real size. Nothing below it moves. */
export const DockingPanel = ({ title }: { title?: string }) => (
  <Box layerStyle="panel" bg="bg" h="full" w="full" data-panel-preview="">
    <Header variant="main" borderBottomWidth="1px" borderColor="border.subtle">
      <Text textStyle="label/S/medium" truncate>
        {title}
      </Text>
    </Header>
  </Box>
);
