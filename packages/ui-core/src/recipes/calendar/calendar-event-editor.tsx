import { isComposing } from "@ui-sdk/core";
import { Input } from "@ui-sdk/react/input";
import { Label } from "@ui-sdk/react/label";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import { Textarea } from "@ui-sdk/react/textarea";
import { Check, Trash2, X } from "lucide-react";
import { useId, useState } from "react";
import type { CalendarEvent } from "../../calendar";
import { IconButton } from "../../components/icon-button";
import { defaultEndTime, timeInMinutes } from "./calendar-time";

export interface CalendarEventChanges {
  creatingId?: string;
  add: (date: string, startTime?: string) => void;
  save: (event: CalendarEvent) => void;
  cancel: () => void;
  remove: (id: string) => void;
  reschedule: (event: CalendarEvent) => void;
}

export const CalendarEventForm = ({ initial, changes }: { initial: CalendarEvent; changes: CalendarEventChanges }) => {
  const creating = initial.id === changes.creatingId;
  const [title, setTitle] = useState(initial.title);
  const [date, setDate] = useState(initial.date);
  const [detail, setDetail] = useState(initial.detail ?? "");
  const [allDay, setAllDay] = useState(!initial.startTime);
  const [startTime, setStartTime] = useState(initial.startTime ?? "09:00");
  const [endTime, setEndTime] = useState(initial.endTime ?? defaultEndTime(startTime));
  const [error, setError] = useState("");
  const fieldId = useId();

  const save = () => {
    if (!title.trim()) {
      setError("Enter an event title.");
      return;
    }
    if (!allDay && (timeInMinutes(endTime) ?? -1) <= (timeInMinutes(startTime) ?? -1)) {
      setError("End time must be after start time.");
      return;
    }
    changes.save({
      ...initial,
      title: title.trim(),
      date,
      detail: detail.trim() || undefined,
      startTime: allDay ? undefined : startTime,
      endTime: allDay ? undefined : endTime,
    });
  };

  return (
    <form
      className="pstdio-calendar-event-form"
      aria-label={creating ? "New event" : "Edit event"}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape" && !isComposing(event.nativeEvent)) {
          event.preventDefault();
          changes.cancel();
        }
      }}
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <label htmlFor={`${fieldId}-title`}>
        Title
        <Input
          id={`${fieldId}-title`}
          required
          autoFocus
          value={title}
          onChange={(event) => setTitle(event.currentTarget.value)}
        />
      </label>
      <label htmlFor={`${fieldId}-date`}>
        Date
        <Input
          id={`${fieldId}-date`}
          type="date"
          required
          value={date}
          onChange={(event) => setDate(event.currentTarget.value)}
        />
      </label>
      <Label className="pstdio-calendar-all-day">
        <Switch checked={allDay} onCheckedChange={setAllDay}>
          <SwitchThumb />
        </Switch>
        All day
      </Label>
      {!allDay && (
        <div className="pstdio-calendar-event-times">
          <label htmlFor={`${fieldId}-start`}>
            Start time
            <Input
              id={`${fieldId}-start`}
              type="time"
              required
              value={startTime}
              onChange={(event) => setStartTime(event.currentTarget.value)}
            />
          </label>
          <label htmlFor={`${fieldId}-end`}>
            End time
            <Input
              id={`${fieldId}-end`}
              type="time"
              required
              value={endTime}
              onChange={(event) => setEndTime(event.currentTarget.value)}
            />
          </label>
        </div>
      )}
      <label htmlFor={`${fieldId}-details`}>
        Details
        <Textarea id={`${fieldId}-details`} value={detail} onChange={(event) => setDetail(event.currentTarget.value)} />
      </label>
      {error && <span role="alert">{error}</span>}
      <div className="pstdio-calendar-event-form-actions">
        {!creating && (
          <IconButton aria-label="Delete event" data-variant="destructive" onClick={() => changes.remove(initial.id)}>
            <Trash2 aria-hidden="true" />
          </IconButton>
        )}
        <IconButton aria-label="Cancel" data-variant="ghost" onClick={changes.cancel}>
          <X aria-hidden="true" />
        </IconButton>
        <IconButton type="submit" aria-label="Save event" data-variant="solid">
          <Check aria-hidden="true" />
        </IconButton>
      </div>
    </form>
  );
};
