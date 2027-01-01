import { Badge, Box, Button, Collapsible, Flex, Icon, Stack, Text } from "@chakra-ui/react";
import type { HarnessControl } from "@pstdio/sdk/extensions";
import { Check, ChevronDown } from "lucide-react";
import { Fragment, type ReactNode, useState } from "react";
import { AlertMessage } from "@/components/primitives/alert";
import { SectionHeading } from "../list-row/section-heading";
import { getIconComponent } from "../primitives/icon-options";
import { SettingsGroup } from "../settings/settings-list";
import type { Param, ParamValue, ParamValueMap, ResourceRefValue } from "./param-editor.types";
import { ParamEditorRow } from "./param-editor-row";

interface ParamEditorSectionProps {
  footer?: ReactNode;
  /** Settings variant only: group actions at the end of the heading. */
  actions?: ReactNode;
  title?: string;
  appearance?: { icon: string; color: string };
  description?: string;
  params: Param[];
  defaultValues: ParamValueMap;
  onChange: (id: string, value: ParamValue) => void;
  onPreview?: (id: string, value: ParamValue | undefined) => void;
  onOpenResource?: (ref: ResourceRefValue) => void;
  renderHarnessControl?: (param: HarnessControl) => ReactNode;
  /** Text and number notification delay in milliseconds. Use 0 for forms that stage edits before saving. */
  changeDelay?: number;
  readOnly?: boolean;
  fullWidth?: boolean;
  collapsible?: boolean;
  defaultCollapsed?: boolean;
  isFirst?: boolean;
  variant?: "default" | "small" | "settings";
  errors?: Readonly<Record<string, string>>;
  onDismissError?: (id: string) => void;
}

const ParamEditorSectionTitle = (props: { title: string; description?: string }) => {
  const { title, description } = props;

  return (
    <Stack gap="2xs" minW="0" textAlign="left">
      <Text textStyle="label/M/medium" color="fg" truncate>
        {title}
      </Text>
      {description ? (
        <Text textStyle="label/XS/regular" color="fg.muted" lineClamp={2}>
          {description}
        </Text>
      ) : null}
    </Stack>
  );
};

const ParamEditorSectionHeader = (props: {
  title: string;
  description?: string;
  open: boolean;
  collapsible?: boolean;
  /** Match the headings of the lists beside this form. A tool's compact inspector keeps its own rows. */
  listHeading?: boolean;
  onToggle: () => void;
}) => {
  const { title, description, open, collapsible, listHeading, onToggle } = props;

  if (!collapsible) {
    return (
      <Flex alignItems="center" justifyContent="space-between" minHeight="2.25rem" px="sm" py="xs">
        <ParamEditorSectionTitle title={title} description={description} />
      </Flex>
    );
  }

  if (listHeading) {
    return (
      <Button
        aria-expanded={open}
        h="7"
        px="sm"
        size="xs"
        variant="ghost"
        width="full"
        _expanded={{ bg: "transparent", _hover: { bg: "bg.hover" } }}
        onClick={onToggle}
      >
        <SectionHeading label={title} expanded={open} />
      </Button>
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
    <Stack gap="0" py={variant === "settings" ? "0" : sectionPadding}>
      {params.map((param) => (
        <Fragment key={param.id}>
          {param.type === "harness" && props.renderHarnessControl ? (
            props.renderHarnessControl(param)
          ) : (
            <ParamEditorRow
              param={param}
              values={defaultValues}
              onChange={onChange}
              onPreview={props.onPreview}
              onOpenResource={onOpenResource}
              changeDelay={props.changeDelay}
              readOnly={readOnly}
              fullWidth={fullWidth}
              variant={variant}
            />
          )}
          {props.errors?.[param.id] && (
            <Box px={variant === "settings" ? "0" : "sm"} pb="xs">
              <AlertMessage
                compact
                status="error"
                title={props.errors[param.id]}
                onClose={props.onDismissError && (() => props.onDismissError?.(param.id))}
              />
            </Box>
          )}
        </Fragment>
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

  if (variant === "settings") {
    const status = description?.startsWith("✓ ") ? (
      <Badge colorPalette="green" variant="subtle" size="sm">
        <Icon as={Check} boxSize="3" />
        {description.slice(2)}
      </Badge>
    ) : (
      description
    );
    const details = params.length > 0 && params.every((param) => param.type === "readOnly");
    const body = (
      <>
        <ParamEditorSectionBody {...props} />
        {props.footer}
      </>
    );
    if (!canCollapse)
      return (
        <SettingsGroup
          title={
            props.appearance ? (
              <Flex align="center" gap="xs">
                <Icon
                  aria-hidden
                  as={getIconComponent(props.appearance.icon)}
                  boxSize="4"
                  color={`${props.appearance.color}.fg`}
                />
                {title}
              </Flex>
            ) : (
              title
            )
          }
          description={status}
          actions={props.actions}
        >
          {body}
        </SettingsGroup>
      );
    return (
      <SettingsGroup
        title={
          <Button
            size="sm"
            variant="ghost"
            px={details ? "0" : undefined}
            maxW="full"
            h="auto"
            minH="8"
            whiteSpace="normal"
            overflowWrap="anywhere"
            textAlign="start"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {!details && <Icon as={ChevronDown} transform={open ? "rotate(0deg)" : "rotate(-90deg)"} />}
            {title}
          </Button>
        }
        description={status}
        actions={props.actions}
      >
        <Collapsible.Root open={open}>
          <Collapsible.Content>{body}</Collapsible.Content>
        </Collapsible.Root>
      </SettingsGroup>
    );
  }
  const listHeading = canCollapse && variant === "default" && !description;
  return (
    <Stack
      as="section"
      gap="0"
      borderTopWidth={isFirst ? "0" : "1px"}
      borderColor="border.subtle"
      minW="0"
      {...(listHeading && { px: "xs", pt: "xs" })}
    >
      {title ? (
        <ParamEditorSectionHeader
          title={title}
          description={description}
          open={contentOpen}
          collapsible={canCollapse}
          listHeading={listHeading}
          onToggle={() => setOpen((current) => !current)}
        />
      ) : null}
      <Collapsible.Root open={contentOpen}>
        <Collapsible.Content>
          <ParamEditorSectionBody
            params={params}
            defaultValues={defaultValues}
            onChange={onChange}
            onPreview={props.onPreview}
            onOpenResource={onOpenResource}
            renderHarnessControl={props.renderHarnessControl}
            changeDelay={props.changeDelay}
            readOnly={readOnly}
            fullWidth={fullWidth}
            defaultCollapsed={defaultCollapsed}
            isFirst={isFirst}
            variant={variant}
            errors={props.errors}
            onDismissError={props.onDismissError}
          />
          {props.footer}
        </Collapsible.Content>
      </Collapsible.Root>
    </Stack>
  );
};
