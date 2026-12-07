import { Input } from "@ui-sdk/react/input";
import { Textarea } from "@ui-sdk/react/textarea";
import { useEffect, useRef, useState } from "react";
import { ParamEditorLabel } from "../param-editor-label";
import { ParamEditorReadOnlyValue } from "../param-editor-read-only-value";

interface TextInputProps {
  id: string;
  defaultValue: string;
  name: string;
  onChange: (id: string, value: string) => void;
  description: string;
  changeDelay?: number;
  readOnly?: boolean;
  singleLine?: boolean;
  hideLabel?: boolean;
  fullWidth?: boolean;
  size?: "xs" | "sm";
}

export const TextInput = (props: TextInputProps) => {
  const {
    id,
    defaultValue,
    name,
    onChange,
    description,
    readOnly,
    singleLine = true,
    hideLabel = false,
    fullWidth = false,
    size = "sm",
  } = props;
  const [value, setValue] = useState(defaultValue);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleChange = (nextValue: string) => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = null;
    if (props.changeDelay === 0) onChange(id, nextValue);
    else timeoutRef.current = setTimeout(() => onChange(id, nextValue), props.changeDelay ?? 540);
  };

  useEffect(() => {
    setValue(defaultValue);
  }, [defaultValue]);

  useEffect(
    () => () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    },
    [],
  );

  const handleChange = (newValue: string) => {
    setValue(newValue);
    scheduleChange(newValue);
  };

  // Leaving the field is a commit: a form submitted inside the debounce window
  // would otherwise send the value as it was before the last keystrokes.
  const handleBlur = () => {
    if (!timeoutRef.current) return;
    clearTimeout(timeoutRef.current);
    timeoutRef.current = null;
    onChange(id, value);
  };

  if (readOnly) {
    const valueElement = <ParamEditorReadOnlyValue preserveWhitespace={!singleLine}>{value}</ParamEditorReadOnlyValue>;

    if (singleLine && !fullWidth) {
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
      <div style={{ width: "100%", minWidth: 0 }}>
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
    <div style={{ width: "100%", minWidth: 0 }}>
      {singleLine && !fullWidth ? (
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
            style={{ flex: 1, maxWidth: "12.5rem" }}
            data-size={size}
            type="text"
            placeholder={hideLabel ? name : undefined}
            value={value}
            onChange={(e) => handleChange(e.target.value)}
            onBlur={handleBlur}
            onKeyUp={(e) => {
              if (e.key === "Enter") {
                e.currentTarget.blur();
              }
            }}
          />
        </div>
      ) : (
        <div>
          {!hideLabel && (
            <div style={{ marginBottom: "var(--pstdio-space-md)" }}>
              <ParamEditorLabel name={name} description={description} />
            </div>
          )}
          {singleLine ? (
            <Input
              aria-label={name}
              className="nodrag"
              readOnly={readOnly}
              style={{ width: "100%" }}
              data-size={size}
              type="text"
              placeholder={hideLabel ? name : undefined}
              value={value}
              onChange={(e) => handleChange(e.target.value)}
              onBlur={handleBlur}
              onKeyUp={(e) => {
                if (e.key === "Enter") {
                  e.currentTarget.blur();
                }
              }}
            />
          ) : (
            <Textarea
              aria-label={name}
              className="nodrag"
              readOnly={readOnly}
              style={{ width: "100%", resize: "vertical" }}
              data-size={size}
              placeholder={hideLabel ? name : undefined}
              value={value}
              onChange={(e) => handleChange(e.target.value)}
              onBlur={handleBlur}
              rows={3}
            />
          )}
        </div>
      )}
    </div>
  );
};
