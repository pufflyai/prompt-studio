import { Button, Flex } from "@chakra-ui/react";
import { useEffect, useState } from "react";
import type { ActionOption } from "../param-editor.types";
import { ParamEditorControlItem } from "../param-editor-control-item";
import { SelectionMenu } from "./selection-menu";

interface ActionInputProps {
  id: string;
  name: string;
  description?: string;
  defaultValue?: string;
  options: ActionOption[];
  onChange: (id: string, value: string) => void;
  readOnly?: boolean;
  hideLabel?: boolean;
  fullWidth?: boolean;
  presentation?: "stacked" | "horizontal";
}

export const ActionInput = (props: ActionInputProps) => {
  const { id, name, description, defaultValue, options, onChange, readOnly, presentation = "stacked" } = props;
  const [active, setActive] = useState(defaultValue);

  useEffect(() => {
    setActive(defaultValue);
  }, [defaultValue]);

  const run = (optionId: string) => {
    setActive(optionId);
    onChange(id, optionId);
  };
  const horizontal = presentation === "horizontal";
  const selectedName = options.find((option) => option.id === active)?.name ?? name;

  if (horizontal) {
    return (
      <SelectionMenu
        triggerLabel={selectedName}
        options={options}
        selectedIds={active ? [active] : []}
        multiSelect={false}
        reselectable
        disabled={readOnly}
        onToggle={run}
      />
    );
  }

  const row = (
    <Flex gap="xs" wrap="wrap">
      {options.map((option) => (
        <Button
          key={option.id}
          size="xs"
          {...(option.primary
            ? { variant: "primary" as const }
            : {
                variant: active === option.id ? ("subtle" as const) : ("outline" as const),
                _hover: { bg: "bg.hover", borderColor: "border.accent-light" },
                _active: { bg: "bg.active", borderColor: "border.accent-light" },
              })}
          disabled={option.disabled || readOnly}
          _focusVisible={{ borderColor: "border.accent-light", outline: "none", boxShadow: "none" }}
          onClick={() => run(option.id)}
        >
          {option.name}
        </Button>
      ))}
    </Flex>
  );

  return (
    <ParamEditorControlItem name={name} description={description} hideLabel={props.hideLabel} orientation="stacked">
      {row}
    </ParamEditorControlItem>
  );
};
