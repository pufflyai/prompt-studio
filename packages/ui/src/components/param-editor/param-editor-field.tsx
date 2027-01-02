import { Box, Flex } from "@chakra-ui/react";
import type { SettingsControlProps } from "../settings/settings-list";
import { BooleanInput } from "./inputs/boolean-input";
import { ColorInput } from "./inputs/color-input";
import { DateInput } from "./inputs/date-input";
import { HorizontalTextInput } from "./inputs/horizontal-text-input";
import { MarkdownInput } from "./inputs/markdown-input";
import { NumberInput } from "./inputs/number-input";
import { ResourceInput } from "./inputs/resource-input";
import { SelectionInput } from "./inputs/selection-input";
import { TextInput } from "./inputs/text-input";
import { TokensInput } from "./inputs/tokens-input";
import type { Param, ParamValue, ParamValueMap, ResourceRefValue } from "./param-editor.types";
import { ParamEditorAdvancedField } from "./param-editor-advanced-field";
import { ParamEditorLabel } from "./param-editor-label";
import { isParamEditorGrowingControl, isParamEditorRichControl } from "./param-editor-presentation";
import { ParamEditorReadOnlyField } from "./param-editor-read-only-field";
import { ParamEditorReadOnlyValue } from "./param-editor-read-only-value";
import { resolveParamValue } from "./resolve-param-value";

interface ParamEditorFieldProps {
  param: Param;
  defaultValues: ParamValueMap;
  onChange: (id: string, value: ParamValue) => void;
  onPreview?: (id: string, value: ParamValue | undefined) => void;
  onOpenResource?: (ref: ResourceRefValue) => void;
  /** Text and number notification delay in milliseconds. Use 0 for forms that stage edits before saving. */
  changeDelay?: number;
  onOpenSelection?: () => void;
  readOnly?: boolean;
  fullWidth?: boolean;
  controlProps?: SettingsControlProps;
  hideLabel?: boolean;
  presentation?: "stacked" | "horizontal";
  size?: "xs" | "sm";
}

const PropertyField = (props: { param: Extract<Param, { type: "property" }>; fullWidth?: boolean }) => {
  const { param, fullWidth } = props;

  if (fullWidth) {
    return (
      <Box>
        <Box mb="xs">
          <ParamEditorLabel name={param.name} description={param.description} />
        </Box>
        <ParamEditorReadOnlyValue>{param.value}</ParamEditorReadOnlyValue>
      </Box>
    );
  }

  return (
    <Flex alignItems="center" justifyContent="space-between" minHeight="var(--param-row-height, 2rem)" gap="xs">
      <ParamEditorLabel name={param.name} description={param.description} />
      <ParamEditorReadOnlyValue>{param.value}</ParamEditorReadOnlyValue>
    </Flex>
  );
};

export const ParamEditorField = (props: ParamEditorFieldProps) => {
  const {
    param,
    defaultValues,
    onChange,
    onOpenResource,
    readOnly,
    fullWidth: requestedFullWidth = false,
    presentation = "stacked",
    size = "sm",
  } = props;
  const fullWidth = requestedFullWidth && isParamEditorGrowingControl(param);
  const horizontal = presentation === "horizontal";
  // Compact rows keep a value beside its label instead of below it.
  const readOnlyFullWidth = horizontal || size === "xs" ? false : fullWidth;
  const richControl = isParamEditorRichControl(param);
  const common = {
    id: param.id,
    readOnly: readOnly || param.readOnly,
    onChange,
    fullWidth: horizontal ? richControl : fullWidth,
    size,
  };

  switch (param.type) {
    case "number":
      return (
        <NumberInput
          controlProps={props.controlProps}
          changeDelay={props.changeDelay}
          onDraft={(value) => props.onPreview?.(param.id, value)}
          {...common}
          disabled={param.enabledBy !== undefined && defaultValues[param.enabledBy] !== true}
          name={param.name}
          description={param.description || ""}
          defaultValue={resolveParamValue(defaultValues, param.id, param.defaultValue)}
          min={param.min}
          max={param.max}
          step={param.step}
          hideLabel={horizontal}
          hideSlider={horizontal}
        />
      );
    case "boolean":
      return (
        <BooleanInput
          {...common}
          name={param.name}
          description={param.description}
          defaultValue={resolveParamValue(defaultValues, param.id, param.defaultValue)}
          hideLabel={horizontal}
        />
      );
    case "text":
      if (horizontal && !props.controlProps && param.singleLine !== false) {
        return (
          <HorizontalTextInput
            changeDelay={props.changeDelay}
            {...common}
            name={param.name}
            description={param.description || ""}
            defaultValue={resolveParamValue(defaultValues, param.id, param.defaultValue)}
            hideLabel
          />
        );
      }
      return (
        <TextInput
          controlProps={props.controlProps}
          hideLabel={param.hideLabel}
          changeDelay={props.changeDelay}
          {...common}
          name={param.name}
          description={param.description || ""}
          defaultValue={resolveParamValue(defaultValues, param.id, param.defaultValue)}
          singleLine={param.singleLine}
          rows={param.rows}
        />
      );
    case "tokens":
      return (
        <TokensInput
          {...param}
          {...common}
          defaultValue={resolveParamValue(defaultValues, param.id, param.defaultValue)}
          hideLabel={param.hideLabel || props.hideLabel || horizontal}
        />
      );
    case "markdown":
      return (
        <MarkdownInput
          hideLabel={props.hideLabel}
          id={param.id}
          name={param.name}
          description={param.description}
          defaultValue={resolveParamValue(defaultValues, param.id, param.defaultValue)}
          placeholder={param.placeholder}
          readOnly={common.readOnly}
          presentation={presentation}
          size={size}
          onChange={onChange}
        />
      );
    case "selection":
      return (
        <SelectionInput
          onOpen={props.onOpenSelection}
          controlProps={props.controlProps}
          {...common}
          name={param.name}
          description={param.description || ""}
          defaultValue={resolveParamValue(defaultValues, param.id, param.defaultValue)}
          options={param.options}
          multiSelect={param.multiSelect}
          placeholder={param.placeholder}
          clearable={param.clearable}
          disabled={param.disabled}
          searchable={param.searchable}
          allowCustomValues={param.allowCustomValues}
          searchPlaceholder={param.searchPlaceholder}
          emptyText={param.emptyText}
          group={
            param.group
              ? {
                  ...param.group,
                  defaultValue: resolveParamValue(defaultValues, param.group.id, param.group.defaultValue),
                }
              : undefined
          }
          hideLabel={horizontal}
        />
      );
    case "date":
      return (
        <DateInput
          controlProps={props.controlProps}
          {...common}
          name={param.name}
          description={param.description || ""}
          defaultValue={resolveParamValue(defaultValues, param.id, param.defaultValue)}
          min={param.min}
          max={param.max}
          hideLabel={horizontal}
        />
      );
    case "color":
      return (
        <ColorInput
          {...common}
          onDraft={(value) => props.onPreview?.(param.id, value)}
          name={param.name}
          description={param.description || ""}
          defaultValue={resolveParamValue(defaultValues, param.id, param.defaultValue)}
          hideLabel={horizontal}
        />
      );
    case "property":
      return <PropertyField param={param} fullWidth={readOnlyFullWidth} />;
    case "readOnly":
      return <ParamEditorReadOnlyField param={param} fullWidth={readOnlyFullWidth} />;
    case "resource":
      return (
        <ResourceInput
          hideLabel={props.hideLabel}
          {...common}
          name={param.name}
          description={param.description}
          defaultValue={resolveParamValue(defaultValues, param.id, param.defaultValue)}
          options={param.options}
          multiSelect={param.multiSelect}
          editable={param.editable}
          placeholder={param.placeholder}
          emptyText={param.emptyText}
          onOpenResource={onOpenResource}
          presentation={presentation}
        />
      );
    case "range":
    case "segmented":
    case "actions":
    case "anchorGrid":
    case "vector":
    case "fileUpload":
      return (
        <ParamEditorAdvancedField
          hideLabel={props.hideLabel}
          param={param}
          defaultValues={defaultValues}
          onChange={onChange}
          readOnly={readOnly}
          fullWidth={fullWidth}
          presentation={presentation}
          size={size}
        />
      );
    default:
      return null;
  }
};
