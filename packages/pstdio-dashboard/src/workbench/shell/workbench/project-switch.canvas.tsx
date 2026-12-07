import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useState } from "react";
import { createWorkbench, type WorkbenchCore } from "../../model";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { WorkbenchThemeProvider } from "../theme/workbench-theme-provider";
import { Workbench } from "./workbench";

const projects = [
  { id: "project-a", name: "Project A" },
  { id: "project-b", name: "Project B" },
];
const ProjectName = (props: { workbench: WorkbenchCore }) => {
  const { workbench } = props;
  const projectId = useWorkbenchStore(workbench.pages.store, (state) => state.projectId);
  const project = projects.find((entry) => entry.id === projectId);
  return <p style={{ padding: "var(--pstdio-space-xl)" }}>{project?.name} content</p>;
};
// The Side view keeps the same ID in every project, so only the project switch can reset its state.
const ProjectNotes = () => {
  const [count, setCount] = useState(0);
  return (
    <div style={{ padding: "var(--pstdio-space-xl)" }}>
      <SdkButton data-size="sm" onClick={() => setCount((value) => value + 1)}>
        Notes edited {count} times
      </SdkButton>
    </div>
  );
};
const createProjectSwitchWorkbench = () => {
  const page = { kind: "page", extensionId: "example", id: "home" } as const;
  const workbench = createWorkbench({ initialSidePanelMode: "attached", defaultPage: page });
  workbench.modes.registerMode({ id: "project", activate() {} });
  workbench.views.registerView({
    id: "home",
    title: "Home",
    body: { kind: "react", render: () => <ProjectName workbench={workbench} /> },
  });
  workbench.views.registerView({
    id: "notes",
    title: "Notes",
    body: { kind: "react", render: () => <ProjectNotes /> },
  });
  workbench.views.registerView({
    id: "branch",
    title: "Branch",
    body: {
      kind: "react",
      render: () => <p className="dashboard-label-body">main</p>,
    },
  });
  workbench.statusBar.registerItem({ id: "branch.status-bar-item", viewId: "branch", slot: "leading" });
  workbench.modePlacements.registerPlacement({
    id: "notes",
    ref: { kind: "placement", extensionId: "example", id: "notes" },
    modeId: "project",
    region: "side",
    item: { kind: "view", view: { kind: "view", id: "notes" }, presence: "open" },
  });
  workbench.pages.registerPage({
    id: "home",
    ref: page,
    title: "Home",
    path: "home",
    modeId: "project",
    main: { kind: "view", view: { kind: "view", id: "home" }, cardinality: "one" },
    slots: [],
  });
  workbench.pageLocations.switchProject(projects[0].id);
  return workbench;
};
const ProjectSwitchStory = (props: { workbench: WorkbenchCore }) => {
  const { workbench } = props;
  return (
    <WorkbenchThemeProvider>
      <div className="dashboard-stack" style={{ height: "100dvh", minHeight: 0, width: "100%" }}>
        <div className="dashboard-row" style={{ gap: "var(--pstdio-space-lg)", padding: "var(--pstdio-space-lg)" }}>
          {projects.map((project) => (
            <SdkButton
              key={project.id}
              data-size="sm"
              onClick={() => workbench.pageLocations.switchProject(project.id)}
            >
              Open {project.name}
            </SdkButton>
          ))}
        </div>
        <div style={{ flex: "1", minHeight: 0, minWidth: 0 }}>
          <Workbench workbench={workbench} />
        </div>
      </div>
    </WorkbenchThemeProvider>
  );
};
const meta = {
  title: "UI V1/Product/Workbench/Project switch",
  component: ProjectSwitchStory,
  description:
    "A project switch keeps the workbench shell mounted. Only views that belong to the project start fresh: open the Notes view, edit it, then open the other project.",
  fullscreen: true,
} satisfies CanvasMeta<typeof ProjectSwitchStory>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const KeepsShellMounted: Story = {
  id: "pstdio-workbench-guides-project-switch--keeps-shell-mounted",
  args: { workbench: createProjectSwitchWorkbench() },
};
