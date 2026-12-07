import { Button } from "@ui-sdk/react/button";
import { Collapsible, CollapsiblePanel } from "@ui-sdk/react/collapsible";
import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import type { Param, ParamValue, ParamValueMap, ResourceRefValue } from "./param-editor.types";
import { ParamEditorRow } from "./param-editor-row";
import "./param-editor-fields.css";

interface ParamEditorSectionProps {
  title?: string;
  description?: string;
  params: Param[];
  defaultValues: ParamValueMap;
  onChange: (id: string, value: ParamValue) => void;
  onOpenResource?: (ref: ResourceRefValue) => void;
  /** Text and number notification delay in milliseconds. Use 0 for forms that stage edits before saving. */
  changeDelay?: number;
  readOnly?: boolean;
  fullWidth?: boolean;
  collapsible?: boolean;
  defaultCollapsed?: boolean;
  isFirst?: boolean;
  variant?: "default" | "small";
}

const ParamEditorSectionTitle = (props: { title: string; description?: string }) => {
  const { title, description } = props;

  return (
    <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xs)", minWidth: 0, textAlign: "left" }}>
      <span className="pstdio-param-section-title">{title}</span>
      {description ? <span className="pstdio-param-section-description">{description}</span> : null}
    </div>
  );
};

const ParamEditorSectionHeader = (props: {
  title: string;
  description?: string;
  open: boolean;
  collapsible?: boolean;
  contentId: string;
  onToggle: () => void;
}) => {
  const { title, description, open, collapsible, contentId, onToggle } = props;

  if (!collapsible) {
    return (
      <div
        className="pstdio-flex"
        style={{
          alignItems: "center",
          justifyContent: "space-between",
          minHeight: "2.25rem",
          paddingInline: "var(--pstdio-space-lg)",
          paddingBlock: "var(--pstdio-space-md)",
        }}
      >
        <ParamEditorSectionTitle title={title} description={description} />
      </div>
    );
  }

  return (
    <Button
      className="pstdio-param-section-trigger"
      aria-controls={contentId}
      aria-expanded={open}
      onClick={onToggle}
      data-size="xs"
      data-variant="ghost"
    >
      <ParamEditorSectionTitle title={title} description={description} />
      <ChevronDown size={14} aria-hidden />
    </Button>
  );
};

const ParamEditorSectionBody = (props: Omit<ParamEditorSectionProps, "title" | "description" | "collapsible">) => {
  const { params, defaultValues, onChange, onOpenResource, readOnly, fullWidth, defaultCollapsed, isFirst, variant } =
    props;
  const sectionPadding = defaultCollapsed || isFirst ? "var(--pstdio-space-2xs)" : "var(--pstdio-space-xs)";

  return (
    <div className="pstdio-stack" style={{ gap: 0, paddingBlock: variant === "small" ? 0 : sectionPadding }}>
      {params.map((param) => (
        <ParamEditorRow
          key={param.id}
          param={param}
          values={defaultValues}
          onChange={onChange}
          onOpenResource={onOpenResource}
          changeDelay={props.changeDelay}
          readOnly={readOnly}
          fullWidth={fullWidth}
          variant={variant}
        />
      ))}
    </div>
  );
};

export const ParamEditorSection = (props: ParamEditorSectionProps) => {
  const {
    title,
    description,
    params,
    defaultValues,
    onChange,
    onOpenResource,
    readOnly,
    fullWidth,
    collapsible,
    defaultCollapsed = false,
    isFirst = false,
    variant = "default",
  } = props;
  const contentId = useId();
  const [open, setOpen] = useState(!defaultCollapsed);
  const hasTitle = Boolean(title);
  const canCollapse = Boolean(hasTitle && collapsible);
  const contentOpen = canCollapse ? open : true;

  return (
    <section
      className="pstdio-stack"
      style={{
        gap: 0,
        borderTopWidth: isFirst ? "0" : "1px",
        borderTopStyle: "solid",
        borderColor: "var(--pstdio-border-subtle)",
        minWidth: 0,
      }}
    >
      {title ? (
        <ParamEditorSectionHeader
          title={title}
          description={description}
          open={contentOpen}
          collapsible={canCollapse}
          contentId={contentId}
          onToggle={() => setOpen((current) => !current)}
        />
      ) : null}
      <Collapsible open={contentOpen}>
        <CollapsiblePanel id={contentId} keepMounted>
          <ParamEditorSectionBody
            params={params}
            defaultValues={defaultValues}
            onChange={onChange}
            onOpenResource={onOpenResource}
            changeDelay={props.changeDelay}
            readOnly={readOnly}
            fullWidth={fullWidth}
            defaultCollapsed={defaultCollapsed}
            isFirst={isFirst}
            variant={variant}
          />
        </CollapsiblePanel>
      </Collapsible>
    </section>
  );
};
