import type { ReactElement } from "react";
import { ResourceActionMenu } from "../overlays/resource-action-menu";
import type { ResourceContextAction } from "../overlays/resource-context-menu";
import type { ListRowActionMenuItem, ListRowMenuPlacement } from "./list-row.types";

interface ListRowMenuProps {
  items: ListRowActionMenuItem[];
  open: boolean;
  disabled?: boolean;
  placement?: ListRowMenuPlacement;
  children: ReactElement;
  onOpenChange: (open: boolean) => void;
}

export const toListRowMenuAction = (item: ListRowActionMenuItem): ResourceContextAction => ({
  key: item.id,
  label: item.label,
  description: item.description,
  commandId: item.commandId,
  isSelected: item.selected,
  closeOnSelect: item.closeOnSelect,
  group: item.group,
  icon: typeof item.icon === "function" ? <item.icon size={14} /> : item.icon,
  endContent: item.endContent,
  isDisabled: item.disabled,
  isReadOnly: item.readOnly,
  separatorBefore: item.separatorBefore,
  onSelect: item.runOnSelect ? item.onAction : undefined,
  onClick: item.runOnSelect ? undefined : item.onAction,
});

export const ListRowMenu = (props: ListRowMenuProps) => {
  const { children, items, onOpenChange, open, disabled, placement = "right-start" } = props;
  return (
    <ResourceActionMenu
      actions={items.map(toListRowMenuAction)}
      open={open}
      onOpenChange={onOpenChange}
      triggerDisabled={disabled}
      openOnClick
      contentMinWidth="12.5rem"
      positioning={{ placement, gutter: 4 }}
    >
      {children}
    </ResourceActionMenu>
  );
};
