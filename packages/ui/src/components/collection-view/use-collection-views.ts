import type { ViewFilterGroup } from "@pstdio/sdk/extensions";
import { useEffect, useRef } from "react";
import { useStore } from "zustand";
import { useHostStorage } from "../../utils/host-storage";
import type { AttributeDescriptor } from "../kanban-renderer/types";
import { normalFilter } from "./advanced-filter";
import {
  type CollectionSavedView,
  type CollectionViewState,
  type CollectionViewsSource,
  EMPTY_VIEW_FILTER,
} from "./collection-view-types";
import { normalizeBooleanViewFilter } from "./normalize-boolean-view-filter";
import {
  type CollectionViewStoreInitialState,
  type CollectionViewStoreState,
  getCollectionViewStore,
} from "./use-collection-view-store";

const normalizeStoredFilter = <TSettings>(
  state: CollectionViewStoreState<TSettings>,
  fields?: AttributeDescriptor[],
) => {
  if (!fields) return;
  const normalized = normalizeBooleanViewFilter(state.filter, fields);
  if (normalized !== state.filter) state.setFilter(normalized);
};

// The order of these lists does not change what the view shows.
const UNORDERED_SETTINGS = new Set(["displayProperties", "hiddenColumns"]);

const comparableSettings = (settings: unknown) =>
  Object.entries(settings as Record<string, unknown>)
    .filter(([key, value]) => key !== "swimlanes" || value != null)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => [key, UNORDERED_SETTINGS.has(key) && Array.isArray(value) ? [...value].sort() : value]);

const comparableFilter = (filter: ViewFilterGroup): unknown => ({
  conjunction: filter.conjunction,
  rules: filter.rules.map((rule) => ({
    attributeId: rule.attributeId,
    condition: rule.condition,
    value: Array.isArray(rule.value) ? [...rule.value].sort() : rule.value,
  })),
  groups: filter.groups?.length ? filter.groups.map(comparableFilter) : undefined,
});

/** Search never counts: it is screen state, so it never marks a view as changed. */
export const isCollectionViewDirty = <TSettings>(
  view: CollectionSavedView<TSettings> | undefined,
  state: CollectionViewState<TSettings>,
) => {
  if (!view) return false;
  const comparable = (value: CollectionViewState<TSettings>) =>
    JSON.stringify([
      comparableSettings(value.settings),
      comparableFilter(normalFilter(value.filter)),
      value.sorts.map((sort) => [sort.attributeId, sort.direction]),
    ]);
  return comparable(view) !== comparable(state);
};

/** Saves edits to a view. Built-in views are read-only, so edits to one become the user's own copy. */
export const saveCollectionView = <TSettings>(
  source: CollectionViewsSource<TSettings>,
  view: CollectionSavedView<TSettings> & { builtIn: boolean },
  state: CollectionViewState<TSettings>,
  createView: (input: Parameters<CollectionViewsSource<TSettings>["onCreateView"]>[0]) => Promise<void>,
) => (view.builtIn ? createView({ title: `${view.title} copy`, ...state }) : source.onUpdateView(view.id, state));

export interface CollectionViewsInput<TSettings> {
  /** Defer initial selection while the host loads the available saved views. */
  enabled?: boolean;
  storageKey: string;
  fields?: AttributeDescriptor[];
  initialState: CollectionViewStoreInitialState<TSettings>;
  viewsSource?: CollectionViewsSource<TSettings>;
  defaultViews?: CollectionSavedView<TSettings>[];
  defaultActiveViewId?: string;
}

/** Picks the views a renderer offers and keeps the store on a view that still exists. */
export const useCollectionViews = <TSettings>(input: CollectionViewsInput<TSettings>) => {
  const store = getCollectionViewStore(input.storageKey, input.initialState, useHostStorage());
  const activeViewId = useStore(store, (state) => state.activeViewId);
  const { settings, filter = EMPTY_VIEW_FILTER, sorts = [] } = input.initialState;
  const defaults = input.defaultViews?.length
    ? input.defaultViews
    : [{ id: "default", title: "All", settings, filter, sorts }];
  const sourceViews = input.viewsSource?.views ?? defaults.map((view) => ({ ...view, builtIn: true }));
  const views = input.fields
    ? sourceViews.map((view) => {
        const filter = normalizeBooleanViewFilter(view.filter, input.fields!);
        return filter === view.filter ? view : { ...view, filter };
      })
    : sourceViews;
  const defaultId = [input.viewsSource?.defaultViewId, input.defaultActiveViewId, views[0]?.id].find((id) =>
    views.some((view) => view.id === id),
  );
  const previous = useRef<{ views: CollectionSavedView<TSettings>[]; active?: CollectionSavedView<TSettings> }>(
    undefined,
  );
  useEffect(() => {
    if (input.enabled === false) return;
    const state = store.getState();
    normalizeStoredFilter(state, input.fields);
    const active = views.find((view) => view.id === activeViewId);
    const prior = previous.current;
    if (!active) {
      // A create response can select its view before the sync event arrives.
      // Only replace missing selections on mount or when a known view was deleted.
      if (!prior || !activeViewId || prior.views.some((view) => view.id === activeViewId)) {
        const fallback = views.find((view) => view.id === defaultId) ?? views[0];
        if (fallback) state.activateView(fallback);
      }
    } else if (
      prior?.active?.id === active.id &&
      !isCollectionViewDirty(prior.active, state) &&
      isCollectionViewDirty(active, state)
    ) {
      // Another client saved the view this person has open without edits: follow it.
      state.activateView(active);
    }
    previous.current = { views, active };
  }, [store, views, defaultId, activeViewId, input.fields, input.enabled]);
  return { views, defaultId, ready: input.enabled !== false && views.some((view) => view.id === activeViewId) };
};
