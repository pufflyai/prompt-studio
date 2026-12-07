import type { ComponentPropsWithRef, CSSProperties } from "react";
import { keyframeTimelineTokens } from "../../theme/primitives/keyframe-timeline";
import "./keyframe-timeline.css";

const part = (name: string) => (props: ComponentPropsWithRef<"div">) => (
  <div {...props} data-keyframe-part={name} data-part={name} />
);
const control = (name: string) => (props: ComponentPropsWithRef<"button">) => (
  <button type="button" {...props} data-keyframe-part={name} data-part={name} />
);

export const TimelineRoot = (props: ComponentPropsWithRef<"div">) => (
  <div {...props} data-keyframe-part="root" style={{ ...keyframeTimelineTokens, ...props.style } as CSSProperties} />
);
export const TimelineToolbar = part("toolbar");
export const TimelineRow = part("row");
export const TimelineLabel = control("label");
export const TimelineLane = part("lane");
export const TimelineRuler = part("ruler");
export const TimelineTick = part("tick");
export const TimelineTicks = part("ticks");
export const TimelineKey = control("keyframe");
export const TimelineDiamond = () => <span data-keyframe-part="diamond" data-part="diamond" />;
export const TimelinePlayhead = part("playhead");
export const TimelinePlayheadHandle = part("playheadHandle");
export const TimelineGroup = control("group");
export const TimelineLoopBand = part("loopBand");
export const TimelineLoopHandle = part("loopHandle");
