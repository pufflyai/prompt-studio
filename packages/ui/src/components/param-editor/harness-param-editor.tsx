import type { AgentInfo } from "@pstdio/sdk/resources";
import { harnessParamOptionColor } from "./harness-param-colors";
import { type HarnessParamValues, resolveHarnessParamText, updateHarnessParamOverride } from "./harness-param-values";
import type { Param, ParamValueMap } from "./param-editor.types";
import { ParamEditorRow } from "./param-editor-row";

type HarnessParamsInfo = NonNullable<AgentInfo["params"]>;

interface HarnessParamEditorProps {
  schema: HarnessParamsInfo | undefined;
  defaults?: HarnessParamValues;
  overrides: HarnessParamValues;
  onOverridesChange: (next: HarnessParamValues) => void;
  variant?: "settings";
  disabled?: boolean;
  showCommandParams?: boolean;
}

const resolveParamValue = (
  key: string,
  descriptor: HarnessParamsInfo[string],
  defaults: HarnessParamValues | undefined,
  overrides: HarnessParamValues,
) => {
  const value = overrides[key] ?? defaults?.[key] ?? descriptor.defaultValue;
  if (value !== undefined) return value;
  return descriptor.type === "boolean" ? false : (descriptor.options[0]?.value ?? "");
};

const buildParam = (key: string, descriptor: HarnessParamsInfo[string]): Param => {
  const name = resolveHarnessParamText(key, descriptor.label);
  const description = resolveHarnessParamText("", descriptor.description) || undefined;

  if (descriptor.type === "boolean") {
    return { id: key, type: "boolean", name, description, defaultValue: descriptor.defaultValue ?? false };
  }

  return {
    id: key,
    type: "selection",
    name,
    description,
    defaultValue: descriptor.defaultValue ?? descriptor.options[0]?.value ?? "",
    options: descriptor.options.map((option) => ({
      id: option.value,
      name: option.label,
      icon: option.icon,
      color: harnessParamOptionColor(option.icon),
    })),
  };
};

export const HarnessParamEditor = (props: HarnessParamEditorProps) => {
  const { schema, defaults, overrides, onOverridesChange, disabled = false, showCommandParams = true } = props;
  const entries = Object.entries(schema ?? {}).filter(
    ([, descriptor]) => showCommandParams || descriptor.control !== "command",
  );
  if (entries.length === 0) return null;

  const params = entries.map(([key, descriptor]) => buildParam(key, descriptor));
  const values = Object.fromEntries(
    entries.map(([key, descriptor]) => [key, resolveParamValue(key, descriptor, defaults, overrides)]),
  ) as ParamValueMap;

  const handleChange = (key: string, value: unknown) => {
    if (typeof value !== "string" && typeof value !== "boolean") return;
    onOverridesChange(updateHarnessParamOverride(overrides, defaults, key, value));
  };

  return (
    <>
      {params.map((param) => (
        <ParamEditorRow
          variant={props.variant}
          key={param.id}
          param={param}
          values={values}
          readOnly={disabled}
          onChange={handleChange}
        />
      ))}
    </>
  );
};
