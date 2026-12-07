import { EmptyState, ListRow, SearchModalContent } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Cloud, Folder, Plus, Search, Settings } from "lucide-react";
import { createElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { useCollectionSelection } from "@/lib/sync/use-collection-selection";
import { dashboardCommandIds } from "@/shared/app/commands";
import { dashboardSelectedProjectIdContextKey } from "@/shared/app/project-context";
import { useProjectNameOperations } from "@/shared/projects/project-name-operations";
import type { WorkbenchPanelRenderInput } from "../../../workbench/model";
import { WORKBENCH_SETTINGS_OPEN_COMMAND_ID } from "../../../workbench/shell/settings/settings-module";
import { useWorkbenchStore } from "../../../workbench/shell/shared/use-workbench-store";
import { type ProjectCloudState, useCloudProjectStates } from "../data/cloud-project-states";
import { useLocalProjectDeletion } from "../data/local-project-deletion";
import { useCloudProjectCatalog } from "../data/project-catalog";
import { createDashboardProjects, type DashboardProject, mergeCloudProjectCatalog } from "../data/project-data";
import { projectLocationKey } from "../data/project-location";

const filterProjects = (projects: DashboardProject[], searchTerm: string, _dataVersion: unknown) => {
  const query = searchTerm.trim().toLowerCase();
  if (!query) return projects;

  return projects.filter((project) => {
    const folderPath = project.folderPath ?? "";
    return project.name.toLowerCase().includes(query) || folderPath.toLowerCase().includes(query);
  });
};

export interface ProjectPickerRowsProps {
  projects: DashboardProject[];
  selectedProjectId: string | undefined;
  searchTerm: string;
  cloudState: (projectId: string) => ProjectCloudState;
  onSelectProject: (project: DashboardProject) => void;
}

export const ProjectPickerRows = (props: ProjectPickerRowsProps) => {
  const { projects, selectedProjectId, searchTerm, cloudState, onSelectProject } = props;
  const { t } = useTranslation("projects");

  if (projects.length === 0 && searchTerm.trim().length > 0) {
    return (
      <div style={{ paddingInline: "var(--pstdio-space-lg)", paddingBlock: "var(--pstdio-space-lg)" }}>
        <p className="dashboard-text-small" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
          {t("list.noSearchResults")}
        </p>
      </div>
    );
  }

  if (projects.length === 0) {
    return (
      <div style={{ paddingInline: "var(--pstdio-space-lg)", paddingBlock: "var(--pstdio-space-xl)" }}>
        <EmptyState title={t("list.noProjectsYet")} description={t("list.noProjectsDescription")} />
      </div>
    );
  }

  return (
    <div className="dashboard-stack" style={{ gap: 0 }}>
      {projects.map((project) => {
        const state = cloudState(project.id);
        const location = projectLocationKey(project.folderPath, state);
        return (
          <ListRow
            key={project.id}
            variant="full-width"
            id={project.id}
            label={project.name}
            description={location.key === "path" ? location.path : t(location.key, { path: location.path })}
            icon={createElement(state.cloud ? Cloud : Folder, {
              "aria-hidden": true,
              style: { width: "16px", height: "16px", flexShrink: 0 },
            })}
            isSelected={project.id === selectedProjectId}
            onActivate={() => onSelectProject(project)}
          />
        );
      })}
    </div>
  );
};

const useProjectPickerAccount = (opening: WorkbenchPanelRenderInput["instance"]["pageContext"]) => {
  const configured = opening?.params?.teamAccountId;
  const [picked, setPicked] = useState<{ opening: typeof opening; accountId?: string }>();
  const initialAccountId = typeof configured === "string" ? configured : undefined;
  const accountId = picked?.opening === opening ? picked?.accountId : initialAccountId;
  return [accountId, (selection?: string) => setPicked({ opening, accountId: selection })] as const;
};

export const ProjectPickerWidget = (props: { input: WorkbenchPanelRenderInput }) => {
  const { input } = props;
  const { t } = useTranslation("projects");
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedTeamId, setSelectedTeamId] = useProjectPickerAccount(input.instance.pageContext);
  const selectedProjectIdValue = useWorkbenchStore(
    input.workbench.context.store,
    (state) => state.values[dashboardSelectedProjectIdContextKey],
  );
  useProjectNameOperations();
  const dashboardDataVersion = useCollectionSelection({ tables: ["projects", "workspaces"] });

  const selectedProjectId = typeof selectedProjectIdValue === "string" ? selectedProjectIdValue : undefined;
  const catalog = useCloudProjectCatalog(selectedTeamId);
  const team = catalog.teamAccounts.find(({ accountId }) => accountId === selectedTeamId);
  const teamUnavailable = Boolean(selectedTeamId && !team);
  const canCreateProject = !selectedTeamId || (team?.role === "owner" && team.features.relay);
  const teamIds = new Set(catalog.teamAccounts.map(({ accountId }) => accountId));
  const localProjects = teamUnavailable
    ? []
    : createDashboardProjects().filter(({ id }) => {
        const accountId = catalog.teamProjectOwners[id] ?? catalog.teamProjects[id];
        if (selectedTeamId) return accountId === selectedTeamId;
        return !accountId || !teamIds.has(accountId);
      });
  const visibleCatalog = teamUnavailable ? undefined : catalog.data;
  const deletion = useLocalProjectDeletion();
  const allProjects = mergeCloudProjectCatalog(localProjects, visibleCatalog).filter(({ id }) => !deletion.hidden(id));
  const showSearch = allProjects.length >= 8;
  const activeSearchTerm = showSearch ? searchTerm : "";
  const projects = filterProjects(allProjects, activeSearchTerm, dashboardDataVersion);
  const cloudState = useCloudProjectStates(
    localProjects.map((project) => project.id),
    visibleCatalog,
  );

  const handleSelectProject = (project: DashboardProject) => {
    const presence = cloudState(project.id).presence;
    void input.workbench.commands.executeCommand(dashboardCommandIds.selectProject, {
      project: { id: project.id, name: project.name },
      cloudCopyChoice: presence === "cloud-only" || presence === "removing",
    });
  };

  const handleCreateProject = () => {
    void input.workbench.commands.executeCommand(
      dashboardCommandIds.createProject,
      selectedTeamId && { teamAccountId: selectedTeamId },
    );
  };

  return (
    <SearchModalContent
      showCloseButton={input.instance.closable}
      onClose={() => input.workbench.overlays.closeOverlay(input.instance.instanceId)}
      closeButtonLabel="Close Projects"
      showSearch={showSearch}
      searchValue={searchTerm}
      searchPlaceholder={t("list.searchPlaceholder")}
      searchIcon={<Search size={14} />}
      searchAutoFocus
      footerStart={
        !selectedProjectId ? (
          <SdkButton
            data-variant="ghost"
            data-size="sm"
            onClick={() => void input.workbench.commands.executeCommand(WORKBENCH_SETTINGS_OPEN_COMMAND_ID)}
          >
            <Settings aria-hidden="true" style={{ width: "1em", height: "1em", flexShrink: 0 }} />
            {t("list.settings")}
          </SdkButton>
        ) : undefined
      }
      footerEnd={
        <SdkButton data-variant="outline" data-size="sm" onClick={handleCreateProject} disabled={!canCreateProject}>
          <Plus aria-hidden="true" style={{ width: "1em", height: "1em", flexShrink: 0 }} />
          {t("list.createProject")}
        </SdkButton>
      }
      scrollAreaProps={{ style: { maxHeight: "24rem" }, viewportProps: { style: { overscrollBehavior: "contain" } } }}
      onSearchChange={setSearchTerm}
    >
      {(catalog.teamAccounts.length > 0 || selectedTeamId !== undefined) && (
        <fieldset
          aria-label="Cloud account"
          className="dashboard-row"
          style={{
            gap: "var(--pstdio-space-md)",
            paddingInline: "var(--pstdio-space-lg)",
            paddingBlock: "var(--pstdio-space-md)",
            flexWrap: "wrap",
          }}
        >
          <SdkButton
            data-size="xs"
            data-variant="ghost"
            aria-pressed={!selectedTeamId}
            onClick={() => setSelectedTeamId(undefined)}
          >
            Personal
          </SdkButton>
          {catalog.teamAccounts.map(({ accountId, name }) => (
            <SdkButton
              key={accountId}
              data-size="xs"
              data-variant="ghost"
              aria-pressed={selectedTeamId === accountId}
              onClick={() => setSelectedTeamId(accountId)}
            >
              {name}
            </SdkButton>
          ))}
        </fieldset>
      )}
      {teamUnavailable ? (
        <p
          role="status"
          className="dashboard-text-small"
          style={{
            paddingInline: "var(--pstdio-space-lg)",
            paddingBlock: "var(--pstdio-space-xl)",
            fontWeight: 400,
            color: "var(--ui-muted-foreground)",
          }}
        >
          This team is unavailable.
        </p>
      ) : (
        <ProjectPickerRows
          projects={projects}
          selectedProjectId={selectedProjectId}
          searchTerm={activeSearchTerm}
          cloudState={cloudState}
          onSelectProject={handleSelectProject}
        />
      )}
    </SearchModalContent>
  );
};
