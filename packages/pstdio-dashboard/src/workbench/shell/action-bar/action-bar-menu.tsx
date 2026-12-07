import { ResourceActionMenu, type ResourceContextAction } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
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
  const actions: ResourceContextAction[] = [
    ...item.items.map((action) => ({
      key: action.id,
      label: action.label,
      icon: action.icon ? <WorkbenchIcon name={action.icon} /> : undefined,
      group: action.group ? { id: action.group } : undefined,
      isSelected: action.selected,
      isDisabled: !available(action),
      endContent: <WorkbenchShortcutHint workbench={workbench} action={action.action} includeLayers />,
      ...resolveTiming(action, workbench, run),
    })),
    ...(item.includeResourceActions ? resourceActions : []),
  ];
  return (
    <ResourceActionMenu
      actions={actions}
      contentLabel={item.label}
      positioning={{ placement: horizontal ? "bottom-start" : "right-start" }}
    >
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
    </ResourceActionMenu>
  );
};

const resolveTiming = (action: Action, workbench: WorkbenchCore, run: (action: Action) => void) => {
  const target = action.action;
  if (target.kind === "command" && workbench.commands.getCommand(target.commandId)?.command.copyResultToClipboard) {
    return { onSelect: () => run(action) };
  }
  return { onClick: () => run(action) };
};
