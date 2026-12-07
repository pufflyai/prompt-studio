import type { DependencyTimelineProps } from "./dependency-timeline.types";
import { type geometry, gutterWidth } from "./timeline-geometry";
import {
  TimelineHighlight,
  TimelineHighlightCell,
  TimelineHighlightRow,
  TimelineHighlightTrack,
} from "./timeline-parts";

interface HighlightProps extends Pick<DependencyTimelineProps, "dropTarget" | "tracks" | "sections" | "draggedId"> {
  box: ReturnType<typeof geometry>;
  width: number;
  height: number;
}

export const DropHighlight = (props: HighlightProps) => {
  const { box, dropTarget, sections, tracks, draggedId, width, height } = props;
  if (!dropTarget) return null;
  const band = box.bands.find(({ sectionId }) => sectionId === dropTarget.sectionId);
  if (!band) return null;
  const trackId =
    dropTarget.trackId ?? sections.flatMap(({ items }) => items).find(({ id }) => id === draggedId)?.trackId;
  const track = box.tracks[tracks.findIndex(({ id }) => id === trackId)];
  return (
    <TimelineHighlight aria-hidden="true">
      <TimelineHighlightRow
        data-drop-milestone={band.sectionId ?? "unassigned"}
        style={{ top: band.top, width: width - gutterWidth, height: band.height }}
      />
      {track ? (
        <>
          <TimelineHighlightTrack data-drop-track={trackId} style={{ left: track.x, width: track.width, height }} />
          <TimelineHighlightCell
            data-drop-cell
            style={{
              left: track.x,
              top: band.bodyTop,
              width: track.width,
              height: band.top + band.height - band.bodyTop,
            }}
          />
        </>
      ) : null}
    </TimelineHighlight>
  );
};
