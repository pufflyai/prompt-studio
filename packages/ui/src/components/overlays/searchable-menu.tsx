import { Icon, type PortalProps } from "@chakra-ui/react";
import { ChevronDown } from "lucide-react";
import { type ElementType, type ReactNode, useEffect, useRef, useState } from "react";
import { Header } from "@/components/layout/header";
import { ListRow } from "@/components/list-row/list-row";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { ScopedMenu as Menu } from "@/utils/scoped-overlays";
import { Portal } from "@/utils/ui-scope";
import { SearchableMenuInput } from "./searchable-menu-input";
import { SearchableMenuRow } from "./searchable-menu-row";

type MenuRootProps = React.ComponentProps<typeof Menu.Root>;
type MenuContentProps = React.ComponentProps<typeof Menu.Content>;

export interface SearchableMenuItem {
  id: string;
  label: string;
  searchText?: string;
  secondaryLabel?: string;
  tooltipLabel?: ReactNode;
  icon?: ElementType;
  iconColor?: string;
  variant?: "default" | "compact" | "full-width";
  isDisabled?: boolean;
  hasChildren?: boolean;
  isSelected?: boolean;
  /** Items sharing a group render under one label, in the order the group first appears. */
  group?: string;
  onSelect?: () => void;
}

export interface SearchableMenuParentList<T extends SearchableMenuItem> {
  items: T[];
  selectedLabel: string;
  startAtParent?: boolean;
  selectedIcon?: ElementType;
  ariaLabel?: string;
  disabled?: boolean;
  emptyState?: ReactNode;
  filterItems?: (items: T[], query: string) => T[];
  searchPlaceholder?: string;
  showSearch?: boolean;
  contentTestId?: string;
  onSelect?: (item: T) => void;
}

interface ListConfig<T extends SearchableMenuItem> {
  items: T[];
  filterItems: (items: T[], query: string) => T[];
  showSearch: boolean;
  searchPlaceholder: string;
  emptyState: ReactNode;
  contentTestId?: string;
  closeOnSelect: boolean;
  listId: string;
}

interface SearchableMenuProps<T extends SearchableMenuItem> {
  trigger: ReactNode;
  items: T[];
  searchPlaceholder: string;
  emptyState: ReactNode;
  filterItems?: (items: T[], query: string) => T[];
  listId?: string;
  header?: ReactNode;
  width?: MenuContentProps["width"];
  maxListHeight?: string;
  showSearch?: boolean;
  closeOnSelect?: MenuRootProps["closeOnSelect"];
  open?: MenuRootProps["open"];
  positioning?: MenuRootProps["positioning"];
  onOpenChange?: MenuRootProps["onOpenChange"];
  onFocusOutside?: MenuRootProps["onFocusOutside"];
  contentTestId?: string;
  portalled?: boolean;
  /** Keep a portalled menu inside its owning modal content. */
  portalContainer?: PortalProps["container"];
  parentList?: SearchableMenuParentList<T>;
  multiple?: boolean;
  fixedHeight?: boolean;
}

export const filterSearchableMenuItems = <T extends SearchableMenuItem>(items: T[], query: string) => {
  const normalizedQuery = query.trim().toLowerCase();

  if (!normalizedQuery) {
    return items;
  }

  return items.filter((item) => {
    const content = [item.label, item.searchText].filter(Boolean).join(" ").toLowerCase();
    return content.includes(normalizedQuery);
  });
};

export const shouldResetSearchableMenuQuery = (currentListId?: string, nextListId?: string) => {
  if (!currentListId || !nextListId) {
    return false;
  }

  return currentListId !== nextListId;
};

export const resolveActiveListConfig = <T extends SearchableMenuItem>(
  isShowingParent: boolean,
  parentList: SearchableMenuParentList<T> | undefined,
  childConfig: ListConfig<T>,
): ListConfig<T> => {
  if (!isShowingParent || !parentList) {
    return childConfig;
  }

  return {
    items: parentList.items,
    filterItems: parentList.filterItems ?? childConfig.filterItems,
    showSearch: parentList.showSearch ?? childConfig.showSearch,
    searchPlaceholder: parentList.searchPlaceholder ?? childConfig.searchPlaceholder,
    emptyState: parentList.emptyState ?? childConfig.emptyState,
    contentTestId: parentList.contentTestId ?? childConfig.contentTestId,
    closeOnSelect: false,
    listId: "parent",
  };
};

export const groupSearchableMenuItems = <T extends SearchableMenuItem>(items: T[]) => {
  const groups: { group?: string; items: T[] }[] = [];
  for (const item of items) {
    const existing = groups.find((entry) => entry.group === item.group);
    if (existing) existing.items.push(item);
    else groups.push({ group: item.group, items: [item] });
  }
  return groups;
};

const menuSizing = (fixed: boolean, maxHeight: string) =>
  fixed ? { content: { h: "harness-menu" }, list: { flex: "1" } } : { content: {}, list: { maxH: maxHeight } };

const SearchableMenuGroupHeader = (props: {
  parentList: Pick<
    SearchableMenuParentList<SearchableMenuItem>,
    "selectedLabel" | "selectedIcon" | "ariaLabel" | "disabled"
  >;
  searchable: boolean;
  switchList(): void;
}) => {
  const { parentList, searchable, switchList } = props;
  const layout = {
    variant: "narrow",
    px: "0",
    borderBottomWidth: "1px",
    borderColor: "border.subtle",
    flexShrink: 0,
  } as const;
  const label = (
    <ListRow
      asChild
      role="presentation"
      variant="full-width"
      id="__parent-toggle"
      label={parentList.selectedLabel}
      icon={parentList.selectedIcon ? <Icon as={parentList.selectedIcon} boxSize="14px" /> : undefined}
      disabled={parentList.disabled}
      endContent={parentList.disabled ? undefined : <Icon as={ChevronDown} boxSize="14px" />}
    />
  );
  // Keep the group switch outside the searchable results' arrow-key order.
  if (searchable)
    return (
      <Header {...layout} asChild>
        <button
          type="button"
          role="menuitem"
          aria-label={parentList.ariaLabel}
          disabled={parentList.disabled}
          onPointerDownCapture={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") event.stopPropagation();
          }}
          onClickCapture={(event) => {
            event.stopPropagation();
            switchList();
          }}
        >
          {label}
        </button>
      </Header>
    );
  return (
    <Menu.Item
      asChild
      value="__parent-toggle"
      aria-label={parentList.ariaLabel}
      disabled={parentList.disabled}
      closeOnSelect={false}
      onSelect={switchList}
    >
      <Header {...layout}>{label}</Header>
    </Menu.Item>
  );
};

export const SearchableMenu = <T extends SearchableMenuItem>(props: SearchableMenuProps<T>) => {
  const {
    trigger,
    items,
    searchPlaceholder,
    emptyState,
    filterItems = filterSearchableMenuItems,
    listId,
    header,
    width = "260px",
    maxListHeight = "18rem",
    showSearch = true,
    closeOnSelect = true,
    open,
    positioning,
    onOpenChange,
    onFocusOutside,
    contentTestId,
    portalled = true,
    portalContainer,
    parentList,
    multiple = false,
    fixedHeight = false,
  } = props;
  const hasParentList = Boolean(parentList);
  const [internalOpen, setInternalOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeList, setActiveList] = useState<"child" | "parent">("child");
  const inputRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const isOpen = open ?? internalOpen;
  const isShowingParent = hasParentList && activeList === "parent";

  const childConfig: ListConfig<T> = {
    items,
    filterItems,
    showSearch,
    searchPlaceholder,
    emptyState,
    contentTestId,
    closeOnSelect,
    listId: hasParentList ? "child" : (listId ?? ""),
  };

  const config = resolveActiveListConfig(isShowingParent, parentList, childConfig);
  const filteredItems = config.filterItems(config.items, query);
  const sizing = menuSizing(fixedHeight, maxListHeight);
  const previousListIdRef = useRef(config.listId);

  useEffect(() => {
    if (!isOpen) {
      previousListIdRef.current = config.listId;
      return;
    }

    if (shouldResetSearchableMenuQuery(previousListIdRef.current, config.listId)) {
      setQuery("");
    }

    previousListIdRef.current = config.listId;
    if (!config.showSearch && !hasParentList) {
      return;
    }

    const timeout = setTimeout(() => {
      const target = config.showSearch ? inputRef.current : contentRef.current;
      target?.focus({ preventScroll: true });
    }, 0);
    return () => clearTimeout(timeout);
  }, [isOpen, config.listId, config.showSearch, hasParentList]);

  const handleOpenChange: NonNullable<MenuRootProps["onOpenChange"]> = (details) => {
    if (open === undefined) {
      setInternalOpen(details.open);
    }

    setQuery("");

    if (details.open && hasParentList) {
      setActiveList(parentList?.startAtParent ? "parent" : "child");
    }

    onOpenChange?.(details);
  };

  const switchList = (next: "child" | "parent") => {
    // Keep focus inside the menu while the active list replaces its header and search input.
    contentRef.current?.focus({ preventScroll: true });
    setActiveList(next);
  };

  const handleMenuItemSelect = (details: { value: string }) => {
    if (!isShowingParent || !parentList) return;

    const item = parentList.items.find((i) => i.id === details.value);
    if (!item) return;

    switchList("child");
    parentList.onSelect?.(item);
  };

  const groupHeader = parentList ? (
    <SearchableMenuGroupHeader
      parentList={parentList}
      searchable={config.showSearch}
      switchList={() => switchList(isShowingParent ? "child" : "parent")}
    />
  ) : (
    header
  );
  const resolvedHeader = isShowingParent && parentList?.startAtParent ? null : groupHeader;
  const shouldShowSeparator = Boolean(resolvedHeader) && !config.showSearch;

  const searchInput = config.showSearch ? (
    <SearchableMenuInput
      inputRef={inputRef}
      value={query}
      placeholder={config.searchPlaceholder}
      onValueChange={setQuery}
    />
  ) : null;

  const menuPositioner = (
    <Menu.Positioner>
      <Menu.Content
        ref={contentRef}
        w={width}
        minW="0"
        maxW="var(--available-width)"
        {...sizing.content}
        maxH="var(--available-height)"
        display="flex"
        flexDirection="column"
        bg="bg"
        gap="0"
        p="0"
      >
        {resolvedHeader}
        {searchInput}
        {shouldShowSeparator ? <Menu.Separator margin="0" /> : null}
        <ScrollArea
          {...sizing.list}
          minH="0"
          data-testid={config.contentTestId}
          viewportProps={{ overscrollBehavior: "contain" }}
          p="0"
          gap="0"
        >
          {filteredItems.length > 0
            ? groupSearchableMenuItems(filteredItems).map(({ group, items: groupItems }) => {
                const rows = groupItems.map((item) => (
                  <SearchableMenuRow key={item.id} item={item} multiple={multiple && !isShowingParent} />
                ));
                if (!group) return rows;
                return (
                  <Menu.ItemGroup key={group}>
                    <Menu.ItemGroupLabel>{group}</Menu.ItemGroupLabel>
                    {rows}
                  </Menu.ItemGroup>
                );
              })
            : config.emptyState}
        </ScrollArea>
      </Menu.Content>
    </Menu.Positioner>
  );

  // A closed menu mounts nothing. Composer menus list every workspace or model, and every
  // streamed session event re-renders the composer, so mounted rows cost each update.
  return (
    <Menu.Root
      lazyMount
      unmountOnExit
      closeOnSelect={config.closeOnSelect}
      open={open}
      positioning={positioning}
      onOpenChange={handleOpenChange}
      onFocusOutside={onFocusOutside}
      onSelect={hasParentList ? handleMenuItemSelect : undefined}
    >
      <Menu.Trigger asChild>{trigger}</Menu.Trigger>
      <Portal disabled={!portalled} container={portalContainer}>
        {menuPositioner}
      </Portal>
    </Menu.Root>
  );
};
