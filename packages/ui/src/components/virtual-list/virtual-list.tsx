import { Box, type BoxProps } from "@chakra-ui/react";
import { defaultRangeExtractor, type VirtualItem } from "@tanstack/react-virtual";
import { type ReactNode, type RefObject, useState } from "react";
import { useVirtualizer } from "@/utils/use-virtualizer";

interface VirtualRowProps extends Omit<BoxProps, "ref"> {
  item: Pick<VirtualItem, "index" | "start">;
  measure?: (element: HTMLDivElement | null) => void;
}
/** Positioning is shared; callers keep the row's semantics, content and visual recipe. */
export const VirtualRow = (props: VirtualRowProps) => {
  const { item, measure, children, ...rest } = props;
  return (
    <Box
      {...rest}
      ref={measure}
      data-index={item.index}
      position="absolute"
      top="0"
      left="0"
      width="full"
      style={{ ...rest.style, transform: `translateY(${item.start}px)` }}
    >
      {children}
    </Box>
  );
};

export interface VirtualListProps<T> {
  items: readonly T[];
  itemKey(item: T): string;
  scrollRef: RefObject<HTMLDivElement | null>;
  estimateSize: number;
  overscan?: number;
  /** Keep selection or active drag sources mounted while they leave the viewport. */
  retainedKeys?: ReadonlySet<string>;
  initialRect?: { width: number; height: number };
  "aria-label"?: string;
  children(item: T, index: number): ReactNode;
}

/** A bounded list for custom content. TreeList supplies full tree/selection keyboard behavior. */
export const VirtualList = <T,>(props: VirtualListProps<T>) => {
  const { items, itemKey, scrollRef, estimateSize, overscan = 4, retainedKeys, initialRect, children } = props;
  const [focused, setFocused] = useState<string>();
  const { virtualItems, totalSize, virtualizer } = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => estimateSize,
    getItemKey: (index) => itemKey(items[index]!),
    overscan,
    initialRect,
    rangeExtractor: (range) =>
      [
        ...new Set([
          ...defaultRangeExtractor(range),
          ...items.flatMap((item, index) =>
            retainedKeys?.has(itemKey(item)) || itemKey(item) === focused ? [index] : [],
          ),
        ]),
      ].sort((a, b) => a - b),
  });
  return (
    <Box role="list" aria-label={props["aria-label"]} position="relative" width="full" style={{ height: totalSize }}>
      {virtualItems.map((item) => (
        <VirtualRow
          key={item.key}
          item={item}
          measure={virtualizer.measureElement}
          role="listitem"
          aria-posinset={item.index + 1}
          aria-setsize={items.length}
          onFocusCapture={() => setFocused(itemKey(items[item.index]!))}
          onBlurCapture={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setFocused(undefined);
          }}
        >
          {children(items[item.index]!, item.index)}
        </VirtualRow>
      ))}
    </Box>
  );
};
