import { Box, Button, Center, Flex } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { EmptyState, WindowTitleBar } from "@pstdio/ui";
import { useState } from "react";
import { getWriter } from "@/lib/sync/collections";
import { selectDashboardProject } from "@/shared/app/project-context";
import { DashboardWorkbenchView } from "@/shared/workbench/dashboard-workbench-view";
import { createWorkbench } from "@/workbench/public/index";
import { WorkbenchThemeProvider } from "@/workbench/public/react";
import { ProjectStoryFixture } from "../data/project-story-fixture";
import { AppHeader } from "./app-header";
import { ProjectRecoveryMessage } from "./desktop-project-recovery";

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
    workbench.modes.registerMode({ id: "project", panels: ["main", "secondary"], activate() {} });
    workbench.views.registerView({ id: "project", title: "Project", body: { kind: "react", render: () => "Project" } });
    workbench.views.registerView({ id: "output", title: "Output", body: { kind: "react", render: () => "Ready" } });
    workbench.pages.registerPage({
      id: "project",
      ref: page,
      path: "project",
      modeId: "project",
      view: { kind: "view", id: "project" },
    });
    // Main fullscreen is available only when there is another panel to cover.
    workbench.modePlacements.registerPlacement({
      id: "output",
      ref: { kind: "placement", extensionId: "preview", id: "output" },
      modeId: "project",
      region: "secondary",
      item: { kind: "view", view: { kind: "view", id: "output" }, presence: "open" },
    });
    selectDashboardProject(workbench, { id: "project", name: "Project" });
    workbench.pageLocations.switchProject("project");
    workbench.pageLocations.navigate({ kind: "page", page });
    return workbench;
  });
  const [opened, setOpened] = useState(false);
  return (
    <ProjectStoryFixture>
      <WorkbenchThemeProvider>
        <Box h="100dvh" css={{ "--pstdio-title-bar-area-width": "calc(100% - 140px)" }}>
          <DashboardWorkbenchView
            workbench={workbench}
            panelControlsPlacement="host"
            storage={undefined}
            titleBar={<AppHeader workbench={workbench} platform="linux" onOpenWindow={async () => setOpened(true)} />}
          />
          {opened && <Box role="status">Project opened in a new window</Box>}
        </Box>
      </WorkbenchThemeProvider>
    </ProjectStoryFixture>
  );
};
const meta = {
  title: "Product/Projects/Desktop header",
  component: WindowControlsOverlayStory,
  fullscreen: true,
} satisfies CanvasMeta<typeof WindowControlsOverlayStory>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const WindowControlsOverlay: Story = {
  name: "Window controls overlay",
  description:
    "Use the compact breadcrumb controls. Right-click the project for Open in new window or Project settings.",
  render: () => <WindowControlsOverlayStory />,
};

const ProjectRecoveryPreview = () => {
  const [project, setProject] = useState("lab");
  const [failed, setFailed] = useState(true);
  return (
    <Flex direction="column" h="100dvh" minW="0" bg="bg">
      <WindowTitleBar platform="darwin">
        <Button size="xs" variant="ghost" onClick={() => setProject("notes")}>
          Switch project
        </Button>
      </WindowTitleBar>
      {project === "lab" && failed ? (
        <ProjectRecoveryMessage canSwitch retry={() => setFailed(false)} />
      ) : (
        <Center flex="1" p="md">
          <EmptyState title={project === "lab" ? "Lab" : "Notes"} />
        </Center>
      )}
    </Flex>
  );
};

export const ProjectRecovery: Story = {
  name: "Project recovery",
  render: () => <ProjectRecoveryPreview />,
};
