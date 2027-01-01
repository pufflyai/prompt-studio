import { Button, Flex, Icon, IconButton } from "@chakra-ui/react";
import { Check, ChevronDown } from "lucide-react";
import type { ComponentProps, ComponentType, ReactNode } from "react";
import { ScopedMenu as Menu } from "@/utils/scoped-overlays";
import { Portal } from "@/utils/ui-scope";
import { ListRow } from "../../list-row/list-row";
import { filterSearchableMenuItems, SearchableMenu, type SearchableMenuItem } from "../../overlays/searchable-menu";
import { getIconComponent } from "../../primitives";
import type { SelectionGroup } from "../param-editor.types";

export interface SelectionMenuOption {
  id: string;
  name: string;
  /** An icon name, or a `data:image/` URL such as an extension's SVG icon. */
  icon?: string;
  /** Palette key (e.g. "blue") applied to the option's icon. */
  color?: string;
  description?: string;
  section?: string;
  /** The owner supplies the resulting value, which can differ from this action's ID. */
  actionOnly?: boolean;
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
  /** `plain` has no chevron and takes its look from the surrounding `ButtonPropsProvider`, to match a row of buttons. */
  triggerVariant?: "button" | "plain" | "icon";
  triggerAriaLabel?: string;
  /** Labelling for the button trigger when its text alone does not name the choice, such as a settings row's label. */
  triggerProps?: { "aria-labelledby"?: string; "aria-describedby"?: string };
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
    component = (props) => (
      <Icon asChild colorScheme="light" _dark={{ colorScheme: "dark" }}>
        <img {...props} src={icon} alt="" />
      </Icon>
    );
    imageIcons.set(icon, component);
  }
  return component;
};

const selectionIconComponent = (option: SelectionMenuOption | undefined) =>
  option?.icon ? iconComponent(option.icon) : undefined;

export const selectionOptionIcon = (option: SelectionMenuOption | undefined, boxSize: string) => {
  if (!option?.icon) return null;
  return (
    <Icon as={iconComponent(option.icon)} boxSize={boxSize} color={option.color ? `${option.color}.500` : "fg.muted"} />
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
    triggerProps,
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
  const plainTrigger = {
    icon: (
      <IconButton aria-label={triggerAriaLabel ?? "Open options"} size="2xs" variant="ghost" disabled={isDisabled}>
        {triggerLabel}
      </IconButton>
    ),
    plain: (
      <Button {...triggerProps} aria-label={triggerAriaLabel} size={props.size} disabled={isDisabled}>
        {triggerLabel}
      </Button>
    ),
    button: undefined,
  }[triggerVariant];
  const trigger = plainTrigger ?? (
    <Button
      {...triggerProps}
      size={size}
      borderWidth="1px"
      borderStyle="solid"
      borderColor="border"
      disabled={isDisabled}
      textStyle={size === "xs" ? "label/XS" : "label/S/regular"}
      width={fullWidth ? "100%" : undefined}
      minW="0"
      maxW="full"
      flexShrink={1}
      _hover={{ bg: "bg.hover", borderColor: "border.accent-light" }}
      _active={{ bg: "bg.active", borderColor: "border.accent-light" }}
      _expanded={{ bg: "bg.active", borderColor: "border.accent-light" }}
      _focusVisible={{ borderColor: "border.accent-light", outline: "none", boxShadow: "none" }}
    >
      <Flex alignItems="center" justifyContent="space-between" gap="xs" minW="0" w={fullWidth ? "full" : undefined}>
        <Flex alignItems="center" gap="xs" minW="0">
          {triggerLabel}
        </Flex>
        <Icon as={ChevronDown} boxSize="3.5" flexShrink={0} />
      </Flex>
    </Button>
  );

  if (searchable || allowCustomValues || group) {
    const items: SearchableMenuItem[] = options.map((option) => ({
      id: option.id,
      label: option.name,
      group: option.section,
      searchText: [option.id, option.description].filter(Boolean).join(" "),
      secondaryLabel: option.description,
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
        emptyState={
          <Menu.Item value="empty" disabled asChild>
            <ListRow asChild variant="full-width" id="empty" label={emptyText} disabled />
          </Menu.Item>
        }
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
                  <Menu.Item value="group-empty" disabled asChild>
                    <ListRow
                      asChild
                      variant="full-width"
                      id="group-empty"
                      label={group.emptyText ?? `No ${group.name.toLowerCase()} found`}
                      disabled
                    />
                  </Menu.Item>
                ),
                onSelect: (item) => {
                  if (!disabled) onGroupChange?.(item.id);
                },
              }
            : undefined
        }
      />
    );
  }

  return (
    <Menu.Root closeOnSelect={!multiSelect} open={open} onOpenChange={onOpenChange}>
      <Menu.Trigger asChild>{trigger}</Menu.Trigger>
      {/* Portaled like every other menu: rendered inline it is clipped by the
          panel's overflow and can extend past the viewport. */}
      <Portal>
        <Menu.Positioner>
          <Menu.Content minW="0" maxW="var(--available-width)">
            {options.map((option) => {
              const selected = selectedIds.includes(option.id);
              return (
                <Menu.Item
                  key={option.id}
                  value={option.id}
                  disabled={disabled || option.disabled}
                  onSelect={() => {
                    if (!disabled && !option.disabled) onToggle(option.id);
                  }}
                  asChild
                >
                  <ListRow
                    asChild
                    variant="full-width"
                    role={multiSelect ? "menuitemcheckbox" : "menuitemradio"}
                    aria-checked={selected}
                    label={option.name}
                    icon={selectionOptionIcon(option, "16px")}
                    tooltip={option.description}
                    disabled={disabled || option.disabled}
                    isSelected={selected}
                    endContent={selected ? <Icon as={Check} boxSize="3.5" color="fg" /> : undefined}
                  />
                </Menu.Item>
              );
            })}
          </Menu.Content>
        </Menu.Positioner>
      </Portal>
    </Menu.Root>
  );
};
