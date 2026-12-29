import { Button, HStack, Icon, IconButton, Text } from "@chakra-ui/react";
import { Activity, ScopedPopover as Popover, Portal, resolveIconComponent, Tooltip } from "@pstdio/ui";
import type { Translate } from "./shared";

export interface UpcomingAction {
  kind: "wake" | "routine";
  id: string;
  title: string;
  dueAt: string;
}
const visibleEndLength = 5;
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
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
  return (
    <Activity.Timeline gap="0" aria-label={title}>
      {actions.map((action) => {
        const wake = action.kind === "wake";
        const cancel = wake ? t("agents.cancelWake", "Cancel wake") : t("agents.cancelRun", "Cancel this run");
        const when = format.format(new Date(action.dueAt));
        // Keep the distinguishing suffix visible, as in the shared path cell.
        const name = Array.from(graphemes.segment(action.title.replace(/\s+/g, " ")), ({ segment }) => segment);
        return (
          <Activity.Event
            key={action.id + action.dueAt}
            icon={Clock && <Icon as={Clock} boxSize="icon-xs" />}
            iconColor="fg.muted"
          >
            <HStack as="span" minW="0" width="vw" maxW="full" gap="xs">
              <HStack as="span" color="fg" flex="1" minW="0" gap="0" title={action.title}>
                <Text as="span" whiteSpace="pre" overflow="hidden" textOverflow="ellipsis">
                  {wake && (
                    <Text as="span" color="fg.muted">
                      {t("agents.wakeLabel", "One-time wake")} ·{" "}
                    </Text>
                  )}
                  {name.slice(0, -visibleEndLength).join("")}
                </Text>
                <Text as="span" flexShrink={0} maxW="full" whiteSpace="pre" overflow="hidden">
                  {name.slice(-visibleEndLength).join("")}
                </Text>
              </HStack>
              <HStack as="span" gap="xs" flexShrink={0} whiteSpace="nowrap">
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
                        <Popover.Title>
                          {wake
                            ? t("agents.confirmCancelWake", "Cancel this wake?")
                            : t("agents.confirmCancelRun", "Cancel this run?")}
                        </Popover.Title>
                        <Text textStyle="label/S/regular" overflowWrap="anywhere">
                          {action.title} · {when}
                        </Text>
                        {!wake && (
                          <Text color="fg.muted" textStyle="label/S/regular">
                            {t("agents.futureRuns", "Future runs will stay scheduled.")}
                          </Text>
                        )}
                        <HStack justify="end">
                          <Popover.CloseTrigger asChild position="static">
                            <Button size="sm" variant="ghost">
                              {wake ? t("agents.keepWake", "Keep wake") : t("agents.keepRun", "Keep run")}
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
            </HStack>
          </Activity.Event>
        );
      })}
    </Activity.Timeline>
  );
}
