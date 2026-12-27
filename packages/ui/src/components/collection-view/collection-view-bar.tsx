import { Box, Button, HStack, Icon, Stack } from "@chakra-ui/react";
import { ListFilter, RotateCcw } from "lucide-react";
import { createContext, type ReactNode, type RefObject, useContext, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ActionErrorSlot } from "@/components/primitives/action-error-slot";
import { AlertMessage } from "@/components/primitives/alert";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { Tooltip } from "@/components/primitives/tooltip";
import type { AttributeDescriptor } from "../kanban-renderer/types";
import { useBarBorder } from "../view-layout";
import { addAdvancedGroup, normalFilter, setAdvancedGroup } from "./advanced-filter";
import { AdvancedFilterPill } from "./advanced-filter-pill";
import { CollectionItemLabelContext } from "./collection-item-label";
import { findField } from "./collection-view-fields";
import { countFilterRules } from "./collection-view-filter";
import { FilterRulePill } from "./collection-view-pills";
import { setRuleAt } from "./collection-view-rules";
import { CollectionViewTabs } from "./collection-view-tabs";
import { type CollectionSavedView, type CollectionViewsSource, EMPTY_VIEW_FILTER } from "./collection-view-types";
import { FilterMenu } from "./filter-menu";
import type { RuleValueOption } from "./filter-rule-value";
import {
  type CollectionViewStoreInitialState,
  type CollectionViewStoreState,
  useCollectionViewStore,
} from "./use-collection-view-store";
import { isCollectionViewDirty, saveCollectionView } from "./use-collection-views";
import { ViewBarPopover } from "./view-bar-popover";
import { ViewSearchField } from "./view-search-field";

export interface CollectionViewBarProps<TSettings> {
  storageKey: string;
  /** Singular resource label used as the subject of boolean predicates. */
  itemLabel?: string;
  initialState: CollectionViewStoreInitialState<TSettings>;
  views: (CollectionSavedView<TSettings> & { builtIn: boolean })[];
  viewsSource?: CollectionViewsSource<TSettings>;
  /** Every field of the view. Filter offers the filterable ones and Sort the sortable ones. */
  fields: AttributeDescriptor[];
  optionsFor: (field: AttributeDescriptor) => RuleValueOption[];
  /** Search is screen state owned by the renderer. It is never saved. */
  search: string;
  onSearchChange: (value: string) => void;
  searchResultLabel?: string;
  leading?: ReactNode;
  actions?: ReactNode;
  displayControl: ReactNode;
  align?: "split" | "end";
}

/** Elements outside the bar that take its parts. A part whose element has not mounted yet waits for it. */
export interface CollectionBarSlots {
  views?: HTMLElement | null;
  filters?: HTMLElement | null;
}
export const CollectionBarSlotsContext = createContext<CollectionBarSlots>({});

const placePart = (part: ReactNode, slot: HTMLElement | null | undefined) => {
  if (slot === undefined) return part;
  return slot && createPortal(part, slot);
};

interface CountButtonProps {
  label: string;
  icon: typeof ListFilter;
  count: number;
  buttonRef: RefObject<HTMLButtonElement | null>;
  onClick: () => void;
}

/** An icon button while the view has no rules, then a button that shows the rule count. */
const CountButton = (props: CountButtonProps) => {
  const { label, icon, count, buttonRef, onClick } = props;
  return (
    <Tooltip content={label}>
      <Button ref={buttonRef} aria-label={label} variant={count > 0 ? "subtle" : "ghost"} size="2xs" onClick={onClick}>
        <Icon as={icon} />
        {count > 0 ? count : null}
      </Button>
    </Tooltip>
  );
};

/** One view bar for data tables and both kanban displays: saved views, then Search, Filter, and Display. */
export const CollectionViewBar = <TSettings,>(props: CollectionViewBarProps<TSettings>) => {
  const { storageKey, initialState, views, viewsSource, fields, optionsFor } = props;
  const { search, onSearchChange, searchResultLabel, leading, actions, displayControl, align = "split" } = props;
  const store: CollectionViewStoreState<TSettings> = useCollectionViewStore(storageKey, initialState, (state) => state);
  const { activeViewId, settings, sorts, openMenu, openRuleIndex } = store;
  const filter = normalFilter(store.filter);
  const { activateView, setFilter, setOpenMenu, setOpenRuleIndex, selectRule } = store;
  const activeView = views.find((view) => view.id === activeViewId);
  const state = { settings, filter, sorts };
  const dirty = isCollectionViewDirty(activeView, state);
  const filterFields = fields.filter((field) => field.filterable);
  const filterButtonRef = useRef<HTMLButtonElement>(null);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const open = () => setOpenMenu(openMenu === "filter" ? null : "filter");
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  };
  const createView = async (input: Parameters<CollectionViewsSource<TSettings>["onCreateView"]>[0]) => {
    if (viewsSource) activateView(await viewsSource.onCreateView(input));
  };
  const optionsForId = (id: string) => {
    const field = findField(filterFields, id);
    return field ? optionsFor(field) : [];
  };
  const showCriteria = dirty || filter.rules.length > 0 || Boolean(filter.groups?.length);
  const addAdvanced = () => {
    setOpenMenu(null);
    setFilter(addAdvancedGroup(filter));
  };

  const slots = useContext(CollectionBarSlotsContext);
  const hasRow = slots.views === undefined || slots.filters === undefined;
  const border = useBarBorder();
  const viewsPart = (
    <>
      {leading}
      <CollectionViewTabs
        views={views}
        activeViewId={activeViewId}
        viewsSource={viewsSource}
        dirty={dirty}
        busy={busy}
        state={state}
        onActivate={activateView}
        run={run}
        createView={createView}
      />
    </>
  );
  const filtersPart = (
    <>
      <ViewSearchField value={search} onValueChange={onSearchChange} resultLabel={searchResultLabel} />
      <CountButton
        label="Filter"
        icon={ListFilter}
        count={countFilterRules(filter)}
        buttonRef={filterButtonRef}
        onClick={open}
      />
      {displayControl}
      {actions}
    </>
  );
  return (
    <CollectionItemLabelContext.Provider value={props.itemLabel ?? "Item"}>
      <Stack
        position="relative"
        data-testid="collection-view-bar"
        gap="0"
        flexShrink={0}
        {...(hasRow || showCriteria ? border : {})}
      >
        <HStack height="view-bar" minW="0" gap="2xs" paddingX="xs" display={hasRow ? "flex" : "none"}>
          {placePart(viewsPart, slots.views)}
          {align === "split" ? <Box flex="1" /> : null}
          {placePart(filtersPart, slots.filters)}
        </HStack>

        {showCriteria ? (
          <HStack
            data-testid="collection-view-criteria"
            height="view-subheader"
            minW="0"
            gap="2xs"
            paddingX="xs"
            borderTopWidth={hasRow ? "1px" : undefined}
            borderColor="border.subtle"
          >
            <ScrollArea
              flex="1"
              minW="0"
              showHorizontalScrollbar
              showVerticalScrollbar={false}
              contentProps={{ height: "full", display: "flex", alignItems: "center" }}
            >
              <HStack gap="2xs" width="max-content">
                {filter.rules.map((rule, index) => (
                  <FilterRulePill
                    key={`${index}:${rule.attributeId}`}
                    fields={filterFields}
                    rule={rule}
                    options={optionsForId(rule.attributeId)}
                    open={openRuleIndex === index}
                    onOpenChange={(isOpen) => setOpenRuleIndex(isOpen ? index : null)}
                    onChange={(next) => setFilter(setRuleAt(filter, index, next))}
                    onRemove={() => {
                      setOpenRuleIndex(null);
                      setFilter(setRuleAt(filter, index, undefined));
                    }}
                  />
                ))}
                {filter.groups?.map((group, index) => (
                  <AdvancedFilterPill
                    key={index}
                    fields={filterFields}
                    group={group}
                    optionsFor={optionsFor}
                    onChange={(next) => setFilter(setAdvancedGroup(filter, index, next))}
                    onRemove={() => setFilter(setAdvancedGroup(filter, index))}
                  />
                ))}
              </HStack>
            </ScrollArea>
            {dirty ? (
              <>
                <Button size="2xs" variant="outline" onClick={() => activeView && activateView(activeView)}>
                  <RotateCcw />
                  Reset
                </Button>
                <Button
                  size="2xs"
                  variant="primary"
                  disabled={!viewsSource || busy}
                  onClick={() =>
                    viewsSource &&
                    activeView &&
                    run(() => saveCollectionView(viewsSource, activeView, state, createView))
                  }
                >
                  {activeView?.builtIn ? "Save as new view" : "Save view"}
                </Button>
              </>
            ) : null}
          </HStack>
        ) : null}

        {error ? (
          <ActionErrorSlot edge="below">
            <AlertMessage compact status="error" title={error} onClose={() => setError(undefined)} />
          </ActionErrorSlot>
        ) : null}

        <ViewBarPopover
          open={openMenu === "filter"}
          onOpenChange={(isOpen) => setOpenMenu(isOpen ? "filter" : null)}
          anchorRef={filterButtonRef}
          placement="bottom-end"
          width="min(440px, calc(100vw - 32px))"
          padding="0"
          testId="filter-menu-popover"
        >
          <FilterMenu
            fields={filterFields}
            filter={filter}
            optionsFor={optionsFor}
            onSelectRule={selectRule}
            onAddAdvanced={addAdvanced}
            onClear={() => {
              setOpenMenu(null);
              setOpenRuleIndex(null);
              setFilter(EMPTY_VIEW_FILTER);
            }}
          />
        </ViewBarPopover>
      </Stack>
    </CollectionItemLabelContext.Provider>
  );
};
