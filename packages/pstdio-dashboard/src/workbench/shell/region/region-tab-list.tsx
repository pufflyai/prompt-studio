import { TabsList } from "@ui-sdk/react/tabs";
import type { WorkbenchCore, WorkbenchPanelRegion, WorkbenchWidgetPlacement } from "../../model";
import { numberedTargetShortcut } from "../keybindings/numbered-target-shortcut";
import { useKeyboardTabs } from "../keybindings/use-keyboard-tabs";
import { tabDragDestinations } from "./tab-drag-destinations";
import { WorkbenchRegionTab } from "./workbench-region-tab";

interface RegionTabListProps {
  activeWidgetId?: string;
  disabled: boolean;
  panelRegion?: WorkbenchPanelRegion;
  placements: WorkbenchWidgetPlacement[];
  workbench: WorkbenchCore;
}
export const RegionTabList = (props: RegionTabListProps) => {
  const { activeWidgetId, disabled, panelRegion, placements, workbench } = props;
  const { keyboard, tabs } = useKeyboardTabs(workbench);
  const numbers = new Map(tabs.map((tab) => [tab.id, tab.number]));
  return (
    <TabsList aria-label={panelRegion ?? "Open tabs"} data-size="sm">
      {placements.map((placement, index) => (
        <WorkbenchRegionTab
          key={placement.widgetId}
          workbench={workbench}
          placement={placement}
          shortcut={numberedTargetShortcut(keyboard, numbers.get(placement.widgetId))}
          keyboardSelected={keyboard.active && keyboard.selectedId === placement.widgetId}
          activeWidgetId={activeWidgetId}
          disabled={disabled}
          region={panelRegion}
          sortable={Boolean(panelRegion && tabDragDestinations(workbench, placement.widgetId).length)}
          previousWidgetId={placements[index - 1]?.widgetId}
          nextWidgetId={placements[index + 1]?.widgetId}
        />
      ))}
    </TabsList>
  );
};
