import { Box } from "@chakra-ui/react";
import { ParamEditorField } from "../param-editor/param-editor-field";
import { ReadOnlyContent } from "../param-editor/param-editor-read-only-field";
import { ParamEditorReadOnlyValue } from "../param-editor/param-editor-read-only-value";
import type { ParamEditorRowProps } from "../param-editor/param-editor-row";
import { resolveParamValue } from "../param-editor/resolve-param-value";
import { SettingsField, SettingsRow } from "./settings-list";

// Keep the parameter schema and editing semantics while using the shared settings layout.
export const SettingsParamRow = (props: ParamEditorRowProps) => {
  const { param, values = {}, onChange, onOpenResource, readOnly, changeDelay } = props;
  const row = { label: param.name, description: param.description };
  if (param.type === "boolean") {
    return (
      <SettingsField
        field={{
          ...row,
          id: param.id,
          type: "boolean",
          disabled: readOnly || param.readOnly,
          value: resolveParamValue(values, param.id, param.defaultValue),
          onChange: (value) => onChange?.(param.id, value),
        }}
      />
    );
  }
  if (param.type === "property")
    return (
      <SettingsRow {...row} wide>
        <ParamEditorReadOnlyValue overflowWrap="anywhere">{param.value}</ParamEditorReadOnlyValue>
      </SettingsRow>
    );
  if (param.type === "readOnly")
    return (
      <SettingsRow {...row} wide>
        <ReadOnlyContent value={param.value} />
      </SettingsRow>
    );
  const field = {
    param,
    defaultValues: values,
    onChange: onChange ?? (() => {}),
    onOpenResource,
    readOnly,
    changeDelay,
    onOpenSelection: props.onOpenSelection,
  };
  if (param.type === "text" || param.type === "number" || param.type === "selection" || param.type === "date") {
    const disabled =
      (param.type === "selection" && param.disabled) ||
      (param.type === "number" && param.enabledBy !== undefined && values[param.enabledBy] !== true);
    return (
      <SettingsRow {...row} wide={param.type !== "number"} disabled={disabled}>
        {(control) => (
          <Box minW="0" maxW="full" w={param.type === "text" ? "52" : undefined}>
            <ParamEditorField {...field} presentation="horizontal" controlProps={control} />
          </Box>
        )}
      </SettingsRow>
    );
  }
  // These controls need their full editor even when their label lives in the row.
  const stacked =
    param.type === "anchorGrid" || param.type === "vector" || param.type === "resource" || param.type === "markdown";
  return (
    <SettingsRow {...row} wide>
      <ParamEditorField {...field} presentation={stacked ? "stacked" : "horizontal"} hideLabel />
    </SettingsRow>
  );
};
