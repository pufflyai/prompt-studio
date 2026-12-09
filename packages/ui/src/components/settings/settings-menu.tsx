import { Box, Button, Code, Flex, Stack, Text } from "@chakra-ui/react";
import { type ReactNode, useId } from "react";
import { SelectionMenu, type SelectionMenuOption } from "../param-editor/inputs/selection-menu";
import { Switch } from "../primitives/switch";

/**
 * Settings laid out as in ui-core: groups of rows, each with its label and description on the start side and its
 * control on the end side. In a narrow container, rows with wide controls (selections, actions) stack instead.
 */

/** Props a custom control spreads so the row's label and description describe it. */
export interface SettingsControlProps {
  id: string;
  "aria-describedby"?: string;
}

export interface SettingsRowProps {
  label: ReactNode;
  description?: ReactNode;
  /**
   * The control. A function receives the id the row's label points at and the description's id; a plain node is
   * labelled by the row's text instead.
   */
  children: ReactNode | ((control: SettingsControlProps) => ReactNode);
  /** Wide controls (a selection, a value with an action) move under the label in a narrow container. */
  wide?: boolean;
  /** Progress shown before the control, such as "Saving…"; announced as a status. */
  status?: ReactNode;
}

export const SettingsRow = (props: SettingsRowProps) => {
  const { label, description, children, wide = false, status } = props;
  const id = useId();
  const labelId = `${id}-label`;
  const descriptionId = description ? `${id}-description` : undefined;
  const render = typeof children === "function";
  const control = render ? children({ id, "aria-describedby": descriptionId }) : children;

  return (
    <Box
      role={render ? undefined : "group"}
      aria-labelledby={render ? undefined : labelId}
      aria-describedby={render ? undefined : descriptionId}
      data-settings-row=""
      data-wide={wide ? "" : undefined}
      display="grid"
      gridTemplateColumns="minmax(0, 1fr) fit-content(46%)"
      alignItems="center"
      gap="lg"
      py="lg"
      borderTopWidth="1px"
      borderColor="border.subtle"
      css={{
        "@container settings (max-width: 28rem)": {
          "&[data-wide]": { gridTemplateColumns: "minmax(0, 1fr)", gap: "sm" },
          "&[data-wide] > [data-settings-control]": { justifySelf: "start" },
        },
      }}
    >
      <Stack gap="2xs" minW="0">
        <Text asChild textStyle="label/M/medium">
          {render ? (
            <label id={labelId} htmlFor={id}>
              {label}
            </label>
          ) : (
            <span id={labelId}>{label}</span>
          )}
        </Text>
        {description ? (
          <Text id={descriptionId} color="fg.muted" textStyle="paragraph/S/regular" maxW="64ch">
            {description}
          </Text>
        ) : null}
      </Stack>
      <Flex data-settings-control="" align="center" justifySelf="end" gap="sm" minW="0" maxW="full">
        {status ? (
          <Text as="span" role="status" color="fg.muted" textStyle="label/XS/regular" flexShrink="0">
            {status}
          </Text>
        ) : null}
        {control}
      </Flex>
    </Box>
  );
};

export interface SettingsGroupProps {
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
}

export const SettingsGroup = ({ title, description, children }: SettingsGroupProps) => {
  const id = useId();
  return (
    // The group is the container narrow rows measure, so they stack wherever the group is placed.
    <Stack
      as="section"
      aria-labelledby={id}
      gap="0"
      data-settings-group=""
      css={{ containerType: "inline-size", containerName: "settings" }}
    >
      <Stack gap="2xs" pb="md">
        <Text as="h2" id={id} textStyle="label/M/medium">
          {title}
        </Text>
        {description ? (
          <Text color="fg.muted" textStyle="paragraph/S/regular">
            {description}
          </Text>
        ) : null}
      </Stack>
      {children}
    </Stack>
  );
};

interface SettingsFieldBase {
  id: string;
  label: string;
  description?: ReactNode;
  disabled?: boolean;
  status?: ReactNode;
}

export type SettingsMenuField = SettingsFieldBase &
  (
    | { type: "boolean"; value: boolean; onChange: (value: boolean) => void }
    | {
        type: "selection";
        value: string;
        options: readonly SelectionMenuOption[];
        onChange: (value: string) => void;
        searchable?: boolean;
      }
    | { type: "action"; value: string; actionLabel: string; onActivate: () => void }
    | { type: "custom"; wide?: boolean; render: (control: SettingsControlProps) => ReactNode }
  );

export interface SettingsMenuGroup {
  id: string;
  title: ReactNode;
  description?: ReactNode;
  fields: readonly SettingsMenuField[];
}

export interface SettingsMenuProps {
  groups: readonly SettingsMenuGroup[];
}

const SettingsField = ({ field }: { field: SettingsMenuField }) => {
  const row = { label: field.label, description: field.description, status: field.status };
  switch (field.type) {
    case "boolean":
      return (
        <SettingsRow {...row}>
          {(control) => (
            <Switch
              // Zag names the hidden input and its label from these ids, so the switch's own label and the
              // row's label point at the same input.
              ids={{ hiddenInput: control.id, label: `${control.id}-label` }}
              checked={field.value}
              disabled={field.disabled}
              inputProps={{ "aria-describedby": control["aria-describedby"] }}
              onCheckedChange={({ checked }) => field.onChange(checked)}
            />
          )}
        </SettingsRow>
      );
    case "selection": {
      const selected = field.options.find((option) => option.id === field.value);
      return (
        <SettingsRow {...row} wide>
          <SelectionMenu
            triggerLabel={selected?.name ?? field.value}
            triggerAriaLabel={field.label}
            options={[...field.options]}
            selectedIds={[field.value]}
            multiSelect={false}
            searchable={field.searchable}
            disabled={field.disabled}
            onToggle={field.onChange}
          />
        </SettingsRow>
      );
    }
    case "action":
      return (
        <SettingsRow {...row} wide>
          <Code
            title={field.value}
            bg="transparent"
            p="0"
            color="fg.muted"
            textStyle="label/S/regular"
            minW="0"
            overflow="hidden"
            textOverflow="ellipsis"
            whiteSpace="nowrap"
          >
            {field.value}
          </Code>
          {/* The button names its own action; the row's text describes the setting it acts on. */}
          <Button
            aria-label={`${field.actionLabel} ${field.label.toLowerCase()}`}
            size="sm"
            variant="outline"
            flexShrink="0"
            disabled={field.disabled}
            onClick={field.onActivate}
          >
            {field.actionLabel}
          </Button>
        </SettingsRow>
      );
    case "custom":
      return (
        <SettingsRow {...row} wide={field.wide}>
          {field.render}
        </SettingsRow>
      );
  }
};

/** Groups of settings from data: switches, single selections, a value with an action, or a custom control. */
export const SettingsMenu = ({ groups }: SettingsMenuProps) => (
  <Stack gap="2xl" w="full" minW="0">
    {groups.map((group) => (
      <SettingsGroup key={group.id} title={group.title} description={group.description}>
        {group.fields.map((field) => (
          <SettingsField key={field.id} field={field} />
        ))}
      </SettingsGroup>
    ))}
  </Stack>
);
