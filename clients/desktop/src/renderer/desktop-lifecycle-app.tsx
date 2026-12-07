import { EmptyState, LogoLoader, ProgressButton, resolveIconComponent, ScrollArea, WindowTitleBar } from "@pstdio/ui";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { DesktopState } from "../lifecycle/lifecycle-machine";
import { CopyStartupDiagnosticsButton } from "./copy-startup-diagnostics-button";
import {
  createDesktopRecoveryFeedback,
  type DesktopRecoveryAction,
  observeDesktopStartupState,
} from "./desktop-recovery-feedback";
import { DesktopStartingState } from "./desktop-starting-state";
import "./desktop-lifecycle.css";

interface DesktopLifecycleActions {
  copyDiagnostics: () => Promise<void>;
  openLogs: () => Promise<void>;
  quitApp: () => Promise<void>;
  retryRuntime: () => Promise<void>;
}

interface DesktopLifecycleViewProps {
  actions?: DesktopLifecycleActions;
  state: DesktopState;
  platform?: string;
}

const desktopActions: DesktopLifecycleActions = {
  copyDiagnostics: () => window.promptStudioDesktop.copyDiagnostics(),
  openLogs: () => window.promptStudioDesktop.openLogs(),
  quitApp: () => window.promptStudioDesktop.quitApp(),
  retryRuntime: () => window.promptStudioDesktop.retryRuntime(),
};

const RecoveryIcon = resolveIconComponent("circle-alert");

const useDesktopState = (initialState: DesktopState) => {
  const [state, setState] = useState(initialState);
  useEffect(() => observeDesktopStartupState(window.promptStudioDesktop, setState), []);
  return state;
};

const recoveryErrors = {
  retry: "The retry could not start. Try again.",
  open_logs: "Prompt Studio could not open the logs.",
  quit: "The quit request could not be confirmed.",
} satisfies Record<DesktopRecoveryAction, string>;

const RecoveryState = (props: {
  actions: DesktopLifecycleActions;
  state: Extract<DesktopState, { kind: "recovery" }>;
}) => {
  const { actions, state } = props;
  const availableActions = new Set(state.error.actions);
  const [feedback] = useState(createDesktopRecoveryFeedback);
  const statuses = useSyncExternalStore(feedback.subscribe, feedback.snapshot, feedback.snapshot);
  const run = (action: DesktopRecoveryAction, execute: () => Promise<void>) => {
    void feedback.run(action, execute);
  };
  return (
    <ScrollArea style={{ width: "100%", maxHeight: "100%" }} viewportProps={{ style: { maxHeight: "100%" } }}>
      <EmptyState
        role="alert"
        title="Prompt Studio needs attention"
        description={state.error.message}
        icon={RecoveryIcon && <RecoveryIcon className="desktop-recovery-error" aria-hidden="true" />}
      >
        <div className="desktop-recovery-actions">
          {availableActions.has("retry") && (
            <ProgressButton
              aria-label="Retry"
              loadingText="Retrying…"
              loading={statuses.get("retry") === "pending"}
              onClick={() => run("retry", actions.retryRuntime)}
            >
              Retry
            </ProgressButton>
          )}
          {availableActions.has("open_logs") && (
            <ProgressButton
              variant="outline"
              aria-label="Open logs"
              loadingText="Opening logs…"
              loading={statuses.get("open_logs") === "pending"}
              onClick={() => run("open_logs", actions.openLogs)}
            >
              Open logs
            </ProgressButton>
          )}
          <CopyStartupDiagnosticsButton variant="outline" copyDiagnostics={actions.copyDiagnostics} />
          {availableActions.has("quit") && (
            <ProgressButton
              variant="ghost"
              aria-label="Quit"
              loadingText="Quitting…"
              loading={statuses.get("quit") === "pending"}
              onClick={() => run("quit", actions.quitApp)}
            >
              Quit
            </ProgressButton>
          )}
        </div>
        {[...statuses]
          .filter(([, status]) => status === "failed")
          .map(([action]) => (
            <p key={action} role="alert" className="desktop-recovery-error">
              {recoveryErrors[action]}
            </p>
          ))}
      </EmptyState>
    </ScrollArea>
  );
};

const ClosingState = () => {
  return (
    <div className="desktop-lifecycle-closing" role="status" aria-live="polite">
      <LogoLoader />
      <div>
        <h1>Closing Prompt Studio</h1>
        <p>Waiting for the runtime to finish safely.</p>
      </div>
    </div>
  );
};

export const DesktopLifecycleView = (props: DesktopLifecycleViewProps) => {
  const { actions = desktopActions, state, platform = "darwin" } = props;
  // Electron includes covered renderers in native drag hit testing. Only the
  // active surface may contribute a title bar, or it blocks workbench controls.
  // The quit confirmation is a dialog inside the workbench.
  if (state.kind === "workbench" || state.kind === "confirming_active_work") return null;

  return (
    <main className="desktop-lifecycle">
      <WindowTitleBar platform={platform} />
      <div className="desktop-lifecycle-body">
        <div className="desktop-lifecycle-body-inner">
          {state.kind === "starting" && (
            <DesktopStartingState phase={state.phase} copyDiagnostics={actions.copyDiagnostics} />
          )}
          {state.kind === "recovery" && <RecoveryState actions={actions} state={state} />}
          {state.kind === "closing" && <ClosingState />}
        </div>
      </div>
    </main>
  );
};

export const DesktopLifecycleApp = (props: { initialState: DesktopState; platform: string }) => {
  const { initialState, platform } = props;
  const state = useDesktopState(initialState);
  return <DesktopLifecycleView state={state} platform={platform} />;
};
