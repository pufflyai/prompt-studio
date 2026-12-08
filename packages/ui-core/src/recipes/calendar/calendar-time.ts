import type { CalendarEvent } from "../../calendar";

export type ClockFormat = "12h" | "24h";

export const timeInMinutes = (time?: string) => {
  if (!time || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return undefined;
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
};

export const clockLabel = (time: string, clock?: ClockFormat) => {
  const minutes = timeInMinutes(time);
  if (minutes === undefined) return time;
  if (clock === "24h") return time;
  return new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
    hour12: clock === "12h" ? true : undefined,
    timeZone: "UTC",
  }).format(new Date(minutes * 60_000));
};

export const timeLabel = (minutes: number) => {
  const hour = String(Math.floor(minutes / 60)).padStart(2, "0");
  const minute = String(minutes % 60).padStart(2, "0");
  return `${hour}:${minute}`;
};

export const defaultEndTime = (startTime: string) => timeLabel(Math.min(1439, (timeInMinutes(startTime) ?? 540) + 60));

export const eventMinutes = (event: CalendarEvent) => {
  const start = timeInMinutes(event.startTime);
  if (start === undefined) return;
  const end = timeInMinutes(event.endTime);
  return { start, end: end !== undefined && end > start ? end : Math.min(start + 60, 1439) };
};
