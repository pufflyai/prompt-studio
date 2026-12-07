import { Info } from "lucide-react";
import { Tooltip } from "../primitives/tooltip";
import "./param-editor-fields.css";

interface ParamEditorLabelProps {
  name: string;
  description?: string;
  compact?: boolean;
}

export const ParamEditorLabel = (props: ParamEditorLabelProps) => {
  const { name, description, compact = false } = props;

  return (
    <div className="pstdio-row" style={{ gap: "calc(var(--ui-spacing) * 1)", alignItems: "center", minWidth: 0 }}>
      <span className="pstdio-param-field-label" data-compact={compact || undefined}>
        {name}
      </span>
      {description ? (
        <Tooltip
          content={description}
          portalled={false}
          positioning={{ placement: "bottom-start", strategy: "fixed", hideWhenDetached: true }}
        >
          <Info
            className="pstdio-param-field-description"
            role="img"
            aria-label={`About ${name}`}
            aria-hidden={false}
            focusable="true"
            tabIndex={0}
            size={12}
          />
        </Tooltip>
      ) : null}
    </div>
  );
};
