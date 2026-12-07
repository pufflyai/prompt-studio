import { Input } from "@ui-sdk/react/input";
import { Textarea } from "@ui-sdk/react/textarea";
import { useEffect, useRef, useState } from "react";
import { ParamEditorLabel } from "../param-editor-label";
import { ParamEditorReadOnlyValue } from "../param-editor-read-only-value";
import "./text-field-editor.css";

interface HorizontalTextInputProps {
  id: string;
  defaultValue: string;
  name: string;
  onChange: (id: string, value: string) => void;
  description: string;
  changeDelay?: number;
  readOnly?: boolean;
  hideLabel?: boolean;
  tooltipPlacement?: "top" | "right" | "bottom" | "left";
  size?: "xs" | "sm";
}

export const HorizontalTextInput = (props: HorizontalTextInputProps) => {
  const { id, defaultValue, name, onChange, description, readOnly, hideLabel = false, size = "sm" } = props;
  const [value, setValue] = useState(defaultValue);
  const [isExpanded, setIsExpanded] = useState(false);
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

  const handleClick = () => {
    if (!readOnly) {
      setIsExpanded(true);
    }
  };

  const handleBlur = () => {
    // Only collapse if the value is empty
    if (value.trim().length === 0) {
      setIsExpanded(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    // Allow users to collapse with Escape key
    if (e.key === "Escape") {
      setIsExpanded(false);
      e.preventDefault();
    }
  };

  if (readOnly) {
    return (
      <div style={{ position: "relative", flex: "1", minWidth: "12.5rem" }}>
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
          <ParamEditorReadOnlyValue preserveWhitespace>{value}</ParamEditorReadOnlyValue>
        </div>
      </div>
    );
  }

  return (
    <div style={{ position: "relative", flex: "1", minWidth: "12.5rem" }}>
      <div style={{ position: "relative", minHeight: "2rem" }}>
        {!isExpanded ? (
          <div
            className="pstdio-flex"
            style={{
              alignItems: "center",
              justifyContent: "space-between",
              height: "2rem",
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
              onClick={handleClick}
              onChange={(e) => handleChange(e.target.value)}
              onKeyUp={(e) => {
                if (e.key === "Enter") {
                  e.currentTarget.blur();
                }
              }}
            />
          </div>
        ) : (
          <div className="pstdio-expanded-text-field">
            {!hideLabel && (
              <div style={{ marginBottom: "var(--pstdio-space-lg)" }}>
                <ParamEditorLabel name={name} description={description} />
              </div>
            )}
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
              onKeyDown={handleKeyDown}
              rows={3}
              autoFocus
            />
          </div>
        )}
      </div>
    </div>
  );
};
