export { isKanbanRowResource, mergeKanbanViewRowActions } from "./use-kanban-row-actions";

import { Box, Stack } from "@chakra-ui/react";
import { resourceKey } from "@pstdio/sdk/extensions";
import {
  Board,
  type KanbanRendererProps,
  KanbanRendererSkeleton,
  useKanbanRendererStore,
} from "@pstdio/ui/kanban-renderer";
import { type ReactNode, useEffect, useRef, useSyncExternalStore } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type {
  KanbanRendererRow,
  RegisteredKanbanRendererContribution,
  WorkbenchCore,
  WorkbenchPanelInstance,
} from "../../model";
import { rendererReadKey } from "../../model";
import { bindKanbanRendererContribution } from "../../model/registries/renderers/kanban-renderer-binding";
import { rendererResourceDependency } from "../../model/registries/renderers/renderer-refresh-key";
import { reportUserActionError } from "../../model/shared/run-user-action";
import { setWorkbenchSelection } from "../../model/workbench-context";
import type { CommandParamFieldRenderer } from "../../shell/command-palette/command-params-dialog";
import { useLiveResourceRefresh } from "../../shell/shared/use-live-resource-refresh";
import { useOperationAuthority } from "../../shell/shared/use-operation-authority";
import { useWorkbenchStore } from "../../shell/shared/use-workbench-store";
import {
  kanbanPageFields,
  kanbanSearchFields,
  plannerPageSettings,
  rendererPagePresentation,
} from "../renderer-page-fields";
import { rendererQueryKey } from "../renderer-query-key";
import { RendererReadNotice } from "../renderer-read-notice";
import { shareEqualValue } from "../share-equal-value";
import { useCollectionOperations } from "../use-collection-operations";
import { usePageParams } from "../use-page-params";
import { useRendererPages } from "../use-renderer-pages";
import { useRendererRead } from "../use-renderer-read";
import { useRendererViews } from "../use-renderer-views";
import { ViewToolbarActions } from "../view-toolbar-actions";
import { boardComposition } from "./board-composition";
import { bindKanbanColumnAction, bindKanbanRowWrites, isPlannerTicketsBoard } from "./kanban-move";
import type { ReactRegisteredKanbanRendererContribution } from "./kanban-presentation";
import { loadKanbanRows, resolveKanbanQueryPresentation } from "./kanban-query-result";
import { boardCreations, createRowWithRefreshHold } from "./kanban-view-creations";
import { resolveKanbanRendererStorageKey } from "./kanban-view-storage";
import { hasLiveRow } from "./live-row";
import { projectAcknowledgedMove } from "./project-kanban-move-counts";
import {
  kanbanBoardAwaitsSettling,
  projectKanbanBoard,
  projectKanbanColumnArchive,
  projectKanbanResourceChange,
} from "./project-kanban-resource-change";
import { useBoardLane } from "./use-board-lane";
import { useKanbanAttributes } from "./use-kanban-attributes";
import { useKanbanFilterCounts } from "./use-kanban-filter-counts";
import { useKanbanPageAttributes } from "./use-kanban-page-attributes";
import { useKanbanRowActions } from "./use-kanban-row-actions";

type KanbanReadResult = Awaited<ReturnType<typeof loadKanbanRows>> & { laneKey?: string };

interface WorkbenchKanbanViewProps {
  workbench: WorkbenchCore;
  visible?: boolean;
  renderParamField?: CommandParamFieldRenderer;
  contribution: RegisteredKanbanRendererContribution;
  Renderer?: import("react").ComponentType<KanbanRendererProps>;
  resolveSettings?: (
    settings: import("../../model").KanbanRendererSettings,
  ) => import("../../model").KanbanRendererSettings;
  placement: WorkbenchPanelInstance;
}

interface WorkbenchKanbanViewFrameProps {
  children: ReactNode;
}

// Board columns and the list own vertical scrolling, so the renderer always gets a bounded height.
// The workbench region's outer ScrollArea must not become the scroll owner, or the list mounts every row.
const WorkbenchKanbanViewFrame = (props: WorkbenchKanbanViewFrameProps) => {
  const { children } = props;

  return (
    <Stack h="full" minH="0" gap="0" bg="bg" overflow="hidden" position="relative">
      <Box position="absolute" inset="0" minH="0" minW="0" overflow="hidden" display="flex" flexDirection="column">
        {children}
      </Box>
    </Stack>
  );
};

const emptyRows: KanbanRendererRow[] = [];
const noopSubscribe = () => () => {};

const resolveViewSettings = (
  props: WorkbenchKanbanViewProps,
  settings: import("../../model").KanbanRendererSettings,
) => (props.resolveSettings ? props.resolveSettings(settings) : settings);

const hasKanbanRowTarget = (row: KanbanRendererRow): boolean =>
  Boolean(row.target || row.children?.some(hasKanbanRowTarget));

const kanbanReadNotice = (error: string | undefined, initial: boolean, retry: () => void) =>
  error ? <RendererReadNotice error={error} initial={initial} retry={retry} /> : null;

const useBoardViewSettings = (contribution: ReactRegisteredKanbanRendererContribution, storageKey: string) => {
  const provider = contribution.viewsProvider;
  const viewsSource = useSyncExternalStore(
    provider?.subscribe ?? noopSubscribe,
    provider?.getSnapshot ?? (() => undefined),
    provider?.getSnapshot ?? (() => undefined),
  );
  const initialState = {
    settings: contribution.defaultSettings,
    filter: contribution.defaultFilter,
    sorts: contribution.defaultSorts,
  };

  const storedSettings = useKanbanRendererStore(storageKey, (state) => state.settings, initialState);
  const filter = useKanbanRendererStore(storageKey, (state) => state.filter, initialState);
  const sorts = useKanbanRendererStore(storageKey, (state) => state.sorts, initialState);
  const views = useRendererViews(
    {
      storageKey,
      initialState: { settings: storedSettings, filter: contribution.defaultFilter, sorts: contribution.defaultSorts },
      viewsSource,
      defaultViews: contribution.defaultViews,
      defaultActiveViewId: contribution.defaultActiveViewId,
    },
    provider,
  );
  return { provider, viewsSource, storedSettings, filter, sorts, views };
};

const useAcceptedRows = (accepted: KanbanReadResult | undefined, visible: boolean | undefined, refresh: () => void) => {
  const rows = accepted?.rows ?? emptyRows;
  useLiveResourceRefresh(visible !== false && rows.some(hasLiveRow), refresh);
  return rows;
};

export const WorkbenchKanbanView = (props: WorkbenchKanbanViewProps) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench, placement, Renderer = Board } = props;
  useEffect(() => () => setWorkbenchSelection(workbench, placement.instanceId), [workbench, placement.instanceId]);
  const createDraftAuthority = useOperationAuthority(workbench);
  const pageParams = usePageParams(workbench, placement);
  // Queries, writes and metadata belong to this placement's resource, not to the page routed in Main.
  const contribution = bindKanbanRendererContribution(props.contribution as ReactRegisteredKanbanRendererContribution, {
    instanceId: placement.instanceId,
    resource: placement.resource,
  });
  const declaredAttributes = useKanbanAttributes(contribution.attributes);
  const storageKey = resolveKanbanRendererStorageKey(contribution.id, placement, contribution.storageScope);
  const { provider, viewsSource, storedSettings, filter, sorts, views } = useBoardViewSettings(
    contribution,
    storageKey,
  );
  const settings = resolveViewSettings(props, storedSettings);
  const resource = resourceKey(placement.resource);
  const plannerTickets = isPlannerTicketsBoard(contribution.id);
  // Planner's list and board use the same ticket selection. Keep the list's ID field in both
  // projections so changing how the rows are displayed preserves the loaded window and cursor.
  const pageSettings = plannerTickets ? plannerPageSettings(settings) : settings;
  const ownerKey = rendererReadKey(placement);
  const { extensionLaneAvailable, renderLane, laneKey, laneSelection, laneBase, laneColumnKeys } = useBoardLane(
    workbench,
    ownerKey,
    storageKey,
    resource,
    settings,
    props.visible !== false &&
      declaredAttributes.some(({ id, type }) => id === settings.columnGrouping && type.kind === "enum"),
    { filter, sorts },
    contribution,
  );
  const schemaKey = rendererQueryKey([contribution.id, contribution.queryScope, resource]);
  const pageAttributes = useKanbanPageAttributes(schemaKey, declaredAttributes);
  const pages = useRendererPages<KanbanRendererRow>({
    identity: rendererQueryKey([
      contribution.id,
      resource,
      pageSettings,
      filter,
      sorts,
      pageParams,
      laneSelection,
      laneBase,
    ]),
    scope: storageKey,
    fields: kanbanPageFields(pageAttributes.attributes, pageSettings),
    searchFields: kanbanSearchFields(settings),
    presentation: rendererPagePresentation(pageAttributes.attributes),
    providerOwnsGrouping: plannerTickets,
    initialPageSize: contribution.initialPageSize,
    rowId: (row) => row.id,
  });
  const paged = Boolean(contribution.executePage);
  // The last board a load produced, for the next load to compare against. Written by the load itself,
  // so overlapping reads see it before React renders it.
  const lastLoaded = useRef<unknown>(undefined);

  const query = {
    sourceId: contribution.id,
    queryScope: contribution.queryScope,
    queryKey: rendererQueryKey([contribution.id, resource]),
    dependency: rendererResourceDependency(placement.resource),
    projectionKey: rendererQueryKey([
      contribution.id,
      contribution.queryScope,
      resource,
      laneSelection,
      laneBase,
      pageSettings,
      filter,
      sorts,
      pageParams,
      pages.request.search,
      pages.request.collapsedGroups,
    ]),
    refreshKey: rendererQueryKey([
      laneKey,
      laneBase,
      pageSettings,
      filter,
      sorts,
      pageParams,
      ...(paged ? [pages.refreshKey] : []),
    ]),
  };
  const state = { laneBase, laneSelection, settings, filter, sorts, pageParams, resource: placement.resource };

  const read = useRendererRead<KanbanReadResult>({
    ...query,
    enabled: views.ready,
    notice: { title: contribution.title, visible: props.visible, waiting: !views.ready },
    workbench,
    ownerKey,
    queryEvents: contribution.queryEvents,
    onAccept: pages.accept,
    projectResourceChange: (value, resource, change) => projectKanbanResourceChange(value, resource, change, filter),
    load: async (signal, _publish, accepted) => {
      const loaded = await loadKanbanRows(contribution, state, pages, signal, accepted);
      // Rows equal to the last loaded board keep their objects, so a reload that changed nothing,
      // such as returning to the page, renders no cards again.
      signal.throwIfAborted();
      const shared = shareEqualValue(lastLoaded.current, laneKey ? { ...loaded, laneKey } : loaded);
      lastLoaded.current = shared;
      return shared;
    },
    subscribe: contribution.subscribe,
  });
  const accepted = read.acceptedValue?.laneKey === laneKey ? read.acceptedValue : undefined;
  const acceptedRows = useAcceptedRows(accepted, props.visible, read.refreshInBackground);
  const mutations = useCollectionOperations<KanbanReadResult>(workbench, query, acceptedRows, (snapshot, move) =>
    projectAcknowledgedMove(snapshot, move, settings),
  );
  const resourceChanges = useWorkbenchStore(workbench.resources.preview.store, (state) => state.changes);
  const board = projectKanbanBoard(accepted, resourceChanges, mutations.pending, settings, filter, query);
  const settling = kanbanBoardAwaitsSettling(accepted, resourceChanges, mutations, settings, filter, query);
  const rows = board?.rows ?? emptyRows;
  const page = useKanbanFilterCounts(workbench, contribution, ownerKey, state, pages.request, board?.page);
  const pendingCreations = boardCreations(
    mutations.pending,
    rows,
    query.queryScope?.projectId,
    mutations.originatingRead.key,
  );
  const presentation = resolveKanbanQueryPresentation(contribution, read.value, declaredAttributes);
  pageAttributes.accept(read.value?.attributes, paged);
  // Use the read's and pages' own functions, not the `read` and `pages` objects, which change on
  // every load step. Row callbacks that change rebuild every card on the board.
  const { mutate, holdRefresh } = read;

  const { handleOpenRow, getRowContextMenuActions } = useKanbanRowActions(
    workbench,
    placement,
    contribution,
    translate("openRow"),
  );
  // Tabs, filter pills, and columns read their labels from the views and the query's fields.
  // Until both arrive, show the view's shape instead of controls that would print raw ids.
  if ((provider && !viewsSource) || (!read.value && !read.error)) {
    return (
      <WorkbenchKanbanViewFrame>
        <KanbanRendererSkeleton viewMode={settings.viewMode} />
      </WorkbenchKanbanViewFrame>
    );
  }

  const readNotice = kanbanReadNotice(read.error, !read.value, () => void read.retry());

  return (
    <WorkbenchKanbanViewFrame>
      {read.value ? readNotice : null}
      <Renderer
        extensionLaneAvailable={extensionLaneAvailable}
        renderLane={renderLane}
        laneColumnKeys={laneColumnKeys}
        laneRules={[...(laneBase ? [laneBase.rule] : []), ...(laneSelection ? [laneSelection.rule] : [])]}
        page={pages.controls(page, read.loading, paged, accepted?.position, mutations.isSaving() || settling)}
        itemLabel={
          contribution.resourceKind ? workbench.resources.getKind(contribution.resourceKind)?.label : undefined
        }
        viewsSource={viewsSource}
        rows={rows}
        contentPlaceholder={read.value ? undefined : readNotice}
        storageKey={storageKey}
        attributes={presentation.attributes}
        defaultSettings={contribution.defaultSettings}
        defaultFilter={contribution.defaultFilter}
        defaultSorts={contribution.defaultSorts}
        defaultViews={contribution.defaultViews}
        defaultActiveViewId={contribution.defaultActiveViewId}
        emptyTitle={contribution.emptyTitle}
        emptyDescription={contribution.emptyDescription}
        getBoardColumnConfig={presentation.getBoardColumnConfig}
        {...boardComposition(contribution)}
        onRowClick={contribution.onRowActivate || rows.some(hasKanbanRowTarget) ? handleOpenRow : undefined}
        onActionError={(error, action) => reportUserActionError(workbench, action, error)}
        {...bindKanbanRowWrites(contribution, mutations.submit)}
        createRow={contribution.createRow}
        createDraftAuthority={createDraftAuthority}
        pendingCreations={pendingCreations}
        onCreateRow={createRowWithRefreshHold(contribution.onCreateRow, holdRefresh, {
          originatingRead: mutations.originatingRead,
          canOpenCreatedRow: () => workbench.viewers.captureContext(placement.placementIdentity).isViewerCurrent,
        })}
        onColumnAction={bindKanbanColumnAction(
          contribution.onColumnAction,
          workbench,
          async (columnId, actionId, write) => {
            if (actionId === "archive_all" && plannerTickets)
              return mutations.archiveColumn(
                { columnId, projectionKey: query.projectionKey },
                () => mutate((snapshot) => snapshot, write),
                (snapshot) => projectKanbanColumnArchive(snapshot, columnId, filter),
              );
            // Earlier moves reconcile against this read. Wait before holding it.
            await mutations.waitForPendingWrites();
            await mutate((snapshot) => snapshot, write);
          },
        )}
        getRowContextMenuActions={getRowContextMenuActions}
        toolbarActions={
          <ViewToolbarActions
            workbench={workbench}
            actions={contribution.toolbarActions}
            context={{ resource: placement.resource }}
            renderParamField={props.renderParamField}
          />
        }
      />
    </WorkbenchKanbanViewFrame>
  );
};
