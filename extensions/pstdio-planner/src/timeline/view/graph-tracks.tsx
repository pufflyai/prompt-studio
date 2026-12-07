// Label tag groups above the graph and draw their separators and collapsed columns.
import { Tooltip } from "@pstdio/ui";
import { Button } from "@ui-sdk/react/button";
import { ChevronsLeftRight, ChevronsRightLeft } from "lucide-react";
import type { Track } from "../model/tracks";
import { gutterWidth, padding, type TrackBox, trackGap, trackHeaderHeight } from "./graph-geometry";
import { graphLayers } from "./graph-layers";
import "./planner-timeline.css";

interface TrackHeaderProps {
  tracks: Track[];
  boxes: TrackBox[];
  width: number;
  collapsed: ReadonlySet<string>;
  onToggle: (trackId: string) => void;
}

// Each name stays at the visible edge of its track until the next track reaches it.
export function TrackHeader(props: TrackHeaderProps) {
  const { tracks, boxes, width, collapsed, onToggle } = props;
  return (
    <div className="planner-track-header" style={{ zIndex: graphLayers.tracks, width, height: trackHeaderHeight }}>
      <div className="planner-track-gutter" style={{ width: gutterWidth }} />
      {tracks.map((track, index) =>
        collapsed.has(track.id) ? (
          <div
            key={track.id}
            className="planner-track-label"
            data-collapsed
            style={{ left: boxes[index].x, width: boxes[index].width }}
          >
            <Tooltip content={`Expand ${track.label}`}>
              <Button
                data-size="2xs"
                data-variant="ghost"
                className="planner-track-toggle"
                aria-label={`Expand ${track.label}`}
                onClick={() => onToggle(track.id)}
              >
                <ChevronsLeftRight size={12} />
              </Button>
            </Tooltip>
          </div>
        ) : null,
      )}
      {tracks.map((track, index) => {
        if (collapsed.has(track.id)) {
          return null;
        }

        return (
          <fieldset
            key={track.id}
            className="planner-track-label"
            style={{ left: boxes[index].x, width: boxes[index].width }}
            aria-label={`${track.label} track header`}
          >
            <div className="planner-track-label-inner" style={{ left: gutterWidth }}>
              <span className="planner-track-label-text">{track.label}</span>
              <Tooltip content={`Collapse ${track.label}`}>
                <Button
                  data-size="2xs"
                  data-variant="ghost"
                  className="planner-track-toggle"
                  aria-label={`Collapse ${track.label}`}
                  onClick={() => onToggle(track.id)}
                >
                  <ChevronsRightLeft size={12} />
                </Button>
              </Tooltip>
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}

// Separators divide the expanded tracks; collapsed tracks already have shaded columns.
export function TrackLines(props: { boxes: TrackBox[]; height: number; contentLeft: number }) {
  const { boxes, height, contentLeft } = props;
  return boxes
    .filter((box) => box.x > contentLeft)
    .sort((a, b) => a.x - b.x)
    .slice(1)
    .map((box) => <div key={box.x} className="planner-track-line" style={{ left: box.x - trackGap / 2, height }} />);
}

interface CollapsedColumnsProps {
  tracks: Track[];
  boxes: TrackBox[];
  height: number;
  collapsed: ReadonlySet<string>;
}

// Collapsed tracks move with the canvas; vertical names stay visible while panning down.
export function CollapsedColumns(props: CollapsedColumnsProps) {
  const { tracks, boxes, height, collapsed } = props;
  return tracks.map((track, index) =>
    collapsed.has(track.id) ? (
      <div
        key={track.id}
        className="planner-track-column"
        style={{ left: boxes[index].x, width: boxes[index].width, height }}
      >
        <span
          className="planner-track-column-label"
          style={{ top: trackHeaderHeight + padding, marginBlockStart: padding }}
        >
          {track.label}
        </span>
      </div>
    ) : null,
  );
}
