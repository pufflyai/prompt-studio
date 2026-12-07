import type { ReactNode } from "react";
import { ParamEditorFieldLabel } from "../param-editor/param-editor-field-label";

interface FilterValuePanelProps {
  children: ReactNode;
}

export const FilterValuePanel = (props: FilterValuePanelProps) => {
  const { children } = props;
  return (
    <div
      className="pstdio-stack"
      style={{
        height: "100%",
        minHeight: 0,
        gap: "var(--pstdio-space-md)",
        padding: "var(--pstdio-space-lg)",
        minWidth: 0,
      }}
    >
      <ParamEditorFieldLabel name="Value" />
      {children}
    </div>
  );
};
