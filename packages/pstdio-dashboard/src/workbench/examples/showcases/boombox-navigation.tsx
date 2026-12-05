import { Badge, Box, HStack, IconButton, Stack, Text } from "@chakra-ui/react";
import type { WorkbenchCore } from "../../model";
import { WorkbenchIcon } from "../../shell/shared/icon";
import { useWorkbenchArrangement } from "../../shell/workbench/use-workbench-arrangement";

export const BoomboxNav = () => (
  <HStack h="full" px="md" justify="space-between">
    <HStack>
      <Box boxSize="7" borderRadius="full" bg="bg.accent-primary.default" display="grid" placeItems="center">
        <WorkbenchIcon name="Radio" color="fg.button.primary.default" />
      </Box>
      <Text textStyle="heading/S/semibold">Boombox</Text>
    </HStack>
    <HStack>
      <IconButton aria-label="Notifications" size="xs" variant="ghost">
        <WorkbenchIcon name="Bell" />
      </IconButton>
      <Badge colorPalette="green">Ari</Badge>
    </HStack>
  </HStack>
);

const railItems = [
  { label: "Home", icon: "Home" },
  { label: "Search", icon: "Search" },
  { label: "Your library", icon: "Library" },
  { label: "Liked songs", icon: "Heart" },
];

export const BoomboxRail = ({ workbench }: { workbench: WorkbenchCore }) => {
  const { activity } = useWorkbenchArrangement(workbench);
  const direction = activity === "top" || activity === "bottom" ? "row" : "column";
  return (
    <Stack h="full" w="full" p="sm" direction={direction} align="center" justify="space-between">
      <Stack align="center" gap="sm" direction={direction}>
        <Box boxSize="9" borderRadius="full" bg="bg.accent-primary.default" display="grid" placeItems="center">
          <WorkbenchIcon name="Radio" color="fg.button.primary.default" size={18} />
        </Box>
        {railItems.map((item, index) => (
          <IconButton
            key={item.label}
            aria-label={item.label}
            aria-current={index === 2 ? "page" : undefined}
            size="sm"
            variant={index === 2 ? "subtle" : "ghost"}
          >
            <WorkbenchIcon name={item.icon} />
          </IconButton>
        ))}
      </Stack>
      <Box boxSize="8" borderRadius="full" bg="bg.muted" display="grid" placeItems="center">
        <Text textStyle="paragraph/XS/semibold">AP</Text>
      </Box>
    </Stack>
  );
};
