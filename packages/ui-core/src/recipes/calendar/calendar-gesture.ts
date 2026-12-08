import { type PointerEvent, useRef, useState } from "react";
import type { CalendarEvent } from "../../calendar";
import { timeLabel } from "./calendar-time";

export const calendarStep = 15;
const snap = (minute: number) => Math.round(minute / calendarStep) * calendarStep;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const calendarMinuteAt = (clientY: number, day: HTMLElement, offset: number, duration: number) => {
  const { top, height } = day.getBoundingClientRect();
  return offset + ((clientY - top) / height) * duration;
};

export const calendarSlot = (minute: number, offset: number, end: number) =>
  timeLabel(clamp(snap(minute), offset, end - calendarStep));

export interface TimedEvent {
  event: CalendarEvent;
  start: number;
  end: number;
}

type CalendarGesture = "move" | "start" | "end";
type ActiveGesture = {
  source: TimedEvent;
  mode: CalendarGesture;
  pointerId: number;
  x: number;
  y: number;
  minute: number;
  day: HTMLElement;
  moved: boolean;
};

const shiftEvent = (
  source: TimedEvent,
  mode: CalendarGesture,
  minute: number,
  date: string,
  offset: number,
  limit: number,
) => {
  const { event, start, end } = source;
  const length = end - start;
  const minLength = Math.min(calendarStep, length);
  const nextStart = mode === "end" ? start : clamp(minute, offset, mode === "move" ? limit - length : end - minLength);
  const adjustedEnd = mode === "move" ? nextStart + length : clamp(minute, start + minLength, limit);
  const nextEnd = mode === "start" ? end : adjustedEnd;
  return { ...event, date, startTime: timeLabel(nextStart), endTime: timeLabel(nextEnd) };
};

const dayAtPointer = (pointer: PointerEvent<HTMLElement>) =>
  pointer.currentTarget.ownerDocument
    .elementFromPoint(pointer.clientX, pointer.clientY)
    ?.closest<HTMLElement>("[data-calendar-date]");

export const useCalendarGesture = (offset: number, duration: number, commit?: (event: CalendarEvent) => void) => {
  const active = useRef<ActiveGesture>(null);
  const suppressClick = useRef(false);
  const [preview, setPreview] = useState<CalendarEvent>();
  const limit = Math.min(1439, offset + duration);

  const begin = (pointer: PointerEvent<HTMLButtonElement>, mode: CalendarGesture, source: TimedEvent) => {
    if (!commit || pointer.button !== 0 || !pointer.isPrimary || active.current) return;
    const day = pointer.currentTarget.closest<HTMLElement>("[data-calendar-date]");
    if (!day) return;
    pointer.currentTarget.setPointerCapture(pointer.pointerId);
    active.current = {
      source,
      mode,
      pointerId: pointer.pointerId,
      x: pointer.clientX,
      y: pointer.clientY,
      minute: calendarMinuteAt(pointer.clientY, day, offset, duration),
      day,
      moved: false,
    };
  };

  const position = (pointer: PointerEvent<HTMLElement>, gesture: ActiveGesture) => {
    const target = gesture.mode === "move" ? dayAtPointer(pointer) : gesture.day;
    const date = target?.dataset.calendarDate;
    if (!target || !date || !pointer.currentTarget.contains(target)) return;
    const edge = gesture.mode === "end" ? gesture.source.end : gesture.source.start;
    const elapsed = calendarMinuteAt(pointer.clientY, target, offset, duration) - gesture.minute;
    return shiftEvent(gesture.source, gesture.mode, snap(edge + elapsed), date, offset, limit);
  };

  const cancel = () => {
    if (active.current?.moved) suppressClick.current = true;
    active.current = null;
    setPreview(undefined);
  };

  return {
    preview,
    begin,
    nudge: (source: TimedEvent, mode: CalendarGesture, steps: number, date = source.event.date) => {
      const minute = (mode === "end" ? source.end : source.start) + steps * calendarStep;
      commit?.(shiftEvent(source, mode, minute, date, offset, limit));
    },
    gridProps: {
      onPointerDownCapture: () => {
        suppressClick.current = false;
      },
      onClickCapture: (click: React.MouseEvent<HTMLElement>) => {
        if (click.detail === 0 || !suppressClick.current) return;
        click.stopPropagation();
        suppressClick.current = false;
      },
      onPointerMove: (pointer: PointerEvent<HTMLElement>) => {
        const gesture = active.current;
        if (!gesture || gesture.pointerId !== pointer.pointerId) return;
        if (!gesture.moved && Math.hypot(pointer.clientX - gesture.x, pointer.clientY - gesture.y) < 4) return;
        gesture.moved = true;
        setPreview(position(pointer, gesture));
      },
      onPointerUp: (pointer: PointerEvent<HTMLElement>) => {
        const gesture = active.current;
        if (!gesture || gesture.pointerId !== pointer.pointerId) return;
        const next = gesture.moved && position(pointer, gesture);
        cancel();
        if (next) commit?.(next);
      },
      onPointerCancel: cancel,
      onLostPointerCapture: cancel,
      onKeyDownCapture: (key: React.KeyboardEvent<HTMLElement>) => {
        if (key.key !== "Escape" || !active.current) return;
        key.preventDefault();
        key.stopPropagation();
        cancel();
      },
    },
  };
};
