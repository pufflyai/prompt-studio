import type {
  CollectionPage,
  CollectionPageRequest,
  KanbanRendererMove,
  QueryChangeEnvelope,
  ViewFilterGroup,
  ViewSort,
} from "@pstdio/sdk/extensions";
import type { ContributionMetadata, RegisteredContributionMetadata } from "../../shared/contributions/metadata";
import { byContributionPriority, normalizeContributionMetadata } from "../../shared/contributions/metadata";
import { createDisposable, type Disposable } from "../../shared/disposable";
import { createWorkbenchStore, type WorkbenchStore } from "../../shared/store/workbench-store";
import type { OperationInput } from "../mutations/operation-types";
import type { ResourceRef } from "../resources/resource-registry";
import type {
  AttributeDescriptor,
  AttributesSource,
  BoardColumnConfig,
  KanbanRendererCreateRowConfig,
  KanbanRendererCreateSubmission,
  KanbanRendererRow,
  KanbanRendererSavedView,
  KanbanRendererSettings,
  KanbanRendererViewsProvider,
  ResourceContextAction,
} from "./kanban-renderer-contracts";
import type { WorkbenchPanelRenderInput, WorkbenchRendererRegistry } from "./renderer-registry";
import type { ViewToolbarAction } from "./view-toolbar-action";

export interface KanbanRendererCreateRequest extends KanbanRendererCreateSubmission {
  originatingRead?: OperationInput<unknown>["originatingRead"];
}

export interface KanbanRendererQueryState {
  laneBase?: { extensionId: string; rule: import("@pstdio/sdk/extensions").ViewFilterRule };
  laneSelection?: import("@pstdio/sdk/extensions").KanbanLaneSelection;
  page?: CollectionPageRequest;
  pageParams?: import("@pstdio/sdk/extensions").PageParams;
  /** The resource bound to the rendering placement. A board outside Main does not query Main's resource. */
  resource?: ResourceRef;
  settings: KanbanRendererSettings;
  filter: ViewFilterGroup;
  sorts: ViewSort[];
}

/** The placement a renderer serves. Its reads and writes target this resource rather than Main's. */
export interface KanbanRendererPlacementBinding {
  instanceId: string;
  resource?: ResourceRef;
}

/**
 * Query-owned presentation travels with shared or cached rows. Omitted presentation retains the
 * accepted value; empty attributes or column configurations explicitly remove it.
 */
export interface KanbanRendererQueryResult<
  TRow extends KanbanRendererRow = KanbanRendererRow,
  TNode = unknown,
  TIcon = unknown,
> {
  rows: TRow[];
  attributes?: AttributeDescriptor<TNode>[];
  boardColumnConfigs?: Record<string, BoardColumnConfig<TIcon>>;
}

export interface KanbanRendererContribution<
  TRow extends KanbanRendererRow = KanbanRendererRow,
  TNode = unknown,
  TIcon = unknown,
> {
  lane?: {
    extensionId: string;
    columnGrouping?: string;
    query(
      input: Omit<import("@pstdio/sdk/extensions").KanbanLaneQuery, "projectId" | "viewId">,
      signal: AbortSignal,
    ): Promise<import("@pstdio/sdk/extensions").KanbanLanePage>;
    disclose?(
      input: Omit<import("@pstdio/sdk/extensions").KanbanLaneDisclosure, "projectId" | "viewId">,
      signal: AbortSignal,
    ): Promise<import("@pstdio/sdk/extensions").KanbanLaneDetails>;
  };
  /** Binds this renderer to one placement, so its queries, writes and metadata stay with that placement. */
  forPlacement?(binding: KanbanRendererPlacementBinding): Partial<KanbanRendererContribution<TRow, TNode, TIcon>>;
  /** Captured host identity; never infer a hidden view's project from current selection. */
  queryEvents?: readonly string[];
  queryScope?: Partial<import("@pstdio/sdk/extensions").QueryScope>;
  id: string;
  title: string;
  presentation?: "kanban" | "resourceList";
  toolbarActions?: ViewToolbarAction[];
  /** Authored row actions for discovery without querying rows or evaluating a row menu. */
  listRowActions?: () => Pick<ViewToolbarAction, "commandId" | "label" | "args">[];
  resourceKind?: string;
  /** Host-owned scope for persisted display settings. */
  storageScope?: string;

  /**
   * Declarative attribute schema. The renderer dispatches filter / group /
   * sort / display / inline-edit behavior on each descriptor's `type.kind`.
   *
   * Pass an `AttributesSource` ({ subscribe, getSnapshot }) instead of a
   * static array to let the contribution mutate its schema at runtime —
   * `WorkbenchKanbanView` subscribes so additions / removals / kind changes
   * propagate live without re-registering the renderer.
   */
  attributes: AttributeDescriptor<TNode>[] | AttributesSource<TNode>;

  /** Per-board-column overrides (color, creation, custom actions). */
  getBoardColumnConfig?: (groupKey: string) => BoardColumnConfig<TIcon>;
  hideToolbar?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;

  /** The view state used before a saved view is active. */
  defaultSettings?: Partial<KanbanRendererSettings>;
  defaultFilter?: ViewFilterGroup;
  defaultSorts?: ViewSort[];
  viewsProvider?: KanbanRendererViewsProvider;
  defaultViews?: KanbanRendererSavedView[];
  defaultActiveViewId?: string;

  /**
   * Data source. Receives the current display state so backends can paginate
   * / filter / sort. The renderer re-applies filter / sort / group locally,
   * so this can return unfiltered rows in simple cases.
   */
  executeQuery(state: KanbanRendererQueryState, signal: AbortSignal): Promise<TRow[]> | TRow[];
  /** Complete alternative for providers whose query supplies fields or column rules. */
  executeQueryResult?(
    state: KanbanRendererQueryState,
    signal: AbortSignal,
  ): Promise<KanbanRendererQueryResult<TRow, TNode, TIcon>> | KanbanRendererQueryResult<TRow, TNode, TIcon>;
  /** Bounded alternative. Legacy executeQuery continues to return an array. */
  executePage?(
    state: KanbanRendererQueryState & { page: CollectionPageRequest },
    signal: AbortSignal,
  ): Promise<KanbanRendererQueryResult<TRow, TNode, TIcon> & { page: CollectionPage }>;
  /** Requested page size for a paged board. Defaults to 100 and is capped at 500. */
  initialPageSize?: number;
  subscribe?: (listener: () => void) => Disposable | (() => void);

  /** Row activation surfaced by the renderer (mirrored from <KanbanRenderer>). */
  onRowActivate?: (row: TRow) => Promise<void> | void;
  /** Per-row right-click context menu actions (mirrored from <KanbanRenderer>). */
  getRowContextMenuActions?: (row: TRow) => ResourceContextAction<TNode>[];
  /**
   * Fires for inline attribute edits AND for cross-column drag-to-reorder on
   * the board (the renderer passes the grouping attribute id + the target
   * column value).
   */
  onAttributeChange?: (rowId: string, attributeId: string, value: unknown) => Promise<void> | void;
  /** Manual within-column reorder. Only fires while the view has no sorts. */
  onMove?: (move: KanbanRendererMove) => Promise<void> | void;
  onReorder?: (rowId: string, beforeRowId?: string) => Promise<void> | void;
  /** The command whose interactive input uses this renderer's creation form. */
  createCommandId?: string;
  createRow?: KanbanRendererCreateRowConfig;
  onCreateRow?: (submission: KanbanRendererCreateRequest) => Promise<void> | void;
  onColumnAction?: (columnId: string, actionId: string) => Promise<void> | void;
}

export interface RegisteredKanbanRendererContribution<
  TRow extends KanbanRendererRow = KanbanRendererRow,
  TNode = unknown,
  TIcon = unknown,
> extends KanbanRendererContribution<TRow, TNode, TIcon>,
    RegisteredContributionMetadata {}

export interface KanbanRendererStoreState {
  renderers: Record<string, RegisteredKanbanRendererContribution>;
}

export interface KanbanRendererRefreshEvent extends QueryChangeEnvelope {
  kanbanRendererId: string;
}

export type KanbanRendererRefreshListener = (event: KanbanRendererRefreshEvent) => void;

// The React layer supplies the rendering for a kanban-renderer Panel. Set once on
// workbench mount via setKanbanRendererImplementation so registerKanbanRenderer can
// auto-register a Panel renderer with the same id.
export type KanbanRendererImplementation = (input: WorkbenchPanelRenderInput & { kanbanRendererId: string }) => unknown;

export interface CreateKanbanRendererRegistryInput {
  rendererRegistry: WorkbenchRendererRegistry;
}

export interface KanbanRendererRegistry {
  dataStore: WorkbenchStore<KanbanRendererStoreState>;
  registerKanbanRenderer<TRow extends KanbanRendererRow = KanbanRendererRow>(
    contribution: KanbanRendererContribution<TRow>,
    metadata?: ContributionMetadata,
  ): Disposable;
  setKanbanRendererImplementation(impl: KanbanRendererImplementation): void;
  getKanbanRenderer(id: string): RegisteredKanbanRendererContribution | undefined;
  listKanbanRenderers(): RegisteredKanbanRendererContribution[];
  refreshKanbanRenderer(id: string, event?: QueryChangeEnvelope): void;
  onDidRefreshKanbanRenderer(listener: KanbanRendererRefreshListener): Disposable;
}

export const createKanbanRendererRegistry = (input: CreateKanbanRendererRegistryInput): KanbanRendererRegistry => {
  const { rendererRegistry } = input;

  const dataStore = createWorkbenchStore<KanbanRendererStoreState>({
    name: "workbench.kanbanRenderers",
    initialState: { renderers: {} },
  });

  const refreshListeners = new Set<KanbanRendererRefreshListener>();
  let implementation: KanbanRendererImplementation = () => null;

  const requireKanbanRenderer = (id: string) => {
    const renderer = dataStore.getState().renderers[id];
    if (!renderer) throw new Error(`Kanban renderer not registered: ${id}`);
    return renderer;
  };

  return {
    dataStore,

    setKanbanRendererImplementation(impl) {
      implementation = impl;
    },

    registerKanbanRenderer(contribution, metadata) {
      const snapshot = dataStore.getState();
      if (snapshot.renderers[contribution.id])
        throw new Error(`Kanban renderer already registered: ${contribution.id}`);

      const record = {
        ...normalizeContributionMetadata(metadata),
        ...contribution,
      } as RegisteredKanbanRendererContribution;

      dataStore.setState(
        { ...snapshot, renderers: { ...snapshot.renderers, [contribution.id]: record } },
        false,
        "registerKanbanRenderer",
      );

      // Auto-register a Panel renderer with the same id; the React-side
      // implementation looks up the contribution by id and renders the
      // WorkbenchKanbanView component.
      const rendererDisposable = rendererRegistry.registerRenderer({
        id: contribution.id,
        render: (rendererInput) => implementation({ ...rendererInput, kanbanRendererId: contribution.id }),
      });

      return createDisposable(() => {
        rendererDisposable.dispose();
        const current = dataStore.getState();
        if (current.renderers[contribution.id] !== record) return;
        const { [contribution.id]: _removed, ...nextRenderers } = current.renderers;
        dataStore.setState({ renderers: nextRenderers }, false, "unregisterKanbanRenderer");
      });
    },

    getKanbanRenderer(id) {
      return dataStore.getState().renderers[id];
    },

    listKanbanRenderers(): RegisteredKanbanRendererContribution[] {
      return Object.values(dataStore.getState().renderers).sort(byContributionPriority);
    },

    refreshKanbanRenderer(id, refresh) {
      requireKanbanRenderer(id);
      const event = { ...refresh, kanbanRendererId: id };
      for (const listener of refreshListeners) listener(event);
    },

    onDidRefreshKanbanRenderer(listener) {
      refreshListeners.add(listener);
      return createDisposable(() => {
        refreshListeners.delete(listener);
      });
    },
  };
};
