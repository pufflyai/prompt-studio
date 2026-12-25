import { Box, Button, Flex, HStack, Stack, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { ListRow } from "@/components/list-row/list-row";
import { createExamples } from "../../create-examples";

const SurfaceFeedback = () => {
  const [active, setActive] = useState(true);
  return (
    <Stack gap="md">
      <Text>
        Dragged items stay solid and follow the pointer along their list while neighbors make room. A panel moves into
        its new position before release. Floating panels and bubbles snap to alignment dots.
      </Text>
      <Button onClick={() => setActive((value) => !value)}>{active ? "Show idle" : "Show active"}</Button>
      <HStack gap="lg" align="start">
        <Stack>
          <Text>Docked panel</Text>
          <Box boxSize="24" layerStyle={active ? "panelDropPreview" : undefined} />
          <Text>Panel edge</Text>
          <Flex w="48" h="24">
            {active ? (
              <Flex flex="0 0 5rem" pr="panel-gap">
                <Box layerStyle="panel" flex="1">
                  Side
                </Box>
              </Flex>
            ) : null}
            <Box flex="1" layerStyle="panel" />
          </Flex>
        </Stack>
        <Stack>
          <Text>Floating panel</Text>
          <Box layerStyle="panelSnapIndicator" data-drop-active={active || undefined} />
          <Text>Bubble</Text>
          <Box layerStyle="panelSnapIndicator" data-drop-surface="bubble" data-drop-active={active || undefined} />
        </Stack>
        <Stack>
          <Text>Reorder rows</Text>
          <Stack gap="0">
            {(active ? ["Files", "Home"] : ["Home", "Files"]).map((label) => (
              <ListRow key={label} id={label} label={label} />
            ))}
          </Stack>
          <Text>Selected row</Text>
          <Box layerStyle={active ? "dropTarget" : undefined}>
            <ListRow id="drop-preview" label="Drop into this row" isSelected />
          </Box>
        </Stack>
      </HStack>
    </Stack>
  );
};
const meta = { component: SurfaceFeedback } satisfies CanvasMeta<typeof SurfaceFeedback>;
const Surfaces: CanvasFrame<typeof meta> = { id: "components-drop-indicator--surfaces", render: SurfaceFeedback };
export const DropIndicatorExamples = createExamples(meta, { Surfaces });
