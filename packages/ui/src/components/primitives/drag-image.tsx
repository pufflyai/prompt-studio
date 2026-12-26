import { Box } from "@chakra-ui/react";
import { DragOverlay, useDndContext, useDndMonitor } from "@dnd-kit/core";
import { useEffectEvent, useLayoutEffect, useRef } from "react";
import { Portal } from "@/utils/ui-scope";
import { cloneDragged, finishGlides, settleList } from "./drag-motion";

// A row or tab can cross clipped scroll areas. Keep the original mounted for
// focus and measurement, and paint its appearance in the drag overlay.
export const DragImage = ({ source }: { source: HTMLElement }) => {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const host = ref.current;
    if (!host) return;
    host.replaceChildren(cloneDragged(source));
    return () => host.replaceChildren();
  }, [source]);
  return (
    <Box ref={ref} data-drag-image="" inert aria-hidden pointerEvents="none" bg="bg" borderRadius="xs" shadow="md" />
  );
};

const pictureOf = (overlay: HTMLElement) => {
  const { left, top, width, height } = overlay.getBoundingClientRect();
  const image = overlay.cloneNode(true) as HTMLElement;
  image.removeAttribute("data-drag-image");
  Object.assign(image.style, {
    position: "fixed",
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
    height: `${height}px`,
    zIndex: "var(--chakra-z-index-overlay)",
  });
  overlay.parentElement!.parentElement!.append(image);
  return image;
};

/**
 * Glides the dragged item into its new place on release, and everything back on Escape.
 * Render once inside each DndContext. An item that moves something other than its measured
 * node marks that element with `data-reorder-item={id}`. A list marked `data-reorder-list`
 * settles all its marked rows, including those that nobody can drag.
 */
export const ReorderSettle = ({ skip }: { skip?: (data: Record<string, unknown> | undefined) => boolean }) => {
  const { draggableNodes, active: dragged } = useDndContext();
  const settleLift = useRef<(() => void) | undefined>(undefined);
  const elementOf = (id: string | number) => {
    const node = draggableNodes.get(id)?.node.current;
    return node?.querySelector(`[data-reorder-item="${CSS.escape(String(id))}"]`) ?? node;
  };
  const listItems = (activeId: string | number, lists: Element[]) =>
    lists
      .flatMap((list) => [...list.querySelectorAll<HTMLElement>("[data-reorder-item], [data-reorder-row]")])
      .filter((element) => !element.parentElement?.closest("[data-reorder-item], [data-reorder-row]"))
      .map((element) => [element.dataset.reorderItem ?? element.dataset.reorderRow!, element] as const)
      .filter(([id]) => id !== String(activeId));
  const settle = (activeId: string | number, start = false) => {
    const active = draggableNodes.get(activeId)?.node.current;
    const document = active?.ownerDocument;
    if (!active || !document || skip?.(draggableNodes.get(activeId)?.data.current)) return undefined;
    const lists = [
      ...new Set([...draggableNodes.values()].map((entry) => entry?.node.current?.closest("[data-reorder-list]"))),
    ].filter((list) => list != null);
    if (start && !lists.length) return undefined;
    const overlay = start ? null : document.querySelector<HTMLElement>("[data-drag-image]");
    // The overlay leaves with the drag. Its picture stays to carry the item home.
    const image = overlay && getComputedStyle(overlay).visibility !== "hidden" ? pictureOf(overlay) : undefined;
    const run = settleList({
      activeId,
      lifted: image ?? overlay ?? active,
      image: Boolean(image),
      list: lists.length > 0,
      items: () => {
        const moved = draggableNodes.get(activeId)?.node.current;
        const own = moved?.isConnected ? [[activeId, moved] as const] : [];
        if (lists.length) return [...own, ...listItems(activeId, lists)];
        return [...draggableNodes].flatMap(([id, entry]) => {
          const element = id === activeId ? moved : elementOf(id);
          return element?.isConnected && !skip?.(entry?.data.current) ? [[id, element] as const] : [];
        });
      },
    });
    if (start) return run;
    // The new order renders before the next frame, so nothing is painted out of place.
    document.defaultView?.requestAnimationFrame(() => {
      // Rows still making room would otherwise be measured on their way, not in their place.
      for (const list of lists) {
        for (const animation of list.getAnimations({ subtree: true })) {
          if ("transitionProperty" in animation && animation.transitionProperty === "transform") animation.finish();
        }
      }
      run();
    });
    return undefined;
  };
  useDndMonitor({
    onDragStart: ({ active }) => {
      finishGlides();
      settleLift.current = settle(active.id, true);
    },
    onDragEnd: ({ active }) => settle(active.id),
    onDragCancel: ({ active }) => settle(active.id),
  });
  // A lifted group folds, which brings other rows into view. Show them once the rest has closed up.
  useLayoutEffect(() => {
    if (dragged) settleLift.current?.();
    settleLift.current = undefined;
  }, [dragged]);
  return null;
};

/**
 * Reports the `drop` that collision detection found, on every pointer move. dnd-kit's own move
 * events stop while an item is held at the end of its strip, though the pointer can still travel.
 */
export const ReorderTarget = <T,>({ onChange }: { onChange: (drop: T | undefined) => void }) => {
  const { collisions } = useDndContext();
  const drop = JSON.stringify(collisions?.[0]?.data?.drop);
  const report = useEffectEvent(onChange);
  useLayoutEffect(() => report(drop && JSON.parse(drop)), [drop]);
  return null;
};

export const ReorderOverlay = ({ hidden }: { hidden?: boolean }) => {
  const { activeNode } = useDndContext();
  return (
    <>
      <ReorderSettle />
      {activeNode ? (
        <Portal>
          <Box asChild pointerEvents="none">
            <DragOverlay
              dropAnimation={null}
              style={{
                opacity: hidden ? 0 : 1,
                visibility: hidden ? "hidden" : undefined,
                transition: "opacity 150ms, visibility 150ms",
              }}
            >
              <DragImage source={activeNode} />
            </DragOverlay>
          </Box>
        </Portal>
      ) : null}
    </>
  );
};
