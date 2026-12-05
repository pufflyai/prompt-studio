import { Menu, MenuContent, MenuTrigger } from "@ui-sdk/react/menu";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { ListFilter, Settings2 } from "lucide-react";
import type { ReactNode } from "react";
import { IconButtonTooltip } from "./icon-button";
import { Badge } from "./layout";

export type CollectionMenu = { label: string } & (
  | { items: ReactNode }
  | { panel: ReactNode; open?: boolean; onOpenChange?: (open: boolean) => void }
);
export type FilterButtonProps = CollectionMenu & { count?: number };

export const CollectionMenuAction = ({
  menu,
  type,
  count = 0,
}: {
  menu: CollectionMenu;
  type: "filter" | "display";
  count?: number;
}) => {
  const Icon = type === "filter" ? ListFilter : Settings2;
  const trigger = {
    className: "pstdio-collection-action",
    "aria-description": count ? `Active filters: ${count}` : undefined,
    "data-filter-active": count > 0 || undefined,
    children: (
      <>
        <Icon aria-hidden="true" />
        {count > 0 && <Badge aria-hidden="true">{count}</Badge>}
      </>
    ),
  };
  if ("panel" in menu) {
    return (
      <Popover open={menu.open} onOpenChange={menu.onOpenChange}>
        <IconButtonTooltip label={menu.label}>
          <PopoverTrigger {...trigger} />
        </IconButtonTooltip>
        <PopoverContent
          aria-label={menu.label}
          side="bottom"
          align="end"
          className={`pstdio-collection-panel pstdio-collection-panel--${type}`}
        >
          {menu.panel}
        </PopoverContent>
      </Popover>
    );
  }
  return (
    <Menu>
      <IconButtonTooltip label={menu.label}>
        <MenuTrigger {...trigger} />
      </IconButtonTooltip>
      <MenuContent className="pstdio-collection-menu">{menu.items}</MenuContent>
    </Menu>
  );
};

export const FilterButton = ({ count, ...menu }: FilterButtonProps) => (
  <CollectionMenuAction menu={menu} type="filter" count={count} />
);
