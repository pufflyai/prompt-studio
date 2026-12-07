import { Input } from "@ui-sdk/react/input";
import { useEffect, useRef, useState } from "react";
import { ParamEditorLabel } from "../param-editor-label";
import { ParamEditorReadOnlyValue } from "../param-editor-read-only-value";
import { formatReadOnlyDate } from "./date-value";

interface DateInputProps {
  id: string;
  defaultValue: string;
  name: string;
  min?: string;
  max?: string;
  onChange: (id: string, value: string) => void;
  description: string;
  readOnly?: boolean;
  hideLabel?: boolean;
  tooltipPlacement?: "top" | "right" | "bottom" | "left";
  fullWidth?: boolean;
  size?: "xs" | "sm";
}

export const DateInput = (props: DateInputProps) => {
  const {
    id,
    defaultValue,
    name,
    min,
    max,
    onChange,
    description,
    readOnly,
    hideLabel = false,
    fullWidth = false,
    size = "sm",
  } = props;
  const [value, setValue] = useState(defaultValue);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleChange = (nextValue: string) => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => onChange(id, nextValue), 540);
  };

  useEffect(() => {
    setValue(defaultValue);
  }, [defaultValue]);

  const handleChange = (newValue: string) => {
    setValue(newValue);
    scheduleChange(newValue);
  };

  if (readOnly) {
    const valueElement = <ParamEditorReadOnlyValue>{formatReadOnlyDate(value)}</ParamEditorReadOnlyValue>;

    if (fullWidth) {
      return (
        <div>
          {!hideLabel && (
            <div style={{ marginBottom: "var(--pstdio-space-md)" }}>
              <ParamEditorLabel name={name} description={description} />
            </div>
          )}
          {valueElement}
        </div>
      );
    }

    return (
      <div>
        <div
          className="pstdio-flex"
          style={{
            alignItems: "center",
            justifyContent: "space-between",
            minHeight: "2rem",
            gap: "var(--pstdio-space-md)",
          }}
        >
          {!hideLabel && <ParamEditorLabel name={name} description={description} />}
          {valueElement}
        </div>
      </div>
    );
  }

  return (
    <div>
      {fullWidth ? (
        <div>
          {!hideLabel && (
            <div style={{ marginBottom: "var(--pstdio-space-md)" }}>
              <ParamEditorLabel name={name} description={description} />
            </div>
          )}
          <Input
            aria-label={name}
            className="nodrag"
            readOnly={readOnly}
            style={{ width: "100%" }}
            data-size={size}
            type="date"
            placeholder={hideLabel ? name : undefined}
            value={value}
            min={min}
            max={max}
            onChange={(e) => handleChange(e.target.value)}
            onKeyUp={(e) => {
              if (e.key === "Enter") {
                e.currentTarget.blur();
              }
            }}
          />
        </div>
      ) : (
        <div
          className="pstdio-flex"
          style={{
            alignItems: "center",
            justifyContent: "space-between",
            minHeight: "2rem",
            gap: "var(--pstdio-space-md)",
          }}
        >
          {!hideLabel && <ParamEditorLabel name={name} description={description} />}
          <Input
            aria-label={name}
            className="nodrag"
            readOnly={readOnly}
            style={{ width: "8.75rem" }}
            data-size={size}
            type="date"
            placeholder={hideLabel ? name : undefined}
            value={value}
            min={min}
            max={max}
            onChange={(e) => handleChange(e.target.value)}
            onKeyUp={(e) => {
              if (e.key === "Enter") {
                e.currentTarget.blur();
              }
            }}
          />
        </div>
      )}
    </div>
  );
};
