import { Box } from "@chakra-ui/react";
import type { ViewFilterGroup, ViewSort } from "@pstdio/sdk/extensions";
import { useEffect, useState } from "react";
import { CollectionViewBar } from "@/components/collection-view/collection-view-bar";
import { type CollectionSavedView, EMPTY_VIEW_FILTER } from "@/components/collection-view/collection-view-types";
import { DisplaySortControl } from "@/components/collection-view/display-sort-control";
import { useCollectionViewStore } from "@/components/collection-view/use-collection-view-store";
import { useCollectionViews } from "@/components/collection-view/use-collection-views";
import { DisplayMenu } from "@/components/kanban-renderer/display-menu";
import { storyFields, storyOptions } from "./collection-view-story-fixtures";

interface StorySettings {
  displayProperties: string[];
  viewMode: "board" | "list";
  columnGrouping: string;
  rowGrouping: string;
}

const settings: StorySettings = {
  displayProperties: [],
  viewMode: "board",
  columnGrouping: "none",
  rowGrouping: "none",
};

interface BarProps {
  storageKey: string;
  filter?: ViewFilterGroup;
  sorts?: ViewSort[];
  /** Applied after the view loads, so the tab shows unsaved changes. */
  editedSorts?: ViewSort[];
  largeCollection?: boolean;
}

export const Bar = (props: BarProps) => {
  const { storageKey, filter = EMPTY_VIEW_FILTER, sorts = [], editedSorts } = props;
  const [savedViews, setSavedViews] = useState<(CollectionSavedView<StorySettings> & { builtIn: boolean })[]>([
    { id: "all", title: "All tickets", settings, filter, sorts, builtIn: false },
    { id: "mine", title: "My work", settings, filter: EMPTY_VIEW_FILTER, sorts: [], builtIn: false },
  ]);
  const [search, setSearch] = useState("");
  const initialState = { settings };
  const viewsSource = {
    views: savedViews,
    defaultViewId: "all",
    onCreateView: async (input: Omit<CollectionSavedView<StorySettings>, "id">) => {
      const view = { ...input, id: crypto.randomUUID(), builtIn: false };
      setSavedViews((current) => [...current, view]);
      return view;
    },
    onUpdateView: async (id: string, input: Partial<CollectionSavedView<StorySettings>>) =>
      setSavedViews((current) =>
        current.map((view) =>
          view.id === id
            ? {
                ...view,
                ...input,
                sorts:
                  input.sorts?.map((sort) => ({ direction: sort.direction, attributeId: sort.attributeId })) ??
                  view.sorts,
              }
            : view,
        ),
      ),
    onDeleteView: async (id: string) => setSavedViews((current) => current.filter((view) => view.id !== id)),
    onSetDefaultView: async () => undefined,
  };
  const views = useCollectionViews({ storageKey, initialState, viewsSource });
  const reset = useCollectionViewStore(storageKey, initialState, (state) => state.reset);
  const activateView = useCollectionViewStore(storageKey, initialState, (state) => state.activateView);
  const currentSorts = useCollectionViewStore(storageKey, initialState, (state) => state.sorts);
  const setSorts = useCollectionViewStore(storageKey, initialState, (state) => state.setSorts);
  // Start each story from its first view. Apply edits after the view's mount effect selects it.
  useState(() => {
    reset();
    if (savedViews[0]) activateView(savedViews[0]);
  });
  useEffect(() => {
    if (editedSorts) setSorts(editedSorts);
  }, [editedSorts, setSorts]);

  return (
    <Box bg="bg">
      <CollectionViewBar
        itemLabel="Ticket"
        storageKey={storageKey}
        initialState={initialState}
        views={views.views}
        viewsSource={viewsSource}
        fields={storyFields}
        optionsFor={(field) =>
          storyOptions(field).map((option) =>
            props.largeCollection && option.count ? { ...option, count: option.count * 137 } : option,
          )
        }
        search={search}
        onSearchChange={setSearch}
        searchResultLabel={search ? "4 of 10" : undefined}
        displayControl={
          <DisplayMenu
            settings={settings}
            groupingOptions={[]}
            displayPropertyOptions={[]}
            onViewModeChange={() => undefined}
            onColumnGroupingChange={() => undefined}
            onRowGroupingChange={() => undefined}
            onDisplayPropertyToggle={() => undefined}
            sortControl={<DisplaySortControl fields={storyFields} sorts={currentSorts} onSortsChange={setSorts} />}
          />
        }
      />
    </Box>
  );
};
