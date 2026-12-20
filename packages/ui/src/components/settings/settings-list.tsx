import { Box, Button, Code, Flex, Stack, Text } from "@chakra-ui/react";
import { type ReactNode, useId } from "react";
import { SelectionMenu, type SelectionMenuOption, selectionOptionIcon } from "../param-editor/inputs/selection-menu";
import { Switch } from "../primitives/switch";

/**
 * Settings laid out as in ui-core: groups of rows, each with its label and description on the start side and its
 * control on the end side. In a group narrower than 28rem, rows with wide controls (selections, actions) stack.
 */

/** Props a custom control spreads, so the row's label names it and its description describes it. */
export interface SettingsControlProps {
  id: string;
  "aria-labelledby": string;
  "aria-describedby"?: string;
  disabled?: boolean;
}

export interface SettingsRowProps {
  label: ReactNode;
  description?: ReactNode;
  /**
   * The control. A function receives the props that name and describe it (spread them on the focusable element);
   * a plain node makes the row a group named by its label instead.
   */
  children: ReactNode | ((control: SettingsControlProps) => ReactNode);
  /** Wide controls (a selection, a value with an action) move under the label in a narrow group. */
  wide?: boolean;
  disabled?: boolean;
  /**
   * Make the label a `<label for>` the control, so clicking it acts like clicking the control. Use it for a switch or
   * checkbox; leave it off for a button, where a click on the label would open a menu or run an action.
   */
  labelFor?: boolean;
  /** Progress shown before the control, such as "Saving…"; announced as a status. */
  status?: ReactNode;
}

/**
 * One setting. Rows stack only inside a `SettingsGroup` (or another `settings` container), which they measure.
 */
export const SettingsRow = (props: SettingsRowProps) => {
  const { label, description, children, wide = false, disabled, labelFor = false, status } = props;
  const id = useId();
  const labelId = `${id}-label`;
  const descriptionId = description ? `${id}-description` : undefined;
  const render = typeof children === "function";
  const control = render
    ? children({ id, "aria-labelledby": labelId, "aria-describedby": descriptionId, disabled })
    : children;

  return (
    <Box
      role={render ? undefined : "group"}
      aria-labelledby={render ? undefined : labelId}
      aria-describedby={render ? undefined : descriptionId}
      data-settings-row=""
      data-wide={wide ? "" : undefined}
      data-disabled={disabled ? "" : undefined}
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
      <Stack gap="2xs" minW="0" overflowWrap="anywhere" opacity={disabled ? 0.6 : undefined}>
        <Text asChild textStyle="label/M/medium">
          {render && labelFor ? (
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
        {/* Mounted while empty: a status region inserted along with its text is often not announced. Empty, it is
            taken out of the flow (no gap) but stays in the accessibility tree, unlike `display: contents` in WebKit. */}
        <Text
          as="span"
          role="status"
          color="fg.muted"
          textStyle="label/XS/regular"
          flexShrink="0"
          _empty={{ position: "absolute", width: "1px", height: "1px", overflow: "hidden", clipPath: "inset(50%)" }}
        >
          {status}
        </Text>
        {control}
      </Flex>
    </Box>
  );
};

export interface SettingsGroupProps {
  title?: ReactNode;
  description?: ReactNode;
  /** The heading element; use `h3` when the group sits under another heading of the same level. */
  headingAs?: "h2" | "h3" | "h4";
  /** Actions for the whole group, shown at the end of its heading. */
  actions?: ReactNode;
  children: ReactNode;
}

export const SettingsGroup = ({ title, description, headingAs = "h2", actions, children }: SettingsGroupProps) => {
  const id = useId();
  return (
    // The group is the container its rows measure. A container has no intrinsic width, so it takes the full width
    // instead of shrinking to nothing inside a shrink-to-fit parent.
    <Stack
      as={title ? "section" : "div"}
      aria-labelledby={title ? id : undefined}
      gap="0"
      w="full"
      minW="0"
      data-settings-group=""
      css={{ containerType: "inline-size", containerName: "settings" }}
    >
      {(title || actions) && (
        <Flex gap="sm" pb="md" align="center" justify="space-between">
          <Stack gap="2xs" minW="0">
            {title ? (
              <Text as={headingAs} id={id} textStyle="label/M/medium">
                {title}
              </Text>
            ) : null}
            {description ? (
              <Text color="fg.muted" textStyle="paragraph/S/regular">
                {description}
              </Text>
            ) : null}
          </Stack>
          {actions ? <Box flexShrink={0}>{actions}</Box> : null}
        </Flex>
      )}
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

export type SettingsListField = SettingsFieldBase &
  (
    | { type: "boolean"; value: boolean; onChange: (value: boolean) => void }
    | {
        type: "selection";
        value: string;
        options: readonly SelectionMenuOption[];
        onChange: (value: string) => void;
        /** Shown when the value is empty or not one of the options. Default: "Choose…". */
        placeholder?: string;
        searchable?: boolean;
      }
    | { type: "action"; value: string; actionLabel: string; onActivate: () => void }
    | { type: "custom"; wide?: boolean; render: (control: SettingsControlProps) => ReactNode }
  );

export interface SettingsListGroup {
  id: string;
  title: ReactNode;
  description?: ReactNode;
  fields: readonly SettingsListField[];
}

export interface SettingsListProps {
  groups: readonly SettingsListGroup[];
  headingAs?: SettingsGroupProps["headingAs"];
}

export const SettingsField = ({ field }: { field: SettingsListField }) => {
  const row = { label: field.label, description: field.description, status: field.status, disabled: field.disabled };
  switch (field.type) {
    case "boolean":
      return (
        <SettingsRow {...row} labelFor>
          {(control) => (
            <Switch
              // Zag reads the hidden input's id and its label from `ids`, so the input is named by the row's label.
              ids={{ hiddenInput: control.id, label: control["aria-labelledby"] }}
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
          {(control) => (
            <SelectionMenu
              triggerLabel={
                <>
                  {selectionOptionIcon(selected, "3.5")}
                  <Text as="span" id={`${control.id}-value`} truncate color={selected ? undefined : "fg.muted"}>
                    {selected?.name ?? field.placeholder ?? "Choose…"}
                  </Text>
                </>
              }
              // Read as "Theme, Prompt Light": the setting, then its value.
              triggerProps={{
                "aria-labelledby": `${control["aria-labelledby"]} ${control.id}-value`,
                "aria-describedby": control["aria-describedby"],
              }}
              options={[...field.options]}
              selectedIds={selected ? [selected.id] : []}
              multiSelect={false}
              searchable={field.searchable}
              disabled={field.disabled}
              onToggle={field.onChange}
            />
          )}
        </SettingsRow>
      );
    }
    case "action":
      return (
        <SettingsRow {...row} wide>
          {(control) => (
            <>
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
              {/* Read as "Change, Project folder": the button's own text, then the setting it acts on. */}
              <Button
                id={control.id}
                aria-labelledby={`${control.id} ${control["aria-labelledby"]}`}
                aria-describedby={control["aria-describedby"]}
                size="sm"
                variant="outline"
                flexShrink="0"
                disabled={field.disabled}
                onClick={field.onActivate}
              >
                {field.actionLabel}
              </Button>
            </>
          )}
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
export const SettingsList = ({ groups, headingAs }: SettingsListProps) => (
  <Stack gap="2xl" w="full" minW="0">
    {groups.map((group) => (
      <SettingsGroup key={group.id} title={group.title} description={group.description} headingAs={headingAs}>
        {group.fields.map((field) => (
          <SettingsField key={field.id} field={field} />
        ))}
      </SettingsGroup>
    ))}
  </Stack>
);
