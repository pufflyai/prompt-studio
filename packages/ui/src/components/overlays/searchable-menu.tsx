import {
  createMenuController,
  Menu,
  MenuContent,
  MenuItem,
  MenuRadioGroup,
  MenuSeparator,
  MenuTrigger,
} from "@ui-sdk/react/menu";
import { ChevronDown } from "lucide-react";
import {
  type ComponentProps,
  cloneElement,
  type ElementType,
  isValidElement,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import { Header } from "@/components/layout/header";
import { ListRow } from "@/components/list-row/list-row";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { Tooltip, type TooltipProps } from "@/components/primitives/tooltip";
import { useLegacyDialogEscape } from "@/utils/legacy-dialog-escape";
import { useScopedOpen } from "@/utils/use-scoped-open";
import { SearchableMenuInput } from "./searchable-menu-input";
import { SearchableMenuRow } from "./searchable-menu-row";
import { TriggerTooltip } from "./trigger-tooltip";
import { useSearchableMenuContainer } from "./use-searchable-menu-container";
import "./searchable-menu.css";

type MenuContentProps = ComponentProps<typeof MenuContent>;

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
  isSelected?: boolean;
  onSelect?: () => void;
}

export interface SearchableMenuParentList<T extends SearchableMenuItem> {
  items: T[];
  selectedLabel: string;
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
  width?: string | number;
  maxListHeight?: string;
  showSearch?: boolean;
  closeOnSelect?: boolean;
  lazyMount?: boolean;
  open?: boolean;
  positioning?: {
    placement?:
      | `${NonNullable<MenuContentProps["side"]>}`
      | `${NonNullable<MenuContentProps["side"]>}-${NonNullable<MenuContentProps["align"]>}`;
    gutter?: number;
    strategy?: "fixed" | "absolute";
    hideWhenDetached?: boolean;
  };
  onOpenChange?: (details: { open: boolean }) => void;
  onFocusOutside?: (details: { preventDefault(): void; originalEvent?: Event }) => void;
  contentTestId?: string;
  portalled?: boolean;
  /** Keep a portalled menu inside its owning modal content. */
  portalContainer?: RefObject<HTMLElement | null>;
  parentList?: SearchableMenuParentList<T>;
  multiple?: boolean;
  selection?: "radio" | "toggle";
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

const emptyStateForMenu = (content: ReactNode) =>
  content == null ? null : (
    <div className="pstdio-searchable-menu-empty" role="status">
      {content}
    </div>
  );

const menuSizing = (fixed: boolean, maxHeight: string) =>
  fixed ? { content: { height: "22rem" }, list: { flex: "1" } } : { content: {}, list: { maxHeight } };

const SearchableMenuTrigger = ({ trigger, open }: { trigger: ReactNode; open?: boolean }) => {
  const explicitTooltip = isValidElement<TooltipProps>(trigger) && trigger.type === Tooltip ? trigger : null;
  const triggerContent = explicitTooltip?.props.children ?? trigger;
  const menuTrigger = isValidElement<Pick<ComponentProps<typeof MenuTrigger>, "disabled" | "focusableWhenDisabled">>(
    triggerContent,
  ) ? (
    <MenuTrigger
      render={triggerContent}
      disabled={triggerContent.props.disabled}
      focusableWhenDisabled={triggerContent.props.focusableWhenDisabled}
    />
  ) : (
    <MenuTrigger>{triggerContent}</MenuTrigger>
  );
  return explicitTooltip ? (
    cloneElement(explicitTooltip, { disabled: explicitTooltip.props.disabled || open, children: menuTrigger })
  ) : (
    <TriggerTooltip disabled={Boolean(open)}>{menuTrigger}</TriggerTooltip>
  );
};

interface SearchableMenuRowsProps<T extends SearchableMenuItem> {
  items: T[];
  multiple: boolean;
  selection?: "radio" | "toggle";
  closeOnSelect: boolean;
  emptyState: ReactNode;
  onSelect: (item: T) => void;
}

const SearchableMenuRows = <T extends SearchableMenuItem>(props: SearchableMenuRowsProps<T>) => {
  const { items, multiple, selection, closeOnSelect, emptyState, onSelect } = props;
  if (!items.length) return emptyStateForMenu(emptyState);
  const rows = items.map((item) => (
    <SearchableMenuRow
      key={item.id}
      item={item}
      multiple={multiple}
      selection={selection}
      closeOnSelect={closeOnSelect}
      onSelect={() => onSelect(item)}
    />
  ));
  if (selection !== "radio") return rows;
  return (
    <MenuRadioGroup
      value={items.find((item) => item.isSelected)?.id ?? ""}
      onValueChange={(id) => {
        const item = items.find((item) => item.id === id);
        if (item) onSelect(item);
      }}
    >
      {rows}
    </MenuRadioGroup>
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
    lazyMount = false,
    open,
    positioning,
    onOpenChange,
    onFocusOutside,
    contentTestId,
    portalled = true,
    portalContainer,
    parentList,
    multiple = false,
    selection,
    fixedHeight = false,
  } = props;
  const hasParentList = Boolean(parentList);
  const [internalOpen, setInternalOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeList, setActiveList] = useState<"child" | "parent">("child");
  const inputRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [controller] = useState(() => createMenuController());
  const { container, inlineOutlet } = useSearchableMenuContainer(portalled, portalContainer);
  const [side, align] = (positioning?.placement ?? "bottom-start").split("-") as [
    MenuContentProps["side"],
    MenuContentProps["align"],
  ];
  const menuWidth = typeof width === "string" && /^\d+$/.test(width) ? `${Number(width) / 4}rem` : width;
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
  }, [isOpen, config.listId]);

  useEffect(() => {
    if (!isOpen || !config.showSearch) {
      return;
    }

    const timeout = setTimeout(() => inputRef.current?.focus(), 0);
    return () => clearTimeout(timeout);
  }, [isOpen, config.showSearch]);

  const handleOpenChange = (details: { open: boolean }) => {
    if (open === undefined) setInternalOpen(details.open);
    setQuery("");
    if (details.open && hasParentList) setActiveList("child");
    onOpenChange?.(details);
  };
  const scope = useScopedOpen({ open: isOpen, onOpenChange: handleOpenChange });
  useLegacyDialogEscape(Boolean(scope.open), (event) => {
    if (!contentRef.current?.checkVisibility({ visibilityProperty: true })) return false;
    const closed = controller.close({ reason: "escape-key", event });
    if (closed) event.preventDefault();
    return closed;
  });

  const selectItem = (item: T) => {
    item.onSelect?.();
    if (!isShowingParent || !parentList) return;
    parentList.onSelect?.(item);
    setActiveList("child");
  };

  const ParentIcon = parentList?.selectedIcon;
  const parentListHeader = parentList ? (
    <MenuItem
      label={parentList.selectedLabel}
      aria-label={parentList.ariaLabel}
      disabled={parentList.disabled}
      closeOnSelect={false}
      className="pstdio-searchable-menu-parent"
      onSelect={() => setActiveList((current) => (current === "child" ? "parent" : "child"))}
    >
      <Header variant="narrow" style={{ paddingInline: 0 }}>
        <ListRow
          asChild
          role="presentation"
          variant="full-width"
          id="__parent-toggle"
          label={parentList.selectedLabel}
          icon={
            ParentIcon ? (
              <span className="pstdio-searchable-menu-item-icon" style={{ width: 14 }} aria-hidden>
                <ParentIcon />
              </span>
            ) : undefined
          }
          disabled={parentList.disabled}
          endContent={parentList.disabled ? undefined : <ChevronDown size={14} aria-hidden />}
        />
      </Header>
    </MenuItem>
  ) : null;

  const resolvedHeader = parentList ? parentListHeader : header;
  const shouldShowSeparator = Boolean(resolvedHeader) && !config.showSearch;

  const searchInput = config.showSearch ? (
    <SearchableMenuInput
      inputRef={inputRef}
      value={query}
      placeholder={config.searchPlaceholder}
      onValueChange={setQuery}
    />
  ) : null;

  return (
    <Menu
      controller={controller}
      open={scope.open}
      container={container}
      onOpenChange={(nextOpen, details) => {
        if (!nextOpen && details.reason === "focus-out") {
          onFocusOutside?.({ preventDefault: details.cancel, originalEvent: details.event });
        }
        if (!details.canceled) scope.onOpenChange?.({ open: nextOpen });
      }}
    >
      <SearchableMenuTrigger trigger={trigger} open={scope.open} />
      {inlineOutlet}
      <MenuContent
        ref={contentRef}
        className="pstdio-searchable-menu"
        side={side}
        align={align}
        sideOffset={positioning?.gutter}
        keepMounted={!lazyMount}
        style={{ width: menuWidth, ...sizing.content }}
      >
        {resolvedHeader}
        {searchInput}
        {shouldShowSeparator ? <MenuSeparator style={{ margin: 0 }} /> : null}
        <ScrollArea
          data-testid={config.contentTestId}
          viewportProps={{ style: { overscrollBehavior: "contain" } }}
          style={{ ...sizing.list, minHeight: 0 }}
        >
          <SearchableMenuRows
            items={filteredItems}
            multiple={multiple && !isShowingParent}
            selection={isShowingParent ? undefined : selection}
            closeOnSelect={config.closeOnSelect}
            emptyState={config.emptyState}
            onSelect={selectItem}
          />
        </ScrollArea>
      </MenuContent>
    </Menu>
  );
};
