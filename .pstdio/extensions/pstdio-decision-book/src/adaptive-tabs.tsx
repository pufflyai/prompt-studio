import { Box, Button, HStack, Stack, Tabs, Text } from "@chakra-ui/react";
import { SearchableMenu } from "@pstdio/ui";
import { ArrowUpRight, Ellipsis, Layers, PanelsTopLeft } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { visibleTabs } from "./visible-tabs";

interface TabsProps {
  labels: readonly string[];
  current: string;
  select: (label: string) => void;
  name: string;
}
export function AdaptiveTabs({ labels, current, select, name }: TabsProps) {
  const node = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = node.current!;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const shown = visibleTabs(width, labels.length, labels.indexOf(current));
  const hidden = labels.filter((_, index) => !shown.includes(index));
  return (
    <Tabs.Root ref={node} size="sm" minW="0" w="full" value={current} onValueChange={({ value }) => select(value)}>
      <Tabs.List aria-label={name} minW="0" py="0">
        {shown.map((index) => {
          const label = labels[index];
          return (
            <Tabs.Trigger
              key={label}
              value={label}
              px="sm"
              py="0"
              minH="0"
              h="7"
              minW="0"
              flexShrink="1"
              title={label}
              onClick={() => {
                if (label === current) select(label);
              }}
            >
              <Text as="span" truncate>
                {label}
              </Text>
            </Tabs.Trigger>
          );
        })}
        {hidden.length > 0 && (
          <Box w="10" maxW="full" flexShrink="0">
            <SearchableMenu
              lazyMount
              showSearch={false}
              searchPlaceholder="Find a tab"
              emptyState="No tabs"
              trigger={
                <Button size="xs" w="full" minW="0" px="0" variant="ghost" aria-label="More tabs">
                  <Ellipsis />
                </Button>
              }
              items={hidden.map((label) => ({
                id: label,
                label,
                isSelected: label === current,
                onSelect: () => select(label),
              }))}
            />
          </Box>
        )}
      </Tabs.List>
    </Tabs.Root>
  );
}
const sections = ["Overview", "Design", "Tasks", "Activity", "Reports", "Settings"];
export function TabPreview({ open }: { open?: () => void }) {
  const [width, resize] = useState("320px");
  const [active, select] = useState("Overview");
  return (
    <Stack gap="0" minW="0" rounded="md" bg="bg.subtle" borderWidth="1px" borderColor="border.subtle">
      <HStack px="sm" py="xs" justify="space-between" flexWrap="wrap">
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
          <Tabs.List aria-label="Preview width">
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
      <Stack px="md" pt="lg" pb="2xl" align="center">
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
          <HStack gap="sm" px="md" py="lg" aria-live="polite">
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
