import { Box, Flex } from "@chakra-ui/react";
import { UiScopeActivity } from "@pstdio/ui";
import type { WorkbenchCore, WorkbenchRegion } from "../../model";
import { projectReturnLabel } from "../../model/controllers/page-location/mode-navigation-shortcuts";
import { inAppMode } from "../../model/controllers/page-location/page-location-modes";
import { NavigationReturnRow } from "../shared/navigation-return-row";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { useRetainedViewPlacements } from "./use-retained-view-placements";
import { WorkbenchWidgetHost } from "./widget-host";

export const useModeChrome = (workbench: WorkbenchCore, region: WorkbenchRegion) =>
  useWorkbenchStore(workbench.modes.store, (state) => {
    const mode = state.activeModeId ? state.modes[state.activeModeId] : undefined;
    if (region !== "nav" && region !== "sidenav" && region !== "activity" && region !== "status") return undefined;
    return mode?.chrome?.[region];
  });

/** An app's own sidebar replaces the project's, so the host keeps the way back above it. */
const ProjectReturnRow = (props: { workbench: WorkbenchCore }) => {
  const { workbench } = props;
  const inApp = useWorkbenchStore(workbench.pages.store, inAppMode);
  if (!inApp) return null;
  return (
    <NavigationReturnRow
      id="workbench.navigation.project"
      label={projectReturnLabel(workbench)}
      onActivate={() => workbench.pageLocations.navigateToProject()}
    />
  );
};

export const ModeChromeView = (props: { workbench: WorkbenchCore; viewId?: string; region: WorkbenchRegion }) => {
  const { workbench, viewId, region } = props;
  const placements = useRetainedViewPlacements(
    workbench,
    viewId ? [{ widgetId: viewId, contributionId: viewId, viewId, closable: false }] : [],
  );
  return (
    <Flex direction="column" h="full" w="full" minH="0" display={viewId ? "flex" : "none"}>
      {viewId && region === "sidenav" && <ProjectReturnRow workbench={workbench} />}
      <Box flex="1" minH="0" position="relative">
        {placements.map((placement) => (
          <Box
            key={placement.widgetId}
            position="absolute"
            inset="0"
            display={placement.viewId === viewId ? "flex" : "none"}
            inert={placement.viewId !== viewId}
          >
            <UiScopeActivity active={placement.viewId === viewId}>
              <WorkbenchWidgetHost
                workbench={workbench}
                region={region}
                placement={placement}
                visible={placement.viewId === viewId}
              />
            </UiScopeActivity>
          </Box>
        ))}
      </Box>
    </Flex>
  );
};
