import type { ComponentPropsWithRef, CSSProperties } from "react";
import { dependencyTimelineTokens } from "../../theme/primitives/dependency-timeline";
import "./dependency-timeline.css";

const part = (name: string) => (props: ComponentPropsWithRef<"div">) => (
  <div {...props} data-dependency-part={name} data-part={name} />
);

export const TimelineRoot = (props: ComponentPropsWithRef<"div">) => (
  <div
    {...props}
    data-dependency-part="root"
    style={{ ...dependencyTimelineTokens, ...props.style } as CSSProperties}
  />
);
export const TimelineTracks = part("tracks");
export const TimelineGutterCorner = part("gutterCorner");
export const TimelineTrack = part("track");
export const TimelineTrackName = part("trackName");
export const TimelineTrackLabel = part("trackLabel");
export const TimelineColumn = part("columns");
export const TimelineColumnLabel = part("columnLabel");
export const TimelineSeparator = part("separator");
export const TimelineSurface = part("content");
export const TimelineItemBox = part("item");
export const TimelineSectionBox = part("section");
export const TimelineSectionHeader = part("sectionHeader");
export const TimelineSectionLabel = part("sectionLabel");
export const TimelineDate = part("date");
export const TimelineMarker = part("marker");
export const TimelineGutter = part("gutter");
export const TimelineLine = part("line");
export const TimelineHighlight = part("highlight");
export const TimelineHighlightRow = part("highlightRow");
export const TimelineHighlightTrack = part("highlightTrack");
export const TimelineHighlightCell = part("highlightCell");
export const TimelinePreview = (props: ComponentPropsWithRef<"button">) => (
  <button type="button" {...props} data-dependency-part="preview" data-part="preview" />
);
