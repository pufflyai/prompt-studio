import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useState } from "react";
import { createWorkbench, getWorkbenchRenderers } from "../../model";
import { WorkbenchThemeProvider } from "../../shell/theme/workbench-theme-provider";
import { WorkbenchKanbanView } from "./kanban-view";

const DeferredMove = (props: { viewMode?: "board" | "list" }) => {
  const { viewMode = "board" } = props;
  const [pending, setPending] = useState<Array<(success: boolean) => void>>([]);
  const [fixture] = useState(() => {
    const workbench = createWorkbench();
    const renderers = getWorkbenchRenderers(workbench);
    let rows = [{ id: "task", title: "Review ticket filters", attributes: { status: "backlog" } }];
    renderers.registerKanbanRenderer({
      id: "deferred-move",
      title: "Tasks",
      attributes: [
        {
          id: "status",
          label: "Status",
          groupable: true,
          displayable: true,
          editable: true,
          type: {
            kind: "enum",
            options: [
              { value: "backlog", label: "Backlog" },
              { value: "ready", label: "Ready" },
              { value: "done", label: "Done" },
            ],
          },
        },
      ],
      defaultSettings: { viewMode, columnGrouping: "status", rowGrouping: "none", displayProperties: ["status"] },
      executeQuery: () => rows,
      getBoardColumnConfig: () => ({ canCreate: false }),
      onAttributeChange: (rowId, attributeId, value) =>
        new Promise<void>((resolve, reject) => {
          const finish = (success: boolean) => {
            if (success) {
              rows = rows.map((row) =>
                row.id === rowId ? { ...row, attributes: { ...row.attributes, [attributeId]: value } } : row,
              );
              resolve();
            } else reject(new Error("Status save failed"));
          };
          setPending((current) => [...current, finish]);
        }),
    });
    return { workbench, contribution: renderers.getKanbanRenderer("deferred-move")! };
  });
  const finish = (success: boolean) => {
    pending[0]?.(success);
    setPending((current) => current.slice(1));
  };
  return (
    <WorkbenchThemeProvider>
      <div className="dashboard-stack" style={{ gap: "var(--ui-spacing)", height: "var(--pstdio-space-3xl)" }}>
        <div className="dashboard-row" style={{ gap: "var(--ui-spacing)" }}>
          <SdkButton onClick={() => finish(true)}>Finish save</SdkButton>
          <SdkButton onClick={() => finish(false)}>Reject save</SdkButton>
          <p>{pending.length} saves pending</p>
        </div>
        <div style={{ flex: "1", minHeight: 0 }}>
          <WorkbenchKanbanView
            workbench={fixture.workbench}
            contribution={fixture.contribution}
            placement={{ instanceId: "deferred-move", panelId: "deferred-move", closable: false }}
          />
        </div>
      </div>
    </WorkbenchThemeProvider>
  );
};
const meta: CanvasMeta = { title: "UI V1/Product/Workbench/Views/Kanban/Move preview" };
export default meta;
export const MoveBeforeSave: CanvasFrame = {
  id: "renderers-kanban-move-preview--move-before-save",
  description: "Moving a card updates both column counts immediately. Changes stay visible through a refresh.",
  render: () => <DeferredMove />,
};
export const RestoreAfterFailure: CanvasFrame = {
  id: "renderers-kanban-move-preview--restore-after-failure",
  render: () => <DeferredMove />,
};
export const PropertyBeforeSave: CanvasFrame = {
  id: "renderers-kanban-move-preview--property-before-save",
  render: () => <DeferredMove />,
};
export const PropertyFailure: CanvasFrame = {
  id: "renderers-kanban-move-preview--property-failure",
  render: () => <DeferredMove />,
};
export const ListPropertyBeforeSave: CanvasFrame = {
  id: "renderers-kanban-move-preview--list-property-before-save",
  render: () => <DeferredMove viewMode="list" />,
};
export const LaterPropertySurvivesFailure: CanvasFrame = {
  id: "renderers-kanban-move-preview--later-property-survives-failure",
  render: () => <DeferredMove />,
};
