import { Button, Popover, Portal, Text, useRecipe, useSlotRecipe } from "@chakra-ui/react";
import { EmptyState, PopoverHeader, ScrollArea } from "@pstdio/ui";
import { psTheme } from "@pstdio/ui/theme";
import { Pause, Play, Square } from "lucide-react";
import { type ReactElement, useId, useRef } from "react";
import type { AutoBuildButtonProps } from "./auto-build-button";
import { AutoBuildHelp } from "./auto-build-help";
import { AutoBuildRequests } from "./auto-build-requests";
import { AutoBuildSessionRow } from "./auto-build-session-row";
import { AutoBuildSessions } from "./auto-build-sessions";
import { AutoBuildAlert, AutoBuildWarnings } from "./auto-build-warnings";

interface AutoBuildActivityProps
  extends Pick<
    AutoBuildButtonProps,
    | "enabled"
    | "paused"
    | "reviewRequests"
    | "requestPage"
    | "requestErrors"
    | "onPause"
    | "onResume"
    | "completed"
    | "supervisor"
    | "sessions"
    | "running"
    | "capacity"
    | "error"
    | "actionError"
    | "onDismissActionError"
    | "stuck"
    | "matchingTicketCount"
    | "readyTicketCount"
    | "waitingTickets"
    | "starting"
    | "disabled"
    | "onOpenSession"
    | "t"
  > {
  open: boolean;
  failed: boolean;
  trigger: ReactElement;
  onOpenChange: (open: boolean) => void;
  onStop: () => void;
  onConfigure: () => void;
  onOpenRequests: () => void;
}

export function AutoBuildActivity(props: AutoBuildActivityProps) {
  const { open, trigger, onOpenChange, paused, t } = props;
  const content = useRef<HTMLDivElement>(null);
  const activityLabelId = useId();
  const styles = useSlotRecipe({ recipe: psTheme.getSlotRecipe("popover") })({ variant: "widget" });
  return (
    <Popover.Root
      lazyMount
      open={open}
      initialFocusEl={() => content.current}
      positioning={{ placement: "bottom-end" }}
      onOpenChange={({ open }) => onOpenChange(open)}
    >
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <Portal>
        <Popover.Positioner>
          <Popover.Content
            ref={content}
            css={styles.content}
            width="popover-panel"
            display="flex"
            flexDirection="column"
            maxH="min({sizes.filter-picker-height}, var(--available-height))"
            aria-labelledby={activityLabelId}
          >
            <span id={activityLabelId} hidden>
              Auto Build activity
            </span>
            <PopoverHeader
              icon={<Play />}
              title={
                <Popover.Title>
                  {t("timeline.autoBuild.start", "Auto Build")}
                  {paused ? ` · ${t("timeline.autoBuild.paused", "Paused")}` : ""}
                </Popover.Title>
              }
              actions={<AutoBuildHelp t={t} />}
            />
            <AutoBuildActivityContent {...props} />
          </Popover.Content>
        </Popover.Positioner>
      </Portal>
    </Popover.Root>
  );
}

export function AutoBuildActivityContent(props: Omit<AutoBuildActivityProps, "open" | "trigger" | "onOpenChange">) {
  const {
    disabled,
    enabled,
    paused,
    onStop,
    onConfigure,
    onPause,
    onResume,
    reviewRequests = [],
    requestErrors = [],
    requestPage,
    onOpenRequests,
    actionError,
    onDismissActionError,
    t,
    ...sessions
  } = props;
  const { supervisor, completed, failed, onOpenSession } = sessions;
  const supervisorActive = ["queued", "in_progress", "awaiting_input"].includes(supervisor?.status ?? "");
  const danger = useRecipe({ recipe: psTheme.getRecipe("button") })({ variant: "destructive" });
  return (
    <>
      <div style={{ display: "flex", flexDirection: "column", minHeight: 0, flex: "1", padding: 0 }}>
        <ScrollArea flex="1" minH="0" h="0" viewportProps={{ minH: "0", flex: "1" }}>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "var(--pstdio-space-xl)",
              padding: "var(--pstdio-space-lg)",
            }}
          >
            <AutoBuildWarnings {...sessions} enabled={enabled} t={t} />
            {(requestPage?.total ?? 0) > 0 ||
            reviewRequests.some(({ state }) => state === "open") ||
            requestErrors.length ? (
              <AutoBuildRequests onOpen={onOpenRequests} t={t} />
            ) : null}
            <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xs)" }}>
              <Text textStyle="label/2XS/medium" color="fg.muted">
                {t("timeline.autoBuild.supervisor", "Supervisor")}
              </Text>
              {supervisor ? (
                <AutoBuildSessionRow
                  session={supervisor}
                  sleeping={enabled && !completed && !supervisorActive && !failed}
                  onOpen={onOpenSession}
                />
              ) : (
                <EmptyState size="sm" title={t("timeline.autoBuild.noSupervisor", "No supervisor")} />
              )}
            </div>
            <AutoBuildSessions {...sessions} t={t} />
          </div>
        </ScrollArea>
      </div>
      <div style={{ flexShrink: "0", padding: "var(--pstdio-space-lg)" }}>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "var(--pstdio-space-md, 0.5rem)",
            width: "100%",
            alignItems: "end",
          }}
        >
          <div style={{ position: "relative", width: "100%", height: "3.5rem" }}>
            <AutoBuildAlert
              failed={failed}
              error={sessions.error}
              actionError={actionError}
              onDismissActionError={onDismissActionError}
              t={t}
            />
          </div>
          {enabled ? (
            <Button size="sm" variant="outline" disabled={disabled} onClick={() => void onPause?.()}>
              <Pause />
              {t("timeline.autoBuild.pause", "Pause")}
            </Button>
          ) : null}
          {!enabled && paused ? (
            <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)" }}>
              <Button size="sm" variant="outline" disabled={disabled} onClick={() => void onResume?.()}>
                <Play />
                {t("timeline.autoBuild.resume", "Resume")}
              </Button>
              <Button size="sm" css={danger} disabled={disabled} onClick={onStop}>
                <Square />
                {t("timeline.autoBuild.stop", "Stop Auto Build")}
              </Button>
            </div>
          ) : null}
          {!enabled && !paused ? (
            <Button size="sm" variant="outline" disabled={disabled} onClick={onConfigure}>
              <Play />
              {t("timeline.autoBuild.start", "Auto Build")}
            </Button>
          ) : null}
        </div>
      </div>
    </>
  );
}
