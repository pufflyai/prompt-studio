import { Box, Stack } from "@chakra-ui/react";
import { resourceKey } from "@pstdio/sdk/extensions";
import type { ResourceContextAction } from "@pstdio/ui";
import {
  KanbanRenderer,
  type KanbanRendererProps,
  KanbanRendererSkeleton,
  useKanbanRendererStore,
} from "@pstdio/ui/kanban-renderer";
import { type ReactNode, useEffect, useRef, useSyncExternalStore } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { BoardCreationIntent } from "../../extension-host/host/workbench-create-operation";
import type {
  KanbanRendererRow,
  RegisteredKanbanRendererContribution,
  ResourceRef,
  WorkbenchCore,
  WorkbenchPanelInstance,
} from "../../model";
import { rendererReadKey } from "../../model";
import type { OperationPreview } from "../../model/registries/mutations/operation-types";
import { bindKanbanRendererContribution } from "../../model/registries/renderers/kanban-renderer-binding";
import type { KanbanRendererCreateRequest } from "../../model/registries/renderers/kanban-renderer-registry";
import { rendererResourceDependency } from "../../model/registries/renderers/renderer-refresh-key";
import { reportUserActionError, runUserAction } from "../../model/shared/run-user-action";
import { boundedResource, setWorkbenchSelection } from "../../model/workbench-context";
import type { CommandParamFieldRenderer } from "../../shell/command-palette/command-params-dialog";
import { useWorkbenchResourceActionResolver } from "../../shell/menus/resource-actions";
import { useOperationAuthority } from "../../shell/shared/use-operation-authority";
import { useWorkbenchStore } from "../../shell/shared/use-workbench-store";
import { kanbanPageFields, kanbanSearchFields, rendererPagePresentation } from "../renderer-page-fields";
import { rendererQueryKey } from "../renderer-query-key";
import { RendererReadNotice } from "../renderer-read-notice";
import { shareEqualValue } from "../share-equal-value";
import { useCollectionOperations } from "../use-collection-operations";
import { usePageParams } from "../use-page-params";
import { useRendererPages } from "../use-renderer-pages";
import { useRendererRead } from "../use-renderer-read";
import { useRendererViews } from "../use-renderer-views";
import { ViewToolbarActions } from "../view-toolbar-actions";
import { bindKanbanColumnAction, bindKanbanRowWrites, isPlannerTicketsBoard } from "./kanban-move";
import type { ReactRegisteredKanbanRendererContribution } from "./kanban-presentation";
import { loadKanbanRows, resolveKanbanQueryPresentation } from "./kanban-query-result";
import { resolveKanbanRendererStorageKey } from "./kanban-view-storage";
import { projectAcknowledgedMove } from "./project-kanban-move-counts";
import {
  kanbanBoardAwaitsSettling,
  projectKanbanBoard,
  projectKanbanColumnArchive,
  projectKanbanResourceChange,
} from "./project-kanban-resource-change";
import { useKanbanAttributes } from "./use-kanban-attributes";
import { useKanbanFilterCounts } from "./use-kanban-filter-counts";
import { useKanbanPageAttributes } from "./use-kanban-page-attributes";

type KanbanReadResult = Awaited<ReturnType<typeof loadKanbanRows>>;

const boardCreations = (
  pending: readonly OperationPreview[],
  rows: KanbanRendererRow[],
  projectId: string | undefined,
  readKey: string,
) =>
  pending.flatMap((entry) => {
    if (entry.domain !== "resource.create" || !entry.intent || entry.projectId !== projectId) return [];
    const intent = entry.intent as BoardCreationIntent;
    if (intent.openCreatedRow && entry.status !== "unknown") return [];
    if (intent.viewKey !== readKey || rows.some(({ id }) => id === intent.confirmedId)) return [];
    return [{ key: entry.id, columnId: intent.columnId, title: intent.title, unconfirmed: entry.status === "unknown" }];
  });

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

export const isKanbanRowResource = (resource: unknown): resource is ResourceRef =>
  Boolean(
    resource &&
      typeof resource === "object" &&
      "type" in resource &&
      typeof resource.type === "string" &&
      "id" in resource &&
      typeof resource.id === "string",
  );

export const mergeKanbanViewRowActions = (
  resourceActions: ResourceContextAction[],
  contributionActions: ResourceContextAction[],
) => {
  const resourceActionKeys = new Set(resourceActions.map((action) => action.key));
  const resourceCommandIds = new Set(resourceActions.flatMap((action) => (action.commandId ? [action.commandId] : [])));
  return [
    ...resourceActions,
    ...contributionActions.filter(
      (action) =>
        !resourceActionKeys.has(action.key) && (!action.commandId || !resourceCommandIds.has(action.commandId)),
    ),
  ];
};

const resolveViewSettings = (
  props: WorkbenchKanbanViewProps,
  settings: import("../../model").KanbanRendererSettings,
) => (props.resolveSettings ? props.resolveSettings(settings) : settings);

const hasKanbanRowTarget = (row: KanbanRendererRow): boolean =>
  Boolean(row.target || row.children?.some(hasKanbanRowTarget));

const createRowWithRefreshHold = (
  createRow: RegisteredKanbanRendererContribution["onCreateRow"],
  holdRefresh: () => (() => void) | undefined,
  context: Pick<KanbanRendererCreateRequest, "originatingRead"> & {
    canOpenCreatedRow(): KanbanRendererCreateRequest["canOpenCreatedRow"];
  },
): KanbanRendererProps["onCreateRow"] => {
  if (!createRow) return undefined;
  return async (submission) => {
    const release = submission.openCreatedRow === false ? undefined : holdRefresh();
    const viewerCurrent = context.canOpenCreatedRow();
    try {
      await createRow({
        ...submission,
        originatingRead: context.originatingRead,
        canOpenCreatedRow: () => submission.canOpenCreatedRow?.() !== false && viewerCurrent?.() !== false,
      });
    } finally {
      release?.();
    }
  };
};

const kanbanReadNotice = (error: string | undefined, initial: boolean, retry: () => void) =>
  error ? <RendererReadNotice error={error} initial={initial} retry={retry} /> : null;

export const WorkbenchKanbanView = (props: WorkbenchKanbanViewProps) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench, placement, Renderer = KanbanRenderer } = props;
  useEffect(() => () => setWorkbenchSelection(workbench, placement.instanceId), [workbench, placement.instanceId]);
  const createDraftAuthority = useOperationAuthority(workbench);
  const pageParams = usePageParams(workbench, placement);
  // Queries, writes and metadata belong to this placement's resource, not to the page routed in Main.
  const contribution = bindKanbanRendererContribution(props.contribution as ReactRegisteredKanbanRendererContribution, {
    instanceId: placement.instanceId,
    resource: placement.resource,
  });
  const resolveResourceActions = useWorkbenchResourceActionResolver(workbench);
  const declaredAttributes = useKanbanAttributes(contribution.attributes);
  const storageKey = resolveKanbanRendererStorageKey(contribution.id, placement, contribution.storageScope);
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
  const settings = resolveViewSettings(props, storedSettings);
  const resource = resourceKey(placement.resource);
  const plannerTickets = isPlannerTicketsBoard(contribution.id);
  // Planner's list and board use the same ticket selection. Keep the list's ID field in both
  // projections so changing how the rows are displayed preserves the loaded window and cursor.
  const pageSettings = plannerTickets ? { ...settings, viewMode: "list" as const } : settings;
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
  const pageAttributes = useKanbanPageAttributes(
    rendererQueryKey([contribution.id, contribution.queryScope, resource]),
    declaredAttributes,
  );
  const pages = useRendererPages<KanbanRendererRow>({
    identity: rendererQueryKey([contribution.id, resource, pageSettings, filter, sorts, pageParams]),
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
      pageSettings,
      filter,
      sorts,
      pageParams,
      pages.request.search,
      pages.request.collapsedGroups,
    ]),
    refreshKey: rendererQueryKey([pageSettings, filter, sorts, pageParams, ...(paged ? [pages.refreshKey] : [])]),
  };
  const state = { settings, filter, sorts, pageParams, resource: placement.resource };
  const ownerKey = rendererReadKey(placement);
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
      const shared = shareEqualValue(lastLoaded.current, loaded);
      lastLoaded.current = shared;
      return shared;
    },
    subscribe: contribution.subscribe,
  });
  const acceptedRows = read.acceptedValue?.rows ?? emptyRows;
  const mutations = useCollectionOperations<KanbanReadResult>(workbench, query, acceptedRows, (snapshot, move) =>
    projectAcknowledgedMove(snapshot, move, settings),
  );
  const resourceChanges = useWorkbenchStore(workbench.resources.preview.store, (state) => state.changes);
  const board = projectKanbanBoard(read.acceptedValue, resourceChanges, mutations.pending, settings, filter, query);
  const settling = kanbanBoardAwaitsSettling(read.acceptedValue, resourceChanges, mutations, settings, filter, query);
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

  const handleOpenRow = (row: KanbanRendererRow) => {
    const projectId = workbench.pages.store.getState().projectId;
    const selected = projectId && isKanbanRowResource(row.resource) && boundedResource(row.resource, projectId);
    setWorkbenchSelection(
      workbench,
      placement.instanceId,
      selected ? { kind: "resources", items: [selected] } : { kind: "none" },
    );
    if (row.target) {
      void runUserAction(workbench, translate("openRow"), () => workbench.navigation.openTarget(row.target!));
      return;
    }
    if (contribution.onRowActivate)
      void runUserAction(workbench, translate("openRow"), () => contribution.onRowActivate!(row));
  };

  const getRowContextMenuActions = (row: KanbanRendererRow) => {
    const resourceActions = isKanbanRowResource(row.resource) ? resolveResourceActions(row.resource) : [];
    const contributionActions = (contribution.getRowContextMenuActions?.(row) ?? []).map((action) => ({
      ...action,
      onClick: () => runUserAction(workbench, action.label, () => action.onClick?.()),
    }));
    return mergeKanbanViewRowActions(resourceActions, contributionActions);
  };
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
        page={pages.controls(page, read.loading, paged, read.value?.position, mutations.isSaving() || settling)}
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
        hideToolbar={contribution.hideToolbar}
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
