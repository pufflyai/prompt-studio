import { Icon } from "@chakra-ui/react";
import { type ReactElement, type RefObject, useId } from "react";
import { type ResourceContextAction, ResourceContextMenu } from "@/components/overlays/resource-context-menu";
import { tooltipOpenDelay, useTooltipOverflow } from "@/components/primitives/tooltip";
import { ScopedTooltip as ChakraTooltip } from "@/utils/scoped-overlays";
import { Portal } from "@/utils/ui-scope";
import type { ListRowItem } from "./list-row.types";
import { ListRowMenu } from "./list-row-menu";

export const createResourceContextActions = (
  items: NonNullable<ListRowItem["contextMenuItems"]>,
): ResourceContextAction[] =>
  items.map((entry) => ({
    key: entry.id,
    label: entry.label,
    commandId: entry.commandId,
    group: entry.group,
    icon: typeof entry.icon === "function" ? <Icon as={entry.icon} boxSize="16px" /> : entry.icon,
    endContent: entry.endContent,
    isDisabled: entry.disabled,
    separatorBefore: entry.separatorBefore,
    onSelect: entry.runOnSelect ? () => entry.onAction?.() : undefined,
    onClick: entry.runOnSelect ? undefined : () => entry.onAction?.(),
  }));

interface ListRowChromeProps {
  item: ListRowItem;
  menuOpen: boolean;
  overflowRef?: RefObject<HTMLElement | null>;
  children: ReactElement;
  onMenuOpenChange: (open: boolean) => void;
  onMenuSelect: (item: NonNullable<ListRowItem["menuItems"]>[number]) => void;
}

export const ListRowChrome = (props: ListRowChromeProps) => {
  const { children, item, menuOpen, overflowRef, onMenuOpenChange, onMenuSelect } = props;
  const generatedTriggerId = useId();
  const clipped = useTooltipOverflow(overflowRef);
  // An automatic tooltip needs a browser to measure and anchor its label.
  const tooltip = item.tooltip || (overflowRef && typeof document !== "undefined" && item.label);
  const tooltipAvailable = !overflowRef || clipped;

  if (item.menuItems && item.menuItems.length > 0) {
    return (
      <ListRowMenu
        triggerId={item.id}
        items={item.menuItems}
        open={menuOpen}
        placement={item.menuPlacement}
        onOpenChange={onMenuOpenChange}
        onSelect={onMenuSelect}
      >
        {children}
      </ListRowMenu>
    );
  }

  // The context menu clones its direct child, so the tooltip trigger part must be that child: both then attach
  // their handlers to the row. The row keeps its own id when the props merge, so the tooltip finds it by that id.
  const triggerId = (children.props as { id?: string }).id ?? generatedTriggerId;
  const trigger = tooltip ? (
    <ChakraTooltip.Trigger asChild id={triggerId}>
      {children}
    </ChakraTooltip.Trigger>
  ) : (
    children
  );
  const row =
    item.contextMenuItems && item.contextMenuItems.length > 0 ? (
      <ResourceContextMenu actions={createResourceContextActions(item.contextMenuItems)}>{trigger}</ResourceContextMenu>
    ) : (
      trigger
    );
  if (!tooltip) return row;

  return (
    <ChakraTooltip.Root
      openDelay={tooltipOpenDelay}
      closeDelay={100}
      disabled={!tooltipAvailable}
      positioning={overflowRef ? { getAnchorElement: () => overflowRef.current } : undefined}
      ids={{ trigger: triggerId }}
    >
      {row}
      {tooltipAvailable ? (
        <Portal>
          <ChakraTooltip.Positioner>
            <ChakraTooltip.Content>{tooltip}</ChakraTooltip.Content>
          </ChakraTooltip.Positioner>
        </Portal>
      ) : null}
    </ChakraTooltip.Root>
  );
};
