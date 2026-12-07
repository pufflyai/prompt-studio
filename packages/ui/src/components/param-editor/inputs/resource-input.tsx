import { Icon } from "@chakra-ui/react";
import { Plus } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import type { ResourceOption, ResourceRefValue } from "../param-editor.types";
import { ParamEditorLabel } from "../param-editor-label";
import { ResourceChipList } from "./resource-input-chips";
import { SelectionMenu, selectionOptionIcon } from "./selection-menu";

interface ResourceInputProps {
  id: string;
  name: string;
  description?: string;
  defaultValue: string | string[];
  options: ResourceOption[];
  onChange: (id: string, value: string | string[]) => void;
  onOpenResource?: (ref: ResourceRefValue) => void;
  readOnly?: boolean;
  editable?: boolean;
  multiSelect?: boolean;
  placeholder?: string;
  emptyText?: string;
  fullWidth?: boolean;
  presentation?: "stacked" | "horizontal";
  size?: "xs" | "sm";
}

const toIds = (value: string | string[]) => {
  if (Array.isArray(value)) return value;
  return value ? [value] : [];
};

const resolveOptions = (ids: string[], options: ResourceOption[]) =>
  ids
    .map((id) => options.find((option) => option.id === id))
    .filter((option): option is ResourceOption => Boolean(option));

interface FieldShellProps {
  fullWidth: boolean;
  label: ReactNode;
  control: ReactNode;
  presentation: "stacked" | "horizontal";
}

const FieldShell = (props: FieldShellProps) => {
  const { fullWidth, label, control, presentation } = props;

  if (presentation === "horizontal") {
    return (
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xs)", alignItems: "start", minWidth: 0 }}>
        {label}
        {control}
      </div>
    );
  }

  if (fullWidth) {
    return (
      <div style={{ minWidth: 0, maxWidth: "100%" }}>
        <div style={{ marginBottom: "var(--pstdio-space-md)" }}>{label}</div>
        {control}
      </div>
    );
  }

  return (
    <div
      className="pstdio-flex"
      style={{
        alignItems: "center",
        justifyContent: "space-between",
        minHeight: "2rem",
        gap: "var(--pstdio-space-md)",
        minWidth: 0,
      }}
    >
      <div style={{ flexShrink: "0" }}>{label}</div>
      {control}
    </div>
  );
};

interface ResourceSelectMenuProps {
  triggerLabel: ReactNode;
  options: ResourceOption[];
  selectedIds: string[];
  multiSelect: boolean;
  triggerVariant?: "button" | "icon";
  triggerAriaLabel?: string;
  size?: "xs" | "sm";
  onToggle: (optionId: string) => void;
}

// Resource params share the editor's one dropdown, so a ticket property and a
// command param cannot drift into two looks.
const ResourceSelectMenu = (props: ResourceSelectMenuProps) => {
  const { triggerLabel, options, selectedIds, multiSelect, triggerVariant, triggerAriaLabel, size, onToggle } = props;

  return (
    <SelectionMenu
      triggerLabel={triggerLabel}
      options={options}
      selectedIds={selectedIds}
      multiSelect={multiSelect}
      reselectable
      triggerVariant={triggerVariant}
      triggerAriaLabel={triggerAriaLabel}
      size={size}
      onToggle={onToggle}
    />
  );
};

export const ResourceInput = (props: ResourceInputProps) => {
  const {
    id,
    name,
    description,
    defaultValue,
    options,
    onChange,
    onOpenResource,
    readOnly,
    editable = false,
    multiSelect = false,
    placeholder,
    emptyText,
    fullWidth = false,
    presentation = "stacked",
    size = "sm",
  } = props;

  const [value, setValue] = useState(defaultValue);

  useEffect(() => {
    setValue(defaultValue);
  }, [defaultValue]);

  const commit = (next: string | string[]) => {
    setValue(next);
    onChange(id, next);
  };

  const selectedIds = toIds(value);
  const selectedOptions = resolveOptions(selectedIds, options);
  const interactive = editable && !readOnly;

  const label = <ParamEditorLabel name={name} description={description} compact={presentation === "horizontal"} />;

  if (!interactive) {
    return (
      <FieldShell
        fullWidth={fullWidth}
        label={label}
        presentation={presentation}
        control={<ResourceChipList options={selectedOptions} onOpenResource={onOpenResource} emptyText={emptyText} />}
      />
    );
  }

  const toggleOption = (optionId: string) => {
    if (multiSelect) {
      const next = selectedIds.includes(optionId)
        ? selectedIds.filter((entry) => entry !== optionId)
        : [...selectedIds, optionId];
      commit(next);
      return;
    }
    // Re-picking the selected option clears it.
    const next = selectedIds.includes(optionId) ? "" : optionId;
    commit(next);
  };

  const removeOption = (optionId: string) => {
    const next = selectedIds.filter((entry) => entry !== optionId);
    commit(next);
  };

  if (multiSelect) {
    const control = (
      <div
        className="pstdio-flex"
        style={{ gap: "var(--pstdio-space-xs)", alignItems: "center", flexWrap: "wrap", minWidth: 0 }}
      >
        {selectedOptions.length > 0 ? (
          <ResourceChipList
            options={selectedOptions}
            onOpenResource={onOpenResource}
            onRemove={removeOption}
            emptyText={emptyText}
          />
        ) : null}
        <ResourceSelectMenu
          triggerLabel={<Icon as={Plus} boxSize="12px" />}
          options={options}
          selectedIds={selectedIds}
          multiSelect
          triggerVariant="icon"
          triggerAriaLabel={placeholder ?? `Add ${name}`}
          size={size}
          onToggle={toggleOption}
        />
      </div>
    );

    return <FieldShell fullWidth={fullWidth} label={label} control={control} presentation={presentation} />;
  }

  const selected = selectedOptions[0];
  const triggerLabel = selected ? (
    <div className="pstdio-flex" style={{ alignItems: "center", gap: "var(--pstdio-space-xs)", minWidth: 0 }}>
      {selectionOptionIcon(selected, "14px")}
      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{selected.name}</span>
    </div>
  ) : (
    (placeholder ?? "Select")
  );

  return (
    <FieldShell
      fullWidth={fullWidth}
      label={label}
      presentation={presentation}
      control={
        <ResourceSelectMenu
          triggerLabel={triggerLabel}
          options={options}
          selectedIds={selectedIds}
          multiSelect={false}
          size={size}
          onToggle={toggleOption}
        />
      }
    />
  );
};
