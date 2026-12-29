import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useEffect, useState } from "react";
import { getDashboardAccountStatusQuery } from "@/lib/scoped-queries";
import { getCollection, getWriter } from "@/lib/sync/collections";
import { ProjectStoryFixture } from "@/modules/projects/data/project-story-fixture";
import { createProjectsModule } from "@/modules/projects/module";
import { dashboardCommandIds } from "@/shared/app/commands";
import { selectDashboardProject } from "@/shared/app/project-context";
import { readSettings, receiveSettings } from "@/shared/settings/synced-settings";
import { createWorkbench } from "@/workbench/public/index";
import { WorkbenchOverlayLayer } from "@/workbench/public/react";

interface SearchOverlayStoryProps {
  overlay: "Projects";
  projectCount?: number;
  withTeam?: boolean;
}
const SearchOverlayStory = (props: SearchOverlayStoryProps) => {
  const { overlay, projectCount = 8, withTeam = false } = props;
  const [workbench] = useState(() => createWorkbench());
  useEffect(() => {
    const previousSettings = readSettings();
    const previousProjects = Array.from(getCollection("projects").state.values());
    if (overlay === "Projects") {
      getWriter("projects")?.truncateAndWrite(
        Array.from({ length: projectCount }, (_, index) => ({
          id: `preview-project-${index}`,
          name: `Project ${index + 1}`,
          created_at: "2026-10-16T09:00:00.000Z",
        })),
      );
    }
    const account = getDashboardAccountStatusQuery();
    const previousAccount = account.getSnapshot().data;
    if (withTeam && previousAccount) {
      account.accept({
        ...previousAccount,
        teamAccounts: [{ accountId: "studio", name: "Studio Team", role: "owner", features: { relay: true } }],
        teamProjectOwners: { "preview-project-0": "studio" },
      });
    }
    receiveSettings({
      teams_enabled: withTeam,
      managed_extensions_enabled: false,
    });
    const projects = workbench.registerModule(createProjectsModule());
    selectDashboardProject(workbench, { id: "preview-search-overlays", name: "Prompt Studio" });
    const command = dashboardCommandIds.openProjects;
    void workbench.commands.executeCommand(command);
    return () => {
      projects.dispose();
      if (withTeam && previousAccount) account.accept(previousAccount);
      if (overlay === "Projects") getWriter("projects")?.truncateAndWrite(previousProjects);
      if (previousSettings) receiveSettings(previousSettings);
      else getWriter("settings")?.remove("global");
    };
  }, [overlay, projectCount, withTeam, workbench]);
  return <WorkbenchOverlayLayer workbench={workbench} />;
};
const meta = {
  title: "Product/Commands/Search overlays",
  component: SearchOverlayStory,
  decorators: [
    (Story) => {
      // The sandboxed preview has no persistent storage.
      if (window.origin === "null") Object.defineProperty(window, "localStorage", { value: undefined });
      return (
        <ProjectStoryFixture>
          <Story />
        </ProjectStoryFixture>
      );
    },
  ],
  description: "Search overlays use the shared dialog close position to center the control beside the search field.",
  fullscreen: true,
} satisfies CanvasMeta<typeof SearchOverlayStory>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const Projects: Story = {
  id: "dashboard-search-overlays--projects",
  args: { overlay: "Projects" },
};

export const NoProjects: Story = {
  id: "dashboard-search-overlays--no-projects",
  args: { overlay: "Projects", projectCount: 0 },
};
export const SmallProjectList: Story = {
  id: "dashboard-search-overlays--small-project-list",
  args: { overlay: "Projects", projectCount: 7 },
};
export const OneProject: Story = {
  id: "dashboard-search-overlays--one-project",
  args: { overlay: "Projects", projectCount: 1 },
};
export const FilterProjects: Story = {
  id: "dashboard-search-overlays--filter-projects",
  args: { overlay: "Projects", projectCount: 8 },
};
export const TeamProjects: Story = {
  id: "dashboard-search-overlays--team-projects",
  args: { overlay: "Projects", projectCount: 4, withTeam: true },
  description: "Switch from Personal to Studio Team in the footer to find Project 1.",
};
