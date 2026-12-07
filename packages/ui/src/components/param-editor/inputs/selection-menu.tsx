import { Button } from "@ui-sdk/react/button";
import { ChevronDown } from "lucide-react";
import type { ComponentProps, ComponentType, ReactNode } from "react";
import { semanticUiColor } from "@/utils/semantic-ui-color";
import { ListRow } from "../../list-row/list-row";
import { filterSearchableMenuItems, SearchableMenu, type SearchableMenuItem } from "../../overlays/searchable-menu";
import { getIconComponent } from "../../primitives/icon-options";
import type { SelectionGroup } from "../param-editor.types";
import "./selection-menu.css";

export interface SelectionMenuOption {
  id: string;
  name: string;
  /** An icon name, or a `data:image/` URL such as an extension's SVG icon. */
  icon?: string;
  /** Palette key (e.g. "blue") applied to the option's icon. */
  color?: string;
  description?: string;
  disabled?: boolean;
}

export interface SelectionMenuProps {
  triggerLabel: ReactNode;
  options: SelectionMenuOption[];
  selectedIds: string[];
  multiSelect: boolean;
  open?: boolean;
  onOpenChange?: (details: { open: boolean }) => void;
  /** Selecting the active item can clear a value or repeat an action. */
  reselectable?: boolean;
  disabled?: boolean;
  searchable?: boolean;
  allowCustomValues?: boolean;
  searchPlaceholder?: string;
  emptyText?: string;
  group?: SelectionGroup;
  fullWidth?: boolean;
  triggerVariant?: "button" | "icon";
  triggerAriaLabel?: string;
  size?: "xs" | "sm";
  onToggle: (optionId: string) => void;
  onGroupChange?: (optionId: string) => void;
}

// One component per image keeps each icon's identity stable across renders.
const imageIcons = new Map<string, ComponentType<ComponentProps<"img">>>();

const iconComponent = (icon: string) => {
  if (!icon.startsWith("data:image/")) return getIconComponent(icon);
  let component = imageIcons.get(icon);
  if (!component) {
    // Extension SVGs pick their colors from the color scheme they are drawn in.
    component = ({ className, ...props }) => (
      <img {...props} className={["pstdio-selection-image", className].filter(Boolean).join(" ")} src={icon} alt="" />
    );
    imageIcons.set(icon, component);
  }
  return component;
};

const selectionIconComponent = (option: SelectionMenuOption | undefined) =>
  option?.icon ? iconComponent(option.icon) : undefined;

export const selectionOptionIcon = (option: SelectionMenuOption | undefined, boxSize: string) => {
  if (!option?.icon) return null;
  const Icon = iconComponent(option.icon);
  return (
    <span
      className="pstdio-selection-icon"
      style={{ width: boxSize, color: semanticUiColor(option.color ? `${option.color}.500` : "fg.muted") }}
      aria-hidden
    >
      <Icon />
    </span>
  );
};

/**
 * The single dropdown behind every option picker in the editor — selection
 * params and editable resource params alike. Sharing it is what keeps a
 * resource attribute and a command param from drifting into two looks.
 *
 * Clearable single-selects clear by re-picking the selected option.
 */
export const SelectionMenu = (props: SelectionMenuProps) => {
  const {
    triggerLabel,
    open,
    onOpenChange,
    options,
    selectedIds,
    multiSelect,
    reselectable = false,
    disabled,
    searchable = false,
    allowCustomValues = false,
    searchPlaceholder = "Search options…",
    emptyText = "No options found",
    group,
    fullWidth,
    triggerVariant = "button",
    triggerAriaLabel,
    size = "sm",
    onToggle,
    onGroupChange,
  } = props;
  const canChangeGroup = Boolean(
    !disabled &&
      onGroupChange &&
      group &&
      !group.disabled &&
      group.options.some((option) => !option.disabled && option.id !== group.defaultValue),
  );
  const canChangeValue = options.some(
    (option) => !option.disabled && (multiSelect || reselectable || !selectedIds.includes(option.id)),
  );
  const isDisabled = disabled || (!allowCustomValues && !canChangeValue && !canChangeGroup);
  const trigger =
    triggerVariant === "icon" ? (
      <Button
        aria-label={triggerAriaLabel ?? "Open options"}
        data-size="xs"
        data-variant="ghost"
        data-icon="true"
        disabled={isDisabled}
      >
        {triggerLabel}
      </Button>
    ) : (
      <Button
        className="pstdio-selection-trigger"
        data-size={size}
        data-variant="outline"
        disabled={isDisabled}
        style={{ width: fullWidth ? "100%" : undefined }}
      >
        <div
          className="pstdio-flex"
          style={{
            alignItems: "center",
            justifyContent: "space-between",
            gap: "var(--pstdio-space-md)",
            minWidth: 0,
            width: fullWidth ? "100%" : undefined,
          }}
        >
          <div className="pstdio-flex" style={{ alignItems: "center", gap: "var(--pstdio-space-md)", minWidth: 0 }}>
            {triggerLabel}
          </div>
          <ChevronDown size={14} aria-hidden />
        </div>
      </Button>
    );

  const searchPresentation = Boolean(searchable || allowCustomValues || group);
  const singleSelection = reselectable ? "toggle" : "radio";
  const items: SearchableMenuItem[] = options.map((option) => ({
    id: option.id,
    label: option.name,
    searchText: [option.id, option.description].filter(Boolean).join(" "),
    secondaryLabel: searchPresentation ? option.description : undefined,
    tooltipLabel: searchPresentation ? undefined : option.description,
    icon: selectionIconComponent(option),
    iconColor: option.color ? `${option.color}.500` : undefined,
    isDisabled: disabled || option.disabled,
    isSelected: selectedIds.includes(option.id),
    onSelect: () => {
      if (!disabled && !option.disabled) onToggle(option.id);
    },
  }));
  const selectedGroup = group?.options.find((option) => option.id === group.defaultValue);

  return (
    <SearchableMenu
      trigger={trigger}
      open={open}
      onOpenChange={onOpenChange}
      items={items}
      listId={group?.defaultValue}
      showSearch={searchable || allowCustomValues}
      selection={searchPresentation || multiSelect ? undefined : singleSelection}
      width={searchPresentation ? undefined : "max-content"}
      filterItems={(items, query) => {
        const filtered = filterSearchableMenuItems(items, query);
        const value = query.trim();
        if (!allowCustomValues || !value || options.some((option) => option.id === value)) return filtered;
        return [
          ...filtered,
          {
            id: value,
            label: `Use "${value}"`,
            isDisabled: disabled,
            onSelect: () => {
              if (!disabled) onToggle(value);
            },
          },
        ];
      }}
      searchPlaceholder={searchPlaceholder}
      multiple={multiSelect}
      closeOnSelect={!multiSelect}
      emptyState={<ListRow asChild variant="full-width" id="empty" label={emptyText} disabled />}
      parentList={
        group
          ? {
              items: group.options.map((option) => ({
                id: option.id,
                label: option.name,
                searchText: [option.id, option.description].filter(Boolean).join(" "),
                secondaryLabel: option.description,
                icon: selectionIconComponent(option),
                iconColor: option.color ? `${option.color}.500` : undefined,
                isDisabled: disabled || option.disabled,
                isSelected: option.id === group.defaultValue,
              })),
              selectedLabel: selectedGroup?.name ?? group.placeholder ?? `Select ${group.name.toLowerCase()}`,
              selectedIcon: selectionIconComponent(selectedGroup),
              ariaLabel: group.name,
              disabled: !canChangeGroup,
              showSearch: group.searchable,
              searchPlaceholder: group.searchPlaceholder ?? `Search ${group.name.toLowerCase()}…`,
              emptyState: (
                <ListRow
                  asChild
                  variant="full-width"
                  id="group-empty"
                  label={group.emptyText ?? `No ${group.name.toLowerCase()} found`}
                  disabled
                />
              ),
              onSelect: (item) => {
                if (!disabled) onGroupChange?.(item.id);
              },
            }
          : undefined
      }
    />
  );
};
