import { IconButton, Wrap } from "@chakra-ui/react";
import { Ellipsis } from "lucide-react";
import { type FocusEvent, Fragment, useLayoutEffect, useRef, useState } from "react";
import { ScopedPopover as Popover } from "@/utils/scoped-overlays";
import { Portal } from "@/utils/ui-scope";
import { preventRowAccessoryDrag } from "../list-row/list-row-accessory-events";
import { KanbanRendererAttributeBadge } from "./kanban-renderer-attribute-badge";
import type { KanbanRendererListItem } from "./kanban-renderer-list";

export const KanbanRendererListBadges = (props: { item: KanbanRendererListItem }) => {
  const { item } = props;
  const badgesRef = useRef<HTMLDivElement>(null);
  const overflowButton = useRef<HTMLButtonElement>(null);
  const lastFocusedControl = useRef<HTMLElement | null>(null);
  const displacedFocus = useRef<HTMLElement | null>(null);
  const measuredCollapse = useRef(false);
  const [collapsed, setCollapsed] = useState(false);

  const rememberFocus = (event: FocusEvent<HTMLElement>) => {
    lastFocusedControl.current = event.target;
  };

  useLayoutEffect(() => {
    const badges = badgesRef.current;
    const row = badges?.closest("[data-kanban-list-row]");
    if (!row || !badges) return;
    // Keep at least half the row for its identity. The hidden strip retains its natural width
    // so widening the row or editing its badges can restore the inline presentation.
    const measure = () => {
      const next = badges.offsetWidth > row.clientWidth / 2;
      if (next === measuredCollapse.current) return;
      measuredCollapse.current = next;
      if (badges.ownerDocument.activeElement === lastFocusedControl.current) {
        displacedFocus.current = lastFocusedControl.current;
      }
      setCollapsed(next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    observer.observe(badges);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const previous = displacedFocus.current;
    const badges = badgesRef.current;
    if (!previous || !badges) return;
    displacedFocus.current = null;
    const { activeElement, body } = badges.ownerDocument;
    if (activeElement !== previous && activeElement !== body) return;
    const destination = collapsed
      ? overflowButton.current
      : badges.closest("[data-kanban-list-row]")?.querySelector<HTMLElement>('[role="option"]');
    destination?.focus({ preventScroll: true });
  }, [collapsed]);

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
        onFocusCapture={rememberFocus}
      >
        {/* Remount the badges when their triggers disappear so any open property menu closes. */}
        <Fragment key={collapsed ? "measurement" : "inline"}>{badges}</Fragment>
      </Wrap>
      {collapsed ? (
        <Popover.Root lazyMount unmountOnExit positioning={{ placement: "bottom-end" }}>
          <Popover.Trigger asChild>
            <IconButton
              ref={overflowButton}
              size="2xs"
              variant="ghost"
              aria-label="Show row properties"
              onFocus={rememberFocus}
              onMouseDown={preventRowAccessoryDrag}
              onPointerDown={(event) => event.stopPropagation()}
              onContextMenu={(event) => event.stopPropagation()}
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
                onFocusCapture={rememberFocus}
                width="max-content"
                maxW="xs"
                p="xs"
                onPointerDown={(event) => event.stopPropagation()}
                onContextMenu={(event) => event.stopPropagation()}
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
