import { Button, Icon, Text } from "@chakra-ui/react";
import { Check, ChevronDown } from "lucide-react";
import { Fragment } from "react";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { ScopedMenu as Menu } from "@/utils/scoped-overlays";
import type { MenuOption } from "./kanban-renderer-helpers";

export interface DisplayMenuSelectProps {
  label: string;
  value: string;
  disabled?: boolean;
  options: MenuOption[];
  onSelect: (value: string) => void;
}

/** A Display menu row: the setting's name on the left, its value and a menu on the right. */
export const DisplayMenuSelect = (props: DisplayMenuSelectProps) => {
  const selectedLabel = props.options.find((option) => option.value === props.value)?.label ?? props.label;
  const hasNoneFirst = props.options[0]?.value === "none";

  return (
    <Menu.Root positioning={{ strategy: "fixed", hideWhenDetached: true }}>
      <Menu.Trigger asChild>
        <Button size="xs" variant="ghost" width="full" justifyContent="flex-start" gap="xs" disabled={props.disabled}>
          <Text textStyle="label/S/regular">{props.label}</Text>
          <div
            className="pstdio-row"
            style={{
              marginLeft: "auto",
              minWidth: 0,
              gap: "var(--pstdio-space-xs)",
              color: "var(--ui-muted-foreground)",
            }}
          >
            <Text textStyle="label/S/regular" truncate>
              {selectedLabel}
            </Text>
          </div>
          <ChevronDown size={12} />
        </Button>
      </Menu.Trigger>
      <Menu.Positioner>
        <Menu.Content overflow="hidden" overflowY="hidden">
          <ScrollArea
            viewportProps={{ style: { overscrollBehavior: "contain" } }}
            style={{ maxHeight: "var(--available-height)", minHeight: 0 }}
          >
            {props.options.map((option, index) => (
              <Fragment key={option.value}>
                {hasNoneFirst && index === 1 ? <Menu.Separator /> : null}
                <Menu.Item value={option.value} onClick={() => props.onSelect(option.value)}>
                  <div className="pstdio-row" style={{ width: "100%", gap: "var(--pstdio-space-md)" }}>
                    <Text textStyle="label/S/regular">{option.label}</Text>
                    {option.value === props.value ? <Icon as={Check} marginLeft="auto" boxSize="0.875rem" /> : null}
                  </div>
                </Menu.Item>
              </Fragment>
            ))}
          </ScrollArea>
        </Menu.Content>
      </Menu.Positioner>
    </Menu.Root>
  );
};
