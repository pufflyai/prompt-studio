import { Flex } from "@chakra-ui/react";
import type { ReactNode } from "react";
import type { WorkbenchCore, WorkbenchPanelRegion } from "../../core";
import { WorkbenchCommandPalette } from "../command-palette/command-palette";
import type { CommandParamFieldRenderer } from "../command-palette/command-params-dialog";
import { WorkbenchKeybindingDispatcher } from "../keybindings/workbench-keybinding-dispatcher";
import { RegionScrollArea } from "../region/region-scroll-area";
import { WorkbenchWidgetHost } from "../region/widget-host";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { workbenchBackgrounds } from "../theme/workbench-theme-background";
import { WorkbenchThemeScope } from "../theme/workbench-theme-scope";
import { WorkbenchOverlayLayer } from "./overlay-layer";

interface WorkbenchSingleTabProps {
  workbench: WorkbenchCore;
  titleBar?: ReactNode;
  region: WorkbenchPanelRegion;
  widgetId?: string;
  fallback?: ReactNode;
  renderParamField?: CommandParamFieldRenderer;
}

export const WorkbenchSingleTab = (props: WorkbenchSingleTabProps) => {
  const { workbench, titleBar, region, widgetId, fallback, renderParamField } = props;
  const placement = useWorkbenchStore(workbench.layout.store, ({ layout }) =>
    layout.regions[region].widgets.find((tab) => tab.widgetId === widgetId),
  );
  const headerViewId = useWorkbenchStore(workbench.views.store, () =>
    placement?.viewId ? workbench.views.getView(placement.viewId)?.header?.viewId : undefined,
  );
  const paletteOpen = useWorkbenchStore(workbench.commandPalette.store, (state) => state.open);
  const paletteInitialQuery = useWorkbenchStore(workbench.commandPalette.store, (state) => state.initialQuery);
  return (
    <WorkbenchThemeScope h="full" w="full" minH="0" minW="0">
      <Flex direction="column" h="full" minH="0" bg={workbenchBackgrounds.main} color="fg">
        {titleBar}
        {placement && headerViewId && (
          <Flex minW="0" flexShrink="0">
            <WorkbenchWidgetHost
              workbench={workbench}
              placement={placement}
              viewId={headerViewId}
              region={region}
              visible
            />
          </Flex>
        )}
        <Flex as="main" flex="1" minH="0" minW="0" position="relative">
          {placement ? (
            <RegionScrollArea>
              <WorkbenchWidgetHost
                workbench={workbench}
                placement={placement}
                region={region}
                visible
                placementOpen
                placementSelected
              />
            </RegionScrollArea>
          ) : (
            fallback
          )}
          <WorkbenchOverlayLayer workbench={workbench} />
        </Flex>
        <WorkbenchCommandPalette
          workbench={workbench}
          open={paletteOpen}
          initialQuery={paletteInitialQuery}
          renderParamField={renderParamField}
          onClose={() => workbench.commandPalette.close()}
        />
        <WorkbenchKeybindingDispatcher workbench={workbench} />
      </Flex>
    </WorkbenchThemeScope>
  );
};
