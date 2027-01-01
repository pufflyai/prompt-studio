import { Box } from "@chakra-ui/react";
import { SettingsParamRow } from "../settings/settings-param-row";
import type { Param, ParamValue, ParamValueMap, ResourceRefValue } from "./param-editor.types";
import { ParamEditorField } from "./param-editor-field";

export interface ParamEditorRowProps {
  param: Param;
  values?: ParamValueMap;
  onChange?: (id: string, value: ParamValue) => void;
  onPreview?: (id: string, value: ParamValue | undefined) => void;
  onOpenResource?: (ref: ResourceRefValue) => void;
  /** Text and number notification delay in milliseconds. Use 0 for forms that stage edits before saving. */
  changeDelay?: number;
  onOpenSelection?: () => void;
  readOnly?: boolean;
  fullWidth?: boolean;
  variant?: "default" | "small" | "settings";
}

/**
 * The padded field row every param surface is built from. Surfaces that compose
 * their own list of fields — a command dialog mixing built-in and host-supplied
 * controls — stack these instead of nesting one editor per field, so the whole
 * form keeps a single rhythm.
 */
export const ParamEditorRow = (props: ParamEditorRowProps) => {
  const { param, values = {}, onChange, onOpenResource, readOnly, fullWidth, variant = "default" } = props;
  if (variant === "settings") return <SettingsParamRow {...props} />;
  const small = variant === "small";

  return (
    <Box
      minW="0"
      maxW="full"
      px="sm"
      py={small ? "2xs" : "xs"}
      css={small ? { "--param-row-height": "1.5rem" } : undefined}
    >
      <ParamEditorField
        onOpenSelection={props.onOpenSelection}
        param={param}
        defaultValues={values}
        onChange={onChange ?? (() => undefined)}
        onPreview={props.onPreview}
        onOpenResource={onOpenResource}
        changeDelay={props.changeDelay}
        readOnly={readOnly}
        fullWidth={fullWidth}
        size={small ? "xs" : "sm"}
      />
    </Box>
  );
};
