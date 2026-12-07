import type { ReactNode } from "react";
import { ParamEditorFieldLabel } from "./param-editor-field-label";

type ControlItemOrientation = "auto" | "inline" | "stacked";

interface ParamEditorControlItemProps {
  name?: string;
  description?: string;
  hideLabel?: boolean;
  fullWidth?: boolean;
  /** `auto` renders inline when compact and stacked when full-width. */
  orientation?: ControlItemOrientation;
  /** Rendered on the label row, right-aligned (e.g. an editable value readout). */
  labelTrailing?: ReactNode;
  children: ReactNode;
}

// Shared row scaffold for control layouts: a labelled control that renders either
// inline (label left / control right) or stacked (label above the control).
export const ParamEditorControlItem = (props: ParamEditorControlItemProps) => {
  const {
    name,
    description,
    hideLabel = false,
    fullWidth = false,
    orientation = "auto",
    labelTrailing,
    children,
  } = props;

  const label = hideLabel || !name ? null : <ParamEditorFieldLabel name={name} description={description} />;
  const autoOrientation = fullWidth ? "stacked" : "inline";
  const resolved = orientation === "auto" ? autoOrientation : orientation;

  if (resolved === "stacked") {
    const header = label || labelTrailing;
    return (
      <div style={{ minWidth: 0 }}>
        {header ? (
          <div
            className="pstdio-flex"
            style={{
              alignItems: "center",
              justifyContent: "space-between",
              gap: "var(--pstdio-space-md)",
              marginBottom: "var(--pstdio-space-md)",
              minWidth: 0,
            }}
          >
            {label}
            {labelTrailing}
          </div>
        ) : null}
        {children}
      </div>
    );
  }

  return (
    <div
      className="pstdio-flex"
      style={{
        alignItems: "center",
        justifyContent: "space-between",
        minHeight: "2rem",
        gap: "var(--pstdio-space-md)",
        minWidth: 0,
      }}
    >
      {label}
      <div className="pstdio-flex" style={{ alignItems: "center", gap: "var(--pstdio-space-md)", minWidth: 0 }}>
        {labelTrailing}
        {children}
      </div>
    </div>
  );
};
