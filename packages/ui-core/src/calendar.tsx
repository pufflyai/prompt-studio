import {
  addDays,
  addMonths,
  firstDayOfWeek,
  formatDate,
  formatDateRange,
  startOfWeek,
  todayDate,
} from "@ui-sdk/core/date";
import { Button } from "@ui-sdk/react/button";
import {
  Calendar,
  CalendarDay,
  CalendarGrid,
  CalendarWeekday,
  CalendarWeekdays,
  CalendarWeeks,
} from "@ui-sdk/react/calendar";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { IconButton } from "./components/icon-button";
import { CalendarEventCard } from "./recipes/calendar/calendar-event-card";
import type { CalendarEventChanges } from "./recipes/calendar/calendar-event-editor";
import { bookedHours, CalendarKey } from "./recipes/calendar/calendar-summary";
import { type ClockFormat, timeInMinutes } from "./recipes/calendar/calendar-time";
import { CalendarWeek } from "./recipes/calendar/calendar-week";

export * from "@ui-sdk/react/calendar";

export interface CalendarEvent {
  id: string;
  date: string;
  title: string;
  detail?: string;
  /** Local wall-clock time in HH:mm. Omit for an all-day event. */
  startTime?: string;
  /** Local wall-clock time on the same date. Defaults to one hour after the start. */
  endTime?: string;
  category?: "meeting" | "focus" | "away";
  tone?: "primary" | "success" | "warning" | "neutral";
}

export interface ScheduleCalendarProps {
  events: readonly CalendarEvent[];
  onEventsChange?: (events: CalendarEvent[]) => void;
  defaultDate?: string;
  workWeek?: boolean;
  defaultView?: "week" | "month";
  onSelect?: (date: string | null) => void;
  onSelectEvent?: (event: CalendarEvent) => void;
}

const sortEvents = (a: CalendarEvent, b: CalendarEvent) =>
  (timeInMinutes(a.startTime) ?? -1) - (timeInMinutes(b.startTime) ?? -1);

export const ScheduleCalendar = ({
  events,
  onEventsChange,
  defaultDate,
  defaultView = "week",
  workWeek = false,
  onSelect,
  onSelectEvent,
}: ScheduleCalendarProps) => {
  const today = todayDate();
  const [anchor, setAnchor] = useState(defaultDate ?? today);
  const [selected, setSelected] = useState(defaultDate ?? today);
  const [view, setView] = useState(defaultView);
  const [clock, setClock] = useState<ClockFormat>("24h");
  const [activeEvent, setActiveEvent] = useState<string>();
  const [draft, setDraft] = useState<CalendarEvent>();
  const [expandedDay, setExpandedDay] = useState<string>();
  const calendar = useRef<HTMLElement>(null);
  const focusTarget = useRef<{ id?: string; date?: string }>(null);

  useLayoutEffect(() => {
    const target = focusTarget.current;
    if (!target) return;
    focusTarget.current = null;
    const root = calendar.current;
    const event =
      target.id &&
      root?.querySelector<HTMLElement>(`[data-calendar-card="${CSS.escape(target.id)}"] [data-calendar-trigger]`);
    const slot = target.date && root?.querySelector<HTMLElement>(`[data-calendar-slot="${CSS.escape(target.date)}"]`);
    (event || slot || root?.querySelector<HTMLElement>("[data-calendar-add]"))?.focus({ preventScroll: true });
  });

  const weekStart = firstDayOfWeek();
  const start = startOfWeek(anchor, workWeek ? 1 : weekStart);
  const week = Array.from({ length: 7 }, (_, index) => addDays(start, index));
  const weekend = week.slice(5);
  const withWeekend = !workWeek || weekend.includes(anchor) || events.some((event) => weekend.includes(event.date));
  const days = withWeekend ? week : week.slice(0, 5);
  const month = anchor.slice(0, 7);
  const selectedIsVisible = view === "month" ? selected.startsWith(month) : days.includes(selected);
  const eventsByDate = new Map<string, CalendarEvent[]>();
  for (const event of draft ? [...events, draft] : events) {
    const list = eventsByDate.get(event.date);
    if (list) list.push(event);
    else eventsByDate.set(event.date, [event]);
  }
  for (const list of eventsByDate.values()) list.sort(sortEvents);
  const title =
    view === "month"
      ? formatDate(anchor, undefined, { month: "long", year: "numeric" })
      : formatDateRange(start, days[days.length - 1], undefined, { month: "short", day: "numeric", year: "numeric" });
  const select = (date: string) => {
    setAnchor(date);
    setSelected(date);
    onSelect?.(date);
  };
  const closeEditor = () => {
    setDraft(undefined);
    setActiveEvent(undefined);
  };
  const changePeriod = (direction: number) => {
    closeEditor();
    setAnchor((current) => (view === "week" ? addDays(current, direction * 7) : addMonths(current, direction)));
  };
  const changeView = (next: "week" | "month") => {
    if (next === view) return;
    closeEditor();
    setView(next);
  };
  const openEvent = (event: CalendarEvent) => {
    setDraft(undefined);
    setActiveEvent((current) => (current === event.id ? undefined : event.id));
    select(event.date);
    onSelectEvent?.(event);
  };
  const changes: CalendarEventChanges | undefined = onEventsChange && {
    creatingId: draft?.id,
    add: (date, startTime) => {
      const event = { id: crypto.randomUUID(), date, title: "", startTime };
      setDraft(event);
      setActiveEvent(event.id);
      if (view === "month") setExpandedDay(date);
      select(date);
    },
    save: (event) => {
      focusTarget.current = { id: event.id };
      closeEditor();
      if (view === "month") setExpandedDay(event.date);
      select(event.date);
      onEventsChange(
        event.id === draft?.id
          ? [...events, event]
          : events.map((current) => (current.id === event.id ? event : current)),
      );
    },
    cancel: () => {
      focusTarget.current = draft ? { date: draft.date } : { id: activeEvent };
      closeEditor();
    },
    remove: (id) => {
      focusTarget.current = { date: selected };
      closeEditor();
      onEventsChange(events.filter((event) => event.id !== id));
    },
    reschedule: (event) => {
      const original = events.find(({ id }) => id === event.id);
      if (original?.date !== event.date) focusTarget.current = { id: event.id };
      closeEditor();
      select(event.date);
      onEventsChange(events.map((current) => (current.id === event.id ? event : current)));
    },
  };

  return (
    <section ref={calendar} className="pstdio-schedule-calendar pstdio-schedule-poster" aria-label="Schedule calendar">
      <div className="pstdio-calendar-summary">
        <h1 className="pstdio-schedule-heading">{view === "week" ? "Week." : "Month."}</h1>
        <div>
          <strong>
            {view === "week"
              ? bookedHours(days, events)
              : events.filter((event) => event.date.startsWith(month)).length}
          </strong>
          <span>{view === "week" ? "hours booked" : "events"}</span>
        </div>
      </div>
      <div className="pstdio-calendar-board">
        <header className="pstdio-calendar-header">
          <Button
            onClick={() => {
              closeEditor();
              select(today);
            }}
          >
            Today
          </Button>
          <div className="pstdio-calendar-period-actions">
            <IconButton aria-label={`Previous ${view}`} data-variant="ghost" onClick={() => changePeriod(-1)}>
              <ChevronLeft aria-hidden="true" />
            </IconButton>
            <IconButton aria-label={`Next ${view}`} data-variant="ghost" onClick={() => changePeriod(1)}>
              <ChevronRight aria-hidden="true" />
            </IconButton>
          </div>
          <h2 className="pstdio-calendar-title" aria-live="polite">
            {title}
          </h2>
          {changes && (
            <Button data-calendar-add="" onClick={() => changes.add(selectedIsVisible ? selected : anchor)}>
              New event
            </Button>
          )}
          <fieldset className="pstdio-calendar-view" aria-label="Calendar view">
            <Button aria-pressed={view === "week"} onClick={() => changeView("week")}>
              Week
            </Button>
            <Button aria-pressed={view === "month"} onClick={() => changeView("month")}>
              Month
            </Button>
          </fieldset>
        </header>
        {view === "week" ? (
          <CalendarWeek
            days={days}
            workWeek={workWeek}
            clock={clock}
            today={today}
            selected={selected}
            eventsByDate={eventsByDate}
            onSelect={select}
            onSelectEvent={openEvent}
            changes={changes}
            activeEvent={activeEvent}
          />
        ) : (
          <Calendar
            className="pstdio-calendar-month"
            value={selected}
            month={month}
            fixedWeeks
            showOutsideDays
            weekStartsOn={weekStart}
            onMonthChange={(next) => {
              closeEditor();
              setAnchor(`${next}-01`);
            }}
            onValueChange={(date) => {
              if (typeof date === "string") select(date);
            }}
          >
            <CalendarGrid>
              <CalendarWeekdays>{(index) => <CalendarWeekday index={index} />}</CalendarWeekdays>
              <CalendarWeeks>
                {(cell) => {
                  const entries = eventsByDate.get(cell.date) ?? [];
                  return (
                    <CalendarDay
                      value={cell.date}
                      aria-description={entries.length ? entries.map(({ title }) => title).join(", ") : undefined}
                    >
                      <span className="pstdio-calendar-date">{Number(cell.date.slice(-2))}</span>
                      {(expandedDay === cell.date ? entries : entries.slice(0, 2)).map((event) => (
                        <CalendarEventCard
                          key={event.id}
                          clock={clock}
                          event={event}
                          active={event.id === activeEvent}
                          onOpen={openEvent}
                          changes={changes}
                        />
                      ))}
                      {entries.length > 2 && (
                        <button
                          type="button"
                          className="pstdio-calendar-more"
                          aria-expanded={expandedDay === cell.date}
                          onClick={(click) => {
                            click.stopPropagation();
                            setExpandedDay(expandedDay === cell.date ? undefined : cell.date);
                          }}
                          onKeyDown={(key) => key.stopPropagation()}
                        >
                          {expandedDay === cell.date ? "Show fewer" : `+${entries.length - 2} more`}
                        </button>
                      )}
                    </CalendarDay>
                  );
                }}
              </CalendarWeeks>
            </CalendarGrid>
          </Calendar>
        )}
      </div>
      <CalendarKey clock={clock} onClockChange={setClock} />
    </section>
  );
};
