import type { ComponentProps } from "react";
import type { InputGroup, Param, ParamValue, ParamValueMap, ResourceRefValue } from "./param-editor.types";
import { ParamEditorField } from "./param-editor-field";
import { isParamEditorHorizontalControl, isParamEditorRichControl } from "./param-editor-presentation";

export interface ParamEditorHorizontalProps {
  params?: Param[];
  groups?: InputGroup[];
  defaultValues: ParamValueMap;
  onChange: (id: string, value: ParamValue) => void;
  onOpenResource?: (ref: ResourceRefValue) => void;
  readOnly?: boolean;
  variant?: "default" | "small";
}

type HorizontalFieldProps = Omit<ComponentProps<typeof ParamEditorField>, "param">;

interface HorizontalGroupProps {
  group: InputGroup;
  params: Param[];
  fieldProps: HorizontalFieldProps;
  variant: "default" | "small";
  width?: "auto" | "100%";
}

const HorizontalGroupTitle = (props: { children: string }) => {
  const { children } = props;

  return (
    <p
      style={{
        minHeight: "0.75rem",
        color: "var(--ui-muted-foreground)",
        fontSize: "var(--pstdio-font-caption)",
        lineHeight: 1,
        letterSpacing: "0.08em",
        textTransform: "uppercase",
        margin: 0,
      }}
    >
      {children}
    </p>
  );
};

const HorizontalGroup = (props: HorizontalGroupProps) => {
  const { group, params, fieldProps, variant, width = "auto" } = props;

  const gap = variant === "small" ? "var(--pstdio-space-2xs)" : "var(--pstdio-space-xs)";
  return (
    <section className="pstdio-stack" aria-label={group.title} style={{ gap, alignItems: "start", minWidth: 0, width }}>
      <HorizontalGroupTitle>{group.title}</HorizontalGroupTitle>
      <div className="pstdio-row" style={{ gap, flexWrap: "wrap", alignItems: "start", minWidth: 0, width }}>
        {params.map((param) => (
          <ParamEditorField key={param.id} param={param} {...fieldProps} />
        ))}
      </div>
    </section>
  );
};

export const ParamEditorHorizontal = (props: ParamEditorHorizontalProps) => {
  const { params = [], groups = [], defaultValues, onChange, onOpenResource, readOnly, variant = "default" } = props;
  const horizontalParams = params.filter(isParamEditorHorizontalControl);
  const horizontalGroups = groups.map((group) => ({
    ...group,
    params: group.params.filter(isParamEditorHorizontalControl),
  }));
  const fieldProps: HorizontalFieldProps = {
    defaultValues,
    onChange,
    onOpenResource,
    readOnly,
    presentation: "horizontal",
    size: variant === "small" ? "xs" : "sm",
  };
  const compactParams = horizontalParams.filter((param) => !isParamEditorRichControl(param));
  const richParams = horizontalParams.filter(isParamEditorRichControl);
  const compactGroups = horizontalGroups
    .map((group) => ({ group, params: group.params.filter((param) => !isParamEditorRichControl(param)) }))
    .filter(({ params: groupParams }) => groupParams.length > 0);
  const richGroups = horizontalGroups
    .map((group) => ({ group, params: group.params.filter(isParamEditorRichControl) }))
    .filter(({ params: groupParams }) => groupParams.length > 0);
  const gap = variant === "small" ? "var(--pstdio-space-xs)" : "var(--pstdio-space-md)";
  const hasCompactControls = compactParams.length > 0 || compactGroups.length > 0;

  return (
    <div className="pstdio-stack" style={{ flex: 1, maxWidth: "100%", gap, minWidth: 0 }}>
      {hasCompactControls ? (
        <div className="pstdio-row" style={{ gap, flexWrap: "wrap", alignItems: "start", minWidth: 0 }}>
          {compactParams.map((param) => (
            <ParamEditorField key={param.id} param={param} {...fieldProps} />
          ))}
          {compactGroups.map(({ group, params: groupParams }) => (
            <HorizontalGroup
              key={group.id}
              group={group}
              params={groupParams}
              fieldProps={fieldProps}
              variant={variant}
            />
          ))}
        </div>
      ) : null}

      {richParams.map((param) => (
        <div key={param.id} style={{ width: "100%", minWidth: 0 }}>
          <ParamEditorField param={param} {...fieldProps} />
        </div>
      ))}

      {richGroups.map(({ group, params: groupParams }) => (
        <HorizontalGroup
          key={`${group.id}-rich`}
          group={group}
          params={groupParams}
          fieldProps={fieldProps}
          variant={variant}
          width="100%"
        />
      ))}
    </div>
  );
};
