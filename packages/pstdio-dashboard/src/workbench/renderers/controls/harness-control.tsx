import { Text } from "@chakra-ui/react";
import type { ControlValue, HarnessControl as HarnessControlDeclaration } from "@pstdio/sdk/extensions";
import { useTranslation } from "react-i18next";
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
  const { t: translate } = useTranslation("workbench");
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
    <Text textStyle="label/S/regular" color="fg.muted">
      {translate("harnessUnavailable")}
    </Text>
  );
};
