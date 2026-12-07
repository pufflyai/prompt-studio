import { Button } from "@ui-sdk/react/button";
import { ChevronsLeftRight, ChevronsRightLeft, Plus } from "lucide-react";
import { Tooltip } from "../primitives/tooltip";
import type { DependencyTimelineProps } from "./dependency-timeline.types";
import { type TrackBox, trackGap } from "./timeline-geometry";
import {
  TimelineColumn,
  TimelineColumnLabel,
  TimelineGutterCorner,
  TimelineSeparator,
  TimelineTrack,
  TimelineTrackLabel,
  TimelineTrackName,
  TimelineTracks,
} from "./timeline-parts";

interface TrackHeaderProps extends Pick<DependencyTimelineProps, "tracks" | "onToggleTrack" | "onAddTrack"> {
  boxes: TrackBox[];
  width: number;
  contentLeft: number;
}

export const TrackHeader = (props: TrackHeaderProps) => {
  const { tracks, boxes, width, contentLeft, onToggleTrack, onAddTrack } = props;
  const right = Math.max(contentLeft, ...boxes.map((box) => box.x + box.width));
  return (
    <TimelineTracks style={{ width }} data-canvas-control>
      <TimelineGutterCorner />
      {tracks.map((track, index) => (
        <TimelineTrack
          key={track.id}
          style={{
            left: boxes[index].x,
            width: boxes[index].width,
            justifyContent: track.collapsed ? "center" : undefined,
          }}
          role="group"
          aria-label={`${track.label} track header`}
        >
          {track.collapsed ? (
            <Tooltip content={`Expand ${track.label}`}>
              <Button
                data-size="2xs"
                data-variant="ghost"
                aria-label={`Expand ${track.label}`}
                onClick={() => onToggleTrack?.(track.id)}
              >
                <ChevronsLeftRight />
              </Button>
            </Tooltip>
          ) : (
            <TimelineTrackName>
              {track.name ?? <TimelineTrackLabel>{track.label}</TimelineTrackLabel>}
              {onToggleTrack ? (
                <Tooltip content={`Collapse ${track.label}`}>
                  <Button
                    data-size="2xs"
                    data-variant="ghost"
                    aria-label={`Collapse ${track.label}`}
                    onClick={() => onToggleTrack(track.id)}
                  >
                    <ChevronsRightLeft />
                  </Button>
                </Tooltip>
              ) : null}
            </TimelineTrackName>
          )}
        </TimelineTrack>
      ))}
      {onAddTrack ? (
        <Button
          style={{ position: "absolute", left: right + trackGap, top: "var(--pstdio-space-2xs)" }}
          data-size="2xs"
          data-variant="ghost"
          onClick={onAddTrack}
        >
          <Plus />
          New track
        </Button>
      ) : null}
    </TimelineTracks>
  );
};

interface TrackColumnsProps {
  tracks: DependencyTimelineProps["tracks"];
  boxes: TrackBox[];
  height: number;
  contentLeft: number;
}

export const TrackColumns = (props: TrackColumnsProps) => {
  const { tracks, boxes, height, contentLeft } = props;
  const separators = boxes
    .filter((box) => box.x > contentLeft)
    .sort((a, b) => a.x - b.x)
    .slice(1);
  return (
    <>
      {tracks.map((track, index) =>
        track.collapsed ? (
          <TimelineColumn key={track.id} style={{ left: boxes[index].x, width: boxes[index].width, height }}>
            <TimelineColumnLabel>{track.label}</TimelineColumnLabel>
          </TimelineColumn>
        ) : null,
      )}
      {separators.map((box) => (
        <TimelineSeparator key={box.x} style={{ left: box.x - trackGap / 2, height }} />
      ))}
    </>
  );
};
