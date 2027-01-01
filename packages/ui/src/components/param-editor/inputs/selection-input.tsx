import { Box, Flex } from "@chakra-ui/react";
import { useEffect, useState } from "react";
import type { SettingsControlProps } from "../../settings/settings-list";
import type { SelectionGroup } from "../param-editor.types";
import { ParamEditorLabel } from "../param-editor-label";
import { ParamEditorReadOnlyValue } from "../param-editor-read-only-value";
import { SelectionMenu, type SelectionMenuOption, selectionOptionIcon } from "./selection-menu";

interface SelectionInputProps {
  onOpen?: () => void;
  id: string;
  defaultValue: string | string[];
  name: string;
  options: SelectionMenuOption[];
  onChange: (id: string, value: string | string[]) => void;
  description: string;
  readOnly?: boolean;
  hideLabel?: boolean;
  controlProps?: SettingsControlProps;
  multiSelect?: boolean;
  tooltipPlacement?: "top" | "right" | "bottom" | "left";
  placeholder?: string;
  fullWidth?: boolean;
  /** Re-picking the selected option clears it. */
  clearable?: boolean;
  /** Inert, but still rendered as a control. */
  disabled?: boolean;
  searchable?: boolean;
  allowCustomValues?: boolean;
  searchPlaceholder?: string;
  emptyText?: string;
  group?: SelectionGroup;
  size?: "xs" | "sm";
}

const withCustomChoices = (options: SelectionMenuOption[], selectedIds: string[], allowCustomValues: boolean) => {
  if (!allowCustomValues) return options;
  return [
    ...options,
    ...selectedIds.filter((id) => !options.some((option) => option.id === id)).map((id) => ({ id, name: id })),
  ];
};

const selectionLabel = (control?: SettingsControlProps) => {
  if (!control) return {};
  const valueId = `${control.id}-value`;
  return {
    valueId,
    triggerProps: {
      "aria-labelledby": `${control["aria-labelledby"]} ${valueId}`,
      "aria-describedby": control["aria-describedby"],
    },
  };
};

export const SelectionInput = (props: SelectionInputProps) => {
  const {
    id,
    defaultValue,
    name,
    options,
    onChange,
    description,
    readOnly,
    hideLabel = false,
    multiSelect = false,
    placeholder,
    fullWidth = false,
    clearable = false,
    disabled = false,
    searchable = false,
    allowCustomValues = false,
    searchPlaceholder,
    emptyText,
    group,
    size = "sm",
  } = props;
  const [value, setValue] = useState(defaultValue);
  // An async option count must not replace an open root and its focused search.
  // Adopt the current presentation on the next opening; choices keep refreshing.
  const [menuState, setMenuState] = useState({ open: false, searchable });
  const [groupValue, setGroupValue] = useState(group?.defaultValue ?? "");

  useEffect(() => {
    setValue(defaultValue);
  }, [defaultValue]);

  useEffect(() => {
    setGroupValue(group?.defaultValue ?? "");
  }, [group?.defaultValue]);

  const multiSelectedIds = Array.isArray(value) ? value : [];
  const singleSelectedIds = typeof value === "string" && value ? [value] : [];
  const selectedIds = multiSelect ? multiSelectedIds : singleSelectedIds;

  const availableOptions = withCustomChoices(options, selectedIds, allowCustomValues);

  const getDisplayText = () => {
    const names = selectedIds
      .map((selectedId) => availableOptions.find((option) => option.id === selectedId)?.name)
      .filter((optionName): optionName is string => Boolean(optionName));

    if (names.length === 0) return placeholder || "Select";
    if (names.length <= 3) return names.join(", ");
    return `${names.slice(0, 3).join(", ")} +${(names.length - 3).toString()}`;
  };

  const commit = (nextValue: string | string[]) => {
    setValue(nextValue);
    onChange(id, nextValue);
  };

  const handleToggle = (optionId: string) => {
    if (!multiSelect) {
      if (options.some((option) => option.id === optionId && option.actionOnly)) {
        onChange(id, optionId);
        return;
      }
      // Re-picking the selected option clears it, so a single-select needs no
      // extra "none" row cluttering the list.
      commit(clearable && selectedIds.includes(optionId) ? "" : optionId);
      return;
    }
    commit(
      selectedIds.includes(optionId) ? selectedIds.filter((item) => item !== optionId) : [...selectedIds, optionId],
    );
  };

  const handleGroupChange = (optionId: string) => {
    if (!group || optionId === groupValue) return;
    setGroupValue(optionId);
    onChange(group.id, optionId);
  };

  // Only a lone selection can colour the trigger; a multi-pick has no single icon.
  const triggerOption = selectedIds.length === 1 ? options.find((option) => option.id === selectedIds[0]) : undefined;
  const label = !hideLabel ? <ParamEditorLabel name={name} description={description} /> : null;

  if (readOnly) {
    const valueElement = <ParamEditorReadOnlyValue>{getDisplayText()}</ParamEditorReadOnlyValue>;

    if (fullWidth)
      return (
        <Box>
          {label ? <Box mb="xs">{label}</Box> : null}
          {valueElement}
        </Box>
      );

    return (
      <Box>
        <Flex alignItems="center" justifyContent="space-between" minHeight="var(--param-row-height, 2rem)" gap="xs">
          {label}
          {valueElement}
        </Flex>
      </Box>
    );
  }

  const { valueId, triggerProps } = selectionLabel(props.controlProps);
  const menu = (
    <SelectionMenu
      triggerProps={triggerProps}
      triggerLabel={
        <>
          {selectionOptionIcon(triggerOption, "14px")}
          <Box as="span" id={valueId} truncate>
            {getDisplayText()}
          </Box>
        </>
      }
      options={availableOptions}
      allowCustomValues={allowCustomValues}
      selectedIds={selectedIds}
      multiSelect={multiSelect}
      reselectable={clearable}
      disabled={disabled}
      open={menuState.open}
      onOpenChange={({ open }) => {
        if (open) props.onOpen?.();
        setMenuState({ open, searchable });
      }}
      searchable={menuState.open ? menuState.searchable : searchable}
      searchPlaceholder={searchPlaceholder}
      emptyText={emptyText}
      group={group ? { ...group, defaultValue: groupValue } : undefined}
      fullWidth={fullWidth}
      size={size}
      onToggle={handleToggle}
      onGroupChange={handleGroupChange}
    />
  );

  if (fullWidth)
    return (
      <Box>
        {label ? <Box mb="xs">{label}</Box> : null}
        {menu}
      </Box>
    );

  return (
    <Box>
      <Flex alignItems="center" justifyContent="space-between" minHeight="var(--param-row-height, 2rem)" gap="xs">
        {/* A long value truncates in its button instead of squeezing out the label. */}
        {label ? <Box flexShrink={0}>{label}</Box> : null}
        {menu}
      </Flex>
    </Box>
  );
};
