import { Badge, Icon, Text } from "@chakra-ui/react";
import { Check, ChevronDown } from "lucide-react";
import { ListRow } from "@/components/list-row/list-row";
import { getIconComponent } from "@/components/primitives/icon-options";
import { Switch } from "@/components/primitives/switch";
import { ScopedMenu as Menu } from "@/utils/scoped-overlays";
import { Portal } from "@/utils/ui-scope";
import type { AttributeBadge } from "./kanban-renderer-helpers";

interface KanbanRendererAttributeBadgeProps {
  badge: AttributeBadge;
  onChange?: (attributeId: string, value: unknown) => void;
}

const stopRowActivation = (event: { stopPropagation: () => void }) => event.stopPropagation();

const getSelectedValues = (badge: AttributeBadge) => {
  if (Array.isArray(badge.value)) return badge.value;
  return typeof badge.value === "string" && badge.value ? [badge.value] : [];
};

const toggleMultiValue = (values: string[], optionValue: string) =>
  values.includes(optionValue) ? values.filter((value) => value !== optionValue) : [...values, optionValue];

const getBadgeIconColor = (badge: AttributeBadge) => (badge.color ? `${badge.color}.fg` : "fg.muted");

export const KanbanRendererAttributeBadge = (props: KanbanRendererAttributeBadgeProps) => {
  const { badge, onChange } = props;
  if (typeof badge.value === "boolean" && badge.isEditable && onChange) {
    return (
      <Switch
        size="xs"
        checked={badge.value}
        inputProps={{
          "aria-label": badge.attributeLabel ?? badge.attributeId,
          "aria-labelledby": "",
          role: "switch",
        }}
        onCheckedChange={({ checked }) => onChange(badge.attributeId, checked)}
        onClick={stopRowActivation}
        onPointerDown={stopRowActivation}
        onKeyDown={stopRowActivation}
      >
        {badge.label}
      </Switch>
    );
  }
  if (badge.plain)
    return (
      <Text textStyle="label/XS" color="fg.muted" px="2xs" whiteSpace="nowrap">
        {badge.label}
      </Text>
    );
  const options = badge.options ?? [];
  const canEdit = Boolean(onChange && badge.isEditable && options.length > 0);
  const isMultiValue = Array.isArray(badge.value);
  const selectedValues = getSelectedValues(badge);
  const rowInteractionProps = {
    onClick: stopRowActivation,
    onPointerDown: stopRowActivation,
    onKeyDown: stopRowActivation,
  };

  const handleOptionChange = (optionValue: string) => {
    let nextValue: string | string[];
    if (isMultiValue) nextValue = toggleMultiValue(selectedValues, optionValue);
    else nextValue = selectedValues.includes(optionValue) ? "" : optionValue;
    onChange?.(badge.attributeId, nextValue);
  };

  const badgeContent = (
    <>
      {badge.icon ? <Icon as={getIconComponent(badge.icon)} boxSize="3.5" color={getBadgeIconColor(badge)} /> : null}
      {badge.label}
      {canEdit ? <Icon as={ChevronDown} boxSize="3" color="fg.muted" /> : null}
    </>
  );

  if (!canEdit) {
    return (
      <Badge variant="ticket" gap="2xs" textStyle="label/XS/medium">
        {badgeContent}
      </Badge>
    );
  }

  return (
    <Menu.Root closeOnSelect={!isMultiValue}>
      <Menu.Trigger asChild>
        <Badge
          as="span"
          role="button"
          tabIndex={0}
          variant="ticket"
          gap="2xs"
          textStyle="label/XS/medium"
          cursor="pointer"
          onClick={stopRowActivation}
          onPointerDown={stopRowActivation}
          onKeyDown={stopRowActivation}
        >
          {badgeContent}
        </Badge>
      </Menu.Trigger>
      <Portal>
        <Menu.Positioner>
          <Menu.Content
            minW="180px"
            p="0"
            gap="0"
            onClick={stopRowActivation}
            onPointerDown={stopRowActivation}
            onKeyDown={stopRowActivation}
          >
            {options.map((option) => {
              const isSelected = selectedValues.includes(option.value);
              return (
                <Menu.Item key={option.value} value={option.value} asChild>
                  <ListRow
                    asChild
                    role={isMultiValue ? "menuitemcheckbox" : "menuitemradio"}
                    aria-checked={isSelected}
                    variant="full-width"
                    id={option.value}
                    label={option.label}
                    icon={<Icon as={getIconComponent(option.icon)} boxSize="16px" />}
                    iconColor={`${option.color ?? "gray"}.500`}
                    isSelected={isSelected}
                    endContent={isSelected ? <Icon as={Check} boxSize="3.5" /> : undefined}
                    onActivate={() => handleOptionChange(option.value)}
                    {...rowInteractionProps}
                  />
                </Menu.Item>
              );
            })}
          </Menu.Content>
        </Menu.Positioner>
      </Portal>
    </Menu.Root>
  );
};
