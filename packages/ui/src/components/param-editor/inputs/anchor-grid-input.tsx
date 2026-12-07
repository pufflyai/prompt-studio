import { Button } from "@ui-sdk/react/button";
import { useEffect, useState } from "react";
import type { AnchorGridValue } from "../param-editor.types";
import { ParamEditorControlItem } from "../param-editor-control-item";
import { ParamEditorReadOnlyValue } from "../param-editor-read-only-value";
import { ANCHOR_GRID_VALUES } from "./anchor-grid";
import "./param-editor-controls.css";

interface AnchorGridInputProps {
  id: string;
  name: string;
  description?: string;
  defaultValue: AnchorGridValue;
  onChange: (id: string, value: AnchorGridValue) => void;
  readOnly?: boolean;
  fullWidth?: boolean;
}

export const AnchorGridInput = (props: AnchorGridInputProps) => {
  const { id, name, description, defaultValue, onChange, readOnly, fullWidth } = props;
  const [value, setValue] = useState<AnchorGridValue>(defaultValue);

  useEffect(() => {
    setValue(defaultValue);
  }, [defaultValue]);

  const select = (next: AnchorGridValue) => {
    setValue(next);
    onChange(id, next);
  };

  if (readOnly) {
    return (
      <ParamEditorControlItem name={name} description={description} fullWidth={fullWidth}>
        <ParamEditorReadOnlyValue>{value}</ParamEditorReadOnlyValue>
      </ParamEditorControlItem>
    );
  }

  const grid = (
    <fieldset className="pstdio-param-anchor-grid" aria-label={name}>
      {ANCHOR_GRID_VALUES.map((anchor) => {
        const selected = anchor === value;
        return (
          <Button
            key={anchor}
            aria-label={anchor}
            aria-pressed={selected}
            data-size="xs"
            data-variant="ghost"
            data-icon="true"
            onClick={() => select(anchor)}
          >
            <span className="pstdio-param-anchor-dot" aria-hidden />
          </Button>
        );
      })}
    </fieldset>
  );

  return (
    <ParamEditorControlItem name={name} description={description} orientation={fullWidth ? "stacked" : "inline"}>
      {grid}
    </ParamEditorControlItem>
  );
};
