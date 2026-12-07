import { isComposing } from "@ui-sdk/core";
import { Button } from "@ui-sdk/react/button";
import { Input } from "@ui-sdk/react/input";
import { Menu, MenuCheckboxItem, MenuContent, MenuItemIndicator, MenuTrigger } from "@ui-sdk/react/menu";
import { Check, ChevronDown, Trash2 } from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { IconButton } from "./icon-button";
import { Badge } from "./layout";
import { TagAppearancePicker } from "./tag-appearance-picker";
import type { TagEditorProps, TagEditorValue } from "./tag-editor-types";

export const TagEditorName = ({
  name,
  label,
  editing,
  disabled,
  onStart,
  onFinish,
}: {
  name: string;
  label: string;
  editing: boolean;
  disabled?: boolean;
  onStart: () => void;
  onFinish: (name?: string) => void;
}) => {
  const input = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    if (!editing) return;
    input.current?.focus();
    input.current?.select();
  }, [editing]);

  if (!editing) {
    return (
      <Button
        ref={opener}
        aria-label={label}
        className="pstdio-tag-name"
        data-variant="ghost"
        disabled={disabled}
        onClick={onStart}
      >
        <span>{name}</span>
      </Button>
    );
  }

  return (
    <Input
      ref={input}
      aria-label={label}
      className="pstdio-tag-name-input"
      defaultValue={name}
      onBlur={(event) => onFinish(event.currentTarget.value.trim())}
      onKeyDown={(event) => {
        if (isComposing(event.nativeEvent) || (event.key !== "Escape" && event.key !== "Enter")) return;
        event.preventDefault();
        event.stopPropagation();
        onFinish(event.key === "Enter" ? event.currentTarget.value.trim() : undefined);
        requestAnimationFrame(() => opener.current?.focus({ preventScroll: true }));
      }}
    />
  );
};

interface TagEditorRowProps
  extends Pick<
    TagEditorProps,
    "colors" | "icons" | "actions" | "actionsLabel" | "readOnly" | "container" | "emptyIcon"
  > {
  value: TagEditorValue;
  isDefault: boolean;
  disabled: boolean;
  editing: boolean;
  reorder: ReactNode;
  onEdit: () => void;
  onFinish: (name?: string) => void;
  onChange: (patch: Partial<TagEditorValue>) => void;
  onDelete: () => void;
}

export const TagEditorRow = ({
  value,
  colors,
  icons,
  emptyIcon,
  actions,
  actionsLabel,
  container,
  readOnly,
  disabled,
  isDefault,
  editing,
  reorder,
  onEdit,
  onFinish,
  onChange,
  onDelete,
}: TagEditorRowProps) => {
  const selectedIds = value.actions ?? [];
  const selectedActions = actions?.filter(({ id }) => selectedIds.includes(id)) ?? [];

  return (
    <>
      {reorder}
      <TagAppearancePicker
        value={value}
        colors={colors}
        icons={icons}
        emptyIcon={emptyIcon}
        container={container}
        disabled={disabled}
        onChange={onChange}
      />
      <div className="pstdio-tag-label">
        {readOnly ? (
          <span>{value.name}</span>
        ) : (
          <TagEditorName
            name={value.name}
            label={`Rename ${value.name}`}
            editing={editing}
            disabled={disabled}
            onStart={onEdit}
            onFinish={onFinish}
          />
        )}
        {isDefault && <Badge>Default</Badge>}
      </div>
      {actions && (
        <Menu container={container}>
          <MenuTrigger
            className="pstdio-tag-commands"
            aria-label={`${actionsLabel} for ${value.name}`}
            aria-description={selectedActions.map(({ label }) => label).join(", ")}
            disabled={disabled}
          >
            {selectedActions[0]?.icon}
            <span>
              {selectedActions[0]?.label ?? "None"}
              {selectedActions.length > 1 && ` +${selectedActions.length - 1}`}
            </span>
            <ChevronDown aria-hidden="true" data-pstdio-icon="small" />
          </MenuTrigger>
          <MenuContent className="pstdio-collection-menu">
            {actions.map(({ id, label, icon }) => (
              <MenuCheckboxItem
                key={id}
                value={id}
                checked={selectedIds.includes(id)}
                closeOnSelect={false}
                onCheckedChange={(checked) =>
                  onChange({ actions: checked ? [...selectedIds, id] : selectedIds.filter((entry) => entry !== id) })
                }
              >
                <MenuItemIndicator>
                  <Check aria-hidden="true" />
                </MenuItemIndicator>
                {icon}
                {label}
              </MenuCheckboxItem>
            ))}
          </MenuContent>
        </Menu>
      )}
      <IconButton
        data-variant="destructive"
        className="pstdio-tag-icon-button"
        aria-label={`Delete ${value.name}`}
        disabled={disabled || isDefault || value.isDefault}
        onClick={onDelete}
      >
        <Trash2 aria-hidden="true" data-pstdio-icon="small" />
      </IconButton>
    </>
  );
};
