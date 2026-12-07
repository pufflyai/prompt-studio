import { PANEL_HEADER_CONTROL_SIZE, Tooltip, useUiPortalContainer, useUiScope } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { useEffect, useRef, useState } from "react";
import type { ResourceRef, WorkbenchCompositionAddablePanel, WorkbenchCore, WorkbenchPanelRegion } from "../../model";
import { WorkbenchIcon } from "../shared/icon";
import { openPanelWidget } from "./panel-widget-open";

interface WorkbenchPanelAddMenuProps {
  workbench: WorkbenchCore;
  region: WorkbenchPanelRegion;
  resource?: ResourceRef;
  panels: readonly WorkbenchCompositionAddablePanel[];
}

export const WorkbenchPanelAddMenu = (props: WorkbenchPanelAddMenuProps) => {
  const { panels, region, resource, workbench } = props;
  const container = useUiPortalContainer();
  const active = useUiScope()?.active ?? true;
  const [open, setOpen] = useState(false);
  const pendingOpen = useRef<{
    workbench: WorkbenchCore;
    region: WorkbenchPanelRegion;
    resource?: ResourceRef;
    panelCount: number;
    open: () => void;
  } | null>(null);
  useEffect(() => {
    const pending = pendingOpen.current;
    if (
      pending &&
      (pending.workbench !== workbench ||
        pending.region !== region ||
        pending.resource !== resource ||
        pending.panelCount !== panels.length)
    )
      pendingOpen.current = null;
  }, [workbench, region, resource, panels.length]);
  useEffect(
    () => () => {
      pendingOpen.current = null;
    },
    [],
  );
  const label = "Add panel";
  if (panels.length === 0) return null;

  const openPanel = (panel: WorkbenchCompositionAddablePanel) =>
    openPanelWidget({
      workbench,
      widget: panel.contribution,
      region,
      resource,
      pinned: panel.pinned,
      open: panel.open,
    });

  const trigger = (
    <SdkButton
      data-size={PANEL_HEADER_CONTROL_SIZE}
      data-variant="ghost"
      aria-label={label}
      onClick={panels.length === 1 ? () => openPanel(panels[0]) : undefined}
      data-dashboard-icon-button=""
      style={{ flexShrink: "0" }}
    >
      <WorkbenchIcon name="plus" size={13} />
    </SdkButton>
  );

  if (panels.length === 1) return <Tooltip content={label}>{trigger}</Tooltip>;

  return (
    <Menu
      container={container}
      open={active && open}
      onOpenChange={(next) => {
        if (!active) return;
        if (next) {
          // A second explicit choice must not discard the one whose exit is still animating.
          const pending = pendingOpen.current;
          pendingOpen.current = null;
          pending?.open();
        }
        setOpen(next);
      }}
      onOpenChangeComplete={(next) => {
        if (next) return;
        const pending = pendingOpen.current;
        pendingOpen.current = null;
        // Let the menu finish returning focus before the selected panel requests it.
        pending?.open();
      }}
    >
      <Tooltip content={label} disabled={open && active}>
        <MenuTrigger render={trigger} />
      </Tooltip>
      <MenuContent aria-label={label} side="bottom" align="start" style={{ minWidth: "17.5rem" }}>
        {panels.map((panel) => (
          <MenuItem
            key={panel.contribution.id}
            value={`widget:${panel.contribution.id}`}
            label={panel.contribution.title}
            onSelect={() => {
              pendingOpen.current = {
                workbench,
                region,
                resource,
                panelCount: panels.length,
                open: () => openPanel(panel),
              };
            }}
          >
            {panel.contribution.icon ? <WorkbenchIcon name={panel.contribution.icon} size={14} /> : null}
            {panel.contribution.title}
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
};
