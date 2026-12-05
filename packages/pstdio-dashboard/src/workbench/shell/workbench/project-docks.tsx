import { Workbench as SdkWorkbench, type WorkbenchDock } from "@pstdio/ui-core/workbench";
import type { ReactNode } from "react";
import type { WorkbenchCore } from "../../model";
import { WorkbenchPanelDropFrame } from "../region/panel-drop-frame";
import { usePanelPolicy } from "../shared/use-panel-policy";
import { useWorkbenchModeRegionSettings } from "../shared/use-workbench-mode-region-settings";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { useWorkbenchArrangement } from "./use-workbench-arrangement";
import { useWorkbenchMainPanels } from "./use-workbench-main-panels";
import { WorkbenchBody } from "./workbench-body";
import { WorkbenchActivityBar } from "./workbench-panels";
import { WorkbenchSecondaryPanel } from "./workbench-secondary-panel";

const hostRegions = { activity: "activity", navigation: "sidenav", side: "side", bottom: "secondary" } as const;

const useProjectDock = (workbench: WorkbenchCore, region: "sidenav" | "side" | "secondary") => {
  const policy = usePanelPolicy(workbench, region);
  const settings = useWorkbenchModeRegionSettings(workbench, region);
  const saved = useWorkbenchStore(workbench.layout.store, (state) => state.layout.regions[region].size);
  const size =
    settings?.size ?? workbench.layout.getRegionSize(region) ?? (region === "secondary" ? { maxPx: 420 } : undefined);
  return {
    size: saved ?? size?.defaultPx,
    minSize: size?.minPx,
    maxSize: size?.maxPx,
    resizable: policy.resizable,
    collapsible: policy.canClose && (settings?.collapsible ?? workbench.layout.getRegionCollapsible(region)),
    onSizeChange: (px: number) => workbench.shell.setRegionSize(region, px),
    onVisibleChange: (open: boolean) => workbench.shell.setRegionOpen(region, open),
    // The host's placement menus and drag targets enforce extension and mode policy.
    policy: { canOpen: policy.canOpen, canClose: policy.canClose, movable: false },
  };
};

interface ProjectDocksProps {
  workbench: WorkbenchCore;
  navigation: ReactNode;
  side: ReactNode;
  hasActivity: boolean;
  showNavigation: boolean;
  navigationOpen: boolean;
  sideProvided: boolean;
  sideAttached: boolean;
  sideFloating: boolean;
  fullscreen: boolean;
  hasNav: boolean;
  panelControls: boolean;
  fullscreenControlsInTitleBar: boolean;
}

export const ProjectDocks = (props: ProjectDocksProps) => {
  const { workbench } = props;
  const arrangement = useWorkbenchArrangement(workbench);
  const navigation = useProjectDock(workbench, "sidenav");
  const side = useProjectDock(workbench, "side");
  const bottom = useProjectDock(workbench, "secondary");
  const { secondaryPanel, hasMainHeader } = useWorkbenchMainPanels(workbench);
  const activity: WorkbenchDock = {
    label: "Activity bar",
    position: arrangement.activity,
    size: 56,
    minSize: 56,
    maxSize: 56,
    collapsible: false,
    resizable: false,
    content: <WorkbenchActivityBar workbench={workbench} />,
  };
  return (
    <SdkWorkbench
      fullscreen={props.fullscreen}
      mode={{
        regionSettings: {
          activity: { movable: false },
          main: { movable: false },
          navigation: navigation.policy,
          side: { ...side.policy, canOpen: side.policy.canOpen && !props.sideFloating },
          bottom: bottom.policy,
        },
      }}
      renderDockBoundary={(region, split) => (
        <WorkbenchPanelDropFrame workbench={workbench} region={hostRegions[region]}>
          {split}
        </WorkbenchPanelDropFrame>
      )}
      main={
        <WorkbenchBody
          workbench={workbench}
          hasNav={props.hasNav}
          hasMainHeader={hasMainHeader}
          panelControls={props.panelControls}
          fullscreenControlsInTitleBar={props.fullscreenControlsInTitleBar}
        />
      }
      activity={props.hasActivity ? activity : undefined}
      navigation={
        props.showNavigation
          ? {
              ...navigation,
              label: "sidenav",
              position: arrangement.sidenav,
              visible: props.navigationOpen,
              content: props.navigation,
            }
          : undefined
      }
      side={
        props.sideProvided
          ? {
              ...side,
              label: "Side Panel",
              position: arrangement.side,
              visible: props.sideAttached,
              bubble: false,
              content: props.side,
            }
          : undefined
      }
      bottom={
        secondaryPanel.has
          ? {
              ...bottom,
              label: "Secondary Panel",
              position: arrangement.secondary,
              visible: !secondaryPanel.collapsed,
              collapsible: bottom.collapsible && secondaryPanel.collapsible,
              content: <WorkbenchSecondaryPanel workbench={workbench} hasSecondaryHeader={secondaryPanel.hasHeader} />,
            }
          : undefined
      }
    />
  );
};
