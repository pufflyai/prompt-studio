import { Text } from "@chakra-ui/react";
import type {
  ControlValue,
  ControlValueMap,
  HarnessControl as HarnessControlDeclaration,
} from "@pstdio/sdk/extensions";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { CommandParamFieldRenderer } from "../../shell/command-palette/command-param-field";

interface HarnessControlProps {
  param: HarnessControlDeclaration;
  presentation?: "chat" | "settings";
  value: ControlValue;
  values?: ControlValueMap;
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
  const condition = param.enabledBySelection;
  const disabled =
    readOnly || Boolean(param.readOnly) || Boolean(condition && props.values?.[condition.id] !== condition.value);
  const field = renderParamField?.({
    entry: { key: param.id, label: param.name, description: param.description, type: "harness", required: true },
    value: JSON.stringify(value),
    harness: {
      presentation: props.presentation,
      lockIdentity: param.lockIdentity,
      preserveSettings: param.preserveSettings,
      settingsMode: param.settingsMode,
      requires: param.requires,
    },
    disabled,
    onChange: (next) => {
      if (!disabled && typeof next === "string") onChange(JSON.parse(next));
    },
  });
  return field || <HarnessUnavailable />;
};
