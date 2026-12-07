import { useDraggable, useDroppable } from "@dnd-kit/core";
import { TabsTab } from "@ui-sdk/react/tabs";
import { useId, useRef } from "react";
import { type ResourceContextAction, ResourceContextMenu } from "@/components/overlays/resource-context-menu";
import { Tooltip } from "@/components/primitives/tooltip";

interface CollectionViewTabProps {
  id: string;
  title: string;
  dirty: boolean;
  actions: ResourceContextAction[];
  reorderable: boolean;
  dropEdge?: "before" | "after";
  onMove: (direction: "previous" | "next") => void;
}

export const CollectionViewTab = (props: CollectionViewTabProps) => {
  const { id, title, dirty, actions, reorderable, dropEdge, onMove } = props;
  const triggerId = useId();
  const labelRef = useRef<HTMLSpanElement>(null);
  const drag = useDraggable({ id, disabled: !reorderable });
  const target = useDroppable({ id, disabled: !reorderable });
  return (
    <ResourceContextMenu actions={actions} positioning={{ placement: "bottom-start" }}>
      <div
        ref={(node: HTMLDivElement | null) => {
          drag.setNodeRef(node);
          target.setNodeRef(node);
        }}
        className="pstdio-collection-view-tab"
        data-drop-edge={dropEdge}
      >
        <Tooltip content={title} overflowRef={labelRef} closeDelay={150} positioning={{ placement: "bottom" }}>
          <TabsTab
            id={triggerId}
            value={id}
            aria-label={title}
            aria-description={dirty ? "Unsaved view changes" : undefined}
            data-reorderable={reorderable || undefined}
            data-dragging={drag.isDragging || undefined}
            aria-keyshortcuts={reorderable ? "Alt+ArrowLeft Alt+ArrowRight" : undefined}
            {...drag.listeners}
            onKeyDown={(event) => {
              if (!reorderable || !event.altKey || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
              event.preventDefault();
              event.stopPropagation();
              const tab = event.currentTarget;
              const rtl = getComputedStyle(tab).direction === "rtl";
              onMove((event.key === "ArrowLeft") !== rtl ? "previous" : "next");
              // The optimistic move renders before the next frame, retaining this node.
              requestAnimationFrame(() => tab.scrollIntoView({ block: "nearest", inline: "nearest" }));
            }}
          >
            <span ref={labelRef} data-tab-label>
              {title}
            </span>
            {dirty ? (
              <span className="pstdio-collection-view-dirty" role="img" aria-label="Unsaved view changes" />
            ) : null}
          </TabsTab>
        </Tooltip>
      </div>
    </ResourceContextMenu>
  );
};
