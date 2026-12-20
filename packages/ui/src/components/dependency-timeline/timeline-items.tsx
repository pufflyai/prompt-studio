import { Box } from "@chakra-ui/react";
import type { DependencyTimelineProps, TimelineItem } from "./dependency-timeline.types";
import type { geometry } from "./timeline-geometry";
import { TimelineItemBox } from "./timeline-parts";

interface ItemsProps
  extends Pick<DependencyTimelineProps, "sections" | "draggedId" | "dropTarget" | "onDropTarget" | "onDrop"> {
  items: TimelineItem[];
  box: ReturnType<typeof geometry>;
  projected: ReturnType<typeof geometry>;
}

export const TimelineItems = (props: ItemsProps) => {
  const { items, sections, box, dropTarget, onDropTarget, onDrop } = props;
  return (
    <>
      {items.map((item) => {
        const position = box.positions.get(item.id);
        if (!position) return null;
        const next = props.projected.positions.get(item.id) ?? position;
        const moved = next.x !== position.x || next.y !== position.y;
        const section = sections.find(({ items }) => items.some(({ id }) => id === item.id))!;
        return (
          <TimelineItemBox
            key={item.id}
            data-timeline-item={item.id}
            data-canvas-control
            data-related={item.related ? "" : undefined}
            left={`${position.x}px`}
            top={`${position.y}px`}
            onDragOver={(event) => {
              if (!onDropTarget) return;
              event.preventDefault();
              event.stopPropagation();
              onDropTarget({ sectionId: section.id, trackId: item.trackId, beforeId: item.id });
            }}
            onDrop={(event) => {
              if (!onDrop) return;
              event.preventDefault();
              event.stopPropagation();
              onDrop();
            }}
          >
            <Box
              transform={moved ? `translate(${next.x - position.x}px, ${next.y - position.y}px)` : undefined}
              pointerEvents={props.draggedId && dropTarget ? "none" : undefined}
              opacity={dropTarget && props.draggedId === item.id ? 0 : undefined}
            >
              {item.content}
            </Box>
          </TimelineItemBox>
        );
      })}
    </>
  );
};
