import { type ResourceContextAction, ResourceMenuItems, useUiPortalContainer } from "@pstdio/ui";
import { Menu, MenuContent } from "@ui-sdk/react/menu";
import { useRef } from "react";
import type { useTabContextMenu } from "./use-tab-context-menu";

interface TabContextMenuContentProps {
  menu: ReturnType<typeof useTabContextMenu>["menu"];
  label: string;
  actions: ResourceContextAction[];
}

export const TabContextMenuContent = (props: TabContextMenuContentProps) => {
  const { menu, label, actions } = props;
  const container = useUiPortalContainer();
  const pending = useRef<ResourceContextAction | undefined>(undefined);

  return (
    <Menu
      controller={menu.controller}
      container={container}
      modal={false}
      open={menu.open}
      onOpenChange={menu.onOpenChange}
      onOpenChangeComplete={(next) => {
        if (next) return;
        const action = pending.current;
        pending.current = undefined;
        void action?.onClick?.();
      }}
    >
      <MenuContent
        className="pstdio-resource-menu"
        aria-label={`${label} context menu`}
        side="bottom"
        align="start"
        sideOffset={0}
        anchor={menu.trigger}
        finalFocus={() => menu.trigger ?? null}
      >
        <ResourceMenuItems
          actions={actions}
          onSelect={(action) => {
            action.onSelect?.();
            if (action.closeOnSelect === false) void action.onClick?.();
            else pending.current = action;
          }}
        />
      </MenuContent>
    </Menu>
  );
};
