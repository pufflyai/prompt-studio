import { createScriptedTerminalBridge } from "@pstdio/ui/terminal";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { createWorkbench, type WorkbenchCoreContributionContext, type WorkbenchLayout } from "../model";
import {
  createWorkbenchTerminalModule,
  openWorkbenchTerminal,
  WORKBENCH_TERMINAL_OPEN_COMMAND_ID,
} from "../shell/terminal/terminal-module";

const notesWidgetId = "host-terminal-story.notes";
const launcherWidgetId = "host-terminal-story.launcher";
const createHostTerminalModule = () => ({
  id: "host-terminal-story",
  activate(ctx: WorkbenchCoreContributionContext) {
    const scriptedTerminal = createScriptedTerminalBridge({
      initial: [{ data: "workbench host terminal (scripted)\r\n$ " }],
    });
    ctx.terminal.setSessionOpener((request) => scriptedTerminal.openSession(request));
    const terminalDisposables = createWorkbenchTerminalModule().activate(ctx);
    const launcherView = ctx.views.registerView({
      id: launcherWidgetId,
      title: "Terminal launcher",
      body: {
        kind: "react",
        render: ({ workbench }) => (
          <div
            className="dashboard-stack"
            style={{
              gap: "var(--pstdio-space-xl)",
              height: "100%",
              padding: "var(--pstdio-space-2xl)",
              backgroundColor: "var(--ui-background)",
            }}
          >
            <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-md)" }}>
              <p className="dashboard-label-heading" style={{ fontWeight: 600 }}>
                Host terminals
              </p>
              <p style={{ color: "var(--ui-muted-foreground)" }}>
                Each open creates a separate terminal resource and a new tab in the Secondary panel.
              </p>
            </div>
            <SdkButton
              onClick={() => void workbench.commands.executeCommand(WORKBENCH_TERMINAL_OPEN_COMMAND_ID)}
              style={{ alignSelf: "flex-start" }}
            >
              Open another terminal
            </SdkButton>
            <p className="dashboard-text-caption" style={{ color: "var(--ui-muted-foreground)", fontWeight: 400 }}>
              You can also use the + menu in the Secondary panel.
            </p>
          </div>
        ),
      },
    });
    const launcherPlacement = ctx.shellPlacements.registerPlacement({
      id: launcherWidgetId,
      item: {
        kind: "view",
        presence: "fixed",
        view: {
          kind: "view",
          id: launcherWidgetId,
        },
      },
      region: "main",
    });
    const notesView = ctx.views.registerView({
      id: notesWidgetId,
      title: "notes.md",
      body: {
        kind: "react",
        render: () => (
          <div
            style={{
              height: "100%",
              width: "100%",
              padding: "var(--pstdio-space-xl)",
              backgroundColor: "var(--ui-background)",
              color: "var(--ui-foreground)",
            }}
          >
            <p className="dashboard-label-small" style={{ fontWeight: 500 }}>
              notes.md
            </p>
            <p
              className="dashboard-text-small"
              style={{ marginTop: "var(--pstdio-space-lg)", fontWeight: 400, color: "var(--ui-muted-foreground)" }}
            >
              build: ready
              <br />
              owner: workbench
            </p>
          </div>
        ),
      },
    });
    const notesPlacement = ctx.shellPlacements.registerPlacement({
      id: notesWidgetId,
      item: {
        kind: "view",
        presence: "closed",
        view: {
          kind: "view",
          id: notesWidgetId,
        },
      },
      region: "secondary",
    });
    return [
      ...(terminalDisposables ? [terminalDisposables].flat() : []),
      launcherView,
      launcherPlacement,
      notesView,
      notesPlacement,
    ];
  },
});
const setupHostTerminalWorkbench = (layoutPersistence?: {
  getLayout: (scope?: string) => WorkbenchLayout | undefined;
  setLayout: (layout: WorkbenchLayout, scope?: string) => void;
}) => {
  const workbench = createWorkbench({ layoutPersistence });
  workbench.registerModule(createHostTerminalModule());
  return workbench;
};
export const createHostTerminalWorkbench = () => {
  const workbench = setupHostTerminalWorkbench();
  openWorkbenchTerminal(workbench);
  workbench.shellPlacements.openPlacement({ placementId: notesWidgetId });
  return workbench;
};
