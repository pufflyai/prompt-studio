// Create a milestone with a date and an optional name. Existing milestones are edited in place.
import { Button, chakra, Dialog, Input, Stack, Text } from "@chakra-ui/react";
import { handleDialogAcceptShortcut } from "@pstdio/ui";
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
    <Stack
      gap="0"
      onKeyDownCapture={(event) => handleDialogAcceptShortcut(event, () => void save(), Boolean(date) && !saving)}
    >
      <Dialog.Body>
        <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-lg)" }}>
          <div style={{ display: "flex", gap: "var(--pstdio-space-lg)", alignItems: "end", flexWrap: "wrap" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-md)" }}>
              <chakra.label htmlFor="deadline-date" textStyle="label/S/regular" color="fg.muted">
                Date
              </chakra.label>
              <Input
                id="deadline-date"
                type="date"
                size="sm"
                w="160px"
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
              <chakra.label htmlFor="deadline-name" textStyle="label/S/regular" color="fg.muted">
                Name (optional)
              </chakra.label>
              <Input
                id="deadline-name"
                size="sm"
                placeholder="Staging acceptance"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </div>
          </div>
          {error ? (
            <Text role="alert" color="fg.error" textStyle="label/S/regular">
              {error}
            </Text>
          ) : null}
        </div>
      </Dialog.Body>
      <Dialog.Footer>
        <Button size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button size="sm" onClick={save} disabled={!date || saving} loading={saving}>
          {deadline ? "Save milestone" : "Add milestone"}
        </Button>
      </Dialog.Footer>
    </Stack>
  );
}
