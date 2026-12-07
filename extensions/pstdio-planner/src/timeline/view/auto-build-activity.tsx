import { EmptyState, PopoverHeader, ScrollArea } from "@pstdio/ui";
import { Button } from "@ui-sdk/react/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { Pause, Play, Square } from "lucide-react";
import { type ReactElement, useId } from "react";
import type { AutoBuildButtonProps } from "./auto-build-button";
import { AutoBuildHelp } from "./auto-build-help";
import { AutoBuildRequests } from "./auto-build-requests";
import { AutoBuildSessionRow } from "./auto-build-session-row";
import { AutoBuildSessions } from "./auto-build-sessions";
import { AutoBuildAlert, AutoBuildWarnings } from "./auto-build-warnings";
import "./planner-timeline.css";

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
  const activityLabelId = useId();
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger render={trigger} />
      <PopoverContent
        side="bottom"
        align="end"
        initialFocus="content"
        aria-labelledby={activityLabelId}
        className="planner-auto-build-popover"
      >
        <span id={activityLabelId} hidden>
          Auto Build activity
        </span>
        <PopoverHeader
          icon={<Play />}
          title={
            <PopoverTitle>
              {t("timeline.autoBuild.start", "Auto Build")}
              {paused ? ` · ${t("timeline.autoBuild.paused", "Paused")}` : ""}
            </PopoverTitle>
          }
          actions={<AutoBuildHelp t={t} />}
        />
        <AutoBuildActivityContent {...props} />
      </PopoverContent>
    </Popover>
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
  return (
    <>
      <div style={{ display: "flex", flexDirection: "column", minHeight: 0, flex: "1", padding: 0 }}>
        <ScrollArea style={{ flex: 1, minHeight: 0, height: 0 }} viewportProps={{ style: { minHeight: 0, flex: 1 } }}>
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
              <span className="planner-timeline-caption">{t("timeline.autoBuild.supervisor", "Supervisor")}</span>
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
            <Button data-size="sm" data-variant="outline" disabled={disabled} onClick={() => void onPause?.()}>
              <Pause />
              {t("timeline.autoBuild.pause", "Pause")}
            </Button>
          ) : null}
          {!enabled && paused ? (
            <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)" }}>
              <Button data-size="sm" data-variant="outline" disabled={disabled} onClick={() => void onResume?.()}>
                <Play />
                {t("timeline.autoBuild.resume", "Resume")}
              </Button>
              <Button data-size="sm" data-variant="destructive" disabled={disabled} onClick={onStop}>
                <Square />
                {t("timeline.autoBuild.stop", "Stop Auto Build")}
              </Button>
            </div>
          ) : null}
          {!enabled && !paused ? (
            <Button data-size="sm" data-variant="outline" disabled={disabled} onClick={onConfigure}>
              <Play />
              {t("timeline.autoBuild.start", "Auto Build")}
            </Button>
          ) : null}
        </div>
      </div>
    </>
  );
}
