import { AlertMessage } from "@pstdio/ui";
import { useState } from "react";
import type { AutoBuildButtonProps } from "./auto-build-button";
import "./planner-timeline.css";

type AutoBuildAlertProps = Pick<AutoBuildButtonProps, "error" | "actionError" | "onDismissActionError" | "t"> & {
  failed: boolean;
};

export function AutoBuildAlert(props: AutoBuildAlertProps) {
  const { actionError, error, failed, onDismissActionError, t } = props;
  const [dismissed, setDismissed] = useState<string>();
  const alert =
    actionError ??
    (failed
      ? (error ?? t("timeline.autoBuild.failed", "The supervisor failed. Open its session to inspect the error."))
      : undefined);
  const dismissAction = actionError ? onDismissActionError : undefined;
  if (dismissed && dismissed !== alert) setDismissed(undefined);
  if (!alert || (!dismissAction && alert === dismissed)) return null;
  return (
    <AlertMessage
      size="sm"
      role="alert"
      status="error"
      title={alert}
      style={{ position: "absolute", inset: "0 0 auto", maxHeight: "100%" }}
      onClose={dismissAction ?? (() => setDismissed(alert))}
    />
  );
}

type AutoBuildWarningsProps = Pick<
  AutoBuildButtonProps,
  "enabled" | "completed" | "supervisor" | "error" | "stuck" | "matchingTicketCount" | "starting" | "t"
> & { failed: boolean };

export function AutoBuildWarnings(props: AutoBuildWarningsProps) {
  const { enabled, completed, supervisor, error, stuck, matchingTicketCount, starting, failed, t } = props;
  const noMatches = enabled && !completed && !starting && matchingTicketCount === 0;
  const needsHelp = !failed && !completed && (stuck || supervisor?.status === "awaiting_input");
  return (
    <>
      {needsHelp ? (
        <p className="planner-timeline-copy" title={error}>
          {t("timeline.autoBuild.stuck", "Auto Build is stuck. Check dependencies, blockers, and review requests.")}
        </p>
      ) : null}
      {noMatches ? (
        <p className="planner-timeline-copy">
          {t(
            "timeline.autoBuild.noMatchingTickets",
            "No unfinished tickets match the current scope and eligible filters. Stop Auto Build to change them, or add matching tickets.",
          )}
        </p>
      ) : null}
    </>
  );
}
