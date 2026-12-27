import { HStack, IconButton } from "@chakra-ui/react";
import { PANEL_HEADER_CONTROL_SIZE, Tooltip } from "@pstdio/ui";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { WorkbenchCore, WorkbenchShellOpenRegion } from "../../model";
import { resolveArrangement } from "../../model/registries/layout/panel-positions";
import { WorkbenchShortcutHint } from "../keybindings/shortcut-hint";
import { WorkbenchIcon } from "../shared/icon";
import { usePanelPolicy } from "../shared/use-panel-policy";
import { usePanelSelection, useWorkbenchStore } from "../shared/use-workbench-store";
import { useWorkbenchRegionContent } from "./use-workbench-region-content";

/** The panels beside Main that have something to show here, open or closed. */
export const useWorkbenchPanels = (workbench: WorkbenchCore) => {
  const saved = useWorkbenchStore(workbench.layout.store, (state) => state.layout.arrangement);
  const arrangement = resolveArrangement(saved);
  const sidenav = usePanelPolicy(workbench, "sidenav");
  const secondary = usePanelPolicy(workbench, "secondary");
  const side = usePanelPolicy(workbench, "side");
  const hasNavigation = useWorkbenchRegionContent(workbench, "sidenav");
  const addable = usePanelSelection(
    workbench,
    () => ({
      side: workbench.composition.panelsFor("side").addable.length > 0,
      secondary: workbench.composition.panelsFor("secondary").addable.length > 0,
    }),
    "composition",
  );
  const hasSide = useWorkbenchRegionContent(workbench, "side") || addable.side;
  const hasBottom = useWorkbenchRegionContent(workbench, "secondary") || addable.secondary;
  const panels = [
    {
      region: "sidenav",
      openLabel: "showSidenav",
      closeLabel: "hideSidenav",
      icon: "ListTree",
      policy: sidenav,
      provided: hasNavigation,
    },
    {
      region: "secondary",
      openLabel: "showBottomPanel",
      closeLabel: "hideBottomPanel",
      icon: arrangement.secondary === "top" ? "PanelTop" : "PanelBottom",
      policy: secondary,
      provided: hasBottom,
    },
    {
      region: "side",
      openLabel: "showSidePanel",
      closeLabel: "hideSidePanel",
      icon: arrangement.side === "left" ? "PanelLeft" : "PanelRight",
      policy: side,
      provided: hasSide,
    },
  ] as const;
  return panels
    .filter(({ policy, provided }) => provided && policy.provided)
    .map((panel) => ({ ...panel, position: arrangement[panel.region] }));
};

export const useWorkbenchPanelToggles = (workbench: WorkbenchCore) =>
  useWorkbenchPanels(workbench).filter(({ policy }) => (policy.open ? policy.canClose : policy.canOpen));

/** Shared host controls. Desktop hosts mount these beside their project tabs. */
export const WorkbenchPanelToggles = (props: {
  workbench: WorkbenchCore;
  regions?: readonly WorkbenchShellOpenRegion[];
}) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench, regions } = props;
  const panels = useWorkbenchPanelToggles(workbench).filter(({ region }) => !regions || regions.includes(region));
  if (!panels.length) return null;
  return (
    <HStack
      role="group"
      aria-label={
        regions?.length === 1 && regions[0] === "sidenav" ? translate("sidenavControls") : translate("panelControls")
      }
      gap="2xs"
      flexShrink={0}
    >
      {panels.map(({ region, openLabel, closeLabel, icon, policy, position }) => {
        const action = translate(policy.open ? closeLabel : openLabel);
        const commandId = region === "sidenav" ? "workbench.toggleSideBar" : `workbench.keyboard.toggle.${region}`;
        return (
          <Tooltip
            key={region}
            content={
              <WorkbenchShortcutHint workbench={workbench} action={{ kind: "command", commandId }}>
                {action}
              </WorkbenchShortcutHint>
            }
          >
            <IconButton
              size={PANEL_HEADER_CONTROL_SIZE}
              variant="ghost"
              aria-label={action}
              aria-pressed={policy.canToggle ? policy.open : undefined}
              onClick={() => workbench.shell.setRegionOpen(region as WorkbenchShellOpenRegion, !policy.open)}
            >
              <WorkbenchIcon
                name={icon}
                size={14}
                layerStyle={region === "sidenav" && position === "right" ? "mirroredIcon" : undefined}
              />
            </IconButton>
          </Tooltip>
        );
      })}
    </HStack>
  );
};
