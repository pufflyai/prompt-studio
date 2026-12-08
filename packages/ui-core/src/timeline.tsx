import {
  Timeline,
  TimelineConnector,
  TimelineDescription,
  TimelineItem,
  TimelineMarker,
  TimelineTitle,
} from "@ui-sdk/react/timeline";
import type { ReactNode } from "react";
import { ActivityTime } from "./components/activity-time";

export * from "@ui-sdk/react/timeline";
export { MediaTimeline, type MediaTimelineProps } from "./recipes/timeline/media-timeline";
export type { MediaClip, MediaTrack } from "./recipes/timeline/media-tracks";

export interface EventTimelineEntry {
  id: string;
  title: ReactNode;
  time?: number;
  marker?: ReactNode;
  description?: ReactNode;
}

export const EventTimeline = ({
  label,
  events,
  now,
}: {
  label: string;
  events: readonly EventTimelineEntry[];
  now?: number;
}) => (
  <Timeline aria-label={label} render={<ol />} className="pstdio-event-timeline">
    {events.map(({ id, title, time, marker, description }, index) => (
      <TimelineItem value={id} key={id} render={<li />}>
        {index < events.length - 1 && <TimelineConnector />}
        <TimelineMarker>{marker ?? <span />}</TimelineMarker>
        <div className="pstdio-event-content">
          <div className="pstdio-event-heading">
            <TimelineTitle>{title}</TimelineTitle>
            {time !== undefined && <ActivityTime time={time} now={now ?? Date.now()} />}
          </div>
          {description && <TimelineDescription>{description}</TimelineDescription>}
        </div>
      </TimelineItem>
    ))}
  </Timeline>
);
