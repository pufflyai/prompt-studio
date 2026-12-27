import { Flex } from "@chakra-ui/react";
import { createPortal } from "react-dom";
import type { WorkbenchCore, WorkbenchPanelRegion } from "../model";
import { useControlSlot } from "../shell/header/control-slot";
import { useSingleHeader } from "../shell/header/use-single-header";
import { WorkbenchPanelMenuButton } from "../shell/panel-menu/panel-menu-button";
import { type PanelMenuEntry, resolvePanelMenuEntries } from "../shell/panel-menu/panel-menu-entries";
import { useWorkbenchPanelMenus, type WorkbenchPanelMenuView } from "../shell/panel-menu/use-panel-menu";
import { usePanelMenuContent } from "../shell/panel-menu/use-panel-menu-content";

interface Props {
  workbench: WorkbenchCore;
  panel: WorkbenchPanelRegion;
}

const Companion = ({
  workbench,
  panel,
  entry,
  view,
  inRow,
}: Props & { entry: PanelMenuEntry; view: WorkbenchPanelMenuView; inRow: boolean }) => {
  const visible = usePanelMenuContent(workbench, entry.placement);
  if (!visible) return null;
  return <WorkbenchPanelMenuButton workbench={workbench} panel={panel} entry={entry} view={view} inRow={inRow} />;
};

// Application-owned activity and resources and pre-existing installed companions
// follow the active page, even when its header is hidden.
export const PageCompanions = ({ workbench, panel }: Props) => {
  const views = useWorkbenchPanelMenus(workbench, panel);
  const entries = resolvePanelMenuEntries(workbench, panel);
  const slot = useControlSlot(`companions:${panel}`);
  // The header that names the page is above the page, so a menu needs no room for it.
  const inPageHeader = useSingleHeader(workbench) && panel === "main";
  const companions = entries.map((entry) => {
    const view = views.find((view) => view.region === entry.region);
    if (!view) return null;
    return (
      <Companion
        key={entry.id}
        entry={entry}
        workbench={workbench}
        panel={panel}
        view={view}
        inRow={Boolean(slot) && !inPageHeader}
      />
    );
  });
  // A view with its own row of controls takes these in, so they need no row of their own.
  if (slot) return createPortal(companions, slot);
  return (
    <Flex
      data-view-companions={panel}
      css={{ "&:empty": { display: "none" } }}
      align="center"
      gap="1"
      px="2"
      flexShrink="0"
    >
      {companions}
    </Flex>
  );
};
