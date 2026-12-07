import type { ControlValue, HarnessControl as HarnessControlDeclaration } from "@pstdio/sdk/extensions";
import type { CommandParamFieldRenderer } from "../../shell/command-palette/command-param-field";

interface HarnessControlProps {
  param: HarnessControlDeclaration;
  presentation?: "chat";
  value: ControlValue;
  readOnly: boolean;
  renderParamField?: CommandParamFieldRenderer;
  onChange: (value: ControlValue) => void;
}

export const HarnessControl = (props: HarnessControlProps) => {
  const { param, value, readOnly, renderParamField, onChange } = props;
  const field = renderParamField?.({
    entry: { key: param.id, label: param.name, description: param.description, type: "harness", required: true },
    value: JSON.stringify(value),
    harness: {
      presentation: props.presentation,
      lockIdentity: param.lockIdentity,
      preserveSettings: param.preserveSettings,
      settingsMode: param.settingsMode,
    },
    disabled: readOnly || Boolean(param.readOnly),
    onChange: (next) => {
      if (!readOnly && !param.readOnly && typeof next === "string") onChange(JSON.parse(next));
    },
  });
  if (field) return field;
  return (
    <p className="dashboard-label-small" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
      Harness selection is unavailable in this host.
    </p>
  );
};
