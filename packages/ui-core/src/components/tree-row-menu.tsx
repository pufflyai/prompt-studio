/** @jsxImportSource @emotion/react */
import {
  createMenuController,
  Menu,
  MenuContent,
  MenuContextTrigger,
  MenuItem,
  MenuItemIcon,
} from "@ui-sdk/react/menu";
import type { LucideIcon } from "lucide-react";
import { cloneElement, type ReactElement, type ReactNode, useState } from "react";

export const TreeRowMenu = ({
  render,
  children,
  actions,
  disabled,
}: {
  render: ReactElement;
  children: ReactNode | ((trigger: ReactElement) => ReactNode);
  disabled?: boolean;
  actions: { label: string; icon: LucideIcon; disabled?: boolean; destructive?: boolean; run: () => void }[];
}) => {
  const [menu] = useState(() => createMenuController());
  const trigger = disabled ? (
    render
  ) : (
    <MenuContextTrigger
      render={render}
      onKeyDown={(event) => {
        if (event.key !== "ContextMenu" && !(event.key === "F10" && event.shiftKey)) return;
        event.preventDefault();
        event.stopPropagation();
        void menu.open({ anchor: event.currentTarget, event: event.nativeEvent, focus: "first" });
      }}
    />
  );
  const labeledTrigger = typeof children === "function" ? children(trigger) : cloneElement(trigger, {}, children);
  if (disabled) return labeledTrigger;

  return (
    <Menu controller={menu}>
      {labeledTrigger}
      <MenuContent onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
        {actions.map(({ label, icon: Icon, disabled, destructive, run }) => (
          <MenuItem
            key={label}
            value={label}
            disabled={disabled}
            data-destructive={destructive || undefined}
            onSelect={run}
          >
            <MenuItemIcon>
              <Icon aria-hidden="true" />
            </MenuItemIcon>
            {label}
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
};
