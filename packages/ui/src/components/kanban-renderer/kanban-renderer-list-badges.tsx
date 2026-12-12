import { IconButton, Wrap } from "@chakra-ui/react";
import { Ellipsis } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { ScopedPopover as Popover } from "@/utils/scoped-overlays";
import { Portal } from "@/utils/ui-scope";
import { preventRowAccessoryDrag } from "../list-row/list-row-accessory-events";
import { KanbanRendererAttributeBadge } from "./kanban-renderer-attribute-badge";
import type { KanbanRendererListItem } from "./kanban-renderer-list";

export const KanbanRendererListBadges = (props: { item: KanbanRendererListItem }) => {
  const { item } = props;
  const badgesRef = useRef<HTMLDivElement>(null);
  const [collapsed, setCollapsed] = useState(false);

  useLayoutEffect(() => {
    const badges = badgesRef.current;
    const row = badges?.closest("[data-kanban-list-row]");
    if (!row || !badges) return;
    // Keep at least half the row for its identity. The hidden strip retains its natural width
    // so widening the row or editing its badges can restore the inline presentation.
    const measure = () => setCollapsed(badges.offsetWidth > row.clientWidth / 2);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    observer.observe(badges);
    return () => observer.disconnect();
  }, []);

  const badges = (
    <>
      {item.badges?.map((badge) => (
        <KanbanRendererAttributeBadge key={badge.attributeId} badge={badge} onChange={item.onBadgeChange} />
      ))}
      {item.customSlots}
    </>
  );

  return (
    <>
      <Wrap
        ref={badgesRef}
        gap="2xs"
        flexWrap="nowrap"
        width="max-content"
        position={collapsed ? "absolute" : undefined}
        insetInlineEnd={collapsed ? "0" : undefined}
        visibility={collapsed ? "hidden" : undefined}
        aria-hidden={collapsed || undefined}
      >
        {badges}
      </Wrap>
      {collapsed ? (
        <Popover.Root lazyMount unmountOnExit positioning={{ placement: "bottom-end" }}>
          <Popover.Trigger asChild>
            <IconButton
              size="2xs"
              variant="ghost"
              aria-label="Show row properties"
              onMouseDown={preventRowAccessoryDrag}
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => event.stopPropagation()}
            >
              <Ellipsis />
            </IconButton>
          </Popover.Trigger>
          <Portal>
            <Popover.Positioner>
              <Popover.Content
                aria-label="Row properties"
                width="max-content"
                maxW="xs"
                p="xs"
                onClick={(event) => event.stopPropagation()}
                onDragStart={(event) => event.stopPropagation()}
              >
                <Wrap gap="2xs">{badges}</Wrap>
              </Popover.Content>
            </Popover.Positioner>
          </Portal>
        </Popover.Root>
      ) : null}
    </>
  );
};
