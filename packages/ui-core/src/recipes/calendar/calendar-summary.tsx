import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import type { CalendarEvent } from "../../calendar";
import { type ClockFormat, eventMinutes } from "./calendar-time";

export const bookedHours = (days: readonly string[], events: readonly CalendarEvent[]) => {
  let total = 0;
  for (const date of days) {
    const slots = events
      .filter((event) => event.date === date && event.category !== "away")
      .flatMap((event) => {
        const slot = eventMinutes(event);
        return slot ? [slot] : [];
      })
      .sort((a, b) => a.start - b.start);
    let end = 0;
    for (const slot of slots) {
      total += Math.max(0, slot.end - Math.max(end, slot.start));
      end = Math.max(end, slot.end);
    }
  }
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(total / 60);
};

export function CalendarKey({
  clock,
  onClockChange,
}: {
  clock: ClockFormat;
  onClockChange: (value: ClockFormat) => void;
}) {
  return (
    <div className="pstdio-calendar-key">
      <SegmentedControl
        aria-label="Clock"
        value={clock}
        onValueChange={(value) => {
          if (value) onClockChange(value);
        }}
      >
        <SegmentedControlIndicator />
        <SegmentedControlItem value="24h">24h</SegmentedControlItem>
        <SegmentedControlItem value="12h">12h</SegmentedControlItem>
      </SegmentedControl>
      <ul aria-label="Event categories">
        {(["meeting", "focus", "away"] as const).map((category) => (
          <li key={category}>
            <i aria-hidden="true" data-event-category={category} />
            {category}
          </li>
        ))}
      </ul>
    </div>
  );
}
