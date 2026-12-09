import { Text } from "@chakra-ui/react";
import { useRef } from "react";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { VirtualList } from "@/components/virtual-list/virtual-list";

const rows = Array.from({ length: 5000 }, (_, index) => ({ id: `row-${index}`, label: `Item ${index + 1}` }));
export const VirtualListExample = () => {
  const scroll = useRef<HTMLDivElement>(null);
  return (
    <ScrollArea height="96" viewportRef={scroll}>
      <VirtualList
        items={rows}
        itemKey={(item) => item.id}
        scrollRef={scroll}
        estimateSize={32}
        aria-label="Five thousand items"
      >
        {(row) => (
          <Text px="sm" py="xs">
            {row.label}
          </Text>
        )}
      </VirtualList>
    </ScrollArea>
  );
};
