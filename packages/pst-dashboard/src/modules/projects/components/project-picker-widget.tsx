import { Box, Button, Icon, Stack, Text } from "@chakra-ui/react";
import { useScopedQuery } from "@pstdio/sdk/extensions/react";
import { EmptyState, ListRow, SearchableMenu, SearchModalContent } from "@pstdio/ui";
import { Cloud, Folder, Plus, Search, Settings } from "lucide-react";
import { Fragment, type KeyboardEvent, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { getDashboardAccountStatusQuery } from "@/lib/scoped-queries";
import { useCollectionSelection } from "@/lib/sync/use-collection-selection";
import { type CreateProjectArgs, dashboardCommandIds } from "@/shared/app/commands";
import { dashboardSelectedProjectIdContextKey } from "@/shared/app/project-context";
import { useProjectNameOperations } from "@/shared/projects/project-name-operations";
import { useTeamsEnabled } from "@/shared/settings/synced-settings";
import type { WorkbenchPanelRenderInput } from "@/workbench/public/react";
import { useWorkbenchStore, WORKBENCH_SETTINGS_OPEN_COMMAND_ID } from "@/workbench/public/react";
import { type ProjectCloudState, useCloudProjectStates } from "../data/cloud-project-states";
import { useLocalProjectDeletion } from "../data/local-project-deletion";
import { useCloudProjectCatalog, useTeamProjectCatalogs } from "../data/project-catalog";
import { createDashboardProjects, type DashboardProject, mergeCloudProjectCatalog } from "../data/project-data";
import { projectLocationKey } from "../data/project-location";
import { ownedTeams, type ProjectPlace, projectPlace } from "../data/project-place";
import { placeIcon, usePlaceName } from "./place-names";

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
  /** Names the place of a project. Projects of one place come together, under this heading. */
  heading?: (project: DashboardProject) => string | undefined;
  cloudState: (projectId: string) => ProjectCloudState;
  onSelectProject: (project: DashboardProject) => void;
}

const projectOptionId = (listId: string, projectId: string) => `${listId}-${projectId}`;

export const ProjectPickerRows = (props: ProjectPickerRowsProps) => {
  const { projects, listId, selectedProjectId, searchTerm, heading, cloudState, onSelectProject } = props;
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
      {projects.map((project, index) => {
        const place = heading?.(project);
        const previous = projects[index - 1];
        const startsPlace = place && (!previous || heading?.(previous) !== place);
        const state = cloudState(project.id);
        const location = projectLocationKey(project.folderPath, state);
        const row = (
          <ListRow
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
        return (
          <Fragment key={project.id}>
            {startsPlace && (
              <Text role="presentation" textStyle="label/S/medium" color="fg.muted" px="sm" pt="sm" pb="xs">
                {place}
              </Text>
            )}
            {row}
          </Fragment>
        );
      })}
    </Stack>
  );
};

const readProjects = (_dataVersion: unknown) => createDashboardProjects();

/** Every project of this person. With Teams on, the projects of one place come together. */
const useProjectChoices = (dataVersion: unknown) => {
  const teamsEnabled = useTeamsEnabled();
  const { data: account } = useScopedQuery(getDashboardAccountStatusQuery());
  const personal = useCloudProjectCatalog();
  const teams = teamsEnabled && personal.signedIn ? personal.teamAccounts : [];
  const teamCatalogs = useTeamProjectCatalogs(
    personal.login,
    teams.map(({ accountId }) => accountId),
  );
  const deletion = useLocalProjectDeletion();
  const placeName = usePlaceName(account);
  const catalogs = [...(personal.data ? [personal.data] : []), ...teamCatalogs.map(({ catalog }) => catalog)];
  // One list that cannot be read does not hide the projects of the others.
  const catalog =
    catalogs.length > 0
      ? {
          ...personal.data,
          projects: catalogs.flatMap(({ projects }) => projects),
          deletions: catalogs.flatMap(({ deletions }) => deletions),
        }
      : undefined;
  const projects = mergeCloudProjectCatalog(readProjects(dataVersion), catalog).filter(
    ({ id }) => !deletion.hidden(id),
  );
  const cloudState = useCloudProjectStates(
    projects.map(({ id }) => id),
    catalog,
  );
  if (!teamsEnabled) return { projects, cloudState, places: ["device" as ProjectPlace], placeName };

  const teamOf = new Map(teamCatalogs.flatMap(({ teamId, catalog }) => catalog.projects.map(({ id }) => [id, teamId])));
  const cloudIds = new Set(personal.data?.projects.map(({ id }) => id));
  const placeOf = (id: string): ProjectPlace => {
    const place = projectPlace(account, id);
    if (place !== "device") return place;
    return teamOf.get(id) ?? (cloudIds.has(id) ? "you" : "device");
  };
  const order: ProjectPlace[] = [...teams.map(({ accountId }) => accountId), "you", "device"];
  const rank = (id: string) => order.indexOf(placeOf(id));
  const grouped = new Set(projects.map(({ id }) => placeOf(id))).size > 1;
  // Only the owner adds projects to a team.
  const open = ownedTeams(account).flatMap((team) => (team.features.relay ? [team.accountId] : []));
  return {
    projects: [...projects].sort((left, right) => rank(left.id) - rank(right.id)),
    cloudState,
    heading: grouped ? ({ id }: DashboardProject) => placeName(placeOf(id)) : undefined,
    placeName,
    places: [
      ...(personal.signedIn ? open : []),
      ...(personal.signedIn && account?.features?.relay ? ["you"] : []),
      "device",
    ] as ProjectPlace[],
  };
};

export const ProjectPickerWidget = (props: { input: WorkbenchPanelRenderInput }) => {
  const { input } = props;
  const { t } = useTranslation("projects");
  const listId = useId();
  const [searchTerm, setSearchTerm] = useState("");
  const [highlightedProjectId, setHighlightedProjectId] = useState<string>();
  const selectedProjectIdValue = useWorkbenchStore(
    input.workbench.context.store,
    (state) => state.values[dashboardSelectedProjectIdContextKey],
  );
  useProjectNameOperations();
  const dashboardDataVersion = useCollectionSelection({ tables: ["projects", "workspaces"] });

  const selectedProjectId = typeof selectedProjectIdValue === "string" ? selectedProjectIdValue : undefined;
  const { projects: allProjects, cloudState, heading, places, placeName } = useProjectChoices(dashboardDataVersion);
  const projects = filterProjects(allProjects, searchTerm, dashboardDataVersion);
  const highlightedIndex = projects.findIndex((project) => project.id === highlightedProjectId);
  const highlightedProject = projects[highlightedIndex];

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

  const createProject = (args?: CreateProjectArgs) =>
    void input.workbench.commands.executeCommand(dashboardCommandIds.createProject, args);
  const createIn = (place: ProjectPlace) => {
    if (place === "device") createProject();
    else createProject(place === "you" ? { yourDevices: true } : { teamAccountId: place });
  };
  const createButton = (
    <Button variant="outline" size="sm" onClick={places.length > 1 ? undefined : () => createProject()}>
      <Icon as={Plus} />
      {t("list.createProject")}
    </Button>
  );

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
        !selectedProjectId ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void input.workbench.commands.executeCommand(WORKBENCH_SETTINGS_OPEN_COMMAND_ID)}
          >
            <Icon as={Settings} />
            {t("list.settings")}
          </Button>
        ) : undefined
      }
      footerEnd={
        places.length > 1 ? (
          <SearchableMenu
            trigger={createButton}
            showSearch={false}
            searchPlaceholder=""
            emptyState=""
            items={places.map((place) => ({
              id: place,
              label: placeName(place),
              icon: placeIcon(place),
              onSelect: () => createIn(place),
            }))}
          />
        ) : (
          createButton
        )
      }
      scrollAreaProps={{ maxH: "24rem", viewportProps: { overscrollBehavior: "contain" }, p: "0", gap: "0" }}
      onSearchChange={(term) => {
        setSearchTerm(term);
        setHighlightedProjectId(undefined);
      }}
      onSearchKeyDown={handleSearchKeyDown}
    >
      <ProjectPickerRows
        projects={projects}
        listId={listId}
        selectedProjectId={highlightedProject?.id ?? selectedProjectId}
        searchTerm={searchTerm}
        heading={heading}
        cloudState={cloudState}
        onSelectProject={handleSelectProject}
      />
    </SearchModalContent>
  );
};
