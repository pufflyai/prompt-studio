import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { EmptyState, WindowTabs, WindowTitleBar } from "@pstdio/ui";
import { useState } from "react";
import { getWriter } from "@/lib/sync/collections";
import { selectDashboardProject } from "@/shared/app/project-context";
import { DashboardWorkbenchView } from "@/workbench/integration/dashboard-workbench-view";
import { createWorkbench } from "../../../workbench/model";
import { WorkbenchThemeProvider } from "../../../workbench/shell/theme/workbench-theme-provider";
import { DesktopProjectTabsController } from "../desktop-project-tabs-controller";
import { ProjectRecoveryMessage } from "./desktop-project-recovery";
import { DesktopProjectTabs } from "./desktop-project-tabs";

const ProjectTabsStory = () => {
  const [workbench] = useState(() => {
    const workbench = createWorkbench();
    selectDashboardProject(workbench, { id: "project", name: "Project" });
    return workbench;
  });
  const [controller] = useState(() => new DesktopProjectTabsController([], async () => {}));
  return <DesktopProjectTabs workbench={workbench} controller={controller} platform="darwin" />;
};

const WindowControlsOverlayStory = () => {
  const [workbench] = useState(() => {
    // Canvas frames have an opaque origin and no browser session.
    if (window.origin === "null") Object.defineProperty(window, "localStorage", { value: undefined });
    getWriter("projects")?.truncateAndWrite([{ id: "project", name: "Project" }]);
    const page = { kind: "page", extensionId: "preview", id: "project" } as const;
    const workbench = createWorkbench({ defaultPage: page });
    workbench.presence.register({
      getParticipants: () => [{ id: "editor", label: "Alex" }],
      subscribe: () => () => {},
    });
    workbench.modes.registerMode({ id: "project", activate() {} });
    workbench.views.registerView({ id: "project", title: "Project", body: { kind: "react", render: () => "Project" } });
    workbench.pages.registerPage({
      id: "project",
      ref: page,
      path: "project",
      modeId: "project",
      main: { kind: "view", view: { kind: "view", id: "project" }, cardinality: "one" },
      slots: [],
    });
    selectDashboardProject(workbench, { id: "project", name: "Project" });
    workbench.pageLocations.switchProject("project");
    workbench.pageLocations.navigate({ kind: "page", page });
    return workbench;
  });
  const [controller] = useState(() => new DesktopProjectTabsController(["project"], async () => {}));
  return (
    <WorkbenchThemeProvider>
      <div
        style={
          { height: "100dvh", "--pstdio-title-bar-area-width": "calc(100% - 140px)" } as import("react").CSSProperties
        }
      >
        <DashboardWorkbenchView
          workbench={workbench}
          panelControlsPlacement="host"
          storage={undefined}
          titleBar={
            <DesktopProjectTabs
              workbench={workbench}
              controller={controller}
              platform="linux"
              onOpenWindow={async () => {}}
            />
          }
        />
      </div>
    </WorkbenchThemeProvider>
  );
};
const meta = {
  title: "UI V1/Product/Projects/Tabs",
  component: ProjectTabsStory,
  fullscreen: true,
} satisfies CanvasMeta<typeof ProjectTabsStory>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const OpenProjectHover: Story = {
  id: "dashboard-project-tabs--open-project-hover",
};
export const OpenProjectFocus: Story = {
  id: "dashboard-project-tabs--open-project-focus",
};
export const WindowControlsOverlay: Story = {
  name: "Window controls overlay",
  description: "Open in new window moves the project tab out of its source window.",
  render: () => <WindowControlsOverlayStory />,
};

const ProjectRecoveryPreview = () => {
  const [project, setProject] = useState("lab");
  const [failed, setFailed] = useState(true);
  return (
    <div className="dashboard-stack" style={{ height: "100dvh", minWidth: 0, backgroundColor: "var(--ui-background)" }}>
      <WindowTitleBar platform="darwin">
        <WindowTabs
          aria-label="Project tabs"
          tabs={[
            { id: "lab", label: "Lab", closable: false },
            { id: "notes", label: "Notes", closable: false },
          ]}
          selectedId={project}
          onSelect={setProject}
          onClose={() => {}}
        />
      </WindowTitleBar>
      {project === "lab" && failed ? (
        <ProjectRecoveryMessage canSwitch retry={() => setFailed(false)} />
      ) : (
        <div
          className="dashboard-row"
          style={{ justifyContent: "center", flex: "1", padding: "var(--pstdio-space-xl)" }}
        >
          <EmptyState title={project === "lab" ? "Lab" : "Notes"} />
        </div>
      )}
    </div>
  );
};

export const ProjectRecovery: Story = {
  name: "Project recovery",
  render: () => <ProjectRecoveryPreview />,
};
