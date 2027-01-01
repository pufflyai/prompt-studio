import { Stack } from "@chakra-ui/react";
import type { HarnessControl } from "@pstdio/sdk/extensions";
import { Fragment, type ReactNode } from "react";
import type { InputGroup, Param, ParamValue, ParamValueMap, ResourceRefValue } from "./param-editor.types";
import { ParamEditorSection } from "./param-editor-section";
import { useParamEditorValues } from "./param-editor-values";

export interface ParamEditorProps {
  params?: Param[];
  groups?: InputGroup[];
  defaultValues?: ParamValueMap;
  onChange?: (id: string, value: ParamValue) => void;
  /** Follows a number or color while it changes, before `onChange`. Without a value, it ended unchanged. */
  onPreview?: (id: string, value: ParamValue | undefined) => void;
  onOpenResource?: (ref: ResourceRefValue) => void;
  /** Renders host-backed harness rows in place of the standard parameter row. */
  renderHarnessControl?: (param: HarnessControl) => ReactNode;
  /** Host content below a group’s controls, inside its collapsible section. */
  renderGroupFooter?: (group: InputGroup) => ReactNode;
  /** Settings variant only: host actions at the end of a group’s heading. */
  renderGroupActions?: (group: InputGroup) => ReactNode;
  /** Replace a section with a host-managed inline form. */
  renderGroupForm?: (group: InputGroup) => ReactNode;
  /** Text and number notification delay in milliseconds. Use 0 for forms that stage edits before saving. */
  changeDelay?: number;
  readOnly?: boolean;
  fullWidth?: boolean;
  variant?: "default" | "small" | "settings";
  /** Problems with saved changes, by parameter id. Each shows below its own control. */
  errors?: Readonly<Record<string, string>>;
  onDismissError?: (id: string) => void;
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

  // Untitled rows continue the previous heading. Keep adjacent action groups together.
  const compact = variant === "settings" && groups.some((group) => !group.title);
  const spacing = compact ? "sm" : "2xl";
  return (
    <Stack
      flex="1"
      minW="0"
      maxW="full"
      gap={variant === "settings" ? spacing : "0"}
      css={
        compact
          ? {
              "& > [data-settings-group]:not(:first-child)[aria-labelledby]": {
                borderTopWidth: "1px",
                borderColor: "border.subtle",
                pt: "md",
              },
            }
          : undefined
      }
    >
      {params.length > 0 ? (
        <ParamEditorSection
          params={params}
          defaultValues={values}
          onChange={handleChange}
          onPreview={props.onPreview}
          onOpenResource={onOpenResource}
          renderHarnessControl={props.renderHarnessControl}
          changeDelay={props.changeDelay}
          errors={props.errors}
          onDismissError={props.onDismissError}
          readOnly={readOnly}
          fullWidth={fullWidth}
          variant={variant}
          isFirst
        />
      ) : null}
      {groups.map((group, index) => (
        <Fragment key={group.id}>
          {props.renderGroupForm?.(group) ?? (
            <ParamEditorSection
              footer={props.renderGroupFooter?.(group)}
              actions={props.renderGroupActions?.(group)}
              title={group.title}
              appearance={group.appearance}
              description={group.description}
              params={group.params}
              defaultValues={values}
              onChange={handleChange}
              onPreview={props.onPreview}
              onOpenResource={onOpenResource}
              renderHarnessControl={props.renderHarnessControl}
              changeDelay={props.changeDelay}
              errors={props.errors}
              onDismissError={props.onDismissError}
              readOnly={readOnly}
              fullWidth={fullWidth}
              variant={variant}
              collapsible={group.collapsible}
              defaultCollapsed={group.defaultCollapsed}
              isFirst={params.length === 0 && index === 0}
            />
          )}
        </Fragment>
      ))}
    </Stack>
  );
};
