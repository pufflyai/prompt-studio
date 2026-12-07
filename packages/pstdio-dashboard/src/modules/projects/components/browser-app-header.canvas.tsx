import type { CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { getWriter } from "@/lib/sync/collections";
import { selectDashboardProject } from "@/shared/app/project-context";
import { createWorkbench } from "../../../workbench/model";
import { WorkbenchThemeProvider } from "../../../workbench/shell/theme/workbench-theme-provider";
import { Workbench } from "../../../workbench/shell/workbench/workbench";
import { createHeadersModule } from "../../headers/module";
import { ProjectStoryFixture } from "../data/project-story-fixture";
import { createProjectsModule } from "../module";
import { BrowserAppHeader } from "./browser-app-header";

export default {
  title: "UI V1/Product/Projects/Web app header",
  description:
    "Project selection and panel controls stay above all workbench panels, matching the desktop shell. Page history and breadcrumbs stay with Main.",
  fullscreen: true,
} satisfies CanvasMeta;

export const AppAndPageHeaders = () => {
  const [workbench] = useState(() => {
    const page = { kind: "page", extensionId: "preview", id: "project" } as const;
    const workbench = createWorkbench({ defaultPage: page });
    workbench.modes.registerMode({ id: "project", activate() {} });
    workbench.views.registerView({
      id: "overview",
      title: "Overview",
      body: { kind: "react", render: () => <p style={{ padding: "var(--pstdio-space-xl)" }}>Project overview</p> },
    });
    workbench.pages.registerPage({
      id: "project",
      ref: page,
      title: "Overview",
      path: "project",
      modeId: "project",
      main: { kind: "view", view: { kind: "view", id: "overview" }, cardinality: "one" },
      slots: [],
    });
    getWriter("projects")?.truncateAndWrite([{ id: "project", name: "Project" }]);
    workbench.registerModule(createProjectsModule({ initialProjectId: "project" }));
    workbench.registerModule(createHeadersModule());
    selectDashboardProject(workbench, { id: "project", name: "Project" });
    workbench.pageLocations.setProject("project");
    workbench.pageLocations.navigate({ kind: "page", page });
    return workbench;
  });
  return (
    <ProjectStoryFixture>
      <WorkbenchThemeProvider>
        <div style={{ height: "100dvh" }}>
          <Workbench
            workbench={workbench}
            panelControlsPlacement="host"
            keepTitleBarInFullscreen
            titleBar={<BrowserAppHeader workbench={workbench} />}
          />
        </div>
      </WorkbenchThemeProvider>
    </ProjectStoryFixture>
  );
};
