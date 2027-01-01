import { Box, HStack, Icon, Text } from "@chakra-ui/react";
import { Check, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { ListRow } from "@/components/list-row/list-row";
import { ScopedMenu as Menu } from "@/utils/scoped-overlays";
import type { SearchableMenuItem } from "./searchable-menu";

interface SearchableMenuRowProps {
  item: SearchableMenuItem;
  multiple: boolean;
}

export const SearchableMenuRow = (props: SearchableMenuRowProps) => {
  const { item, multiple } = props;
  const iconSize = item.variant === "compact" ? "3" : "3.5";
  let endContent: ReactNode = multiple ? (
    <HStack gap="xs">
      {item.secondaryLabel}
      {item.isSelected ? <Icon as={Check} boxSize="3.5" /> : null}
    </HStack>
  ) : undefined;
  if (!multiple && item.isSelected) endContent = <Icon as={Check} boxSize="3.5" />;
  if (item.hasChildren) endContent = <Icon as={ChevronRight} boxSize="3.5" color="fg.muted" />;
  const content = (
    <Box h="auto" p="0" data-searchable-menu-row="">
      <ListRow
        asChild
        id={item.id}
        role="presentation"
        variant={item.variant ?? "full-width"}
        hoverBg="transparent"
        selectedBg="transparent"
        disabled={item.isDisabled}
        tooltip={item.tooltipLabel}
        description={multiple ? undefined : item.secondaryLabel}
        label={
          multiple ? (
            <HStack minW="0" gap="xs">
              {item.icon ? <Icon as={item.icon} boxSize={iconSize} color={item.iconColor ?? "fg.muted"} /> : null}
              <Text textStyle="label/S/regular" truncate>
                {item.label}
              </Text>
            </HStack>
          ) : (
            item.label
          )
        }
        icon={
          !multiple && item.icon ? (
            <Icon as={item.icon} boxSize={iconSize} color={item.iconColor ?? "fg.muted"} />
          ) : undefined
        }
        endContent={endContent}
      />
    </Box>
  );
  if (multiple)
    return (
      <Menu.CheckboxItem
        value={item.id}
        checked={Boolean(item.isSelected)}
        disabled={item.isDisabled}
        onCheckedChange={item.onSelect}
        asChild
      >
        {content}
      </Menu.CheckboxItem>
    );
  return (
    <Menu.Item value={item.id} disabled={item.isDisabled} onSelect={item.onSelect} asChild>
      {content}
    </Menu.Item>
  );
};
