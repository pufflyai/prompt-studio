import { Button, HStack, Icon, IconButton, Text } from "@chakra-ui/react";
import { Activity, ScopedPopover as Popover, Portal, resolveIconComponent, Tooltip } from "@pstdio/ui";
import type { Translate } from "./shared";

export interface UpcomingAction {
  id: string;
  title: string;
  dueAt: string;
}
const Cancel = resolveIconComponent("x");
const Clock = resolveIconComponent("clock");
const format = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
interface UpcomingActionsProps {
  actions: UpcomingAction[];
  t: Translate;
  busy?: boolean;
  onCancel(action: UpcomingAction): void;
}

export function UpcomingActions({ actions, t, busy, onCancel }: UpcomingActionsProps) {
  if (!actions.length) return null;
  const title = t("agents.upcomingActions", "Upcoming actions");
  const cancel = t("agents.cancelRun", "Cancel this run");
  return (
    <Activity.Timeline gap="xs" aria-label={title}>
      {actions.map((action) => {
        const when = format.format(new Date(action.dueAt));
        return (
          <Activity.Event
            key={action.id + action.dueAt}
            icon={Clock && <Icon as={Clock} boxSize="icon-xs" />}
            iconColor="fg.muted"
            alignItems="center"
          >
            <Text as="span" color="fg" overflowWrap="anywhere">
              {action.title}
            </Text>
            <HStack as="span" gap="xs" minW="0">
              <time dateTime={action.dueAt}>{when}</time>
              <Popover.Root lazyMount unmountOnExit positioning={{ placement: "top-end" }}>
                <Tooltip content={cancel}>
                  <Popover.Trigger asChild>
                    <IconButton
                      type="button"
                      size="2xs"
                      variant="ghost"
                      color="fg.muted"
                      aria-label={`${cancel} · ${action.title} · ${when}`}
                      disabled={busy}
                    >
                      {Cancel && <Cancel />}
                    </IconButton>
                  </Popover.Trigger>
                </Tooltip>
                <Portal>
                  <Popover.Positioner>
                    <Popover.Content p="md" gap="sm" maxW="calc(100vw - {spacing.md})">
                      <Popover.Title>{t("agents.confirmCancelRun", "Cancel this run?")}</Popover.Title>
                      <Text textStyle="label/S/regular" overflowWrap="anywhere">
                        {action.title} · {when}
                      </Text>
                      <Text color="fg.muted" textStyle="label/S/regular">
                        {t("agents.futureRuns", "Future runs will stay scheduled.")}
                      </Text>
                      <HStack justify="end">
                        <Popover.CloseTrigger asChild position="static">
                          <Button size="sm" variant="ghost">
                            {t("agents.keepRun", "Keep run")}
                          </Button>
                        </Popover.CloseTrigger>
                        <Popover.CloseTrigger asChild position="static">
                          <Button size="sm" disabled={busy} onClick={() => onCancel(action)}>
                            {cancel}
                          </Button>
                        </Popover.CloseTrigger>
                      </HStack>
                    </Popover.Content>
                  </Popover.Positioner>
                </Portal>
              </Popover.Root>
            </HStack>
          </Activity.Event>
        );
      })}
    </Activity.Timeline>
  );
}
