import { Box, Button, HStack, Stack, Tabs, Text } from "@chakra-ui/react";
import { ArrowUpRight, Layers, PanelsTopLeft } from "lucide-react";
import { useState } from "react";
import { AdaptiveTabs } from "./adaptive-tabs";

const sections = ["Overview", "Design", "Tasks", "Activity", "Reports", "Settings"];
export function TabPreview({ open }: { open?: () => void }) {
  const [width, resize] = useState("320px");
  const [active, select] = useState("Overview");
  return (
    <Stack gap="0" minW="0" rounded="md" bg="bg.subtle" borderWidth="1px" borderColor="border.subtle">
      <HStack px="sm" py="2xs" justify="space-between" flexWrap="wrap">
        {open ? (
          <Button size="sm" variant="ghost" onClick={open} aria-label="Open Canvas">
            <PanelsTopLeft />
            Canvas
            <ArrowUpRight />
          </Button>
        ) : (
          <Text textStyle="label/S/medium">Canvas</Text>
        )}
        <Tabs.Root size="sm" variant="subtle" value={width} onValueChange={({ value }) => resize(value)}>
          <Tabs.List aria-label="Preview width" minH="7">
            {[
              ["Wide", "100%"],
              ["Compact", "320px"],
              ["Narrow", "180px"],
            ].map(([label, size]) => (
              <Tabs.Trigger key={size} value={size}>
                {label}
              </Tabs.Trigger>
            ))}
          </Tabs.List>
        </Tabs.Root>
      </HStack>
      <Stack px="sm" py="xs" align="center">
        <Stack
          gap="0"
          w={width}
          maxW="full"
          bg="bg"
          borderWidth="1px"
          borderColor="border"
          rounded="md"
          overflow="hidden"
          shadow="sm"
        >
          <AdaptiveTabs labels={sections} current={active} select={select} name="Preview tabs" />
          <HStack gap="sm" px="sm" py="xs" aria-live="polite">
            <Box color="purple.500">
              <Layers size={16} />
            </Box>
            <Text textStyle="label/M/medium" truncate>
              {active}
            </Text>
          </HStack>
        </Stack>
      </Stack>
    </Stack>
  );
}
