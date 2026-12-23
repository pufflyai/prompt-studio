import { Box } from "@chakra-ui/react";
import { DragOverlay, useDndContext } from "@dnd-kit/core";
import { useLayoutEffect, useRef } from "react";
import { Portal } from "@/utils/ui-scope";

// A row or tab can cross clipped scroll areas. Keep the original mounted for
// focus and measurement, and paint its appearance in the drag overlay.
export const DragImage = ({ source, placeholder }: { source: HTMLElement; placeholder?: boolean }) => {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const host = ref.current;
    if (!host) return;
    const image = source.cloneNode(true) as HTMLElement;
    for (const element of image.querySelectorAll("iframe, object, embed, script")) element.remove();
    const identifiers = [
      "id",
      "name",
      "autofocus",
      "data-testid",
      "data-tree-list-sortable-id",
      "data-tree-list-focus-id",
      "data-tree-list-node-id",
      "data-workbench-tab",
      "data-queued-follow-up-id",
      "data-action-bar-item",
      "data-status-bar-item",
      "data-workbench-panel",
      "data-workbench-panel-header",
      "data-workbench-panel-drag",
      "data-workbench-view",
      "data-dragging",
    ];
    const selector = identifiers.map((attribute) => `[${attribute}]`).join(",");
    for (const element of [image, ...image.querySelectorAll(selector)]) {
      for (const attribute of identifiers) element.removeAttribute(attribute);
    }
    if (placeholder && source.querySelector("iframe") && !image.textContent?.trim()) {
      image.textContent = source.getAttribute("aria-label");
    }
    // A snapshot must not inherit the live item's pointer translation.
    Object.assign(image.style, {
      opacity: "1",
      transform: "none",
      translate: "none",
      animation: "none",
      inset: "auto",
      position: "relative",
      transition: "none",
    });
    if (placeholder) {
      host.style.width = `${source.offsetWidth}px`;
      host.style.height = `${source.offsetHeight}px`;
      image.style.height = "100%";
      image.style.width = "100%";
    }
    host.replaceChildren(image);
    return () => host.replaceChildren();
  }, [source, placeholder]);
  if (placeholder)
    return (
      <Box
        ref={ref}
        data-drop-placeholder=""
        inert
        aria-hidden
        pointerEvents="none"
        opacity={0.45}
        borderRadius="xs"
        bg="bg.drop/20"
        overflow="hidden"
      />
    );
  return (
    <Box ref={ref} data-drag-image="" inert aria-hidden pointerEvents="none" bg="bg" borderRadius="xs" shadow="md" />
  );
};

interface DropPlaceholderProps {
  edge?: "before" | "after";
  horizontal?: boolean;
  gap?: "xs" | "2xs";
  title?: string;
}

// Anchor the copy to the adjacent item after it shifts. It occupies the
// gap visually without registering another hit target or affecting layout.
export const DropPlaceholder = ({ edge, horizontal, gap, title }: DropPlaceholderProps) => {
  const { activeNode, active } = useDndContext();
  if (!activeNode) return null;
  const image = active?.data.current?.pageContent ? (
    <Box
      data-drop-placeholder=""
      aria-hidden
      pointerEvents="none"
      opacity={0.45}
      layerStyle="floatingBar"
      textStyle="label/XS/medium"
    >
      {title}
    </Box>
  ) : (
    <DragImage source={activeNode} placeholder />
  );
  if (!edge) return image;
  const before = edge === "before";
  const anchor = horizontal
    ? { top: "0", ...(before ? { insetInlineEnd: "100%", me: gap } : { insetInlineStart: "100%", ms: gap }) }
    : { insetInlineStart: "0", ...(before ? { bottom: "100%", mb: gap } : { top: "100%", mt: gap }) };
  return (
    <Box position="absolute" pointerEvents="none" {...anchor}>
      {image}
    </Box>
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
