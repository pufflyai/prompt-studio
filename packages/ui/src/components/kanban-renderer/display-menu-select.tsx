import { Button } from "@ui-sdk/react/button";
import { ChevronDown } from "lucide-react";
import { ResourceActionMenu } from "../overlays/resource-action-menu";
import type { MenuOption } from "./kanban-renderer-helpers";
import "./display-menu-select.css";

export interface DisplayMenuSelectProps {
  label: string;
  value: string;
  disabled?: boolean;
  options: MenuOption[];
  onSelect: (value: string) => void;
}

/** A Display menu row with the setting name and its current value. */
export const DisplayMenuSelect = (props: DisplayMenuSelectProps) => {
  const selectedLabel = props.options.find((option) => option.value === props.value)?.label ?? props.label;
  const hasNoneFirst = props.options[0]?.value === "none";

  return (
    <ResourceActionMenu
      contentMinWidth="9rem"
      triggerDisabled={props.disabled}
      actions={props.options.map((option, index) => ({
        key: option.value,
        label: option.label,
        isSelected: option.value === props.value,
        separatorBefore: hasNoneFirst && index === 1,
        onSelect: () => props.onSelect(option.value),
      }))}
    >
      <Button data-size="xs" data-variant="ghost" className="pstdio-display-menu-option">
        <span>{props.label}</span>
        <span className="pstdio-display-menu-option-value">{selectedLabel}</span>
        <ChevronDown size={12} aria-hidden />
      </Button>
    </ResourceActionMenu>
  );
};
