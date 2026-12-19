import { Icon } from "@chakra-ui/react";
import {
  cloneElement,
  type FocusEventHandler,
  type PointerEventHandler,
  type ReactElement,
  type RefObject,
  useId,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { type ResourceContextAction, ResourceContextMenu } from "@/components/overlays/resource-context-menu";
import { isTooltipLabelClipped, Tooltip, tooltipOpenDelay, useTooltipOverflow } from "@/components/primitives/tooltip";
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

const canShowRowTooltip = (automatic: boolean, clipped: boolean, overAccessory: boolean) =>
  !automatic || (clipped && !overAccessory);

export const ListRowChrome = (props: ListRowChromeProps) => {
  const { children, item, menuOpen, overflowRef, onMenuOpenChange, onMenuSelect } = props;
  const generatedTriggerId = useId();
  const [automaticOpen, setAutomaticOpen] = useState(false);
  const [overAccessory, setOverAccessory] = useState(false);
  const menuItems = item.menuItems?.length ? item.menuItems : undefined;
  const clipped = useTooltipOverflow(menuItems ? undefined : overflowRef);
  // An automatic tooltip needs a browser to measure and anchor its label.
  const tooltip = item.tooltip || (overflowRef && typeof document !== "undefined" && item.label);
  const tooltipAvailable = canShowRowTooltip(Boolean(overflowRef), clipped, overAccessory);

  // Both menu and tooltip triggers attach to the same row and address it by its id.
  const triggerId = (children.props as { id?: string }).id ?? generatedTriggerId;
  const positioning = overflowRef ? { getAnchorElement: () => overflowRef.current } : undefined;
  const tooltipState = overflowRef
    ? { open: automaticOpen && !menuOpen, onOpenChange: ({ open }: { open: boolean }) => setAutomaticOpen(open) }
    : undefined;
  const focusableChild = children as ReactElement<{
    onPointerOverCapture?: PointerEventHandler<HTMLElement>;
    onPointerLeave?: PointerEventHandler<HTMLElement>;
    onFocusCapture?: FocusEventHandler<HTMLElement>;
    onBlurCapture?: FocusEventHandler<HTMLElement>;
  }>;
  const tooltipChild = overflowRef
    ? cloneElement(focusableChild, {
        onPointerOverCapture: (event) => {
          focusableChild.props.onPointerOverCapture?.(event);
          const trigger = (event.target as Element).closest('[data-scope="tooltip"][data-part="trigger"]');
          const nested = !!trigger && trigger !== event.currentTarget && event.currentTarget.contains(trigger);
          if (nested === overAccessory) return;
          // The next pointer move may be the last one before the user stops.
          // Let the correct trigger handle it even on a direct jump between labels.
          flushSync(() => {
            setOverAccessory(nested);
            if (nested) setAutomaticOpen(false);
          });
        },
        onPointerLeave: (event) => {
          focusableChild.props.onPointerLeave?.(event);
          setOverAccessory(false);
        },
        onFocusCapture: (event) => {
          focusableChild.props.onFocusCapture?.(event);
          const row = event.currentTarget;
          if (event.target !== row || !row.matches(":focus-visible")) return;
          // A neighbouring tooltip can still be closing when roving focus arrives.
          row.ownerDocument.defaultView?.requestAnimationFrame(() => {
            const label = overflowRef.current;
            if (row.ownerDocument.activeElement === row && label && isTooltipLabelClipped(label))
              setAutomaticOpen(true);
          });
        },
        onBlurCapture: (event) => {
          focusableChild.props.onBlurCapture?.(event);
          if (event.target === event.currentTarget) setAutomaticOpen(false);
        },
      })
    : children;
  if (menuItems) {
    return (
      <ListRowMenu
        triggerId={triggerId}
        items={menuItems}
        open={menuOpen}
        placement={item.menuPlacement}
        onOpenChange={onMenuOpenChange}
        onSelect={onMenuSelect}
      >
        {tooltip ? (
          <Tooltip
            content={tooltip}
            overflowRef={overflowRef}
            disabled={menuOpen || overAccessory}
            positioning={positioning}
            ids={{ trigger: triggerId }}
            {...tooltipState}
          >
            {tooltipChild}
          </Tooltip>
        ) : (
          children
        )}
      </ListRowMenu>
    );
  }

  const trigger = tooltip ? (
    <ChakraTooltip.Trigger asChild id={triggerId}>
      {tooltipChild}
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
      positioning={positioning}
      ids={{ trigger: triggerId }}
      {...tooltipState}
      open={tooltipState && tooltipAvailable && tooltipState.open}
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
