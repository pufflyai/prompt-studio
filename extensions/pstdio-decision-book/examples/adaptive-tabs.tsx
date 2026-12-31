import { Box, Button, Tabs, Text } from "@chakra-ui/react";
import { SearchableMenu } from "@pstdio/ui";
import { Ellipsis } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { visibleTabs } from "./visible-tabs";

interface TabsProps {
  labels: readonly string[];
  current: string;
  select: (label: string) => void;
  name: string;
}
export function useWidth() {
  const node = useRef<HTMLDivElement>(null);
  const [width, resize] = useState(0);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => resize(entry.contentRect.width));
    observer.observe(node.current!);
    return () => observer.disconnect();
  }, []);
  return { node, width };
}
export function AdaptiveTabs({ labels, current, select, name }: TabsProps) {
  const { node, width } = useWidth();
  const shown = visibleTabs(width, labels.length, labels.indexOf(current));
  const hidden = labels.filter((_, index) => !shown.includes(index));
  return (
    <Tabs.Root ref={node} size="sm" minW="0" w="full" value={current} onValueChange={({ value }) => select(value)}>
      <Tabs.List aria-label={name} minW="0" minH="7">
        {shown.map((index) => {
          const label = labels[index];
          return (
            <Tabs.Trigger
              key={label}
              value={label}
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
              showSearch={false}
              searchPlaceholder="Find a tab"
              emptyState="No tabs"
              trigger={
                <Button size="2xs" w="full" minW="0" px="0" variant="ghost" aria-label="More tabs">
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
