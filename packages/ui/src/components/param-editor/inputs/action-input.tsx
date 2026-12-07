import { Button } from "@ui-sdk/react/button";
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
    <div className="pstdio-flex" style={{ gap: "var(--pstdio-space-md)", flexWrap: "wrap" }}>
      {options.map((option) => (
        <Button
          key={option.id}
          data-size="xs"
          data-variant={active === option.id ? "secondary" : "outline"}
          aria-pressed={active === option.id}
          disabled={option.disabled || readOnly}
          onClick={() => run(option.id)}
        >
          {option.name}
        </Button>
      ))}
    </div>
  );

  return (
    <ParamEditorControlItem name={name} description={description} orientation="stacked">
      {row}
    </ParamEditorControlItem>
  );
};
