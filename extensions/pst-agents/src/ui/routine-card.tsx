import { Box, Button, Card, HStack, IconButton, Stack, Text } from "@chakra-ui/react";
import { LazyRichMessage, resolveIconComponent, Tooltip } from "@pstdio/ui";
import { type Ref, useId, useLayoutEffect, useRef, useState } from "react";
import type { Translate } from "./shared";

const Delete = resolveIconComponent("trash-2");
const Plus = resolveIconComponent("plus");
const Edit = resolveIconComponent("pencil");
const Pause = resolveIconComponent("pause");
const Resume = resolveIconComponent("play");
const Clock = resolveIconComponent("clock");
const Run = resolveIconComponent("play");

export function AddRoutine({
  t,
  disabled,
  onClick,
  buttonRef,
}: {
  buttonRef?: Ref<HTMLButtonElement>;
  t: Translate;
  disabled?: boolean;
  onClick(): void;
}) {
  return (
    <Button ref={buttonRef} size="sm" alignSelf="start" disabled={disabled} onClick={onClick}>
      {Plus && <Plus />}
      {t("routines.create", "Add routine")}
    </Button>
  );
}

interface RoutineCardProps {
  routine: {
    cadence?: "hourly" | "every-two-hours" | "every-four-hours" | "daily";
    name: string;
    time: string;
    timezone: string;
    enabled: boolean;
    deleting?: boolean;
    canDelete?: boolean;
    promptPreview: string;
  };
  busy?: boolean;
  running?: boolean;
  canRun?: boolean;
  onEdit(): void;
  onDelete(): void;
  deletionRef?: Ref<HTMLButtonElement>;
  onPause(): void;
  onRun(): void;
  t: Translate;
}

function InterruptedDeletion({ routine, busy, onDelete, deletionRef, t }: RoutineCardProps) {
  const localOnly = t("routines.localOnly", "Deleting routines requires a local project.");
  return (
    <HStack justify="space-between" flexWrap="wrap">
      <Text textStyle="label/M/medium" overflowWrap="anywhere">
        {routine.name}
      </Text>
      {routine.canDelete === false ? (
        <Text>{localOnly}</Text>
      ) : (
        <Button ref={deletionRef} size="xs" disabled={busy} onClick={onDelete}>
          {t("routines.finishDelete", "Finish deletion")}
        </Button>
      )}
    </HStack>
  );
}

export function RoutineCard(props: RoutineCardProps) {
  const { routine, busy, running, canRun = true, onEdit, onDelete, deletionRef, onPause, onRun, t } = props;
  const [deleting, setDeleting] = useState(false);
  const localOnly = t("routines.localOnly", "Deleting routines requires a local project.");
  const warningId = useId();
  const focusTarget = useRef<HTMLButtonElement>(null);
  const wasDeleting = useRef(false);
  useLayoutEffect(() => {
    if (wasDeleting.current !== deleting) focusTarget.current?.focus();
    wasDeleting.current = deleting;
  }, [deleting]);
  if (routine.deleting) return <InterruptedDeletion {...props} />;
  const remove = t("routines.delete", "Delete routine");
  const change = routine.enabled ? t("routines.pause", "Pause") : t("routines.resume", "Resume");
  const schedules = {
    hourly: t("routines.hourly", "Every hour"),
    "every-two-hours": t("routines.twoHours", "Every two hours"),
    "every-four-hours": t("routines.fourHours", "Every four hours"),
    daily: `${t("routines.daily", "Daily")} · ${routine.time} · ${routine.timezone}`,
  };
  const schedule = schedules[routine.cadence ?? "daily"];
  const Toggle = routine.enabled ? Pause : Resume;
  const deleteDisabled = busy || running || routine.canDelete === false;
  const edit = t("agents.edit", "Edit");
  return (
    <Card.Root variant="outline" size="sm" borderRadius="xs" borderColor="border.subtle" bg="bg.subtle">
      <Card.Body padding="md" gap="sm">
        <HStack align="start" justify="space-between" gap="sm" flexWrap="wrap">
          <Stack gap="2xs" minW="0" flex="1" overflowWrap="anywhere">
            <Text textStyle="label/M/medium">{routine.name}</Text>
            <HStack color="fg.muted" gap="xs">
              <Box flexShrink="0">{Clock && <Clock size="1em" />}</Box>
              <Text textStyle="label/S/regular">{routine.enabled ? schedule : t("routines.paused", "Paused")}</Text>
            </HStack>
          </Stack>
          {deleting ? (
            <HStack gap="xs">
              <Button ref={focusTarget} size="xs" variant="ghost" disabled={busy} onClick={() => setDeleting(false)}>
                {t("agents.cancel", "Cancel")}
              </Button>
              <Button
                ref={deletionRef}
                aria-describedby={warningId}
                size="xs"
                colorPalette="red"
                disabled={deleteDisabled}
                onClick={onDelete}
              >
                {remove}
              </Button>
            </HStack>
          ) : (
            <HStack gap="xs">
              <Tooltip content={edit}>
                <IconButton size="xs" variant="ghost" aria-label={edit} disabled={busy || running} onClick={onEdit}>
                  {Edit && <Edit />}
                </IconButton>
              </Tooltip>
              <Tooltip content={change}>
                <IconButton size="xs" variant="ghost" aria-label={change} disabled={busy} onClick={onPause}>
                  {Toggle && <Toggle />}
                </IconButton>
              </Tooltip>
              <Tooltip content={routine.canDelete === false ? localOnly : remove}>
                <IconButton
                  size="xs"
                  variant="ghost"
                  colorPalette="red"
                  ref={focusTarget}
                  aria-label={remove}
                  disabled={deleteDisabled}
                  onClick={() => setDeleting(true)}
                >
                  {Delete && <Delete />}
                </IconButton>
              </Tooltip>
              {canRun && (
                <Button
                  size="xs"
                  variant="outline"
                  borderRadius="xs"
                  loading={running}
                  aria-busy={!!running}
                  aria-label={running ? t("routines.inProgress", "Run in progress") : t("routines.run", "Run now")}
                  disabled={busy || running || !routine.enabled}
                  onClick={onRun}
                >
                  {Run && <Run />}
                  {t("routines.run", "Run now")}
                </Button>
              )}
            </HStack>
          )}
        </HStack>
        {deleting && (
          <Text id={warningId} color="fg.muted" textStyle="paragraph/S/regular">
            {t(
              "routines.deleteNote",
              "This permanently deletes the schedule and its run history. Past tasks stay in Activity.",
            )}
          </Text>
        )}
        <LazyRichMessage key={routine.promptPreview} defaultState={routine.promptPreview} fullWidth />
      </Card.Body>
    </Card.Root>
  );
}
