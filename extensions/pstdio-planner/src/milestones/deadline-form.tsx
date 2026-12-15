// Create a milestone with a date and an optional name. Existing milestones are edited in place.
import { Button, chakra, Dialog, Flex, Input, Stack, Text } from "@chakra-ui/react";
import { handleDialogAcceptShortcut } from "@pstdio/ui";
import { useState } from "react";
import type { MilestoneClient } from "./client";
import type { Deadline } from "./contracts";

interface DeadlineFormProps {
  client: MilestoneClient;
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
        <Stack gap="sm">
          <Flex gap="sm" align="end" wrap="wrap">
            <Stack gap="xs">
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
            </Stack>
            <Stack gap="xs" flex="1" minW="200px">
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
            </Stack>
          </Flex>
          {error ? (
            <Text role="alert" color="fg.error" textStyle="label/S/regular">
              {error}
            </Text>
          ) : null}
        </Stack>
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
