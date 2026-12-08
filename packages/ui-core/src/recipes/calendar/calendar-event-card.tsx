import type { ComponentProps, CSSProperties, ReactNode } from "react";
import type { CalendarEvent } from "../../calendar";
import { type CalendarEventChanges, CalendarEventForm } from "./calendar-event-editor";
import { type ClockFormat, clockLabel, eventMinutes, timeLabel } from "./calendar-time";

export const CalendarEventLabel = ({
  event,
  clock,
  range,
}: {
  event: CalendarEvent;
  clock?: ClockFormat;
  range?: boolean;
}) => {
  const slot = eventMinutes(event);
  return (
    <>
      <span>{event.title}</span>
      {event.startTime && (
        <time dateTime={event.startTime}>
          {clockLabel(event.startTime, clock)}
          {range && slot && `–${clockLabel(timeLabel(slot.end), clock)}`}
        </time>
      )}
    </>
  );
};

interface CalendarEventCardProps {
  event: CalendarEvent;
  clock?: ClockFormat;
  active: boolean;
  onOpen: (event: CalendarEvent) => void;
  changes?: CalendarEventChanges;
  style?: CSSProperties;
  hidden?: boolean;
  trigger?: Pick<ComponentProps<"button">, "onPointerDown" | "onKeyDown">;
  children?: ReactNode;
}

export const CalendarEventCard = ({
  event,
  active,
  clock,
  onOpen,
  changes,
  style,
  hidden,
  trigger,
  children,
}: CalendarEventCardProps) => {
  const editing = active && Boolean(changes);
  const title = `${event.title}, ${event.startTime ? clockLabel(event.startTime, clock) : "All day"}`;
  return (
    <div
      className={style ? "pstdio-calendar-event pstdio-week-event" : "pstdio-calendar-event"}
      data-calendar-card={event.id}
      data-event-category={event.category ?? (event.tone ? undefined : "meeting")}
      data-tone={event.tone}
      data-editing={editing || undefined}
      data-expanded={(active && !changes && Boolean(event.detail)) || undefined}
      data-gesture-source={hidden || undefined}
      style={style}
    >
      {editing && changes ? (
        <CalendarEventForm initial={event} changes={changes} />
      ) : (
        <>
          <button
            {...trigger}
            type="button"
            className="pstdio-calendar-event-trigger"
            data-calendar-trigger=""
            data-movable={Boolean(trigger) || undefined}
            aria-label={title}
            aria-expanded={event.detail && !changes ? active : undefined}
            title={event.detail ? `${event.title} · ${event.detail}` : event.title}
            onClick={(click) => {
              click.stopPropagation();
              onOpen(event);
            }}
            onKeyDown={(key) => {
              key.stopPropagation();
              if (changes && key.key === "F2") {
                key.preventDefault();
                onOpen(event);
              } else {
                trigger?.onKeyDown?.(key);
              }
            }}
          >
            <CalendarEventLabel event={event} clock={clock} range={Boolean(style)} />
          </button>
          {active && !changes && event.detail && <p className="pstdio-calendar-event-detail">{event.detail}</p>}
          {children}
        </>
      )}
    </div>
  );
};
