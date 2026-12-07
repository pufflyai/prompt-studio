import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useState } from "react";
import { createWorkbench, getWorkbenchRenderers } from "../model";
import { WorkbenchThemeProvider } from "../shell/theme/workbench-theme-provider";
import { WorkbenchControlsView } from "./controls/controls-view";
import { WorkbenchFileRendererView } from "./file/file-renderer-view";
import { WorkbenchKanbanView } from "./kanban/kanban-view";

const ControlsRebinding = () => {
  const [fixture] = useState(() => {
    const workbench = createWorkbench();
    const pending = Promise.withResolvers<void>();
    const renderers = getWorkbenchRenderers(workbench);
    renderers.registerControlsRenderer({
      id: "controls",
      title: "Resource controls",
      executeQuery: async (resource) => {
        if (resource?.id === "second") await pending.promise;
        return {
          params: [{ id: "name", name: "Resource name", type: "text", defaultValue: "" }],
          values: { name: resource?.id ?? "" },
        };
      },
      apply: () => {},
    });
    return { workbench, pending, contribution: renderers.getControlsRenderer("controls")! };
  });
  const [id, setId] = useState("first");
  return (
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)" }}>
      <SdkButton onClick={() => setId("second")}>Select second resource</SdkButton>
      <SdkButton onClick={() => fixture.pending.resolve()}>Finish loading</SdkButton>
      <div style={{ height: "var(--pstdio-space-lg)" }}>
        <WorkbenchControlsView
          workbench={fixture.workbench}
          contribution={fixture.contribution}
          placement={{
            instanceId: "controls",
            panelId: "controls",
            closable: false,
            resource: { type: "document", id },
          }}
        />
      </div>
    </div>
  );
};
const FileContributionReplacement = () => {
  const [fixture] = useState(() => {
    const workbench = createWorkbench();
    const renderers = getWorkbenchRenderers(workbench);
    let registration:
      | {
          dispose(): void;
        }
      | undefined;
    const register = (content: string) => {
      registration?.dispose();
      registration = renderers.registerFileRenderer({
        id: "file",
        title: "File",
        load: () => ({ fileName: "readme.md", content }),
      });
      return renderers.getFileRenderer("file")!;
    };
    return { workbench, renderers, register, contribution: register("Old contribution") };
  });
  const [contribution, setContribution] = useState(fixture.contribution);
  return (
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)" }}>
      <SdkButton onClick={() => setContribution(fixture.register("New contribution"))}>Replace contribution</SdkButton>
      <SdkButton onClick={() => fixture.renderers.refreshFileRenderer("file")}>Refresh file</SdkButton>
      <div style={{ height: "var(--pstdio-space-lg)" }}>
        <WorkbenchFileRendererView workbench={fixture.workbench} contribution={contribution} />
      </div>
    </div>
  );
};
const KanbanViewRefresh = () => {
  const [fixture] = useState(() => {
    const workbench = createWorkbench();
    const pending = Promise.withResolvers<void>();
    const renderers = getWorkbenchRenderers(workbench);
    let reads = 0;
    renderers.registerKanbanRenderer({
      id: "refresh-board",
      title: "Tasks",
      attributes: [{ id: "title", label: "Title", type: { kind: "string" }, sortable: true }],
      defaultSettings: { viewMode: "list", columnGrouping: "none", rowGrouping: "none", displayProperties: [] },
      executeQuery: async () => {
        reads += 1;
        if (reads === 1) return [{ id: "write", title: "Write docs", attributes: {} }];
        await pending.promise;
        return [{ id: "review", title: "Review docs", attributes: {} }];
      },
    });
    return { workbench, pending, contribution: renderers.getKanbanRenderer("refresh-board")! };
  });
  return (
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)" }}>
      <SdkButton onClick={() => fixture.pending.resolve()}>Finish loading</SdkButton>
      <div style={{ height: "var(--pstdio-space-xl)" }}>
        <WorkbenchKanbanView
          workbench={fixture.workbench}
          contribution={fixture.contribution}
          placement={{ instanceId: "refresh-board", panelId: "refresh-board", closable: false }}
        />
      </div>
    </div>
  );
};
const meta = {
  title: "UI V1/Product/Workbench/Views/Rebinding",
  decorators: [
    (Story) => (
      <WorkbenchThemeProvider>
        <Story />
      </WorkbenchThemeProvider>
    ),
  ],
} satisfies CanvasMeta;
export default meta;
type Story = CanvasFrame;
export const ControlsResourceChange: Story = {
  id: "renderers-rebinding--controls-resource-change",
  render: () => <ControlsRebinding />,
};
export const FileContributionChange: Story = {
  id: "renderers-rebinding--file-contribution-change",
  render: () => <FileContributionReplacement />,
};
export const KanbanViewChange: Story = {
  id: "renderers-rebinding--kanban-view-change",
  render: () => <KanbanViewRefresh />,
};
