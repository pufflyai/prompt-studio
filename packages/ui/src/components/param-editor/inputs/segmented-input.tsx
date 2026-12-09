import { Box, Button, Group } from "@chakra-ui/react";
import { useEffect, useState } from "react";
import { useRovingFocus } from "@/utils/roving-focus";
import type { SegmentedOption } from "../param-editor.types";
import { ParamEditorControlItem } from "../param-editor-control-item";
import { ParamEditorReadOnlyValue } from "../param-editor-read-only-value";
import { SelectionMenu } from "./selection-menu";

interface SegmentedInputProps {
  id: string;
  name: string;
  description?: string;
  defaultValue: string;
  options: SegmentedOption[];
  variant?: "default" | "dots";
  onChange: (id: string, value: string) => void;
  readOnly?: boolean;
  fullWidth?: boolean;
  presentation?: "stacked" | "horizontal";
}

export const SegmentedInput = (props: SegmentedInputProps) => {
  const {
    id,
    name,
    description,
    defaultValue,
    options,
    variant = "default",
    onChange,
    readOnly,
    fullWidth,
    presentation = "stacked",
  } = props;
  const [value, setValue] = useState(defaultValue);

  useEffect(() => {
    setValue(defaultValue);
  }, [defaultValue]);

  const select = (next: string) => {
    setValue(next);
    onChange(id, next);
  };

  const roving = useRovingFocus<HTMLButtonElement>({
    ids: options.map((option) => option.id),
    selectedId: value,
    loop: true,
    // A radio group moves with every arrow: Down and Right go forward, Up and Left go back.
    orientation: "both",
    onMove: select,
  });

  const selectedName = options.find((option) => option.id === value)?.name ?? value;
  const horizontal = presentation === "horizontal";

  if (readOnly) {
    return (
      <ParamEditorControlItem name={name} description={description} hideLabel={horizontal} fullWidth={fullWidth}>
        <ParamEditorReadOnlyValue>{selectedName}</ParamEditorReadOnlyValue>
      </ParamEditorControlItem>
    );
  }

  if (horizontal) {
    return (
      <SelectionMenu
        triggerLabel={selectedName}
        options={options}
        selectedIds={[value]}
        multiSelect={false}
        onToggle={select}
      />
    );
  }

  const group = (
    <Group
      role="radiogroup"
      aria-label={name}
      attached
      width="full"
      borderWidth="1px"
      borderColor="border"
      borderRadius="xs"
      overflow="hidden"
      transition="border-color 0.2s ease-in-out"
      _hover={{ borderColor: "border.accent-light" }}
      _active={{ borderColor: "border.accent-light" }}
      _focusWithin={{ borderColor: "border.accent-light", boxShadow: "none" }}
    >
      {options.map((option) => {
        const selected = option.id === value;
        return (
          <Button
            key={option.id}
            flex="1"
            size="xs"
            variant={selected ? "subtle" : "ghost"}
            borderRadius="0"
            role="radio"
            aria-checked={selected}
            {...roving.getItemProps(option.id)}
            onClick={() => select(option.id)}
          >
            {variant === "dots" ? (
              <Box boxSize="0.5rem" borderRadius="full" bg={option.indicatorColor ?? "fg.muted"} mr="1" />
            ) : null}
            {option.name}
          </Button>
        );
      })}
    </Group>
  );

  return (
    <ParamEditorControlItem name={name} description={description} orientation="stacked">
      {group}
    </ParamEditorControlItem>
  );
};
