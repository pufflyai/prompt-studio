// Create a milestone with a date and an optional name. Existing milestones are edited in place.
import { handleDialogAcceptShortcut } from "@pstdio/ui";
import { Button } from "@ui-sdk/react/button";
import { Input } from "@ui-sdk/react/input";
import { useState } from "react";
import type { Deadline } from "../contracts";
import type { PlanClient } from "./use-plan";

interface DeadlineFormProps {
  client: PlanClient;
  initialDate?: string;
  deadline?: Deadline;
  onDone: () => void;
}

export function DeadlineForm(props: DeadlineFormProps) {
  const { client, initialDate, deadline, onDone } = props;
  const [date, setDate] = useState(deadline?.date ?? initialDate ?? "");
  const [name, setName] = useState(deadline?.name ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const label = name.trim();
  const nameChanged = label !== (deadline?.name ?? "");
  const dateChanged = date !== deadline?.date;
  const save = async () => {
    setSaving(true);
    setError(undefined);
    try {
      if (!deadline) await client.commands["timeline.deadline.create"]({ date, ...(label ? { name: label } : {}) });
      else if (nameChanged || dateChanged)
        await client.commands["timeline.deadline.update"]({
          deadline: deadline.id,
          ...(dateChanged ? { date } : {}),
          ...(nameChanged ? { name: label, literalName: true } : {}),
        });
      onDone();
    } catch (reason) {
      setError(String(reason));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div onKeyDownCapture={(event) => handleDialogAcceptShortcut(event, () => void save(), Boolean(date) && !saving)}>
      <div className="planner-timeline-dialog-body">
        <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-lg)" }}>
          <div style={{ display: "flex", gap: "var(--pstdio-space-lg)", alignItems: "end", flexWrap: "wrap" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-md)" }}>
              <label htmlFor="deadline-date" className="planner-timeline-muted-label">
                Date
              </label>
              <Input
                id="deadline-date"
                type="date"
                data-size="sm"
                style={{ width: 160 }}
                value={date}
                onChange={(event) => setDate(event.target.value)}
              />
            </div>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "var(--pstdio-space-md)",
                flex: "1",
                minWidth: "200px",
              }}
            >
              <label htmlFor="deadline-name" className="planner-timeline-muted-label">
                Name (optional)
              </label>
              <Input
                id="deadline-name"
                data-size="sm"
                placeholder="Staging acceptance"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </div>
          </div>
          {error ? (
            <p role="alert" className="planner-timeline-error">
              {error}
            </p>
          ) : null}
        </div>
      </div>
      <footer className="planner-timeline-dialog-footer">
        <Button type="button" data-size="sm" data-variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="button" data-size="sm" onClick={save} disabled={!date || saving} aria-busy={saving || undefined}>
          {deadline ? "Save milestone" : "Add milestone"}
        </Button>
      </footer>
    </div>
  );
}
