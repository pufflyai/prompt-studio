import { Text } from "@chakra-ui/react";
import type { ControlValue, HarnessControl as HarnessControlDeclaration } from "@pstdio/sdk/extensions";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { CommandParamFieldRenderer } from "../../shell/command-palette/command-param-field";

interface HarnessControlProps {
  param: HarnessControlDeclaration;
  presentation?: "chat" | "settings";
  value: ControlValue;
  readOnly: boolean;
  renderParamField?: CommandParamFieldRenderer;
  onChange: (value: ControlValue) => void;
}

const HarnessUnavailable = () => {
  const { t: translate } = useWorkbenchTranslation();
  return (
    <Text textStyle="label/S/regular" color="fg.muted">
      {translate("harnessUnavailable")}
    </Text>
  );
};

export const HarnessControl = (props: HarnessControlProps) => {
  const { param, value, readOnly, renderParamField, onChange } = props;
  const field = renderParamField?.({
    entry: { key: param.id, label: param.name, description: param.description, type: "harness", required: true },
    value: JSON.stringify(value),
    harness: {
      presentation: props.presentation,
      lockIdentity: param.lockIdentity,
      preserveSettings: param.preserveSettings,
      ...(param.profileReferences && { profileReferences: true }),
      settingsMode: param.settingsMode,
      requires: param.requires,
    },
    disabled: readOnly || Boolean(param.readOnly),
    onChange: (next) => {
      if (!readOnly && !param.readOnly && typeof next === "string") onChange(JSON.parse(next));
    },
  });
  return field || <HarnessUnavailable />;
};
