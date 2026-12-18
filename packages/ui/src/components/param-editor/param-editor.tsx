import { Stack } from "@chakra-ui/react";
import type { HarnessControl } from "@pstdio/sdk/extensions";
import type { ReactNode } from "react";
import type { InputGroup, Param, ParamValue, ParamValueMap, ResourceRefValue } from "./param-editor.types";
import { ParamEditorSection } from "./param-editor-section";
import { useParamEditorValues } from "./param-editor-values";

export interface ParamEditorProps {
  params?: Param[];
  groups?: InputGroup[];
  defaultValues?: ParamValueMap;
  onChange?: (id: string, value: ParamValue) => void;
  onOpenResource?: (ref: ResourceRefValue) => void;
  /** Renders host-backed harness rows in place of the standard parameter row. */
  renderHarnessControl?: (param: HarnessControl) => ReactNode;
  /** Host content below a group’s controls, inside its collapsible section. */
  renderGroupFooter?: (group: InputGroup) => ReactNode;
  /** Settings variant only: host actions at the end of a group’s heading. */
  renderGroupActions?: (group: InputGroup) => ReactNode;
  /** Text and number notification delay in milliseconds. Use 0 for forms that stage edits before saving. */
  changeDelay?: number;
  readOnly?: boolean;
  fullWidth?: boolean;
  variant?: "default" | "small" | "settings";
}

export const ParamEditor = (props: ParamEditorProps) => {
  const {
    params = [],
    groups = [],
    defaultValues = {},
    onChange,
    onOpenResource,
    readOnly,
    fullWidth = false,
    variant = "default",
  } = props;
  const { values, onChange: handleChange } = useParamEditorValues(params, groups, defaultValues, onChange);

  return (
    <Stack flex="1" minW="0" maxW="full" gap={variant === "settings" ? "2xl" : "0"}>
      {params.length > 0 ? (
        <ParamEditorSection
          params={params}
          defaultValues={values}
          onChange={handleChange}
          onOpenResource={onOpenResource}
          renderHarnessControl={props.renderHarnessControl}
          changeDelay={props.changeDelay}
          readOnly={readOnly}
          fullWidth={fullWidth}
          variant={variant}
          isFirst
        />
      ) : null}
      {groups.map((group, index) => (
        <ParamEditorSection
          key={group.id}
          footer={props.renderGroupFooter?.(group)}
          actions={props.renderGroupActions?.(group)}
          title={group.title}
          description={group.description}
          params={group.params}
          defaultValues={values}
          onChange={handleChange}
          onOpenResource={onOpenResource}
          renderHarnessControl={props.renderHarnessControl}
          changeDelay={props.changeDelay}
          readOnly={readOnly}
          fullWidth={fullWidth}
          variant={variant}
          collapsible={group.collapsible}
          defaultCollapsed={group.defaultCollapsed}
          isFirst={params.length === 0 && index === 0}
        />
      ))}
    </Stack>
  );
};
