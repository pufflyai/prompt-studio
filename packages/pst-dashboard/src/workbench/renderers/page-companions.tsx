import { Flex } from "@chakra-ui/react";
import type { WorkbenchCore, WorkbenchPanelRegion } from "../model";
import { WorkbenchPanelMenuButton } from "../shell/panel-menu/panel-menu-button";
import { type PanelMenuEntry, resolvePanelMenuEntries } from "../shell/panel-menu/panel-menu-entries";
import { useWorkbenchPanelMenus, type WorkbenchPanelMenuView } from "../shell/panel-menu/use-panel-menu";
import { usePanelMenuContent } from "../shell/panel-menu/use-panel-menu-content";
import { PageLocation } from "./page-location";

interface Props {
  workbench: WorkbenchCore;
  panel: WorkbenchPanelRegion;
}

const Companion = ({
  workbench,
  panel,
  entry,
  view,
}: Props & { entry: PanelMenuEntry; view: WorkbenchPanelMenuView }) => {
  const visible = usePanelMenuContent(workbench, entry.placement);
  return visible ? <WorkbenchPanelMenuButton workbench={workbench} panel={panel} entry={entry} view={view} /> : null;
};

// Application-owned activity and resources and pre-existing installed companions
// follow the active page, even when its header is hidden.
export const PageCompanions = ({ workbench, panel }: Props) => {
  const views = useWorkbenchPanelMenus(workbench, panel);
  const entries = resolvePanelMenuEntries(workbench, panel);
  return (
    <Flex
      data-view-companions={panel}
      css={{ "&:empty": { display: "none" } }}
      align="center"
      gap="1"
      px="2"
      flexShrink="0"
    >
      {panel === "main" && <PageLocation workbench={workbench} />}
      {entries.map((entry) => {
        const view = views.find((view) => view.region === entry.region);
        return view ? <Companion key={entry.id} entry={entry} workbench={workbench} panel={panel} view={view} /> : null;
      })}
    </Flex>
  );
};
