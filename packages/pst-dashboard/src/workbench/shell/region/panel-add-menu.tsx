import { IconButton } from "@chakra-ui/react";
import { ListRow, ScopedMenu as Menu, PANEL_HEADER_CONTROL_SIZE, Portal, Tooltip } from "@pstdio/ui";
import { useEffect, useRef } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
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
  const { t: translate } = useWorkbenchTranslation();
  const { panels, region, resource, workbench } = props;
  const triggerRef = useRef<HTMLButtonElement>(null);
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
  const label = translate("addPanel");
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
    <IconButton
      ref={panels.length > 1 ? triggerRef : undefined}
      size={PANEL_HEADER_CONTROL_SIZE}
      variant="ghost"
      aria-label={label}
      flexShrink={0}
      onClick={panels.length === 1 ? () => openPanel(panels[0]) : undefined}
    >
      <WorkbenchIcon name="plus" size={13} />
    </IconButton>
  );

  if (panels.length === 1) return <Tooltip content={label}>{trigger}</Tooltip>;

  return (
    <Menu.Root
      positioning={{ placement: "bottom-start", getAnchorElement: () => triggerRef.current }}
      lazyMount
      unmountOnExit
      onOpenChange={({ open }) => {
        if (open) {
          // A second explicit choice must not discard the one whose exit is still animating.
          const pending = pendingOpen.current;
          pendingOpen.current = null;
          pending?.open();
        }
      }}
      onExitComplete={() => {
        const open = pendingOpen.current;
        pendingOpen.current = null;
        // Let the menu finish returning focus before the selected panel requests it.
        open?.open();
      }}
    >
      <Tooltip content={label}>
        <Menu.Trigger asChild>{trigger}</Menu.Trigger>
      </Tooltip>
      <Portal>
        <Menu.Positioner>
          <Menu.Content aria-label={label} minW="17.5rem" bg="bg">
            {panels.map((panel) => (
              <Menu.Item key={panel.contribution.id} value={`widget:${panel.contribution.id}`} asChild>
                <ListRow
                  asChild
                  variant="full-width"
                  label={panel.contribution.title}
                  icon={
                    panel.contribution.icon ? <WorkbenchIcon name={panel.contribution.icon} size={14} /> : undefined
                  }
                  onActivate={() => {
                    pendingOpen.current = {
                      workbench,
                      region,
                      resource,
                      panelCount: panels.length,
                      open: () => openPanel(panel),
                    };
                  }}
                />
              </Menu.Item>
            ))}
          </Menu.Content>
        </Menu.Positioner>
      </Portal>
    </Menu.Root>
  );
};
