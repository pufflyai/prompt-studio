// Tint the destination row and column and fill the cell where the ticket will land. Surfaces mark the target; no outlines.
import type { dropRegion } from "./drop-region";
import { gutterWidth } from "./graph-geometry";
import "./planner-timeline.css";

export function DropHighlight(props: { region: ReturnType<typeof dropRegion>; width: number; height: number }) {
  const { region, width, height } = props;
  if (!region) {
    return null;
  }

  const { band, track, trackId } = region;
  return (
    <div className="planner-drop-highlight" aria-hidden="true">
      <div
        data-drop-milestone={band.deadlineId ?? "unassigned"}
        style={{ left: gutterWidth, top: band.top, width: width - gutterWidth, height: band.height }}
      />
      {track ? (
        <>
          <div data-drop-track={trackId} style={{ left: track.x, top: 0, width: track.width, height }} />
          <div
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
    </div>
  );
}
