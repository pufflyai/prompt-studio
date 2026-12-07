import { Button, Collapsible, Icon, Stack, Text } from "@chakra-ui/react";
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import type { Param, ParamValue, ParamValueMap, ResourceRefValue } from "./param-editor.types";
import { ParamEditorRow } from "./param-editor-row";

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
      <Text textStyle="label/M/medium" color="fg" truncate>
        {title}
      </Text>
      {description ? (
        <Text textStyle="label/XS/regular" color="fg.muted" lineClamp={2}>
          {description}
        </Text>
      ) : null}
    </div>
  );
};

const ParamEditorSectionHeader = (props: {
  title: string;
  description?: string;
  open: boolean;
  collapsible?: boolean;
  onToggle: () => void;
}) => {
  const { title, description, open, collapsible, onToggle } = props;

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
      aria-expanded={open}
      borderRadius="0"
      height="auto"
      justifyContent="space-between"
      minHeight="2.25rem"
      onClick={onToggle}
      px="sm"
      py="xs"
      size="xs"
      variant="ghost"
      width="full"
      _expanded={{ bg: "transparent" }}
    >
      <ParamEditorSectionTitle title={title} description={description} />
      <Icon
        as={ChevronDown}
        boxSize="14px"
        color="fg.muted"
        flexShrink={0}
        transform={open ? "rotate(0deg)" : "rotate(-90deg)"}
        transition="transform 120ms ease"
      />
    </Button>
  );
};

const ParamEditorSectionBody = (props: Omit<ParamEditorSectionProps, "title" | "description" | "collapsible">) => {
  const { params, defaultValues, onChange, onOpenResource, readOnly, fullWidth, defaultCollapsed, isFirst, variant } =
    props;
  let sectionPadding = defaultCollapsed || isFirst ? "2xs" : "xs";
  if (variant === "small") sectionPadding = "none";

  return (
    <Stack gap="0" py={sectionPadding}>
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
    </Stack>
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
          onToggle={() => setOpen((current) => !current)}
        />
      ) : null}
      <Collapsible.Root open={contentOpen}>
        <Collapsible.Content>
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
        </Collapsible.Content>
      </Collapsible.Root>
    </section>
  );
};
