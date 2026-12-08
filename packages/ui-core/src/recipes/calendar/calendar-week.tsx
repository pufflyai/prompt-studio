import { formatDate } from "@ui-sdk/core/date";
import { Button } from "@ui-sdk/react/button";
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import type { CSSProperties } from "react";
import type { CalendarEvent } from "../../calendar";
import { CalendarEventCard, CalendarEventLabel } from "./calendar-event-card";
import type { CalendarEventChanges } from "./calendar-event-editor";
import { calendarMinuteAt, calendarSlot, calendarStep, type TimedEvent, useCalendarGesture } from "./calendar-gesture";
import { type ClockFormat, clockLabel, eventMinutes, timeInMinutes, timeLabel } from "./calendar-time";

const moveKeys = {
  ArrowUp: { day: 0, steps: -1 },
  ArrowDown: { day: 0, steps: 1 },
  ArrowLeft: { day: -1, steps: 0 },
  ArrowRight: { day: 1, steps: 0 },
} as const;

const timedEvents = (events: readonly CalendarEvent[]) =>
  events.flatMap((event) => {
    const slot = eventMinutes(event);
    return slot ? [{ event, ...slot }] : [];
  });

type PositionedEvent = TimedEvent & { paintEnd: number; lane: number; laneCount?: number };

const placeEvents = (events: TimedEvent[], dayEnd: number) => {
  const positioned: PositionedEvent[] = [];
  let lanes: number[] = [];
  let groupStart = 0;
  let groupEnd = 0;
  for (const entry of events) {
    if (entry.start >= groupEnd && lanes.length) {
      for (const item of positioned.slice(groupStart)) item.laneCount = lanes.length;
      groupStart = positioned.length;
      lanes = [];
    }
    const available = lanes.findIndex((end) => end <= entry.start);
    const lane = available === -1 ? lanes.length : available;
    const paintEnd = Math.min(dayEnd, Math.max(entry.end, entry.start + calendarStep));
    lanes[lane] = paintEnd;
    groupEnd = Math.max(groupEnd, paintEnd);
    positioned.push({ ...entry, lane, paintEnd });
  }
  for (const item of positioned.slice(groupStart)) item.laneCount = lanes.length;
  return positioned;
};

interface CalendarWeekProps {
  days: readonly string[];
  clock: ClockFormat;
  workWeek: boolean;
  today: string;
  selected: string;
  eventsByDate: ReadonlyMap<string, CalendarEvent[]>;
  onSelect: (date: string) => void;
  onSelectEvent: (event: CalendarEvent) => void;
  changes?: CalendarEventChanges;
  activeEvent?: string;
}

export const CalendarWeek = ({
  days,
  clock,
  workWeek,
  today,
  selected,
  eventsByDate,
  onSelect,
  onSelectEvent,
  changes,
  activeEvent,
}: CalendarWeekProps) => {
  const daySchedules = days.map((date) => timedEvents(eventsByDate.get(date) ?? []));
  const timed = daySchedules.flat();
  const firstHour = Math.min(workWeek ? 9 : 8, ...timed.map(({ start }) => Math.floor(start / 60)));
  const lastHour = Math.max(workWeek ? 17 : 19, ...timed.map(({ end }) => Math.ceil(end / 60)));
  const hours = Array.from({ length: lastHour - firstHour }, (_, index) => firstHour + index);
  const offset = firstHour * 60;
  const duration = hours.length * 60;
  const gestures = useCalendarGesture(offset, duration, changes?.reschedule);
  const position = ({ start, paintEnd, lane, laneCount = 1 }: PositionedEvent): CSSProperties =>
    ({
      "--pstdio-event-top": `${((start - offset) / duration) * 100}%`,
      "--pstdio-event-height": `${((paintEnd - start) / duration) * 100}%`,
      "--pstdio-event-left": `${(lane / laneCount) * 100}%`,
      "--pstdio-event-width": `${100 / laneCount}%`,
    }) as CSSProperties;

  return (
    <ScrollArea className="pstdio-week-scroll" style={{ "--pstdio-calendar-days": days.length } as CSSProperties}>
      <ScrollAreaViewport>
        <ScrollAreaContent>
          <div className="pstdio-week-header">
            <span />
            {days.map((date) => (
              <Button
                key={date}
                data-variant="ghost"
                aria-label={formatDate(date, undefined, { dateStyle: "full" })}
                aria-pressed={date === selected}
                aria-current={date === today ? "date" : undefined}
                onClick={() => onSelect(date)}
              >
                <span>{formatDate(date, undefined, { weekday: "short" })}</span>
                <span className="pstdio-calendar-date">{Number(date.slice(-2))}</span>
              </Button>
            ))}
            <span className="pstdio-week-all-day-label">All day</span>
            {days.map((date) => (
              <div key={date} className="pstdio-week-all-day">
                {eventsByDate
                  .get(date)
                  ?.filter(({ startTime }) => timeInMinutes(startTime) === undefined)
                  .map((event) => (
                    <CalendarEventCard
                      key={event.id}
                      clock={clock}
                      event={event}
                      active={event.id === activeEvent}
                      onOpen={onSelectEvent}
                      changes={changes}
                    />
                  ))}
              </div>
            ))}
          </div>
          <div
            className="pstdio-week-hours"
            style={{ "--pstdio-calendar-hours": hours.length } as CSSProperties}
            {...gestures.gridProps}
          >
            <div className="pstdio-week-times" aria-hidden="true">
              {hours.map((hour) => (
                <span key={hour}>{clockLabel(timeLabel(hour * 60), clock)}</span>
              ))}
            </div>
            {days.map((date, index) => {
              const scheduled = daySchedules[index];
              const preview = gestures.preview?.date === date ? gestures.preview : undefined;
              const drop =
                preview &&
                placeEvents(
                  [...scheduled.filter(({ event }) => event.id !== preview.id), ...timedEvents([preview])].sort(
                    (a, b) => a.start - b.start,
                  ),
                  offset + duration,
                ).find(({ event }) => event.id === preview.id);
              return (
                <section
                  key={date}
                  className="pstdio-week-day"
                  data-calendar-date={date}
                  aria-label={formatDate(date, undefined, { dateStyle: "full" })}
                >
                  {changes && (
                    <button
                      type="button"
                      className="pstdio-week-add-slot"
                      data-calendar-slot={date}
                      aria-label={`Add event on ${formatDate(date, undefined, { dateStyle: "long" })}`}
                      onClick={(event) => {
                        const minute = event.detail
                          ? calendarMinuteAt(event.clientY, event.currentTarget, offset, duration)
                          : offset;
                        changes.add(date, calendarSlot(minute, offset, Math.min(1439, offset + duration)));
                      }}
                    />
                  )}
                  {placeEvents(scheduled, offset + duration).map((entry) => {
                    const { event } = entry;
                    return (
                      <CalendarEventCard
                        key={event.id}
                        clock={clock}
                        event={event}
                        active={event.id === activeEvent}
                        onOpen={onSelectEvent}
                        changes={changes}
                        style={position(entry)}
                        hidden={gestures.preview?.id === event.id}
                        trigger={
                          changes && {
                            onPointerDown: (pointer) => gestures.begin(pointer, "move", entry),
                            onKeyDown: (key) => {
                              const direction = moveKeys[key.key as keyof typeof moveKeys];
                              if (!key.altKey || !direction) return;
                              key.preventDefault();
                              const next = days[index + direction.day];
                              if (next) gestures.nudge(entry, "move", direction.steps, next);
                            },
                          }
                        }
                      >
                        {changes &&
                          (["start", "end"] as const).map((edge) => (
                            <button
                              key={edge}
                              aria-label={`Resize ${edge} of ${event.title}`}
                              type="button"
                              className="pstdio-calendar-resize"
                              data-edge={edge}
                              onPointerDown={(pointer) => gestures.begin(pointer, edge, entry)}
                              onKeyDown={(key) => {
                                if (key.key !== "ArrowUp" && key.key !== "ArrowDown") return;
                                key.preventDefault();
                                gestures.nudge(entry, edge, key.key === "ArrowUp" ? -1 : 1);
                              }}
                            />
                          ))}
                      </CalendarEventCard>
                    );
                  })}
                  {drop && (
                    <div
                      className="pstdio-calendar-event pstdio-week-event"
                      data-calendar-preview=""
                      aria-hidden="true"
                      data-event-category={drop.event.category ?? (drop.event.tone ? undefined : "meeting")}
                      data-tone={drop.event.tone}
                      style={position(drop)}
                    >
                      <div className="pstdio-calendar-event-trigger">
                        <CalendarEventLabel event={drop.event} clock={clock} range />
                      </div>
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        </ScrollAreaContent>
      </ScrollAreaViewport>
      <ScrollAreaScrollbar orientation="vertical">
        <ScrollAreaThumb />
      </ScrollAreaScrollbar>
      <ScrollAreaScrollbar orientation="horizontal">
        <ScrollAreaThumb />
      </ScrollAreaScrollbar>
    </ScrollArea>
  );
};
