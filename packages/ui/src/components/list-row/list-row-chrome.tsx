import { Tooltip as SdkTooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import { type ReactElement, useId } from "react";
import { ResourceContextMenu } from "@/components/overlays/resource-context-menu";
import { tooltipOpenDelay } from "@/components/primitives/tooltip";
import { TooltipPresence } from "@/utils/tooltip-presence";
import { useUiPortalContainer } from "@/utils/ui-scope";
import { useScopedOpen } from "@/utils/use-scoped-open";
import type { ListRowItem } from "./list-row.types";
import { ListRowMenu, toListRowMenuAction } from "./list-row-menu";

export const createResourceContextActions = (items: NonNullable<ListRowItem["contextMenuItems"]>) =>
  items.map(toListRowMenuAction);

interface ListRowChromeProps {
  item: ListRowItem;
  menuOpen: boolean;
  children: ReactElement;
  onMenuOpenChange: (open: boolean) => void;
}

export const ListRowChrome = (props: ListRowChromeProps) => {
  const { children, item, menuOpen, onMenuOpenChange } = props;
  const generatedTriggerId = useId();

  if (item.menuItems && item.menuItems.length > 0) {
    return (
      <ListRowMenu
        disabled={item.disabled}
        items={item.menuItems}
        open={menuOpen}
        placement={item.menuPlacement}
        onOpenChange={onMenuOpenChange}
      >
        {children}
      </ListRowMenu>
    );
  }

  // The context menu clones its direct child, so the tooltip trigger part must be that child: both then attach
  // their handlers to the row. The row keeps its own id when the props merge, so the tooltip finds it by that id.
  const triggerId = (children.props as { id?: string }).id ?? generatedTriggerId;
  const trigger = item.tooltip ? <TooltipTrigger id={triggerId} render={children} /> : children;
  const row =
    item.contextMenuItems && item.contextMenuItems.length > 0 ? (
      <ResourceContextMenu actions={createResourceContextActions(item.contextMenuItems)}>{trigger}</ResourceContextMenu>
    ) : (
      trigger
    );
  if (!item.tooltip) return row;

  return <RowTooltip content={item.tooltip}>{row}</RowTooltip>;
};

function RowTooltip({ children, content }: { children: ReactElement; content: ListRowItem["tooltip"] }) {
  const container = useUiPortalContainer();
  const scoped = useScopedOpen<{ open?: boolean; onOpenChange?: (details: { open: boolean }) => void }>({});
  return (
    <TooltipPresence value={true}>
      <SdkTooltip
        container={container}
        type="description"
        delay={tooltipOpenDelay}
        closeDelay={100}
        open={scoped.open}
        onOpenChange={(open) => scoped.onOpenChange?.({ open })}
      >
        {children}
        <TooltipContent className="pstdio-tooltip">{content}</TooltipContent>
      </SdkTooltip>
    </TooltipPresence>
  );
}
