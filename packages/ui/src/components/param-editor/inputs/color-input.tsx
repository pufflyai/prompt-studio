import { ColorEditor } from "@pstdio/ui-core/components";
import { useEffect, useRef, useState } from "react";
import { useScopedPopover } from "@/utils/use-scoped-popover";
import { ParamEditorLabel } from "../param-editor-label";
import { ParamEditorReadOnlyValue } from "../param-editor-read-only-value";

interface ColorInputProps {
  id: string;
  defaultValue: string;
  name: string;
  onChange: (id: string, value: string) => void;
  description: string;
  readOnly?: boolean;
  hideLabel?: boolean;
  tooltipPlacement?: "top" | "right" | "bottom" | "left";
  fullWidth?: boolean;
  size?: "xs" | "sm";
}

export const ColorInput = (props: ColorInputProps) => {
  const { popover, contentRef } = useScopedPopover();
  const {
    id,
    defaultValue,
    name,
    onChange,
    description,
    readOnly,
    hideLabel = false,
    fullWidth = false,
    size = "sm",
  } = props;
  const [value, setValue] = useState(defaultValue);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleChange = (nextColor: string) => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => onChange(id, nextColor), 540);
  };

  useEffect(() => {
    setValue(defaultValue);
  }, [defaultValue]);

  const handleChange = (nextColor: string) => {
    setValue(nextColor);
    // Parameter values have historically been saved as opaque RGB hex.
    scheduleChange(nextColor.slice(0, 7).toUpperCase());
  };

  if (readOnly) {
    const valueElement = (
      <ParamEditorReadOnlyValue>
        <div className="pstdio-flex" style={{ alignItems: "center", gap: "var(--pstdio-space-md)" }}>
          <span
            aria-hidden
            style={{ width: "0.75rem", height: "0.75rem", borderRadius: "var(--ui-radius)", background: value }}
          />
          <span>{value}</span>
        </div>
      </ParamEditorReadOnlyValue>
    );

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

  const picker = (
    <ColorEditor
      label={name}
      size={size}
      value={value}
      format="hex"
      onValueChange={handleChange}
      popover={popover}
      popoverContentRef={contentRef}
      style={{ width: fullWidth ? "100%" : "8.75rem", maxWidth: "100%" }}
    />
  );

  return (
    <div>
      {fullWidth ? (
        <div>
          {!hideLabel && (
            <div style={{ marginBottom: "var(--pstdio-space-md)" }}>
              <ParamEditorLabel name={name} description={description} />
            </div>
          )}
          {picker}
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
          {picker}
        </div>
      )}
    </div>
  );
};
