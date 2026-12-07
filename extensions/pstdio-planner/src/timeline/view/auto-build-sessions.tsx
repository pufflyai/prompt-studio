import { HStack, Stack, Text } from "@chakra-ui/react";
import { EmptyState, Tooltip } from "@pstdio/ui";
import type { AutoBuildButtonProps } from "./auto-build-button";
import { AutoBuildSessionRow } from "./auto-build-session-row";

interface AutoBuildSessionsProps
  extends Pick<AutoBuildButtonProps, "sessions" | "running" | "capacity" | "onOpenSession" | "t"> {}

export function AutoBuildSessions(props: AutoBuildSessionsProps) {
  const { sessions, running, capacity, onOpenSession, t } = props;
  return (
    <Stack gap="2xs">
      <HStack justify="space-between" gap="xs">
        <Text textStyle="label/2XS/medium" color="fg.muted">
          {t("timeline.autoBuild.agents", "Agents")}
        </Text>
        {/* Capacity is shared with implementations started outside Auto Build, which are not listed. */}
        <Tooltip
          content={t(
            "timeline.autoBuild.capacityHint",
            "Implementation slots in use across the project, including work started outside Auto Build",
          )}
        >
          <Text textStyle="label/2XS/medium" color="fg.muted">
            {running} {t("timeline.autoBuild.capacity", "of")} {capacity}{" "}
            {t("timeline.autoBuild.capacitySlots", "slots")}
          </Text>
        </Tooltip>
      </HStack>
      {sessions.map((session) => (
        <AutoBuildSessionRow key={session.id} session={session} onOpen={onOpenSession} />
      ))}
      {sessions.length === 0 ? <EmptyState size="sm" title={t("timeline.autoBuild.noSessions", "No agents")} /> : null}
    </Stack>
  );
}
