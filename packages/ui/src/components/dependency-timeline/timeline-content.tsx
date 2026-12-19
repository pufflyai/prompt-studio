import type { DragEvent, RefObject } from "react";
import type { DependencyTimelineProps } from "./dependency-timeline.types";
import { DropHighlight } from "./timeline-drop-highlight";
import { TimelineEdges } from "./timeline-edges";
import { type geometry, gutterWidth, trackAt, visibleContentLeft } from "./timeline-geometry";
import { MilestoneGutter } from "./timeline-gutter";
import { TimelineItems } from "./timeline-items";
import { TimelineSurface } from "./timeline-parts";
import { TimelineSections } from "./timeline-sections";
import { TrackColumns } from "./timeline-tracks";
import { graphWindow, visibleGraphRows } from "./timeline-window";
import { useTimelineWindow } from "./use-timeline-window";

interface ContentProps extends DependencyTimelineProps {
  box: ReturnType<typeof geometry>;
  projected: ReturnType<typeof geometry>;
  viewport: RefObject<HTMLDivElement | null>;
  width: number;
  height: number;
  canvasWidth: number;
  canvasHeight: number;
  zoom: number;
}

export const TimelineContent = (props: ContentProps) => {
  const {
    viewport,
    projected: box,
    width,
    height,
    canvasWidth,
    canvasHeight,
    zoom,
    sections,
    tracks,
    selectedId,
    draggedId,
    onContext,
  } = props;
  const window = useTimelineWindow(viewport);
  const headerLeft = visibleContentLeft(box.contentLeft, window.left, zoom);
  const bounds = graphWindow({ ...window, width, height, zoom });
  const items = sections.flatMap(({ items }) => items).filter(({ id }) => props.box.positions.has(id));
  const retained = new Set([selectedId, draggedId, window.focusedId]);
  if (box !== props.box) {
    // Keep the original hit areas mounted while the displayed lanes move.
    for (const item of visibleGraphRows(items, props.box.positions, bounds, retained)) retained.add(item.id);
  }
  const visible = visibleGraphRows(items, box.positions, bounds, retained);
  // A milestone can shrink as soon as the last card leaves it. The surface
  // retains the original bounds throughout the drag, including below the last band.
  const targetAt = (event: DragEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) / zoom;
    const y = (event.clientY - rect.top) / zoom;
    const band = props.box.bands.find((candidate) => y >= candidate.top && y < candidate.top + candidate.height);
    return band && { sectionId: band.sectionId, trackId: trackAt(props.box.tracks, tracks, x) };
  };
  return (
    <TimelineSurface
      w={`${canvasWidth}px`}
      h={`${canvasHeight}px`}
      onDragOver={(event) => {
        if (!props.onDropTarget) return;
        const target = targetAt(event);
        if (!target) return;
        event.preventDefault();
        props.onDropTarget(target);
      }}
      onDrop={(event) => {
        if (!props.onDrop || !targetAt(event)) return;
        event.preventDefault();
        props.onDrop();
      }}
      onContextMenu={(event) => {
        if (
          !onContext ||
          (event.target as HTMLElement).closest(
            "[data-canvas-control],button,input,[role=menuitem],[data-part=preview]",
          )
        )
          return;
        const rect = event.currentTarget.getBoundingClientRect();
        const viewportX = (event.clientX - viewport.current!.getBoundingClientRect().left) / zoom;
        if (viewportX < gutterWidth) return;
        event.preventDefault();
        const x = (event.clientX - rect.left) / zoom;
        const y = (event.clientY - rect.top) / zoom;
        const band = box.bands.find((band) => y >= band.top && y <= band.top + band.height);
        onContext({
          x: event.clientX,
          y: event.clientY,
          trackId: trackAt(box.tracks, tracks, x),
          sectionId: band?.sectionId,
        });
      }}
    >
      <MilestoneGutter {...props} bands={box.bands} height={canvasHeight} contentLeft={box.contentLeft} />
      <TrackColumns tracks={tracks} boxes={box.tracks} height={canvasHeight} contentLeft={box.contentLeft} />
      <DropHighlight {...props} box={box} width={canvasWidth} height={canvasHeight} />
      <TimelineSections {...props} box={box} width={width / zoom} headerLeft={headerLeft} />
      <TimelineEdges
        bounds={bounds}
        items={items}
        positions={box.positions}
        width={box.width}
        height={box.height}
        selectedId={selectedId}
      />
      <TimelineItems {...props} items={visible} />
    </TimelineSurface>
  );
};
