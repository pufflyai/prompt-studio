import { Box, Button, Card, HStack, IconButton, Stack, Text } from "@chakra-ui/react";
import { resolveIconComponent, Tooltip } from "@pstdio/ui";
import { RichMessage } from "@pstdio/ui/rich-text";
import type { Translate } from "./shared";

const Plus = resolveIconComponent("plus");
const Edit = resolveIconComponent("pencil");
const Pause = resolveIconComponent("pause");
const Resume = resolveIconComponent("play");
const Clock = resolveIconComponent("clock");
const Run = resolveIconComponent("play");

export function AddRoutine({ t, disabled, onClick }: { t: Translate; disabled?: boolean; onClick(): void }) {
  return (
    <Button size="sm" alignSelf="start" disabled={disabled} onClick={onClick}>
      {Plus && <Plus />}
      {t("routines.create", "Add routine")}
    </Button>
  );
}

export function RoutineCard({
  routine,
  busy,
  running,
  canRun = true,
  onEdit,
  onPause,
  onRun,
  t,
}: {
  routine: {
    cadence?: "hourly" | "every-two-hours" | "every-four-hours" | "daily";
    name: string;
    time: string;
    timezone: string;
    enabled: boolean;
    promptPreview: string;
  };
  busy?: boolean;
  running?: boolean;
  canRun?: boolean;
  onEdit(): void;
  onPause(): void;
  onRun(): void;
  t: Translate;
}) {
  const change = routine.enabled ? t("routines.pause", "Pause") : t("routines.resume", "Resume");
  const schedules = {
    hourly: t("routines.hourly", "Every hour"),
    "every-two-hours": t("routines.twoHours", "Every two hours"),
    "every-four-hours": t("routines.fourHours", "Every four hours"),
    daily: `${t("routines.daily", "Daily")} · ${routine.time} · ${routine.timezone}`,
  };
  const schedule = schedules[routine.cadence ?? "daily"];
  const Toggle = routine.enabled ? Pause : Resume;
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
        </HStack>
        <RichMessage key={routine.promptPreview} defaultState={routine.promptPreview} fullWidth />
      </Card.Body>
    </Card.Root>
  );
}
