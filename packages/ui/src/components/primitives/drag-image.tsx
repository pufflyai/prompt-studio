import { Box } from "@chakra-ui/react";
import { DragOverlay, useDndContext } from "@dnd-kit/core";
import { useLayoutEffect, useRef } from "react";
import { Portal } from "@/utils/ui-scope";

// A row or tab can cross clipped scroll areas. Keep the original mounted for
// focus and measurement, and paint its appearance in the drag overlay.
export const DragImage = ({ source }: { source: HTMLElement }) => {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const host = ref.current;
    if (!host) return;
    const image = source.cloneNode(true) as HTMLElement;
    for (const element of image.querySelectorAll("iframe, object, embed, script")) element.remove();
    for (const element of [
      image,
      ...image.querySelectorAll(
        "[id], [data-tree-list-sortable-id], [data-tree-list-node-id], [data-tree-list-focus-id]",
      ),
    ]) {
      element.removeAttribute("id");
      element.removeAttribute("data-tree-list-sortable-id");
      element.removeAttribute("data-tree-list-focus-id");
      element.removeAttribute("data-tree-list-node-id");
    }
    image.removeAttribute("data-workbench-tab");
    image.removeAttribute("data-queued-follow-up-id");
    image.style.opacity = "1";
    host.replaceChildren(image);
    return () => host.replaceChildren();
  }, [source]);
  return (
    <Box ref={ref} data-drag-image="" inert aria-hidden pointerEvents="none" bg="bg" borderRadius="xs" shadow="md" />
  );
};

export const ReorderOverlay = ({ hidden }: { hidden?: boolean }) => {
  const { activeNode } = useDndContext();
  if (!activeNode) return null;
  return (
    <Portal>
      <Box asChild pointerEvents="none">
        <DragOverlay dropAnimation={null} style={{ visibility: hidden ? "hidden" : undefined }}>
          <DragImage source={activeNode} />
        </DragOverlay>
      </Box>
    </Portal>
  );
};
