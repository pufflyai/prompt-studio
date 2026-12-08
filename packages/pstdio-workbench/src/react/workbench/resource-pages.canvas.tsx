import { Box, Button, Flex, HStack } from "@chakra-ui/react";
import type { CanvasMeta } from "@pstdio/canvas";
import { createResourcePagesWorkbench } from "pstdio-dashboard/workbench-source/shell/workbench/resource-pages.fixture.tsx";
import { Workbench } from "pstdio-dashboard/workbench-source/shell/workbench/workbench.tsx";
import { useState } from "react";

export default {
  title: "Product/Workbench/Panels/Movable resource pages",
  description:
    "Open Collection to switch views in its tab tray beneath the page breadcrumb. Open a record from Home to compare the standalone page.",
  fullscreen: true,
} satisfies CanvasMeta;

export const Interactive = () => {
  const [example] = useState(createResourcePagesWorkbench);
  return (
    <Flex h="100dvh" minH="0" direction="column">
      <HStack p="xs" flexShrink={0} flexWrap="wrap">
        <Button size="xs" onClick={example.home}>
          Open Home
        </Button>
        <Button size="xs" onClick={example.tabs}>
          Open tabbed page
        </Button>
        <Button size="xs" onClick={() => example.open("A")}>
          Open A in Main
        </Button>
        <Button size="xs" onClick={() => example.open("B")}>
          Open B in Main
        </Button>
        <Button size="xs" onClick={example.create} title="Alt+Shift+N">
          New record
        </Button>
        <Button size="xs" onClick={example.link}>
          Open B link
        </Button>
        <Button size="xs" onClick={() => example.togglePanel("side")}>
          Toggle Side
        </Button>
        <Button size="xs" onClick={() => example.togglePanel("secondary")}>
          Toggle Bottom
        </Button>
      </HStack>
      <Box flex="1" minH="0">
        <Workbench workbench={example.workbench} />
      </Box>
    </Flex>
  );
};
