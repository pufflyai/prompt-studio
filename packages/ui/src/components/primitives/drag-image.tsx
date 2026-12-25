import { Box } from "@chakra-ui/react";
import { DragOverlay, useDndContext, useDndMonitor } from "@dnd-kit/core";
import { useLayoutEffect, useRef } from "react";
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

/**
 * Glides the dragged item into its new place on release, and everything back on Escape.
 * Render once inside each DndContext. An item that moves something other than its measured
 * node marks that element with `data-reorder-item={id}`.
 */
export const ReorderSettle = ({ skip }: { skip?: (data: Record<string, unknown> | undefined) => boolean }) => {
  const { draggableNodes } = useDndContext();
  const elementOf = (id: string | number) => {
    const node = draggableNodes.get(id)?.node.current;
    return node?.querySelector(`[data-reorder-item="${CSS.escape(String(id))}"]`) ?? node;
  };
  const settle = (activeId: string | number) => {
    const active = draggableNodes.get(activeId)?.node.current;
    const document = active?.ownerDocument;
    if (!active || !document || skip?.(draggableNodes.get(activeId)?.data.current)) return;
    const lifted = document.querySelector("[data-drag-image]") ?? active;
    const run = settleList(activeId, lifted.getBoundingClientRect(), () =>
      [...draggableNodes].flatMap(([id, entry]) => {
        const element = id === activeId ? entry?.node.current : elementOf(id);
        return element?.isConnected && !skip?.(entry?.data.current) ? [[id, element] as const] : [];
      }),
    );
    // The new order renders before the next frame, so nothing is painted out of place.
    document.defaultView?.requestAnimationFrame(run);
  };
  useDndMonitor({
    onDragStart: finishGlides,
    onDragEnd: ({ active }) => settle(active.id),
    onDragCancel: ({ active }) => settle(active.id),
  });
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
