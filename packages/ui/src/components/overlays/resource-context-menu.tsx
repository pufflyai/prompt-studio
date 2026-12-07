import { isValidElement, type ReactNode } from "react";
import { ResourceActionMenu, type ResourceActionMenuProps, SharedResourceMenu } from "./resource-action-menu";

export { ResourceActionMenu, type ResourceActionMenuProps };

export interface ResourceContextAction {
  key: string;
  label: string;
  description?: string;
  commandId?: string;
  group?: { id: string; label?: string; selectionMode?: "single" };
  isSelected?: boolean;
  /** Apply a state change at selection, before the closing animation or navigation. */
  onSelect?: () => void;
  /** Run after a closing menu releases focus, or immediately if it stays open. */
  onClick?: () => Promise<void> | void;
  /** Nested actions, opened by hover or the arrow keys. */
  items?: ResourceContextAction[];
  isDisabled?: boolean;
  isReadOnly?: boolean;
  isDestructive?: boolean;
  icon?: ReactNode;
  endContent?: ReactNode;
  separatorBefore?: boolean;
  /** Override the menu's selection behavior for this action. */
  closeOnSelect?: boolean;
}

interface ResourceContextMenuProps extends Omit<ResourceActionMenuProps, "children"> {
  children: ReactNode;
  /** Preserve the trigger tree while actions load or change. */
  keepMountedWhenEmpty?: boolean;
}

export const ResourceContextMenu = ({ children, keepMountedWhenEmpty, ...props }: ResourceContextMenuProps) => {
  if (!props.actions.length && !keepMountedWhenEmpty) return children;

  return (
    <SharedResourceMenu {...props} contextTrigger>
      {isValidElement(children) ? children : <div>{children}</div>}
    </SharedResourceMenu>
  );
};
