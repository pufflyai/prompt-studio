import { Button } from "@ui-sdk/react/button";
import { useEffect, useState } from "react";
import { semanticUiColor } from "@/utils/semantic-ui-color";
import type { SegmentedOption } from "../param-editor.types";
import { ParamEditorControlItem } from "../param-editor-control-item";
import { ParamEditorReadOnlyValue } from "../param-editor-read-only-value";
import { SelectionMenu } from "./selection-menu";
import "./param-editor-controls.css";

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
    <fieldset className="pstdio-param-segments" aria-label={name}>
      {options.map((option) => {
        const selected = option.id === value;
        return (
          <Button
            key={option.id}
            data-size="xs"
            data-variant={selected ? "secondary" : "ghost"}
            aria-pressed={selected}
            onClick={() => select(option.id)}
          >
            {variant === "dots" ? (
              <span
                className="pstdio-param-segment-dot"
                style={{ backgroundColor: semanticUiColor(option.indicatorColor ?? "fg.muted") }}
                aria-hidden
              />
            ) : null}
            {option.name}
          </Button>
        );
      })}
    </fieldset>
  );

  return (
    <ParamEditorControlItem name={name} description={description} orientation="stacked">
      {group}
    </ParamEditorControlItem>
  );
};
