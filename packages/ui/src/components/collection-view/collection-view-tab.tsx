import { Box, Tabs, Text, useLocaleContext } from "@chakra-ui/react";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import { useRef } from "react";
import { type ResourceContextAction, ResourceContextMenu } from "@/components/overlays/resource-context-menu";
import { DropPlaceholder } from "@/components/primitives/drag-image";
import { reorderMotion } from "@/components/primitives/reorder-motion";
import { Tooltip } from "@/components/primitives/tooltip";

interface CollectionViewTabProps {
  id: string;
  title: string;
  dirty: boolean;
  actions: ResourceContextAction[];
  reorderable: boolean;
  shift: number;
  placeholder?: "before" | "after";
  onMove: (direction: "previous" | "next") => void;
}

export const CollectionViewTab = (props: CollectionViewTabProps) => {
  const { id, title, dirty, actions, reorderable, shift, onMove } = props;
  const labelRef = useRef<HTMLSpanElement>(null);
  const drag = useDraggable({ id, disabled: !reorderable });
  const target = useDroppable({ id, disabled: !reorderable });
  const { dir } = useLocaleContext();
  return (
    <ResourceContextMenu actions={actions} positioning={{ placement: "bottom-start" }}>
      <Box
        position="relative"
        flexShrink="0"
        {...reorderMotion(drag, shift, true, "2xs")}
        ref={(node: HTMLDivElement | null) => {
          drag.setNodeRef(node);
          target.setNodeRef(node);
        }}
      >
        {props.placeholder ? <DropPlaceholder edge={props.placeholder} horizontal gap="2xs" /> : null}
        <Tabs.Context>
          {(tabs) => (
            <Tooltip content={title} overflowRef={labelRef} closeDelay={150} positioning={{ placement: "bottom" }}>
              <Tabs.Trigger
                id={tabs.getTriggerProps({ value: id }).id}
                value={id}
                data-reorderable={reorderable || undefined}
                data-dragging={drag.isDragging || undefined}
                aria-keyshortcuts={reorderable ? "Alt+ArrowLeft Alt+ArrowRight" : undefined}
                {...drag.listeners}
                onKeyDown={(event) => {
                  if (!reorderable || !event.altKey || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
                  event.preventDefault();
                  event.stopPropagation();
                  const tab = event.currentTarget;
                  // Left and Right follow the reading direction, like the tab list's own arrows.
                  const forward = (event.key === "ArrowRight") !== (dir === "rtl");
                  onMove(forward ? "next" : "previous");
                  // The optimistic move renders before the next frame, retaining this node.
                  requestAnimationFrame(() => tab.scrollIntoView({ block: "nearest", inline: "nearest" }));
                }}
              >
                <Text asChild>
                  <span ref={labelRef} data-tab-label>
                    {title}
                  </span>
                </Text>
                {dirty ? (
                  <Box
                    aria-label="Unsaved view changes"
                    width="0.375rem"
                    height="0.375rem"
                    flexShrink={0}
                    borderRadius="full"
                    bg="fg.warning"
                  />
                ) : null}
              </Tabs.Trigger>
            </Tooltip>
          )}
        </Tabs.Context>
      </Box>
    </ResourceContextMenu>
  );
};
