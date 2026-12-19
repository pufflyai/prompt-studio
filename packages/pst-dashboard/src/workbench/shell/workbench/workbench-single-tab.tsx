import { Flex } from "@chakra-ui/react";
import { type ReactNode, useLayoutEffect } from "react";
import type { WorkbenchCore, WorkbenchPanelRegion } from "../../model";
import { workbenchSingleTabContextKey } from "../../model/workbench-built-ins";
import { WorkbenchCommandPaletteHost } from "../command-palette/command-palette-host";
import type { CommandParamFieldRenderer } from "../command-palette/command-params-dialog";
import { WorkbenchKeybindingDispatcher } from "../keybindings/workbench-keybinding-dispatcher";
import { RegionScrollArea } from "../region/region-scroll-area";
import { WorkbenchWidgetHost } from "../region/widget-host";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { workbenchBackgrounds } from "../theme/workbench-theme-background";
import { WorkbenchThemeScope } from "../theme/workbench-theme-scope";
import { WorkbenchOverlayLayer } from "./overlay-layer";
import { WorkbenchStatusBar } from "./workbench-panels";

interface WorkbenchSingleTabProps {
  workbench: WorkbenchCore;
  titleBar?: ReactNode;
  renderParamField?: CommandParamFieldRenderer;
  region: WorkbenchPanelRegion;
  widgetId?: string;
  fallback?: ReactNode;
}

export const WorkbenchSingleTab = (props: WorkbenchSingleTabProps) => {
  const { workbench, titleBar, renderParamField, region, widgetId, fallback } = props;
  const placement = useWorkbenchStore(workbench.layout.store, ({ layout }) =>
    layout.regions[region].widgets.find((tab) => tab.widgetId === widgetId),
  );
  const headerViewId = useWorkbenchStore(workbench.views.store, () =>
    placement?.viewId ? workbench.views.getView(placement.viewId)?.header?.viewId : undefined,
  );
  useLayoutEffect(() => {
    // A detached window cannot display resources opened outside its restored tab.
    const scope = workbench.context.createScope(workbenchSingleTabContextKey);
    scope.set(workbenchSingleTabContextKey, true);
    return () => scope.dispose();
  }, [workbench]);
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
        <WorkbenchStatusBar workbench={workbench} systemOnly leftInset="0" />
        <WorkbenchCommandPaletteHost workbench={workbench} renderParamField={renderParamField} />
        <WorkbenchKeybindingDispatcher workbench={workbench} />
      </Flex>
    </WorkbenchThemeScope>
  );
};
