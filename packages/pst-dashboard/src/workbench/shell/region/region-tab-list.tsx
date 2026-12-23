import { Tabs } from "@chakra-ui/react";
import { reorderShift } from "@pstdio/ui";
import type { WorkbenchCore, WorkbenchPanelRegion, WorkbenchWidgetPlacement } from "../../model";
import { numberedTargetShortcut } from "../keybindings/numbered-target-shortcut";
import { useKeyboardTabs } from "../keybindings/use-keyboard-tabs";
import { useTabDrag } from "./tab-drag-context";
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
  const { activeId, drop, activeTitle } = useTabDrag();
  const from = placements.findIndex((entry) => entry.widgetId === activeId);
  const target = placements.findIndex((entry) => entry.widgetId === drop?.widgetId);
  const slot = target < 0 ? Infinity : target + Number(drop?.edge === "after");
  const showPlaceholder =
    drop && drop.region === panelRegion && !drop.panelPosition && (from < 0 || slot < from || slot > from + 1);
  const numbers = new Map(tabs.map((tab) => [tab.id, tab.number]));
  return (
    <Tabs.List h="full" minH="0" w="full" alignItems="center" gap="2xs" justifyContent="flex-start">
      {placements.map((placement, index) => (
        <WorkbenchRegionTab
          key={placement.widgetId}
          workbench={workbench}
          placement={placement}
          placeholder={showPlaceholder && index === target ? drop.edge : undefined}
          placeholderTitle={activeTitle}
          shift={drop ? reorderShift(index, from < 0 ? Infinity : from, slot) : 0}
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
    </Tabs.List>
  );
};
