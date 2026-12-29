import { Box, Button, HStack, Icon, Stack, Text } from "@chakra-ui/react";
import { EmptyState, ListRow, ScopedMenu as Menu, Portal, ScrollArea, SearchModalContent } from "@pstdio/ui";
import { ChevronDown, Cloud, Folder, Plus, Search, Settings } from "lucide-react";
import { type KeyboardEvent, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { useCollectionSelection } from "@/lib/sync/use-collection-selection";
import { dashboardCommandIds } from "@/shared/app/commands";
import { dashboardSelectedProjectIdContextKey } from "@/shared/app/project-context";
import { useProjectNameOperations } from "@/shared/projects/project-name-operations";
import { useTeamsEnabled } from "@/shared/settings/synced-settings";
import type { WorkbenchPanelRenderInput } from "@/workbench/public/react";
import { useWorkbenchStore, WORKBENCH_SETTINGS_OPEN_COMMAND_ID } from "@/workbench/public/react";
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
  listId?: string;
  selectedProjectId: string | undefined;
  searchTerm: string;
  cloudState: (projectId: string) => ProjectCloudState;
  onSelectProject: (project: DashboardProject) => void;
}

const projectOptionId = (listId: string, projectId: string) => `${listId}-${projectId}`;

export const ProjectPickerRows = (props: ProjectPickerRowsProps) => {
  const { projects, listId, selectedProjectId, searchTerm, cloudState, onSelectProject } = props;
  const { t } = useTranslation("projects");

  if (projects.length === 0 && searchTerm.trim().length > 0) {
    return (
      <Box px="sm" py="sm">
        <Text textStyle="paragraph/S/regular" color="fg.muted">
          {t("list.noSearchResults")}
        </Text>
      </Box>
    );
  }

  if (projects.length === 0) {
    return (
      <Box px="sm" py="md">
        <EmptyState title={t("list.noProjectsYet")} description={t("list.noProjectsDescription")} />
      </Box>
    );
  }

  return (
    <Stack gap="0" id={listId} role="listbox" aria-label={t("opening.back")}>
      {projects.map((project) => {
        const state = cloudState(project.id);
        const location = projectLocationKey(project.folderPath, state);
        return (
          <ListRow
            key={project.id}
            variant="full-width"
            id={listId ? projectOptionId(listId, project.id) : project.id}
            tabIndex={listId ? -1 : undefined}
            label={project.name}
            description={location.key === "path" ? location.path : t(location.key, { path: location.path })}
            icon={<Icon as={state.cloud ? Cloud : Folder} boxSize="16px" />}
            isSelected={project.id === selectedProjectId}
            onActivate={() => onSelectProject(project)}
          />
        );
      })}
    </Stack>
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
  const listId = useId();
  const [searchTerm, setSearchTerm] = useState("");
  const [highlightedProjectId, setHighlightedProjectId] = useState<string>();
  const teamsEnabled = useTeamsEnabled();
  const [pickedTeamId, setSelectedTeamId] = useProjectPickerAccount(input.instance.pageContext);
  const selectedTeamId = teamsEnabled ? pickedTeamId : undefined;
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
        if (!teamsEnabled) return true;
        const accountId = catalog.teamProjectOwners[id] ?? catalog.teamProjects[id];
        if (selectedTeamId) return accountId === selectedTeamId;
        return !accountId || !teamIds.has(accountId);
      });
  const visibleCatalog = teamUnavailable ? undefined : catalog.data;
  const deletion = useLocalProjectDeletion();
  const allProjects = mergeCloudProjectCatalog(localProjects, visibleCatalog).filter(({ id }) => !deletion.hidden(id));
  const projects = filterProjects(allProjects, searchTerm, dashboardDataVersion);
  const highlightedIndex = projects.findIndex((project) => project.id === highlightedProjectId);
  const highlightedProject = projects[highlightedIndex];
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

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key === "Enter" && highlightedProject) {
      event.preventDefault();
      handleSelectProject(highlightedProject);
      return;
    }
    if (projects.length === 0 || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
    event.preventDefault();
    const index = event.key === "ArrowDown" ? highlightedIndex + 1 : Math.max(highlightedIndex, 0) - 1;
    const project = projects[(index + projects.length) % projects.length]!;
    setHighlightedProjectId(project.id);
    event.currentTarget.ownerDocument.getElementById(projectOptionId(listId, project.id))?.scrollIntoView({
      block: "nearest",
    });
  };

  const showAccounts = teamsEnabled && (catalog.teamAccounts.length > 0 || teamUnavailable);
  const accountLabel = teamUnavailable ? "Unavailable" : (team?.name ?? "Personal");
  const characters = Array.from(accountLabel);
  const handleCreateProject = () => {
    void input.workbench.commands.executeCommand(
      dashboardCommandIds.createProject,
      selectedTeamId && { teamAccountId: selectedTeamId },
    );
  };

  return (
    <SearchModalContent
      showCloseButton={input.instance.closable}
      closeButtonLabel="Close Projects"
      searchValue={searchTerm}
      searchPlaceholder={t("list.searchPlaceholder")}
      searchIcon={<Search size={14} />}
      searchAutoFocus
      searchInputProps={{
        role: "combobox",
        "aria-autocomplete": "list",
        "aria-expanded": projects.length > 0,
        "aria-controls": projects.length > 0 ? listId : undefined,
        "aria-activedescendant": highlightedProject ? projectOptionId(listId, highlightedProject.id) : undefined,
      }}
      footerStart={
        <HStack gap="xs" flexWrap="wrap">
          {!selectedProjectId && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void input.workbench.commands.executeCommand(WORKBENCH_SETTINGS_OPEN_COMMAND_ID)}
            >
              <Icon as={Settings} />
              {t("list.settings")}
            </Button>
          )}
          {showAccounts && (
            <Menu.Root positioning={{ placement: "top-start" }}>
              <Menu.Trigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  maxW="full"
                  h="auto"
                  minH="8"
                  aria-label={`Cloud account, ${accountLabel}`}
                >
                  <Text as="span" whiteSpace="normal" overflowWrap="anywhere" title={accountLabel}>
                    {characters.length > 32
                      ? `${characters.slice(0, 17).join("")}…${characters.slice(-13).join("")}`
                      : accountLabel}
                  </Text>
                  <Icon as={ChevronDown} />
                </Button>
              </Menu.Trigger>
              <Portal>
                <Menu.Positioner>
                  <Menu.Content maxH="var(--available-height)" p="0">
                    <ScrollArea
                      flex="1"
                      minH="0"
                      viewportProps={{ overscrollBehavior: "contain", tabIndex: -1 }}
                      contentProps={{ p: "2xs" }}
                    >
                      <Menu.RadioItemGroup
                        value={selectedTeamId ? `team:${selectedTeamId}` : "personal"}
                        onValueChange={({ value }) => {
                          setSelectedTeamId(value === "personal" ? undefined : value.slice("team:".length));
                          setHighlightedProjectId(undefined);
                        }}
                      >
                        <Menu.RadioItem value="personal">
                          Personal
                          <Menu.ItemIndicator />
                        </Menu.RadioItem>
                        {catalog.teamAccounts.map(({ accountId, name }) => (
                          <Menu.RadioItem key={accountId} value={`team:${accountId}`}>
                            <Menu.ItemText whiteSpace="normal" overflowWrap="anywhere">
                              {name}
                            </Menu.ItemText>
                            <Menu.ItemIndicator />
                          </Menu.RadioItem>
                        ))}
                      </Menu.RadioItemGroup>
                    </ScrollArea>
                  </Menu.Content>
                </Menu.Positioner>
              </Portal>
            </Menu.Root>
          )}
        </HStack>
      }
      footerEnd={
        <Button variant="outline" size="sm" onClick={handleCreateProject} disabled={!canCreateProject}>
          <Icon as={Plus} />
          {t("list.createProject")}
        </Button>
      }
      scrollAreaProps={{ maxH: "24rem", viewportProps: { overscrollBehavior: "contain" }, p: "0", gap: "0" }}
      onSearchChange={(term) => {
        setSearchTerm(term);
        setHighlightedProjectId(undefined);
      }}
      onSearchKeyDown={handleSearchKeyDown}
    >
      {teamUnavailable ? (
        <Text role="status" px="sm" py="md" textStyle="paragraph/S/regular" color="fg.muted">
          This team is unavailable.
        </Text>
      ) : (
        <ProjectPickerRows
          projects={projects}
          listId={listId}
          selectedProjectId={highlightedProject?.id ?? selectedProjectId}
          searchTerm={searchTerm}
          cloudState={cloudState}
          onSelectProject={handleSelectProject}
        />
      )}
    </SearchModalContent>
  );
};
