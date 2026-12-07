import { Button as SdkButton } from "@ui-sdk/react/button";
import {
  createWorkbench,
  type WorkbenchPanelRenderInput,
  workbenchCommandPaletteMenuPath,
  workbenchTopHeaderTrailingMenuPath,
} from "../../../model";

const panelId = "host.command-guide";
const placeholderViewId = "host.command-guide.placeholder";
const openCommandId = "host.open-command-guide";
const closeCommandId = "host.close-command-guide";
const panelOpenContextKey = "host.commandGuideOpen";
const CommandPlaceholder = (props: { input: WorkbenchPanelRenderInput }) => {
  const { input } = props;
  return (
    <div
      className="dashboard-stack"
      style={{
        gap: "var(--pstdio-space-lg)",
        height: "100%",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: "var(--ui-background)",
      }}
    >
      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-md)", textAlign: "center" }}>
        <p className="dashboard-label-heading" style={{ fontWeight: 600 }}>
          Nothing is open
        </p>
        <p style={{ color: "var(--ui-muted-foreground)" }}>Run the command to open a panel in Main.</p>
      </div>
      <SdkButton onClick={() => void input.workbench.commands.executeCommand(openCommandId)}>
        Open command panel
      </SdkButton>
    </div>
  );
};
export const createCommandWorkbench = () => {
  const workbench = createWorkbench();
  workbench.registerModule({
    id: "host.command-guide",
    activate(ctx) {
      ctx.views.registerView({
        id: panelId,
        title: "Command guide",
        body: {
          kind: "react",
          render: ({ instance }) => (
            <div
              className="dashboard-stack"
              style={{
                gap: "var(--pstdio-space-lg)",
                height: "100%",
                padding: "var(--pstdio-space-2xl)",
                backgroundColor: "var(--ui-background)",
              }}
            >
              <p className="dashboard-label-heading" style={{ fontWeight: 600 }}>
                {instance.title}
              </p>
              <p style={{ color: "var(--ui-muted-foreground)" }}>
                The placeholder ran a command that opened this panel.
              </p>
            </div>
          ),
        },
      });
      ctx.shellPlacements.registerPlacement({
        id: panelId,
        item: {
          kind: "view",
          presence: "closed",
          view: {
            kind: "view",
            id: panelId,
          },
        },
        region: "main",
      });
      ctx.views.registerView({
        id: placeholderViewId,
        title: "Command guide",
        body: { kind: "react", render: (input) => <CommandPlaceholder input={input} /> },
      });
      ctx.placeholders.registerPlaceholder({
        id: "host.command-guide.placeholder",
        viewId: placeholderViewId,
        region: "main",
      });
      ctx.commands.registerCommand(
        {
          id: openCommandId,
          label: "Open command panel",
          category: "Onboarding",
          icon: "Plus",
        },
        {
          execute: () => ctx.navigation.openPanel({ panel: { kind: "shell-placement", id: panelId } }),
        },
      );
      ctx.commands.registerCommand(
        {
          id: closeCommandId,
          label: "Close command panel",
          category: "Onboarding",
          icon: "X",
        },
        {
          execute: () => {
            const placement = ctx.layout
              .getLayout()
              .regions.main.widgets.find((candidate) => candidate.viewId === panelId);
            if (placement?.placementIdentity?.kind === "shell") {
              ctx.shellPlacements.closePlacement(placement.placementIdentity);
            }
          },
          isEnabled: () => ctx.context.get(panelOpenContextKey) === true,
        },
      );
      ctx.layout.registerMenuItem(workbenchTopHeaderTrailingMenuPath, {
        commandId: closeCommandId,
        group: "primary",
      });
      // The command palette is a menu path like any other menu. Registering an
      // item makes the command searchable by its label and category.
      ctx.layout.registerMenuItem(workbenchCommandPaletteMenuPath, { commandId: openCommandId, order: 10 });
      ctx.layout.registerMenuItem(workbenchCommandPaletteMenuPath, { commandId: closeCommandId, order: 11 });
      const unsubscribe = ctx.layout.store.subscribeSelector(
        (state) => state.layout.regions.main.widgets.some((widget) => widget.viewId === panelId),
        (open) => ctx.context.set(panelOpenContextKey, open),
        { fireImmediately: true },
      );
      return { dispose: unsubscribe };
    },
  });
  return workbench;
};
