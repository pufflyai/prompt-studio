import { type GuestHost, sessionBrowser } from "@pstdio/sdk/extensions";
import { Button } from "@ui-sdk/react/button";
import { lazy, Suspense } from "react";
import { PlannerReadError } from "../../views/planner-read-error";
import { AutoBuildButton } from "./auto-build-button";
import type { timelineQueryData } from "./timeline-query";
import { useAutoBuild } from "./use-auto-build";
import type { PlanClient } from "./use-plan";

const AutoBuildDialogContent = lazy(() =>
  import("./auto-build-dialog-content").then((module) => ({ default: module.AutoBuildDialogContent })),
);

interface AutoBuildControlProps {
  host: GuestHost;
  client: PlanClient;
  t: (key: string, fallback?: string) => string;
  data?: ReturnType<typeof timelineQueryData>;
  onOpen?: () => void;
  onClose?: () => void;
}

// Capacity and supervisor updates belong to the control, so they do not rerender the graph.
export function AutoBuildControl(props: AutoBuildControlProps) {
  const { host, client, t, data } = props;
  const autoBuild = useAutoBuild(client);
  if (props.onOpen && autoBuild.readError) {
    return (
      <Button data-size="xs" data-variant="outline" onClick={autoBuild.retry} title={autoBuild.readError.message}>
        {t("timeline.autoBuild.retry", "Retry Auto Build")}
      </Button>
    );
  }
  const Control = props.onClose ? AutoBuildDialogContent : AutoBuildButton;
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        position: "relative",
        gap: "var(--pstdio-space-md)",
        height: props.onClose ? "100%" : undefined,
        minHeight: 0,
      }}
    >
      <PlannerReadError error={autoBuild.readError} retry={autoBuild.retry} />
      <Suspense fallback={null}>
        <Control
          onOpen={props.onOpen}
          onClose={props.onClose}
          enabled={autoBuild.mode?.enabled ?? false}
          paused={autoBuild.mode?.state === "paused"}
          reviewRequests={autoBuild.mode?.reviewRequests}
          requestErrors={autoBuild.mode?.requestErrors}
          requestPage={autoBuild.mode?.requestPage}
          requestLoading={autoBuild.requestLoading}
          onRequestPage={autoBuild.setRequestOffset}
          onAnswerRequest={(requestId, response) => client.commands.review({ requestId, response })}
          onOpenRequestChat={(requestId) => client.commands["review-requests.open"]({ requestId })}
          onPause={() => autoBuild.transition("pause")}
          onResume={() => autoBuild.transition("resume")}
          completed={autoBuild.mode?.completed}
          matchingTicketCount={autoBuild.mode?.matchingTicketCount}
          readyTicketCount={autoBuild.mode?.readyTicketCount}
          waitingTickets={autoBuild.mode?.waitingTickets}
          starting={autoBuild.mode?.running}
          supervisor={autoBuild.mode?.supervisor}
          sessions={autoBuild.mode?.sessions ?? []}
          running={autoBuild.mode?.capacity.running ?? 0}
          capacity={autoBuild.mode?.capacity.limit ?? 0}
          stuck={autoBuild.mode?.stuck}
          error={autoBuild.mode?.configurationError ?? autoBuild.mode?.error}
          onOpenSession={(session) =>
            host.call("navigation.open", {
              target: {
                kind: "panel",
                panel: sessionBrowser.panels.conversation,
                open: "preview",
                resource: { type: "session", id: session.id, extensionId: "pstdio", label: session.title },
              },
            })
          }
          actionError={autoBuild.error}
          onDismissActionError={autoBuild.dismissError}
          disabled={!autoBuild.mode || autoBuild.saving}
          configuration={
            autoBuild.mode && data
              ? {
                  prompt: autoBuild.mode.prompt,
                  supervisorModel: autoBuild.mode.supervisorModel,
                  host,
                  requireMergedDependencies: autoBuild.mode.requireMergedDependencies,
                  eligible: autoBuild.mode.eligible,
                  data,
                  saving: autoBuild.saving,
                  error: autoBuild.error,
                  onEnable: (prompt, requireMergedDependencies, eligible, supervisorModel) =>
                    autoBuild.configure(true, prompt, requireMergedDependencies, eligible, supervisorModel),
                }
              : undefined
          }
          onStop={() => autoBuild.transition("stop")}
          t={t}
        />
      </Suspense>
    </div>
  );
}
