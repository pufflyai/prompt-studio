import { Button } from "@ui-sdk/react/button";
import { ChevronDown } from "lucide-react";
import type { ElementType } from "react";
import { SearchableMenu } from "@/components/overlays/searchable-menu";
import { semanticUiColor } from "@/utils/semantic-ui-color";
import "./collection-filter.css";

export interface RuleSelectOption {
  value: string;
  label: string;
  icon?: ElementType;
  iconColor?: string;
  count?: number;
  disabled?: boolean;
}

export interface RuleSelectProps {
  "aria-label": string;
  options: RuleSelectOption[];
  /** One value, or several when `multiple` is set. */
  value: string | string[] | undefined;
  onSelect: (value: string) => void;
  multiple?: boolean;
  placeholder?: string;
  selectedLabel?: string;
  /** Rule rows pass a fixed width so the columns of a rule list line up. */
  width?: string;
  showSearch?: boolean;
  variant?: "subtle" | "filter-segment" | "filter-condition" | "outline";
  size?: "2xs" | "sm";
  showSelectedIcon?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

const toList = (value: RuleSelectProps["value"]) => {
  if (Array.isArray(value)) return value;
  return value === undefined ? [] : [value];
};

/** Compact select used inside filter and sort rules. */
export const RuleSelect = (props: RuleSelectProps) => {
  const { options, value, onSelect, multiple = false, placeholder = "Choose…", width, showSearch } = props;
  const selected = toList(value);
  const selectedOptions = options.filter((option) => selected.includes(option.value));
  const label = selectedOptions.map((option) => option.label).join(", ") || placeholder;
  const Icon = selectedOptions.length === 1 ? selectedOptions[0]?.icon : undefined;
  const segment = props.variant === "filter-segment" || props.variant === "filter-condition";

  return (
    <SearchableMenu
      portalled={false}
      open={props.open}
      onOpenChange={props.onOpenChange ? (details) => props.onOpenChange?.(details.open) : undefined}
      positioning={{ strategy: "fixed", hideWhenDetached: true }}
      multiple={multiple}
      closeOnSelect={!multiple}
      showSearch={showSearch ?? options.length > 8}
      searchPlaceholder="Search…"
      emptyState={<span className="pstdio-filter-label pstdio-filter-muted">No matches</span>}
      width="14rem"
      items={options.map((option) => ({
        id: option.value,
        label: option.label,
        icon: option.icon,
        iconColor: option.iconColor,
        variant: "compact",
        secondaryLabel: option.count && option.count > 0 ? String(option.count) : undefined,
        isDisabled: option.disabled,
        isSelected: selected.includes(option.value),
        onSelect: () => onSelect(option.value),
      }))}
      trigger={
        <Button
          aria-label={props["aria-label"]}
          data-variant={segment ? "ghost" : (props.variant ?? "subtle")}
          data-size={props.size === "sm" ? "sm" : "xs"}
          className="pstdio-filter-select"
          data-filter-segment={segment || undefined}
          data-filter-condition={props.variant === "filter-condition" || undefined}
          style={{ width }}
        >
          {Icon && props.showSelectedIcon !== false ? (
            <Icon size={14} color={semanticUiColor(selectedOptions[0]?.iconColor ?? "fg.muted")} aria-hidden />
          ) : null}
          <span className="pstdio-filter-select-label">{props.selectedLabel ?? label}</span>
          {segment ? null : <ChevronDown size={14} color="var(--pstdio-fg-disabled)" aria-hidden />}
        </Button>
      }
    />
  );
};
