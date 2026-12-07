import type { CanvasMeta } from "@pstdio/canvas";
import { AlertMessage } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Input as SdkInput } from "@ui-sdk/react/input";
import { useState } from "react";
import { toActionBarSnapshot } from "../../extension-host/contributions/action-bar-snapshot";
import { createWorkbench } from "../../model";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { WorkbenchThemeProvider } from "../theme/workbench-theme-provider";
import { WorkbenchActionBar } from "./action-bar";
import { ActionBarMenuButton } from "./action-bar-menu";

export default {
  title: "UI V1/Product/Workbench/Views/Action bar",
  description:
    "Drag tools and menu buttons by their surface to the insertion line. Dock the bar on any edge and use Alt plus the arrow keys along that edge to reorder a focused tool. Clicking still selects a tool or opens its menu.",
} satisfies CanvasMeta;

export const ToolsAndDocumentMenu = () => {
  const [fixture] = useState(() => {
    const workbench = createWorkbench();
    workbench.pageLocations.setProject("preview");
    let selected = "move";
    workbench.views.registerView({ id: "tools", title: "Tools", body: { kind: "react", render: () => null } });
    workbench.commands.registerCommand(
      { id: "preview.editor.command.tool", label: "Select tool" },
      {
        execute: (args) => {
          selected = String((args as { tool: string }).tool);
          workbench.views.refreshView("tools");
        },
      },
    );
    return {
      workbench,
      lifetime: new AbortController().signal,
      load: async () =>
        toActionBarSnapshot(
          {
            items: [
              ...[
                { id: "move", label: "Move tool", icon: "Move" },
                { id: "text", label: "Text tool", icon: "Type" },
              ].map((tool) => ({
                ...tool,
                selected: selected === tool.id,
                action: {
                  kind: "command",
                  target: { command: { kind: "command", id: "tool" }, params: { tool: tool.id } },
                },
              })),
              {
                id: "document",
                label: "Document actions",
                icon: "Ellipsis",
                items: [
                  {
                    id: "undo",
                    label: "Undo",
                    disabled: true,
                    action: { kind: "command", target: { command: { kind: "command", id: "tool" } } },
                  },
                  {
                    id: "move",
                    label: "Choose Move tool",
                    action: {
                      kind: "command",
                      target: { command: { kind: "command", id: "tool" }, params: { tool: "move" } },
                    },
                  },
                ],
              },
            ],
          },
          "preview.editor",
          "preview",
        ),
    };
  });
  const edge = useWorkbenchStore(
    fixture.workbench.layout.store,
    () => fixture.workbench.shell.getArrangement().activity,
  );
  const horizontal = edge === "top" || edge === "bottom";
  return (
    <WorkbenchThemeProvider>
      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)", height: "100%" }}>
        <div className="dashboard-row" style={{ gap: "var(--ui-spacing)" }}>
          {(["left", "top", "right", "bottom"] as const).map((position) => (
            <SdkButton
              key={position}
              onClick={() => fixture.workbench.shell.repositionPanel("activity", position)}
              data-size="xs"
              data-variant={edge === position ? "subtle" : "ghost"}
            >
              Dock {position}
            </SdkButton>
          ))}
        </div>
        <div
          style={{
            display: "flex",
            flexDirection: horizontal ? "column" : "row",
            gap: "var(--pstdio-space-lg)",
            alignItems: "stretch",
            flex: "1",
            minHeight: "calc(var(--ui-spacing) * 80)",
          }}
        >
          <div
            style={{
              order: edge === "right" || edge === "bottom" ? "1" : "0",
              flexShrink: "0",
              width: horizontal ? "100%" : "calc(var(--ui-spacing) * 14)",
              height: horizontal ? "calc(var(--ui-spacing) * 14)" : "100%",
              backgroundColor: "var(--ui-muted)",
            }}
          >
            <WorkbenchActionBar
              ownerId="preview-tools"
              lifetime={fixture.lifetime}
              render={{
                workbench: fixture.workbench,
                panel: { id: "tools", title: "Tools", region: "activity", rendererId: "tools" },
                instance: { instanceId: "tools", panelId: "tools", closable: false },
                refresh() {},
              }}
              viewId="tools"
              title="Tools"
              projectId="preview"
              extensionId="preview.editor"
              load={fixture.load}
            />
          </div>
          <div
            className="dashboard-stack"
            style={{ gap: "var(--ui-spacing)", padding: "var(--pstdio-space-xl)", flex: "1" }}
          >
            <p className="dashboard-label-body" style={{ fontWeight: 500 }}>
              Document
            </p>
            <SdkInput aria-label="Document title" defaultValue="The Great Wave" />
          </div>
        </div>
      </div>
    </WorkbenchThemeProvider>
  );
};

export const DeviceExport = () => {
  const [workbench] = useState(() => createWorkbench());
  const [outcome, setOutcome] = useState("saved");
  const [status, setStatus] = useState("");
  const run = async () => setStatus(outcome);
  return (
    <WorkbenchThemeProvider>
      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)", padding: "var(--pstdio-space-xl)" }}>
        <div className="dashboard-row" style={{ gap: "var(--ui-spacing)" }}>
          {["saved", "cancelled", "failed", "initiated"].map((value) => (
            <SdkButton
              key={value}
              onClick={() => setOutcome(value)}
              data-size="xs"
              data-variant={outcome === value ? "subtle" : "ghost"}
            >
              {value}
            </SdkButton>
          ))}
        </div>
        <div style={{ display: "flex", alignItems: "start", gap: "var(--ui-spacing)" }}>
          <ActionBarMenuButton
            item={{
              id: "document",
              label: "Document actions",
              icon: "Ellipsis",
              items: [],
              includeResourceActions: true,
            }}
            workbench={workbench}
            horizontal={false}
            tabIndex={0}
            onFocus={() => {}}
            available={() => true}
            run={() => {}}
            resourceActions={[{ key: "export", label: "Export SVG", onClick: run }]}
          />
          <div className="dashboard-stack" style={{ gap: "var(--ui-spacing)", flex: "1" }}>
            <p className="dashboard-label-body" style={{ fontWeight: 500 }}>
              Great Wave
            </p>
            {status === "failed" ? (
              <AlertMessage
                compact
                status="error"
                title="Could not export SVG"
                onClose={() => setStatus("")}
                endElement={
                  <SdkButton data-size="xs" onClick={() => void run()}>
                    Retry
                  </SdkButton>
                }
              >
                Check available space and folder permissions, then try again.
              </AlertMessage>
            ) : (
              <p role="status">
                {
                  (
                    { saved: "SVG saved", cancelled: "Export cancelled", initiated: "Download started" } as Record<
                      string,
                      string
                    >
                  )[status]
                }
              </p>
            )}
          </div>
        </div>
      </div>
    </WorkbenchThemeProvider>
  );
};
