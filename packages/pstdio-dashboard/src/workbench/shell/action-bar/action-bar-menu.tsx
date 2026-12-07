import { ScopedMenu as Menu, Portal, type ResourceContextAction, ResourceMenuItems } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useEffect, useRef } from "react";
import type { NativeActionBarSnapshot } from "../../extension-host/contributions/action-bar-snapshot";
import type { WorkbenchCore } from "../../model";
import { WorkbenchShortcutHint } from "../keybindings/shortcut-hint";
import { WorkbenchIcon } from "../shared/icon";

type Action = Exclude<NativeActionBarSnapshot["items"][number], { items: unknown }>;
type ActionMenu = Extract<NativeActionBarSnapshot["items"][number], { items: unknown }>;
interface ActionBarMenuProps {
  item: ActionMenu;
  workbench: WorkbenchCore;
  horizontal: boolean;
  tabIndex: number;
  reorderShortcuts?: string;
  onFocus(): void;
  available(action: Action): boolean;
  run(action: Action): void;
  resourceActions?: ResourceContextAction[];
}

export const ActionBarMenuButton = (props: ActionBarMenuProps) => {
  const {
    item,
    workbench,
    horizontal,
    tabIndex,
    reorderShortcuts,
    onFocus,
    available,
    run,
    resourceActions = [],
  } = props;
  const pending = useRef<Action | undefined>(undefined);
  const pendingResource = useRef<ResourceContextAction | undefined>(undefined);
  useEffect(
    () => () => {
      pending.current = undefined;
      pendingResource.current = undefined;
    },
    [],
  );
  const actions: ResourceContextAction[] = [
    ...item.items.map((action) => ({
      key: action.id,
      label: action.label,
      icon: action.icon ? <WorkbenchIcon name={action.icon} /> : undefined,
      group: action.group ? { id: action.group } : undefined,
      isSelected: action.selected,
      isDisabled: !available(action),
      endContent: <WorkbenchShortcutHint workbench={workbench} action={action.action} includeLayers />,
      onSelect: () => {
        const target = action.action;
        if (
          target.kind === "command" &&
          workbench.commands.getCommand(target.commandId)?.command.copyResultToClipboard
        ) {
          run(action);
          return;
        }
        pending.current = action;
      },
    })),
    ...(item.includeResourceActions ? resourceActions : []),
  ];
  return (
    <Menu.Root
      lazyMount
      unmountOnExit
      positioning={{ placement: horizontal ? "bottom-start" : "right-start" }}
      onExitComplete={() => {
        const action = pending.current;
        pending.current = undefined;
        if (action) run(action);
        const resourceAction = pendingResource.current;
        pendingResource.current = undefined;
        void resourceAction?.onClick?.();
      }}
    >
      <Menu.Trigger asChild>
        <SdkButton
          aria-label={item.label}
          aria-keyshortcuts={reorderShortcuts}
          data-variant="ghost"
          data-size="xs"
          disabled={item.disabled}
          tabIndex={tabIndex}
          onFocus={onFocus}
        >
          <WorkbenchIcon name={item.icon ?? "Ellipsis"} />
        </SdkButton>
      </Menu.Trigger>
      <Portal>
        <Menu.Positioner>
          <Menu.Content aria-label={item.label}>
            <ResourceMenuItems
              actions={actions}
              onSelect={(action) => {
                action.onSelect?.();
                if (action.closeOnSelect === false) void action.onClick?.();
                else pendingResource.current = action;
              }}
            />
          </Menu.Content>
        </Menu.Positioner>
      </Portal>
    </Menu.Root>
  );
};
