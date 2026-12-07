import { Header, installPrismGlobal, ScrollArea } from "@pstdio/ui";
import { Button } from "@ui-sdk/react/button";
import { lazy, Suspense, useState } from "react";
import { AutoBuildActivityContent } from "./auto-build-activity";
import type { AutoBuildButtonProps } from "./auto-build-button";
import { AutoBuildHelp } from "./auto-build-help";
import { RequestWindowControls } from "./request-window";
import { RequestsPanel } from "./requests-panel";

const AutoBuildForm = lazy(async () => {
  await installPrismGlobal();
  return import("./auto-build-form").then((module) => ({ default: module.AutoBuildForm }));
});

export function AutoBuildDialogContent(props: AutoBuildButtonProps & { onClose?: () => void }) {
  const { t } = props;
  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0, gap: 0 }}>
      <Header variant="narrow">
        <div style={{ flex: "1" }} />
        <AutoBuildHelp t={t} />
      </Header>
      <div style={{ flex: "1", minHeight: 0 }}>
        <AutoBuildPanels {...props} />
      </div>
    </div>
  );
}

function AutoBuildPanels(props: AutoBuildButtonProps & { onClose?: () => void }) {
  const {
    completed,
    supervisor,
    error,
    enabled,
    paused,
    t,
    configuration,
    reviewRequests = [],
    requestErrors = [],
    onAnswerRequest,
    onOpenRequestChat,
    onOpenSession,
    onStop,
    onClose,
  } = props;
  const failed = (!completed && supervisor?.status === "failed") || Boolean(error);
  const [selectedPanel, setPanel] = useState<string>();
  const panel = selectedPanel ?? (enabled || paused || failed ? "activity" : "configuration");
  if (props.disabled && !configuration) return <p style={{ padding: "var(--pstdio-space-xl)" }}>Loading Auto Build…</p>;
  if (panel === "configuration" && configuration) {
    return (
      <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
        <Suspense fallback={<p style={{ padding: "var(--pstdio-space-xl)" }}>Loading Auto Build…</p>}>
          <AutoBuildForm {...configuration} onClose={() => onClose?.()} t={t} />
        </Suspense>
      </div>
    );
  }
  if (panel === "requests") {
    return (
      <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0, gap: 0 }}>
        <div style={{ padding: "var(--pstdio-space-lg)" }}>
          <Button data-size="xs" data-variant="ghost" onClick={() => setPanel("activity")}>
            {t("timeline.autoBuild.back", "Back")}
          </Button>
        </div>
        <ScrollArea style={{ flex: 1, minHeight: 0 }} contentProps={{ style: { padding: "var(--pstdio-space-sm)" } }}>
          <RequestsPanel
            row={{ requests: reviewRequests, requestErrors }}
            heading={false}
            pendingOnly
            onAnswer={async (id, response) => {
              if (!onAnswerRequest) throw new Error("Answering requests is unavailable.");
              return onAnswerRequest(id, response);
            }}
            onOpenChat={async (id) => {
              if (!onOpenRequestChat) throw new Error("Opening a session is unavailable.");
              const result = await onOpenRequestChat(id);
              onClose?.();
              return result;
            }}
          />
        </ScrollArea>
        {props.requestPage && props.onRequestPage ? (
          <RequestWindowControls
            result={props.requestPage}
            offset={props.requestPage.offset}
            move={props.onRequestPage}
            loading={props.requestLoading}
          />
        ) : null}
      </div>
    );
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      <AutoBuildActivityContent
        {...props}
        failed={failed}
        onStop={() => void onStop().then((saved) => saved && onClose?.())}
        onOpenSession={async (session) => {
          await onOpenSession(session);
          onClose?.();
        }}
        onConfigure={() => setPanel("configuration")}
        onOpenRequests={() => setPanel("requests")}
      />
    </div>
  );
}
